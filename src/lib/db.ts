import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
  increment,
  documentId,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  type AdminActivityLog,
  type CoinTransaction,
  type CoinTxType,
  type Conversation,
  type DirectMessage,
  type FilterPreset,
  type MediaType,
  type ModerationStatus,
  type NotificationRecord,
  type Post,
  type PostComment,
  type PrivateUser,
  type PublicProfile,
  type ReferralRecord,
  type ReportRecord,
  type RewardRules,
  type Story,
  type StoryView,
  type TaskCompletion,
  type TaskItem,
  type Wallet,
} from '../types.ts';
import {
  DEFAULT_REWARD_RULES,
  generateReferralCode,
  getDayKey,
  makeSafeId,
  sanitizeUsername,
} from './validation.ts';
import {
  fetchServerTimeMs,
  getUsernameCooldownStatus,
  RESERVED_USERNAMES,
  USERNAME_COOLDOWN_MS,
  validateUsernameInput,
  validateUsernameWithServer,
} from './username.ts';

// -----------------------------------------------------------------------------
// User Onboarding & Profile Sync
// -----------------------------------------------------------------------------
export async function ensureUserProvisioned(
  user: User,
  referralCodeInput?: string
): Promise<{ profile: PublicProfile; privateUser: PrivateUser; wallet: Wallet; isNew: boolean }> {
  const uid = user.uid;
  const profileRef = doc(db, 'publicProfiles', uid);
  const privateRef = doc(db, 'users', uid);
  const walletRef = doc(db, 'wallets', uid);

  try {
    const existingSnap = await getDoc(profileRef);
    if (existingSnap.exists()) {
      const [privSnap, walSnap] = await Promise.all([getDoc(privateRef), getDoc(walletRef)]);
      const profile = existingSnap.data() as PublicProfile;
      let wallet = walSnap.exists() ? (walSnap.data() as Wallet) : null;
      if (!wallet) {
        const freshWallet: Wallet = {
          uid,
          totalEarned: 0,
          availableCoins: 0,
          pendingCoins: 0,
          dailyEarnedToday: 0,
          dailyEarnedDate: getDayKey(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(walletRef, freshWallet);
        wallet = freshWallet;
      }
      const privateUser = privSnap.exists()
        ? (privSnap.data() as PrivateUser)
        : ({
            uid,
            email: user.email || '',
            emailVerified: user.emailVerified,
            status: 'active',
          } as PrivateUser);
      return { profile, privateUser, wallet, isNew: false };
    }

    // New user atomic onboarding (do NOT lock username on registration — eligible for first update)
    const cleanBase = sanitizeUsername((user.email || 'creator').split('@')[0] || 'creator')
      .replace(/^_+|_+$/g, '')
      .replace(/_+/g, '_')
      .slice(0, 15);
    const shortSuffix = uid.slice(-4).toLowerCase().replace(/[^a-z0-9]/g, 'x');
    let username = `${cleanBase || 'creator'}_${shortSuffix}`
      .replace(/^_+|_+$/g, '')
      .replace(/_+/g, '_')
      .slice(0, 24);
    if (username.length < 3 || RESERVED_USERNAMES.has(username)) username = `user_${shortSuffix}`;

    const usernameRef = doc(db, 'usernames', username);
    const unameSnap = await getDoc(usernameRef);
    if (unameSnap.exists()) {
      username = `${username.slice(0, 17).replace(/_+$/g, '')}${Math.floor(100 + Math.random() * 899)}`;
    }

    const referralCode = generateReferralCode(username);
    const isBootstrapAdmin =
      user.emailVerified && user.email === BOOTSTRAP_SUPER_ADMIN_EMAIL;
    const displayName = (user.displayName || username).trim().slice(0, 60);
    const avatarUrl =
      user.photoURL && user.photoURL.startsWith('https://') ? user.photoURL.slice(0, 500) : '';

    // Check optional referral code
    let validReferrer: { uid: string; code: string } | null = null;
    if (referralCodeInput) {
      const normalized = referralCodeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (normalized.length >= 6 && normalized.length <= 16) {
        const refLockSnap = await getDoc(doc(db, 'referralCodes', normalized));
        if (refLockSnap.exists()) {
          const data = refLockSnap.data() as { uid: string };
          if (data.uid && data.uid !== uid) {
            validReferrer = { uid: data.uid, code: normalized };
          }
        }
      }
    }

    const today = getDayKey();
    const profile: PublicProfile = {
      uid,
      username,
      displayName,
      bio: '',
      avatarUrl,
      coverUrl: '',
      referralCode,
      isPrivate: false,
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
      likesCount: 0,
      role: isBootstrapAdmin ? 'super_admin' : 'user',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const privateUser: PrivateUser = {
      uid,
      email: user.email || '',
      emailVerified: Boolean(user.emailVerified),
      status: 'active',
      ...(validReferrer ? { referredByCode: validReferrer.code, referredByUid: validReferrer.uid } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const wallet: Wallet = {
      uid,
      totalEarned: 0,
      availableCoins: 0,
      pendingCoins: 0,
      dailyEarnedToday: 0,
      dailyEarnedDate: today,
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(profileRef, profile);
    batch.set(privateRef, privateUser);
    batch.set(doc(db, 'usernames', username), { uid, createdAt: serverTimestamp() });
    batch.set(doc(db, 'referralCodes', referralCode), {
      uid,
      username,
      createdAt: serverTimestamp(),
    });
    batch.set(walletRef, wallet);
    await batch.commit();

    // Credit welcome reward via append-only ledger transaction
    const rules = await getRewardRulesSafe();
    if (rules.signupReward > 0) {
      await awardCoins({
        uid,
        txId: `welcome_${uid}`,
        type: 'welcome',
        amount: Math.min(rules.signupReward, 200),
        referenceId: uid,
        description: 'Welcome signup reward',
      }).catch(() => undefined);
    }

    // Create referral record if valid code was supplied
    if (validReferrer) {
      const refDoc: ReferralRecord = {
        referrerUid: validReferrer.uid,
        referredUid: uid,
        referredUsername: username,
        referralCode: validReferrer.code,
        status: 'pending',
        rewardCoins: Math.min(rules.referralReward, 250),
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'referrals', uid), refDoc).catch(() => undefined);
    }

    // Reload wallet after welcome reward
    const refreshedWalletSnap = await getDoc(walletRef);
    const finalWallet = refreshedWalletSnap.exists() ? (refreshedWalletSnap.data() as Wallet) : wallet;
    return { profile, privateUser, wallet: finalWallet, isNew: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `publicProfiles/${uid}`);
  }
}

export async function updateOwnProfile(
  uid: string,
  updates: { displayName: string; bio: string; avatarUrl: string; coverUrl: string; isPrivate: boolean }
) {
  try {
    await updateDoc(doc(db, 'publicProfiles', uid), {
      displayName: updates.displayName.trim().slice(0, 60) || 'Creator',
      bio: updates.bio.trim().slice(0, 240),
      avatarUrl: updates.avatarUrl.trim().slice(0, 500),
      coverUrl: updates.coverUrl.trim().slice(0, 500),
      isPrivate: Boolean(updates.isPrivate),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
  }
}

export type UsernameChangeErrorCode =
  | 'INVALID'
  | 'RESERVED'
  | 'USERNAME_TAKEN'
  | 'UNCHANGED'
  | 'COOLDOWN_ACTIVE'
  | 'FAILED';

export class UsernameChangeError extends Error {
  code: UsernameChangeErrorCode;
  remainingDays?: number;
  nextEligibleDate?: Date | null;
  currentUsername?: string;

  constructor(
    code: UsernameChangeErrorCode,
    message: string,
    meta?: { remainingDays?: number; nextEligibleDate?: Date | null; currentUsername?: string }
  ) {
    super(message);
    this.name = 'UsernameChangeError';
    this.code = code;
    this.remainingDays = meta?.remainingDays;
    this.nextEligibleDate = meta?.nextEligibleDate ?? null;
    this.currentUsername = meta?.currentUsername;
  }
}

export interface UsernameAvailabilityResult {
  valid: boolean;
  available: boolean;
  normalized: string;
  unchanged?: boolean;
  error?: string;
}

export async function checkUsernameAvailability(
  rawUsername: string,
  currentUsername?: string
): Promise<UsernameAvailabilityResult> {
  const local = validateUsernameInput(rawUsername);
  if (!local.valid) {
    return {
      valid: false,
      available: false,
      normalized: local.normalized,
      error: local.error,
    };
  }

  if (currentUsername && local.normalized === currentUsername.trim().toLowerCase()) {
    return {
      valid: true,
      available: true,
      normalized: local.normalized,
      unchanged: true,
    };
  }

  try {
    const lockSnap = await getDoc(doc(db, 'usernames', local.normalized));
    if (lockSnap.exists()) {
      return {
        valid: true,
        available: false,
        normalized: local.normalized,
        error: `@${local.normalized} is already taken.`,
      };
    }
    return {
      valid: true,
      available: true,
      normalized: local.normalized,
    };
  } catch {
    return {
      valid: true,
      available: false,
      normalized: local.normalized,
      error: 'Could not verify username availability. Please try again.',
    };
  }
}

/**
 * Resolves a username (current OR previous from usernameHistory) to its owner UID.
 * Keeps existing profile links working after username changes.
 */
export async function resolveUidByUsername(rawUsername: string): Promise<string | null> {
  const normalized = rawUsername.trim().replace(/^@+/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(normalized)) return null;
  try {
    const currentSnap = await getDoc(doc(db, 'usernames', normalized));
    if (currentSnap.exists()) {
      const uid = (currentSnap.data() as { uid?: string }).uid;
      if (uid) return uid;
    }
  } catch {
    // continue to history fallback
  }
  try {
    const historySnap = await getDoc(doc(db, 'usernameHistory', normalized));
    if (historySnap.exists()) {
      const uid = (historySnap.data() as { uid?: string }).uid;
      if (uid) return uid;
    }
  } catch {
    // not found
  }
  return null;
}

/**
 * Best-effort sync of author/owner username references across existing content
 * after an atomic username change succeeds (never deletes posts, followers, or rewards).
 */
async function syncUsernameReferences(
  uid: string,
  newUsername: string,
  referralCode?: string
): Promise<void> {
  const tasks: Promise<unknown>[] = [];

  if (referralCode) {
    tasks.push(
      updateDoc(doc(db, 'referralCodes', referralCode), {
        username: newUsername,
      }).catch(() => undefined)
    );
  }

  tasks.push(
    updateDoc(doc(db, 'referrals', uid), {
      referredUsername: newUsername,
    }).catch(() => undefined)
  );

  // Sync author's posts (up to 100 recent docs)
  tasks.push(
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'posts'), where('authorUid', '==', uid), limit(100)));
        if (snap.empty) return;
        const batch = writeBatch(db);
        snap.docs.forEach((d) => {
          batch.update(d.ref, {
            authorUsername: newUsername,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } catch {
        // non-fatal
      }
    })()
  );

  // Sync author's active stories
  tasks.push(
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'stories'), where('authorUid', '==', uid), limit(50)));
        if (snap.empty) return;
        const batch = writeBatch(db);
        snap.docs.forEach((d) => {
          batch.update(d.ref, { authorUsername: newUsername });
        });
        await batch.commit();
      } catch {
        // non-fatal
      }
    })()
  );

  await Promise.all(tasks);
}

/**
 * Atomically updates a user's username in Firestore using a transaction.
 * Enforces uniqueness, reserved-name rejection, and the 30-day cooldown using
 * server time (both pre-checked via /api/time and hard-enforced by Firestore rules request.time).
 */
export async function changeOwnUsername(
  uid: string,
  rawNewUsername: string,
  profileUpdates?: {
    displayName?: string;
    bio?: string;
    avatarUrl?: string;
    coverUrl?: string;
    isPrivate?: boolean;
  }
): Promise<{
  username: string;
  changedAtMs: number;
  nextChangeAtMs: number;
}> {
  const serverValidation = await validateUsernameWithServer(rawNewUsername);
  if (!serverValidation.valid) {
    throw new UsernameChangeError(
      serverValidation.code === 'RESERVED' ? 'RESERVED' : 'INVALID',
      serverValidation.error || 'Please choose a valid username.'
    );
  }
  const newUsername = serverValidation.normalized;
  const { serverNowMs } = await fetchServerTimeMs();
  const nextChangeAtMs = serverNowMs + USERNAME_COOLDOWN_MS;
  const profileRef = doc(db, 'publicProfiles', uid);
  const newLockRef = doc(db, 'usernames', newUsername);

  let oldUsername = '';
  let referralCode = '';

  try {
    await runTransaction(db, async (tx) => {
      const profileSnap = await tx.get(profileRef);
      if (!profileSnap.exists()) {
        throw new UsernameChangeError('FAILED', 'User profile not found.');
      }
      const existing = profileSnap.data() as PublicProfile;
      oldUsername = (existing.username || '').toLowerCase();
      referralCode = existing.referralCode || '';

      if (newUsername === oldUsername) {
        throw new UsernameChangeError('UNCHANGED', 'That is already your current username.', {
          currentUsername: oldUsername,
        });
      }

      // Check 30-day cooldown against server timestamp
      const cooldown = getUsernameCooldownStatus(existing, serverNowMs);
      if (!cooldown.eligible) {
        throw new UsernameChangeError(
          'COOLDOWN_ACTIVE',
          `You can change your username again in ${cooldown.remainingDays} ${cooldown.remainingDays === 1 ? 'day' : 'days'}.`,
          {
            remainingDays: cooldown.remainingDays,
            nextEligibleDate: cooldown.nextEligibleDate,
            currentUsername: existing.username,
          }
        );
      }

      const newLockSnap = await tx.get(newLockRef);
      if (newLockSnap.exists()) {
        const lockUid = (newLockSnap.data() as { uid?: string }).uid;
        if (lockUid !== uid) {
          throw new UsernameChangeError('USERNAME_TAKEN', `@${newUsername} is already taken.`);
        }
      }

      // Release old username lock and record redirect history (only if oldUsername differs)
      if (oldUsername && oldUsername !== newUsername && /^[a-z0-9_]{3,24}$/.test(oldUsername)) {
        tx.delete(doc(db, 'usernames', oldUsername));
        tx.set(doc(db, 'usernameHistory', oldUsername), {
          uid,
          updatedAt: serverTimestamp(),
        });
      }

      // Reserve new username atomically
      tx.set(newLockRef, {
        uid,
        createdAt: serverTimestamp(),
      });

      const updatePayload: Record<string, unknown> = {
        username: newUsername,
        usernameChangedAt: serverTimestamp(),
        usernameNextChangeAt: Timestamp.fromMillis(nextChangeAtMs),
        updatedAt: serverTimestamp(),
      };

      if (profileUpdates) {
        if (typeof profileUpdates.displayName === 'string') {
          updatePayload.displayName = profileUpdates.displayName.trim().slice(0, 60) || 'Creator';
        }
        if (typeof profileUpdates.bio === 'string') {
          updatePayload.bio = profileUpdates.bio.trim().slice(0, 240);
        }
        if (typeof profileUpdates.avatarUrl === 'string') {
          updatePayload.avatarUrl = profileUpdates.avatarUrl.trim().slice(0, 500);
        }
        if (typeof profileUpdates.coverUrl === 'string') {
          updatePayload.coverUrl = profileUpdates.coverUrl.trim().slice(0, 500);
        }
        if (typeof profileUpdates.isPrivate === 'boolean') {
          updatePayload.isPrivate = profileUpdates.isPrivate;
        }
      }

      tx.update(profileRef, updatePayload);
    });
  } catch (error) {
    if (error instanceof UsernameChangeError) {
      throw error;
    }
    // Check if Firestore Security Rules rejected an early change or duplicate race
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('denied')) {
      const freshSnap = await getDoc(profileRef).catch(() => null);
      if (freshSnap?.exists()) {
        const freshProfile = freshSnap.data() as PublicProfile;
        const freshCooldown = getUsernameCooldownStatus(freshProfile, serverNowMs);
        if (!freshCooldown.eligible) {
          throw new UsernameChangeError(
            'COOLDOWN_ACTIVE',
            `You recently changed your username. You can change it again in ${freshCooldown.remainingDays} ${freshCooldown.remainingDays === 1 ? 'day' : 'days'}.`,
            {
              remainingDays: freshCooldown.remainingDays,
              nextEligibleDate: freshCooldown.nextEligibleDate,
              currentUsername: freshProfile.username,
            }
          );
        }
      }
      const takenSnap = await getDoc(newLockRef).catch(() => null);
      if (takenSnap?.exists() && (takenSnap.data() as { uid?: string }).uid !== uid) {
        throw new UsernameChangeError('USERNAME_TAKEN', `@${newUsername} is already taken.`);
      }
    }
    throw new UsernameChangeError(
      'FAILED',
      'Unable to update your username right now. Please try again.'
    );
  }

  // Sync username references across posts, stories, referral code & referral record
  void syncUsernameReferences(uid, newUsername, referralCode);

  return {
    username: newUsername,
    changedAtMs: serverNowMs,
    nextChangeAtMs,
  };
}

export async function getPublicProfile(uid: string): Promise<PublicProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'publicProfiles', uid));
    return snap.exists() ? (snap.data() as PublicProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `publicProfiles/${uid}`);
  }
}

export async function listPublicCreators(maxCount = 24): Promise<PublicProfile[]> {
  try {
    const q = query(
      collection(db, 'publicProfiles'),
      where('isPrivate', '==', false),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PublicProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'publicProfiles');
  }
}

export async function getUserRoles(uid: string, email?: string | null, emailVerified?: boolean): Promise<{
  isAdmin: boolean;
  isModerator: boolean;
  isSuperAdmin: boolean;
}> {
  if (emailVerified && email === BOOTSTRAP_SUPER_ADMIN_EMAIL) {
    return { isAdmin: true, isModerator: true, isSuperAdmin: true };
  }
  try {
    const [admSnap, modSnap] = await Promise.all([
      getDoc(doc(db, 'admins', uid)),
      getDoc(doc(db, 'moderators', uid)),
    ]);
    const isAdmin = admSnap.exists();
    return {
      isAdmin,
      isModerator: isAdmin || modSnap.exists(),
      isSuperAdmin: false,
    };
  } catch {
    return { isAdmin: false, isModerator: false, isSuperAdmin: false };
  }
}

// -----------------------------------------------------------------------------
// Reward Rules & Append-Only Coin Ledger
// -----------------------------------------------------------------------------
export async function getRewardRulesSafe(): Promise<RewardRules> {
  try {
    const snap = await getDoc(doc(db, 'rewardRules', 'config'));
    if (snap.exists()) return snap.data() as RewardRules;
  } catch {
    // ignore permission or missing doc for guests
  }
  return { ...DEFAULT_REWARD_RULES, updatedByUid: 'system' };
}

export async function saveRewardRules(rules: Omit<RewardRules, 'updatedAt' | 'updatedByUid'>, actorUid: string, actorEmail: string) {
  try {
    await setDoc(doc(db, 'rewardRules', 'config'), {
      ...rules,
      minVideoDurationSec: 15,
      maxVideoDurationSec: 45,
      updatedByUid: actorUid,
      updatedAt: serverTimestamp(),
    });
    await logAdminAction(actorUid, actorEmail, 'update_reward_rules', `Updated daily limit to ${rules.dailyEarnLimit}, signup ${rules.signupReward}, referral ${rules.referralReward}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'rewardRules/config');
  }
}

export async function awardCoins(params: {
  uid: string;
  txId: string;
  type: CoinTxType;
  amount: number;
  referenceId: string;
  description: string;
}): Promise<{ awarded: boolean; reason?: string }> {
  const safeTxId = params.txId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 160);
  const amount = Math.floor(params.amount);
  if (amount <= 0) return { awarded: false, reason: 'Invalid amount' };

  const dayKey = getDayKey();
  const txRef = doc(db, 'coinTransactions', safeTxId);
  const walletRef = doc(db, 'wallets', params.uid);

  try {
    await runTransaction(db, async (tx) => {
      const existingTx = await tx.get(txRef);
      if (existingTx.exists()) {
        throw new Error('DUPLICATE_REWARD');
      }
      const walletSnap = await tx.get(walletRef);
      if (!walletSnap.exists()) {
        throw new Error('WALLET_NOT_FOUND');
      }
      const current = walletSnap.data() as Wallet;
      const earnedToday = current.dailyEarnedDate === dayKey ? current.dailyEarnedToday : 0;
      if (earnedToday + amount > 2000) {
        throw new Error('DAILY_LIMIT_REACHED');
      }

      const ledgerEntry: CoinTransaction = {
        id: safeTxId,
        uid: params.uid,
        type: params.type,
        amount,
        status: 'available',
        referenceId: params.referenceId.slice(0, 160),
        description: params.description.slice(0, 200),
        dayKey,
        createdAt: serverTimestamp(),
      };
      tx.set(txRef, ledgerEntry);
      tx.update(walletRef, {
        totalEarned: current.totalEarned + amount,
        availableCoins: current.availableCoins + amount,
        dailyEarnedToday: earnedToday + amount,
        dailyEarnedDate: dayKey,
        updatedAt: serverTimestamp(),
      });
    });
    return { awarded: true };
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_REWARD') {
      return { awarded: false, reason: 'Already claimed' };
    }
    if (error instanceof Error && error.message === 'DAILY_LIMIT_REACHED') {
      return { awarded: false, reason: 'Daily coin limit reached' };
    }
    console.warn('Coin award skipped:', error);
    return { awarded: false, reason: 'Reward unavailable' };
  }
}

export async function claimDailyLoginReward(uid: string): Promise<{ awarded: boolean; amount: number; reason?: string }> {
  const dayKey = getDayKey();
  const rules = await getRewardRulesSafe();
  const amount = Math.min(rules.dailyLoginReward, 50);
  const res = await awardCoins({
    uid,
    txId: `daily_${uid}_${dayKey.replace(/-/g, '')}`,
    type: 'daily_login',
    amount,
    referenceId: dayKey,
    description: `Daily login bonus (${dayKey})`,
  });
  if (res.awarded) {
    await updateDoc(doc(db, 'users', uid), {
      dailyLoginLastClaim: dayKey,
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  }
  return { ...res, amount };
}

export async function getWallet(uid: string): Promise<Wallet | null> {
  try {
    const snap = await getDoc(doc(db, 'wallets', uid));
    return snap.exists() ? (snap.data() as Wallet) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `wallets/${uid}`);
  }
}

export async function listTransactions(uid: string, maxCount = 50): Promise<CoinTransaction[]> {
  try {
    const q = query(
      collection(db, 'coinTransactions'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CoinTransaction);
  } catch {
    // Fallback without composite index if still building
    try {
      const qFallback = query(
        collection(db, 'coinTransactions'),
        where('uid', '==', uid),
        limit(maxCount)
      );
      const snap = await getDocs(qFallback);
      const items = snap.docs.map((d) => d.data() as CoinTransaction);
      return items.sort((a, b) => String(b.dayKey).localeCompare(String(a.dayKey)));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'coinTransactions');
    }
  }
}

// -----------------------------------------------------------------------------
// Posts, Reels, Feed, Social Interactions
// -----------------------------------------------------------------------------
export async function createPost(params: {
  author: PublicProfile;
  mediaType: MediaType;
  mediaUrl: string;
  thumbnailUrl: string;
  caption: string;
  hashtags: string[];
  durationSec: number;
  filterPreset: FilterPreset;
  playbackSpeed: number;
  overlayText?: string;
  aspectRatio?: string;
  fileHash?: string;
  autoApprove?: boolean;
}): Promise<Post> {
  const postId = makeSafeId('post');
  const post: Post = {
    id: postId,
    authorUid: params.author.uid,
    authorUsername: params.author.username,
    authorDisplayName: params.author.displayName,
    authorAvatarUrl: params.author.avatarUrl || '',
    mediaType: params.mediaType,
    mediaUrl: params.mediaUrl,
    thumbnailUrl: params.thumbnailUrl || '',
    caption: params.caption.trim().slice(0, 500),
    hashtags: params.hashtags.slice(0, 10),
    durationSec: params.mediaType === 'reel' ? Math.min(Math.max(params.durationSec, 15), 45) : 0,
    filterPreset: params.filterPreset,
    playbackSpeed: Math.min(Math.max(params.playbackSpeed, 0.5), 2),
    overlayText: (params.overlayText || '').trim().slice(0, 120),
    aspectRatio: params.aspectRatio || (params.mediaType === 'reel' ? '9:16' : '4:5'),
    moderationStatus: params.autoApprove ? 'approved' : 'pending',
    moderationNote: '',
    likesCount: 0,
    commentsCount: 0,
    viewsCount: 0,
    sharesCount: 0,
    fileHash: (params.fileHash || '').slice(0, 128),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'posts', postId), post);
    await updateDoc(doc(db, 'publicProfiles', params.author.uid), {
      postsCount: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
    return post;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${postId}`);
  }
}

export async function listApprovedPosts(maxCount = 24): Promise<Post[]> {
  try {
    const q = query(
      collection(db, 'posts'),
      where('moderationStatus', '==', 'approved'),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as Post);
    return items.sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'posts');
  }
}

export async function listUserPosts(authorUid: string, maxCount = 30): Promise<Post[]> {
  try {
    const q = query(
      collection(db, 'posts'),
      where('authorUid', '==', authorUid),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as Post);
    return items.sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'posts');
  }
}

export async function listAllPostsForAdmin(maxCount = 60): Promise<Post[]> {
  try {
    const q = query(collection(db, 'posts'), limit(maxCount));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as Post);
    return items.sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'posts');
  }
}

export async function moderatePost(
  postId: string,
  status: ModerationStatus,
  note: string,
  actorUid: string,
  actorEmail: string,
  authorUid: string
) {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      moderationStatus: status,
      moderationNote: note.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    const actionId = makeSafeId('mod');
    await setDoc(doc(db, 'moderationActions', actionId), {
      id: actionId,
      actorUid,
      actorEmail,
      targetType: 'post',
      targetId: postId,
      action: status,
      reason: note.trim().slice(0, 300) || `Marked as ${status}`,
      createdAt: serverTimestamp(),
    });
    if (authorUid && authorUid !== actorUid) {
      await createNotification({
        recipientUid: authorUid,
        actorUid,
        actorUsername: 'moderation',
        type: 'moderation',
        message: `Your post status was updated to ${status}.`,
        targetId: postId,
      }).catch(() => undefined);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function toggleLike(post: Post, user: PublicProfile): Promise<boolean> {
  const likeRef = doc(db, 'posts', post.id, 'likes', user.uid);
  const postRef = doc(db, 'posts', post.id);
  const authorRef = doc(db, 'publicProfiles', post.authorUid);

  try {
    const snap = await getDoc(likeRef);
    if (snap.exists()) {
      await deleteDoc(likeRef);
      await updateDoc(postRef, {
        likesCount: Math.max(0, post.likesCount - 1),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(authorRef, {
        likesCount: increment(-1),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
      return false;
    }

    await setDoc(likeRef, {
      uid: user.uid,
      postId: post.id,
      createdAt: serverTimestamp(),
    });
    await updateDoc(postRef, {
      likesCount: post.likesCount + 1,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(authorRef, {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);

    if (post.authorUid !== user.uid) {
      await createNotification({
        recipientUid: post.authorUid,
        actorUid: user.uid,
        actorUsername: user.username,
        type: 'like',
        message: `@${user.username} liked your ${post.mediaType}.`,
        targetId: post.id,
      }).catch(() => undefined);
    }

    // Small anti-fraud like reward (max 1 per post per user)
    const rules = await getRewardRulesSafe();
    if (rules.likeReward > 0) {
      await awardCoins({
        uid: user.uid,
        txId: `like_${user.uid}_${post.id}`,
        type: 'like_reward',
        amount: Math.min(rules.likeReward, 5),
        referenceId: post.id,
        description: `Reward for liking @${post.authorUsername}'s ${post.mediaType}`,
      }).catch(() => undefined);
    }

    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `posts/${post.id}/likes/${user.uid}`);
  }
}

export async function checkLikedByUser(postId: string, uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'posts', postId, 'likes', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function listComments(postId: string): Promise<PostComment[]> {
  try {
    const q = query(
      collection(db, 'posts', postId, 'comments'),
      where('postId', '==', postId),
      limit(60)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as PostComment);
    return items.sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `posts/${postId}/comments`);
  }
}

export async function addComment(post: Post, author: PublicProfile, body: string): Promise<PostComment> {
  const commentId = makeSafeId('cmt');
  const comment: PostComment = {
    id: commentId,
    postId: post.id,
    authorUid: author.uid,
    authorUsername: author.username,
    authorDisplayName: author.displayName,
    authorAvatarUrl: author.avatarUrl || '',
    body: body.trim().slice(0, 400),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'posts', post.id, 'comments', commentId), comment);
    await updateDoc(doc(db, 'posts', post.id), {
      commentsCount: post.commentsCount + 1,
      updatedAt: serverTimestamp(),
    });
    if (post.authorUid !== author.uid) {
      await createNotification({
        recipientUid: post.authorUid,
        actorUid: author.uid,
        actorUsername: author.username,
        type: 'comment',
        message: `@${author.username} commented on your ${post.mediaType}.`,
        targetId: post.id,
      }).catch(() => undefined);
    }

    const rules = await getRewardRulesSafe();
    if (rules.commentReward > 0) {
      await awardCoins({
        uid: author.uid,
        txId: `cmt_${author.uid}_${post.id}_${getDayKey().replace(/-/g, '')}`,
        type: 'comment_reward',
        amount: Math.min(rules.commentReward, 10),
        referenceId: post.id,
        description: `Comment bonus on @${post.authorUsername}'s ${post.mediaType}`,
      }).catch(() => undefined);
    }

    return comment;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${post.id}/comments/${commentId}`);
  }
}

export async function recordEligibleView(post: Post, viewerUid: string, watchSeconds: number): Promise<boolean> {
  if (watchSeconds < 3) return false;
  const dayKey = getDayKey();
  const viewId = `${viewerUid}_${post.id}_${dayKey}`;
  const viewRef = doc(db, 'videoViews', viewId);

  try {
    const snap = await getDoc(viewRef);
    if (snap.exists()) return false;

    await setDoc(viewRef, {
      viewerUid,
      postId: post.id,
      dayKey,
      watchSeconds: Math.min(Math.round(watchSeconds), 120),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'posts', post.id), {
      viewsCount: post.viewsCount + 1,
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);

    if (watchSeconds >= 5 && post.authorUid !== viewerUid) {
      const rules = await getRewardRulesSafe();
      if (rules.videoWatchReward > 0) {
        await awardCoins({
          uid: viewerUid,
          txId: `watch_${viewerUid}_${post.id}_${dayKey.replace(/-/g, '')}`,
          type: 'watch_video',
          amount: Math.min(rules.videoWatchReward, 15),
          referenceId: post.id,
          description: `Watched @${post.authorUsername}'s ${post.mediaType}`,
        }).catch(() => undefined);
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function incrementShareCount(post: Post) {
  try {
    await updateDoc(doc(db, 'posts', post.id), {
      sharesCount: post.sharesCount + 1,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal
  }
}

export async function toggleFollow(follower: PublicProfile, targetUid: string): Promise<boolean> {
  if (follower.uid === targetUid) return false;
  const followId = `${follower.uid}_${targetUid}`;
  const followRef = doc(db, 'follows', followId);

  try {
    const snap = await getDoc(followRef);
    if (snap.exists()) {
      await deleteDoc(followRef);
      await Promise.all([
        updateDoc(doc(db, 'publicProfiles', targetUid), {
          followersCount: increment(-1),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined),
        updateDoc(doc(db, 'publicProfiles', follower.uid), {
          followingCount: increment(-1),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined),
      ]);
      return false;
    }

    await setDoc(followRef, {
      followerUid: follower.uid,
      followingUid: targetUid,
      createdAt: serverTimestamp(),
    });
    await Promise.all([
      updateDoc(doc(db, 'publicProfiles', targetUid), {
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined),
      updateDoc(doc(db, 'publicProfiles', follower.uid), {
        followingCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined),
    ]);
    await createNotification({
      recipientUid: targetUid,
      actorUid: follower.uid,
      actorUsername: follower.username,
      type: 'follow',
      message: `@${follower.username} started following you.`,
      targetId: follower.uid,
    }).catch(() => undefined);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function listFollowingIds(uid: string): Promise<Set<string>> {
  try {
    const q = query(collection(db, 'follows'), where('followerUid', '==', uid), limit(100));
    const snap = await getDocs(q);
    return new Set(snap.docs.map((d) => (d.data() as { followingUid: string }).followingUid));
  } catch {
    return new Set();
  }
}

export async function blockUser(blockerUid: string, blockedUid: string) {
  if (blockerUid === blockedUid) return;
  const id = `${blockerUid}_${blockedUid}`;
  try {
    await setDoc(doc(db, 'blocks', id), {
      blockerUid,
      blockedUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `blocks/${id}`);
  }
}

export async function listBlockedIds(blockerUid: string): Promise<Set<string>> {
  try {
    const q = query(collection(db, 'blocks'), where('blockerUid', '==', blockerUid), limit(100));
    const snap = await getDocs(q);
    return new Set(snap.docs.map((d) => (d.data() as { blockedUid: string }).blockedUid));
  } catch {
    return new Set();
  }
}

// -----------------------------------------------------------------------------
// Private Saved Posts / Bookmarks (Owner Only)
// -----------------------------------------------------------------------------
export async function toggleSavePost(uid: string, postId: string): Promise<boolean> {
  const saveId = `${uid}_${postId}`;
  const saveRef = doc(db, 'savedPosts', saveId);
  let op: OperationType = OperationType.GET;
  try {
    const snap = await getDoc(saveRef);
    if (snap.exists()) {
      op = OperationType.DELETE;
      await deleteDoc(saveRef);
      return false;
    }
    op = OperationType.CREATE;
    await setDoc(saveRef, {
      uid,
      postId,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, op, `savedPosts/${saveId}`);
  }
}

export async function listSavedPostIds(uid: string): Promise<Set<string>> {
  try {
    const q = query(collection(db, 'savedPosts'), where('uid', '==', uid), limit(100));
    const snap = await getDocs(q);
    return new Set(snap.docs.map((d) => (d.data() as { postId: string }).postId));
  } catch {
    return new Set();
  }
}

export async function listSavedPosts(uid: string): Promise<Post[]> {
  try {
    const ids = Array.from(await listSavedPostIds(uid)).slice(0, 30);
    if (ids.length === 0) return [];
    const results = await Promise.all(
      ids.map(async (id) => {
        try {
          const snap = await getDoc(doc(db, 'posts', id));
          return snap.exists() ? (snap.data() as Post) : null;
        } catch {
          return null;
        }
      })
    );
    return results.filter((p): p is Post => p !== null);
  } catch {
    return [];
  }
}

export async function submitReport(params: {
  reporterUid: string;
  targetType: 'post' | 'user' | 'comment';
  targetId: string;
  reason: string;
  details: string;
}) {
  const id = makeSafeId('rpt');
  const report: ReportRecord = {
    id,
    reporterUid: params.reporterUid,
    targetType: params.targetType,
    targetId: params.targetId,
    reason: params.reason.trim().slice(0, 80),
    details: params.details.trim().slice(0, 400),
    status: 'open',
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'reports', id), report);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${id}`);
  }
}

// -----------------------------------------------------------------------------
// Tasks & Challenges
// -----------------------------------------------------------------------------
export async function listActiveTasks(): Promise<TaskItem[]> {
  try {
    const q = query(collection(db, 'tasks'), where('isActive', '==', true), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TaskItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tasks');
  }
}

export async function listAllTasksForAdmin(): Promise<TaskItem[]> {
  try {
    const q = query(collection(db, 'tasks'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TaskItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tasks');
  }
}

export async function listUserTaskCompletions(uid: string): Promise<TaskCompletion[]> {
  try {
    const q = query(collection(db, 'taskCompletions'), where('uid', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TaskCompletion);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'taskCompletions');
  }
}

export async function claimTaskReward(task: TaskItem, uid: string): Promise<{ claimed: boolean; reason?: string }> {
  const dayKey = getDayKey();
  const completionId = task.dailyLimit
    ? `${task.id}_${uid}_${dayKey.replace(/-/g, '')}`
    : `${task.id}_${uid}`;

  try {
    const existing = await getDoc(doc(db, 'taskCompletions', completionId));
    if (existing.exists()) return { claimed: false, reason: 'Already claimed.' };

    await setDoc(doc(db, 'taskCompletions', completionId), {
      id: completionId,
      taskId: task.id,
      uid,
      dayKey,
      rewardCoins: Math.min(task.rewardCoins, 500),
      completedAt: serverTimestamp(),
    });

    await awardCoins({
      uid,
      txId: `task_${completionId}`,
      type: 'task_reward',
      amount: Math.min(task.rewardCoins, 500),
      referenceId: task.id,
      description: `Completed task: ${task.title}`,
    });

    return { claimed: true };
  } catch (error) {
    console.warn('Task claim error:', error);
    return { claimed: false, reason: 'Could not claim task reward.' };
  }
}

export async function saveTask(task: Omit<TaskItem, 'createdAt' | 'updatedAt'>, actorUid: string, actorEmail: string, isNew: boolean) {
  const id = isNew ? makeSafeId('task') : task.id;
  try {
    await setDoc(doc(db, 'tasks', id), {
      ...task,
      id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAdminAction(actorUid, actorEmail, isNew ? 'create_task' : 'update_task', `${task.title} (${task.rewardCoins} coins)`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tasks/${id}`);
  }
}

export async function toggleTaskActive(taskId: string, isActive: boolean, actorUid: string, actorEmail: string) {
  try {
    await updateDoc(doc(db, 'tasks', taskId), {
      isActive,
      updatedAt: serverTimestamp(),
    });
    await logAdminAction(actorUid, actorEmail, 'toggle_task', `Task ${taskId} set ${isActive ? 'active' : 'inactive'}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
  }
}

// -----------------------------------------------------------------------------
// Referrals
// -----------------------------------------------------------------------------
export async function listMyReferrals(uid: string): Promise<ReferralRecord[]> {
  try {
    const q = query(collection(db, 'referrals'), where('referrerUid', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ReferralRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'referrals');
  }
}

export async function validateReferralCode(code: string): Promise<{ valid: boolean; username?: string; uid?: string }> {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length < 6 || normalized.length > 16) return { valid: false };
  try {
    const snap = await getDoc(doc(db, 'referralCodes', normalized));
    if (!snap.exists()) return { valid: false };
    const data = snap.data() as { uid: string; username: string };
    return { valid: true, username: data.username, uid: data.uid };
  } catch {
    return { valid: false };
  }
}

// -----------------------------------------------------------------------------
// Notifications
// -----------------------------------------------------------------------------
export async function createNotification(params: {
  recipientUid: string;
  actorUid: string;
  actorUsername?: string;
  type: NotificationRecord['type'];
  message: string;
  targetId?: string;
}) {
  const id = makeSafeId('notif');
  const record: NotificationRecord = {
    id,
    recipientUid: params.recipientUid,
    actorUid: params.actorUid,
    actorUsername: params.actorUsername || '',
    type: params.type,
    message: params.message.slice(0, 220),
    targetId: params.targetId || '',
    isRead: false,
    createdAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'notifications', id), record);
}

export async function listNotifications(uid: string): Promise<NotificationRecord[]> {
  try {
    const q = query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as NotificationRecord);
    return items.sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'notifications');
  }
}

export async function markNotificationRead(id: string) {
  try {
    await updateDoc(doc(db, 'notifications', id), { isRead: true });
  } catch {
    // ignore
  }
}

export async function markAllNotificationsRead(ids: string[]) {
  const unreadIds = ids.slice(0, 50);
  if (unreadIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of unreadIds) {
      batch.update(doc(db, 'notifications', id), { isRead: true });
    }
    await batch.commit();
  } catch {
    // fallback non-fatal
  }
}

// -----------------------------------------------------------------------------
// 24-Hour Stories (Real Firestore Persistence, Server Clock & Live Updates)
// -----------------------------------------------------------------------------
function getTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null) {
    const obj = val as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
    }
  }
  return 0;
}

export async function createStory(params: {
  author: PublicProfile;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  caption?: string;
}): Promise<Story> {
  const id = makeSafeId('story');
  // Sync 24-hour expiration to authoritative server clock
  const { serverNowMs } = await fetchServerTimeMs();
  const expiresAt = Timestamp.fromMillis(serverNowMs + 24 * 60 * 60 * 1000);
  const payload = {
    id,
    authorUid: params.author.uid,
    authorUsername: params.author.username,
    authorDisplayName: params.author.displayName,
    authorAvatarUrl: params.author.avatarUrl || '',
    mediaType: params.mediaType,
    mediaUrl: params.mediaUrl,
    caption: (params.caption || '').trim().slice(0, 140),
    createdAt: serverTimestamp(),
    expiresAt,
  };
  try {
    await setDoc(doc(db, 'stories', id), payload);
    // Return resolved client Timestamp so immediate UI sorting/timestamps never break
    return {
      ...payload,
      createdAt: Timestamp.fromMillis(serverNowMs),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `stories/${id}`);
  }
}

export async function listActiveStories(maxCount = 60): Promise<Story[]> {
  try {
    const { serverNowMs } = await fetchServerTimeMs();
    const q = query(
      collection(db, 'stories'),
      where('expiresAt', '>', Timestamp.fromMillis(serverNowMs)),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Story)
      .filter((s) => getTimestampMs(s.expiresAt) > serverNowMs)
      .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
  } catch (error) {
    console.warn('Could not load stories:', error);
    return [];
  }
}

export function subscribeActiveStories(
  serverNowMs: number,
  onUpdate: (stories: Story[]) => void,
  onError?: (err: unknown) => void,
  maxCount = 80
): Unsubscribe {
  const clientOffsetMs = serverNowMs - Date.now();
  const q = query(
    collection(db, 'stories'),
    where('expiresAt', '>', Timestamp.fromMillis(serverNowMs - 60_000)),
    limit(maxCount)
  );
  return onSnapshot(
    q,
    (snap) => {
      const nowMs = Date.now() + clientOffsetMs;
      const items = snap.docs
        .map((d) => d.data() as Story)
        .filter((s) => {
          const exp = getTimestampMs(s.expiresAt);
          return exp === 0 || exp > nowMs;
        })
        .sort((a, b) => {
          const ta = getTimestampMs(a.createdAt) || nowMs;
          const tb = getTimestampMs(b.createdAt) || nowMs;
          return tb - ta;
        });
      onUpdate(items);
    },
    (err) => {
      console.warn('Stories live listener error:', err);
      onError?.(err);
    }
  );
}

export async function deleteStory(storyId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'stories', storyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `stories/${storyId}`);
  }
}

export async function recordStoryView(story: Story, viewer: PublicProfile): Promise<void> {
  // Never count the story owner's own view
  if (story.authorUid === viewer.uid) return;
  const viewId = `${story.id}_${viewer.uid}`;
  try {
    const viewRef = doc(db, 'storyViews', viewId);
    const existing = await getDoc(viewRef);
    if (existing.exists()) return;
    await setDoc(viewRef, {
      id: viewId,
      storyId: story.id,
      storyAuthorUid: story.authorUid,
      viewerUid: viewer.uid,
      viewerUsername: viewer.username,
      viewerDisplayName: viewer.displayName,
      viewerAvatarUrl: viewer.avatarUrl || '',
      viewedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Story view record skipped:', err);
  }
}

export function subscribeViewerStoryViews(
  viewerUid: string,
  onUpdate: (viewedStoryIds: Set<string>) => void
): Unsubscribe {
  const q = query(
    collection(db, 'storyViews'),
    where('viewerUid', '==', viewerUid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const ids = new Set<string>();
      for (const d of snap.docs) {
        const data = d.data() as Partial<StoryView>;
        if (data.storyId) ids.add(data.storyId);
      }
      onUpdate(ids);
    },
    (err) => {
      console.warn('Story views listener error:', err);
    }
  );
}

export async function listStoryViewers(storyId: string, storyAuthorUid: string): Promise<StoryView[]> {
  try {
    const q = query(
      collection(db, 'storyViews'),
      where('storyAuthorUid', '==', storyAuthorUid),
      where('storyId', '==', storyId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as StoryView)
      .sort((a, b) => getTimestampMs(b.viewedAt) - getTimestampMs(a.viewedAt));
  } catch (err) {
    console.warn('Could not fetch story viewers:', err);
    return [];
  }
}

// -----------------------------------------------------------------------------
// Private 1-on-1 Direct Messaging (Real-Time Firestore Persistence)
// -----------------------------------------------------------------------------
export function makeConversationId(uid1: string, uid2: string): string {
  return uid1 < uid2 ? `${uid1}_${uid2}` : `${uid2}_${uid1}`;
}

export async function ensureConversation(myUid: string, otherUid: string): Promise<Conversation> {
  if (!myUid || !otherUid || myUid === otherUid) {
    throw new Error('Cannot start a conversation with yourself.');
  }
  const sorted: [string, string] = myUid < otherUid ? [myUid, otherUid] : [otherUid, myUid];
  const convId = `${sorted[0]}_${sorted[1]}`;
  const ref = doc(db, 'conversations', convId);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    return snap.data() as Conversation;
  }
  const payload = {
    id: convId,
    participantUids: sorted,
    lastMessageText: '',
    lastMessageSenderUid: '',
    lastMessageAt: serverTimestamp(),
    unreadForUidA: 0,
    unreadForUidB: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(ref, payload);
  return {
    ...payload,
    lastMessageAt: Timestamp.now(),
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  };
}

export function subscribeConversations(
  myUid: string,
  onUpdate: (conversations: Conversation[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'conversations'),
    where('participantUids', 'array-contains', myUid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Conversation)
        .sort((a, b) => getTimestampMs(b.lastMessageAt) - getTimestampMs(a.lastMessageAt));
      onUpdate(items);
    },
    (err) => {
      console.warn('Conversations listener error:', err);
      onError?.(err);
    }
  );
}

export function subscribeMessages(
  convId: string,
  onUpdate: (messages: DirectMessage[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'conversations', convId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as DirectMessage));
    },
    (err) => {
      console.warn('Messages listener error:', err);
      onError?.(err);
    }
  );
}

export async function sendDirectMessage(params: {
  convId: string;
  senderUid: string;
  recipientUid: string;
  body: string;
}): Promise<DirectMessage> {
  const trimmed = params.body.trim().slice(0, 1000);
  if (!trimmed) throw new Error('Message cannot be empty.');
  const msgId = makeSafeId('msg');
  const convRef = doc(db, 'conversations', params.convId);
  const msgRef = doc(db, 'conversations', params.convId, 'messages', msgId);

  try {
    await runTransaction(db, async (tx) => {
      const convSnap = await tx.get(convRef);
      if (!convSnap.exists()) {
        throw new Error('Conversation not found.');
      }
      const conv = convSnap.data() as Conversation;
      const isRecipientA = conv.participantUids[0] === params.recipientUid;
      const nextUnreadA = isRecipientA ? (conv.unreadForUidA || 0) + 1 : conv.unreadForUidA || 0;
      const nextUnreadB = !isRecipientA ? (conv.unreadForUidB || 0) + 1 : conv.unreadForUidB || 0;

      tx.set(msgRef, {
        id: msgId,
        conversationId: params.convId,
        senderUid: params.senderUid,
        recipientUid: params.recipientUid,
        body: trimmed,
        status: 'sent',
        createdAt: serverTimestamp(),
      });

      tx.update(convRef, {
        lastMessageText: trimmed.slice(0, 220),
        lastMessageSenderUid: params.senderUid,
        lastMessageAt: serverTimestamp(),
        unreadForUidA: nextUnreadA,
        unreadForUidB: nextUnreadB,
        updatedAt: serverTimestamp(),
      });
    });

    return {
      id: msgId,
      conversationId: params.convId,
      senderUid: params.senderUid,
      recipientUid: params.recipientUid,
      body: trimmed,
      status: 'sent',
      createdAt: Timestamp.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${params.convId}/messages/${msgId}`);
  }
}

export async function markConversationRead(
  conv: Conversation,
  myUid: string,
  unreadIncomingIds: string[]
): Promise<void> {
  const isUserA = conv.participantUids[0] === myUid;
  const hasUnreadCount = isUserA ? conv.unreadForUidA > 0 : conv.unreadForUidB > 0;
  if (!hasUnreadCount && unreadIncomingIds.length === 0) return;

  try {
    const batch = writeBatch(db);
    if (hasUnreadCount) {
      batch.update(doc(db, 'conversations', conv.id), {
        ...(isUserA ? { unreadForUidA: 0 } : { unreadForUidB: 0 }),
        updatedAt: serverTimestamp(),
      });
    }
    for (const msgId of unreadIncomingIds.slice(0, 40)) {
      batch.update(doc(db, 'conversations', conv.id, 'messages', msgId), {
        status: 'read',
      });
    }
    await batch.commit();
  } catch (err) {
    console.warn('Could not mark conversation read:', err);
  }
}

// -----------------------------------------------------------------------------
// Admin Queries, Reports & Audit Logs
// -----------------------------------------------------------------------------
export async function listUsersForAdmin(maxCount = 50): Promise<PrivateUser[]> {
  try {
    const q = query(collection(db, 'users'), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PrivateUser);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function updateUserStatus(targetUid: string, status: 'active' | 'suspended' | 'blocked', actorUid: string, actorEmail: string) {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      status,
      updatedAt: serverTimestamp(),
    });
    await logAdminAction(actorUid, actorEmail, 'update_user_status', `Set user ${targetUid} to ${status}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function listReportsForAdmin(): Promise<ReportRecord[]> {
  try {
    const q = query(collection(db, 'reports'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ReportRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'reports');
  }
}

export async function resolveReport(reportId: string, status: 'resolved' | 'dismissed', actorUid: string, actorEmail: string) {
  try {
    await updateDoc(doc(db, 'reports', reportId), { status });
    await logAdminAction(actorUid, actorEmail, 'resolve_report', `Report ${reportId} marked ${status}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function listAdminLogs(): Promise<AdminActivityLog[]> {
  try {
    const q = query(collection(db, 'adminActivityLogs'), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as AdminActivityLog);
    return items.sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adminActivityLogs');
  }
}

export async function listAllWalletsForAdmin(): Promise<Wallet[]> {
  try {
    const q = query(collection(db, 'wallets'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Wallet);
  } catch {
    return [];
  }
}

export async function logAdminAction(actorUid: string, actorEmail: string, action: string, details: string) {
  const id = makeSafeId('log');
  await setDoc(doc(db, 'adminActivityLogs', id), {
    id,
    actorUid,
    actorEmail,
    action: action.slice(0, 80),
    details: details.slice(0, 400),
    createdAt: serverTimestamp(),
  }).catch(() => undefined);
}

// Explicit admin action to initialize starter reward rules and tasks (never auto-run on mount)
export async function seedDefaultRulesAndTasks(actorUid: string, actorEmail: string) {
  await setDoc(doc(db, 'rewardRules', 'config'), {
    ...DEFAULT_REWARD_RULES,
    updatedByUid: actorUid,
    updatedAt: serverTimestamp(),
  });

  const starterTasks: Array<Omit<TaskItem, 'createdAt' | 'updatedAt'>> = [
    {
      id: 'task_complete_profile',
      title: 'Complete Your Profile',
      description: 'Add a display name and short bio to introduce yourself to the community.',
      category: 'profile',
      targetCount: 1,
      rewardCoins: 50,
      dailyLimit: false,
      isActive: true,
      startDate: '2026-01-01',
      endDate: '2027-12-31',
    },
    {
      id: 'task_daily_watch',
      title: 'Daily Reel Explorer',
      description: 'Watch 5 eligible reels for at least 5 seconds each today.',
      category: 'watch',
      targetCount: 5,
      rewardCoins: 40,
      dailyLimit: true,
      isActive: true,
      startDate: '2026-01-01',
      endDate: '2027-12-31',
    },
    {
      id: 'task_like_creator',
      title: 'Support Creators',
      description: 'Like 10 approved reels or photos from creators in the feed.',
      category: 'like',
      targetCount: 10,
      rewardCoins: 35,
      dailyLimit: false,
      isActive: true,
      startDate: '2026-01-01',
      endDate: '2027-12-31',
    },
    {
      id: 'task_comment_community',
      title: 'Start a Conversation',
      description: 'Leave 3 thoughtful comments on community reels.',
      category: 'comment',
      targetCount: 3,
      rewardCoins: 45,
      dailyLimit: false,
      isActive: true,
      startDate: '2026-01-01',
      endDate: '2027-12-31',
    },
    {
      id: 'task_follow_five',
      title: 'Follow 5 Creators',
      description: 'Build your personalized feed by following 5 creators.',
      category: 'follow',
      targetCount: 5,
      rewardCoins: 60,
      dailyLimit: false,
      isActive: true,
      startDate: '2026-01-01',
      endDate: '2027-12-31',
    },
    {
      id: 'task_invite_friend',
      title: 'Invite a Friend',
      description: 'Share your referral code and bring a new creator to VeloReels.',
      category: 'referral',
      targetCount: 1,
      rewardCoins: 150,
      dailyLimit: false,
      isActive: true,
      startDate: '2026-01-01',
      endDate: '2027-12-31',
    },
  ];

  const batch = writeBatch(db);
  for (const t of starterTasks) {
    batch.set(doc(db, 'tasks', t.id), {
      ...t,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  await logAdminAction(actorUid, actorEmail, 'seed_defaults', 'Initialized default reward rules and 6 starter challenges');
}
