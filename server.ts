import express, { type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { z } from 'zod';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize Firebase Admin ONLY for cryptographic ID token verification (zero IAM required)
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Trust reverse proxy in hosted container for accurate client IPs in rate limiting
app.set('trust proxy', 1);

// Secure headers compatible with iframe preview (no X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '2mb' }));

// Persistent local media upload directory (abstraction for future Cloudflare R2 signed URLs)
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Track uploaded hashes in memory for duplicate upload prevention
const uploadedHashes = new Map<string, { filename: string; url: string; mimeType: string; size: number; createdAt: string }>();
// Track which authenticated user uploaded each file so safe rollback cleanup can never delete another user's assets
const uploadedOwners = new Map<string, string>();
// Strict image formats allowed for profile avatars & covers
const PROFILE_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Upload limits configurable via env
const MAX_VIDEO_MB = Math.min(Math.max(Number(process.env.MAX_VIDEO_UPLOAD_MB) || 50, 5), 100);
const MAX_IMAGE_MB = Math.min(Math.max(Number(process.env.MAX_IMAGE_UPLOAD_MB) || 10, 1), 25);

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
]);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

// Rate limiters
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many requests. Please slow down.' },
});

const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Upload limit reached. Please wait a few minutes.' },
});

app.use('/api', apiLimiter);

// Auth middleware verifying Firebase ID token cryptographically
interface AuthenticatedRequest extends Request {
  user?: {
    uid: string;
    email?: string;
    emailVerified: boolean;
  };
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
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
    };
    next();
  } catch {
    res.status(401).json({ ok: false, error: 'Invalid or expired session token.' });
  }
}

// Configure Multer disk storage with strict filename sanitization
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = MIME_TO_EXT[file.mimetype] || '.bin';
    const rawType = String((req.body as { mediaType?: string } | undefined)?.mediaType || '');
    const prefix = rawType === 'avatar' ? 'avatar_' : rawType === 'cover' ? 'cover_' : rawType === 'story' ? 'story_' : '';
    const safeId = `${prefix}${Date.now()}_${crypto.randomBytes(10).toString('hex')}${ext}`;
    cb(null, safeId);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_VIDEO_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_VIDEO_MIMES.has(file.mimetype) || ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported media format. Upload MP4, WebM, MOV, JPEG, PNG, or WebP.'));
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
    storageMode: process.env.R2_BUCKET_NAME ? 'cloudflare_r2_configured' : 'local_media_gateway',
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

app.post('/api/username/validate', (req: Request, res: Response) => {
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
  mediaType: z.enum(['reel', 'photo', 'post', 'avatar', 'cover', 'story']),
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
  const isVideo = mediaType === 'reel' || (mediaType === 'story' && ALLOWED_VIDEO_MIMES.has(mimeType)) || (mediaType === 'post' && ALLOWED_VIDEO_MIMES.has(mimeType));
  const isProfileImage = mediaType === 'avatar' || mediaType === 'cover';

  if (mediaType === 'reel' && !ALLOWED_VIDEO_MIMES.has(mimeType)) {
    res.status(400).json({ ok: false, error: 'Reels must be MP4, WebM, MOV, or OGG video.' });
    return;
  }
  if (isProfileImage && !PROFILE_IMAGE_MIMES.has(mimeType)) {
    res.status(400).json({ ok: false, error: 'Profile and cover images must be JPG, PNG, or WebP.' });
    return;
  }
  if (!isVideo && !isProfileImage && !ALLOWED_IMAGE_MIMES.has(mimeType)) {
    res.status(400).json({ ok: false, error: 'Unsupported format. Upload JPG, PNG, WebP, GIF, MP4, WebM, or MOV.' });
    return;
  }

  const maxBytes = (isVideo ? MAX_VIDEO_MB : MAX_IMAGE_MB) * 1024 * 1024;
  if (fileSize > maxBytes) {
    res.status(400).json({
      ok: false,
      error: `File exceeds the ${isVideo ? MAX_VIDEO_MB : MAX_IMAGE_MB} MB upload limit.`,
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

  if (fileHash && uploadedHashes.has(fileHash)) {
    const existing = uploadedHashes.get(fileHash)!;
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
    provider: process.env.R2_BUCKET_NAME ? 'cloudflare_r2_ready' : 'local_media_gateway',
    expiresInSec: 300,
    maxBytes,
  });
});

// Real multipart media upload endpoint with hash deduplication & reel duration validation
app.post(
  '/api/media/upload',
  requireAuth,
  uploadLimiter,
  upload.single('file'),
  (req: AuthenticatedRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ ok: false, error: 'No media file attached.' });
      return;
    }

    const mediaType = String(req.body?.mediaType || 'reel');
    const durationSec = Number(req.body?.durationSec || 0);
    const isVideo = ALLOWED_VIDEO_MIMES.has(file.mimetype);

    if (mediaType === 'reel') {
      if (!isVideo) {
        fs.unlink(file.path, () => undefined);
        res.status(400).json({ ok: false, error: 'Reels must be a video file.' });
        return;
      }
      if (!Number.isFinite(durationSec) || durationSec < 15 || durationSec > 45) {
        fs.unlink(file.path, () => undefined);
        res.status(400).json({ ok: false, error: 'Reels must be between 15 and 45 seconds.' });
        return;
      }
    }

    const isProfileImage = mediaType === 'avatar' || mediaType === 'cover';
    if (isProfileImage && !PROFILE_IMAGE_MIMES.has(file.mimetype)) {
      fs.unlink(file.path, () => undefined);
      res.status(400).json({ ok: false, error: 'Profile and cover images must be JPG, PNG, or WebP.' });
      return;
    }

    if (!isVideo && file.size > MAX_IMAGE_MB * 1024 * 1024) {
      fs.unlink(file.path, () => undefined);
      res.status(400).json({ ok: false, error: `Image exceeds ${MAX_IMAGE_MB} MB limit.` });
      return;
    }

    // Compute SHA-256 hash to prevent duplicate uploads
    const hash = crypto.createHash('sha256');
    const fileBuffer = fs.readFileSync(file.path);
    hash.update(fileBuffer);
    const digest = hash.digest('hex');

    const mediaUrl = `/api/media/${file.filename}`;
    const existing = uploadedHashes.get(digest);
    if (existing) {
      fs.unlink(file.path, () => undefined);
      res.json({
        ok: true,
        duplicate: true,
        mediaUrl: existing.url,
        filename: existing.filename,
        mimeType: existing.mimeType,
        size: existing.size,
        fileHash: digest,
      });
      return;
    }

    uploadedHashes.set(digest, {
      filename: file.filename,
      url: mediaUrl,
      mimeType: file.mimetype,
      size: file.size,
      createdAt: new Date().toISOString(),
    });
    if (req.user?.uid) {
      uploadedOwners.set(file.filename, req.user.uid);
    }

    res.status(201).json({
      ok: true,
      duplicate: false,
      mediaUrl,
      filename: file.filename,
      mimeType: file.mimetype,
      size: file.size,
      fileHash: digest,
    });
  }
);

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
    fs.unlink(resolvedPath, () => undefined);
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
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
    res.status(404).json({ ok: false, error: 'Media asset not found.' });
    return;
  }

  const stat = fs.statSync(resolvedPath);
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
  };
  const contentType = contentTypeMap[ext] || 'application/octet-stream';
  const range = req.headers.range;

  if (range && contentType.startsWith('video/')) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start >= stat.size || end >= stat.size || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=86400',
    });
    fs.createReadStream(resolvedPath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': stat.size,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
  });
  fs.createReadStream(resolvedPath).pipe(res);
});

// Safe API documentation endpoint
app.get('/api/docs', (_req, res) => {
  res.json({
    ok: true,
    platform: 'VeloReels REST & Firestore API',
    endpoints: [
      { method: 'GET', path: '/api/health', auth: 'none', description: 'Service status & upload limits' },
      { method: 'GET', path: '/api/time', auth: 'none', description: 'Authoritative server clock for cooldowns' },
      { method: 'POST', path: '/api/username/validate', auth: 'none', description: 'Validate username format and reserved names' },
      { method: 'POST', path: '/api/videos/upload-url', auth: 'Bearer Firebase ID Token', description: 'Validate reel duration (15-45s), MIME, size & duplicate hash' },
      { method: 'POST', path: '/api/media/upload', auth: 'Bearer Firebase ID Token', description: 'Upload validated video or image asset (max 50MB video / 10MB image)' },
      { method: 'GET', path: '/api/media/:filename', auth: 'none', description: 'HTTP Range streaming for reels and images' },
      { method: 'GET', path: '/api/payout/providers', auth: 'none', description: 'Planned future payout rails (inactive in v1)' },
    ],
    futurePayoutRails: ['PKR Bank Transfer', 'Easypaisa', 'JazzCash'],
    realMoneyWithdrawalsEnabled: false,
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

// Multer & API error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ ok: false, error: `Upload error: ${err.message}` });
    return;
  }
  console.error('Server API error:', err.message);
  res.status(400).json({ ok: false, error: err.message || 'Request failed.' });
});

// -----------------------------------------------------------------------------
// Vite Dev Middleware / Production Static Assets
// -----------------------------------------------------------------------------
async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
  });
}

startServer().catch((err) => {
  console.error('Failed to start VeloReels server:', err);
  process.exit(1);
});
