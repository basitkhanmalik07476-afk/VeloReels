import type { PublicProfile } from '../types.ts';

export const USERNAME_COOLDOWN_DAYS = 30;
export const USERNAME_COOLDOWN_MS = USERNAME_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
export const MIN_USERNAME_LENGTH = 3;
export const MAX_USERNAME_LENGTH = 24;

export const RESERVED_USERNAMES = new Set<string>([
  'admin',
  'administrator',
  'superadmin',
  'super_admin',
  'moderator',
  'mod',
  'support',
  'help',
  'official',
  'veloreels',
  'veloreel',
  'staff',
  'system',
  'root',
  'security',
  'billing',
  'wallet',
  'rewards',
  'explore',
  'discover',
  'reels',
  'feed',
  'home',
  'create',
  'studio',
  'tasks',
  'referrals',
  'notifications',
  'profile',
  'settings',
  'account',
  'login',
  'signup',
  'signin',
  'logout',
  'api',
  'null',
  'undefined',
  'anonymous',
  'verified',
  'team',
  'press',
  'legal',
  'privacy',
  'terms',
]);

export interface UsernameValidationResult {
  valid: boolean;
  normalized: string;
  code?: 'EMPTY' | 'TOO_SHORT' | 'TOO_LONG' | 'INVALID_CHARS' | 'INVALID_UNDERSCORE' | 'RESERVED';
  error?: string;
}

/**
 * Validates and normalizes a username candidate (case-insensitive, trims outer whitespace).
 * Rejects reserved names, interior spaces, invalid characters, and leading/trailing/double underscores.
 */
export function validateUsernameInput(raw: string): UsernameValidationResult {
  const trimmed = raw.trim().replace(/^@+/, '');
  const normalized = trimmed.toLowerCase();

  if (!normalized) {
    return { valid: false, normalized: '', code: 'EMPTY', error: 'Username is required.' };
  }
  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_CHARS',
      error: 'Username cannot contain spaces.',
    };
  }
  if (!/^[a-z0-9_]+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_CHARS',
      error: 'Use only letters, numbers, and underscores (_).',
    };
  }
  if (normalized.length < MIN_USERNAME_LENGTH) {
    return {
      valid: false,
      normalized,
      code: 'TOO_SHORT',
      error: `Username must be at least ${MIN_USERNAME_LENGTH} characters.`,
    };
  }
  if (normalized.length > MAX_USERNAME_LENGTH) {
    return {
      valid: false,
      normalized,
      code: 'TOO_LONG',
      error: `Username must be ${MAX_USERNAME_LENGTH} characters or fewer.`,
    };
  }
  if (normalized.startsWith('_') || normalized.endsWith('_') || normalized.includes('__')) {
    return {
      valid: false,
      normalized,
      code: 'INVALID_UNDERSCORE',
      error: 'Underscores cannot be at the start, end, or repeated in a row.',
    };
  }
  if (RESERVED_USERNAMES.has(normalized)) {
    return {
      valid: false,
      normalized,
      code: 'RESERVED',
      error: 'This username is reserved and cannot be used.',
    };
  }

  return { valid: true, normalized };
}

export function timestampToMs(val: unknown): number | null {
  if (!val) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms : null;
  }
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object' && val !== null) {
    if ('toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
      return (val as { toMillis: () => number }).toMillis();
    }
    if ('seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
      const s = (val as { seconds: number }).seconds;
      const ns = 'nanoseconds' in val && typeof (val as { nanoseconds: number }).nanoseconds === 'number'
        ? (val as { nanoseconds: number }).nanoseconds
        : 0;
      return s * 1000 + Math.floor(ns / 1_000_000);
    }
  }
  return null;
}

export interface UsernameCooldownStatus {
  eligible: boolean;
  hasChangedBefore: boolean;
  remainingDays: number;
  remainingMs: number;
  lastChangedDate: Date | null;
  nextEligibleDate: Date | null;
}

/**
 * Computes username change eligibility using a server-provided timestamp (`serverNowMs`),
 * never relying on the user's device clock.
 */
export function getUsernameCooldownStatus(
  profile: Pick<PublicProfile, 'usernameChangedAt' | 'usernameNextChangeAt'>,
  serverNowMs: number
): UsernameCooldownStatus {
  const changedAtMs = timestampToMs(profile.usernameChangedAt);
  const storedNextMs = timestampToMs(profile.usernameNextChangeAt);

  if (changedAtMs === null && storedNextMs === null) {
    return {
      eligible: true,
      hasChangedBefore: false,
      remainingDays: 0,
      remainingMs: 0,
      lastChangedDate: null,
      nextEligibleDate: null,
    };
  }

  const authoritativeNextMs = Math.max(
    changedAtMs !== null ? changedAtMs + USERNAME_COOLDOWN_MS : 0,
    storedNextMs ?? 0
  );

  const remainingMs = Math.max(0, authoritativeNextMs - serverNowMs);
  if (remainingMs <= 0) {
    return {
      eligible: true,
      hasChangedBefore: true,
      remainingDays: 0,
      remainingMs: 0,
      lastChangedDate: changedAtMs !== null ? new Date(changedAtMs) : null,
      nextEligibleDate: new Date(authoritativeNextMs),
    };
  }

  const remainingDays = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
  return {
    eligible: false,
    hasChangedBefore: true,
    remainingDays,
    remainingMs,
    lastChangedDate: changedAtMs !== null ? new Date(changedAtMs) : null,
    nextEligibleDate: new Date(authoritativeNextMs),
  };
}

export function formatEligibleDate(date: Date | null): string {
  if (!date) return '';
  return date.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDaysLabel(days: number): string {
  return days === 1 ? '1 day' : `${days} days`;
}

/**
 * Fetches authoritative server time from the Express API so cooldown displays
 * do not depend on the client's device clock.
 */
export async function fetchServerTimeMs(): Promise<{ serverNowMs: number; synced: boolean }> {
  try {
    const res = await fetch('/api/time', { cache: 'no-store' });
    if (!res.ok) throw new Error('time endpoint error');
    const data = (await res.json()) as { ok?: boolean; serverTimeMs?: number };
    if (data.ok && typeof data.serverTimeMs === 'number' && Number.isFinite(data.serverTimeMs)) {
      return { serverNowMs: data.serverTimeMs, synced: true };
    }
  } catch {
    // Fallback only for UI display; database security rules enforce server request.time strictly.
  }
  return { serverNowMs: Date.now(), synced: false };
}

/**
 * Server-side format & reserved-word validation endpoint check.
 */
export async function validateUsernameWithServer(
  raw: string
): Promise<UsernameValidationResult> {
  const local = validateUsernameInput(raw);
  if (!local.valid) return local;

  try {
    const res = await fetch('/api/username/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: raw }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        valid?: boolean;
        normalized?: string;
        code?: UsernameValidationResult['code'];
        error?: string;
      };
      if (typeof data.valid === 'boolean') {
        return {
          valid: data.valid,
          normalized: data.normalized || local.normalized,
          code: data.code,
          error: data.error,
        };
      }
    }
  } catch {
    // Offline/network fallback uses identical local rules; Firestore enforces rules strictly.
  }
  return local;
}
