import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  BadgeCheck,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Copy,
  Download,
  Edit3,
  FileText,
  Flag,
  Forward,
  Info,
  Mail,
  Maximize2,
  MessageCircle,
  MoreHorizontal,
  Phone,
  Pin,
  PinOff,
  Plus,
  Reply,
  Search,
  ShieldBan,
  Smile,
  Trash2,
  User,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  deleteMessageForEveryone,
  deleteMessageForMe,
  editDirectMessage,
  setMessageReaction,
  subscribeConversations,
  subscribeMessages,
} from '../lib/db.ts';
import {
  checkLiveKitStatus,
  startCallSignal,
  subscribeConversationCallHistory,
} from '../lib/callingDb.ts';
import {
  blockUser,
  buildDownloadUrl,
  clearChatHistoryForMe,
  deleteConversationForMe,
  ensureOrCreateConversation,
  formatFileSize,
  formatLastActive,
  forwardMessageToUser,
  getEffectiveRequestStatus,
  getPublicProfile,
  getTimestampMs,
  isIncomingRequest,
  isOutgoingPendingRequest,
  isSafeHttpOrMediaUrl,
  listBlockedIds,
  makeMessageId,
  markConversationAllRead,
  markConversationUnreadForMe,
  respondMessageRequest,
  searchConversationsByMessageContent,
  sendEnhancedMessage,
  setMyPresence,
  setTypingStatus,
  subscribeChatSettings,
  subscribePartnerTyping,
  subscribeUsersPresence,
  togglePinMessage,
  unblockUser,
  updateChatSettings,
  type UploadProgressResult,
} from '../lib/messagingDb.ts';
import { formatTimestamp } from '../lib/validation.ts';
import type {
  CallRecord,
  CallType,
  Conversation,
  DirectMessage,
  PublicProfile,
  ReactionType,
  UserChatSettings,
  UserPresence,
} from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { REACTIONS } from './ReactionPicker.tsx';
import { TierBadge } from './TierBadge.tsx';
import { MessengerInfoSidebar } from './messages/MessengerInfoSidebar.tsx';
import { MessengerNewChatModal } from './messages/MessengerNewChatModal.tsx';
import { MessengerBlockedModal } from './messages/MessengerBlockedModal.tsx';
import { MessengerForwardModal } from './messages/MessengerForwardModal.tsx';
import { MessengerComposer } from './messages/MessengerComposer.tsx';
import { MessengerConfirmDialog } from './messages/MessengerConfirmDialog.tsx';
import { MessengerReportModal } from './messages/MessengerReportModal.tsx';
import { MediaLightboxModal, type LightboxItem } from './messages/MediaLightboxModal.tsx';
import { VoiceMessagePlayer } from './messages/VoiceMessagePlayer.tsx';
import { LiveCallModal } from './messages/LiveCallModal.tsx';

type InboxTab = 'inbox' | 'requests' | 'archived';

interface MessagesViewProps {
  initialTargetUid?: string | null;
  onClearInitialTarget?: () => void;
  onOpenAuth: () => void;
  onViewCreator: (uid: string) => void;
}

export function MessagesView({
  initialTargetUid,
  onClearInitialTarget,
  onOpenAuth,
  onViewCreator,
}: MessagesViewProps) {
  const { profile } = useAuth();
  const { getUserStoryState, openStoryViewer } = useStories();
  const { showToast } = useToast();

  // Core data state
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [convsLoading, setConvsLoading] = useState(true);
  const [settingsMap, setSettingsMap] = useState<Record<string, UserChatSettings>>({});
  const [profilesMap, setProfilesMap] = useState<Record<string, PublicProfile>>({});
  const [presenceMap, setPresenceMap] = useState<Record<string, UserPresence>>({});
  const [blockedIds, setBlockedIds] = useState<Set<string>>(() => new Set());
  const [liveKitConfigured, setLiveKitConfigured] = useState(false);
  const [liveKitNote, setLiveKitNote] = useState('');
  const [activeCall, setActiveCall] = useState<CallRecord | null>(null);
  const [liveKitNoticeOpen, setLiveKitNoticeOpen] = useState(false);
  const [callHistory, setCallHistory] = useState<CallRecord[]>([]);
  const [lightboxState, setLightboxState] = useState<{ items: LightboxItem[]; index: number } | null>(null);

  // Navigation & filter state
  const [inboxTab, setInboxTab] = useState<InboxTab>('inbox');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [contentMatchedConvIds, setContentMatchedConvIds] = useState<Set<string>>(() => new Set());
  const [searchBusy, setSearchBusy] = useState(false);

  // Active thread state
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<DirectMessage | null>(null);

  // UI panels & modals
  const [infoOpenDesktop, setInfoOpenDesktop] = useState(true);
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [blockedModalOpen, setBlockedModalOpen] = useState(false);
  const [forwardTargetMsg, setForwardTargetMsg] = useState<DirectMessage | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    type: 'user' | 'message';
    id: string;
    label: string;
  } | null>(null);

  // Per-message interactions
  const [activeMsgMenuId, setActiveMsgMenuId] = useState<string | null>(null);
  const [reactPickerMsgId, setReactPickerMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState('');
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  // Confirm dialogs
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'primary' | 'gold';
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const isTypingSentRef = useRef(false);
  const pendingSendIdRef = useRef<string | null>(null);

  // Check if real LiveKit calling provider is configured
  useEffect(() => {
    void checkLiveKitStatus().then((res) => {
      setLiveKitConfigured(res.liveKitConfigured);
      setLiveKitNote(res.note);
    });
  }, []);

  // Own online presence heartbeat
  useEffect(() => {
    if (!profile?.uid) return;
    const myUid = profile.uid;
    void setMyPresence(myUid, true, true);

    const handleVis = () => {
      void setMyPresence(myUid, document.visibilityState === 'visible', true);
    };
    const handleBeforeUnload = () => {
      void setMyPresence(myUid, false, true);
    };

    document.addEventListener('visibilitychange', handleVis);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVis);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      void setMyPresence(myUid, false, true);
    };
  }, [profile?.uid]);

  // Load blocked users
  useEffect(() => {
    if (!profile?.uid) {
      setBlockedIds(new Set());
      return;
    }
    void listBlockedIds(profile.uid).then(setBlockedIds);
  }, [profile?.uid]);

  // Subscribe to conversations & per-user settings
  useEffect(() => {
    if (!profile?.uid) {
      setConversations([]);
      setSettingsMap({});
      setConvsLoading(false);
      return;
    }
    setConvsLoading(true);
    const unsubConvs = subscribeConversations(
      profile.uid,
      (list) => {
        setConversations(list);
        setConvsLoading(false);
      },
      () => setConvsLoading(false)
    );
    const unsubSettings = subscribeChatSettings(profile.uid, setSettingsMap);
    return () => {
      unsubConvs();
      unsubSettings();
    };
  }, [profile?.uid]);

  // Fetch missing partner public profiles
  useEffect(() => {
    if (!profile?.uid || conversations.length === 0) return;
    const missing = new Set<string>();
    for (const c of conversations) {
      const otherUid = c.participantUids.find((u) => u !== profile.uid);
      if (otherUid && !profilesMap[otherUid]) missing.add(otherUid);
    }
    if (missing.size === 0) return;
    let active = true;
    void Promise.all(
      Array.from(missing).map(async (uid) => {
        const p = await getPublicProfile(uid).catch(() => null);
        return p ? ([uid, p] as const) : null;
      })
    ).then((entries) => {
      if (!active) return;
      const updates: Record<string, PublicProfile> = {};
      for (const e of entries) if (e) updates[e[0]] = e[1];
      if (Object.keys(updates).length > 0) {
        setProfilesMap((prev) => ({ ...prev, ...updates }));
      }
    });
    return () => {
      active = false;
    };
  }, [conversations, profile?.uid, profilesMap]);

  // Subscribe to presence for visible conversation partners
  const partnerUidsKey = useMemo(() => {
    if (!profile?.uid) return '';
    return conversations
      .map((c) => c.participantUids.find((u) => u !== profile.uid) || '')
      .filter((uid) => uid && !blockedIds.has(uid))
      .slice(0, 30)
      .sort()
      .join(',');
  }, [conversations, profile?.uid, blockedIds]);

  useEffect(() => {
    if (!partnerUidsKey) return;
    const uids = partnerUidsKey.split(',').filter(Boolean);
    return subscribeUsersPresence(uids, setPresenceMap);
  }, [partnerUidsKey]);

  // Debounced message-content search across conversations
  useEffect(() => {
    const q = searchQuery.trim();
    if (!profile?.uid || q.length < 2) {
      setContentMatchedConvIds(new Set());
      setSearchBusy(false);
      return;
    }
    let active = true;
    setSearchBusy(true);
    const t = window.setTimeout(() => {
      void searchConversationsByMessageContent(conversations, q, profile.uid)
        .then((set) => {
          if (active) setContentMatchedConvIds(set);
        })
        .finally(() => {
          if (active) setSearchBusy(false);
        });
    }, 260);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [searchQuery, conversations, profile?.uid]);

  // Deep-link open chat via ?chat=<uid>
  useEffect(() => {
    if (!profile?.uid || !initialTargetUid || initialTargetUid === profile.uid) return;
    let active = true;
    void (async () => {
      try {
        const conv = await ensureOrCreateConversation(profile.uid, initialTargetUid);
        const partner = await getPublicProfile(initialTargetUid).catch(() => null);
        if (!active) return;
        if (partner) setProfilesMap((prev) => ({ ...prev, [partner.uid]: partner }));
        setSelectedConvId(conv.id);
        if (isIncomingRequest(conv, profile.uid)) {
          setInboxTab('requests');
        } else {
          setInboxTab('inbox');
        }
        onClearInitialTarget?.();
      } catch (err) {
        if (active) {
          showToast(err instanceof Error ? err.message : 'Could not open conversation', 'error');
        }
        onClearInitialTarget?.();
      }
    })();
    return () => {
      active = false;
    };
  }, [initialTargetUid, profile?.uid, onClearInitialTarget, showToast]);

  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) || null,
    [conversations, selectedConvId]
  );

  const activePartnerUid = selectedConv?.participantUids.find((u) => u !== profile?.uid) || '';
  const activePartner = activePartnerUid ? profilesMap[activePartnerUid] : undefined;
  const activePartnerStory = activePartnerUid ? getUserStoryState(activePartnerUid) : 'none';
  const activeSettings = selectedConv ? settingsMap[selectedConv.id] : undefined;
  const isActiveBlocked = Boolean(activePartnerUid && blockedIds.has(activePartnerUid));
  const isActiveIncomingReq = Boolean(
    selectedConv && profile?.uid && isIncomingRequest(selectedConv, profile.uid)
  );
  const isActiveOutgoingPending = Boolean(
    selectedConv && profile?.uid && isOutgoingPendingRequest(selectedConv, profile.uid)
  );

  // Subscribe to messages & call history of selected conversation
  useEffect(() => {
    if (!selectedConvId) {
      setMessages([]);
      setCallHistory([]);
      return;
    }
    setMessagesLoading(true);
    setReplyTo(null);
    setEditingMsgId(null);
    setActiveMsgMenuId(null);
    setReactPickerMsgId(null);
    const unsub = subscribeMessages(
      selectedConvId,
      (list) => {
        setMessages(list);
        setMessagesLoading(false);
      },
      () => setMessagesLoading(false)
    );
    const unsubCalls = profile?.uid
      ? subscribeConversationCallHistory(selectedConvId, profile.uid, setCallHistory)
      : () => {};
    return () => {
      unsub();
      unsubCalls();
    };
  }, [selectedConvId, profile?.uid]);

  // Subscribe to partner typing status (hidden if blocked or pending incoming request)
  useEffect(() => {
    if (!selectedConvId || !activePartnerUid || isActiveBlocked) {
      setPartnerTyping(false);
      return;
    }
    return subscribePartnerTyping(selectedConvId, activePartnerUid, setPartnerTyping);
  }, [selectedConvId, activePartnerUid, isActiveBlocked]);

  // Auto-mark conversation read ONLY when accepted (never before request acceptance!)
  useEffect(() => {
    if (!profile?.uid || !selectedConv || isActiveIncomingReq || isActiveBlocked) return;
    if (getEffectiveRequestStatus(selectedConv) !== 'accepted') return;
    const unreadIncomingIds = messages
      .filter((m) => m.recipientUid === profile.uid && m.status === 'sent')
      .map((m) => m.id);
    const isUserA = selectedConv.participantUids[0] === profile.uid;
    const hasUnread =
      (isUserA ? selectedConv.unreadForUidA > 0 : selectedConv.unreadForUidB > 0) ||
      Boolean(settingsMap[selectedConv.id]?.markedUnread);
    if (unreadIncomingIds.length > 0 || hasUnread) {
      void markConversationAllRead(selectedConv, profile.uid, unreadIncomingIds);
    }
  }, [messages, selectedConv, profile?.uid, isActiveIncomingReq, isActiveBlocked, settingsMap]);

  // Scroll to bottom when messages arrive
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, selectedConvId]);

  // Close popovers on outside click
  useEffect(() => {
    if (!activeMsgMenuId && !reactPickerMsgId && !headerMenuOpen) return;
    const close = () => {
      setActiveMsgMenuId(null);
      setReactPickerMsgId(null);
      setHeaderMenuOpen(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [activeMsgMenuId, reactPickerMsgId, headerMenuOpen]);

  // Handle typing indicator write with debounce
  const handleDraftChange = useCallback(
    (nextVal: string) => {
      setDraft(nextVal);
      if (!profile?.uid || !selectedConvId || isActiveBlocked || isActiveIncomingReq) return;
      if (!nextVal.trim()) {
        if (isTypingSentRef.current) {
          isTypingSentRef.current = false;
          void setTypingStatus(selectedConvId, profile.uid, false);
        }
        return;
      }
      if (!isTypingSentRef.current) {
        isTypingSentRef.current = true;
        void setTypingStatus(selectedConvId, profile.uid, true);
      }
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = window.setTimeout(() => {
        isTypingSentRef.current = false;
        void setTypingStatus(selectedConvId, profile.uid, false);
      }, 3000);
    },
    [profile?.uid, selectedConvId, isActiveBlocked, isActiveIncomingReq]
  );

  // Partition conversations into Inbox / Requests / Archived
  const { inboxList, requestsList, archivedList, unreadRequestsCount } = useMemo(() => {
    const inbox: Conversation[] = [];
    const requests: Conversation[] = [];
    const archived: Conversation[] = [];
    let unreadReqs = 0;

    if (!profile?.uid) {
      return { inboxList: inbox, requestsList: requests, archivedList: archived, unreadRequestsCount: 0 };
    }

    for (const c of conversations) {
      const s = settingsMap[c.id];
      const otherUid = c.participantUids.find((u) => u !== profile.uid) || '';
      if (s?.hidden) continue;
      if (getEffectiveRequestStatus(c) === 'declined') continue;
      if (blockedIds.has(otherUid) && c.id !== selectedConvId) continue;

      if (isIncomingRequest(c, profile.uid)) {
        requests.push(c);
        const unread = c.participantUids[0] === profile.uid ? c.unreadForUidA : c.unreadForUidB;
        if (unread > 0 || c.lastMessageSenderUid !== profile.uid) unreadReqs += 1;
        continue;
      }
      if (s?.archived) {
        archived.push(c);
      } else {
        inbox.push(c);
      }
    }

    const sortByPinnedAndTime = (a: Conversation, b: Conversation) => {
      const pinA = settingsMap[a.id]?.pinned ? 1 : 0;
      const pinB = settingsMap[b.id]?.pinned ? 1 : 0;
      if (pinA !== pinB) return pinB - pinA;
      return getTimestampMs(b.lastMessageAt) - getTimestampMs(a.lastMessageAt);
    };

    inbox.sort(sortByPinnedAndTime);
    requests.sort((a, b) => getTimestampMs(b.lastMessageAt) - getTimestampMs(a.lastMessageAt));
    archived.sort(sortByPinnedAndTime);

    return {
      inboxList: inbox,
      requestsList: requests,
      archivedList: archived,
      unreadRequestsCount: unreadReqs,
    };
  }, [conversations, settingsMap, profile?.uid, blockedIds, selectedConvId]);

  const activeTabList = useMemo(() => {
    const base =
      inboxTab === 'requests'
        ? requestsList
        : inboxTab === 'archived'
        ? archivedList
        : inboxList;

    const q = searchQuery.trim().toLowerCase().replace(/^@/, '');
    return base.filter((c) => {
      if (unreadOnly && inboxTab === 'inbox' && profile?.uid) {
        const unread = c.participantUids[0] === profile.uid ? c.unreadForUidA : c.unreadForUidB;
        const marked = Boolean(settingsMap[c.id]?.markedUnread);
        if (unread <= 0 && !marked) return false;
      }
      if (!q) return true;
      const otherUid = c.participantUids.find((u) => u !== profile?.uid) || '';
      const partner = profilesMap[otherUid];
      return (
        (partner?.displayName || '').toLowerCase().includes(q) ||
        (partner?.username || '').toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q) ||
        contentMatchedConvIds.has(c.id)
      );
    });
  }, [inboxTab, inboxList, requestsList, archivedList, unreadOnly, searchQuery, profile?.uid, settingsMap, profilesMap, contentMatchedConvIds]);

  // Visible messages (honors deletedForUids & clearedAt)
  const visibleMessages = useMemo(() => {
    const clearedMs = getTimestampMs(activeSettings?.clearedAt);
    return messages.filter((m) => {
      if (profile?.uid && (m.deletedForUids || []).includes(profile.uid)) return false;
      if (clearedMs > 0 && getTimestampMs(m.createdAt) <= clearedMs) return false;
      return true;
    });
  }, [messages, profile?.uid, activeSettings?.clearedAt]);

  const pinnedMessages = useMemo(
    () => visibleMessages.filter((m) => m.pinned && !m.deletedForAll),
    [visibleMessages]
  );

  // Handlers
  const handleStartChat = async (target: PublicProfile) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    try {
      const conv = await ensureOrCreateConversation(profile.uid, target.uid);
      setProfilesMap((prev) => ({ ...prev, [target.uid]: target }));
      setNewChatOpen(false);
      await updateChatSettings(profile.uid, conv.id, { hidden: false, archived: false });
      setInboxTab(isIncomingRequest(conv, profile.uid) ? 'requests' : 'inbox');
      setSelectedConvId(conv.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not start conversation', 'error');
    }
  };

  const handleStartCall = async (callType: CallType) => {
    if (!profile || !selectedConv || !activePartner) return;
    if (isActiveBlocked) {
      showToast('Unblock this user to place a call.', 'info');
      return;
    }
    if (isActiveIncomingReq) {
      showToast('Accept this message request before calling.', 'info');
      return;
    }
    if (!liveKitConfigured) {
      setLiveKitNoticeOpen(true);
      return;
    }
    try {
      const record = await startCallSignal({
        caller: profile,
        callee: activePartner,
        conversationId: selectedConv.id,
        callType,
      });
      setActiveCall(record);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to start call.', 'error');
    }
  };

  const handleSend = async (attachments?: UploadProgressResult[]) => {
    if (!profile || !selectedConv || !activePartnerUid || sending) return;
    const list = attachments && attachments.length > 0 ? attachments : [];
    const text = draft.trim();
    if (!text && list.length === 0) return;

    setSending(true);
    setDraft('');
    const activeReply = replyTo;
    setReplyTo(null);

    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    isTypingSentRef.current = false;
    void setTypingStatus(selectedConv.id, profile.uid, false);

    try {
      if (list.length === 0) {
        const clientMsgId = pendingSendIdRef.current || makeMessageId('msg');
        pendingSendIdRef.current = clientMsgId;
        await sendEnhancedMessage({
          convId: selectedConv.id,
          sender: profile,
          recipientUid: activePartnerUid,
          body: text,
          clientMsgId,
          replyToId: activeReply?.id,
          replyToText: activeReply?.body,
        });
        pendingSendIdRef.current = null;
      } else {
        const groupId = list.length > 1 ? `grp_${Date.now()}` : undefined;
        for (let i = 0; i < list.length; i++) {
          const att = list[i];
          await sendEnhancedMessage({
            convId: selectedConv.id,
            sender: profile,
            recipientUid: activePartnerUid,
            body: i === 0 ? text : '',
            replyToId: i === 0 ? activeReply?.id : undefined,
            replyToText: i === 0 ? activeReply?.body : undefined,
            attachmentUrl: att.url,
            attachmentName: att.name,
            attachmentType: att.attachmentType,
            attachmentSize: att.size,
            attachmentMime: att.mimeType,
            attachmentKey: att.key,
            thumbnailUrl: att.thumbnailUrl,
            videoDurationSec: att.videoDurationSec,
            uploadStatus: 'sent',
            groupId,
          });
        }
        pendingSendIdRef.current = null;
      }
    } catch (err) {
      setDraft(text);
      if (activeReply) setReplyTo(activeReply);
      const msg = err instanceof Error ? err.message : '';
      if (/permission|denied/i.test(msg)) {
        showToast('Cannot send message — this conversation is restricted or blocked.', 'error');
      } else {
        showToast('Message could not be sent. Retry to avoid duplicates.', 'error');
      }
    } finally {
      setSending(false);
    }
  };

  const handleVoiceUploaded = async ({ url, durationSec }: { url: string; durationSec: number }) => {
    if (!profile || !selectedConv || !activePartnerUid) return;
    try {
      await sendEnhancedMessage({
        convId: selectedConv.id,
        sender: profile,
        recipientUid: activePartnerUid,
        body: `Voice note (${durationSec}s)`,
        audioUrl: url,
        audioDurationSec: durationSec,
        attachmentType: 'audio',
      });
    } catch {
      showToast('Could not send voice note', 'error');
    }
  };

  const handleRequestAction = async (action: 'accept' | 'decline' | 'ignore') => {
    if (!profile || !selectedConv) return;
    try {
      await respondMessageRequest({ conv: selectedConv, myProfile: profile, action });
      if (action === 'accept') {
        setInboxTab('inbox');
        showToast('Request accepted', 'success', 'Moved to your primary inbox.');
      } else if (action === 'decline') {
        setSelectedConvId(null);
        showToast('Request declined and removed', 'info');
      } else {
        setSelectedConvId(null);
        showToast('Request ignored', 'info');
      }
    } catch {
      showToast('Could not update request', 'error');
    }
  };

  const handleToggleBlock = () => {
    if (!profile || !activePartnerUid) return;
    const uname = activePartner?.username || 'user';
    if (isActiveBlocked) {
      setConfirmState({
        title: `Unblock @${uname}?`,
        description: 'They will be able to message you again according to your privacy settings.',
        confirmLabel: 'Unblock',
        tone: 'primary',
        action: async () => {
          await unblockUser(profile.uid, activePartnerUid);
          setBlockedIds((prev) => {
            const next = new Set(prev);
            next.delete(activePartnerUid);
            return next;
          });
          showToast(`Unblocked @${uname}`, 'success');
        },
      });
    } else {
      setConfirmState({
        title: `Block @${uname}?`,
        description:
          'They will not be able to send you messages, create new conversations, or see your typing status and presence.',
        confirmLabel: 'Block user',
        tone: 'danger',
        action: async () => {
          await blockUser(profile.uid, activePartnerUid);
          setBlockedIds((prev) => new Set(prev).add(activePartnerUid));
          setPartnerTyping(false);
          setInfoDrawerOpen(false);
          showToast(`Blocked @${uname}`, 'info');
        },
      });
    }
  };

  const handleConfirmExecute = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.action();
      setConfirmState(null);
    } catch {
      showToast('Action could not be completed', 'error');
    } finally {
      setConfirmBusy(false);
    }
  };

  const jumpToMessage = (msgId: string) => {
    const el = document.getElementById(`msg-${msgId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    setInfoDrawerOpen(false);
    window.setTimeout(() => setHighlightedMsgId(null), 1800);
  };

  // Sign-in gate
  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 text-center">
        <div className="mx-auto max-w-md rounded-3xl border border-[#10B981]/25 bg-[#0B1411] px-6 py-12 text-[#F8FAFC] shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#064E3B] text-[#10B981] ring-1 ring-[#10B981]/40">
            <MessageCircle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold text-[#F8FAFC]">
            VeloReels Messenger
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Sign in to chat in real time, share media & voice notes, and manage message requests.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-6 inline-flex min-h-[42px] items-center justify-center rounded-full bg-[#10B981] px-6 text-sm font-bold text-[#022C22] transition-colors hover:bg-[#34D399]"
          >
            Sign in to continue
          </button>
        </div>
      </div>
    );
  }

  const activePresence = !isActiveBlocked ? presenceMap[activePartnerUid] : null;
  const activeStatusLabel = !isActiveBlocked ? formatLastActive(activePresence) : '';
  const activePartnerOnline = Boolean(
    !isActiveBlocked && activePresence?.showOnlineStatus && activePresence?.online
  );

  return (
    <div className="mx-auto w-full max-w-[1440px] box-border px-0 py-0 sm:px-3 sm:py-3 lg:px-5">
      <div
        className={`grid h-[calc(100dvh-56px-124px-env(safe-area-inset-bottom))] min-h-[360px] w-full min-w-0 overflow-hidden bg-[#0B1411] text-[#F8FAFC] box-border sm:h-[calc(100dvh-56px-24px-124px)] sm:rounded-2xl sm:border sm:border-[#10B981]/20 sm:shadow-2xl ${
          selectedConv && infoOpenDesktop
            ? 'md:grid-cols-[290px_1fr] xl:grid-cols-[316px_1fr_296px]'
            : 'md:grid-cols-[290px_1fr] xl:grid-cols-[316px_1fr]'
        }`}
      >
        {/* ================================================================= */}
        {/* LEFT SIDEBAR: Conversations / Message Requests / Archived         */}
        {/* ================================================================= */}
        <aside
          className={`h-full min-h-0 min-w-0 flex-col overflow-hidden border-r border-white/10 bg-[#12221B] ${
            selectedConv ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Sidebar Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-3.5">
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-bold tracking-tight text-[#F8FAFC]">
                Messages
              </h1>
              <p className="text-[11px] text-[#94A3B8]">
                {inboxTab === 'requests'
                  ? 'Incoming requests'
                  : inboxTab === 'archived'
                  ? 'Archived chats'
                  : 'Real-time inbox'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBlockedModalOpen(true)}
                aria-label="Manage blocked users"
                title="Blocked users"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-[#0B1411] text-[#94A3B8] transition-colors hover:border-rose-500/40 hover:text-rose-400"
              >
                <ShieldBan className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                aria-label="New message"
                title="New message"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#10B981] text-[#022C22] shadow-md transition-all hover:bg-[#34D399] active:scale-95"
              >
                <Plus className="h-4 w-4" strokeWidth={2.5} />
              </button>
            </div>
          </div>

          {/* Search Input */}
          <div className="shrink-0 space-y-2.5 border-b border-white/10 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search users or messages..."
                aria-label="Search conversations and messages"
                className="w-full rounded-full border border-white/10 bg-[#0B1411] py-2 pl-10 pr-8 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8] focus:border-[#10B981] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Tabs: Inbox | Requests | Archived */}
            <div className="flex items-center gap-1 rounded-xl bg-[#0B1411] p-1">
              <button
                type="button"
                onClick={() => setInboxTab('inbox')}
                className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  inboxTab === 'inbox'
                    ? 'bg-[#064E3B] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                Inbox
              </button>
              <button
                type="button"
                onClick={() => setInboxTab('requests')}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  inboxTab === 'requests'
                    ? 'bg-[#064E3B] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                Requests
                {unreadRequestsCount > 0 && (
                  <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#D4AF37] px-1 font-mono text-[9px] font-bold text-[#022C22]">
                    {unreadRequestsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setInboxTab('archived')}
                className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  inboxTab === 'archived'
                    ? 'bg-[#064E3B] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                Archived
              </button>
            </div>

            {inboxTab === 'inbox' && (
              <div className="flex items-center justify-between px-0.5">
                <button
                  type="button"
                  onClick={() => setUnreadOnly((v) => !v)}
                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition-colors ${
                    unreadOnly
                      ? 'border-[#2563EB] bg-[#2563EB]/20 text-[#93C5FD]'
                      : 'border-white/10 text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {unreadOnly ? 'Showing unread only' : 'Filter unread'}
                </button>
                {searchBusy && (
                  <span className="text-[10px] text-[#10B981]">Searching...</span>
                )}
              </div>
            )}
          </div>

          {/* Conversation List */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {convsLoading ? (
              <div className="space-y-2 p-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-xl bg-white/5" />
                ))}
              </div>
            ) : activeTabList.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#064E3B]/70 text-[#10B981]">
                  {inboxTab === 'requests' ? (
                    <Mail className="h-5 w-5" />
                  ) : inboxTab === 'archived' ? (
                    <Archive className="h-5 w-5" />
                  ) : (
                    <MessageCircle className="h-5 w-5" />
                  )}
                </span>
                <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">
                  {searchQuery
                    ? 'No matching chats'
                    : inboxTab === 'requests'
                    ? 'No message requests'
                    : inboxTab === 'archived'
                    ? 'No archived chats'
                    : unreadOnly
                    ? 'All caught up!'
                    : 'No messages yet'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                  {searchQuery
                    ? 'Try another username or keyword.'
                    : inboxTab === 'requests'
                    ? 'Messages from people outside your network will appear here.'
                    : inboxTab === 'archived'
                    ? 'Archive conversations anytime to keep your inbox tidy.'
                    : 'Start a private conversation with any VeloReels creator.'}
                </p>
                {inboxTab === 'inbox' && !searchQuery && !unreadOnly && (
                  <button
                    type="button"
                    onClick={() => setNewChatOpen(true)}
                    className="mt-4 rounded-full bg-[#10B981] px-4 py-2 text-xs font-bold text-[#022C22] hover:bg-[#34D399]"
                  >
                    New message
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-white/5">
                {activeTabList.map((conv) => {
                  const otherUid = conv.participantUids.find((u) => u !== profile.uid) || '';
                  const partner = profilesMap[otherUid];
                  const isUserA = conv.participantUids[0] === profile.uid;
                  const s = settingsMap[conv.id];
                  const unreadCount = isUserA ? conv.unreadForUidA : conv.unreadForUidB;
                  const hasUnread = unreadCount > 0 || Boolean(s?.markedUnread);
                  const isSelected = conv.id === selectedConvId;
                  const isOnline = Boolean(
                    !blockedIds.has(otherUid) &&
                      presenceMap[otherUid]?.showOnlineStatus &&
                      presenceMap[otherUid]?.online
                  );
                  const isReq = isIncomingRequest(conv, profile.uid);
                  const isOutPending = isOutgoingPendingRequest(conv, profile.uid);

                  return (
                    <li key={conv.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedConvId(conv.id)}
                        className={`flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors ${
                          isSelected
                            ? 'bg-[#064E3B]/80 ring-1 ring-inset ring-[#10B981]/35'
                            : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="relative shrink-0">
                          <Avatar
                            src={partner?.avatarUrl}
                            name={partner?.displayName || 'Creator'}
                            size="md"
                            storyRing={getUserStoryState(otherUid)}
                          />
                          {isOnline && (
                            <span
                              className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#12221B] bg-[#10B981]"
                              aria-label="Online"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1">
                              <span
                                className={`truncate text-sm ${
                                  hasUnread
                                    ? 'font-bold text-[#F8FAFC]'
                                    : 'font-semibold text-[#F8FAFC]/90'
                                }`}
                              >
                                {partner?.displayName || 'Creator'}
                              </span>
                              {partner?.isVerified && (
                                <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                              )}
                              {s?.pinned && (
                                <Pin className="h-3 w-3 shrink-0 text-[#D4AF37]" aria-label="Pinned" />
                              )}
                              {s?.muted && (
                                <BellOff className="h-3 w-3 shrink-0 text-[#94A3B8]" aria-label="Muted" />
                              )}
                            </div>
                            {conv.lastMessageText && (
                              <span className="shrink-0 text-[10px] text-[#94A3B8]">
                                {formatTimestamp(conv.lastMessageAt)}
                              </span>
                            )}
                          </div>

                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p
                              className={`truncate text-xs ${
                                isReq
                                  ? 'font-medium text-[#D4AF37]'
                                  : hasUnread
                                  ? 'font-semibold text-[#F8FAFC]'
                                  : 'text-[#94A3B8]'
                              }`}
                            >
                              {isSelected && partnerTyping
                                ? 'Typing...'
                                : isOutPending && !conv.lastMessageText
                                ? 'Request pending...'
                                : conv.lastMessageText
                                ? `${conv.lastMessageSenderUid === profile.uid ? 'You: ' : ''}${conv.lastMessageText}`
                                : `@${partner?.username || 'veloreels'}`}
                            </p>

                            {isReq ? (
                              <span className="shrink-0 rounded-full bg-[#D4AF37]/20 px-1.5 py-0.5 text-[9px] font-bold text-[#D4AF37]">
                                REQ
                              </span>
                            ) : hasUnread ? (
                              <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#2563EB] px-1.5 font-mono text-[10px] font-bold text-white">
                                {unreadCount > 9 ? '9+' : unreadCount || '•'}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* ================================================================= */}
        {/* CENTER SECTION: Active Chat                                       */}
        {/* ================================================================= */}
        <section
          className={`h-full min-h-0 min-w-0 flex-col overflow-hidden bg-[#0B1411] ${
            selectedConv ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedConv ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#064E3B]/70 text-[#10B981] ring-1 ring-[#10B981]/30">
                <MessageCircle className="h-7 w-7" />
              </span>
              <h2 className="mt-4 font-display text-lg font-bold text-[#F8FAFC]">
                Select a conversation
              </h2>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#94A3B8]">
                Choose a chat from the sidebar or start a new conversation with any creator on VeloReels.
              </p>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#10B981] px-5 py-2.5 text-xs font-bold text-[#022C22] hover:bg-[#34D399]"
              >
                <Plus className="h-4 w-4" strokeWidth={2.4} />
                New Message
              </button>
            </div>
          ) : (
            <>
              {/* Active Chat Header */}
              <div className="flex shrink-0 items-center gap-2.5 border-b border-white/10 bg-[#12221B] px-3 py-2.5 sm:px-4">
                <button
                  type="button"
                  onClick={() => setSelectedConvId(null)}
                  aria-label="Back to conversations"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 text-[#F8FAFC] hover:bg-white/10 md:hidden"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (activePartnerStory !== 'none' && activePartnerUid) {
                      openStoryViewer(activePartnerUid);
                    } else if (activePartnerUid) {
                      onViewCreator(activePartnerUid);
                    }
                  }}
                  aria-label={activePartnerStory !== 'none' ? 'View story' : 'View profile'}
                  className="relative shrink-0"
                >
                  <Avatar
                    src={activePartner?.avatarUrl}
                    name={activePartner?.displayName || 'Creator'}
                    size="sm"
                    storyRing={activePartnerStory}
                  />
                  {activePartnerOnline && (
                    <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#12221B] bg-[#10B981]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => activePartnerUid && onViewCreator(activePartnerUid)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-[#F8FAFC] hover:underline">
                      {activePartner?.displayName || 'Creator'}
                    </span>
                    {activePartner?.isVerified && (
                      <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                    )}
                    {activePartner?.activeTier && (
                      <TierBadge tier={activePartner.activeTier} size="xs" interactive={false} />
                    )}
                  </div>
                  <p className="truncate text-[11px] text-[#94A3B8]">
                    {isActiveBlocked ? (
                      <span className="text-rose-400">Blocked</span>
                    ) : partnerTyping ? (
                      <span className="font-semibold text-[#10B981]">Typing...</span>
                    ) : activeStatusLabel ? (
                      <span className={activePartnerOnline ? 'text-[#10B981]' : 'text-[#94A3B8]'}>
                        {activeStatusLabel}
                      </span>
                    ) : (
                      `@${activePartner?.username || 'veloreels'}`
                    )}
                  </p>
                </button>

                {/* Header Actions */}
                <div className="flex shrink-0 items-center gap-1">
                  {/* Prominent Voice & Video Call Icons (shows honest LiveKit notice if unconfigured) */}
                  {!isActiveBlocked && !isActiveIncomingReq && activePartner && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleStartCall('voice')}
                        aria-label="Start voice call"
                        title={liveKitConfigured ? 'Voice call' : 'Voice call (LiveKit setup required)'}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[#10B981] transition-colors hover:bg-[#064E3B] hover:text-[#34D399]"
                      >
                        <Phone className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStartCall('video')}
                        aria-label="Start video call"
                        title={liveKitConfigured ? 'Video call' : 'Video call (LiveKit setup required)'}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[#10B981] transition-colors hover:bg-[#064E3B] hover:text-[#34D399]"
                      >
                        <Video className="h-4 w-4" />
                      </button>
                    </>
                  )}

                  {/* Quick options menu */}
                  <div className="relative" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setHeaderMenuOpen((o) => !o)}
                      aria-label="Conversation options"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>

                    {headerMenuOpen && (
                      <div className="animate-modal-pop absolute right-0 top-10 z-40 w-48 overflow-hidden rounded-xl border border-[#10B981]/25 bg-[#12221B] py-1 text-xs shadow-2xl">
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            if (activePartnerUid) onViewCreator(activePartnerUid);
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
                        >
                          <User className="h-3.5 w-3.5 text-[#10B981]" /> View Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            void updateChatSettings(profile.uid, selectedConv.id, {
                              pinned: !activeSettings?.pinned,
                            });
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
                        >
                          {activeSettings?.pinned ? (
                            <PinOff className="h-3.5 w-3.5 text-[#D4AF37]" />
                          ) : (
                            <Pin className="h-3.5 w-3.5 text-[#D4AF37]" />
                          )}
                          {activeSettings?.pinned ? 'Unpin chat' : 'Pin chat'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            void updateChatSettings(profile.uid, selectedConv.id, {
                              muted: !activeSettings?.muted,
                            });
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
                        >
                          {activeSettings?.muted ? (
                            <Bell className="h-3.5 w-3.5 text-[#94A3B8]" />
                          ) : (
                            <BellOff className="h-3.5 w-3.5 text-[#94A3B8]" />
                          )}
                          {activeSettings?.muted ? 'Unmute alerts' : 'Mute alerts'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            void markConversationUnreadForMe(profile.uid, selectedConv.id);
                            setSelectedConvId(null);
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
                        >
                          <Mail className="h-3.5 w-3.5 text-[#60A5FA]" /> Mark as unread
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            void updateChatSettings(profile.uid, selectedConv.id, {
                              archived: !activeSettings?.archived,
                            });
                            showToast(
                              activeSettings?.archived ? 'Moved to Inbox' : 'Archived chat',
                              'info'
                            );
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
                        >
                          {activeSettings?.archived ? (
                            <ArchiveRestore className="h-3.5 w-3.5 text-[#10B981]" />
                          ) : (
                            <Archive className="h-3.5 w-3.5 text-[#94A3B8]" />
                          )}
                          {activeSettings?.archived ? 'Unarchive' : 'Archive chat'}
                        </button>
                        <div className="my-1 border-t border-white/10" />
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            handleToggleBlock();
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-rose-400 hover:bg-rose-500/10"
                        >
                          <Ban className="h-3.5 w-3.5" /> {isActiveBlocked ? 'Unblock' : 'Block'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Toggle Info Panel (Desktop collapses 3rd col; Tablet/Mobile opens drawer) */}
                  <button
                    type="button"
                    onClick={() => {
                      if (window.innerWidth >= 1280) {
                        setInfoOpenDesktop((o) => !o);
                      } else {
                        setInfoDrawerOpen(true);
                      }
                    }}
                    aria-label="Toggle chat details"
                    title="Chat details"
                    className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                      infoOpenDesktop
                        ? 'bg-[#064E3B] text-[#10B981]'
                        : 'text-[#94A3B8] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Info className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Pinned Message Banner */}
              {pinnedMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => jumpToMessage(pinnedMessages[pinnedMessages.length - 1].id)}
                  className="flex shrink-0 items-center gap-2 border-b border-[#D4AF37]/25 bg-[#064E3B]/40 px-4 py-2 text-left text-xs hover:bg-[#064E3B]/60"
                >
                  <Pin className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
                  <span className="truncate font-medium text-[#F8FAFC]">
                    <strong className="text-[#D4AF37]">Pinned:</strong>{' '}
                    {pinnedMessages[pinnedMessages.length - 1].body}
                  </span>
                </button>
              )}

              {/* Incoming Message Request Banner */}
              {isActiveIncomingReq && (
                <div className="shrink-0 border-b border-[#D4AF37]/30 bg-[#12221B] px-4 py-3 text-center">
                  <p className="text-xs font-semibold text-[#F8FAFC]">
                    Message request from @{activePartner?.username || 'user'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                    They won’t know you’ve seen this message until you accept.
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRequestAction('accept')}
                      className="rounded-xl bg-[#10B981] px-4 py-1.5 text-xs font-bold text-[#022C22] hover:bg-[#34D399]"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRequestAction('ignore')}
                      className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:bg-white/10"
                    >
                      Ignore
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: 'Delete message request?',
                          description:
                            'This request will be removed from your list without notifying the sender.',
                          confirmLabel: 'Delete',
                          tone: 'danger',
                          action: () => handleRequestAction('decline'),
                        })
                      }
                      className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/20"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleBlock}
                      className="rounded-xl border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/10"
                    >
                      Block
                    </button>
                    {activePartnerUid && (
                      <button
                        type="button"
                        onClick={() =>
                          setReportTarget({
                            type: 'user',
                            id: activePartnerUid,
                            label: `@${activePartner?.username || 'user'}`,
                          })
                        }
                        className="rounded-xl border border-amber-400/40 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/10"
                      >
                        Report
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Message Thread */}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-3.5 sm:px-4">
                {messagesLoading ? (
                  <div className="space-y-3">
                    <div className="h-10 w-44 animate-pulse rounded-2xl bg-white/5" />
                    <div className="ml-auto h-10 w-52 animate-pulse rounded-2xl bg-[#064E3B]/40" />
                  </div>
                ) : visibleMessages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center py-12 text-center">
                    <Avatar
                      src={activePartner?.avatarUrl}
                      name={activePartner?.displayName || 'Creator'}
                      size="lg"
                    />
                    <p className="mt-3 text-sm font-bold text-[#F8FAFC]">
                      {activePartner?.displayName || 'Creator'}
                    </p>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      @{activePartner?.username || 'veloreels'}
                    </p>
                    <p className="mt-2 max-w-xs text-xs text-[#94A3B8]">
                      Say hello to start your private conversation.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {visibleMessages.map((msg) => {
                      const isMine = msg.senderUid === profile.uid;
                      const isDeleted = Boolean(msg.deletedForAll);
                      const isEditing = editingMsgId === msg.id;
                      const isHighlighted = highlightedMsgId === msg.id;
                      const reactionEntries = Object.entries(msg.reactions || {}) as Array<
                        [string, ReactionType]
                      >;

                      // Legacy voice message detection
                      const voiceMatch = !msg.audioUrl
                        ? msg.body.match(/^Voice message \((\d+s)\) ((?:\/api\/media\/|https:\/\/)\S+)$/)
                        : null;
                      const audioSrc = msg.audioUrl || voiceMatch?.[2] || '';
                      const isSafeAudio = Boolean(audioSrc && isSafeHttpOrMediaUrl(audioSrc));
                      const durationLabel = msg.audioDurationSec
                        ? `${msg.audioDurationSec}s`
                        : voiceMatch?.[1] || '';

                      return (
                        <div
                          id={`msg-${msg.id}`}
                          key={msg.id}
                          className={`group flex items-end gap-1.5 transition-colors duration-300 ${
                            isMine ? 'justify-end' : 'justify-start'
                          } ${isHighlighted ? 'rounded-2xl bg-[#D4AF37]/15 p-1' : ''}`}
                        >
                          {!isMine && (
                            <button
                              type="button"
                              onClick={() => onViewCreator(msg.senderUid)}
                              className="shrink-0"
                              aria-label="View sender profile"
                            >
                              <Avatar
                                src={activePartner?.avatarUrl}
                                name={activePartner?.displayName || 'Creator'}
                                size="sm"
                                className="h-7 w-7"
                              />
                            </button>
                          )}

                          {/* Actions Menu (Mine: left side) */}
                          {isMine && !isEditing && (
                            <div
                              className="relative flex shrink-0 items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {!isDeleted && (
                                <button
                                  type="button"
                                  aria-label="React to message"
                                  onClick={() => {
                                    setActiveMsgMenuId(null);
                                    setReactPickerMsgId((id) => (id === msg.id ? null : msg.id));
                                  }}
                                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
                                >
                                  <Smile className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label="Message options"
                                onClick={() => {
                                  setReactPickerMsgId(null);
                                  setActiveMsgMenuId((id) => (id === msg.id ? null : msg.id));
                                }}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </button>

                              {reactPickerMsgId === msg.id && (
                                <div className="animate-modal-pop absolute bottom-full right-0 z-30 mb-1 flex max-w-[calc(100vw-2rem)] items-center gap-0.5 rounded-full border border-[#10B981]/30 bg-[#12221B] px-1.5 py-1 shadow-2xl">
                                  {REACTIONS.map((r) => (
                                    <button
                                      key={r.type}
                                      type="button"
                                      onClick={() => {
                                        setReactPickerMsgId(null);
                                        void setMessageReaction(selectedConv.id, msg.id, profile.uid, r.type, msg.reactions);
                                      }}
                                      className="flex h-7 w-7 items-center justify-center rounded-full text-sm transition-transform hover:scale-125"
                                    >
                                      {r.emoji}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {activeMsgMenuId === msg.id && (
                                <MessageActionMenu
                                  align="right"
                                  isMine
                                  isDeleted={isDeleted}
                                  pinned={Boolean(msg.pinned)}
                                  onReply={() => {
                                    setReplyTo(msg);
                                    setActiveMsgMenuId(null);
                                  }}
                                  onCopy={() => {
                                    void navigator.clipboard?.writeText(msg.body);
                                    showToast('Copied message', 'info');
                                    setActiveMsgMenuId(null);
                                  }}
                                  onPin={() => {
                                    void togglePinMessage(selectedConv.id, msg.id, !msg.pinned);
                                    setActiveMsgMenuId(null);
                                  }}
                                  onForward={() => {
                                    setForwardTargetMsg(msg);
                                    setActiveMsgMenuId(null);
                                  }}
                                  onEdit={() => {
                                    setEditingMsgId(msg.id);
                                    setEditingBody(msg.body);
                                    setActiveMsgMenuId(null);
                                  }}
                                  onDeleteMe={() => {
                                    setActiveMsgMenuId(null);
                                    void deleteMessageForMe(selectedConv.id, msg.id, profile.uid, msg.deletedForUids);
                                  }}
                                  onDeleteAll={() => {
                                    setActiveMsgMenuId(null);
                                    setConfirmState({
                                      title: 'Delete for everyone?',
                                      description: 'This message will be replaced with “Message deleted” for both participants.',
                                      confirmLabel: 'Delete for all',
                                      tone: 'danger',
                                      action: async () => {
                                        await deleteMessageForEveryone(selectedConv.id, msg.id);
                                      },
                                    });
                                  }}
                                />
                              )}
                            </div>
                          )}

                          {/* Bubble */}
                          <div className={`flex min-w-0 max-w-[78%] flex-col sm:max-w-[70%] ${isMine ? 'items-end' : 'items-start'}`}>
                            <div
                              className={`w-full rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-xs ${
                                isDeleted
                                  ? 'border border-dashed border-white/15 bg-white/5 italic text-[#94A3B8]'
                                  : isMine
                                  ? 'rounded-br-md bg-[#064E3B] text-[#F8FAFC] ring-1 ring-[#10B981]/25'
                                  : 'rounded-bl-md border border-white/10 bg-[#12221B] text-[#F8FAFC]'
                              }`}
                            >
                              {isEditing ? (
                                <div className="space-y-2">
                                  <input
                                    type="text"
                                    value={editingBody}
                                    maxLength={1000}
                                    onChange={(e) => setEditingBody(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        void editDirectMessage(selectedConv.id, msg.id, editingBody.trim()).then(() => {
                                          setEditingMsgId(null);
                                          setEditingBody('');
                                        });
                                      }
                                    }}
                                    autoFocus
                                    className="w-full rounded-lg border border-[#10B981]/50 bg-[#0B1411] px-2.5 py-1.5 text-xs text-white focus:outline-none"
                                  />
                                  <div className="flex justify-end gap-1.5 text-[11px]">
                                    <button type="button" onClick={() => setEditingMsgId(null)} className="px-2 py-0.5 text-[#94A3B8]">
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void editDirectMessage(selectedConv.id, msg.id, editingBody.trim()).then(() => {
                                          setEditingMsgId(null);
                                          setEditingBody('');
                                        });
                                      }}
                                      className="rounded bg-[#D4AF37] px-2.5 py-0.5 font-bold text-[#022C22]"
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              ) : isDeleted ? (
                                <p className="text-xs">This message was deleted</p>
                              ) : (
                                <div className="space-y-1.5">
                                  {msg.forwardedFromUid && (
                                    <p className="flex items-center gap-1 text-[10px] italic text-[#94A3B8]">
                                      <Forward className="h-3 w-3" /> Forwarded
                                    </p>
                                  )}

                                  {msg.replyToText && (
                                    <div className="rounded-lg border-l-2 border-[#10B981] bg-[#0B1411]/60 px-2.5 py-1 text-[11px] text-[#94A3B8]">
                                      <p className="line-clamp-2 [overflow-wrap:anywhere]">{msg.replyToText}</p>
                                    </div>
                                  )}

                                  {msg.attachmentUrl && isSafeHttpOrMediaUrl(msg.attachmentUrl) && (
                                    <div>
                                      {msg.attachmentType === 'image' ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const gallery: LightboxItem[] = visibleMessages
                                              .filter(
                                                (m) =>
                                                  !m.deletedForAll &&
                                                  m.attachmentUrl &&
                                                  isSafeHttpOrMediaUrl(m.attachmentUrl) &&
                                                  (m.attachmentType === 'image' || m.attachmentType === 'video')
                                              )
                                              .map((m) => ({
                                                url: m.attachmentUrl!,
                                                type: m.attachmentType as 'image' | 'video',
                                                name: m.attachmentName,
                                                caption:
                                                  m.body && !/^Sent (an image|a video)$/i.test(m.body)
                                                    ? m.body
                                                    : undefined,
                                              }));
                                            const idx = Math.max(
                                              0,
                                              gallery.findIndex((g) => g.url === msg.attachmentUrl)
                                            );
                                            setLightboxState({ items: gallery, index: idx });
                                          }}
                                          className="group relative block w-full overflow-hidden rounded-xl text-left"
                                          aria-label="View full screen image"
                                        >
                                          <img
                                            src={msg.attachmentUrl}
                                            alt={msg.attachmentName || 'Shared image'}
                                            loading="lazy"
                                            className="max-h-64 w-full rounded-xl object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                                          />
                                          <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white opacity-0 transition-opacity group-hover:opacity-100">
                                            <Maximize2 className="h-3.5 w-3.5" />
                                          </span>
                                        </button>
                                      ) : msg.attachmentType === 'video' ? (
                                        <div className="overflow-hidden rounded-xl bg-black">
                                          <video
                                            src={msg.attachmentUrl}
                                            poster={
                                              msg.thumbnailUrl && isSafeHttpOrMediaUrl(msg.thumbnailUrl)
                                                ? msg.thumbnailUrl
                                                : undefined
                                            }
                                            controls
                                            playsInline
                                            preload="metadata"
                                            className="max-h-64 w-full bg-black"
                                          />
                                          <div className="flex items-center justify-between gap-2 bg-[#0B1411]/90 px-2.5 py-1.5 text-[10px] text-[#94A3B8]">
                                            <span className="truncate">
                                              {msg.attachmentName || 'Video'}
                                              {msg.videoDurationSec ? ` · ${msg.videoDurationSec}s` : ''}
                                              {msg.attachmentSize ? ` · ${formatFileSize(msg.attachmentSize)}` : ''}
                                            </span>
                                            <div className="flex shrink-0 items-center gap-2">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setLightboxState({
                                                    items: [
                                                      {
                                                        url: msg.attachmentUrl!,
                                                        type: 'video',
                                                        name: msg.attachmentName,
                                                      },
                                                    ],
                                                    index: 0,
                                                  })
                                                }
                                                className="text-[#10B981] hover:underline"
                                              >
                                                Expand
                                              </button>
                                              <a
                                                href={buildDownloadUrl(msg.attachmentUrl)}
                                                download={msg.attachmentName || undefined}
                                                className="inline-flex items-center gap-0.5 text-[#D4AF37] hover:underline"
                                              >
                                                <Download className="h-3 w-3" /> Save
                                              </a>
                                            </div>
                                          </div>
                                        </div>
                                      ) : msg.attachmentType === 'file' ? (
                                        <a
                                          href={buildDownloadUrl(msg.attachmentUrl)}
                                          download={msg.attachmentName || undefined}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#0B1411]/80 px-3 py-2.5 text-xs text-[#F8FAFC] transition-colors hover:border-[#10B981]/50"
                                        >
                                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2563EB]/20 font-mono text-[9px] font-bold uppercase text-[#60A5FA]">
                                            {(msg.attachmentName || 'DOC').split('.').pop()?.slice(0, 4) || 'DOC'}
                                          </span>
                                          <div className="min-w-0 flex-1">
                                            <p className="truncate font-semibold text-[#F8FAFC]">
                                              {msg.attachmentName || 'Document'}
                                            </p>
                                            <p className="flex items-center gap-1 text-[10px] text-[#94A3B8]">
                                              <FileText className="h-3 w-3" />
                                              {msg.attachmentSize ? formatFileSize(msg.attachmentSize) : 'Download file'}
                                            </p>
                                          </div>
                                          <Download className="h-4 w-4 shrink-0 text-[#10B981]" />
                                        </a>
                                      ) : null}
                                    </div>
                                  )}

                                  {isSafeAudio ? (
                                    <VoiceMessagePlayer
                                      src={audioSrc}
                                      durationSec={msg.audioDurationSec || Number.parseInt(durationLabel, 10) || 0}
                                      isMine={isMine}
                                    />
                                  ) : msg.attachmentUrl && /^Sent (an image|a video|file: )/i.test(msg.body) ? null : (
                                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{msg.body}</p>
                                  )}
                                </div>
                              )}

                              {!isEditing && (
                                <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#94A3B8]">
                                  {msg.pinned && !isDeleted && <Pin className="h-2.5 w-2.5 text-[#D4AF37]" />}
                                  {msg.edited && !isDeleted && <span>Edited ·</span>}
                                  <span>{formatTimestamp(msg.createdAt)}</span>
                                  {isMine && !isDeleted &&
                                    (msg.status === 'read' && !isActiveOutgoingPending ? (
                                      <CheckCheck className="h-3.5 w-3.5 text-[#2563EB]" aria-label="Read" />
                                    ) : (
                                      <Check className="h-3.5 w-3.5 text-[#94A3B8]" aria-label="Sent" />
                                    ))}
                                </div>
                              )}
                            </div>

                            {/* Reactions */}
                            {reactionEntries.length > 0 && !isDeleted && (
                              <div className="mt-0.5 flex flex-wrap gap-1 px-1">
                                {Array.from(new Set(reactionEntries.map(([, r]) => r))).map((rType) => {
                                  const meta = REACTIONS.find((x) => x.type === rType);
                                  const count = reactionEntries.filter(([, r]) => r === rType).length;
                                  const mine = msg.reactions?.[profile.uid] === rType;
                                  if (!meta) return null;
                                  return (
                                    <button
                                      key={rType}
                                      type="button"
                                      onClick={() =>
                                        void setMessageReaction(selectedConv.id, msg.id, profile.uid, rType, msg.reactions)
                                      }
                                      className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[11px] ${
                                        mine
                                          ? 'border-[#10B981]/60 bg-[#064E3B] text-white'
                                          : 'border-white/15 bg-[#12221B] text-[#F8FAFC]'
                                      }`}
                                    >
                                      <span>{meta.emoji}</span>
                                      {count > 1 && <span className="font-mono text-[10px]">{count}</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* Actions Menu (Incoming: right side) */}
                          {!isMine && (
                            <div
                              className="relative flex shrink-0 items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {!isDeleted && (
                                <button
                                  type="button"
                                  aria-label="React to message"
                                  onClick={() => {
                                    setActiveMsgMenuId(null);
                                    setReactPickerMsgId((id) => (id === msg.id ? null : msg.id));
                                  }}
                                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
                                >
                                  <Smile className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label="Message options"
                                onClick={() => {
                                  setReactPickerMsgId(null);
                                  setActiveMsgMenuId((id) => (id === msg.id ? null : msg.id));
                                }}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </button>

                              {reactPickerMsgId === msg.id && (
                                <div className="animate-modal-pop absolute bottom-full left-0 z-30 mb-1 flex max-w-[calc(100vw-2rem)] items-center gap-0.5 rounded-full border border-[#10B981]/30 bg-[#12221B] px-1.5 py-1 shadow-2xl">
                                  {REACTIONS.map((r) => (
                                    <button
                                      key={r.type}
                                      type="button"
                                      onClick={() => {
                                        setReactPickerMsgId(null);
                                        void setMessageReaction(selectedConv.id, msg.id, profile.uid, r.type, msg.reactions);
                                      }}
                                      className="flex h-7 w-7 items-center justify-center rounded-full text-sm transition-transform hover:scale-125"
                                    >
                                      {r.emoji}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {activeMsgMenuId === msg.id && (
                                <MessageActionMenu
                                  align="left"
                                  isMine={false}
                                  isDeleted={isDeleted}
                                  pinned={Boolean(msg.pinned)}
                                  onReply={() => {
                                    setReplyTo(msg);
                                    setActiveMsgMenuId(null);
                                  }}
                                  onCopy={() => {
                                    void navigator.clipboard?.writeText(msg.body);
                                    showToast('Copied message', 'info');
                                    setActiveMsgMenuId(null);
                                  }}
                                  onPin={() => {
                                    void togglePinMessage(selectedConv.id, msg.id, !msg.pinned);
                                    setActiveMsgMenuId(null);
                                  }}
                                  onForward={() => {
                                    setForwardTargetMsg(msg);
                                    setActiveMsgMenuId(null);
                                  }}
                                  onReport={() => {
                                    setReportTarget({
                                      type: 'message',
                                      id: msg.senderUid,
                                      label: `message from @${activePartner?.username || 'user'}`,
                                    });
                                    setActiveMsgMenuId(null);
                                  }}
                                  onDeleteMe={() => {
                                    setActiveMsgMenuId(null);
                                    void deleteMessageForMe(selectedConv.id, msg.id, profile.uid, msg.deletedForUids);
                                  }}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Typing Indicator Bubble */}
                    {partnerTyping && (
                      <div className="flex items-center gap-2 py-1">
                        <Avatar src={activePartner?.avatarUrl} name={activePartner?.displayName || 'Creator'} size="sm" className="h-6 w-6" />
                        <div className="flex items-center gap-1 rounded-2xl rounded-bl-sm border border-white/10 bg-[#12221B] px-3 py-2">
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#10B981] [animation-delay:0ms]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#10B981] [animation-delay:150ms]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#10B981] [animation-delay:300ms]" />
                        </div>
                      </div>
                    )}

                    <div ref={threadEndRef} />
                  </div>
                )}
              </div>

              {/* Composer */}
              <MessengerComposer
                draft={draft}
                onDraftChange={handleDraftChange}
                sending={sending}
                disabled={isActiveBlocked || isActiveIncomingReq}
                disabledReason={
                  isActiveBlocked
                    ? 'You blocked this user. Unblock them to continue messaging.'
                    : isActiveIncomingReq
                    ? 'Accept this message request above to start replying.'
                    : undefined
                }
                replyTo={replyTo}
                onCancelReply={() => setReplyTo(null)}
                onSend={handleSend}
                onVoiceUploaded={handleVoiceUploaded}
                onToast={(m, t) => showToast(m, t)}
              />
            </>
          )}
        </section>

        {/* ================================================================= */}
        {/* RIGHT SIDEBAR (Desktop 3rd Column)                                */}
        {/* ================================================================= */}
        {selectedConv && activePartner && infoOpenDesktop && (
          <aside className="hidden h-full min-h-0 min-w-0 overflow-hidden border-l border-white/10 xl:block">
            <MessengerInfoSidebar
              myUid={profile.uid}
              partner={activePartner}
              presence={activePresence}
              messages={visibleMessages}
              callHistory={callHistory}
              settings={activeSettings}
              isBlocked={isActiveBlocked}
              onClose={() => setInfoOpenDesktop(false)}
              onViewProfile={onViewCreator}
              onTogglePin={() =>
                void updateChatSettings(profile.uid, selectedConv.id, { pinned: !activeSettings?.pinned })
              }
              onToggleArchive={() =>
                void updateChatSettings(profile.uid, selectedConv.id, { archived: !activeSettings?.archived })
              }
              onToggleMute={() =>
                void updateChatSettings(profile.uid, selectedConv.id, { muted: !activeSettings?.muted })
              }
              onClearHistory={() =>
                setConfirmState({
                  title: 'Clear chat history for you?',
                  description: 'Older messages will be hidden on your device only. The other person keeps their history.',
                  confirmLabel: 'Clear chat',
                  tone: 'gold',
                  action: async () => {
                    await clearChatHistoryForMe(profile.uid, selectedConv.id);
                    showToast('Chat history cleared for you', 'info');
                  },
                })
              }
              onDeleteConversation={() =>
                setConfirmState({
                  title: 'Delete conversation from your inbox?',
                  description: 'This removes the chat from your inbox only. The other participant keeps their messages.',
                  confirmLabel: 'Delete chat',
                  tone: 'danger',
                  action: async () => {
                    await deleteConversationForMe(profile.uid, selectedConv.id);
                    setSelectedConvId(null);
                    showToast('Conversation removed from your inbox', 'info');
                  },
                })
              }
              onToggleBlock={handleToggleBlock}
              onReport={() =>
                setReportTarget({
                  type: 'user',
                  id: activePartner.uid,
                  label: `@${activePartner.username}`,
                })
              }
              onJumpToMessage={jumpToMessage}
            />
          </aside>
        )}
      </div>

      {/* Tablet / Mobile Slide-over Info Drawer / Bottom Sheet */}
      {selectedConv && activePartner && infoDrawerOpen && (
        <div
          className="fixed inset-0 z-[110] flex items-end justify-center bg-black/60 backdrop-blur-xs md:items-stretch md:justify-end xl:hidden"
          onClick={() => setInfoDrawerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up h-[84dvh] w-full overflow-hidden rounded-t-2xl border border-[#10B981]/25 bg-[#12221B] md:h-full md:w-[320px] md:rounded-none md:border-l"
          >
            <MessengerInfoSidebar
              myUid={profile.uid}
              partner={activePartner}
              presence={activePresence}
              messages={visibleMessages}
              callHistory={callHistory}
              settings={activeSettings}
              isBlocked={isActiveBlocked}
              onClose={() => setInfoDrawerOpen(false)}
              onViewProfile={(uid) => {
                setInfoDrawerOpen(false);
                onViewCreator(uid);
              }}
              onTogglePin={() =>
                void updateChatSettings(profile.uid, selectedConv.id, { pinned: !activeSettings?.pinned })
              }
              onToggleArchive={() =>
                void updateChatSettings(profile.uid, selectedConv.id, { archived: !activeSettings?.archived })
              }
              onToggleMute={() =>
                void updateChatSettings(profile.uid, selectedConv.id, { muted: !activeSettings?.muted })
              }
              onClearHistory={() =>
                setConfirmState({
                  title: 'Clear chat history for you?',
                  description: 'Older messages will be hidden on your device only.',
                  confirmLabel: 'Clear chat',
                  tone: 'gold',
                  action: async () => {
                    await clearChatHistoryForMe(profile.uid, selectedConv.id);
                    showToast('Chat history cleared', 'info');
                  },
                })
              }
              onDeleteConversation={() =>
                setConfirmState({
                  title: 'Delete conversation?',
                  description: 'Removes this chat from your inbox only.',
                  confirmLabel: 'Delete chat',
                  tone: 'danger',
                  action: async () => {
                    await deleteConversationForMe(profile.uid, selectedConv.id);
                    setInfoDrawerOpen(false);
                    setSelectedConvId(null);
                    showToast('Conversation removed', 'info');
                  },
                })
              }
              onToggleBlock={handleToggleBlock}
              onReport={() =>
                setReportTarget({
                  type: 'user',
                  id: activePartner.uid,
                  label: `@${activePartner.username}`,
                })
              }
              onJumpToMessage={jumpToMessage}
            />
          </div>
        </div>
      )}

      {/* Modals */}
      <MessengerNewChatModal
        open={newChatOpen}
        myUid={profile.uid}
        blockedIds={blockedIds}
        presenceMap={presenceMap}
        onSelectUser={(u) => void handleStartChat(u)}
        onClose={() => setNewChatOpen(false)}
      />

      <MessengerBlockedModal
        open={blockedModalOpen}
        myUid={profile.uid}
        onClose={() => setBlockedModalOpen(false)}
        onUnblocked={(uid) =>
          setBlockedIds((prev) => {
            const next = new Set(prev);
            next.delete(uid);
            return next;
          })
        }
        onToast={(m, t) => showToast(m, t)}
      />

      <MessengerForwardModal
        open={Boolean(forwardTargetMsg)}
        myUid={profile.uid}
        blockedIds={blockedIds}
        message={forwardTargetMsg}
        onForward={async (target, msg) => {
          await forwardMessageToUser({ sender: profile, targetUid: target.uid, originalMsg: msg });
          showToast(`Forwarded to @${target.username}`, 'success');
        }}
        onClose={() => setForwardTargetMsg(null)}
      />

      <MessengerReportModal
        open={Boolean(reportTarget)}
        reporterUid={profile.uid}
        targetType={reportTarget?.type || 'user'}
        targetId={reportTarget?.id || ''}
        targetLabel={reportTarget?.label || 'user'}
        onClose={() => setReportTarget(null)}
        onSubmitted={() => showToast('Report submitted to VeloReels safety team.', 'success')}
      />

      <MessengerConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        tone={confirmState?.tone || 'danger'}
        busy={confirmBusy}
        onConfirm={handleConfirmExecute}
        onClose={() => setConfirmState(null)}
      />

      {/* Full-Screen Media Lightbox */}
      {lightboxState && (
        <MediaLightboxModal
          items={lightboxState.items}
          index={lightboxState.index}
          onChangeIndex={(nextIdx) =>
            setLightboxState((prev) => (prev ? { ...prev, index: nextIdx } : null))
          }
          onClose={() => setLightboxState(null)}
        />
      )}

      {/* Active Outgoing LiveKit Call */}
      {activeCall && profile && (
        <LiveCallModal
          call={activeCall}
          myProfile={profile}
          role="caller"
          onClose={() => setActiveCall(null)}
          onToast={(m, t) => showToast(m, t)}
        />
      )}

      {/* Honest LiveKit Configuration Required Notice (no fake calls) */}
      {liveKitNoticeOpen && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Calling setup required"
          onClick={() => setLiveKitNoticeOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-pop w-full max-w-md rounded-3xl border border-[#D4AF37]/40 bg-[#12221B] p-6 text-center text-[#F8FAFC] shadow-2xl"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#D4AF37]/15 text-[#D4AF37]">
              <Phone className="h-5 w-5" />
            </div>
            <h3 className="mt-3 font-display text-base font-bold text-[#F8FAFC]">
              Real-Time Calling Needs LiveKit Setup
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
              {liveKitNote ||
                'Voice and video calling cannot connect yet because LiveKit server credentials are not configured on the server.'}
            </p>
            <p className="mt-3 rounded-xl border border-white/10 bg-[#0B1411] px-3 py-2 font-mono text-[11px] text-[#10B981]">
              LIVEKIT_URL · LIVEKIT_API_KEY · LIVEKIT_API_SECRET
            </p>
            <button
              type="button"
              onClick={() => setLiveKitNoticeOpen(false)}
              className="mt-5 inline-flex items-center justify-center rounded-full bg-[#10B981] px-6 py-2.5 text-xs font-bold text-[#022C22] hover:bg-[#34D399]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface MessageActionMenuProps {
  align: 'left' | 'right';
  isMine: boolean;
  isDeleted: boolean;
  pinned: boolean;
  onReply: () => void;
  onCopy: () => void;
  onPin: () => void;
  onForward: () => void;
  onEdit?: () => void;
  onReport?: () => void;
  onDeleteMe: () => void;
  onDeleteAll?: () => void;
}

function MessageActionMenu({
  align,
  isMine,
  isDeleted,
  pinned,
  onReply,
  onCopy,
  onPin,
  onForward,
  onEdit,
  onReport,
  onDeleteMe,
  onDeleteAll,
}: MessageActionMenuProps) {
  return (
    <div
      className={`animate-modal-pop absolute bottom-full z-30 mb-1 w-44 overflow-hidden rounded-xl border border-[#10B981]/25 bg-[#12221B] py-1 text-xs shadow-2xl ${
        align === 'right' ? 'right-0' : 'left-0'
      }`}
    >
      {!isDeleted && (
        <>
          <button
            type="button"
            onClick={onReply}
            className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
          >
            <Reply className="h-3.5 w-3.5 text-[#10B981]" /> Reply
          </button>
          <button
            type="button"
            onClick={onCopy}
            className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
          >
            <Copy className="h-3.5 w-3.5 text-[#94A3B8]" /> Copy text
          </button>
          <button
            type="button"
            onClick={onPin}
            className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
          >
            <Pin className="h-3.5 w-3.5 text-[#D4AF37]" /> {pinned ? 'Unpin' : 'Pin message'}
          </button>
          <button
            type="button"
            onClick={onForward}
            className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
          >
            <Forward className="h-3.5 w-3.5 text-[#60A5FA]" /> Forward
          </button>
          {isMine && onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="flex w-full items-center gap-2 px-3 py-2 text-[#F8FAFC] hover:bg-white/10"
            >
              <Edit3 className="h-3.5 w-3.5 text-[#D4AF37]" /> Edit
            </button>
          )}
          {!isMine && onReport && (
            <button
              type="button"
              onClick={onReport}
              className="flex w-full items-center gap-2 px-3 py-2 text-amber-300 hover:bg-amber-500/10"
            >
              <Flag className="h-3.5 w-3.5" /> Report
            </button>
          )}
        </>
      )}
      <button
        type="button"
        onClick={onDeleteMe}
        className="flex w-full items-center gap-2 px-3 py-2 text-[#94A3B8] hover:bg-white/10"
      >
        <Trash2 className="h-3.5 w-3.5" /> Delete for me
      </button>
      {isMine && !isDeleted && onDeleteAll && (
        <button
          type="button"
          onClick={onDeleteAll}
          className="flex w-full items-center gap-2 px-3 py-2 text-rose-400 hover:bg-rose-500/10"
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete for everyone
        </button>
      )}
    </div>
  );
}
