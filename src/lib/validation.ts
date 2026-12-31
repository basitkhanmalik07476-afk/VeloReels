import type { FilterPreset } from '../types.ts';

export const FILTER_PRESETS: Record<
  FilterPreset,
  { label: string; cssFilter: string; description: string }
> = {
  natural: { label: 'Natural', cssFilter: 'none', description: 'Balanced original tones' },
  vintage: {
    label: 'Vintage',
    cssFilter: 'sepia(0.38) contrast(0.95) brightness(1.03) saturate(0.85)',
    description: 'Warm nostalgic film grain feel',
  },
  warm: {
    label: 'Warm',
    cssFilter: 'sepia(0.2) saturate(1.25) brightness(1.05)',
    description: 'Golden hour warmth',
  },
  cool: {
    label: 'Cool',
    cssFilter: 'hue-rotate(15deg) saturate(1.08) brightness(1.02) contrast(1.04)',
    description: 'Crisp slate blue cast',
  },
  bw: {
    label: 'Black & White',
    cssFilter: 'grayscale(1) contrast(1.12)',
    description: 'Classic monochrome contrast',
  },
  cinematic: {
    label: 'Cinematic',
    cssFilter: 'contrast(1.18) saturate(0.88) brightness(0.94)',
    description: 'Rich theatrical shadows',
  },
  bright: {
    label: 'Bright',
    cssFilter: 'brightness(1.16) contrast(1.03) saturate(1.1)',
    description: 'Clean airy highlights',
  },
  contrast: {
    label: 'Contrast',
    cssFilter: 'contrast(1.32) saturate(1.12)',
    description: 'Punchy dynamic range',
  },
};

export function getDayKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function sanitizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 24);
}

export function generateReferralCode(seed: string): string {
  const clean = seed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(4, 'V');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 4; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `${clean}${suffix}`;
}

export function extractHashtags(caption: string): string[] {
  const matches = caption.match(/#[a-zA-Z0-9_]{1,30}/g) || [];
  const unique = Array.from(new Set(matches.map((tag) => tag.toLowerCase())));
  return unique.slice(0, 10);
}

export function formatCompactNumber(num: number): string {
  if (!Number.isFinite(num)) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(num);
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  let date: Date;
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (typeof ts === 'string' || typeof ts === 'number') {
    date = new Date(ts);
  } else {
    return 'Just now';
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function makeSafeId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '');
}

export function isValidSafeUrl(url: string): boolean {
  if (!url) return false;
  return url.startsWith('https://') || url.startsWith('/api/media/') || url.startsWith('/src/assets/');
}

export const DEFAULT_REWARD_RULES = {
  signupReward: 100,
  dailyLoginReward: 25,
  videoWatchReward: 10,
  likeReward: 2,
  commentReward: 5,
  referralReward: 150,
  referralsEnabled: true,
  inviterReward: 100,
  newUserReferralReward: 50,
  referralRequireVerified: true,
  dailyEarnLimit: 500,
  minVideoDurationSec: 15,
  maxVideoDurationSec: 45,
};
