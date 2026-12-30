import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  MessageCircle,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  ensureConversation,
  getPublicProfile,
  listPublicCreators,
  markConversationRead,
  sendDirectMessage,
  subscribeConversations,
  subscribeMessages,
} from '../lib/db.ts';
import { formatTimestamp } from '../lib/validation.ts';
import type { Conversation, DirectMessage, PublicProfile } from '../types.ts';
import { Avatar } from './Avatar.tsx';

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

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [convsLoading, setConvsLoading] = useState(true);
  const [profilesMap, setProfilesMap] = useState<Record<string, PublicProfile>>({});
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  // New message modal (search real creators)
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [creators, setCreators] = useState<PublicProfile[]>([]);
  const [creatorSearch, setCreatorSearch] = useState('');
  const [creatorsLoading, setCreatorsLoading] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);

  // Subscribe to real-time conversations for the signed-in user
  useEffect(() => {
    if (!profile?.uid) {
      setConversations([]);
      setConvsLoading(false);
      return;
    }
    setConvsLoading(true);
    const unsub = subscribeConversations(
      profile.uid,
      (list) => {
        setConversations(list);
        setConvsLoading(false);
      },
      () => {
        setConvsLoading(false);
      }
    );
    return () => unsub();
  }, [profile?.uid]);

  // Fetch public profile info for all conversation partners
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
      for (const e of entries) {
        if (e) updates[e[0]] = e[1];
      }
      if (Object.keys(updates).length > 0) {
        setProfilesMap((prev) => ({ ...prev, ...updates }));
      }
    });
    return () => {
      active = false;
    };
  }, [conversations, profile?.uid, profilesMap]);

  // Open conversation directly when arriving from a creator's Profile "Message" button
  useEffect(() => {
    if (!profile?.uid || !initialTargetUid || initialTargetUid === profile.uid) return;
    let active = true;
    void (async () => {
      try {
        const conv = await ensureConversation(profile.uid, initialTargetUid);
        const partner = await getPublicProfile(initialTargetUid).catch(() => null);
        if (!active) return;
        if (partner) {
          setProfilesMap((prev) => ({ ...prev, [partner.uid]: partner }));
        }
        setSelectedConvId(conv.id);
        onClearInitialTarget?.();
      } catch {
        if (active) showToast('Could not open conversation', 'error');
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

  // Subscribe to real-time messages in the selected conversation
  useEffect(() => {
    if (!selectedConvId) {
      setMessages([]);
      return;
    }
    setMessagesLoading(true);
    const unsub = subscribeMessages(
      selectedConvId,
      (list) => {
        setMessages(list);
        setMessagesLoading(false);
      },
      () => {
        setMessagesLoading(false);
      }
    );
    return () => unsub();
  }, [selectedConvId]);

  // Mark incoming messages read when viewing thread
  useEffect(() => {
    if (!profile?.uid || !selectedConv) return;
    const unreadIncomingIds = messages
      .filter((m) => m.recipientUid === profile.uid && m.status === 'sent')
      .map((m) => m.id);
    const isUserA = selectedConv.participantUids[0] === profile.uid;
    const hasUnread = isUserA ? selectedConv.unreadForUidA > 0 : selectedConv.unreadForUidB > 0;
    if (unreadIncomingIds.length > 0 || hasUnread) {
      void markConversationRead(selectedConv, profile.uid, unreadIncomingIds);
    }
  }, [messages, selectedConv, profile?.uid]);

  // Auto-scroll to latest message
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, selectedConvId]);

  // Load real creators when opening New Message picker
  useEffect(() => {
    if (!newChatOpen) return;
    let active = true;
    setCreatorsLoading(true);
    void listPublicCreators(40)
      .then((list) => {
        if (!active) return;
        setCreators(list.filter((c) => c.uid !== profile?.uid));
      })
      .finally(() => {
        if (active) setCreatorsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [newChatOpen, profile?.uid]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (!q) return true;
      const otherUid = c.participantUids.find((u) => u !== profile?.uid) || '';
      const partner = profilesMap[otherUid];
      return (
        (partner?.displayName || '').toLowerCase().includes(q) ||
        (partner?.username || '').toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [conversations, profilesMap, searchQuery, profile?.uid]);

  const filteredCreators = useMemo(() => {
    const q = creatorSearch.trim().toLowerCase();
    if (!q) return creators;
    return creators.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q)
    );
  }, [creators, creatorSearch]);

  const handleStartChat = async (target: PublicProfile) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    try {
      const conv = await ensureConversation(profile.uid, target.uid);
      setProfilesMap((prev) => ({ ...prev, [target.uid]: target }));
      setNewChatOpen(false);
      setCreatorSearch('');
      setSelectedConvId(conv.id);
    } catch {
      showToast('Could not start conversation', 'error');
    }
  };

  const handleSend = async () => {
    if (!profile || !selectedConv || !draft.trim() || sending) return;
    const recipientUid = selectedConv.participantUids.find((u) => u !== profile.uid);
    if (!recipientUid) return;
    const body = draft.trim();
    setSending(true);
    setDraft('');
    try {
      await sendDirectMessage({
        convId: selectedConv.id,
        senderUid: profile.uid,
        recipientUid,
        body,
      });
    } catch {
      setDraft(body);
      showToast('Message could not be sent', 'error');
    } finally {
      setSending(false);
    }
  };

  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="vr-card mx-auto max-w-md px-6 py-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#EAF2ED] text-[#123C32]">
            <MessageCircle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold text-[#123C32]">
            Direct Messages
          </h1>
          <p className="mt-2 text-sm text-[#68756E]">
            Sign in to chat privately with creators and manage your conversations in real time.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="vr-btn-primary mt-6 inline-flex min-h-[42px] items-center justify-center px-6 text-sm"
          >
            Sign in to continue
          </button>
        </div>
      </div>
    );
  }

  const activePartnerUid = selectedConv?.participantUids.find((u) => u !== profile.uid) || '';
  const activePartner = activePartnerUid ? profilesMap[activePartnerUid] : undefined;
  const activePartnerStory = activePartnerUid ? getUserStoryState(activePartnerUid) : 'none';

  return (
    <div className="mx-auto max-w-5xl px-0 py-0 sm:px-4 sm:py-5 lg:px-6">
      <div className="grid min-h-[calc(100dvh-160px)] overflow-hidden bg-white sm:h-[calc(100dvh-175px)] sm:rounded-2xl sm:border sm:border-[#DCE5DF] sm:shadow-[var(--vr-shadow)] md:grid-cols-[320px_1fr]">
        {/* Left Pane: Conversation List */}
        <aside
          className={`flex flex-col border-r border-[#DCE5DF] bg-white ${
            selectedConv ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#DCE5DF] px-4 py-3.5">
            <div>
              <h1 className="font-display text-lg font-bold tracking-tight text-[#123C32]">
                Messages
              </h1>
              <p className="text-[11px] text-[#68756E]">Private conversations</p>
            </div>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              aria-label="New message"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#123C32] text-white transition-colors hover:bg-[#164B3D]"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <div className="border-b border-[#DCE5DF] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68756E]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search conversations..."
                className="w-full rounded-full border border-[#DCE5DF] bg-[#F5F7F5] py-2 pl-10 pr-3.5 text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none focus:ring-2 focus:ring-[#26845F]/15"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {convsLoading ? (
              <div className="space-y-2 p-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-xl bg-[#EAF2ED]" />
                ))}
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EAF2ED] text-[#26845F]">
                  <MessageCircle className="h-5 w-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-[#123C32]">
                  {searchQuery ? 'No matching chats' : 'No messages yet'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#68756E]">
                  {searchQuery
                    ? 'Try searching another creator name or message.'
                    : 'Start a conversation with any creator on VeloReels.'}
                </p>
                {!searchQuery && (
                  <button
                    type="button"
                    onClick={() => setNewChatOpen(true)}
                    className="mt-4 rounded-full bg-[#123C32] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
                  >
                    New message
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-[#EEF2EF]">
                {filteredConversations.map((conv) => {
                  const otherUid = conv.participantUids.find((u) => u !== profile.uid) || '';
                  const partner = profilesMap[otherUid];
                  const isUserA = conv.participantUids[0] === profile.uid;
                  const unreadCount = isUserA ? conv.unreadForUidA : conv.unreadForUidB;
                  const isSelected = conv.id === selectedConvId;
                  const ringState = getUserStoryState(otherUid);

                  return (
                    <li key={conv.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedConvId(conv.id)}
                        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                          isSelected
                            ? 'bg-[#EAF2ED]'
                            : 'hover:bg-[#F5F7F5]'
                        }`}
                      >
                        <Avatar
                          src={partner?.avatarUrl}
                          name={partner?.displayName || 'Creator'}
                          size="md"
                          storyRing={ringState}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p
                              className={`truncate text-sm ${
                                unreadCount > 0
                                  ? 'font-bold text-[#123C32]'
                                  : 'font-semibold text-[#17251F]'
                              }`}
                            >
                              {partner?.displayName || 'Creator'}
                            </p>
                            {conv.lastMessageText && (
                              <span className="shrink-0 text-[10px] text-[#84928B]">
                                {formatTimestamp(conv.lastMessageAt)}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-[#68756E]">
                            @{partner?.username || 'veloreels'}
                          </p>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p
                              className={`truncate text-xs ${
                                unreadCount > 0
                                  ? 'font-semibold text-[#123C32]'
                                  : 'text-[#68756E]'
                              }`}
                            >
                              {conv.lastMessageText
                                ? `${conv.lastMessageSenderUid === profile.uid ? 'You: ' : ''}${conv.lastMessageText}`
                                : 'Say hello'}
                            </p>
                            {unreadCount > 0 && (
                              <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#1769E8] px-1.5 font-mono text-[10px] font-bold text-white">
                                {unreadCount > 9 ? '9+' : unreadCount}
                              </span>
                            )}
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

        {/* Right Pane: Active Conversation */}
        <section
          className={`flex flex-col bg-[#F5F7F5] ${
            selectedConv ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedConv ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-[#123C32] shadow-xs ring-1 ring-[#DCE5DF]">
                <MessageCircle className="h-6 w-6" />
              </span>
              <h2 className="mt-4 font-display text-base font-bold text-[#123C32]">
                Select a conversation
              </h2>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#68756E]">
                Choose an existing chat on the left or start a new private conversation.
              </p>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#123C32] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
              >
                <Plus className="h-3.5 w-3.5" />
                Start a chat
              </button>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="flex items-center gap-3 border-b border-[#DCE5DF] bg-white px-4 py-3">
                <button
                  type="button"
                  onClick={() => setSelectedConvId(null)}
                  aria-label="Back to conversations"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DCE5DF] text-[#123C32] hover:bg-[#EAF2ED] md:hidden"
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
                  className="shrink-0"
                >
                  <Avatar
                    src={activePartner?.avatarUrl}
                    name={activePartner?.displayName || 'Creator'}
                    size="sm"
                    storyRing={activePartnerStory}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => activePartnerUid && onViewCreator(activePartnerUid)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-semibold text-[#123C32] hover:underline">
                    {activePartner?.displayName || 'Creator'}
                  </p>
                  <p className="truncate text-[11px] text-[#68756E]">
                    @{activePartner?.username || 'veloreels'}
                  </p>
                </button>
              </div>

              {/* Message Thread */}
              <div className="flex-1 overflow-y-auto px-4 py-4">
                {messagesLoading ? (
                  <div className="space-y-3">
                    <div className="h-10 w-44 animate-pulse rounded-2xl bg-[#EAF2ED]" />
                    <div className="ml-auto h-10 w-52 animate-pulse rounded-2xl bg-[#DCE5DF]" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center py-12 text-center">
                    <p className="text-sm font-semibold text-[#123C32]">
                      Start chatting with {activePartner?.displayName || 'this creator'}
                    </p>
                    <p className="mt-1 text-xs text-[#68756E]">
                      Messages are private between you two.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {messages.map((msg) => {
                      const isMine = msg.senderUid === profile.uid;
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-xs ${
                              isMine
                                ? 'rounded-br-md bg-[#123C32] text-white'
                                : 'rounded-bl-md border border-[#DCE5DF] bg-white text-[#17251F]'
                            }`}
                          >
                            <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                            <div
                              className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                                isMine ? 'text-[#D8EAE0]/80' : 'text-[#84928B]'
                              }`}
                            >
                              <span>{formatTimestamp(msg.createdAt)}</span>
                              {isMine &&
                                (msg.status === 'read' ? (
                                  <CheckCheck className="h-3 w-3 text-[#78ADFF]" aria-label="Read" />
                                ) : (
                                  <Check className="h-3 w-3" aria-label="Sent" />
                                ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={threadEndRef} />
                  </div>
                )}
              </div>

              {/* Message Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSend();
                }}
                className="flex items-end gap-2 border-t border-[#DCE5DF] bg-white p-3"
              >
                <textarea
                  rows={1}
                  maxLength={1000}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder="Write a message..."
                  className="max-h-28 min-h-[42px] flex-1 resize-none rounded-2xl border border-[#DCE5DF] bg-[#F5F7F5] px-4 py-2.5 text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none focus:ring-2 focus:ring-[#26845F]/15"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  aria-label="Send message"
                  className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#123C32] text-white transition-colors hover:bg-[#164B3D] disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {/* New Message Creator Picker Modal */}
      {newChatOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B1A16]/65 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setNewChatOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="New message"
        >
          <div
            className="animate-view-in flex max-h-[80vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#DCE5DF] bg-white shadow-2xl sm:max-w-md sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#DCE5DF] px-5 py-4">
              <h2 className="text-sm font-semibold text-[#123C32]">New message</h2>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#DCE5DF] text-[#68756E] hover:bg-[#EEF2EF]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="border-b border-[#DCE5DF] p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68756E]" />
                <input
                  type="search"
                  value={creatorSearch}
                  onChange={(e) => setCreatorSearch(e.target.value)}
                  placeholder="Search creators by name or @username..."
                  autoFocus
                  className="w-full rounded-full border border-[#DCE5DF] bg-[#F5F7F5] py-2 pl-10 pr-3.5 text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {creatorsLoading ? (
                <div className="space-y-2 p-4">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-12 animate-pulse rounded-xl bg-[#EAF2ED]" />
                  ))}
                </div>
              ) : filteredCreators.length === 0 ? (
                <p className="px-6 py-12 text-center text-sm text-[#68756E]">
                  No creators found.
                </p>
              ) : (
                <ul className="divide-y divide-[#EEF2EF]">
                  {filteredCreators.map((c) => (
                    <li key={c.uid}>
                      <button
                        type="button"
                        onClick={() => void handleStartChat(c)}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[#EAF2ED]"
                      >
                        <Avatar
                          src={c.avatarUrl}
                          name={c.displayName}
                          size="sm"
                          storyRing={getUserStoryState(c.uid)}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[#123C32]">
                            {c.displayName}
                          </p>
                          <p className="truncate text-xs text-[#68756E]">@{c.username}</p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
