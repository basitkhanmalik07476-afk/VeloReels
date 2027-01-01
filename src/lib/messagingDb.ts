import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import {
  blockUser,
  createNotification,
  getPublicProfile,
  listBlockedIds,
  listFollowerProfiles,
  listFollowingIds,
  listPublicCreators,
  makeConversationId,
  submitReport,
} from './db.ts';
import type {
  Conversation,
  DirectMessage,
  MessageRequestStatus,
  PublicProfile,
  UserChatSettings,
  UserPresence,
} from '../types.ts';

// Re-export convenience helpers so Messenger components stay cohesive
export {
  blockUser,
  listBlockedIds,
  makeConversationId,
  submitReport,
  getPublicProfile,
  listPublicCreators,
};

export function isSafeHttpOrMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    url.startsWith('/api/media/') ||
    url.startsWith('https://') ||
    url.startsWith('http://')
  );
}

export function extractLinksFromText(text: string): string[] {
  if (!text) return [];
  const regex = /https?:\/\/[^\s<>"')]+/gi;
  const matches = text.match(regex) || [];
  return Array.from(new Set(matches.filter((u) => isSafeHttpOrMediaUrl(u))));
}

export function getTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object' && val !== null) {
    if ('toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
      return (val as { toMillis: () => number }).toMillis();
    }
    if ('seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
      return (val as { seconds: number }).seconds * 1000;
    }
  }
  return 0;
}

export function formatLastActive(presence?: UserPresence | null): string {
  if (!presence || !presence.showOnlineStatus) return '';
  if (presence.online) return 'Active now';
  const ms = getTimestampMs(presence.lastActiveAt);
  if (!ms) return '';
  const diffMin = Math.floor((Date.now() - ms) / 60000);
  if (diffMin < 1) return 'Active just now';
  if (diffMin < 60) return `Active ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Active ${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `Active ${diffDays}d ago`;
  return 'Offline';
}

export function makeMessageId(prefix = 'msg'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function getEffectiveRequestStatus(conv: Conversation): MessageRequestStatus {
  if (!conv.requestStatus) return 'accepted';
  return conv.requestStatus;
}

export function isIncomingRequest(conv: Conversation, myUid: string): boolean {
  const status = getEffectiveRequestStatus(conv);
  return status === 'pending' && conv.requestRecipientUid === myUid;
}

export function isOutgoingPendingRequest(conv: Conversation, myUid: string): boolean {
  const status = getEffectiveRequestStatus(conv);
  return status === 'pending' && conv.requestInitiatorUid === myUid;
}

// -----------------------------------------------------------------------------
// Block / Unblock Management
// -----------------------------------------------------------------------------
export async function unblockUser(blockerUid: string, blockedUid: string): Promise<void> {
  if (!blockerUid || !blockedUid || blockerUid === blockedUid) return;
  const id = `${blockerUid}_${blockedUid}`;
  await deleteDoc(doc(db, 'blocks', id));
}

export async function isBlockedByMe(blockerUid: string, targetUid: string): Promise<boolean> {
  if (!blockerUid || !targetUid || blockerUid === targetUid) return false;
  try {
    const snap = await getDoc(doc(db, 'blocks', `${blockerUid}_${targetUid}`));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function listBlockedProfiles(blockerUid: string): Promise<PublicProfile[]> {
  const blockedIds = Array.from(await listBlockedIds(blockerUid));
  if (blockedIds.length === 0) return [];
  const results = await Promise.all(
    blockedIds.map(async (uid) => {
      try {
        return await getPublicProfile(uid);
      } catch {
        return null;
      }
    })
  );
  return results.filter((p): p is PublicProfile => Boolean(p));
}

// -----------------------------------------------------------------------------
// Mutual Followers Helper (Privacy-aware)
// -----------------------------------------------------------------------------
export async function getMutualFollowers(
  myUid: string,
  targetUid: string,
  maxShow = 5
): Promise<PublicProfile[]> {
  if (!myUid || !targetUid || myUid === targetUid) return [];
  try {
    const [myFollowing, targetFollowers] = await Promise.all([
      listFollowingIds(myUid),
      listFollowerProfiles(targetUid, 40),
    ]);
    return targetFollowers
      .filter((p) => p.uid !== myUid && myFollowing.has(p.uid))
      .slice(0, maxShow);
  } catch {
    return [];
  }
}

// -----------------------------------------------------------------------------
// Create or Reuse Conversation (with Message Request Detection)
// -----------------------------------------------------------------------------
export async function checkIsConnected(myUid: string, otherUid: string): Promise<boolean> {
  try {
    const [theirFollow, myFollow] = await Promise.all([
      getDoc(doc(db, 'follows', `${otherUid}_${myUid}`)),
      getDoc(doc(db, 'follows', `${myUid}_${otherUid}`)),
    ]);
    // Connected if the recipient follows the sender (or mutual follow)
    return theirFollow.exists() || (theirFollow.exists() && myFollow.exists());
  } catch {
    return false;
  }
}

export async function ensureOrCreateConversation(
  myUid: string,
  otherUid: string,
  options?: { treatAsRequestIfNew?: boolean }
): Promise<Conversation> {
  if (!myUid || !otherUid || myUid === otherUid) {
    throw new Error('Cannot start a conversation with yourself.');
  }

  // Enforce client-side pre-check for own block list (server rules enforce both directions)
  const blocked = await isBlockedByMe(myUid, otherUid);
  if (blocked) {
    throw new Error('You have blocked this user. Unblock them to send a message.');
  }

  const sorted: [string, string] = myUid < otherUid ? [myUid, otherUid] : [otherUid, myUid];
  const convId = `${sorted[0]}_${sorted[1]}`;
  const ref = doc(db, 'conversations', convId);

  const existing = await getDoc(ref);
  if (existing.exists()) {
    return existing.data() as Conversation;
  }

  const connected =
    options?.treatAsRequestIfNew === false ? true : await checkIsConnected(myUid, otherUid);
  const requestStatus: MessageRequestStatus = connected ? 'accepted' : 'pending';

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) return snap.data() as Conversation;

      const payload: Record<string, unknown> = {
        id: convId,
        participantUids: sorted,
        lastMessageText: '',
        lastMessageSenderUid: '',
        lastMessageAt: serverTimestamp(),
        unreadForUidA: 0,
        unreadForUidB: 0,
        requestStatus,
        ...(requestStatus === 'pending'
          ? { requestInitiatorUid: myUid, requestRecipientUid: otherUid }
          : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      tx.set(ref, payload);
      return {
        ...(payload as unknown as Conversation),
        lastMessageAt: Timestamp.now(),
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/permission|denied/i.test(msg)) {
      throw new Error('Messaging is unavailable between these accounts right now.');
    }
    throw err;
  }
}

// -----------------------------------------------------------------------------
// Enhanced Send Message (Replies, Attachments, Voice, Forward, Retry-safe ID)
// -----------------------------------------------------------------------------
export interface SendEnhancedMessageParams {
  convId: string;
  sender: PublicProfile;
  recipientUid: string;
  body: string;
  clientMsgId?: string;
  replyToId?: string;
  replyToText?: string;
  audioUrl?: string;
  audioDurationSec?: number;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: 'image' | 'video' | 'audio' | 'file';
  attachmentSize?: number;
  attachmentMime?: string;
  attachmentKey?: string;
  thumbnailUrl?: string;
  videoDurationSec?: number;
  uploadStatus?: 'ready' | 'sent' | 'delivered' | 'failed';
  groupId?: string;
  forwardedFromUid?: string;
  recipientMuted?: boolean;
}

export async function sendEnhancedMessage(
  params: SendEnhancedMessageParams
): Promise<DirectMessage> {
  const safeBody =
    params.body.trim().slice(0, 1000) ||
    (params.audioUrl
      ? 'Voice note'
      : params.attachmentType === 'image'
      ? 'Sent an image'
      : params.attachmentType === 'video'
      ? 'Sent a video'
      : params.attachmentName
      ? `Sent file: ${params.attachmentName}`
      : '');
  if (!safeBody) throw new Error('Message cannot be empty.');

  const msgId = params.clientMsgId || makeMessageId('msg');
  const convRef = doc(db, 'conversations', params.convId);
  const msgRef = doc(db, 'conversations', params.convId, 'messages', msgId);

  let createdNew = false;
  let wasPendingRequest = false;

  await runTransaction(db, async (tx) => {
    const convSnap = await tx.get(convRef);
    if (!convSnap.exists()) throw new Error('Conversation not found.');
    const existingMsg = await tx.get(msgRef);
    if (existingMsg.exists()) return; // Idempotent retry protection

    const conv = convSnap.data() as Conversation;
    wasPendingRequest = conv.requestStatus === 'pending' && conv.requestRecipientUid === params.recipientUid;
    const isRecipientA = conv.participantUids[0] === params.recipientUid;
    const nextUnreadA = isRecipientA ? (conv.unreadForUidA || 0) + 1 : conv.unreadForUidA || 0;
    const nextUnreadB = !isRecipientA ? (conv.unreadForUidB || 0) + 1 : conv.unreadForUidB || 0;

    const previewText = params.audioUrl
      ? 'Voice message'
      : params.attachmentType === 'image'
      ? 'Photo'
      : params.attachmentType === 'video'
      ? 'Video'
      : params.attachmentType === 'file'
      ? `File: ${params.attachmentName || 'Attachment'}`
      : safeBody;

    const msgDoc: Record<string, unknown> = {
      id: msgId,
      conversationId: params.convId,
      senderUid: params.sender.uid,
      recipientUid: params.recipientUid,
      body: safeBody,
      status: 'sent',
      createdAt: serverTimestamp(),
    };
    if (params.replyToId) msgDoc.replyToId = params.replyToId.slice(0, 128);
    if (params.replyToText) msgDoc.replyToText = params.replyToText.slice(0, 160);
    if (params.audioUrl && isSafeHttpOrMediaUrl(params.audioUrl)) {
      msgDoc.audioUrl = params.audioUrl;
      if (typeof params.audioDurationSec === 'number') {
        msgDoc.audioDurationSec = Math.min(Math.max(0, Math.round(params.audioDurationSec)), 600);
      }
    }
    if (params.attachmentUrl && isSafeHttpOrMediaUrl(params.attachmentUrl)) {
      msgDoc.attachmentUrl = params.attachmentUrl;
      if (params.attachmentName) msgDoc.attachmentName = params.attachmentName.slice(0, 140);
      if (params.attachmentType) msgDoc.attachmentType = params.attachmentType;
      if (typeof params.attachmentSize === 'number' && params.attachmentSize >= 0) {
        msgDoc.attachmentSize = Math.min(Math.round(params.attachmentSize), 104857600);
      }
      if (params.attachmentMime) msgDoc.attachmentMime = params.attachmentMime.slice(0, 120);
      if (params.attachmentKey) msgDoc.attachmentKey = params.attachmentKey.slice(0, 260);
      if (params.thumbnailUrl && isSafeHttpOrMediaUrl(params.thumbnailUrl)) {
        msgDoc.thumbnailUrl = params.thumbnailUrl;
      }
      if (typeof params.videoDurationSec === 'number' && params.videoDurationSec >= 0) {
        msgDoc.videoDurationSec = Math.min(Math.round(params.videoDurationSec), 3600);
      }
      if (params.uploadStatus) msgDoc.uploadStatus = params.uploadStatus;
      if (params.groupId) msgDoc.groupId = params.groupId.slice(0, 128);
    }
    if (params.forwardedFromUid) msgDoc.forwardedFromUid = params.forwardedFromUid.slice(0, 128);

    tx.set(msgRef, msgDoc);
    tx.update(convRef, {
      lastMessageText: previewText.slice(0, 220),
      lastMessageSenderUid: params.sender.uid,
      lastMessageAt: serverTimestamp(),
      unreadForUidA: nextUnreadA,
      unreadForUidB: nextUnreadB,
      updatedAt: serverTimestamp(),
    });
    createdNew = true;
  });

  // Un-hide own chat if previously deleted from inbox (keeps UX responsive)
  void updateChatSettings(params.sender.uid, params.convId, { hidden: false }).catch(() => undefined);

  // Send notification (non-blocking, skip if muted)
  if (createdNew && !params.recipientMuted) {
    const mediaLabel = params.audioUrl
      ? 'a voice note'
      : params.attachmentType === 'image'
      ? 'a photo'
      : params.attachmentType === 'video'
      ? 'a video'
      : params.attachmentType === 'file'
      ? 'a file'
      : 'a message';
    const notifMessage = wasPendingRequest
      ? `@${params.sender.username} sent you a message request.`
      : `@${params.sender.username} sent you ${mediaLabel}.`;
    void createNotification({
      recipientUid: params.recipientUid,
      actorUid: params.sender.uid,
      actorUsername: params.sender.username,
      type: 'message',
      message: notifMessage,
      targetId: params.sender.uid,
    }).catch(() => undefined);
  }

  return {
    id: msgId,
    conversationId: params.convId,
    senderUid: params.sender.uid,
    recipientUid: params.recipientUid,
    body: safeBody,
    status: 'sent',
    audioUrl: params.audioUrl,
    audioDurationSec: params.audioDurationSec,
    attachmentUrl: params.attachmentUrl,
    attachmentName: params.attachmentName,
    attachmentType: params.attachmentType,
    attachmentSize: params.attachmentSize,
    attachmentMime: params.attachmentMime,
    attachmentKey: params.attachmentKey,
    thumbnailUrl: params.thumbnailUrl,
    videoDurationSec: params.videoDurationSec,
    uploadStatus: params.uploadStatus,
    groupId: params.groupId,
    replyToId: params.replyToId,
    replyToText: params.replyToText,
    forwardedFromUid: params.forwardedFromUid,
    createdAt: Timestamp.now(),
  };
}

// -----------------------------------------------------------------------------
// Message Requests Actions (Recipient Only)
// -----------------------------------------------------------------------------
export async function respondMessageRequest(params: {
  conv: Conversation;
  myProfile: PublicProfile;
  action: 'accept' | 'decline' | 'ignore';
}): Promise<void> {
  const { conv, myProfile, action } = params;
  const isUserA = conv.participantUids[0] === myProfile.uid;
  const convRef = doc(db, 'conversations', conv.id);

  if (action === 'accept') {
    await updateDoc(convRef, {
      requestStatus: 'accepted',
      acceptedAt: serverTimestamp(),
      ...(isUserA ? { unreadForUidA: 0 } : { unreadForUidB: 0 }),
      updatedAt: serverTimestamp(),
    });
    if (conv.requestInitiatorUid) {
      void createNotification({
        recipientUid: conv.requestInitiatorUid,
        actorUid: myProfile.uid,
        actorUsername: myProfile.username,
        type: 'message',
        message: `@${myProfile.username} accepted your message request.`,
        targetId: myProfile.uid,
      }).catch(() => undefined);
    }
  } else if (action === 'decline') {
    await updateDoc(convRef, {
      requestStatus: 'declined',
      ...(isUserA ? { unreadForUidA: 0 } : { unreadForUidB: 0 }),
      updatedAt: serverTimestamp(),
    });
    await updateChatSettings(myProfile.uid, conv.id, { hidden: true });
  } else {
    await updateDoc(convRef, {
      requestStatus: 'ignored',
      updatedAt: serverTimestamp(),
    });
  }
}

// -----------------------------------------------------------------------------
// Pin & Forward Messages
// -----------------------------------------------------------------------------
export async function togglePinMessage(
  convId: string,
  msgId: string,
  nextPinned: boolean
): Promise<void> {
  await updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
    pinned: nextPinned,
  });
}

export async function forwardMessageToUser(params: {
  sender: PublicProfile;
  targetUid: string;
  originalMsg: DirectMessage;
}): Promise<void> {
  const conv = await ensureOrCreateConversation(params.sender.uid, params.targetUid);
  await sendEnhancedMessage({
    convId: conv.id,
    sender: params.sender,
    recipientUid: params.targetUid,
    body: params.originalMsg.body,
    audioUrl: params.originalMsg.audioUrl,
    audioDurationSec: params.originalMsg.audioDurationSec,
    attachmentUrl: params.originalMsg.attachmentUrl,
    attachmentName: params.originalMsg.attachmentName,
    attachmentType: params.originalMsg.attachmentType,
    attachmentSize: params.originalMsg.attachmentSize,
    attachmentMime: params.originalMsg.attachmentMime,
    attachmentKey: params.originalMsg.attachmentKey,
    thumbnailUrl: params.originalMsg.thumbnailUrl,
    videoDurationSec: params.originalMsg.videoDurationSec,
    forwardedFromUid: params.originalMsg.senderUid,
  });
}

// -----------------------------------------------------------------------------
// Per-User Chat Settings (Pin, Archive, Mute, Delete for me, Clear history)
// -----------------------------------------------------------------------------
export function subscribeChatSettings(
  myUid: string,
  onUpdate: (settingsMap: Record<string, UserChatSettings>) => void
): Unsubscribe {
  const q = collection(db, 'users', myUid, 'chatSettings');
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, UserChatSettings> = {};
      for (const d of snap.docs) {
        map[d.id] = d.data() as UserChatSettings;
      }
      onUpdate(map);
    },
    () => {
      // non-fatal
    }
  );
}

export async function updateChatSettings(
  myUid: string,
  convId: string,
  updates: Partial<Omit<UserChatSettings, 'uid' | 'conversationId' | 'updatedAt'>>
): Promise<void> {
  const ref = doc(db, 'users', myUid, 'chatSettings', convId);
  await setDoc(
    ref,
    {
      uid: myUid,
      conversationId: convId,
      ...updates,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function clearChatHistoryForMe(myUid: string, convId: string): Promise<void> {
  await updateChatSettings(myUid, convId, {
    clearedAt: serverTimestamp(),
  });
}

export async function deleteConversationForMe(myUid: string, convId: string): Promise<void> {
  await updateChatSettings(myUid, convId, {
    hidden: true,
    pinned: false,
    clearedAt: serverTimestamp(),
  });
}

export async function markConversationUnreadForMe(myUid: string, convId: string): Promise<void> {
  await updateChatSettings(myUid, convId, {
    markedUnread: true,
  });
}

export async function markConversationAllRead(
  conv: Conversation,
  myUid: string,
  unreadIncomingIds: string[]
): Promise<void> {
  // Never reveal read status while request is still pending acceptance
  if (conv.requestStatus === 'pending') return;

  const isUserA = conv.participantUids[0] === myUid;
  const hasUnreadCount = isUserA ? conv.unreadForUidA > 0 : conv.unreadForUidB > 0;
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
    if (hasUnreadCount || unreadIncomingIds.length > 0) {
      await batch.commit();
    }
  } catch {
    // non-fatal
  }
  void updateChatSettings(myUid, conv.id, { markedUnread: false }).catch(() => undefined);
}

// -----------------------------------------------------------------------------
// Real-Time Typing Indicators
// -----------------------------------------------------------------------------
export async function setTypingStatus(
  convId: string,
  myUid: string,
  isTyping: boolean
): Promise<void> {
  try {
    await setDoc(doc(db, 'conversations', convId, 'typing', myUid), {
      isTyping,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // silently ignore when blocked or offline
  }
}

export function subscribePartnerTyping(
  convId: string,
  partnerUid: string,
  onChange: (isTyping: boolean) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'conversations', convId, 'typing', partnerUid),
    (snap) => {
      if (!snap.exists()) {
        onChange(false);
        return;
      }
      const data = snap.data() as { isTyping?: boolean; updatedAt?: unknown };
      const ageMs = Date.now() - getTimestampMs(data.updatedAt);
      onChange(Boolean(data.isTyping) && ageMs < 8000);
    },
    () => onChange(false)
  );
}

// -----------------------------------------------------------------------------
// Online Presence
// -----------------------------------------------------------------------------
export async function setMyPresence(
  myUid: string,
  online: boolean,
  showOnlineStatus = true
): Promise<void> {
  try {
    await setDoc(doc(db, 'presence', myUid), {
      uid: myUid,
      online,
      showOnlineStatus,
      lastActiveAt: serverTimestamp(),
    });
  } catch {
    // non-fatal
  }
}

export function subscribeUsersPresence(
  uids: string[],
  onUpdate: (map: Record<string, UserPresence>) => void
): Unsubscribe {
  const unique = Array.from(new Set(uids.filter(Boolean))).slice(0, 30);
  if (unique.length === 0) {
    onUpdate({});
    return () => {};
  }
  const q = query(collection(db, 'presence'), where('uid', 'in', unique));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, UserPresence> = {};
      for (const d of snap.docs) {
        map[d.id] = d.data() as UserPresence;
      }
      onUpdate(map);
    },
    () => {
      // non-fatal
    }
  );
}

// -----------------------------------------------------------------------------
// Real User Search (Firestore Public Profiles, Excludes Blocked)
// -----------------------------------------------------------------------------
export async function searchUsersForMessaging(
  queryText: string,
  myUid: string,
  blockedIds: Set<string>,
  maxCount = 25
): Promise<PublicProfile[]> {
  const q = queryText.trim().toLowerCase().replace(/^@/, '');
  const list = await listPublicCreators(Math.max(maxCount, 50));
  return list
    .filter((u) => {
      if (u.uid === myUid) return false;
      if (blockedIds.has(u.uid)) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
      );
    })
    .slice(0, maxCount);
}

// -----------------------------------------------------------------------------
// Attachment Upload with Real Progress, Retries, Video Thumbnails & Verification
// -----------------------------------------------------------------------------
export type UploadStage = 'preparing' | 'uploading' | 'processing' | 'ready' | 'failed';

export interface UploadProgressResult {
  url: string;
  key?: string;
  name: string;
  attachmentType: 'image' | 'video' | 'audio' | 'file';
  mimeType: string;
  size: number;
  thumbnailUrl?: string;
  videoDurationSec?: number;
  verified: boolean;
  storage?: string;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildDownloadUrl(url: string): string {
  if (!url || !isSafeHttpOrMediaUrl(url)) return '';
  if (url.startsWith('/api/media/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

function inferAttachmentKind(file: File): 'image' | 'video' | 'audio' | 'file' | null {
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();
  if (type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|heic|heif)$/i.test(name)) {
    return 'image';
  }
  if (type.startsWith('video/') || /\.(mp4|webm|mov|m4v|3gp|ogv)$/i.test(name)) {
    return 'video';
  }
  if (type.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|webm|aac)$/i.test(name)) {
    return 'audio';
  }
  if (
    type === 'application/pdf' ||
    type === 'text/plain' ||
    type === 'text/csv' ||
    type.includes('wordprocessingml') ||
    type.includes('msword') ||
    type.includes('spreadsheetml') ||
    type.includes('ms-excel') ||
    /\.(pdf|doc|docx|xls|xlsx|csv|txt)$/i.test(name)
  ) {
    return 'file';
  }
  return null;
}

async function captureVideoMetaAndThumbnail(
  file: File
): Promise<{ durationSec?: number; thumbnailBlob?: Blob }> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const timeout = window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
      resolve({});
    }, 5000);

    const finish = (meta: { durationSec?: number; thumbnailBlob?: Blob }) => {
      window.clearTimeout(timeout);
      URL.revokeObjectURL(objectUrl);
      resolve(meta);
    };

    video.onloadeddata = () => {
      const dur = Number.isFinite(video.duration) ? Math.max(1, Math.round(video.duration)) : undefined;
      try {
        video.currentTime = Math.min(0.5, Math.max(0, (video.duration || 0) * 0.1));
      } catch {
        finish({ durationSec: dur });
      }
      video.onseeked = () => {
        try {
          const maxW = 480;
          const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish({ durationSec: dur });
            return;
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (blob) => {
              finish({ durationSec: dur, thumbnailBlob: blob || undefined });
            },
            'image/jpeg',
            0.78
          );
        } catch {
          finish({ durationSec: dur });
        }
      };
    };

    video.onerror = () => finish({});
    video.src = objectUrl;
  });
}

async function postSingleFileWithRetry(
  file: File | Blob,
  filename: string,
  mediaType: string,
  token: string,
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
  maxRetries = 2
): Promise<{ url: string; key?: string; storage?: string; verified?: boolean }> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) {
      throw new Error('Upload cancelled.');
    }
    try {
      const formData = new FormData();
      formData.append('mediaType', mediaType);
      formData.append('file', file, filename);

      return await new Promise<{ url: string; key?: string; storage?: string; verified?: boolean }>(
        (resolve, reject) => {
          const xhr = new XMLHttpRequest();
          const onAbort = () => xhr.abort();
          signal?.addEventListener('abort', onAbort, { once: true });

          xhr.open('POST', '/api/media/upload');
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable) {
              onProgress(Math.round((ev.loaded / ev.total) * 100));
            }
          };
          xhr.onload = () => {
            signal?.removeEventListener('abort', onAbort);
            try {
              const json = JSON.parse(xhr.responseText || '{}') as {
                ok?: boolean;
                mediaUrl?: string;
                url?: string;
                key?: string;
                storage?: string;
                verified?: boolean;
                error?: string;
              };
              if (xhr.status >= 200 && xhr.status < 300 && json.ok && (json.mediaUrl || json.url)) {
                resolve({
                  url: json.mediaUrl || json.url || '',
                  key: json.key,
                  storage: json.storage,
                  verified: Boolean(json.verified),
                });
              } else {
                const err = new Error(json.error || `Upload failed (${xhr.status})`);
                if (xhr.status >= 400 && xhr.status < 500) {
                  // Do not retry client validation errors
                  (err as Error & { noRetry?: boolean }).noRetry = true;
                }
                reject(err);
              }
            } catch {
              reject(new Error('Unexpected upload server response.'));
            }
          };
          xhr.onerror = () => {
            signal?.removeEventListener('abort', onAbort);
            reject(new Error('Network error while uploading attachment.'));
          };
          xhr.onabort = () => {
            signal?.removeEventListener('abort', onAbort);
            const err = new Error('Upload cancelled.');
            (err as Error & { noRetry?: boolean }).noRetry = true;
            reject(err);
          };
          xhr.send(formData);
        }
      );
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Upload failed.');
      if ((lastError as Error & { noRetry?: boolean }).noRetry || attempt === maxRetries) {
        throw lastError;
      }
      await new Promise((r) => window.setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw lastError || new Error('Upload failed.');
}

export async function verifyAttachmentExists(mediaUrl: string, key?: string): Promise<boolean> {
  try {
    const user = auth.currentUser;
    if (!user) return false;
    const token = await user.getIdToken();
    const res = await fetch('/api/media/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ mediaUrl, key }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { exists?: boolean };
    return Boolean(data.exists);
  } catch {
    return false;
  }
}

export async function uploadChatAttachmentWithProgress(
  file: File,
  onProgress: (percent: number) => void,
  options?: {
    onStage?: (stage: UploadStage) => void;
    signal?: AbortSignal;
  }
): Promise<UploadProgressResult> {
  const onStage = options?.onStage;
  onStage?.('preparing');

  const attachmentType = inferAttachmentKind(file);
  if (!attachmentType) {
    throw new Error('Supported files: images, videos, audio, PDF, DOC, DOCX, XLS, XLSX, CSV, TXT.');
  }
  const maxBytes =
    attachmentType === 'video'
      ? 50 * 1024 * 1024
      : attachmentType === 'audio'
      ? 15 * 1024 * 1024
      : 15 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(`File is too large. Max allowed is ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  }
  if (file.size === 0) {
    throw new Error('Selected file is empty.');
  }

  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required to upload attachments.');
  const token = await user.getIdToken();

  let videoDurationSec: number | undefined;
  let thumbnailBlob: Blob | undefined;
  if (attachmentType === 'video') {
    const meta = await captureVideoMetaAndThumbnail(file);
    videoDurationSec = meta.durationSec;
    thumbnailBlob = meta.thumbnailBlob;
  }

  if (options?.signal?.aborted) throw new Error('Upload cancelled.');

  onStage?.('uploading');
  const mediaType = attachmentType === 'audio' ? 'voice' : 'attachment';
  const mainUpload = await postSingleFileWithRetry(
    file,
    file.name,
    mediaType,
    token,
    onProgress,
    options?.signal
  );

  onStage?.('processing');
  let thumbnailUrl: string | undefined;
  if (thumbnailBlob && !options?.signal?.aborted) {
    try {
      const thumbRes = await postSingleFileWithRetry(
        thumbnailBlob,
        `thumb_${Date.now()}.jpg`,
        'attachment',
        token,
        () => undefined,
        options?.signal,
        1
      );
      thumbnailUrl = thumbRes.url;
    } catch {
      // Non-fatal: video still sends cleanly without poster thumbnail
    }
  }

  // Confirm stored file actually exists before marking ready to send
  const verified = mainUpload.verified
    ? true
    : await verifyAttachmentExists(mainUpload.url, mainUpload.key);
  if (!verified) {
    onStage?.('failed');
    throw new Error('Upload could not be verified on storage. Please retry.');
  }

  onStage?.('ready');
  return {
    url: mainUpload.url,
    key: mainUpload.key,
    name: file.name.slice(0, 140),
    attachmentType,
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
    thumbnailUrl,
    videoDurationSec,
    verified,
    storage: mainUpload.storage,
  };
}

// -----------------------------------------------------------------------------
// Check Real Calling Provider Status (No Fake Call Buttons!)
// -----------------------------------------------------------------------------
export async function checkCallingAvailable(): Promise<{
  callingReady: boolean;
  liveKitConfigured: boolean;
}> {
  try {
    const res = await fetch('/api/integrations/status');
    if (!res.ok) return { callingReady: false, liveKitConfigured: false };
    const data = (await res.json()) as {
      integrations?: {
        liveKitConfigured?: boolean;
        turnServerConfigured?: boolean;
        liveStreamConfigured?: boolean;
      };
    };
    const liveKitConfigured = Boolean(data.integrations?.liveKitConfigured);
    return {
      liveKitConfigured,
      callingReady: Boolean(
        liveKitConfigured ||
          data.integrations?.turnServerConfigured ||
          data.integrations?.liveStreamConfigured
      ),
    };
  } catch {
    return { callingReady: false, liveKitConfigured: false };
  }
}

// Search messages inside a loaded conversation or quickly check recent match across inbox
export async function searchConversationsByMessageContent(
  conversations: Conversation[],
  searchTerm: string,
  myUid: string
): Promise<Set<string>> {
  const q = searchTerm.trim().toLowerCase();
  const matched = new Set<string>();
  if (!q || q.length < 2) return matched;

  await Promise.all(
    conversations.slice(0, 20).map(async (conv) => {
      if (conv.lastMessageText.toLowerCase().includes(q)) {
        matched.add(conv.id);
        return;
      }
      try {
        const snap = await getDocs(
          query(collection(db, 'conversations', conv.id, 'messages'), limit(40))
        );
        for (const d of snap.docs) {
          const m = d.data() as DirectMessage;
          if ((m.deletedForUids || []).includes(myUid) || m.deletedForAll) continue;
          if (m.body.toLowerCase().includes(q) || (m.attachmentName || '').toLowerCase().includes(q)) {
            matched.add(conv.id);
            break;
          }
        }
      } catch {
        // skip
      }
    })
  );
  return matched;
}
