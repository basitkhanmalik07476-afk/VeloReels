import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import { createNotification } from './db.ts';
import { getTimestampMs, isBlockedByMe } from './messagingDb.ts';
import type { CallRecord, CallStatus, CallType, PublicProfile } from '../types.ts';

export interface LiveKitStatus {
  liveKitConfigured: boolean;
  note: string;
}

export interface LiveKitTokenResponse {
  token: string;
  url: string;
  roomName: string;
  identity: string;
}

export class LiveKitNotConfiguredError extends Error {
  code = 'LIVEKIT_NOT_CONFIGURED';
  constructor(message?: string) {
    super(
      message ||
        'Real-time calling requires LiveKit server credentials (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET).'
    );
    this.name = 'LiveKitNotConfiguredError';
  }
}

export function makeCallId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `call_${Date.now()}_${rand}`;
}

export function formatCallDuration(seconds?: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export async function checkLiveKitStatus(): Promise<LiveKitStatus> {
  try {
    const res = await fetch('/api/integrations/status');
    if (!res.ok) {
      return {
        liveKitConfigured: false,
        note: 'Unable to reach calling service status endpoint.',
      };
    }
    const data = (await res.json()) as {
      integrations?: { liveKitConfigured?: boolean; callingNote?: string };
      notes?: { calling?: string };
    };
    const configured = Boolean(data.integrations?.liveKitConfigured);
    return {
      liveKitConfigured: configured,
      note:
        data.integrations?.callingNote ||
        data.notes?.calling ||
        (configured
          ? 'LiveKit calling ready.'
          : 'LiveKit credentials (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) are not configured on the server.'),
    };
  } catch {
    return {
      liveKitConfigured: false,
      note: 'Network error while checking calling availability.',
    };
  }
}

export async function requestLiveKitToken(params: {
  callId: string;
  conversationId: string;
  participantName?: string;
}): Promise<LiveKitTokenResponse> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required to join a call.');
  const idToken = await user.getIdToken();

  const res = await fetch('/api/livekit/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      callId: params.callId,
      conversationId: params.conversationId,
      participantName: params.participantName,
    }),
  });

  let data: {
    ok?: boolean;
    code?: string;
    error?: string;
    token?: string;
    url?: string;
    roomName?: string;
    identity?: string;
  } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    throw new Error(`Call server returned an unexpected response (${res.status}).`);
  }

  if (res.status === 503 || data.code === 'LIVEKIT_NOT_CONFIGURED') {
    throw new LiveKitNotConfiguredError(data.error);
  }
  if (!res.ok || !data.ok || !data.token || !data.url || !data.roomName) {
    throw new Error(data.error || `Could not authorize call (${res.status}).`);
  }

  return {
    token: data.token,
    url: data.url,
    roomName: data.roomName,
    identity: data.identity || user.uid,
  };
}

const ACTIVE_CALL_STATUSES: ReadonlySet<CallStatus> = new Set([
  'ringing',
  'connecting',
  'connected',
  'reconnecting',
]);

async function hasActiveCallBetween(uidA: string, uidB: string): Promise<boolean> {
  const now = Date.now();
  const staleWindowMs = 90_000;
  try {
    const [outSnap, inSnap] = await Promise.all([
      getDocs(query(collection(db, 'callSignals'), where('callerUid', '==', uidA), limit(15))),
      getDocs(query(collection(db, 'callSignals'), where('calleeUid', '==', uidA), limit(15))),
    ]);
    const all = [...outSnap.docs, ...inSnap.docs];
    for (const d of all) {
      const c = d.data() as CallRecord;
      const involvesBoth =
        (c.callerUid === uidA && c.calleeUid === uidB) ||
        (c.callerUid === uidB && c.calleeUid === uidA);
      if (!involvesBoth) continue;
      if (ACTIVE_CALL_STATUSES.has(c.status)) {
        const age = now - getTimestampMs(c.updatedAt || c.createdAt);
        if (age < staleWindowMs || c.status === 'connected') return true;
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return false;
}

export async function startCallSignal(params: {
  caller: PublicProfile;
  callee: PublicProfile;
  conversationId: string;
  callType: CallType;
}): Promise<CallRecord> {
  const { caller, callee, conversationId, callType } = params;
  if (!caller.uid || !callee.uid || caller.uid === callee.uid) {
    throw new Error('Cannot start a call with yourself.');
  }

  const blocked = await isBlockedByMe(caller.uid, callee.uid);
  if (blocked) {
    throw new Error('You have blocked this user. Unblock them to call.');
  }

  const duplicate = await hasActiveCallBetween(caller.uid, callee.uid);
  if (duplicate) {
    throw new Error('A call is already active with this user.');
  }

  const callId = makeCallId();
  const roomName = `vr_call_${conversationId}_${callId}`;

  const payload = {
    id: callId,
    conversationId,
    callerUid: caller.uid,
    callerName: caller.displayName.slice(0, 80),
    callerUsername: caller.username.slice(0, 50),
    callerAvatarUrl: caller.avatarUrl || '',
    calleeUid: callee.uid,
    calleeName: callee.displayName.slice(0, 80),
    calleeUsername: callee.username.slice(0, 50),
    calleeAvatarUrl: callee.avatarUrl || '',
    callType,
    status: 'ringing' as CallStatus,
    roomName,
    startedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'callSignals', callId), payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/permission|denied/i.test(msg)) {
      throw new Error('Calling is unavailable between these accounts right now.');
    }
    throw err;
  }

  // Push a real-time notification so callee sees it in notifications too
  void createNotification({
    recipientUid: callee.uid,
    actorUid: caller.uid,
    actorUsername: caller.username,
    type: 'call',
    message: `@${caller.username} is calling you (${callType} call).`,
    targetId: caller.uid,
  }).catch(() => undefined);

  return {
    ...payload,
    startedAt: Date.now(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function subscribeIncomingCalls(
  myUid: string,
  onIncoming: (call: CallRecord | null) => void
): Unsubscribe {
  if (!myUid) {
    onIncoming(null);
    return () => {};
  }
  const q = query(
    collection(db, 'callSignals'),
    where('calleeUid', '==', myUid),
    limit(15)
  );
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const ringing = snap.docs
        .map((d) => d.data() as CallRecord)
        .filter((c) => c.status === 'ringing')
        .filter((c) => {
          const ts = getTimestampMs(c.createdAt);
          return !ts || now - ts < 65_000;
        })
        .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
      onIncoming(ringing[0] || null);
    },
    () => {
      onIncoming(null);
    }
  );
}

export function subscribeCallById(
  callId: string,
  onUpdate: (call: CallRecord | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'callSignals', callId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(snap.data() as CallRecord);
    },
    () => {
      onUpdate(null);
    }
  );
}

export async function updateCallStatus(
  callId: string,
  status: CallStatus,
  extra?: { durationSec?: number; endReason?: string; markConnected?: boolean; markEnded?: boolean }
): Promise<void> {
  const updates: Record<string, unknown> = {
    status,
    updatedAt: serverTimestamp(),
  };
  if (extra?.markConnected) updates.connectedAt = serverTimestamp();
  if (extra?.markEnded) updates.endedAt = serverTimestamp();
  if (typeof extra?.durationSec === 'number') {
    updates.durationSec = Math.max(0, Math.min(86400, Math.round(extra.durationSec)));
  }
  if (extra?.endReason) updates.endReason = extra.endReason.slice(0, 140);
  await updateDoc(doc(db, 'callSignals', callId), updates);
}

export async function endCallSignal(
  call: CallRecord,
  endStatus: 'ended' | 'declined' | 'missed' | 'busy' | 'unavailable',
  durationSec = 0,
  endReason?: string,
  actorProfile?: PublicProfile | null
): Promise<void> {
  try {
    await updateCallStatus(call.id, endStatus, {
      durationSec,
      endReason,
      markEnded: true,
    });
  } catch {
    // non-fatal if peer already ended call
  }

  if (endStatus === 'missed' && actorProfile && actorProfile.uid === call.callerUid) {
    void createNotification({
      recipientUid: call.calleeUid,
      actorUid: call.callerUid,
      actorUsername: call.callerUsername,
      type: 'call',
      message: `Missed ${call.callType} call from @${call.callerUsername}.`,
      targetId: call.callerUid,
    }).catch(() => undefined);
  }
}

export function subscribeConversationCallHistory(
  conversationId: string,
  myUid: string,
  onUpdate: (records: CallRecord[]) => void
): Unsubscribe {
  if (!conversationId || !myUid) {
    onUpdate([]);
    return () => {};
  }

  let outCalls: CallRecord[] = [];
  let inCalls: CallRecord[] = [];

  const emit = () => {
    const merged = new Map<string, CallRecord>();
    for (const c of [...outCalls, ...inCalls]) {
      if (c.conversationId === conversationId) {
        merged.set(c.id, c);
      }
    }
    const sorted = Array.from(merged.values()).sort(
      (a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt)
    );
    onUpdate(sorted.slice(0, 25));
  };

  const unsubOut = onSnapshot(
    query(collection(db, 'callSignals'), where('callerUid', '==', myUid), limit(30)),
    (snap) => {
      outCalls = snap.docs.map((d) => d.data() as CallRecord);
      emit();
    },
    () => undefined
  );

  const unsubIn = onSnapshot(
    query(collection(db, 'callSignals'), where('calleeUid', '==', myUid), limit(30)),
    (snap) => {
      inCalls = snap.docs.map((d) => d.data() as CallRecord);
      emit();
    },
    () => undefined
  );

  return () => {
    unsubOut();
    unsubIn();
  };
}
