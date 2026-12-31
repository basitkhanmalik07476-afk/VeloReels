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
  isVideoPost,
  type AdminActivityLog,
  type CoinTip,
  type CoinTransaction,
  type CoinTxType,
  type Conversation,
  type DirectMessage,
  type FilterPreset,
  type LeaderboardCategory,
  type LeaderboardConfig,
  type LeaderboardEntry,
  type LeaderboardTimeframe,
  type MediaType,
  type ModerationStatus,
  type NotificationRecord,
  type PendingReferralReward,
  type Post,
  type PostComment,
  type PostVisibility,
  type PrivateUser,
  type PublicProfile,
  type ReactionCounts,
  type ReactionType,
  type ReferralRecord,
  type ReportRecord,
  type RewardRules,
  type SavedCollection,
  type SavedPostRecord,
  type Story,
  type StoryView,
  type TaskCompletion,
  type TaskItem,
  type TierUpgradeRecord,
  type TipperStat,
  type UserAchievementRecord,
  type UserBadgeRecord,
  type Wallet,
} from '../types.ts';
import {
  DEFAULT_TIERS,
  getTierById,
  normalizeTierConfigs,
  type MembershipTierId,
  type SpecialBadgeId,
  type TierDefinition,
} from './tiers.ts';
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
  referralCodeInput?: string,
  referralSource?: string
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
      activeTier: 'bronze',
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

    // Create referral record if valid code was supplied and referrals are enabled
    if (validReferrer && rules.referralsEnabled !== false) {
      const inviterCoins = Math.min(
        Math.max(0, Math.floor(rules.inviterReward ?? rules.referralReward ?? 100)),
        2000
      );
      const referredCoins = Math.min(
        Math.max(0, Math.floor(rules.newUserReferralReward ?? 50)),
        2000
      );
      const cleanSource = (referralSource || 'direct_link')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_\-]/g, '')
        .slice(0, 64) || 'direct_link';
      const initialStatus: ReferralRecord['status'] =
        rules.referralRequireVerified === false || user.emailVerified ? 'eligible' : 'pending';

      const refDoc: ReferralRecord = {
        referrerUid: validReferrer.uid,
        referredUid: uid,
        referredUsername: username,
        referralCode: validReferrer.code,
        status: initialStatus,
        rewardCoins: inviterCoins,
        source: cleanSource,
        inviterRewardCoins: inviterCoins,
        referredRewardCoins: referredCoins,
        inviterClaimed: false,
        referredClaimed: false,
        rewardNotificationSent: initialStatus === 'eligible',
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'referrals', uid), refDoc).catch(() => undefined);

      // Notify inviter right away so they can claim their reward
      if (initialStatus === 'eligible') {
        await createNotification({
          recipientUid: validReferrer.uid,
          actorUid: uid,
          actorUsername: username,
          type: 'referral',
          message: `Your friend @${username} joined VeloReels! Collect your ${inviterCoins} Coin referral reward.`,
          targetId: uid,
        }).catch(() => undefined);
      }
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
  const cleanName = updates.displayName.trim().slice(0, 60) || 'Creator';
  const cleanAvatar = updates.avatarUrl.trim().slice(0, 500);
  try {
    const profileRef = doc(db, 'publicProfiles', uid);
    await updateDoc(profileRef, {
      displayName: cleanName,
      bio: updates.bio.trim().slice(0, 240),
      avatarUrl: cleanAvatar,
      coverUrl: updates.coverUrl.trim().slice(0, 500),
      isPrivate: Boolean(updates.isPrivate),
      updatedAt: serverTimestamp(),
    });
    // Sync updated name and avatar across existing posts & stories (best-effort)
    const freshSnap = await getDoc(profileRef).catch(() => null);
    const username = freshSnap?.exists() ? (freshSnap.data() as PublicProfile).username : '';
    if (username) {
      void syncAuthorProfileFields(uid, username, cleanName, cleanAvatar);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
  }
}

async function syncAuthorProfileFields(
  uid: string,
  authorUsername: string,
  authorDisplayName: string,
  authorAvatarUrl: string
): Promise<void> {
  const tasks: Promise<unknown>[] = [
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'posts'), where('authorUid', '==', uid), limit(100)));
        if (snap.empty) return;
        const batch = writeBatch(db);
        snap.docs.forEach((d) => {
          batch.update(d.ref, {
            authorUsername,
            authorDisplayName,
            authorAvatarUrl,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } catch {
        // non-fatal
      }
    })(),
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'stories'), where('authorUid', '==', uid), limit(50)));
        if (snap.empty) return;
        const batch = writeBatch(db);
        snap.docs.forEach((d) => {
          batch.update(d.ref, {
            authorUsername,
            authorDisplayName,
            authorAvatarUrl,
          });
        });
        await batch.commit();
      } catch {
        // non-fatal
      }
    })(),
  ];
  await Promise.all(tasks);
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
}): Promise<{ awarded: boolean; newBalance?: number; reason?: string }> {
  const safeTxId = params.txId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 160);
  const amount = Math.floor(params.amount);
  if (amount <= 0) return { awarded: false, reason: 'Invalid coin amount.' };

  const dayKey = getDayKey();
  const txRef = doc(db, 'coinTransactions', safeTxId);
  const walletRef = doc(db, 'wallets', params.uid);

  try {
    const newBalance = await runTransaction(db, async (tx) => {
      const existingTx = await tx.get(txRef);
      if (existingTx.exists()) {
        throw new Error('DUPLICATE_REWARD');
      }
      const walletSnap = await tx.get(walletRef);
      const current: Wallet = walletSnap.exists()
        ? (walletSnap.data() as Wallet)
        : {
            uid: params.uid,
            totalEarned: 0,
            availableCoins: 0,
            pendingCoins: 0,
            dailyEarnedToday: 0,
            dailyEarnedDate: dayKey,
          };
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
      const nextAvailable = (current.availableCoins || 0) + amount;
      const nextTotal = (current.totalEarned || 0) + amount;

      tx.set(txRef, ledgerEntry);
      if (walletSnap.exists()) {
        tx.update(walletRef, {
          totalEarned: nextTotal,
          availableCoins: nextAvailable,
          dailyEarnedToday: earnedToday + amount,
          dailyEarnedDate: dayKey,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(walletRef, {
          uid: params.uid,
          totalEarned: 0,
          availableCoins: 0,
          pendingCoins: 0,
          dailyEarnedToday: 0,
          dailyEarnedDate: dayKey,
          updatedAt: serverTimestamp(),
        });
        tx.update(walletRef, {
          totalEarned: nextTotal,
          availableCoins: nextAvailable,
          dailyEarnedToday: earnedToday + amount,
          dailyEarnedDate: dayKey,
          updatedAt: serverTimestamp(),
        });
      }
      return nextAvailable;
    });
    return { awarded: true, newBalance };
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_REWARD') {
      return { awarded: false, reason: 'Already claimed for this period.' };
    }
    if (error instanceof Error && error.message === 'DAILY_LIMIT_REACHED') {
      return { awarded: false, reason: 'Daily coin earning limit reached. Try again tomorrow.' };
    }
    console.warn('Coin award failed:', error);
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('denied')) {
      return { awarded: false, reason: 'Please ensure your email is verified and sign in again to claim rewards.' };
    }
    return { awarded: false, reason: 'Could not credit coins right now. Please try again.' };
  }
}

export async function claimDailyLoginReward(
  uid: string
): Promise<{ awarded: boolean; amount: number; newBalance?: number; alreadyClaimed?: boolean; reason?: string }> {
  const dayKey = getDayKey();
  const rules = await getRewardRulesSafe();
  const amount = Math.min(Math.max(1, rules.dailyLoginReward || 25), 50);

  // Ensure wallet document exists before transaction
  const walletRef = doc(db, 'wallets', uid);
  const wSnap = await getDoc(walletRef).catch(() => null);
  if (!wSnap?.exists()) {
    await setDoc(walletRef, {
      uid,
      totalEarned: 0,
      availableCoins: 0,
      pendingCoins: 0,
      dailyEarnedToday: 0,
      dailyEarnedDate: dayKey,
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  }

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
    return { awarded: true, amount, newBalance: res.newBalance };
  }
  const alreadyClaimed = (res.reason || '').toLowerCase().includes('already');
  return { awarded: false, amount, alreadyClaimed, reason: res.reason };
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

export class CoinTipError extends Error {
  code: 'INVALID_AMOUNT' | 'SELF_TIP' | 'NOT_VIDEO' | 'INSUFFICIENT_BALANCE' | 'POST_NOT_FOUND' | 'WALLET_MISSING' | 'PERMISSION_DENIED' | 'FAILED';

  constructor(code: CoinTipError['code'], message: string) {
    super(message);
    this.name = 'CoinTipError';
    this.code = code;
  }
}

export const MIN_TIP_COINS = 1;
export const MAX_TIP_COINS = 500;

export async function sendCoinTip(params: {
  sender: PublicProfile;
  post: Post;
  amount: number;
  message?: string;
}): Promise<{
  tipId: string;
  amount: number;
  newSenderBalance: number;
  tipsCount: number;
  tipsTotalCoins: number;
}> {
  const amount = Math.floor(Number(params.amount));
  if (!Number.isFinite(amount) || amount < MIN_TIP_COINS || amount > MAX_TIP_COINS) {
    throw new CoinTipError(
      'INVALID_AMOUNT',
      `Enter a whole coin amount between ${MIN_TIP_COINS} and ${MAX_TIP_COINS}.`
    );
  }
  if (!params.sender.uid || params.sender.uid === params.post.authorUid) {
    throw new CoinTipError('SELF_TIP', 'You cannot tip your own reel or video post.');
  }
  if (!isVideoPost(params.post)) {
    throw new CoinTipError('NOT_VIDEO', 'Coin tips are available on reels and video posts.');
  }

  const cleanMessage = (params.message || '').trim().slice(0, 140);
  const dayKey = getDayKey();
  const tipId = makeSafeId('tip');
  const notifId = makeSafeId('notif');
  const postLabel = params.post.mediaType === 'reel' ? 'reel' : 'video post';

  const senderWalletRef = doc(db, 'wallets', params.sender.uid);
  const recipientWalletRef = doc(db, 'wallets', params.post.authorUid);
  const postRef = doc(db, 'posts', params.post.id);
  const tipRef = doc(db, 'coinTips', tipId);
  const tipperStatRef = doc(db, 'tipperStats', params.sender.uid);
  const sentTxRef = doc(db, 'coinTransactions', `${tipId}_sent`);
  const recvTxRef = doc(db, 'coinTransactions', `${tipId}_recv`);
  const notifRef = doc(db, 'notifications', notifId);
  const rawAvatar = (params.sender.avatarUrl || '').trim();
  const safeAvatarUrl =
    rawAvatar === '' ||
    rawAvatar.startsWith('https://') ||
    rawAvatar.startsWith('/api/media/') ||
    rawAvatar.startsWith('/src/assets/')
      ? rawAvatar.slice(0, 500)
      : '';

  try {
    return await runTransaction(db, async (tx) => {
      const [senderWalletSnap, postSnap, tipperStatSnap] = await Promise.all([
        tx.get(senderWalletRef),
        tx.get(postRef),
        tx.get(tipperStatRef),
      ]);

      if (!postSnap.exists()) {
        throw new CoinTipError('POST_NOT_FOUND', 'This post is no longer available.');
      }
      const livePost = postSnap.data() as Post;
      if (livePost.authorUid === params.sender.uid) {
        throw new CoinTipError('SELF_TIP', 'You cannot tip your own reel or video post.');
      }

      if (!senderWalletSnap.exists()) {
        throw new CoinTipError(
          'INSUFFICIENT_BALANCE',
          'You do not have any coins yet. Collect daily check-in or task rewards first.'
        );
      }
      const senderWallet = senderWalletSnap.data() as Wallet;
      const available = Math.max(0, Math.floor(senderWallet.availableCoins || 0));
      if (available < amount) {
        throw new CoinTipError(
          'INSUFFICIENT_BALANCE',
          `Insufficient balance. You have ${available.toLocaleString()} coins available.`
        );
      }

      const nextSenderBalance = available - amount;
      const nextTipsCount = Math.max(0, Math.floor(livePost.tipsCount || 0)) + 1;
      const nextTipsTotal = Math.max(0, Math.floor(livePost.tipsTotalCoins || 0)) + amount;

      const tipRecord: CoinTip = {
        id: tipId,
        postId: livePost.id,
        senderUid: params.sender.uid,
        senderUsername: params.sender.username,
        senderDisplayName: params.sender.displayName,
        recipientUid: livePost.authorUid,
        recipientUsername: livePost.authorUsername,
        amount,
        ...(cleanMessage ? { message: cleanMessage } : {}),
        dayKey,
        createdAt: serverTimestamp(),
      };

      const sentTx: CoinTransaction = {
        id: `${tipId}_sent`,
        uid: params.sender.uid,
        type: 'tip_sent',
        amount: -amount,
        status: 'available',
        referenceId: tipId,
        description: `Tipped @${livePost.authorUsername} on their ${postLabel}`,
        dayKey,
        createdAt: serverTimestamp(),
      };

      const recvTx: CoinTransaction = {
        id: `${tipId}_recv`,
        uid: livePost.authorUid,
        type: 'tip_received',
        amount,
        status: 'available',
        referenceId: tipId,
        description: `Received tip from @${params.sender.username} on your ${postLabel}`,
        dayKey,
        createdAt: serverTimestamp(),
      };

      const notifMessage = cleanMessage
        ? `@${params.sender.username} tipped you ${amount} coins: "${cleanMessage}"`
        : `@${params.sender.username} tipped you ${amount} coins on your ${postLabel}!`;

      const notifRecord: NotificationRecord = {
        id: notifId,
        recipientUid: livePost.authorUid,
        actorUid: params.sender.uid,
        actorUsername: params.sender.username,
        type: 'tip',
        message: notifMessage.slice(0, 220),
        targetId: livePost.id,
        isRead: false,
        createdAt: serverTimestamp(),
      };

      const existingStat = tipperStatSnap.exists()
        ? (tipperStatSnap.data() as TipperStat)
        : null;
      const nextTotalCoinsSent = Math.max(0, Math.floor(existingStat?.totalCoinsSent || 0)) + amount;
      const nextSenderTipsCount = Math.max(0, Math.floor(existingStat?.tipsCount || 0)) + 1;

      tx.set(tipRef, tipRecord);
      tx.set(tipperStatRef, {
        uid: params.sender.uid,
        username: params.sender.username,
        displayName: params.sender.displayName,
        avatarUrl: safeAvatarUrl,
        totalCoinsSent: nextTotalCoinsSent,
        tipsCount: nextSenderTipsCount,
        lastTipId: tipId,
        updatedAt: serverTimestamp(),
      });
      tx.set(sentTxRef, sentTx);
      tx.set(recvTxRef, recvTx);
      tx.update(senderWalletRef, {
        availableCoins: nextSenderBalance,
        lastTipId: tipId,
        updatedAt: serverTimestamp(),
      });
      tx.update(recipientWalletRef, {
        availableCoins: increment(amount),
        totalEarned: increment(amount),
        lastTipId: tipId,
        updatedAt: serverTimestamp(),
      });
      tx.update(postRef, {
        tipsCount: nextTipsCount,
        tipsTotalCoins: nextTipsTotal,
        lastTipId: tipId,
        updatedAt: serverTimestamp(),
      });
      tx.set(notifRef, notifRecord);

      return {
        tipId,
        amount,
        newSenderBalance: nextSenderBalance,
        tipsCount: nextTipsCount,
        tipsTotalCoins: nextTipsTotal,
      };
    });
  } catch (error) {
    if (error instanceof CoinTipError) throw error;
    const code = (error as { code?: string } | null)?.code || '';
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (code === 'not-found' || msg.includes('no document to update')) {
      throw new CoinTipError(
        'WALLET_MISSING',
        "This creator's coin wallet isn't active yet. Try tipping again later."
      );
    }
    if (code === 'permission-denied' || msg.includes('permission') || msg.includes('denied')) {
      throw new CoinTipError(
        'PERMISSION_DENIED',
        'Please make sure your email is verified and sign in again before tipping.'
      );
    }
    console.warn('Coin tip failed:', error);
    throw new CoinTipError('FAILED', 'Could not send your tip right now. Please try again.');
  }
}

export async function listTopTippers(
  maxCount = 25,
  viewerUid?: string,
  isAdminUser = false
): Promise<TipperStat[]> {
  const byUid = new Map<string, TipperStat>();

  try {
    const statsSnap = await getDocs(
      query(
        collection(db, 'tipperStats'),
        orderBy('totalCoinsSent', 'desc'),
        limit(maxCount)
      )
    );
    for (const d of statsSnap.docs) {
      const data = d.data() as TipperStat;
      if (data?.uid && data.totalCoinsSent > 0) {
        byUid.set(data.uid, {
          uid: data.uid,
          username: data.username || 'creator',
          displayName: data.displayName || data.username || 'Creator',
          avatarUrl: data.avatarUrl || '',
          totalCoinsSent: Math.max(0, Math.floor(data.totalCoinsSent || 0)),
          tipsCount: Math.max(1, Math.floor(data.tipsCount || 1)),
          lastTipId: data.lastTipId || '',
          updatedAt: data.updatedAt,
        });
      }
    }
  } catch (err) {
    console.warn('Could not load tipperStats:', err);
  }

  // Merge any accessible coinTips for senders not yet represented in tipperStats
  // (e.g., tips sent before tipperStats existed) without double-counting.
  if (viewerUid) {
    const legacyAgg = new Map<string, TipperStat>();
    const tipQueries = isAdminUser
      ? [query(collection(db, 'coinTips'), limit(250))]
      : [
          query(collection(db, 'coinTips'), where('senderUid', '==', viewerUid), limit(150)),
          query(collection(db, 'coinTips'), where('recipientUid', '==', viewerUid), limit(150)),
        ];
    const seenTipIds = new Set<string>();

    for (const q of tipQueries) {
      try {
        const snap = await getDocs(q);
        for (const d of snap.docs) {
          if (seenTipIds.has(d.id)) continue;
          seenTipIds.add(d.id);
          const tip = d.data() as CoinTip;
          if (!tip?.senderUid || byUid.has(tip.senderUid) || !tip.amount || tip.amount <= 0) {
            continue;
          }
          const existing = legacyAgg.get(tip.senderUid);
          if (existing) {
            existing.totalCoinsSent += Math.floor(tip.amount);
            existing.tipsCount += 1;
          } else {
            legacyAgg.set(tip.senderUid, {
              uid: tip.senderUid,
              username: tip.senderUsername || 'creator',
              displayName: tip.senderDisplayName || tip.senderUsername || 'Creator',
              avatarUrl: '',
              totalCoinsSent: Math.floor(tip.amount),
              tipsCount: 1,
              lastTipId: tip.id || d.id,
              updatedAt: tip.createdAt,
            });
          }
        }
      } catch (err) {
        console.warn('Could not read fallback coinTips:', err);
      }
    }

    const legacyUids = Array.from(legacyAgg.keys());
    if (legacyUids.length > 0) {
      await Promise.all(
        legacyUids.slice(0, 20).map(async (uid) => {
          try {
            const pSnap = await getDoc(doc(db, 'publicProfiles', uid));
            if (pSnap.exists()) {
              const p = pSnap.data() as PublicProfile;
              const entry = legacyAgg.get(uid);
              if (entry) {
                entry.avatarUrl = p.avatarUrl || entry.avatarUrl;
                entry.displayName = p.displayName || entry.displayName;
                entry.username = p.username || entry.username;
              }
            }
          } catch {
            // Leave existing tip metadata intact if profile fetch is unavailable.
          }
        })
      );
      for (const [uid, entry] of legacyAgg.entries()) {
        byUid.set(uid, entry);
      }
    }
  }

  return Array.from(byUid.values())
    .sort((a, b) => b.totalCoinsSent - a.totalCoinsSent || b.tipsCount - a.tipsCount)
    .slice(0, maxCount);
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
  visibility?: PostVisibility;
  fileHash?: string;
  autoApprove?: boolean;
}): Promise<Post> {
  const postId = makeSafeId('post');
  const visibility: PostVisibility = params.visibility || 'public';
  const moderationStatus: ModerationStatus =
    visibility === 'private'
      ? 'private'
      : visibility === 'followers'
      ? 'followers'
      : 'approved';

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
    visibility,
    moderationStatus,
    moderationNote: '',
    likesCount: 0,
    reactionCounts: {},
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
    return {
      ...post,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${postId}`);
  }
}

export async function getPostById(postId: string): Promise<Post | null> {
  if (!postId || !/^[a-zA-Z0-9_\-]+$/.test(postId)) return null;
  try {
    const snap = await getDoc(doc(db, 'posts', postId));
    return snap.exists() ? (snap.data() as Post) : null;
  } catch {
    return null;
  }
}

export async function updatePost(
  postId: string,
  updates: {
    overlayText?: string;
    caption: string;
    hashtags: string[];
    visibility?: PostVisibility;
  }
): Promise<void> {
  const visibility: PostVisibility = updates.visibility || 'public';
  const moderationStatus: ModerationStatus =
    visibility === 'private'
      ? 'private'
      : visibility === 'followers'
      ? 'followers'
      : 'approved';
  try {
    await updateDoc(doc(db, 'posts', postId), {
      overlayText: (updates.overlayText || '').trim().slice(0, 120),
      caption: updates.caption.trim().slice(0, 500),
      hashtags: updates.hashtags.slice(0, 10),
      visibility,
      moderationStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function deletePost(post: Post): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', post.id));
    await updateDoc(doc(db, 'publicProfiles', post.authorUid), {
      postsCount: increment(-1),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}`);
  }
}

export async function listApprovedPosts(maxCount = 40): Promise<Post[]> {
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

export async function listGlobalFeedPosts(
  maxCount = 60,
  viewerUid?: string
): Promise<Post[]> {
  try {
    const [publicPosts, ownPosts] = await Promise.all([
      listApprovedPosts(maxCount),
      viewerUid ? listUserPosts(viewerUid, 30).catch(() => []) : Promise.resolve([]),
    ]);
    const byId = new Map<string, Post>();
    for (const p of publicPosts) {
      if (p.visibility === 'private' && p.authorUid !== viewerUid) continue;
      byId.set(p.id, p);
    }
    for (const p of ownPosts) {
      if (p.moderationStatus === 'rejected' || p.moderationStatus === 'removed') continue;
      byId.set(p.id, p);
    }
    return Array.from(byId.values()).sort((a, b) => {
      const ta = getTimestampMs(a.createdAt);
      const tb = getTimestampMs(b.createdAt);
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

export async function getUserPostReaction(postId: string, uid: string): Promise<ReactionType | null> {
  try {
    const snap = await getDoc(doc(db, 'posts', postId, 'likes', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as { reaction?: ReactionType };
    return data.reaction || 'like';
  } catch {
    return null;
  }
}

export async function setPostReaction(
  post: Post,
  user: PublicProfile,
  nextReaction: ReactionType | null
): Promise<{ reaction: ReactionType | null; likesCount: number; reactionCounts: ReactionCounts }> {
  const likeRef = doc(db, 'posts', post.id, 'likes', user.uid);
  const postRef = doc(db, 'posts', post.id);
  const authorRef = doc(db, 'publicProfiles', post.authorUid);

  try {
    const result = await runTransaction(db, async (tx) => {
      const [likeSnap, postSnap] = await Promise.all([tx.get(likeRef), tx.get(postRef)]);
      if (!postSnap.exists()) {
        throw new Error('Post no longer exists.');
      }
      const pData = postSnap.data() as Post;
      const counts: ReactionCounts = { ...(pData.reactionCounts || {}) };
      let total = Math.max(0, pData.likesCount || 0);
      const prevReaction: ReactionType | null = likeSnap.exists()
        ? ((likeSnap.data() as { reaction?: ReactionType }).reaction || 'like')
        : null;

      // Toggle off if same reaction or null requested
      const finalReaction: ReactionType | null =
        nextReaction === null || prevReaction === nextReaction ? null : nextReaction;

      if (prevReaction === null && finalReaction !== null) {
        // New reaction
        tx.set(likeRef, {
          uid: user.uid,
          postId: post.id,
          reaction: finalReaction,
          createdAt: serverTimestamp(),
        });
        total += 1;
        counts[finalReaction] = (counts[finalReaction] || 0) + 1;
        tx.update(postRef, {
          likesCount: total,
          reactionCounts: counts,
          updatedAt: serverTimestamp(),
        });
        return { reaction: finalReaction, likesCount: total, reactionCounts: counts, deltaAuthor: 1, notify: true };
      } else if (prevReaction !== null && finalReaction === null) {
        // Remove reaction
        tx.delete(likeRef);
        total = Math.max(0, total - 1);
        if (counts[prevReaction] && counts[prevReaction]! > 0) {
          counts[prevReaction] = counts[prevReaction]! - 1;
          if (counts[prevReaction] === 0) delete counts[prevReaction];
        }
        tx.update(postRef, {
          likesCount: total,
          reactionCounts: counts,
          updatedAt: serverTimestamp(),
        });
        return { reaction: null, likesCount: total, reactionCounts: counts, deltaAuthor: -1, notify: false };
      } else if (prevReaction !== null && finalReaction !== null && prevReaction !== finalReaction) {
        // Switch reaction type
        tx.update(likeRef, { reaction: finalReaction });
        if (counts[prevReaction] && counts[prevReaction]! > 0) {
          counts[prevReaction] = counts[prevReaction]! - 1;
          if (counts[prevReaction] === 0) delete counts[prevReaction];
        }
        counts[finalReaction] = (counts[finalReaction] || 0) + 1;
        tx.update(postRef, {
          likesCount: total,
          reactionCounts: counts,
          updatedAt: serverTimestamp(),
        });
        return { reaction: finalReaction, likesCount: total, reactionCounts: counts, deltaAuthor: 0, notify: false };
      }

      return { reaction: prevReaction, likesCount: total, reactionCounts: counts, deltaAuthor: 0, notify: false };
    });

    if (result.deltaAuthor !== 0) {
      await updateDoc(authorRef, {
        likesCount: increment(result.deltaAuthor),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }

    if (result.notify && post.authorUid !== user.uid && result.reaction) {
      await createNotification({
        recipientUid: post.authorUid,
        actorUid: user.uid,
        actorUsername: user.username,
        type: result.reaction === 'like' ? 'like' : 'reaction',
        message: `@${user.username} reacted (${result.reaction}) to your ${post.mediaType}.`,
        targetId: post.id,
      }).catch(() => undefined);
    }

    if (result.notify) {
      const rules = await getRewardRulesSafe();
      if (rules.likeReward > 0) {
        await awardCoins({
          uid: user.uid,
          txId: `like_${user.uid}_${post.id}`,
          type: 'like_reward',
          amount: Math.min(rules.likeReward, 5),
          referenceId: post.id,
          description: `Reward for reacting to @${post.authorUsername}'s ${post.mediaType}`,
        }).catch(() => undefined);
      }
    }

    return {
      reaction: result.reaction,
      likesCount: result.likesCount,
      reactionCounts: result.reactionCounts,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `posts/${post.id}/likes/${user.uid}`);
  }
}

export async function toggleLike(post: Post, user: PublicProfile): Promise<boolean> {
  const res = await setPostReaction(post, user, 'like');
  return Boolean(res.reaction);
}

export async function checkLikedByUser(postId: string, uid: string): Promise<boolean> {
  const reaction = await getUserPostReaction(postId, uid);
  return Boolean(reaction);
}

export async function listComments(postId: string): Promise<PostComment[]> {
  try {
    const q = query(
      collection(db, 'posts', postId, 'comments'),
      where('postId', '==', postId),
      limit(120)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as PostComment);
    return items.sort((a, b) => getTimestampMs(a.createdAt) - getTimestampMs(b.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `posts/${postId}/comments`);
  }
}

export async function addComment(
  post: Post,
  author: PublicProfile,
  body: string,
  parentCommentId?: string
): Promise<PostComment> {
  const commentId = makeSafeId('cmt');
  const trimmed = body.trim().slice(0, 400);
  const comment: PostComment = {
    id: commentId,
    postId: post.id,
    authorUid: author.uid,
    authorUsername: author.username,
    authorDisplayName: author.displayName,
    authorAvatarUrl: author.avatarUrl || '',
    body: trimmed,
    ...(parentCommentId ? { parentCommentId } : {}),
    edited: false,
    likesCount: 0,
    reactionCounts: {},
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'posts', post.id, 'comments', commentId), comment);
    await updateDoc(doc(db, 'posts', post.id), {
      commentsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    if (post.authorUid !== author.uid) {
      await createNotification({
        recipientUid: post.authorUid,
        actorUid: author.uid,
        actorUsername: author.username,
        type: parentCommentId ? 'reply' : 'comment',
        message: `@${author.username} ${parentCommentId ? 'replied on' : 'commented on'} your ${post.mediaType}.`,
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

    return { ...comment, createdAt: Timestamp.now() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${post.id}/comments/${commentId}`);
  }
}

export async function updateComment(postId: string, commentId: string, body: string): Promise<void> {
  const trimmed = body.trim().slice(0, 400);
  if (!trimmed) throw new Error('Comment cannot be empty.');
  try {
    await updateDoc(doc(db, 'posts', postId, 'comments', commentId), {
      body: trimmed,
      edited: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}/comments/${commentId}`);
  }
}

export async function deleteComment(post: Post, commentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', post.id, 'comments', commentId));
    await updateDoc(doc(db, 'posts', post.id), {
      commentsCount: Math.max(0, post.commentsCount - 1),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}/comments/${commentId}`);
  }
}

export async function toggleCommentReaction(
  postId: string,
  commentId: string,
  uid: string,
  nextReaction: ReactionType = 'like'
): Promise<{ reaction: ReactionType | null; likesCount: number }> {
  const rRef = doc(db, 'posts', postId, 'comments', commentId, 'reactions', uid);
  const cRef = doc(db, 'posts', postId, 'comments', commentId);
  try {
    return await runTransaction(db, async (tx) => {
      const [rSnap, cSnap] = await Promise.all([tx.get(rRef), tx.get(cRef)]);
      if (!cSnap.exists()) throw new Error('Comment not found.');
      const cData = cSnap.data() as PostComment;
      let count = Math.max(0, cData.likesCount || 0);
      const prev = rSnap.exists() ? ((rSnap.data() as { reaction?: ReactionType }).reaction || 'like') : null;
      if (prev === nextReaction) {
        tx.delete(rRef);
        count = Math.max(0, count - 1);
        tx.update(cRef, { likesCount: count });
        return { reaction: null, likesCount: count };
      }
      if (prev) {
        tx.update(rRef, { reaction: nextReaction });
        return { reaction: nextReaction, likesCount: count };
      }
      tx.set(rRef, {
        uid,
        commentId,
        reaction: nextReaction,
        createdAt: serverTimestamp(),
      });
      count += 1;
      tx.update(cRef, { likesCount: count });
      return { reaction: nextReaction, likesCount: count };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `posts/${postId}/comments/${commentId}/reactions/${uid}`);
  }
}

export async function listUserCommentReactions(
  postId: string,
  commentIds: string[],
  uid: string
): Promise<Record<string, ReactionType>> {
  const entries = await Promise.all(
    commentIds.slice(0, 60).map(async (cid) => {
      try {
        const snap = await getDoc(doc(db, 'posts', postId, 'comments', cid, 'reactions', uid));
        if (!snap.exists()) return null;
        return [cid, ((snap.data() as { reaction?: ReactionType }).reaction || 'like')] as const;
      } catch {
        return null;
      }
    })
  );
  const out: Record<string, ReactionType> = {};
  for (const e of entries) {
    if (e) out[e[0]] = e[1];
  }
  return out;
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

export async function claimTaskReward(
  task: TaskItem,
  uid: string
): Promise<{ claimed: boolean; amount: number; newBalance?: number; reason?: string }> {
  const dayKey = getDayKey();
  const completionId = task.dailyLimit
    ? `${task.id}_${uid}_${dayKey.replace(/-/g, '')}`
    : `${task.id}_${uid}`;
  const txId = `task_${completionId}`;
  const rewardAmount = Math.min(Math.max(1, Math.floor(task.rewardCoins)), 500);

  const compRef = doc(db, 'taskCompletions', completionId);
  const txRef = doc(db, 'coinTransactions', txId);
  const walletRef = doc(db, 'wallets', uid);

  try {
    // Ensure wallet doc exists before transaction
    const wPre = await getDoc(walletRef).catch(() => null);
    if (!wPre?.exists()) {
      await setDoc(walletRef, {
        uid,
        totalEarned: 0,
        availableCoins: 0,
        pendingCoins: 0,
        dailyEarnedToday: 0,
        dailyEarnedDate: dayKey,
        updatedAt: serverTimestamp(),
      });
    }

    const newBalance = await runTransaction(db, async (tx) => {
      const [existingComp, existingTx, walletSnap] = await Promise.all([
        tx.get(compRef),
        tx.get(txRef),
        tx.get(walletRef),
      ]);
      if (existingComp.exists() || existingTx.exists()) {
        throw new Error('DUPLICATE_REWARD');
      }
      if (!walletSnap.exists()) {
        throw new Error('WALLET_MISSING');
      }
      const current = walletSnap.data() as Wallet;
      const earnedToday = current.dailyEarnedDate === dayKey ? current.dailyEarnedToday : 0;
      if (earnedToday + rewardAmount > 2000) {
        throw new Error('DAILY_LIMIT_REACHED');
      }

      const nextAvailable = (current.availableCoins || 0) + rewardAmount;
      const nextTotal = (current.totalEarned || 0) + rewardAmount;

      tx.set(compRef, {
        id: completionId,
        taskId: task.id,
        uid,
        dayKey,
        rewardCoins: task.rewardCoins,
        completedAt: serverTimestamp(),
      });
      tx.set(txRef, {
        id: txId,
        uid,
        type: 'task_reward',
        amount: rewardAmount,
        status: 'available',
        referenceId: task.id,
        description: `Completed task: ${task.title}`.slice(0, 200),
        dayKey,
        createdAt: serverTimestamp(),
      });
      tx.update(walletRef, {
        totalEarned: nextTotal,
        availableCoins: nextAvailable,
        dailyEarnedToday: earnedToday + rewardAmount,
        dailyEarnedDate: dayKey,
        updatedAt: serverTimestamp(),
      });

      return nextAvailable;
    });

    return { claimed: true, amount: rewardAmount, newBalance };
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_REWARD') {
      return { claimed: false, amount: rewardAmount, reason: 'Already claimed.' };
    }
    if (error instanceof Error && error.message === 'DAILY_LIMIT_REACHED') {
      return { claimed: false, amount: rewardAmount, reason: 'Daily coin limit reached.' };
    }
    console.warn('Task claim error:', error);
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('denied')) {
      return {
        claimed: false,
        amount: rewardAmount,
        reason: 'Could not verify reward eligibility. Make sure your email is verified and retry.',
      };
    }
    return { claimed: false, amount: rewardAmount, reason: 'Could not claim task reward. Please retry.' };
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
    return snap.docs.map((d) => d.data() as ReferralRecord).sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'referrals');
  }
}

export async function getMyReferredRecord(uid: string): Promise<ReferralRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'referrals', uid));
    return snap.exists() ? (snap.data() as ReferralRecord) : null;
  } catch {
    return null;
  }
}

export async function listPendingReferralRewards(uid: string): Promise<PendingReferralReward[]> {
  const results: PendingReferralReward[] = [];
  try {
    const [inviterRefs, ownRef] = await Promise.all([
      listMyReferrals(uid).catch(() => [] as ReferralRecord[]),
      getMyReferredRecord(uid),
    ]);

    for (const r of inviterRefs) {
      const eligible = r.status === 'eligible' || r.status === 'rewarded';
      const coins = r.inviterRewardCoins ?? r.rewardCoins ?? 0;
      if (eligible && !r.inviterClaimed && coins > 0) {
        results.push({ referral: r, role: 'inviter', coins });
      }
    }

    if (ownRef) {
      const eligible = ownRef.status === 'eligible' || ownRef.status === 'rewarded';
      const coins = ownRef.referredRewardCoins ?? 0;
      if (eligible && !ownRef.referredClaimed && coins > 0) {
        results.push({ referral: ownRef, role: 'referred', coins });
      }
    }
  } catch {
    // non-fatal
  }
  return results;
}

export async function claimReferralReward(
  referredUid: string,
  role: 'inviter' | 'referred',
  claimantUid: string
): Promise<{ claimed: boolean; coins: number; newBalance?: number; reason?: string }> {
  const refDocRef = doc(db, 'referrals', referredUid);
  const txId = role === 'inviter' ? `ref_inviter_${referredUid}` : `ref_welcome_${referredUid}`;
  const txRef = doc(db, 'coinTransactions', txId);
  const walletRef = doc(db, 'wallets', claimantUid);
  const dayKey = getDayKey();

  try {
    const result = await runTransaction(db, async (tx) => {
      const [refSnap, txSnap, walletSnap] = await Promise.all([
        tx.get(refDocRef),
        tx.get(txRef),
        tx.get(walletRef),
      ]);

      if (!refSnap.exists()) throw new Error('REF_NOT_FOUND');
      if (txSnap.exists()) throw new Error('ALREADY_CLAIMED');

      const refData = refSnap.data() as ReferralRecord;
      if (refData.status !== 'eligible' && refData.status !== 'rewarded') {
        throw new Error('NOT_ELIGIBLE');
      }

      if (role === 'inviter') {
        if (refData.referrerUid !== claimantUid) throw new Error('UNAUTHORIZED');
        if (refData.inviterClaimed) throw new Error('ALREADY_CLAIMED');
      } else {
        if (refData.referredUid !== claimantUid) throw new Error('UNAUTHORIZED');
        if (refData.referredClaimed) throw new Error('ALREADY_CLAIMED');
      }

      const coins =
        role === 'inviter'
          ? Math.min(Math.max(1, Math.floor(refData.inviterRewardCoins ?? refData.rewardCoins ?? 0)), 2000)
          : Math.min(Math.max(1, Math.floor(refData.referredRewardCoins ?? 0)), 2000);

      if (coins <= 0) throw new Error('NO_REWARD');

      const currentWallet: Wallet = walletSnap.exists()
        ? (walletSnap.data() as Wallet)
        : {
            uid: claimantUid,
            totalEarned: 0,
            availableCoins: 0,
            pendingCoins: 0,
            dailyEarnedToday: 0,
            dailyEarnedDate: dayKey,
          };

      const earnedToday = currentWallet.dailyEarnedDate === dayKey ? currentWallet.dailyEarnedToday : 0;
      const nextAvailable = (currentWallet.availableCoins || 0) + coins;
      const nextTotal = (currentWallet.totalEarned || 0) + coins;

      tx.set(txRef, {
        id: txId,
        uid: claimantUid,
        type: 'referral_bonus',
        amount: coins,
        status: 'available',
        referenceId: referredUid,
        description:
          role === 'inviter'
            ? `Referral bonus for inviting @${refData.referredUsername}`
            : `Welcome bonus from friend's referral (${refData.referralCode})`,
        dayKey,
        createdAt: serverTimestamp(),
      });

      if (walletSnap.exists()) {
        tx.update(walletRef, {
          totalEarned: nextTotal,
          availableCoins: nextAvailable,
          dailyEarnedToday: earnedToday + coins,
          dailyEarnedDate: dayKey,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(walletRef, {
          uid: claimantUid,
          totalEarned: 0,
          availableCoins: 0,
          pendingCoins: 0,
          dailyEarnedToday: 0,
          dailyEarnedDate: dayKey,
          updatedAt: serverTimestamp(),
        });
        tx.update(walletRef, {
          totalEarned: nextTotal,
          availableCoins: nextAvailable,
          dailyEarnedToday: earnedToday + coins,
          dailyEarnedDate: dayKey,
          updatedAt: serverTimestamp(),
        });
      }

      const otherClaimed =
        role === 'inviter' ? Boolean(refData.referredClaimed) : Boolean(refData.inviterClaimed);
      const nextStatus: ReferralRecord['status'] = otherClaimed ? 'rewarded' : refData.status;

      if (role === 'inviter') {
        tx.update(refDocRef, {
          inviterClaimed: true,
          inviterClaimedAt: serverTimestamp(),
          status: nextStatus,
        });
      } else {
        tx.update(refDocRef, {
          referredClaimed: true,
          referredClaimedAt: serverTimestamp(),
          status: nextStatus,
        });
      }

      return { coins, newBalance: nextAvailable };
    });

    await createNotification({
      recipientUid: claimantUid,
      actorUid: claimantUid,
      type: 'reward',
      message:
        role === 'inviter'
          ? `Collected ${result.coins} Coins from your referral reward!`
          : `Collected ${result.coins} Welcome Coins from your invite link!`,
      targetId: referredUid,
    }).catch(() => undefined);

    return { claimed: true, coins: result.coins, newBalance: result.newBalance };
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'ALREADY_CLAIMED') return { claimed: false, coins: 0, reason: 'This referral reward has already been collected.' };
      if (error.message === 'NOT_ELIGIBLE') return { claimed: false, coins: 0, reason: 'This referral is not yet eligible to collect.' };
      if (error.message === 'NO_REWARD') return { claimed: false, coins: 0, reason: 'No reward coins are configured for this referral.' };
    }
    console.warn('Referral reward claim failed:', error);
    return { claimed: false, coins: 0, reason: 'Could not collect referral reward right now. Please try again.' };
  }
}

export async function listAllReferralsForAdmin(maxCount = 150): Promise<ReferralRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'referrals'), limit(maxCount)));
    return snap.docs.map((d) => d.data() as ReferralRecord).sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'referrals');
  }
}

export async function adminUpdateReferralStatus(
  referredUid: string,
  status: ReferralRecord['status'],
  actorUid: string,
  actorEmail: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'referrals', referredUid), { status });
    await logAdminAction(actorUid, actorEmail, 'update_referral_status', `Referral ${referredUid} set to ${status}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `referrals/${referredUid}`);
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

export async function editDirectMessage(
  convId: string,
  msgId: string,
  newBody: string
): Promise<void> {
  const trimmed = newBody.trim().slice(0, 1000);
  if (!trimmed) throw new Error('Message cannot be empty.');
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
      body: trimmed,
      edited: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${convId}/messages/${msgId}`);
  }
}

export async function deleteMessageForMe(
  convId: string,
  msgId: string,
  myUid: string,
  existingDeletedForUids?: string[]
): Promise<void> {
  const next = Array.from(new Set([...(existingDeletedForUids || []), myUid])).slice(0, 2);
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
      deletedForUids: next,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${convId}/messages/${msgId}`);
  }
}

export async function deleteMessageForEveryone(
  convId: string,
  msgId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
      body: 'Message deleted',
      deletedForAll: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${convId}/messages/${msgId}`);
  }
}

export async function setMessageReaction(
  convId: string,
  msgId: string,
  myUid: string,
  nextReaction: ReactionType | null,
  existingReactions?: Record<string, ReactionType>
): Promise<void> {
  const next: Record<string, ReactionType> = { ...(existingReactions || {}) };
  if (nextReaction === null || next[myUid] === nextReaction) {
    delete next[myUid];
  } else {
    next[myUid] = nextReaction;
  }
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
      reactions: next,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${convId}/messages/${msgId}`);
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

// -----------------------------------------------------------------------------
// Advanced Social Controls, Real-Time Notifications, Saved Collections & Pinning
// -----------------------------------------------------------------------------
export function subscribeNotifications(
  uid: string,
  onUpdate: (notifications: NotificationRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'notifications'),
    where('recipientUid', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as NotificationRecord)
        .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
      onUpdate(items);
    },
    (err) => {
      console.warn('Notifications listener error:', err);
      onError?.(err);
    }
  );
}

export async function deleteNotification(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'notifications', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `notifications/${id}`);
  }
}

export async function unblockUser(blockerUid: string, blockedUid: string): Promise<void> {
  if (!blockerUid || !blockedUid || blockerUid === blockedUid) return;
  const id = `${blockerUid}_${blockedUid}`;
  try {
    await deleteDoc(doc(db, 'blocks', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `blocks/${id}`);
  }
}

export async function muteUser(muterUid: string, mutedUid: string): Promise<void> {
  if (!muterUid || !mutedUid || muterUid === mutedUid) return;
  const id = `${muterUid}_${mutedUid}`;
  try {
    await setDoc(doc(db, 'mutes', id), {
      muterUid,
      mutedUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `mutes/${id}`);
  }
}

export async function unmuteUser(muterUid: string, mutedUid: string): Promise<void> {
  if (!muterUid || !mutedUid || muterUid === mutedUid) return;
  const id = `${muterUid}_${mutedUid}`;
  try {
    await deleteDoc(doc(db, 'mutes', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `mutes/${id}`);
  }
}

export async function listMutedIds(muterUid: string): Promise<Set<string>> {
  try {
    const q = query(collection(db, 'mutes'), where('muterUid', '==', muterUid), limit(100));
    const snap = await getDocs(q);
    return new Set(snap.docs.map((d) => (d.data() as { mutedUid: string }).mutedUid));
  } catch {
    return new Set();
  }
}

export async function listFollowerProfiles(ownerUid: string, maxCount = 50): Promise<PublicProfile[]> {
  try {
    const q = query(collection(db, 'follows'), where('followingUid', '==', ownerUid), limit(maxCount));
    const snap = await getDocs(q);
    const uids = Array.from(
      new Set(snap.docs.map((d) => (d.data() as { followerUid: string }).followerUid).filter(Boolean))
    );
    const profiles = await Promise.all(
      uids.map(async (uid) => {
        try {
          const pSnap = await getDoc(doc(db, 'publicProfiles', uid));
          return pSnap.exists() ? (pSnap.data() as PublicProfile) : null;
        } catch {
          return null;
        }
      })
    );
    return profiles.filter((p): p is PublicProfile => p !== null);
  } catch {
    return [];
  }
}

export async function listFollowingProfiles(ownerUid: string, maxCount = 50): Promise<PublicProfile[]> {
  try {
    const q = query(collection(db, 'follows'), where('followerUid', '==', ownerUid), limit(maxCount));
    const snap = await getDocs(q);
    const uids = Array.from(
      new Set(snap.docs.map((d) => (d.data() as { followingUid: string }).followingUid).filter(Boolean))
    );
    const profiles = await Promise.all(
      uids.map(async (uid) => {
        try {
          const pSnap = await getDoc(doc(db, 'publicProfiles', uid));
          return pSnap.exists() ? (pSnap.data() as PublicProfile) : null;
        } catch {
          return null;
        }
      })
    );
    return profiles.filter((p): p is PublicProfile => p !== null);
  } catch {
    return [];
  }
}

export async function listSavedCollections(uid: string): Promise<SavedCollection[]> {
  try {
    const q = query(collection(db, 'savedCollections'), where('uid', '==', uid), limit(40));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as SavedCollection)
      .sort((a, b) => getTimestampMs(b.updatedAt) - getTimestampMs(a.updatedAt));
  } catch {
    return [];
  }
}

export async function createSavedCollection(uid: string, name: string): Promise<SavedCollection> {
  const cleanName = name.trim().slice(0, 50);
  if (!cleanName) throw new Error('Collection name is required.');
  const id = makeSafeId('col');
  const payload: SavedCollection = {
    id,
    uid,
    name: cleanName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'savedCollections', id), payload);
    return {
      ...payload,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `savedCollections/${id}`);
  }
}

export async function renameSavedCollection(colId: string, name: string): Promise<void> {
  const cleanName = name.trim().slice(0, 50);
  if (!cleanName) throw new Error('Collection name is required.');
  try {
    await updateDoc(doc(db, 'savedCollections', colId), {
      name: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `savedCollections/${colId}`);
  }
}

export async function deleteSavedCollection(colId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'savedCollections', colId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `savedCollections/${colId}`);
  }
}

export async function listSavedPostRecords(uid: string): Promise<SavedPostRecord[]> {
  try {
    const q = query(collection(db, 'savedPosts'), where('uid', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SavedPostRecord);
  } catch {
    return [];
  }
}

export async function setSavedPostCollection(
  uid: string,
  postId: string,
  collectionId: string
): Promise<void> {
  const saveId = `${uid}_${postId}`;
  try {
    await updateDoc(doc(db, 'savedPosts', saveId), {
      collectionId: collectionId.slice(0, 128),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `savedPosts/${saveId}`);
  }
}

export async function togglePinPost(postId: string, pinned: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      pinned,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

// -----------------------------------------------------------------------------
// VIP Membership Tiers, Upgrade Popups, Special Badges, Achievements & Leaderboards
// -----------------------------------------------------------------------------
export const DEFAULT_LEADERBOARD_CONFIG: LeaderboardConfig = {
  enabled: true,
  topLimit: 25,
  showCreators: true,
  showReferrals: true,
  showEngagement: true,
  showActive: true,
  showContributors: true,
};

export async function getTierConfigs(): Promise<TierDefinition[]> {
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'tiers'));
    if (snap.exists()) {
      const data = snap.data() as { tiers?: Partial<TierDefinition>[] };
      return normalizeTierConfigs(data.tiers);
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_TIERS;
}

export async function saveTierConfigs(
  tiers: TierDefinition[],
  actorUid: string,
  actorEmail: string
): Promise<void> {
  try {
    const clean = normalizeTierConfigs(tiers).map((t) => ({
      id: t.id,
      name: t.name.trim().slice(0, 40) || t.shortName,
      shortName: t.shortName.trim().slice(0, 20) || t.id,
      description: t.description.trim().slice(0, 180),
      minCoinsEarned: Math.max(0, Math.floor(t.minCoinsEarned)),
      minReferrals: Math.max(0, Math.floor(t.minReferrals)),
      minPosts: Math.max(0, Math.floor(t.minPosts)),
      minLikesReceived: Math.max(0, Math.floor(t.minLikesReceived)),
      bonusCoins: Math.min(1500, Math.max(0, Math.floor(t.bonusCoins))),
      benefits: t.benefits.map((b) => b.trim().slice(0, 120)).filter(Boolean).slice(0, 8),
      accentHex: t.accentHex,
      softBgHex: t.softBgHex,
      borderHex: t.borderHex,
      celebrationTitle: t.celebrationTitle.trim().slice(0, 80),
      celebrationMessage: t.celebrationMessage.trim().slice(0, 240),
    }));
    await setDoc(doc(db, 'appConfig', 'tiers'), {
      tiers: clean,
      updatedByUid: actorUid,
      updatedAt: serverTimestamp(),
    });
    await logAdminAction(actorUid, actorEmail, 'update_tier_config', `Updated ${clean.length} VIP membership tiers`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/tiers');
  }
}

export async function getLeaderboardConfig(): Promise<LeaderboardConfig> {
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'leaderboard'));
    if (snap.exists()) {
      return { ...DEFAULT_LEADERBOARD_CONFIG, ...(snap.data() as Partial<LeaderboardConfig>) };
    }
  } catch {
    // fallback
  }
  return DEFAULT_LEADERBOARD_CONFIG;
}

export async function saveLeaderboardConfig(
  config: Omit<LeaderboardConfig, 'updatedAt' | 'updatedByUid'>,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  try {
    await setDoc(doc(db, 'appConfig', 'leaderboard'), {
      enabled: Boolean(config.enabled),
      topLimit: Math.min(100, Math.max(5, Math.floor(config.topLimit || 25))),
      showCreators: Boolean(config.showCreators),
      showReferrals: Boolean(config.showReferrals),
      showEngagement: Boolean(config.showEngagement),
      showActive: Boolean(config.showActive),
      showContributors: Boolean(config.showContributors),
      updatedByUid: actorUid,
      updatedAt: serverTimestamp(),
    });
    await logAdminAction(actorUid, actorEmail, 'update_leaderboard_config', `Updated leaderboard settings (enabled=${config.enabled}, limit=${config.topLimit})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/leaderboard');
  }
}

export async function listUserTierUpgrades(uid: string): Promise<TierUpgradeRecord[]> {
  try {
    const q = query(collection(db, 'tierUpgrades'), where('uid', '==', uid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TierUpgradeRecord);
  } catch {
    return [];
  }
}

export async function recordTierUpgradeIfEligible(
  uid: string,
  previousTier: MembershipTierId,
  newTier: MembershipTierId,
  tiers: TierDefinition[]
): Promise<TierUpgradeRecord | null> {
  if (previousTier === newTier) return null;
  const targetDef = getTierById(newTier, tiers);
  const bonusCoins = Math.min(1500, Math.max(0, Math.floor(targetDef.bonusCoins || 0)));
  const upgradeId = `${uid}_${newTier}`;
  const upgradeRef = doc(db, 'tierUpgrades', upgradeId);
  const profileRef = doc(db, 'publicProfiles', uid);
  const txId = `tier_bonus_${uid}_${newTier}`;
  const txRef = doc(db, 'coinTransactions', txId);
  const walletRef = doc(db, 'wallets', uid);
  const dayKey = getDayKey();

  try {
    const created = await runTransaction(db, async (tx) => {
      const existing = await tx.get(upgradeRef);
      if (existing.exists()) {
        return null;
      }

      const record: TierUpgradeRecord = {
        id: upgradeId,
        uid,
        previousTier,
        newTier,
        bonusCoins,
        seen: false,
        upgradedAt: serverTimestamp(),
      };
      tx.set(upgradeRef, record);
      tx.update(profileRef, {
        activeTier: newTier,
        updatedAt: serverTimestamp(),
      });

      if (bonusCoins > 0) {
        const walletSnap = await tx.get(walletRef);
        const existingTx = await tx.get(txRef);
        if (!existingTx.exists() && walletSnap.exists()) {
          const w = walletSnap.data() as Wallet;
          const earnedToday = w.dailyEarnedDate === dayKey ? w.dailyEarnedToday : 0;
          tx.set(txRef, {
            id: txId,
            uid,
            type: 'tier_bonus',
            amount: bonusCoins,
            status: 'available',
            referenceId: upgradeId,
            description: `VIP tier upgrade bonus: ${targetDef.name}`,
            dayKey,
            createdAt: serverTimestamp(),
          });
          tx.update(walletRef, {
            totalEarned: (w.totalEarned || 0) + bonusCoins,
            availableCoins: (w.availableCoins || 0) + bonusCoins,
            dailyEarnedToday: earnedToday + bonusCoins,
            dailyEarnedDate: dayKey,
            updatedAt: serverTimestamp(),
          });
        }
      }

      return record;
    });

    if (created) {
      await createNotification({
        recipientUid: uid,
        actorUid: uid,
        type: 'tier_upgrade',
        message:
          bonusCoins > 0
            ? `Congratulations! You reached ${targetDef.name} and earned +${bonusCoins} bonus Coins!`
            : `Congratulations! You have been upgraded to ${targetDef.name}!`,
        targetId: newTier,
      }).catch(() => undefined);
    }
    return created;
  } catch (err) {
    console.warn('Tier upgrade sync skipped:', err);
    return null;
  }
}

export async function markTierUpgradeSeen(upgradeId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'tierUpgrades', upgradeId), { seen: true });
  } catch {
    // non-fatal
  }
}

export async function listUserBadges(uid: string): Promise<UserBadgeRecord[]> {
  try {
    const q = query(collection(db, 'userBadges'), where('uid', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserBadgeRecord);
  } catch {
    return [];
  }
}

export async function listAllUserBadges(maxCount = 200): Promise<UserBadgeRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'userBadges'), limit(maxCount)));
    return snap.docs.map((d) => d.data() as UserBadgeRecord);
  } catch {
    return [];
  }
}

export async function grantSpecialBadge(
  uid: string,
  badgeId: SpecialBadgeId,
  badgeName: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const docId = `${uid}_${badgeId}`;
  try {
    await setDoc(doc(db, 'userBadges', docId), {
      id: docId,
      uid,
      badgeId,
      grantedByUid: actorUid,
      grantedAt: serverTimestamp(),
    });
    await createNotification({
      recipientUid: uid,
      actorUid,
      type: 'badge',
      message: `You were awarded the special "${badgeName}" badge on VeloReels!`,
      targetId: badgeId,
    }).catch(() => undefined);
    await logAdminAction(actorUid, actorEmail, 'grant_special_badge', `Granted badge ${badgeId} to ${uid}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `userBadges/${docId}`);
  }
}

export async function revokeSpecialBadge(
  uid: string,
  badgeId: SpecialBadgeId,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const docId = `${uid}_${badgeId}`;
  try {
    await deleteDoc(doc(db, 'userBadges', docId));
    await logAdminAction(actorUid, actorEmail, 'revoke_special_badge', `Revoked badge ${badgeId} from ${uid}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `userBadges/${docId}`);
  }
}

export async function setUserVerified(
  uid: string,
  isVerified: boolean,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'publicProfiles', uid), {
      isVerified,
      updatedAt: serverTimestamp(),
    });
    if (isVerified) {
      await createNotification({
        recipientUid: uid,
        actorUid,
        type: 'badge',
        message: 'Your VeloReels account is now officially Verified!',
        targetId: 'verified',
      }).catch(() => undefined);
    }
    await logAdminAction(actorUid, actorEmail, 'set_user_verified', `Set isVerified=${isVerified} for ${uid}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
  }
}

export async function listUserAchievements(uid: string): Promise<UserAchievementRecord[]> {
  try {
    const q = query(collection(db, 'userAchievements'), where('uid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserAchievementRecord);
  } catch {
    return [];
  }
}

export async function claimAchievementReward(
  uid: string,
  achievementId: string,
  title: string,
  rewardCoins: number
): Promise<{ claimed: boolean; newBalance?: number; reason?: string }> {
  const safeCoins = Math.min(1000, Math.max(0, Math.floor(rewardCoins)));
  const docId = `${uid}_${achievementId}`;
  const achRef = doc(db, 'userAchievements', docId);
  const txId = `ach_${uid}_${achievementId}`.slice(0, 160);
  const txRef = doc(db, 'coinTransactions', txId);
  const walletRef = doc(db, 'wallets', uid);
  const dayKey = getDayKey();

  try {
    const newBalance = await runTransaction(db, async (tx) => {
      const [achSnap, txSnap, walletSnap] = await Promise.all([
        tx.get(achRef),
        tx.get(txRef),
        tx.get(walletRef),
      ]);
      if (achSnap.exists() || txSnap.exists()) {
        throw new Error('ALREADY_CLAIMED');
      }

      tx.set(achRef, {
        id: docId,
        uid,
        achievementId,
        rewardCoins: safeCoins,
        claimedAt: serverTimestamp(),
      });

      let nextBal: number | undefined;
      if (safeCoins > 0) {
        const w: Wallet = walletSnap.exists()
          ? (walletSnap.data() as Wallet)
          : {
              uid,
              totalEarned: 0,
              availableCoins: 0,
              pendingCoins: 0,
              dailyEarnedToday: 0,
              dailyEarnedDate: dayKey,
            };
        const earnedToday = w.dailyEarnedDate === dayKey ? w.dailyEarnedToday : 0;
        nextBal = (w.availableCoins || 0) + safeCoins;
        tx.set(txRef, {
          id: txId,
          uid,
          type: 'achievement_reward',
          amount: safeCoins,
          status: 'available',
          referenceId: achievementId,
          description: `Achievement unlocked: ${title}`,
          dayKey,
          createdAt: serverTimestamp(),
        });
        if (walletSnap.exists()) {
          tx.update(walletRef, {
            totalEarned: (w.totalEarned || 0) + safeCoins,
            availableCoins: nextBal,
            dailyEarnedToday: earnedToday + safeCoins,
            dailyEarnedDate: dayKey,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(walletRef, {
            uid,
            totalEarned: 0,
            availableCoins: 0,
            pendingCoins: 0,
            dailyEarnedToday: 0,
            dailyEarnedDate: dayKey,
            updatedAt: serverTimestamp(),
          });
          tx.update(walletRef, {
            totalEarned: (w.totalEarned || 0) + safeCoins,
            availableCoins: nextBal,
            dailyEarnedToday: earnedToday + safeCoins,
            dailyEarnedDate: dayKey,
            updatedAt: serverTimestamp(),
          });
        }
      }
      return nextBal;
    });

    await createNotification({
      recipientUid: uid,
      actorUid: uid,
      type: 'achievement',
      message: `Achievement unlocked: "${title}" (+${safeCoins} Coins)!`,
      targetId: achievementId,
    }).catch(() => undefined);

    return { claimed: true, newBalance };
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
      return { claimed: false, reason: 'Achievement already claimed.' };
    }
    console.warn('Achievement claim failed:', err);
    return { claimed: false, reason: 'Could not claim achievement right now.' };
  }
}

export async function getLeaderboardData(
  category: LeaderboardCategory,
  timeframe: LeaderboardTimeframe,
  maxLimit = 25
): Promise<LeaderboardEntry[]> {
  const cutoffMs =
    Date.now() -
    (timeframe === 'daily' ? 86400_000 : timeframe === 'weekly' ? 7 * 86400_000 : 30 * 86400_000);

  const toMs = (ts: unknown): number => {
    if (!ts) return 0;
    if (typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
      return (ts as { toMillis: () => number }).toMillis();
    }
    if (typeof ts === 'object' && 'seconds' in ts) {
      return Number((ts as { seconds: number }).seconds) * 1000;
    }
    return 0;
  };

  try {
    const profilesSnap = await getDocs(
      query(collection(db, 'publicProfiles'), where('isPrivate', '==', false), limit(100))
    );
    const profiles = new Map<string, PublicProfile>();
    profilesSnap.docs.forEach((d) => {
      const p = d.data() as PublicProfile;
      profiles.set(p.uid, p);
    });

    if (category === 'contributors') {
      const tipsSnap = await getDocs(query(collection(db, 'tipperStats'), limit(100)));
      return tipsSnap.docs
        .map((d) => d.data() as TipperStat)
        .filter((s) => timeframe === 'monthly' || toMs(s.updatedAt) >= cutoffMs || toMs(s.updatedAt) === 0)
        .map((s) => {
          const p = profiles.get(s.uid);
          return {
            uid: s.uid,
            username: p?.username || s.username,
            displayName: p?.displayName || s.displayName,
            avatarUrl: p?.avatarUrl || s.avatarUrl || '',
            isVerified: Boolean(p?.isVerified),
            activeTier: (p?.activeTier || 'bronze') as MembershipTierId,
            score: s.totalCoinsSent,
            metricLabel: 'Coins tipped',
            secondaryValue: `${s.tipsCount} ${s.tipsCount === 1 ? 'tip' : 'tips'}`,
          };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, maxLimit);
    }

    if (category === 'referrals') {
      // Public profiles only store aggregate metrics; referrals collection is scoped by owner/admin for privacy,
      // so gracefully combine visible profiles' verified status and use my own referrals if non-admin.
      const refsSnap = await getDocs(query(collection(db, 'referrals'), limit(200))).catch(() => null);
      const refCounts = new Map<string, number>();
      if (refsSnap) {
        refsSnap.docs.forEach((d) => {
          const r = d.data() as ReferralRecord;
          if ((r.status === 'eligible' || r.status === 'rewarded') && (timeframe === 'monthly' || toMs(r.createdAt) >= cutoffMs)) {
            refCounts.set(r.referrerUid, (refCounts.get(r.referrerUid) || 0) + 1);
          }
        });
      }
      const list: LeaderboardEntry[] = [];
      refCounts.forEach((count, uid) => {
        const p = profiles.get(uid);
        if (!p) return;
        list.push({
          uid: p.uid,
          username: p.username,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl || '',
          isVerified: Boolean(p.isVerified),
          activeTier: (p.activeTier || 'bronze') as MembershipTierId,
          score: count,
          metricLabel: count === 1 ? 'invite' : 'invites',
        });
      });
      return list.sort((a, b) => b.score - a.score).slice(0, maxLimit);
    }

    // For creators / engagement / active: aggregate from approved public posts within timeframe
    const postsSnap = await getDocs(
      query(collection(db, 'posts'), where('moderationStatus', '==', 'approved'), limit(200))
    );
    const agg = new Map<string, { posts: number; likes: number; comments: number; views: number; shares: number }>();
    postsSnap.docs.forEach((d) => {
      const post = d.data() as Post;
      const ms = toMs(post.createdAt);
      if (timeframe !== 'monthly' && ms > 0 && ms < cutoffMs) return;
      const cur = agg.get(post.authorUid) || { posts: 0, likes: 0, comments: 0, views: 0, shares: 0 };
      cur.posts += 1;
      cur.likes += post.likesCount || 0;
      cur.comments += post.commentsCount || 0;
      cur.views += post.viewsCount || 0;
      cur.shares += post.sharesCount || 0;
      agg.set(post.authorUid, cur);
    });

    const entries: LeaderboardEntry[] = [];
    profiles.forEach((p) => {
      const a = agg.get(p.uid);
      if (category === 'creators') {
        const score = (a?.views || 0) + (a?.likes || 0) * 5 + (timeframe === 'monthly' ? (p.followersCount || 0) * 10 : 0);
        if (score <= 0) return;
        entries.push({
          uid: p.uid,
          username: p.username,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl || '',
          isVerified: Boolean(p.isVerified),
          activeTier: (p.activeTier || 'bronze') as MembershipTierId,
          score,
          metricLabel: 'creator score',
          secondaryValue: `${a?.posts || p.postsCount || 0} posts`,
        });
      } else if (category === 'engagement') {
        const score = (a?.likes || 0) + (a?.comments || 0) * 2 + (a?.shares || 0) * 3;
        if (score <= 0) return;
        entries.push({
          uid: p.uid,
          username: p.username,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl || '',
          isVerified: Boolean(p.isVerified),
          activeTier: (p.activeTier || 'bronze') as MembershipTierId,
          score,
          metricLabel: 'engagement',
          secondaryValue: `${a?.likes || 0} likes`,
        });
      } else if (category === 'active') {
        const score = (a?.posts || 0) * 10 + (a?.comments || 0) * 2 + (a?.shares || 0);
        if (score <= 0) return;
        entries.push({
          uid: p.uid,
          username: p.username,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl || '',
          isVerified: Boolean(p.isVerified),
          activeTier: (p.activeTier || 'bronze') as MembershipTierId,
          score,
          metricLabel: 'activity pts',
          secondaryValue: `${a?.posts || 0} posts`,
        });
      }
    });

    return entries.sort((a, b) => b.score - a.score).slice(0, maxLimit);
  } catch {
    return [];
  }
}



