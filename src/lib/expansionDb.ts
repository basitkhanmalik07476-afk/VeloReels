import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  runTransaction,
} from 'firebase/firestore';
import { db, auth } from './firebase.ts';
import { uploadMediaDirect, type DirectUploadMediaType } from './upload.ts';
import type { PublicProfile } from '../types.ts';
import {
  DEFAULT_ECONOMY_CONFIG,
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PRIVACY_SETTINGS,
  DEFAULT_VIRTUAL_GIFTS,
  type CloseFriendRecord,
  type CollabInvite,
  type CommunityJoinRequest,
  type CommunityMember,
  type CommunityPost,
  type CommunityRecord,
  type CreatorEventRecord,
  type DailyStreakRecord,
  type DraftRecord,
  type EconomyConfig,
  type FeatureFlagsConfig,
  type GiftTransaction,
  type GroupChat,
  type GroupMessage,
  type IntegrationStatus,
  type LiveComment,
  type LiveSession,
  type NotificationCategory,
  type PollRecord,
  type PrivacySecuritySettings,
  type ProfileCustomization,
  type RepostRecord,
  type ScheduledPostRecord,
  type VirtualGiftItem,
  type WithdrawalRequest,
} from './expansionTypes.ts';

function dayKeyUtc(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function randomId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

async function getAuthHeaders(): Promise<HeadersInit> {
  const token = await auth.currentUser?.getIdToken();
  return token ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' };
}

export async function sendExpansionNotification(params: {
  recipientUid: string;
  actorUid: string;
  actorUsername: string;
  type: NotificationCategory;
  message: string;
  targetId?: string;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  try {
    const id = randomId('ntf');
    await setDoc(doc(db, 'notifications', id), {
      id,
      recipientUid: params.recipientUid,
      actorUid: params.actorUid,
      actorUsername: params.actorUsername,
      type: params.type,
      message: params.message.slice(0, 215),
      ...(params.targetId ? { targetId: params.targetId } : {}),
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking notification failure
  }
}

// -----------------------------------------------------------------------------
// Integration Status & Server AI Assistant Calls
// -----------------------------------------------------------------------------
export async function fetchIntegrationStatus(): Promise<{
  integrations: IntegrationStatus;
  notes: Record<string, string>;
}> {
  const res = await fetch('/api/integrations/status');
  if (!res.ok) throw new Error('Could not check integration status.');
  const json = await res.json();
  return { integrations: json.integrations, notes: json.notes || {} };
}

export async function callAiCaption(payload: {
  topic: string;
  description?: string;
  length: 'short' | 'medium' | 'long';
  tone: 'engaging' | 'professional' | 'funny' | 'inspiring' | 'casual' | 'urdu_english';
  language: string;
  mediaType: 'reel' | 'photo' | 'post' | 'story';
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
}): Promise<{ captions: string[]; hookLine: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai/caption', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.ok) throw new Error(json.error || 'AI caption generation failed.');
  return { captions: json.captions || [], hookLine: json.hookLine || '' };
}

export async function callAiHashtags(payload: {
  description: string;
  category: string;
  language: string;
  count?: number;
}): Promise<{ hashtags: string[]; disclaimer?: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai/hashtags', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.ok) throw new Error(json.error || 'AI hashtag generation failed.');
  return { hashtags: json.hashtags || [], disclaimer: json.disclaimer };
}

export async function callAiIdeas(payload: {
  mode: 'daily_ideas' | 'reel_ideas' | 'topics' | 'improve_caption' | 'titles' | 'script_outline';
  topic: string;
  audience?: string;
  tone?: string;
  language: string;
}): Promise<{ items: Array<{ title: string; detail: string }>; audienceTip: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai/ideas', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.ok) throw new Error(json.error || 'AI ideas generation failed.');
  return { items: json.items || [], audienceTip: json.audienceTip || '' };
}

const ALLOWED_EXPANSION_MEDIA_TYPES = new Set<DirectUploadMediaType>([
  'reel',
  'photo',
  'post',
  'avatar',
  'cover',
  'story',
  'voice',
  'community',
  'gift',
  'attachment',
]);

export async function uploadMediaAsset(file: File | Blob, mediaType: string, filename = 'upload.bin'): Promise<{ url: string; mimeType: string; size: number }> {
  const safeMediaType: DirectUploadMediaType = ALLOWED_EXPANSION_MEDIA_TYPES.has(
    mediaType as DirectUploadMediaType
  )
    ? (mediaType as DirectUploadMediaType)
    : 'attachment';
  const result = await uploadMediaDirect(file, {
    mediaType: safeMediaType,
    filename,
  });
  if (!result.verified || !result.mediaUrl) {
    throw new Error('Upload could not be verified on storage. Please retry.');
  }
  return { url: result.mediaUrl, mimeType: result.mimeType, size: result.size };
}

// -----------------------------------------------------------------------------
// Polls & Voting
// -----------------------------------------------------------------------------
export async function createPoll(params: {
  author: PublicProfile;
  question: string;
  description?: string;
  options: string[];
  allowMultiple: boolean;
  targetType: 'post' | 'story';
  targetId?: string;
  durationHours?: number;
}): Promise<PollRecord> {
  const id = randomId('poll');
  const cleanOptions = params.options.map((o) => o.trim()).filter(Boolean).slice(0, 6);
  if (cleanOptions.length < 2) throw new Error('Provide at least 2 poll options.');
  const endsAt = params.durationHours
    ? new Date(Date.now() + params.durationHours * 3600_000)
    : new Date(Date.now() + 72 * 3600_000);
  const docData = {
    id,
    authorUid: params.author.uid,
    authorUsername: params.author.username,
    question: params.question.trim().slice(0, 200),
    description: (params.description || '').trim().slice(0, 240),
    options: cleanOptions,
    optionCounts: cleanOptions.map(() => 0),
    totalVotes: 0,
    allowMultiple: params.allowMultiple,
    targetType: params.targetType,
    ...(params.targetId ? { targetId: params.targetId } : {}),
    endsAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'polls', id), docData);
  return { ...docData, endsAt } as PollRecord;
}

export async function getPoll(pollId: string): Promise<PollRecord | null> {
  const snap = await getDoc(doc(db, 'polls', pollId));
  return snap.exists() ? (snap.data() as PollRecord) : null;
}

export async function getUserPollVote(pollId: string, uid: string): Promise<number[] | null> {
  const snap = await getDoc(doc(db, 'polls', pollId, 'votes', uid));
  if (!snap.exists()) return null;
  const data = snap.data() as { selectedIndices?: number[] };
  return Array.isArray(data.selectedIndices) ? data.selectedIndices : null;
}

export async function castPollVote(params: {
  pollId: string;
  voter: PublicProfile;
  selectedIndices: number[];
}): Promise<PollRecord> {
  const pollRef = doc(db, 'polls', params.pollId);
  const voteRef = doc(db, 'polls', params.pollId, 'votes', params.voter.uid);
  const uniqueIdx = Array.from(new Set(params.selectedIndices));
  if (uniqueIdx.length === 0) throw new Error('Select at least one option.');

  const updated = await runTransaction(db, async (tx) => {
    const [pollSnap, voteSnap] = await Promise.all([tx.get(pollRef), tx.get(voteRef)]);
    if (!pollSnap.exists()) throw new Error('Poll not found.');
    if (voteSnap.exists()) throw new Error('You have already voted in this poll.');
    const poll = pollSnap.data() as PollRecord;
    const indices = poll.allowMultiple ? uniqueIdx : [uniqueIdx[0]];
    const counts = [...(poll.optionCounts || poll.options.map(() => 0))];
    for (const idx of indices) {
      if (idx >= 0 && idx < counts.length) counts[idx] = (counts[idx] || 0) + 1;
    }
    const totalVotes = (poll.totalVotes || 0) + 1;
    tx.set(voteRef, {
      uid: params.voter.uid,
      selectedIndices: indices,
      createdAt: serverTimestamp(),
    });
    tx.update(pollRef, {
      optionCounts: counts,
      totalVotes,
      updatedAt: serverTimestamp(),
    });
    return { ...poll, optionCounts: counts, totalVotes };
  });

  await sendExpansionNotification({
    recipientUid: updated.authorUid,
    actorUid: params.voter.uid,
    actorUsername: params.voter.username,
    type: 'poll',
    message: `@${params.voter.username} voted on your poll "${updated.question.slice(0, 60)}"`,
    targetId: params.pollId,
  });

  return updated;
}

// -----------------------------------------------------------------------------
// Collaboration Invites
// -----------------------------------------------------------------------------
export async function sendCollabInvite(params: {
  postId: string;
  inviter: PublicProfile;
  invitee: PublicProfile;
  captionPreview: string;
}): Promise<CollabInvite> {
  if (params.inviter.uid === params.invitee.uid) throw new Error('You cannot collaborate with yourself.');
  const id = `collab_${params.postId}_${params.invitee.uid}`;
  const data = {
    id,
    postId: params.postId,
    inviterUid: params.inviter.uid,
    inviterUsername: params.inviter.username,
    inviterDisplayName: params.inviter.displayName,
    inviteeUid: params.invitee.uid,
    inviteeUsername: params.invitee.username,
    captionPreview: params.captionPreview.slice(0, 120),
    status: 'pending' as const,
    createdAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'collabInvites', id), data);
  await sendExpansionNotification({
    recipientUid: params.invitee.uid,
    actorUid: params.inviter.uid,
    actorUsername: params.inviter.username,
    type: 'collab',
    message: `@${params.inviter.username} invited you to collaborate on a post.`,
    targetId: params.postId,
  });
  return data;
}

export async function listMyCollabInvites(uid: string): Promise<CollabInvite[]> {
  const q = query(collection(db, 'collabInvites'), where('inviteeUid', '==', uid), limit(30));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as CollabInvite);
}

export async function respondCollabInvite(invite: CollabInvite, accept: boolean, actor: PublicProfile): Promise<void> {
  const inviteRef = doc(db, 'collabInvites', invite.id);
  await updateDoc(inviteRef, {
    status: accept ? 'accepted' : 'declined',
    respondedAt: serverTimestamp(),
  });
  if (accept) {
    try {
      await updateDoc(doc(db, 'posts', invite.postId), {
        collaboratorUids: arrayUnion(actor.uid),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore if post removed
    }
  }
  await sendExpansionNotification({
    recipientUid: invite.inviterUid,
    actorUid: actor.uid,
    actorUsername: actor.username,
    type: 'collab',
    message: accept
      ? `@${actor.username} accepted your collaboration invite.`
      : `@${actor.username} declined your collaboration invite.`,
    targetId: invite.postId,
  });
}

// -----------------------------------------------------------------------------
// Reposts & Quote Posts
// -----------------------------------------------------------------------------
export async function toggleRepost(params: {
  user: PublicProfile;
  originalPostId: string;
  originalAuthorUid: string;
  originalAuthorUsername: string;
  quoteText?: string;
}): Promise<{ reposted: boolean }> {
  const repostId = `${params.user.uid}_${params.originalPostId}`;
  const ref = doc(db, 'reposts', repostId);
  const existing = await getDoc(ref);
  if (existing.exists() && !params.quoteText) {
    await deleteDoc(ref);
    try {
      await updateDoc(doc(db, 'posts', params.originalPostId), {
        repostCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore counter mismatch
    }
    return { reposted: false };
  }
  await setDoc(ref, {
    id: repostId,
    uid: params.user.uid,
    username: params.user.username,
    displayName: params.user.displayName,
    originalPostId: params.originalPostId,
    originalAuthorUid: params.originalAuthorUid,
    originalAuthorUsername: params.originalAuthorUsername,
    ...(params.quoteText?.trim() ? { quoteText: params.quoteText.trim().slice(0, 300) } : {}),
    createdAt: serverTimestamp(),
  });
  if (!existing.exists()) {
    try {
      await updateDoc(doc(db, 'posts', params.originalPostId), {
        repostCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore
    }
  }
  await sendExpansionNotification({
    recipientUid: params.originalAuthorUid,
    actorUid: params.user.uid,
    actorUsername: params.user.username,
    type: 'repost',
    message: params.quoteText?.trim()
      ? `@${params.user.username} quoted your post.`
      : `@${params.user.username} reposted your post.`,
    targetId: params.originalPostId,
  });
  return { reposted: true };
}

export async function listUserReposts(uid: string): Promise<RepostRecord[]> {
  const q = query(collection(db, 'reposts'), where('uid', '==', uid), limit(40));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as RepostRecord);
}

// -----------------------------------------------------------------------------
// Close Friends (Strictly Owner-Only)
// -----------------------------------------------------------------------------
export async function listCloseFriends(uid: string): Promise<CloseFriendRecord[]> {
  const snap = await getDocs(collection(db, 'users', uid, 'closeFriends'));
  return snap.docs.map((d) => d.data() as CloseFriendRecord);
}

export async function addCloseFriend(ownerUid: string, friend: PublicProfile): Promise<void> {
  await setDoc(doc(db, 'users', ownerUid, 'closeFriends', friend.uid), {
    uid: friend.uid,
    username: friend.username,
    displayName: friend.displayName,
    avatarUrl: friend.avatarUrl || '',
    addedAt: serverTimestamp(),
  });
}

export async function removeCloseFriend(ownerUid: string, friendUid: string): Promise<void> {
  await deleteDoc(doc(db, 'users', ownerUid, 'closeFriends', friendUid));
}

// -----------------------------------------------------------------------------
// Drafts & Scheduled Posts
// -----------------------------------------------------------------------------
export async function saveDraft(ownerUid: string, draft: Omit<DraftRecord, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<DraftRecord> {
  const id = draft.id || randomId('draft');
  const payload = {
    id,
    ownerUid,
    mediaType: draft.mediaType,
    caption: draft.caption.slice(0, 500),
    hashtags: draft.hashtags.slice(0, 10),
    mediaUrl: draft.mediaUrl || '',
    location: draft.location || '',
    visibility: draft.visibility,
    filterPreset: draft.filterPreset || 'natural',
    updatedAt: serverTimestamp(),
    ...(draft.id ? {} : { createdAt: serverTimestamp() }),
  };
  await setDoc(doc(db, 'drafts', id), payload, { merge: true });
  return payload as DraftRecord;
}

export async function listDrafts(ownerUid: string): Promise<DraftRecord[]> {
  const q = query(collection(db, 'drafts'), where('ownerUid', '==', ownerUid), limit(40));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as DraftRecord);
}

export async function deleteDraft(draftId: string): Promise<void> {
  await deleteDoc(doc(db, 'drafts', draftId));
}

export async function createScheduledPost(ownerUid: string, params: Omit<ScheduledPostRecord, 'id' | 'ownerUid' | 'status' | 'createdAt' | 'updatedAt'>): Promise<ScheduledPostRecord> {
  const id = randomId('sched');
  const payload = {
    id,
    ownerUid,
    ...params,
    status: 'scheduled' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'scheduledPosts', id), payload);
  return payload;
}

export async function listScheduledPosts(ownerUid: string): Promise<ScheduledPostRecord[]> {
  const q = query(collection(db, 'scheduledPosts'), where('ownerUid', '==', ownerUid), limit(50));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as ScheduledPostRecord);
}

export async function updateScheduledPost(id: string, patch: Partial<Pick<ScheduledPostRecord, 'scheduledForIso' | 'caption' | 'status'>>): Promise<void> {
  await updateDoc(doc(db, 'scheduledPosts', id), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

// -----------------------------------------------------------------------------
// Economy, Virtual Gifts & Withdrawals
// -----------------------------------------------------------------------------
export async function getEconomyConfig(): Promise<EconomyConfig> {
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'economy'));
    return snap.exists() ? { ...DEFAULT_ECONOMY_CONFIG, ...(snap.data() as Partial<EconomyConfig>) } : DEFAULT_ECONOMY_CONFIG;
  } catch {
    return DEFAULT_ECONOMY_CONFIG;
  }
}

export async function saveEconomyConfig(config: EconomyConfig, adminUid: string): Promise<void> {
  await setDoc(doc(db, 'appConfig', 'economy'), {
    ...config,
    updatedByUid: adminUid,
    updatedAt: serverTimestamp(),
  });
}

export async function getFeatureFlags(): Promise<FeatureFlagsConfig> {
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'features'));
    return snap.exists() ? { ...DEFAULT_FEATURE_FLAGS, ...(snap.data() as Partial<FeatureFlagsConfig>) } : DEFAULT_FEATURE_FLAGS;
  } catch {
    return DEFAULT_FEATURE_FLAGS;
  }
}

export async function saveFeatureFlags(flags: FeatureFlagsConfig, adminUid: string): Promise<void> {
  await setDoc(doc(db, 'appConfig', 'features'), {
    ...flags,
    updatedByUid: adminUid,
    updatedAt: serverTimestamp(),
  });
}

export async function listVirtualGifts(): Promise<VirtualGiftItem[]> {
  try {
    const snap = await getDocs(collection(db, 'virtualGifts'));
    if (snap.empty) return DEFAULT_VIRTUAL_GIFTS;
    return snap.docs
      .map((d) => d.data() as VirtualGiftItem)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  } catch {
    return DEFAULT_VIRTUAL_GIFTS;
  }
}

export async function saveVirtualGift(gift: VirtualGiftItem): Promise<void> {
  await setDoc(doc(db, 'virtualGifts', gift.id), gift);
}

export async function sendVirtualGift(params: {
  sender: PublicProfile;
  recipientUid: string;
  recipientUsername: string;
  gift: VirtualGiftItem;
  postId?: string;
  message?: string;
}): Promise<GiftTransaction> {
  if (params.sender.uid === params.recipientUid) throw new Error('You cannot gift yourself.');
  const economy = await getEconomyConfig();
  const coinCost = Math.max(1, Math.floor(params.gift.coinPrice));
  const creatorShareCoins = Math.max(1, Math.floor((coinCost * (economy.creatorSharePercent || 70)) / 100));
  const txId = randomId('gft');
  const senderWalletRef = doc(db, 'wallets', params.sender.uid);
  const recipientWalletRef = doc(db, 'wallets', params.recipientUid);
  const giftTxRef = doc(db, 'giftTransactions', txId);

  const txRecord = await runTransaction(db, async (tx) => {
    const senderSnap = await tx.get(senderWalletRef);
    const recipientSnap = await tx.get(recipientWalletRef);
    const available = senderSnap.exists() ? Number(senderSnap.data().availableCoins || 0) : 0;
    if (available < coinCost) {
      throw new Error(`Not enough coins. You need ${coinCost} coins (${available} available).`);
    }
    const payload = {
      id: txId,
      giftId: params.gift.id,
      giftName: params.gift.name,
      giftEmoji: params.gift.emoji,
      coinCost,
      creatorShareCoins,
      senderUid: params.sender.uid,
      senderUsername: params.sender.username,
      recipientUid: params.recipientUid,
      recipientUsername: params.recipientUsername,
      ...(params.postId ? { postId: params.postId } : {}),
      ...(params.message?.trim() ? { message: params.message.trim().slice(0, 140) } : {}),
      createdAt: serverTimestamp(),
    };
    tx.set(giftTxRef, payload);
    tx.update(senderWalletRef, {
      availableCoins: available - coinCost,
      lastGiftId: txId,
      updatedAt: serverTimestamp(),
    });
    if (recipientSnap.exists()) {
      tx.update(recipientWalletRef, {
        availableCoins: Number(recipientSnap.data().availableCoins || 0) + creatorShareCoins,
        totalEarned: Number(recipientSnap.data().totalEarned || 0) + creatorShareCoins,
        lastGiftId: txId,
        updatedAt: serverTimestamp(),
      });
    }
    return payload;
  });

  await sendExpansionNotification({
    recipientUid: params.recipientUid,
    actorUid: params.sender.uid,
    actorUsername: params.sender.username,
    type: 'gift',
    message: `@${params.sender.username} sent you a ${params.gift.emoji} ${params.gift.name} (+${creatorShareCoins} coins)!`,
    targetId: params.postId,
  });
  await recordCreatorEvent(params.recipientUid, 'gift');
  return txRecord;
}

export async function listMyGiftHistory(uid: string): Promise<{ sent: GiftTransaction[]; received: GiftTransaction[] }> {
  const [sentSnap, recvSnap] = await Promise.all([
    getDocs(query(collection(db, 'giftTransactions'), where('senderUid', '==', uid), limit(30))),
    getDocs(query(collection(db, 'giftTransactions'), where('recipientUid', '==', uid), limit(30))),
  ]);
  return {
    sent: sentSnap.docs.map((d) => d.data() as GiftTransaction),
    received: recvSnap.docs.map((d) => d.data() as GiftTransaction),
  };
}

export async function submitWithdrawalRequest(params: {
  user: PublicProfile;
  coins: number;
  method: 'easypaisa' | 'jazzcash' | 'bank_transfer';
  accountLabel: string;
}): Promise<WithdrawalRequest> {
  const econ = await getEconomyConfig();
  if (params.coins < econ.minWithdrawalCoins) {
    throw new Error(`Minimum withdrawal is ${econ.minWithdrawalCoins} coins.`);
  }
  const grossUsd = params.coins * econ.coinToUsdRate;
  const estimatedUsd = Number((grossUsd * (1 - econ.withdrawalFeePercent / 100)).toFixed(2));
  const id = randomId('wd');
  const payload = {
    id,
    uid: params.user.uid,
    username: params.user.username,
    coins: params.coins,
    estimatedUsd,
    method: params.method,
    accountLabel: params.accountLabel.trim().slice(0, 80),
    status: 'pending_review' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'withdrawalRequests', id), payload);
  return payload;
}

export async function listMyWithdrawals(uid: string): Promise<WithdrawalRequest[]> {
  const q = query(collection(db, 'withdrawalRequests'), where('uid', '==', uid), limit(25));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as WithdrawalRequest);
}

// -----------------------------------------------------------------------------
// Communities & Groups
// -----------------------------------------------------------------------------
export async function listCommunities(): Promise<CommunityRecord[]> {
  const snap = await getDocs(query(collection(db, 'communities'), limit(50)));
  return snap.docs.map((d) => d.data() as CommunityRecord);
}

export async function createCommunity(owner: PublicProfile, data: {
  name: string;
  description: string;
  category: string;
  privacy: 'public' | 'private';
  rules?: string;
  coverUrl?: string;
}): Promise<CommunityRecord> {
  const id = randomId('comm');
  const comm = {
    id,
    name: data.name.trim().slice(0, 80),
    description: data.description.trim().slice(0, 400),
    category: data.category.trim().slice(0, 40),
    privacy: data.privacy,
    rules: (data.rules || '').trim().slice(0, 500),
    coverUrl: data.coverUrl || '',
    ownerUid: owner.uid,
    ownerUsername: owner.username,
    membersCount: 1,
    postsCount: 0,
    announcement: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const batch = writeBatch(db);
  batch.set(doc(db, 'communities', id), comm);
  batch.set(doc(db, 'communities', id, 'members', owner.uid), {
    uid: owner.uid,
    username: owner.username,
    displayName: owner.displayName,
    avatarUrl: owner.avatarUrl || '',
    role: 'admin',
    joinedAt: serverTimestamp(),
  });
  await batch.commit();
  return comm;
}

export async function joinCommunity(community: CommunityRecord, user: PublicProfile): Promise<'joined' | 'requested'> {
  if (community.privacy === 'private') {
    await setDoc(doc(db, 'communities', community.id, 'requests', user.uid), {
      uid: user.uid,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl || '',
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    await sendExpansionNotification({
      recipientUid: community.ownerUid,
      actorUid: user.uid,
      actorUsername: user.username,
      type: 'community',
      message: `@${user.username} requested to join "${community.name}".`,
      targetId: community.id,
    });
    return 'requested';
  }
  const batch = writeBatch(db);
  batch.set(doc(db, 'communities', community.id, 'members', user.uid), {
    uid: user.uid,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl || '',
    role: 'member',
    joinedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'communities', community.id), {
    membersCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  return 'joined';
}

export async function leaveCommunity(communityId: string, uid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'communities', communityId, 'members', uid));
  batch.update(doc(db, 'communities', communityId), {
    membersCount: increment(-1),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function listCommunityMembers(communityId: string): Promise<CommunityMember[]> {
  const snap = await getDocs(collection(db, 'communities', communityId, 'members'));
  return snap.docs.map((d) => d.data() as CommunityMember);
}

export async function listCommunityRequests(communityId: string): Promise<CommunityJoinRequest[]> {
  const snap = await getDocs(collection(db, 'communities', communityId, 'requests'));
  return snap.docs.map((d) => d.data() as CommunityJoinRequest).filter((r) => r.status === 'pending');
}

export async function reviewCommunityRequest(communityId: string, req: CommunityJoinRequest, approve: boolean): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'communities', communityId, 'requests', req.uid));
  if (approve) {
    batch.set(doc(db, 'communities', communityId, 'members', req.uid), {
      uid: req.uid,
      username: req.username,
      displayName: req.displayName,
      avatarUrl: req.avatarUrl || '',
      role: 'member',
      joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'communities', communityId), {
      membersCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function listCommunityPosts(communityId: string): Promise<CommunityPost[]> {
  const snap = await getDocs(query(collection(db, 'communities', communityId, 'posts'), orderBy('createdAt', 'desc'), limit(40)));
  return snap.docs.map((d) => d.data() as CommunityPost);
}

export async function createCommunityPost(communityId: string, author: PublicProfile, body: string, mediaUrl?: string): Promise<CommunityPost> {
  const id = randomId('cpost');
  const post = {
    id,
    communityId,
    authorUid: author.uid,
    authorUsername: author.username,
    authorDisplayName: author.displayName,
    authorAvatarUrl: author.avatarUrl || '',
    body: body.trim().slice(0, 1000),
    ...(mediaUrl ? { mediaUrl } : {}),
    pinned: false,
    likesCount: 0,
    likedBy: [],
    comments: [],
    createdAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'communities', communityId, 'posts', id), post);
  try {
    await updateDoc(doc(db, 'communities', communityId), {
      postsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // ignore
  }
  return post;
}

export async function toggleCommunityPostLike(communityId: string, post: CommunityPost, uid: string): Promise<void> {
  const liked = (post.likedBy || []).includes(uid);
  const nextLiked = liked ? (post.likedBy || []).filter((x) => x !== uid) : [...(post.likedBy || []), uid];
  await updateDoc(doc(db, 'communities', communityId, 'posts', post.id), {
    likedBy: nextLiked,
    likesCount: nextLiked.length,
  });
}

export async function addCommunityPostComment(communityId: string, post: CommunityPost, author: PublicProfile, body: string): Promise<void> {
  const comment = {
    id: randomId('ccmt'),
    authorUid: author.uid,
    authorUsername: author.username,
    body: body.trim().slice(0, 300),
    createdAtIso: new Date().toISOString(),
  };
  await updateDoc(doc(db, 'communities', communityId, 'posts', post.id), {
    comments: [...(post.comments || []), comment],
  });
}

export async function deleteCommunityPost(communityId: string, postId: string): Promise<void> {
  await deleteDoc(doc(db, 'communities', communityId, 'posts', postId));
}

export async function updateCommunityAnnouncement(communityId: string, announcement: string): Promise<void> {
  await updateDoc(doc(db, 'communities', communityId), {
    announcement: announcement.trim().slice(0, 300),
    updatedAt: serverTimestamp(),
  });
}

// -----------------------------------------------------------------------------
// Live Streaming Sessions (honest infrastructure readiness, zero fake video)
// -----------------------------------------------------------------------------
export async function listLiveSessions(): Promise<LiveSession[]> {
  const snap = await getDocs(query(collection(db, 'liveSessions'), limit(40)));
  return snap.docs.map((d) => d.data() as LiveSession);
}

export async function createLiveSession(host: PublicProfile, params: {
  title: string;
  category: string;
  scheduledForIso?: string;
  liveConfigured: boolean;
}): Promise<LiveSession> {
  const id = randomId('live');
  const session = {
    id,
    hostUid: host.uid,
    hostUsername: host.username,
    hostDisplayName: host.displayName,
    hostAvatarUrl: host.avatarUrl || '',
    title: params.title.trim().slice(0, 120),
    category: params.category.trim().slice(0, 40),
    status: params.scheduledForIso
      ? ('scheduled' as const)
      : params.liveConfigured
      ? ('live' as const)
      : ('setup_required' as const),
    viewerCount: 0,
    reactionsCount: 0,
    ...(params.scheduledForIso ? { scheduledForIso: params.scheduledForIso } : {}),
    providerMode: params.liveConfigured ? ('livekit' as const) : ('unconfigured' as const),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'liveSessions', id), session);
  return session;
}

export async function endLiveSession(sessionId: string): Promise<void> {
  await updateDoc(doc(db, 'liveSessions', sessionId), {
    status: 'ended',
    updatedAt: serverTimestamp(),
  });
}

export async function postLiveComment(sessionId: string, author: PublicProfile, body: string): Promise<void> {
  const id = randomId('lcmt');
  await setDoc(doc(db, 'liveSessions', sessionId, 'comments', id), {
    id,
    sessionId,
    authorUid: author.uid,
    authorUsername: author.username,
    body: body.trim().slice(0, 240),
    createdAt: serverTimestamp(),
  });
}

export async function reactLiveSession(sessionId: string): Promise<void> {
  await updateDoc(doc(db, 'liveSessions', sessionId), {
    reactionsCount: increment(1),
  });
}

export async function listLiveComments(sessionId: string): Promise<LiveComment[]> {
  const snap = await getDocs(query(collection(db, 'liveSessions', sessionId, 'comments'), orderBy('createdAt', 'desc'), limit(50)));
  return snap.docs.map((d) => d.data() as LiveComment).reverse();
}

// -----------------------------------------------------------------------------
// Group Chats & WebRTC Call Signaling
// -----------------------------------------------------------------------------
export async function listMyGroupChats(uid: string): Promise<GroupChat[]> {
  const snap = await getDocs(query(collection(db, 'groupChats'), where('memberUids', 'array-contains', uid), limit(30)));
  return snap.docs.map((d) => d.data() as GroupChat);
}

export async function createGroupChat(owner: PublicProfile, name: string, members: PublicProfile[]): Promise<GroupChat> {
  const uniqueMap = new Map<string, string>();
  uniqueMap.set(owner.uid, owner.username);
  members.forEach((m) => uniqueMap.set(m.uid, m.username));
  const memberUids = Array.from(uniqueMap.keys());
  if (memberUids.length < 2) throw new Error('Select at least 1 other member.');
  const memberNames: Record<string, string> = {};
  uniqueMap.forEach((uname, u) => { memberNames[u] = uname; });
  const id = randomId('grp');
  const payload = {
    id,
    name: name.trim().slice(0, 60),
    ownerUid: owner.uid,
    memberUids,
    memberNames,
    theme: 'emerald',
    lastMessageText: `Group created by @${owner.username}`,
    lastMessageSenderUid: owner.uid,
    lastMessageAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'groupChats', id), payload);
  return payload;
}

export async function sendGroupMessage(groupId: string, sender: PublicProfile, body: string, extra?: { audioUrl?: string; audioDurationSec?: number; attachmentUrl?: string; attachmentName?: string }): Promise<void> {
  const id = randomId('gmsg');
  const clean = body.trim().slice(0, 1000) || (extra?.audioUrl ? 'Voice message' : extra?.attachmentName || 'Attachment');
  const batch = writeBatch(db);
  batch.set(doc(db, 'groupChats', groupId, 'messages', id), {
    id,
    groupId,
    senderUid: sender.uid,
    senderUsername: sender.username,
    body: clean,
    ...(extra?.audioUrl ? { audioUrl: extra.audioUrl } : {}),
    ...(extra?.audioDurationSec ? { audioDurationSec: extra.audioDurationSec } : {}),
    ...(extra?.attachmentUrl ? { attachmentUrl: extra.attachmentUrl } : {}),
    ...(extra?.attachmentName ? { attachmentName: extra.attachmentName } : {}),
    pinned: false,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'groupChats', groupId), {
    lastMessageText: clean.slice(0, 120),
    lastMessageSenderUid: sender.uid,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function listGroupMessages(groupId: string): Promise<GroupMessage[]> {
  const snap = await getDocs(query(collection(db, 'groupChats', groupId, 'messages'), orderBy('createdAt', 'asc'), limit(100)));
  return snap.docs.map((d) => d.data() as GroupMessage);
}

// -----------------------------------------------------------------------------
// Daily Activity Streaks
// -----------------------------------------------------------------------------
export async function checkInDailyStreak(uid: string): Promise<DailyStreakRecord> {
  const today = dayKeyUtc();
  const yesterday = dayKeyUtc(new Date(Date.now() - 86400_000));
  const ref = doc(db, 'dailyStreaks', uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    const first: DailyStreakRecord = {
      uid,
      currentStreak: 1,
      longestStreak: 1,
      lastCheckInDay: today,
      totalCheckIns: 1,
      milestoneClaims: [],
    };
    await setDoc(ref, { ...first, updatedAt: serverTimestamp() });
    return first;
  }
  const existing = snap.data() as DailyStreakRecord;
  if (existing.lastCheckInDay === today) return existing;
  const currentStreak = existing.lastCheckInDay === yesterday ? existing.currentStreak + 1 : 1;
  const next: DailyStreakRecord = {
    uid,
    currentStreak,
    longestStreak: Math.max(existing.longestStreak || 0, currentStreak),
    lastCheckInDay: today,
    totalCheckIns: (existing.totalCheckIns || 0) + 1,
    milestoneClaims: existing.milestoneClaims || [],
  };
  await setDoc(ref, { ...next, updatedAt: serverTimestamp() });
  return next;
}

export async function getDailyStreak(uid: string): Promise<DailyStreakRecord | null> {
  const snap = await getDoc(doc(db, 'dailyStreaks', uid));
  return snap.exists() ? (snap.data() as DailyStreakRecord) : null;
}

// -----------------------------------------------------------------------------
// Privacy, Security, Customization & Real Analytics Events
// -----------------------------------------------------------------------------
export async function getPrivacySettings(uid: string): Promise<PrivacySecuritySettings> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'privateSettings', 'privacy'));
    return snap.exists()
      ? { ...DEFAULT_PRIVACY_SETTINGS, ...(snap.data() as Partial<PrivacySecuritySettings>) }
      : DEFAULT_PRIVACY_SETTINGS;
  } catch {
    return DEFAULT_PRIVACY_SETTINGS;
  }
}

export async function savePrivacySettings(uid: string, settings: PrivacySecuritySettings): Promise<void> {
  await setDoc(doc(db, 'users', uid, 'privateSettings', 'privacy'), settings, { merge: true });
}

export async function saveProfileCustomization(uid: string, patch: Partial<ProfileCustomization>): Promise<void> {
  await updateDoc(doc(db, 'publicProfiles', uid), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

export async function recordCreatorEvent(creatorUid: string, eventType: CreatorEventRecord['eventType']): Promise<void> {
  const viewerUid = auth.currentUser?.uid;
  if (!creatorUid || (viewerUid && viewerUid === creatorUid)) return;
  try {
    const viewerHash = viewerUid ? viewerUid.slice(0, 12) : 'anon';
    await addDoc(collection(db, 'creatorEvents'), {
      creatorUid,
      viewerHash,
      eventType,
      dayKey: dayKeyUtc(),
      createdAt: serverTimestamp(),
    });
  } catch {
    // silent analytics telemetry fallback
  }
}

export async function listCreatorEvents(creatorUid: string): Promise<CreatorEventRecord[]> {
  const q = query(collection(db, 'creatorEvents'), where('creatorUid', '==', creatorUid), limit(300));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CreatorEventRecord, 'id'>) }));
}

export async function exportUserPersonalData(uid: string): Promise<Record<string, unknown>> {
  const [profileSnap, userSnap, draftsSnap, schedSnap, giftsSnap, streakSnap, privacySnap] = await Promise.all([
    getDoc(doc(db, 'publicProfiles', uid)),
    getDoc(doc(db, 'users', uid)),
    getDocs(query(collection(db, 'drafts'), where('ownerUid', '==', uid), limit(100))),
    getDocs(query(collection(db, 'scheduledPosts'), where('ownerUid', '==', uid), limit(100))),
    getDocs(query(collection(db, 'giftTransactions'), where('senderUid', '==', uid), limit(100))),
    getDoc(doc(db, 'dailyStreaks', uid)),
    getDoc(doc(db, 'users', uid, 'privateSettings', 'privacy')),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    publicProfile: profileSnap.exists() ? profileSnap.data() : null,
    account: userSnap.exists() ? userSnap.data() : null,
    drafts: draftsSnap.docs.map((d) => d.data()),
    scheduledPosts: schedSnap.docs.map((d) => d.data()),
    giftsSent: giftsSnap.docs.map((d) => d.data()),
    dailyStreak: streakSnap.exists() ? streakSnap.data() : null,
    privacySettings: privacySnap.exists() ? privacySnap.data() : null,
  };
}
