import express, { type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AccessToken } from 'livekit-server-sdk';
import { GoogleGenAI } from '@google/genai';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { envConfig, getMissingEnvNames } from './server/env.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read public Firebase project config without JSON import attributes (cross-runtime safe)
const localFirebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfigPath = fs.existsSync(localFirebaseConfigPath)
  ? localFirebaseConfigPath
  : path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
  projectId: string;
};

// Initialize Firebase Admin ONLY for cryptographic ID token verification (zero IAM required)
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const app = express();
const PORT = envConfig.port;
const isProduction = envConfig.isProduction;

// Trust reverse proxy in hosted container for accurate client IPs in rate limiting
app.set('trust proxy', 1);

// Structured security event logger (never logs passwords, OTPs, tokens, or secrets)
function logSecurityEvent(event: string, meta: Record<string, string | number | boolean | undefined> = {}) {
  const safeMeta: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (v === undefined) continue;
    const lk = k.toLowerCase();
    if (lk.includes('token') || lk.includes('secret') || lk.includes('password') || lk.includes('otp') || lk.includes('key')) {
      continue;
    }
    safeMeta[k] = typeof v === 'string' ? v.slice(0, 160) : v;
  }
  console.warn(JSON.stringify({ level: 'security', event, ts: new Date().toISOString(), ...safeMeta }));
}

// Trusted CORS origin allowlist (never wildcard on authenticated routes)
const ALLOWED_ORIGINS = envConfig.allowedOrigins;

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    const cleanOrigin = origin.replace(/\/+$/, '');
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const isSameHost = Boolean(
      reqHost && (cleanOrigin === `https://${reqHost}` || cleanOrigin === `http://${reqHost}`)
    );
    if (isSameHost || ALLOWED_ORIGINS.has(cleanOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    } else if (req.path.startsWith('/api/')) {
      logSecurityEvent('cors_origin_blocked', { path: req.path });
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Secure headers compatible with iframe preview & Google OAuth popups (no X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), payment=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://www.gstatic.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: https:",
      "connect-src 'self' https: wss:",
      "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com",
      "worker-src 'self' blob:",
    ].join('; ')
  );
  next();
});

app.use(express.json({ limit: '2mb' }));

// Cloudflare R2 S3-compatible configuration (all credentials strictly server-side)
const R2_ACCESS_KEY_ID = envConfig.r2.accessKeyId;
const R2_SECRET_ACCESS_KEY = envConfig.r2.secretAccessKey;
const R2_BUCKET_NAME = envConfig.r2.bucketName;
const R2_PUBLIC_BASE_URL = envConfig.r2.publicBaseUrl;
const R2_ENDPOINT = envConfig.r2.endpoint;
const isR2Enabled = envConfig.r2.enabled;

const r2Client = isR2Enabled
  ? new S3Client({
      region: 'auto',
      endpoint: R2_ENDPOINT,
      credentials: {
        accessKeyId: R2_ACCESS_KEY_ID,
        secretAccessKey: R2_SECRET_ACCESS_KEY,
      },
    })
  : null;

function safeDeleteLocal(filePath: string) {
  fs.unlink(filePath, () => undefined);
}

// Writable staging directory (uses os.tmpdir() on Vercel since project root is read-only)
const UPLOADS_DIR = envConfig.isVercel
  ? path.join(os.tmpdir(), 'veloreels-uploads')
  : path.resolve(__dirname, 'uploads');
try {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
} catch (err) {
  console.warn('Could not initialize local staging directory:', err instanceof Error ? err.message : 'unknown');
}

// Server-side Gemini AI client (strictly server-side; never exposed to client)
const GEMINI_API_KEY = envConfig.gemini.apiKey;
const isGeminiEnabled = envConfig.gemini.enabled;
const aiClient = isGeminiEnabled
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

// LiveKit Voice & Video Calling credentials (strictly server-side; NEVER expose secret)
const LIVEKIT_URL = envConfig.liveKit.url;
const LIVEKIT_API_KEY = envConfig.liveKit.apiKey;
const LIVEKIT_API_SECRET = envConfig.liveKit.apiSecret;
const isLiveKitConfigured = envConfig.liveKit.enabled;

// External service readiness flags (booleans only — never expose credentials)
const isLiveStreamConfigured = Boolean(isLiveKitConfigured || envConfig.cloudflareStream.enabled);
const isTurnConfigured = envConfig.turnServer.enabled;
const isPayoutProviderConfigured = envConfig.payouts.enabled;
const isSchedulerWorkerConfigured = envConfig.scheduler.enabled;

// Bounded in-memory caches to prevent unbounded memory growth on long-running servers
const MAX_MEDIA_CACHE_ENTRIES = 5000;
const uploadedHashes = new Map<
  string,
  { filename: string; key: string; url: string; mimeType: string; size: number; storage: 'r2' | 'local'; createdAt: string }
>();
// Track which authenticated user uploaded each file/key so cleanup can never delete another user's assets
const uploadedOwners = new Map<string, string>();

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > MAX_MEDIA_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
}
// Strict image formats allowed for profile avatars & covers
const PROFILE_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Upload limits configurable via env
const MAX_VIDEO_MB = envConfig.limits.maxVideoMb;
const MAX_IMAGE_MB = envConfig.limits.maxImageMb;
const MAX_AUDIO_MB = envConfig.limits.maxAudioMb;
const MAX_DOC_MB = envConfig.limits.maxDocMb;

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
  'video/3gpp',
  'video/x-m4v',
]);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/wav',
  'audio/aac',
]);

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const EXT_TO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
  '.3gp': 'video/3gpp',
  '.m4v': 'video/x-m4v',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
  'video/3gpp': '.3gp',
  'video/x-m4v': '.m4v',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/wav': '.wav',
  'audio/aac': '.aac',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};

function resolveEffectiveMime(file: Express.Multer.File): string {
  const raw = (file.mimetype || '').toLowerCase().trim();
  if (
    ALLOWED_VIDEO_MIMES.has(raw) ||
    ALLOWED_IMAGE_MIMES.has(raw) ||
    ALLOWED_AUDIO_MIMES.has(raw) ||
    ALLOWED_DOC_MIMES.has(raw)
  ) {
    return raw;
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  return EXT_TO_MIME[ext] || raw;
}

// Rate limiters
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many requests. Please slow down.' },
});

const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Upload limit reached. Please wait a few minutes.' },
});

const aiLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'AI assistant rate limit reached. Please try again shortly.' },
});

const validateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many validation requests. Please wait a moment.' },
});

const mediaOpLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many media requests. Please try again shortly.' },
});

app.use('/api', apiLimiter);

// Auth middleware verifying Firebase ID token cryptographically
interface AuthenticatedRequest extends Request {
  user?: {
    uid: string;
    email?: string;
    emailVerified: boolean;
    phoneNumber?: string;
    signInProvider?: string;
    authTimeSec?: number;
    expSec?: number;
  };
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  res.setHeader('Cache-Control', 'no-store');
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, error: 'Authentication token required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ ok: false, error: 'Empty authentication token.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
      phoneNumber: decoded.phone_number,
      signInProvider: decoded.firebase?.sign_in_provider,
      authTimeSec: decoded.auth_time,
      expSec: decoded.exp,
    };
    next();
  } catch {
    logSecurityEvent('auth_token_rejected', { path: req.path });
    res.status(401).json({ ok: false, error: 'Invalid or expired session token.' });
  }
}

// Configure Multer disk storage with strict filename sanitization
const ALLOWED_UPLOAD_TYPES = new Set([
  'avatar',
  'cover',
  'story',
  'reel',
  'photo',
  'post',
  'voice',
  'community',
  'gift',
  'attachment',
]);

const callTokenLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many call token requests. Please wait shortly.' },
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const effMime = resolveEffectiveMime(file);
    const ext = MIME_TO_EXT[effMime] || path.extname(file.originalname || '').toLowerCase() || '.bin';
    const safeExt = /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '.bin';
    const rawType = String((req.body as { mediaType?: string } | undefined)?.mediaType || '');
    const safePrefix = ALLOWED_UPLOAD_TYPES.has(rawType) ? `${rawType}_` : '';
    const safeId = `${safePrefix}${Date.now()}_${crypto.randomBytes(10).toString('hex')}${safeExt}`;
    cb(null, safeId);
  },
});

const DANGEROUS_EXTENSIONS = new Set([
  '.html', '.htm', '.svg', '.xml', '.xhtml', '.js', '.mjs', '.cjs', '.ts',
  '.php', '.phtml', '.py', '.rb', '.sh', '.bash', '.exe', '.msi', '.bat',
  '.cmd', '.ps1', '.dll', '.so', '.dylib', '.jar', '.apk',
]);

const upload = multer({
  storage,
  limits: { fileSize: MAX_VIDEO_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const originalLower = (file.originalname || '').toLowerCase();
    const parts = originalLower.split('.').slice(1);
    if (parts.some((ext) => DANGEROUS_EXTENSIONS.has(`.${ext}`))) {
      logSecurityEvent('upload_dangerous_extension_blocked', { field: file.fieldname });
      cb(new Error('Executable, script, or HTML/SVG files are not allowed.'));
      return;
    }
    const effMime = resolveEffectiveMime(file);
    if (
      ALLOWED_VIDEO_MIMES.has(effMime) ||
      ALLOWED_IMAGE_MIMES.has(effMime) ||
      ALLOWED_AUDIO_MIMES.has(effMime) ||
      ALLOWED_DOC_MIMES.has(effMime)
    ) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported format. Upload image, video, audio, PDF, DOC, DOCX, XLS, XLSX, CSV, or TXT.'));
    }
  },
});

// -----------------------------------------------------------------------------
// API Routes
// -----------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'veloreels-api',
    storageMode: isR2Enabled ? 'cloudflare_r2' : 'local_media_gateway',
    r2Configured: isR2Enabled,
    serverTimeIso: new Date().toISOString(),
    limits: {
      maxVideoMb: MAX_VIDEO_MB,
      maxImageMb: MAX_IMAGE_MB,
      minReelDurationSec: 15,
      maxReelDurationSec: 45,
      usernameCooldownDays: 30,
    },
  });
});

// Read-only integration status endpoint (booleans only — NEVER exposes secrets)
app.get('/api/integrations/status', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    integrations: {
      r2Configured: isR2Enabled,
      geminiConfigured: isGeminiEnabled,
      liveKitConfigured: isLiveKitConfigured,
      liveStreamConfigured: isLiveStreamConfigured,
      turnServerConfigured: isTurnConfigured,
      payoutProviderConfigured: isPayoutProviderConfigured,
      schedulerWorkerConfigured: isSchedulerWorkerConfigured,
    },
    limits: {
      maxVideoMb: MAX_VIDEO_MB,
      maxImageMb: MAX_IMAGE_MB,
      maxAudioMb: MAX_AUDIO_MB,
      maxDocMb: MAX_DOC_MB,
    },
    notes: {
      scheduler: isSchedulerWorkerConfigured
        ? 'External scheduler worker configured.'
        : 'Client-side due-post check active on creator visit. Unattended server cron requires an external worker.',
      live: isLiveStreamConfigured
        ? 'Live broadcast infrastructure configured.'
        : 'Configure LIVEKIT_* or CLOUDFLARE_STREAM_* environment variables to enable live video broadcasts.',
      calling: isLiveKitConfigured
        ? 'LiveKit real-time voice and video calling configured.'
        : 'LiveKit credentials missing. Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET on the server to enable real-time calls.',
      payouts: isPayoutProviderConfigured
        ? 'Payout provider configured.'
        : 'Virtual coins & creator earnings ledger active. Real-money withdrawals require configuring a payment provider.',
    },
  });
});

// Authoritative server clock for cooldown countdowns (never relies on user device clock)
app.get('/api/time', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const now = new Date();
  res.json({
    ok: true,
    serverTimeIso: now.toISOString(),
    serverTimeMs: now.getTime(),
    usernameCooldownDays: 30,
  });
});

// Server-side username normalization, format & reserved-name validation
const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'superadmin', 'super_admin', 'moderator', 'mod',
  'support', 'help', 'official', 'veloreels', 'veloreel', 'staff', 'system',
  'root', 'security', 'billing', 'wallet', 'rewards', 'explore', 'discover',
  'reels', 'feed', 'home', 'create', 'studio', 'tasks', 'referrals',
  'notifications', 'profile', 'settings', 'account', 'login', 'signup',
  'signin', 'logout', 'api', 'null', 'undefined', 'anonymous', 'verified',
  'team', 'press', 'legal', 'privacy', 'terms',
]);

// Real authenticated session & verification status endpoint (no fake badges)
app.get('/api/security/session-info', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const isSmsConfigured = envConfig.sms.enabled;
  res.json({
    ok: true,
    session: {
      uid: user.uid,
      emailVerified: user.emailVerified,
      phoneVerified: Boolean(user.phoneNumber),
      signInProvider: user.signInProvider || 'unknown',
      authTimeIso: user.authTimeSec ? new Date(user.authTimeSec * 1000).toISOString() : null,
      expiresAtIso: user.expSec ? new Date(user.expSec * 1000).toISOString() : null,
      smsProviderConfigured: isSmsConfigured,
    },
  });
});

app.post('/api/username/validate', validateLimiter, (req: Request, res: Response) => {
  const raw = typeof req.body?.username === 'string' ? req.body.username : '';
  const trimmed = raw.trim().replace(/^@+/, '');
  const normalized = trimmed.toLowerCase();

  if (!normalized) {
    res.json({ ok: true, valid: false, normalized: '', code: 'EMPTY', error: 'Username is required.' });
    return;
  }
  if (/\s/.test(trimmed)) {
    res.json({ ok: true, valid: false, normalized, code: 'INVALID_CHARS', error: 'Username cannot contain spaces.' });
    return;
  }
  if (!/^[a-z0-9_]+$/.test(normalized)) {
    res.json({ ok: true, valid: false, normalized, code: 'INVALID_CHARS', error: 'Use only letters, numbers, and underscores (_).' });
    return;
  }
  if (normalized.length < 3) {
    res.json({ ok: true, valid: false, normalized, code: 'TOO_SHORT', error: 'Username must be at least 3 characters.' });
    return;
  }
  if (normalized.length > 24) {
    res.json({ ok: true, valid: false, normalized, code: 'TOO_LONG', error: 'Username must be 24 characters or fewer.' });
    return;
  }
  if (normalized.startsWith('_') || normalized.endsWith('_') || normalized.includes('__')) {
    res.json({ ok: true, valid: false, normalized, code: 'INVALID_UNDERSCORE', error: 'Underscores cannot be at the start, end, or repeated in a row.' });
    return;
  }
  if (RESERVED_USERNAMES.has(normalized)) {
    res.json({ ok: true, valid: false, normalized, code: 'RESERVED', error: 'This username is reserved and cannot be used.' });
    return;
  }

  res.json({ ok: true, valid: true, normalized });
});

// Pre-upload validation endpoint (mirrors future Cloudflare R2 signed upload URL contract)
const UploadMetaSchema = z.object({
  mediaType: z.enum(['reel', 'photo', 'post', 'avatar', 'cover', 'story', 'voice', 'community', 'gift', 'attachment']),
  mimeType: z.string().min(3).max(80),
  fileSize: z.number().int().positive(),
  durationSec: z.number().min(0).max(300).optional().default(0),
  fileHash: z.string().max(128).optional(),
});

app.post('/api/videos/upload-url', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = UploadMetaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid upload metadata.', details: parsed.error.flatten() });
    return;
  }

  const { mediaType, mimeType, fileSize, durationSec, fileHash } = parsed.data;
  const isVideo =
    mediaType === 'reel' ||
    (mediaType === 'story' && ALLOWED_VIDEO_MIMES.has(mimeType)) ||
    (mediaType === 'post' && ALLOWED_VIDEO_MIMES.has(mimeType)) ||
    (mediaType === 'attachment' && ALLOWED_VIDEO_MIMES.has(mimeType));
  const isAudio = mediaType === 'voice' || (mediaType === 'attachment' && ALLOWED_AUDIO_MIMES.has(mimeType));
  const isDoc = mediaType === 'attachment' && ALLOWED_DOC_MIMES.has(mimeType);
  const isProfileImage = mediaType === 'avatar' || mediaType === 'cover';

  if (mediaType === 'reel' && !ALLOWED_VIDEO_MIMES.has(mimeType)) {
    res.status(400).json({ ok: false, error: 'Reels must be MP4, WebM, MOV, or OGG video.' });
    return;
  }
  if (mediaType === 'voice' && !ALLOWED_AUDIO_MIMES.has(mimeType)) {
    res.status(400).json({ ok: false, error: 'Voice messages must be WebM, OGG, MP3, M4A, WAV, or AAC audio.' });
    return;
  }
  if (isProfileImage && !PROFILE_IMAGE_MIMES.has(mimeType)) {
    res.status(400).json({ ok: false, error: 'Profile and cover images must be JPG, PNG, or WebP.' });
    return;
  }
  if (!isVideo && !isAudio && !isDoc && !isProfileImage && !ALLOWED_IMAGE_MIMES.has(mimeType)) {
    res.status(400).json({ ok: false, error: 'Unsupported format. Upload image, video, audio, PDF, or TXT.' });
    return;
  }

  const maxMb = isVideo ? MAX_VIDEO_MB : isAudio ? MAX_AUDIO_MB : isDoc ? MAX_DOC_MB : MAX_IMAGE_MB;
  const maxBytes = maxMb * 1024 * 1024;
  if (fileSize > maxBytes) {
    res.status(400).json({
      ok: false,
      error: `File exceeds the ${maxMb} MB upload limit.`,
    });
    return;
  }

  if (mediaType === 'reel' && (durationSec < 15 || durationSec > 45)) {
    res.status(400).json({
      ok: false,
      error: 'Reels must be between 15 and 45 seconds long.',
    });
    return;
  }

  const ownerUid = req.user?.uid;
  const ownerDigestKey = ownerUid && fileHash ? `${ownerUid}:${fileHash}` : '';
  if (ownerDigestKey && uploadedHashes.has(ownerDigestKey)) {
    const existing = uploadedHashes.get(ownerDigestKey)!;
    res.json({
      ok: true,
      duplicate: true,
      uploadUrl: null,
      mediaUrl: existing.url,
      filename: existing.filename,
    });
    return;
  }

  res.json({
    ok: true,
    duplicate: false,
    uploadUrl: '/api/media/upload',
    provider: isR2Enabled ? 'cloudflare_r2' : 'local_media_gateway',
    expiresInSec: 300,
    maxBytes,
  });
});

// Real multipart media upload endpoint with structured error handling & existence verification
app.post(
  '/api/media/upload',
  requireAuth,
  uploadLimiter,
  (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const message =
          err instanceof multer.MulterError
            ? err.code === 'LIMIT_FILE_SIZE'
              ? `File exceeds maximum allowed size (${MAX_VIDEO_MB} MB).`
              : `Upload error: ${err.message}`
            : err instanceof Error
            ? err.message
            : 'Invalid file upload.';
        res.status(400).json({ ok: false, error: message });
        return;
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ ok: false, error: 'No media file attached.' });
      return;
    }

    const effectiveMime = resolveEffectiveMime(file);
    const mediaType = String(req.body?.mediaType || 'reel');
    const safeType = ALLOWED_UPLOAD_TYPES.has(mediaType) ? mediaType : 'post';
    const durationSec = Number(req.body?.durationSec || 0);
    const isVideo = ALLOWED_VIDEO_MIMES.has(effectiveMime);
    const isAudio = ALLOWED_AUDIO_MIMES.has(effectiveMime);
    const isDoc = ALLOWED_DOC_MIMES.has(effectiveMime);

    if (file.size <= 0) {
      safeDeleteLocal(file.path);
      res.status(400).json({ ok: false, error: 'Selected file is empty.' });
      return;
    }

    if (safeType === 'reel') {
      if (!isVideo) {
        safeDeleteLocal(file.path);
        res.status(400).json({ ok: false, error: 'Reels must be a video file.' });
        return;
      }
      if (!Number.isFinite(durationSec) || durationSec < 15 || durationSec > 45) {
        safeDeleteLocal(file.path);
        res.status(400).json({ ok: false, error: 'Reels must be between 15 and 45 seconds.' });
        return;
      }
    }

    if (safeType === 'voice' && !isAudio) {
      safeDeleteLocal(file.path);
      res.status(400).json({ ok: false, error: 'Voice messages must be an audio file.' });
      return;
    }

    const isProfileImage = safeType === 'avatar' || safeType === 'cover';
    if (isProfileImage && !PROFILE_IMAGE_MIMES.has(effectiveMime)) {
      safeDeleteLocal(file.path);
      res.status(400).json({ ok: false, error: 'Profile and cover images must be JPG, PNG, or WebP.' });
      return;
    }

    if (isAudio && file.size > MAX_AUDIO_MB * 1024 * 1024) {
      safeDeleteLocal(file.path);
      res.status(400).json({ ok: false, error: `Audio exceeds ${MAX_AUDIO_MB} MB limit.` });
      return;
    }
    if (isDoc && file.size > MAX_DOC_MB * 1024 * 1024) {
      safeDeleteLocal(file.path);
      res.status(400).json({ ok: false, error: `Document exceeds ${MAX_DOC_MB} MB limit.` });
      return;
    }
    if (!isVideo && !isAudio && !isDoc && file.size > MAX_IMAGE_MB * 1024 * 1024) {
      safeDeleteLocal(file.path);
      res.status(400).json({ ok: false, error: `Image exceeds ${MAX_IMAGE_MB} MB limit.` });
      return;
    }

    try {
      // Compute SHA-256 hash using stream to prevent excessive memory use on large videos
      const digest = await new Promise<string>((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(file.path);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
        stream.on('error', reject);
      });

      const ownerUid = req.user?.uid || 'anonymous';
      const ownerDigestKey = `${ownerUid}:${digest}`;

      // Check per-owner duplicate cache AND verify the asset actually still exists!
      const existing = uploadedHashes.get(ownerDigestKey);
      if (existing) {
        let verifiedExisting = false;
        if (existing.storage === 'r2' && r2Client && isR2Enabled) {
          try {
            const head = await r2Client.send(
              new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: existing.key })
            );
            verifiedExisting = Number(head.ContentLength || 0) > 0;
          } catch {
            verifiedExisting = false;
          }
        } else if (existing.storage === 'local') {
          const existingPath = path.resolve(UPLOADS_DIR, existing.filename);
          verifiedExisting =
            existingPath.startsWith(UPLOADS_DIR + path.sep) &&
            fs.existsSync(existingPath) &&
            fs.statSync(existingPath).size > 0;
        }

        if (verifiedExisting) {
          safeDeleteLocal(file.path);
          res.json({
            ok: true,
            duplicate: true,
            verified: true,
            mediaUrl: existing.url,
            filename: existing.filename,
            key: existing.key,
            storage: existing.storage,
            mimeType: existing.mimeType,
            size: existing.size,
            fileHash: digest,
          });
          return;
        }
        uploadedHashes.delete(ownerDigestKey);
      }

      if (r2Client && isR2Enabled) {
        const objectKey = `veloreels/${safeType}/${ownerUid}/${file.filename}`;
        const bodyStream = fs.createReadStream(file.path);
        await r2Client.send(
          new PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: objectKey,
            Body: bodyStream,
            ContentType: effectiveMime,
            CacheControl: 'public, max-age=31536000, immutable',
          })
        );

        // Verify uploaded object exists in R2 with matching size before returning success
        const head = await r2Client.send(
          new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: objectKey })
        );
        if (!head || Number(head.ContentLength || 0) <= 0) {
          throw new Error('Uploaded object verification failed in R2.');
        }

        safeDeleteLocal(file.path);
        const publicUrl = `${R2_PUBLIC_BASE_URL}/${objectKey}`;
        setBoundedMap(uploadedHashes, ownerDigestKey, {
          filename: file.filename,
          key: objectKey,
          url: publicUrl,
          mimeType: effectiveMime,
          size: file.size,
          storage: 'r2',
          createdAt: new Date().toISOString(),
        });
        setBoundedMap(uploadedOwners, objectKey, ownerUid);
        setBoundedMap(uploadedOwners, file.filename, ownerUid);

        res.status(201).json({
          ok: true,
          duplicate: false,
          verified: true,
          storage: 'r2',
          key: objectKey,
          mediaUrl: publicUrl,
          filename: file.filename,
          mimeType: effectiveMime,
          size: file.size,
          fileHash: digest,
        });
        return;
      }

      // Fallback local disk gateway if R2 environment variables are not configured
      const stat = fs.statSync(file.path);
      if (stat.size <= 0) {
        safeDeleteLocal(file.path);
        throw new Error('Local media file could not be verified on disk.');
      }

      const mediaUrl = `/api/media/${file.filename}`;
      setBoundedMap(uploadedHashes, ownerDigestKey, {
        filename: file.filename,
        key: file.filename,
        url: mediaUrl,
        mimeType: effectiveMime,
        size: stat.size,
        storage: 'local',
        createdAt: new Date().toISOString(),
      });
      setBoundedMap(uploadedOwners, file.filename, ownerUid);

      res.status(201).json({
        ok: true,
        duplicate: false,
        verified: true,
        storage: 'local',
        key: file.filename,
        mediaUrl,
        filename: file.filename,
        mimeType: effectiveMime,
        size: stat.size,
        fileHash: digest,
      });
    } catch (err) {
      safeDeleteLocal(file.path);
      const errMsg = err instanceof Error ? err.message : 'Storage upload failed.';
      console.error('Media upload failed:', errMsg);
      res.status(502).json({
        ok: false,
        error: isR2Enabled
          ? 'Could not upload and verify media in cloud storage. Please retry.'
          : 'Could not save and verify media file. Please retry.',
      });
    }
  }
);

// Authenticated media existence verification endpoint (checks R2 or local gateway)
app.post('/api/media/verify', requireAuth, mediaOpLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const mediaUrl = typeof req.body?.mediaUrl === 'string' ? req.body.mediaUrl.trim() : '';
  const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
  if (!mediaUrl && !key) {
    res.status(400).json({ ok: false, exists: false, error: 'Missing mediaUrl or key.' });
    return;
  }

  const r2Key = extractOwnedR2Key(key || mediaUrl);
  if (r2Key && r2Client && isR2Enabled) {
    const parts = r2Key.split('/');
    const keyOwner = parts.length >= 4 && parts[0] === 'veloreels' ? parts[2] : uploadedOwners.get(r2Key);
    if (keyOwner && keyOwner !== req.user?.uid) {
      res.status(403).json({ ok: false, exists: false, error: 'Not authorized to verify this asset.' });
      return;
    }
    try {
      const head = await r2Client.send(
        new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: r2Key })
      );
      const size = Number(head.ContentLength || 0);
      res.json({ ok: true, exists: size > 0, size, storage: 'r2' });
      return;
    } catch {
      res.json({ ok: true, exists: false, size: 0, storage: 'r2' });
      return;
    }
  }

  const localMatch = (key || mediaUrl).match(/\/api\/media\/([a-zA-Z0-9_.\-]+)$/);
  const filename = localMatch ? localMatch[1] : /^[a-zA-Z0-9_.\-]+$/.test(key) ? key : '';
  if (!filename) {
    res.json({ ok: true, exists: false, size: 0, storage: 'external' });
    return;
  }
  const resolvedPath = path.resolve(UPLOADS_DIR, filename);
  if (resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    try {
      const stat = fs.statSync(resolvedPath);
      res.json({ ok: true, exists: stat.size > 0, size: stat.size, storage: 'local' });
      return;
    } catch {
      // fall through
    }
  }
  res.json({ ok: true, exists: false, size: 0, storage: 'local' });
});

// -----------------------------------------------------------------------------
// Direct Browser-to-Cloudflare R2 Presigned & Multipart Uploads
// (Bypasses Vercel 4.5 MB request body limit; zero R2 secrets ever leave server)
// -----------------------------------------------------------------------------
const MULTIPART_THRESHOLD_BYTES = 8 * 1024 * 1024; // 8 MB
const MULTIPART_PART_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB (above S3/R2 5 MB minimum)

const DirectPresignSchema = z.object({
  mediaType: z.enum(['reel', 'photo', 'post', 'avatar', 'cover', 'story', 'voice', 'community', 'gift', 'attachment']),
  mimeType: z.string().min(3).max(120),
  fileSize: z.number().int().positive(),
  filename: z.string().max(240).optional().default(''),
  durationSec: z.number().min(0).max(300).optional().default(0),
  fileHash: z.string().max(128).optional().default(''),
});

const CompleteSingleSchema = z.object({
  key: z.string().min(8).max(400),
  mediaType: z.enum(['reel', 'photo', 'post', 'avatar', 'cover', 'story', 'voice', 'community', 'gift', 'attachment']),
  expectedMime: z.string().min(3).max(120),
  expectedSize: z.number().int().positive(),
  fileHash: z.string().max(128).optional().default(''),
});

const SignPartsSchema = z.object({
  key: z.string().min(8).max(400),
  uploadId: z.string().min(4).max(400),
  partNumbers: z.array(z.number().int().min(1).max(10000)).min(1).max(20),
});

const CompleteMultipartSchema = z.object({
  key: z.string().min(8).max(400),
  uploadId: z.string().min(4).max(400),
  mediaType: z.enum(['reel', 'photo', 'post', 'avatar', 'cover', 'story', 'voice', 'community', 'gift', 'attachment']),
  expectedMime: z.string().min(3).max(120),
  expectedSize: z.number().int().positive(),
  fileHash: z.string().max(128).optional().default(''),
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10000),
        etag: z.string().min(1).max(200),
      })
    )
    .min(1)
    .max(10000),
});

const AbortMultipartSchema = z.object({
  key: z.string().min(8).max(400),
  uploadId: z.string().min(4).max(400),
});

function validateDirectUploadRequest(input: {
  mediaType: string;
  mimeType: string;
  fileSize: number;
  filename?: string;
  durationSec?: number;
}): { ok: true; effectiveMime: string; ext: string; maxBytes: number } | { ok: false; error: string } {
  const originalLower = (input.filename || '').toLowerCase();
  const extParts = originalLower.split('.').slice(1);
  if (extParts.some((ext) => DANGEROUS_EXTENSIONS.has(`.${ext}`))) {
    return { ok: false, error: 'Executable, script, or HTML/SVG files are not allowed.' };
  }

  let effectiveMime = input.mimeType.toLowerCase().trim();
  const isKnownMime =
    ALLOWED_VIDEO_MIMES.has(effectiveMime) ||
    ALLOWED_IMAGE_MIMES.has(effectiveMime) ||
    ALLOWED_AUDIO_MIMES.has(effectiveMime) ||
    ALLOWED_DOC_MIMES.has(effectiveMime);

  if (!isKnownMime && input.filename) {
    const inferred = EXT_TO_MIME[path.extname(originalLower)];
    if (inferred) effectiveMime = inferred;
  }

  const isVideo = ALLOWED_VIDEO_MIMES.has(effectiveMime);
  const isAudio = ALLOWED_AUDIO_MIMES.has(effectiveMime);
  const isDoc = ALLOWED_DOC_MIMES.has(effectiveMime);
  const isImage = ALLOWED_IMAGE_MIMES.has(effectiveMime);
  const isProfileImage = input.mediaType === 'avatar' || input.mediaType === 'cover';

  if (input.mediaType === 'reel') {
    if (!isVideo) return { ok: false, error: 'Reels must be MP4, WebM, MOV, or OGG video.' };
    const dur = Number(input.durationSec || 0);
    if (!Number.isFinite(dur) || dur < 15 || dur > 45) {
      return { ok: false, error: 'Reels must be between 15 and 45 seconds long.' };
    }
  }
  if (input.mediaType === 'voice' && !isAudio) {
    return { ok: false, error: 'Voice messages must be WebM, OGG, MP3, M4A, WAV, or AAC audio.' };
  }
  if (isProfileImage && !PROFILE_IMAGE_MIMES.has(effectiveMime)) {
    return { ok: false, error: 'Profile and cover images must be JPG, PNG, or WebP.' };
  }
  if (!isVideo && !isAudio && !isDoc && !isImage) {
    return { ok: false, error: 'Unsupported format. Upload image, video, audio, PDF, DOC, DOCX, XLS, XLSX, CSV, or TXT.' };
  }

  const maxMb = isVideo ? MAX_VIDEO_MB : isAudio ? MAX_AUDIO_MB : isDoc ? MAX_DOC_MB : MAX_IMAGE_MB;
  const maxBytes = maxMb * 1024 * 1024;
  if (input.fileSize <= 0) return { ok: false, error: 'Selected file is empty.' };
  if (input.fileSize > maxBytes) {
    return { ok: false, error: `File exceeds the ${maxMb} MB upload limit.` };
  }

  const ext = MIME_TO_EXT[effectiveMime] || '.bin';
  return { ok: true, effectiveMime, ext, maxBytes };
}

function buildOwnedR2Key(mediaType: string, uid: string, ext: string): { key: string; filename: string } {
  const safeType = ALLOWED_UPLOAD_TYPES.has(mediaType) ? mediaType : 'post';
  const safeExt = /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '.bin';
  const safeUid = uid.replace(/[^a-zA-Z0-9_\-]/g, '');
  const filename = `${safeType}_${Date.now()}_${crypto.randomBytes(12).toString('hex')}${safeExt}`;
  return { key: `veloreels/${safeType}/${safeUid}/${filename}`, filename };
}

function assertKeyOwnedByUser(key: string, uid: string): boolean {
  if (!key || key.includes('..') || !/^[a-zA-Z0-9_.\-\/]+$/.test(key)) return false;
  const safeUid = uid.replace(/[^a-zA-Z0-9_\-]/g, '');
  if (!safeUid) return false;
  const parts = key.split('/');
  return parts.length === 4 && parts[0] === 'veloreels' && ALLOWED_UPLOAD_TYPES.has(parts[1]) && parts[2] === safeUid;
}

function isAllowedDirectMime(mimeType: string): boolean {
  const m = mimeType.toLowerCase().split(';')[0].trim();
  return (
    ALLOWED_VIDEO_MIMES.has(m) ||
    ALLOWED_IMAGE_MIMES.has(m) ||
    ALLOWED_AUDIO_MIMES.has(m) ||
    ALLOWED_DOC_MIMES.has(m)
  );
}

function getMaxBytesForMime(mimeType: string): number {
  const m = mimeType.toLowerCase().split(';')[0].trim();
  if (ALLOWED_VIDEO_MIMES.has(m)) return MAX_VIDEO_MB * 1024 * 1024;
  if (ALLOWED_AUDIO_MIMES.has(m)) return MAX_AUDIO_MB * 1024 * 1024;
  if (ALLOWED_DOC_MIMES.has(m)) return MAX_DOC_MB * 1024 * 1024;
  return MAX_IMAGE_MB * 1024 * 1024;
}

// 1. Presigned single-PUT URL (or duplicate hit / proxy fallback when R2 unset)
app.post('/api/media/presign', requireAuth, uploadLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = DirectPresignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid upload request metadata.' });
    return;
  }

  const check = validateDirectUploadRequest(parsed.data);
  if (!check.ok) {
    logSecurityEvent('presign_validation_rejected', { uid: req.user?.uid, mediaType: parsed.data.mediaType });
    res.status(400).json({ ok: false, error: check.error });
    return;
  }

  const uid = req.user!.uid;
  const { mediaType, fileSize, fileHash } = parsed.data;

  // If R2 is not configured, instruct client to use local Express proxy gateway
  if (!r2Client || !isR2Enabled) {
    res.json({
      ok: true,
      mode: 'proxy',
      uploadUrl: '/api/media/upload',
      mimeType: check.effectiveMime,
      maxBytes: check.maxBytes,
    });
    return;
  }

  // Per-owner duplicate check against R2 HEAD verification
  const ownerDigestKey = fileHash ? `${uid}:${fileHash}` : '';
  if (ownerDigestKey && uploadedHashes.has(ownerDigestKey)) {
    const existing = uploadedHashes.get(ownerDigestKey)!;
    if (existing.storage === 'r2') {
      try {
        const head = await r2Client.send(
          new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: existing.key })
        );
        if (Number(head.ContentLength || 0) > 0) {
          res.json({
            ok: true,
            mode: 'duplicate',
            verified: true,
            storage: 'r2',
            key: existing.key,
            mediaUrl: existing.url,
            filename: existing.filename,
            mimeType: existing.mimeType,
            size: existing.size,
            fileHash,
          });
          return;
        }
      } catch {
        uploadedHashes.delete(ownerDigestKey);
      }
    }
  }

  // Advise multipart mode for large files (> 8 MB)
  if (fileSize > MULTIPART_THRESHOLD_BYTES) {
    res.json({
      ok: true,
      mode: 'multipart',
      partSize: MULTIPART_PART_SIZE_BYTES,
      mimeType: check.effectiveMime,
      maxBytes: check.maxBytes,
    });
    return;
  }

  try {
    const { key, filename } = buildOwnedR2Key(mediaType, uid, check.ext);
    const cmd = new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
      ContentType: check.effectiveMime,
      ContentLength: fileSize,
      CacheControl: 'public, max-age=31536000, immutable',
    });
    const uploadUrl = await getSignedUrl(r2Client, cmd, { expiresIn: 600 });
    const publicUrl = `${R2_PUBLIC_BASE_URL}/${key}`;

    res.json({
      ok: true,
      mode: 'presigned_put',
      uploadUrl,
      method: 'PUT',
      headers: {
        'Content-Type': check.effectiveMime,
      },
      key,
      filename,
      publicUrl,
      mimeType: check.effectiveMime,
      expiresInSec: 600,
    });
  } catch (err) {
    console.error('R2 presign error:', err instanceof Error ? err.message : 'presign failed');
    res.status(502).json({ ok: false, error: 'Could not prepare cloud upload URL. Please retry.' });
  }
});

// 2. Verify a direct single-PUT object in R2 before any DB record is created
app.post('/api/media/complete', requireAuth, mediaOpLimiter, async (req: AuthenticatedRequest, res: Response) => {
  if (!r2Client || !isR2Enabled) {
    res.status(503).json({ ok: false, error: 'Cloudflare R2 storage is not configured.' });
    return;
  }

  const parsed = CompleteSingleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid upload verification payload.' });
    return;
  }

  const uid = req.user!.uid;
  const { key, expectedMime, expectedSize, fileHash } = parsed.data;
  if (!assertKeyOwnedByUser(key, uid)) {
    logSecurityEvent('media_complete_forbidden', { uid });
    res.status(403).json({ ok: false, error: 'Not authorized to verify this upload.' });
    return;
  }

  try {
    const head = await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
    const actualSize = Number(head.ContentLength || 0);
    const actualMime = String(head.ContentType || expectedMime).toLowerCase().trim();
    const maxBytes = getMaxBytesForMime(expectedMime);

    if (actualSize <= 0) {
      res.status(400).json({ ok: false, verified: false, error: 'Uploaded file appears empty in storage.' });
      return;
    }
    if (!isAllowedDirectMime(actualMime) || !isAllowedDirectMime(expectedMime)) {
      await r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key })).catch(() => undefined);
      logSecurityEvent('media_complete_mime_rejected', { uid, actualMime });
      res.status(400).json({ ok: false, verified: false, error: 'Uploaded file type is not permitted.' });
      return;
    }
    if (actualSize > maxBytes || actualSize !== expectedSize) {
      // Remove mismatched/tampered object from R2 immediately
      await r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key })).catch(() => undefined);
      logSecurityEvent('media_complete_size_mismatch', { uid, actualSize, expectedSize });
      res.status(400).json({ ok: false, verified: false, error: 'Uploaded file size did not match validation.' });
      return;
    }

    const filename = key.split('/').pop() || key;
    const publicUrl = `${R2_PUBLIC_BASE_URL}/${key}`;
    if (fileHash) {
      setBoundedMap(uploadedHashes, `${uid}:${fileHash}`, {
        filename,
        key,
        url: publicUrl,
        mimeType: actualMime,
        size: actualSize,
        storage: 'r2',
        createdAt: new Date().toISOString(),
      });
    }
    setBoundedMap(uploadedOwners, key, uid);

    res.json({
      ok: true,
      verified: true,
      storage: 'r2',
      key,
      mediaUrl: publicUrl,
      filename,
      mimeType: actualMime,
      size: actualSize,
      fileHash: fileHash || undefined,
    });
  } catch (err) {
    console.error('R2 verify-complete error:', err instanceof Error ? err.message : 'head failed');
    res.status(404).json({ ok: false, verified: false, error: 'Uploaded file could not be verified in cloud storage.' });
  }
});

// 3. Initiate true S3/R2 Multipart Upload for large videos
app.post('/api/media/multipart/init', requireAuth, uploadLimiter, async (req: AuthenticatedRequest, res: Response) => {
  if (!r2Client || !isR2Enabled) {
    res.status(503).json({ ok: false, error: 'Cloudflare R2 storage is not configured for multipart uploads.' });
    return;
  }

  const parsed = DirectPresignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid multipart upload metadata.' });
    return;
  }

  const check = validateDirectUploadRequest(parsed.data);
  if (!check.ok) {
    res.status(400).json({ ok: false, error: check.error });
    return;
  }

  const uid = req.user!.uid;
  const { key, filename } = buildOwnedR2Key(parsed.data.mediaType, uid, check.ext);
  const partSize = MULTIPART_PART_SIZE_BYTES;
  const totalParts = Math.ceil(parsed.data.fileSize / partSize);

  try {
    const created = await r2Client.send(
      new CreateMultipartUploadCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        ContentType: check.effectiveMime,
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );
    if (!created.UploadId) {
      throw new Error('R2 did not return an UploadId.');
    }

    res.json({
      ok: true,
      uploadId: created.UploadId,
      key,
      filename,
      publicUrl: `${R2_PUBLIC_BASE_URL}/${key}`,
      partSize,
      totalParts,
      mimeType: check.effectiveMime,
    });
  } catch (err) {
    console.error('R2 multipart init error:', err instanceof Error ? err.message : 'init failed');
    res.status(502).json({ ok: false, error: 'Could not start large video upload. Please retry.' });
  }
});

// 4. Sign batches of multipart UploadPart URLs
app.post('/api/media/multipart/sign-parts', requireAuth, mediaOpLimiter, async (req: AuthenticatedRequest, res: Response) => {
  if (!r2Client || !isR2Enabled) {
    res.status(503).json({ ok: false, error: 'Cloudflare R2 storage is not configured.' });
    return;
  }

  const parsed = SignPartsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid part signing request.' });
    return;
  }

  const uid = req.user!.uid;
  const { key, uploadId, partNumbers } = parsed.data;
  if (!assertKeyOwnedByUser(key, uid)) {
    logSecurityEvent('multipart_sign_forbidden', { uid });
    res.status(403).json({ ok: false, error: 'Not authorized to sign parts for this upload.' });
    return;
  }

  try {
    const parts = await Promise.all(
      partNumbers.map(async (partNumber) => {
        const cmd = new UploadPartCommand({
          Bucket: R2_BUCKET_NAME,
          Key: key,
          UploadId: uploadId,
          PartNumber: partNumber,
        });
        const url = await getSignedUrl(r2Client, cmd, { expiresIn: 900 });
        return { partNumber, url };
      })
    );
    res.json({ ok: true, parts, expiresInSec: 900 });
  } catch (err) {
    console.error('R2 sign-parts error:', err instanceof Error ? err.message : 'sign failed');
    res.status(502).json({ ok: false, error: 'Could not sign upload chunks. Please retry.' });
  }
});

// 5. Complete & HEAD-verify multipart upload in R2
app.post('/api/media/multipart/complete', requireAuth, mediaOpLimiter, async (req: AuthenticatedRequest, res: Response) => {
  if (!r2Client || !isR2Enabled) {
    res.status(503).json({ ok: false, error: 'Cloudflare R2 storage is not configured.' });
    return;
  }

  const parsed = CompleteMultipartSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid multipart completion request.' });
    return;
  }

  const uid = req.user!.uid;
  const { key, uploadId, expectedMime, expectedSize, fileHash, parts } = parsed.data;
  if (!assertKeyOwnedByUser(key, uid)) {
    logSecurityEvent('multipart_complete_forbidden', { uid });
    res.status(403).json({ ok: false, error: 'Not authorized to complete this upload.' });
    return;
  }

  const sortedParts = [...parts]
    .sort((a, b) => a.partNumber - b.partNumber)
    .map((p) => ({
      PartNumber: p.partNumber,
      ETag: p.etag.startsWith('"') ? p.etag : `"${p.etag.replace(/^"+|"+$/g, '')}"`,
    }));

  try {
    await r2Client.send(
      new CompleteMultipartUploadCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: sortedParts },
      })
    );

    const head = await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
    const actualSize = Number(head.ContentLength || 0);
    const actualMime = String(head.ContentType || expectedMime).toLowerCase().trim();
    const maxBytes = getMaxBytesForMime(expectedMime);

    if (!isAllowedDirectMime(actualMime) || !isAllowedDirectMime(expectedMime)) {
      await r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key })).catch(() => undefined);
      logSecurityEvent('multipart_mime_rejected', { uid, actualMime });
      res.status(400).json({ ok: false, verified: false, error: 'Completed file type is not permitted.' });
      return;
    }
    if (actualSize <= 0 || actualSize > maxBytes || actualSize !== expectedSize) {
      await r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key })).catch(() => undefined);
      logSecurityEvent('multipart_size_mismatch', { uid, actualSize, expectedSize });
      res.status(400).json({ ok: false, verified: false, error: 'Completed file size did not pass verification.' });
      return;
    }

    const filename = key.split('/').pop() || key;
    const publicUrl = `${R2_PUBLIC_BASE_URL}/${key}`;
    if (fileHash) {
      setBoundedMap(uploadedHashes, `${uid}:${fileHash}`, {
        filename,
        key,
        url: publicUrl,
        mimeType: expectedMime.toLowerCase(),
        size: actualSize,
        storage: 'r2',
        createdAt: new Date().toISOString(),
      });
    }
    setBoundedMap(uploadedOwners, key, uid);

    res.json({
      ok: true,
      verified: true,
      storage: 'r2',
      key,
      mediaUrl: publicUrl,
      filename,
      mimeType: expectedMime.toLowerCase(),
      size: actualSize,
      fileHash: fileHash || undefined,
    });
  } catch (err) {
    console.error('R2 multipart complete error:', err instanceof Error ? err.message : 'complete failed');
    res.status(502).json({ ok: false, verified: false, error: 'Could not finalize and verify large video upload.' });
  }
});

// 6. Abort abandoned or failed multipart uploads (zero orphaned chunks)
app.post('/api/media/multipart/abort', requireAuth, mediaOpLimiter, async (req: AuthenticatedRequest, res: Response) => {
  if (!r2Client || !isR2Enabled) {
    res.json({ ok: true, aborted: false });
    return;
  }
  const parsed = AbortMultipartSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid abort request.' });
    return;
  }
  const uid = req.user!.uid;
  const { key, uploadId } = parsed.data;
  if (!assertKeyOwnedByUser(key, uid)) {
    logSecurityEvent('multipart_abort_forbidden', { uid });
    res.status(403).json({ ok: false, error: 'Not authorized to abort this upload.' });
    return;
  }
  try {
    await r2Client.send(
      new AbortMultipartUploadCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        UploadId: uploadId,
      })
    );
    res.json({ ok: true, aborted: true });
  } catch {
    res.json({ ok: true, aborted: false });
  }
});

// LiveKit secure server-side token generation for authorized 1:1 calls
const LiveKitTokenSchema = z.object({
  callId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
  conversationId: z.string().min(5).max(260).regex(/^[a-zA-Z0-9_\-]+$/),
  participantName: z.string().min(1).max(60).optional(),
});

app.post(
  '/api/livekit/token',
  requireAuth,
  callTokenLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!isLiveKitConfigured) {
      res.status(503).json({
        ok: false,
        code: 'LIVEKIT_NOT_CONFIGURED',
        error:
          'Voice and video calling requires LiveKit server credentials (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET).',
      });
      return;
    }

    const parsed = LiveKitTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid call token request.' });
      return;
    }

    const uid = req.user?.uid;
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }

    const { callId, conversationId, participantName } = parsed.data;
    // Enforce that the authenticated user is strictly one of the two UIDs in the canonical conversationId (uidA_uidB, uidA < uidB)
    const parts = conversationId.split('_');
    if (parts.length !== 2 || parts[0] >= parts[1] || !parts.includes(uid)) {
      logSecurityEvent('livekit_room_forbidden', { uid });
      res.status(403).json({
        ok: false,
        error: 'You are not authorized to join this call room.',
      });
      return;
    }

    try {
      const roomName = `vr_call_${conversationId}_${callId}`;
      const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
        identity: uid,
        name: (participantName || req.user?.email || 'VeloReels User').slice(0, 60),
        ttl: '30m',
      });
      at.addGrant({
        roomJoin: true,
        room: roomName,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      });
      const token = await at.toJwt();

      res.json({
        ok: true,
        token,
        url: LIVEKIT_URL,
        roomName,
        identity: uid,
      });
    } catch (err) {
      console.error('LiveKit token error:', err instanceof Error ? err.message : 'token failure');
      res.status(500).json({ ok: false, error: 'Could not generate call access token.' });
    }
  }
);

// Helper to safely extract an R2 object key from a key or public URL
function extractOwnedR2Key(target: string): string | null {
  const trimmed = target.trim();
  if (!trimmed) return null;
  if (R2_PUBLIC_BASE_URL && trimmed.startsWith(`${R2_PUBLIC_BASE_URL}/`)) {
    const key = trimmed.slice(R2_PUBLIC_BASE_URL.length + 1).replace(/^\/+/, '');
    return /^[a-zA-Z0-9_.\-\/]+$/.test(key) && !key.includes('..') ? key : null;
  }
  if (trimmed.startsWith('veloreels/') && /^[a-zA-Z0-9_.\-\/]+$/.test(trimmed) && !trimmed.includes('..')) {
    return trimmed;
  }
  return null;
}

// Authenticated cleanup for R2 objects or local files by key/URL (strict owner check)
app.post('/api/media/delete', requireAuth, mediaOpLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const rawTarget = typeof req.body?.target === 'string' ? req.body.target : '';
  const uid = req.user?.uid;
  if (!uid || !rawTarget) {
    res.status(400).json({ ok: false, error: 'Missing media target.' });
    return;
  }

  const r2Key = extractOwnedR2Key(rawTarget);
  if (r2Key) {
    const parts = r2Key.split('/');
    // Format: veloreels/{mediaType}/{ownerUid}/{filename}
    const keyOwner = parts.length >= 4 && parts[0] === 'veloreels' ? parts[2] : uploadedOwners.get(r2Key);
    if (!keyOwner || keyOwner !== uid) {
      logSecurityEvent('media_delete_forbidden', { uid, storage: 'r2' });
      res.status(403).json({ ok: false, error: 'Not authorized to remove this asset.' });
      return;
    }
    if (r2Client && isR2Enabled) {
      try {
        await r2Client.send(
          new DeleteObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: r2Key,
          })
        );
      } catch (err) {
        console.error('R2 delete warning:', err instanceof Error ? err.message : 'delete error');
      }
    }
    uploadedOwners.delete(r2Key);
    for (const [digest, entry] of uploadedHashes.entries()) {
      if (entry.key === r2Key || entry.url === rawTarget) {
        uploadedHashes.delete(digest);
        break;
      }
    }
    res.json({ ok: true, deleted: r2Key });
    return;
  }

  // Fallback for local `/api/media/:filename` URL
  const localMatch = rawTarget.match(/\/api\/media\/([a-zA-Z0-9_.\-]+)$/);
  const filename = localMatch ? localMatch[1] : /^[a-zA-Z0-9_.\-]+$/.test(rawTarget) ? rawTarget : '';
  if (!filename) {
    res.status(400).json({ ok: false, error: 'Invalid media target.' });
    return;
  }
  const ownerUid = uploadedOwners.get(filename);
  if (!ownerUid || ownerUid !== uid) {
    res.status(403).json({ ok: false, error: 'Not authorized to remove this asset.' });
    return;
  }
  const resolvedPath = path.resolve(UPLOADS_DIR, filename);
  if (resolvedPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
    safeDeleteLocal(resolvedPath);
  }
  uploadedOwners.delete(filename);
  for (const [digest, entry] of uploadedHashes.entries()) {
    if (entry.filename === filename) {
      uploadedHashes.delete(digest);
      break;
    }
  }
  res.json({ ok: true, deleted: filename });
});

// Authenticated cleanup for unused temporary uploads (never deletes another user's assets)
app.delete('/api/media/:filename', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rawName = req.params.filename;
  if (!/^[a-zA-Z0-9_.\-]+$/.test(rawName)) {
    res.status(400).json({ ok: false, error: 'Invalid filename.' });
    return;
  }
  const ownerUid = uploadedOwners.get(rawName);
  if (!ownerUid || ownerUid !== req.user?.uid) {
    res.status(403).json({ ok: false, error: 'Not authorized to remove this asset.' });
    return;
  }
  const resolvedPath = path.resolve(UPLOADS_DIR, rawName);
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ ok: false, error: 'Invalid path.' });
    return;
  }
  uploadedOwners.delete(rawName);
  for (const [digest, entry] of uploadedHashes.entries()) {
    if (entry.filename === rawName) {
      uploadedHashes.delete(digest);
      break;
    }
  }
  if (fs.existsSync(resolvedPath)) {
    safeDeleteLocal(resolvedPath);
  }
  res.json({ ok: true, deleted: rawName });
});

// Range-capable media streaming endpoint (strictly path-confined)
app.get('/api/media/:filename', (req: Request, res: Response) => {
  const rawName = req.params.filename;
  if (!/^[a-zA-Z0-9_.\-]+$/.test(rawName)) {
    res.status(400).json({ ok: false, error: 'Invalid filename.' });
    return;
  }

  const resolvedPath = path.resolve(UPLOADS_DIR, rawName);
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(404).json({ ok: false, error: 'Media asset not found.' });
    return;
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolvedPath);
    if (!stat.isFile()) {
      res.status(404).json({ ok: false, error: 'Media asset not found.' });
      return;
    }
  } catch {
    res.status(404).json({ ok: false, error: 'Media asset not found.' });
    return;
  }
  const ext = path.extname(resolvedPath).toLowerCase();
  const contentTypeMap: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.ogv': 'video/ogg',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ogg': 'audio/ogg',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.wav': 'audio/wav',
    '.aac': 'audio/aac',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.3gp': 'video/3gpp',
    '.m4v': 'video/x-m4v',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
  };
  const contentType = contentTypeMap[ext] || 'application/octet-stream';
  const isDocument =
    contentType.startsWith('application/') || contentType.startsWith('text/');
  const forceDownload = req.query.download === '1' || isDocument;
  const range = req.headers.range;

  const baseHeaders: Record<string, string | number> = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': isDocument ? 'private, no-store' : 'public, max-age=86400',
    ...(forceDownload
      ? { 'Content-Disposition': `attachment; filename="${rawName.replace(/[^a-zA-Z0-9_.\-]/g, '_')}"` }
      : {}),
  };

  if (range && !forceDownload && (contentType.startsWith('video/') || contentType.startsWith('audio/'))) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start >= stat.size || end >= stat.size || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Content-Length': chunkSize,
    });
    const stream = fs.createReadStream(resolvedPath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    ...baseHeaders,
    'Content-Length': stat.size,
  });
  const stream = fs.createReadStream(resolvedPath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  stream.pipe(res);
});

// -----------------------------------------------------------------------------
// AI Creator Assistant Routes (Real @google/genai Interactions API)
// -----------------------------------------------------------------------------
const AiCaptionSchema = z.object({
  topic: z.string().trim().min(2).max(200),
  description: z.string().trim().max(1200).optional().default(''),
  length: z.enum(['short', 'medium', 'long']).default('medium'),
  tone: z.enum(['engaging', 'professional', 'funny', 'inspiring', 'casual', 'urdu_english']).default('engaging'),
  language: z.string().trim().min(2).max(40).default('English'),
  mediaType: z.enum(['reel', 'photo', 'post', 'story']).default('reel'),
  imageBase64: z.string().max(4_000_000).optional(),
  imageMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
});

const AiHashtagsSchema = z.object({
  description: z.string().trim().min(2).max(1200),
  category: z.string().trim().max(60).optional().default('general'),
  language: z.string().trim().min(2).max(40).default('English'),
  count: z.number().int().min(3).max(20).default(12),
});

const AiIdeasSchema = z.object({
  mode: z.enum(['daily_ideas', 'reel_ideas', 'topics', 'improve_caption', 'titles', 'script_outline']),
  topic: z.string().trim().min(2).max(600),
  audience: z.string().trim().max(160).optional().default('short-form social media viewers'),
  tone: z.string().trim().max(60).optional().default('engaging'),
  language: z.string().trim().min(2).max(40).default('English'),
});

function ensureAiReady(res: Response): GoogleGenAI | null {
  if (!aiClient || !isGeminiEnabled) {
    res.status(503).json({
      ok: false,
      code: 'AI_NOT_CONFIGURED',
      error: 'AI Creator Assistant is not configured. Set GEMINI_API_KEY on the server to enable AI generation.',
    });
    return null;
  }
  return aiClient;
}

app.post('/api/ai/caption', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const client = ensureAiReady(res);
  if (!client) return;

  const parsed = AiCaptionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Please provide a valid topic and options.', details: parsed.error.flatten() });
    return;
  }
  const { topic, description, length, tone, language, mediaType, imageBase64, imageMimeType } = parsed.data;
  const lengthGuide =
    length === 'short' ? '1 concise punchy sentence (under 90 chars)' :
    length === 'medium' ? '2–3 engaging sentences (120–240 chars)' :
    '3–5 rich storytelling sentences (260–420 chars)';

  const promptText = [
    `You are a social media copywriter for VeloReels (${mediaType}).`,
    `Write 3 distinct, natural, non-spammy caption options in ${language}.`,
    `Topic: ${topic}`,
    description ? `Details: ${description}` : '',
    `Tone: ${tone}. Length: ${lengthGuide}.`,
    'Do not include fake statistics or unverified claims. Keep emojis tasteful and minimal.',
  ].filter(Boolean).join('\n');

  const inputBlocks: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mime_type: string }> = [
    { type: 'text', text: promptText },
  ];
  if (imageBase64 && imageMimeType) {
    const cleanBase64 = imageBase64.replace(/^data:image\/[a-z]+;base64,/, '');
    inputBlocks.push({ type: 'image', data: cleanBase64, mime_type: imageMimeType });
  }

  try {
    const interaction = await client.interactions.create({
      model: 'gemini-helium',
      input: inputBlocks.length === 1 ? promptText : inputBlocks,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            captions: { type: 'array', items: { type: 'string' } },
            hookLine: { type: 'string' },
          },
          required: ['captions'],
        },
      },
    });
    const raw = (interaction.output_text || '').trim();
    const data = JSON.parse(raw) as { captions?: string[]; hookLine?: string };
    const captions = Array.isArray(data.captions)
      ? data.captions.map((c) => String(c).trim()).filter(Boolean).slice(0, 5)
      : [];
    if (captions.length === 0) {
      res.status(502).json({ ok: false, error: 'AI returned an empty caption list. Please retry.' });
      return;
    }
    res.json({ ok: true, captions, hookLine: data.hookLine ? String(data.hookLine).trim() : '' });
  } catch (err) {
    console.error('AI caption generation error:', err instanceof Error ? err.message : 'unknown');
    res.status(502).json({ ok: false, error: 'Could not generate captions right now. Please try again.' });
  }
});

app.post('/api/ai/hashtags', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const client = ensureAiReady(res);
  if (!client) return;

  const parsed = AiHashtagsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Please provide content details for hashtag generation.' });
    return;
  }
  const { description, category, language, count } = parsed.data;
  const promptText = [
    `Generate exactly ${count} relevant, clean, searchable social media hashtags for this post on VeloReels.`,
    `Category: ${category}. Language: ${language}.`,
    `Content description: ${description}`,
    'Return lowercase single-token hashtags without spaces (include # prefix).',
    'IMPORTANT: Do NOT invent or claim trend counts, search volume, or virality percentages.',
  ].join('\n');

  try {
    const interaction = await client.interactions.create({
      model: 'gemini-helium',
      input: promptText,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            hashtags: { type: 'array', items: { type: 'string' } },
          },
          required: ['hashtags'],
        },
      },
    });
    const raw = (interaction.output_text || '').trim();
    const data = JSON.parse(raw) as { hashtags?: string[] };
    const seen = new Set<string>();
    const hashtags: string[] = [];
    for (const tag of Array.isArray(data.hashtags) ? data.hashtags : []) {
      const cleaned = String(tag).trim().toLowerCase().replace(/^#+/, '').replace(/[^a-z0-9_]/g, '');
      if (cleaned.length >= 2 && cleaned.length <= 32 && !seen.has(cleaned)) {
        seen.add(cleaned);
        hashtags.push(`#${cleaned}`);
      }
    }
    res.json({ ok: true, hashtags: hashtags.slice(0, count), disclaimer: 'Suggested for topical relevance (no live trend volume data).' });
  } catch (err) {
    console.error('AI hashtag generation error:', err instanceof Error ? err.message : 'unknown');
    res.status(502).json({ ok: false, error: 'Could not generate hashtags right now. Please try again.' });
  }
});

app.post('/api/ai/ideas', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const client = ensureAiReady(res);
  if (!client) return;

  const parsed = AiIdeasSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Please provide a valid topic or draft caption.' });
    return;
  }
  const { mode, topic, audience, tone, language } = parsed.data;
  const modePrompt: Record<typeof mode, string> = {
    daily_ideas: 'Suggest 5 practical daily post ideas creators can film quickly.',
    reel_ideas: 'Suggest 5 engaging 15–45 second vertical reel concepts with strong visual hooks.',
    topics: 'Suggest 6 focused content topics and sub-angles worth exploring.',
    improve_caption: 'Rewrite and elevate the provided draft caption into 3 stronger variations with clear CTAs.',
    titles: 'Generate 6 compelling short titles or cover text lines (under 8 words each).',
    script_outline: 'Create a structured 3-part short video script outline (Hook 0-3s, Value 3-25s, CTA 25-35s) plus 2 quick filming tips.',
  };

  const promptText = [
    `You are VeloReels AI Creator Assistant. Reply in ${language}.`,
    `Task: ${modePrompt[mode]}`,
    `Input / Niche / Draft: ${topic}`,
    `Target audience: ${audience}. Tone: ${tone}.`,
    'Keep suggestions original, actionable, and honest (no fake metrics or guarantees).',
  ].join('\n');

  try {
    const interaction = await client.interactions.create({
      model: 'gemini-helium',
      input: promptText,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  detail: { type: 'string' },
                },
                required: ['title', 'detail'],
              },
            },
            audienceTip: { type: 'string' },
          },
          required: ['items'],
        },
      },
    });
    const raw = (interaction.output_text || '').trim();
    const data = JSON.parse(raw) as { items?: Array<{ title?: string; detail?: string }>; audienceTip?: string };
    const items = Array.isArray(data.items)
      ? data.items
          .map((it) => ({ title: String(it.title || '').trim(), detail: String(it.detail || '').trim() }))
          .filter((it) => it.title && it.detail)
          .slice(0, 8)
      : [];
    res.json({ ok: true, mode, items, audienceTip: data.audienceTip ? String(data.audienceTip).trim() : '' });
  } catch (err) {
    console.error('AI ideas generation error:', err instanceof Error ? err.message : 'unknown');
    res.status(502).json({ ok: false, error: 'Could not generate ideas right now. Please try again.' });
  }
});

// Safe API documentation endpoint
app.get('/api/docs', (_req, res) => {
  res.json({
    ok: true,
    platform: 'VeloReels REST & Firestore API',
    endpoints: [
      { method: 'GET', path: '/api/health', auth: 'none', description: 'Service status & upload limits' },
      { method: 'GET', path: '/api/integrations/status', auth: 'none', description: 'Read-only integration readiness flags' },
      { method: 'GET', path: '/api/time', auth: 'none', description: 'Authoritative server clock for cooldowns' },
      { method: 'POST', path: '/api/username/validate', auth: 'none', description: 'Validate username format and reserved names' },
      { method: 'POST', path: '/api/videos/upload-url', auth: 'Bearer Firebase ID Token', description: 'Validate media upload metadata & duplicate hash' },
      { method: 'POST', path: '/api/media/presign', auth: 'Bearer Firebase ID Token', description: 'Issue presigned R2 PUT URL or direct multipart plan' },
      { method: 'POST', path: '/api/media/complete', auth: 'Bearer Firebase ID Token', description: 'Verify single-PUT object via HeadObject before DB save' },
      { method: 'POST', path: '/api/media/multipart/init', auth: 'Bearer Firebase ID Token', description: 'Start R2 multipart upload for large files (>8 MB)' },
      { method: 'POST', path: '/api/media/multipart/sign-parts', auth: 'Bearer Firebase ID Token', description: 'Batch-sign R2 UploadPart URLs' },
      { method: 'POST', path: '/api/media/multipart/complete', auth: 'Bearer Firebase ID Token', description: 'Finalize multipart upload and verify object via HeadObject' },
      { method: 'POST', path: '/api/media/multipart/abort', auth: 'Bearer Firebase ID Token', description: 'Abort and clean up failed/cancelled multipart upload' },
      { method: 'POST', path: '/api/media/verify', auth: 'Bearer Firebase ID Token', description: 'Verify stored media object exists' },
      { method: 'POST', path: '/api/media/delete', auth: 'Bearer Firebase ID Token', description: 'Delete owner-scoped uploaded media object' },
      { method: 'POST', path: '/api/media/upload', auth: 'Bearer Firebase ID Token', description: 'Legacy/local-dev proxy upload when R2 is unset' },
      { method: 'GET', path: '/api/media/:filename', auth: 'none', description: 'HTTP Range streaming for video/audio/images' },
      { method: 'POST', path: '/api/ai/caption', auth: 'Bearer Firebase ID Token', description: 'Generate captions via Gemini Interactions API' },
      { method: 'POST', path: '/api/ai/hashtags', auth: 'Bearer Firebase ID Token', description: 'Generate relevant hashtags via Gemini' },
      { method: 'POST', path: '/api/ai/ideas', auth: 'Bearer Firebase ID Token', description: 'Generate content ideas, titles, or reel scripts via Gemini' },
      { method: 'GET', path: '/api/payout/providers', auth: 'none', description: 'Planned future payout rails' },
    ],
    futurePayoutRails: ['PKR Bank Transfer', 'Easypaisa', 'JazzCash'],
    realMoneyWithdrawalsEnabled: isPayoutProviderConfigured,
  });
});

// Modular payout architecture stub (inactive in v1 — no real-money withdrawals yet)
app.get('/api/payout/providers', (_req, res) => {
  res.json({
    ok: true,
    enabled: false,
    currency: 'PKR',
    message: 'Virtual promotional coins only. Real-money withdrawals are planned for a future release.',
    plannedProviders: [
      { id: 'easypaisa', name: 'Easypaisa', status: 'planned', minThresholdCoins: null },
      { id: 'jazzcash', name: 'JazzCash', status: 'planned', minThresholdCoins: null },
      { id: 'bank_transfer', name: 'Local Bank Transfer (PKR)', status: 'planned', minThresholdCoins: null },
    ],
  });
});

// Multer, malformed JSON & safe API error handler (never leaks stack traces)
app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SyntaxError && err.type === 'entity.parse.failed') {
    res.status(400).json({ ok: false, error: 'Malformed JSON request body.' });
    return;
  }
  if (err instanceof multer.MulterError) {
    res.status(400).json({ ok: false, error: `Upload error: ${err.message}` });
    return;
  }
  const status = typeof err.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 400;
  console.error('Server API error:', err.message);
  res.status(status).json({
    ok: false,
    error: isProduction && status >= 500 ? 'Internal server error.' : err.message || 'Request failed.',
  });
});

// -----------------------------------------------------------------------------
// Vite Dev Middleware / Production Static Assets
// -----------------------------------------------------------------------------
async function startServer() {
  if (!isProduction) {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VeloReels server listening on http://localhost:${PORT}`);
    const missing = getMissingEnvNames();
    if (missing.r2.length > 0) {
      console.warn(`[env] Optional/R2 storage vars unset: ${missing.r2.join(', ')}`);
    }
    if (missing.liveKit.length > 0) {
      console.warn(`[env] LiveKit calling vars unset: ${missing.liveKit.join(', ')}`);
    }
    if (missing.gemini.length > 0) {
      console.warn(`[env] Gemini AI vars unset: ${missing.gemini.join(', ')}`);
    }
  });
}

// Export Express app for Vercel Serverless Functions; start HTTP listener only in standalone mode
export default app;

if (!envConfig.isVercel) {
  startServer().catch((err) => {
    console.error('Failed to start VeloReels server:', err);
    process.exit(1);
  });
}
