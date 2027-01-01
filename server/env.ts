import dotenv from 'dotenv';

// Load local .env file when present (no-op on Vercel/cloud where env vars are injected)
dotenv.config();

function readString(name: string): string {
  return (process.env[name] || '').trim();
}

function readClampedInt(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name]);
  const val = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
  return Math.min(Math.max(val, min), max);
}

const r2AccountId = readString('R2_ACCOUNT_ID');
const r2PublicBaseUrl = readString('R2_PUBLIC_BASE_URL').replace(/\/+$/, '');
const r2EndpointOverride = readString('S3_CLIENT').replace(/\/+$/, '');
const r2Endpoint = r2EndpointOverride || (r2AccountId ? `https://${r2AccountId}.r2.cloudflarestorage.com` : '');
const r2AccessKeyId = readString('R2_ACCESS_KEY_ID');
const r2SecretAccessKey = readString('R2_SECRET_ACCESS_KEY');
const r2BucketName = readString('R2_BUCKET_NAME');

const liveKitUrl = readString('LIVEKIT_URL');
const liveKitApiKey = readString('LIVEKIT_API_KEY');
const liveKitApiSecret = readString('LIVEKIT_API_SECRET');

const cfStreamAccountId = readString('CLOUDFLARE_STREAM_ACCOUNT_ID');
const cfStreamToken = readString('CLOUDFLARE_STREAM_TOKEN');

const geminiApiKey = readString('GEMINI_API_KEY');
const turnServerUrl = readString('TURN_SERVER_URL');
const payoutProviderName = readString('PAYOUT_PROVIDER_NAME');
const payoutProviderKey = readString('PAYOUT_PROVIDER_KEY');
const schedulerWorkerUrl = readString('SCHEDULER_WORKER_URL');
const smsProviderKey = readString('SMS_PROVIDER_KEY') || readString('TWILIO_ACCOUNT_SID');

export const envConfig = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: readString('NODE_ENV') || 'development',
  isProduction: readString('NODE_ENV') === 'production',
  isVercel: Boolean(process.env.VERCEL),
  appUrl: readString('APP_URL').replace(/\/+$/, ''),
  allowedOrigins: new Set(
    readString('ALLOWED_ORIGINS')
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  ),
  r2: {
    accountId: r2AccountId,
    accessKeyId: r2AccessKeyId,
    secretAccessKey: r2SecretAccessKey,
    bucketName: r2BucketName,
    publicBaseUrl: r2PublicBaseUrl,
    endpoint: r2Endpoint,
    enabled: Boolean(
      r2Endpoint && r2AccessKeyId && r2SecretAccessKey && r2BucketName && r2PublicBaseUrl
    ),
  },
  gemini: {
    apiKey: geminiApiKey,
    enabled: Boolean(geminiApiKey),
  },
  liveKit: {
    url: liveKitUrl,
    apiKey: liveKitApiKey,
    apiSecret: liveKitApiSecret,
    enabled: Boolean(liveKitUrl && liveKitApiKey && liveKitApiSecret),
  },
  cloudflareStream: {
    accountId: cfStreamAccountId,
    token: cfStreamToken,
    enabled: Boolean(cfStreamAccountId && cfStreamToken),
  },
  turnServer: {
    url: turnServerUrl,
    enabled: Boolean(turnServerUrl),
  },
  payouts: {
    providerName: payoutProviderName,
    providerKey: payoutProviderKey,
    enabled: Boolean(payoutProviderName && payoutProviderKey),
  },
  scheduler: {
    workerUrl: schedulerWorkerUrl,
    enabled: Boolean(schedulerWorkerUrl),
  },
  sms: {
    enabled: Boolean(smsProviderKey),
  },
  limits: {
    maxVideoMb: readClampedInt('MAX_VIDEO_UPLOAD_MB', 100, 5, 100),
    maxImageMb: readClampedInt('MAX_IMAGE_UPLOAD_MB', 10, 1, 25),
    maxAudioMb: readClampedInt('MAX_AUDIO_UPLOAD_MB', 15, 1, 25),
    maxDocMb: readClampedInt('MAX_DOC_UPLOAD_MB', 10, 1, 20),
  },
};

/**
 * Returns missing environment variable NAMES only (never prints or returns secret values).
 */
export function getMissingEnvNames(): { r2: string[]; liveKit: string[]; gemini: string[] } {
  const r2: string[] = [];
  if (!envConfig.r2.endpoint) r2.push('R2_ACCOUNT_ID (or S3_CLIENT)');
  if (!envConfig.r2.accessKeyId) r2.push('R2_ACCESS_KEY_ID');
  if (!envConfig.r2.secretAccessKey) r2.push('R2_SECRET_ACCESS_KEY');
  if (!envConfig.r2.bucketName) r2.push('R2_BUCKET_NAME');
  if (!envConfig.r2.publicBaseUrl) r2.push('R2_PUBLIC_BASE_URL');

  const liveKit: string[] = [];
  if (!envConfig.liveKit.url) liveKit.push('LIVEKIT_URL');
  if (!envConfig.liveKit.apiKey) liveKit.push('LIVEKIT_API_KEY');
  if (!envConfig.liveKit.apiSecret) liveKit.push('LIVEKIT_API_SECRET');

  const gemini: string[] = [];
  if (!envConfig.gemini.apiKey) gemini.push('GEMINI_API_KEY');

  return { r2, liveKit, gemini };
}
