import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { TierCacheProvider, useTierCache } from './contexts/TierCacheContext.tsx';
import { StoriesProvider } from './contexts/StoriesContext.tsx';
import { ToastProvider, useToast } from './contexts/ToastContext.tsx';
import { ThemeProvider } from './contexts/ThemeContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AppShell } from './components/AppShell.tsx';
import { AuthGateModal } from './components/AuthGateModal.tsx';
import { HomeFeedView } from './components/HomeFeedView.tsx';
import { PWAStatusBanners } from './components/PWAOverlays.tsx';
import { CreateMenuModal } from './components/CreateMenuModal.tsx';
import { CreatePostModal } from './components/CreatePostModal.tsx';
import { CreateStoryModal, GlobalStoryViewer } from './components/StoriesBar.tsx';

const ReelsFeedView = lazy(() =>
  import('./components/ReelsFeedView.tsx').then((m) => ({ default: m.ReelsFeedView }))
);
const DiscoverView = lazy(() =>
  import('./components/DiscoverView.tsx').then((m) => ({ default: m.DiscoverView }))
);
const MessagesView = lazy(() =>
  import('./components/MessagesView.tsx').then((m) => ({ default: m.MessagesView }))
);
const CreateStudioView = lazy(() =>
  import('./components/CreateStudioView.tsx').then((m) => ({ default: m.CreateStudioView }))
);
const TasksView = lazy(() =>
  import('./components/TasksView.tsx').then((m) => ({ default: m.TasksView }))
);
const WalletView = lazy(() =>
  import('./components/WalletView.tsx').then((m) => ({ default: m.WalletView }))
);
const ReferralsView = lazy(() =>
  import('./components/ReferralsView.tsx').then((m) => ({ default: m.ReferralsView }))
);
const ProfileView = lazy(() =>
  import('./components/ProfileView.tsx').then((m) => ({ default: m.ProfileView }))
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView.tsx').then((m) => ({ default: m.NotificationsView }))
);
const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView.tsx').then((m) => ({ default: m.AdminDashboardView }))
);
const CommunitiesView = lazy(() =>
  import('./components/CommunitiesView.tsx').then((m) => ({ default: m.CommunitiesView }))
);
const LiveStreamView = lazy(() =>
  import('./components/LiveStreamView.tsx').then((m) => ({ default: m.LiveStreamView }))
);
import { UsernameSetupModal } from './components/UsernameSetupModal.tsx';
import { ModalPortal } from './components/ModalPortal.tsx';
import { Avatar } from './components/Avatar.tsx';
import { TipCreatorModal } from './components/TipCreatorModal.tsx';
import { ShareSheetModal } from './components/ShareSheetModal.tsx';
import { ReferralRewardModal } from './components/ReferralRewardModal.tsx';
import { TierUpgradeModal } from './components/TierUpgradeModal.tsx';
import { LiveCallModal } from './components/messages/LiveCallModal.tsx';
import {
  claimReferralReward,
  getPostById,
  getPublicProfile,
  incrementShareCount,
  resolveUidByUsername,
  subscribeConversations,
  subscribeNotifications,
} from './lib/db.ts';
import { subscribeIncomingCalls } from './lib/callingDb.ts';
import {
  isVideoPost,
  type AppView,
  type CallRecord,
  type CreateLaunchOption,
  type Post,
} from './types.ts';
import { formatTimestamp } from './lib/validation.ts';
import { Coins, Share2, X } from 'lucide-react';

const VIEW_TO_PATH: Record<AppView, string> = {
  feed: '/',
  reels: '/reels',
  messages: '/messages',
  profile: '/profile',
  discover: '/explore',
  wallet: '/rewards',
  tasks: '/tasks',
  referrals: '/referrals',
  communities: '/communities',
  live: '/live',
  notifications: '/notifications',
  create: '/create',
  admin: '/admin',
};

function pathToView(pathname: string): AppView {
  const clean = pathname.replace(/\/+$/, '') || '/';
  switch (clean) {
    case '/reels':
      return 'reels';
    case '/messages':
      return 'messages';
    case '/profile':
      return 'profile';
    case '/explore':
    case '/discover':
      return 'discover';
    case '/rewards':
    case '/wallet':
      return 'wallet';
    case '/tasks':
      return 'tasks';
    case '/referrals':
      return 'referrals';
    case '/communities':
      return 'communities';
    case '/live':
      return 'live';
    case '/notifications':
      return 'notifications';
    case '/create':
      return 'create';
    case '/admin':
      return 'admin';
    case '/':
    default:
      return 'feed';
  }
}

function getInitialRouteState(): {
  view: AppView;
  reelId: string | null;
  postId: string | null;
  chatUid: string | null;
  uid: string | null;
} {
  if (typeof window === 'undefined') {
    return { view: 'feed', reelId: null, postId: null, chatUid: null, uid: null };
  }
  const params = new URLSearchParams(window.location.search);
  const view = pathToView(window.location.pathname);
  return {
    view,
    reelId: params.get('reel') || null,
    postId: params.get('post') || null,
    chatUid: params.get('chat') || null,
    uid: params.get('uid') || null,
  };
}

function VeloReelsApp() {
  const {
    profile,
    isNewAccount,
    dismissNewAccountSetup,
    refreshProfile,
    refreshWallet,
    refreshGamification,
    pendingReferralRewards,
    unseenTierUpgrade,
    dismissUnseenTierUpgrade,
  } = useAuth();
  const { tiers } = useTierCache();
  const { showToast } = useToast();
  const [claimingRef, setClaimingRef] = useState(false);
  const [dismissedRefKeys, setDismissedRefKeys] = useState<Set<string>>(() => new Set());
  const [initialRoute] = useState(getInitialRouteState);
  const [activeView, setActiveView] = useState<AppView>(initialRoute.view);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [viewedCreatorUid, setViewedCreatorUid] = useState<string | null>(initialRoute.uid);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [feedRefreshSignal, setFeedRefreshSignal] = useState(0);
  const [incomingCall, setIncomingCall] = useState<CallRecord | null>(null);
  const dismissedCallIdsRef = useRef<Set<string>>(new Set());

  // Connected navigation & shared post modal state
  const [initialReelId, setInitialReelId] = useState<string | null>(initialRoute.reelId);
  const [sharedPostId, setSharedPostId] = useState<string | null>(initialRoute.postId);
  const [sharedPostState, setSharedPostState] = useState<{
    loading: boolean;
    post: Post | null;
    unavailable: boolean;
  }>({ loading: false, post: null, unavailable: false });
  const [tipSharedPost, setTipSharedPost] = useState<Post | null>(null);
  const [shareModalPost, setShareModalPost] = useState<Post | null>(null);
  const [targetMessageUid, setTargetMessageUid] = useState<string | null>(initialRoute.chatUid);
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [createPostOpen, setCreatePostOpen] = useState(false);
  const [createPostAttachment, setCreatePostAttachment] = useState<'photo' | 'video' | null>(null);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [studioConfig, setStudioConfig] = useState<{
    mode: 'record' | 'upload';
    mediaType: 'reel' | 'photo';
    key: number;
  }>({ mode: 'record', mediaType: 'reel', key: 0 });

  const pushRoute = useCallback((view: AppView, query?: Record<string, string | null>) => {
    const base = VIEW_TO_PATH[view] || '/';
    const params = new URLSearchParams();
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v) params.set(k, v);
      }
    }
    const search = params.toString();
    const targetUrl = search ? `${base}?${search}` : base;
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.pushState({ view }, '', targetUrl);
    }
  }, []);

  // Browser Back / Forward navigation sync
  useEffect(() => {
    const onPopState = () => {
      const next = pathToView(window.location.pathname);
      const params = new URLSearchParams(window.location.search);
      setActiveView(next);
      setInitialReelId(params.get('reel') || null);
      setSharedPostId(params.get('post') || null);
      setTargetMessageUid(params.get('chat') || null);
      if (next !== 'profile') {
        setViewedCreatorUid(null);
      } else {
        const uidParam = params.get('uid');
        const handle = params.get('creator');
        if (uidParam) {
          setViewedCreatorUid(uidParam);
        } else if (handle) {
          void resolveUidByUsername(handle).then((uid) => {
            if (uid) setViewedCreatorUid(uid);
          });
        } else {
          setViewedCreatorUid(null);
        }
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Real-time unread notification count synced with Firestore
  useEffect(() => {
    if (!profile?.uid) {
      setUnreadNotifications(0);
      return;
    }
    const unsub = subscribeNotifications(
      profile.uid,
      (list) => {
        setUnreadNotifications(list.filter((n) => !n.isRead).length);
      },
      () => {
        // non-fatal
      }
    );
    return () => unsub();
  }, [profile?.uid]);

  // Global real-time incoming voice/video call listener across all pages
  useEffect(() => {
    if (!profile?.uid) {
      setIncomingCall(null);
      return;
    }
    const unsub = subscribeIncomingCalls(profile.uid, (call) => {
      if (!call || dismissedCallIdsRef.current.has(call.id)) {
        setIncomingCall((prev) => (prev && (!call || prev.id !== call.id) ? prev : null));
        return;
      }
      setIncomingCall(call);
    });
    return () => unsub();
  }, [profile?.uid]);

  // Real-time unread direct messages count from Firestore conversations
  useEffect(() => {
    if (!profile?.uid) {
      setUnreadMessages(0);
      return;
    }
    const unsub = subscribeConversations(
      profile.uid,
      (list) => {
        const total = list.reduce((sum, conv) => {
          if (conv.requestStatus === 'declined' || conv.requestStatus === 'ignored') {
            return sum;
          }
          const unread =
            conv.participantUids[0] === profile.uid
              ? conv.unreadForUidA
              : conv.unreadForUidB;
          return sum + Math.max(0, unread || 0);
        }, 0);
        setUnreadMessages(total);
      },
      () => {
        setUnreadMessages(0);
      }
    );
    return () => unsub();
  }, [profile?.uid]);

  // Resolve shared profile URLs (?creator=username) using both current usernames and redirect history
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const creatorHandle = params.get('creator');
    if (!creatorHandle) return;
    let active = true;
    void (async () => {
      const uid = await resolveUidByUsername(creatorHandle);
      if (!active || !uid) return;
      setViewedCreatorUid(uid);
      setActiveView('profile');
      const liveProfile = await getPublicProfile(uid).catch(() => null);
      if (active && liveProfile && liveProfile.username.toLowerCase() !== creatorHandle.toLowerCase()) {
        params.set('creator', liveProfile.username);
        const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Resolve shared post URLs (/?post=<id>) gracefully
  useEffect(() => {
    if (!sharedPostId) {
      setSharedPostState({ loading: false, post: null, unavailable: false });
      return;
    }
    let active = true;
    setSharedPostState({ loading: true, post: null, unavailable: false });
    void getPostById(sharedPostId).then((found) => {
      if (!active) return;
      if (!found || (found.moderationStatus === 'private' && found.authorUid !== profile?.uid)) {
        setSharedPostState({ loading: false, post: null, unavailable: true });
      } else {
        setSharedPostState({ loading: false, post: found, unavailable: false });
      }
    });
    return () => {
      active = false;
    };
  }, [sharedPostId, profile?.uid]);

  const handleOpenPostById = async (postId: string) => {
    const found = await getPostById(postId);
    if (found && found.mediaType === 'reel') {
      handleOpenReels(found.id);
    } else {
      setSharedPostId(postId);
    }
  };

  const handleNavigate = (view: AppView) => {
    if (view !== 'profile') setViewedCreatorUid(null);
    if (view !== 'reels') setInitialReelId(null);
    if (view !== 'messages') setTargetMessageUid(null);
    setActiveView(view);
    pushRoute(view);
  };

  const handleViewCreator = (uid: string) => {
    setViewedCreatorUid(uid);
    setActiveView('profile');
    pushRoute('profile', { uid });
  };

  const handleMessageCreator = (uid: string) => {
    if (!profile) {
      setAuthModalOpen(true);
      return;
    }
    setTargetMessageUid(uid);
    setActiveView('messages');
    pushRoute('messages', { chat: uid });
  };

  const handleOpenReels = (postId?: string) => {
    setInitialReelId(postId || null);
    setActiveView('reels');
    pushRoute('reels', postId ? { reel: postId } : undefined);
  };

  const handleSearchTag = (tag: string) => {
    setDiscoverQuery(tag);
    setActiveView('discover');
    pushRoute('discover');
  };

  const handleLaunchCreate = (option: CreateLaunchOption) => {
    if (!profile) {
      setAuthModalOpen(true);
      return;
    }
    if (option === 'post') {
      setCreatePostAttachment(null);
      setCreatePostOpen(true);
    } else if (option === 'photo') {
      setCreatePostAttachment('photo');
      setCreatePostOpen(true);
    } else if (option === 'video') {
      setCreatePostAttachment('video');
      setCreatePostOpen(true);
    } else if (option === 'story') {
      setCreateStoryOpen(true);
    } else if (option === 'reel') {
      setStudioConfig((prev) => ({ mode: 'record', mediaType: 'reel', key: prev.key + 1 }));
      setActiveView('create');
      pushRoute('create');
    }
  };

  return (
    <AppShell
      activeView={activeView}
      createMenuOpen={createMenuOpen}
      unreadNotifications={unreadNotifications}
      unreadMessages={unreadMessages}
      onNavigate={handleNavigate}
      onOpenAuth={() => setAuthModalOpen(true)}
      onOpenCreateMenu={() => setCreateMenuOpen(true)}
      onSearch={() => handleSearchTag('')}
    >
      <Suspense
        fallback={
          <div className="p-8 text-center text-sm text-[var(--vr-muted)]">Loading...</div>
        }
      >
      {activeView === 'feed' && (
        <HomeFeedView
          refreshSignal={feedRefreshSignal}
          onOpenAuth={() => setAuthModalOpen(true)}
          onLaunchCreate={handleLaunchCreate}
          onOpenReels={handleOpenReels}
          onViewCreator={handleViewCreator}
          onSearchTag={handleSearchTag}
          onOpenRewards={() => handleNavigate('wallet')}
          onNavigate={handleNavigate}
          onMessageCreator={handleMessageCreator}
        />
      )}
      {activeView === 'reels' && (
        <ReelsFeedView
          initialPostId={initialReelId}
          onBack={() => handleNavigate('feed')}
          onOpenAuth={() => setAuthModalOpen(true)}
          onNavigateCreate={() => handleLaunchCreate('reel')}
          onViewCreator={handleViewCreator}
          onOpenRewards={() => handleNavigate('wallet')}
          refreshSignal={feedRefreshSignal}
        />
      )}
      {activeView === 'messages' && (
        <MessagesView
          initialTargetUid={targetMessageUid}
          onClearInitialTarget={() => setTargetMessageUid(null)}
          onOpenAuth={() => setAuthModalOpen(true)}
          onViewCreator={handleViewCreator}
        />
      )}
      {activeView === 'discover' && (
        <DiscoverView
          initialQuery={discoverQuery}
          onOpenReel={handleOpenReels}
          onOpenAuth={() => setAuthModalOpen(true)}
          onViewCreator={handleViewCreator}
        />
      )}
      {activeView === 'create' && (
        <CreateStudioView
          key={studioConfig.key}
          initialMode={studioConfig.mode}
          initialMediaType={studioConfig.mediaType}
          onOpenAuth={() => setAuthModalOpen(true)}
          onPostCreated={() => {
            setFeedRefreshSignal((s) => s + 1);
            handleNavigate('profile');
          }}
        />
      )}
      {activeView === 'tasks' && (
        <TasksView onOpenAuth={() => setAuthModalOpen(true)} />
      )}
      {activeView === 'wallet' && (
        <WalletView
          onOpenAuth={() => setAuthModalOpen(true)}
          onNavigateTasks={() => handleNavigate('tasks')}
          onNavigate={handleNavigate}
          onViewCreator={handleViewCreator}
        />
      )}
      {activeView === 'referrals' && (
        <ReferralsView onOpenAuth={() => setAuthModalOpen(true)} />
      )}
      {activeView === 'communities' && <CommunitiesView />}
      {activeView === 'live' && <LiveStreamView />}
      {activeView === 'profile' && (
        <ProfileView
          targetUid={viewedCreatorUid}
          onBack={() => {
            setViewedCreatorUid(null);
            handleNavigate('feed');
          }}
          onOpenAuth={() => setAuthModalOpen(true)}
          onNavigateWallet={() => handleNavigate('wallet')}
          onMessageCreator={handleMessageCreator}
          onViewCreator={handleViewCreator}
          onProfileUpdated={() => setFeedRefreshSignal((s) => s + 1)}
        />
      )}
      {activeView === 'notifications' && (
        <NotificationsView
          onOpenAuth={() => setAuthModalOpen(true)}
          onReadCountChange={setUnreadNotifications}
          onViewCreator={handleViewCreator}
          onOpenPost={(postId) => void handleOpenPostById(postId)}
          onOpenRewards={() => handleNavigate('wallet')}
          onOpenMessages={(targetUid) =>
            targetUid ? handleMessageCreator(targetUid) : handleNavigate('messages')
          }
          onOpenReferrals={() => handleNavigate('referrals')}
        />
      )}
      {activeView === 'admin' && <AdminDashboardView />}
      </Suspense>

      <GlobalStoryViewer onViewCreator={handleViewCreator} />

      <CreateMenuModal
        open={createMenuOpen}
        onClose={() => setCreateMenuOpen(false)}
        onSelect={handleLaunchCreate}
      />

      <CreatePostModal
        open={createPostOpen}
        initialAttachment={createPostAttachment}
        onClose={() => {
          setCreatePostOpen(false);
          setCreatePostAttachment(null);
        }}
        onPublished={() => setFeedRefreshSignal((s) => s + 1)}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <CreateStoryModal
        open={createStoryOpen}
        onClose={() => setCreateStoryOpen(false)}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <AuthGateModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
      />

      <ModalPortal
        open={Boolean(sharedPostId)}
        onClose={() => {
          setSharedPostId(null);
          pushRoute(activeView);
        }}
        ariaLabel="Shared post"
        align="center"
        zIndexClass="z-[110]"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="animate-modal-pop vr-shadow-modal relative w-full max-w-md overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white"
        >
          <button
            type="button"
            onClick={() => {
              setSharedPostId(null);
              pushRoute(activeView);
            }}
            aria-label="Close shared post"
            className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white transition-colors hover:bg-black/75"
          >
            <X className="h-4 w-4" />
          </button>

          {sharedPostState.loading ? (
            <div className="p-12 text-center text-sm text-[#64748B]">Loading shared post...</div>
          ) : sharedPostState.unavailable || !sharedPostState.post ? (
            <div className="p-10 text-center">
              <h3 className="font-display text-base font-bold text-[#0F172A]">Post unavailable</h3>
              <p className="mt-1.5 text-xs text-[#64748B]">
                This post may have been deleted, made private, or you may not have access to view it.
              </p>
            </div>
          ) : (
            <div>
              {sharedPostState.post.mediaUrl && (
                <div className="max-h-[55vh] w-full bg-[#0F172A]">
                  {sharedPostState.post.mediaType === 'reel' ||
                  /\.(mp4|webm|mov|ogv)(\?|$)/i.test(sharedPostState.post.mediaUrl) ? (
                    <video
                      src={sharedPostState.post.mediaUrl}
                      controls
                      playsInline
                      className="max-h-[55vh] w-full object-contain"
                    />
                  ) : (
                    <img
                      src={sharedPostState.post.mediaUrl}
                      alt={sharedPostState.post.overlayText || sharedPostState.post.caption || 'Shared post'}
                      className="max-h-[55vh] w-full object-contain"
                    />
                  )}
                </div>
              )}
              <div className="bg-white p-5">
                <button
                  type="button"
                  onClick={() => {
                    const uid = sharedPostState.post!.authorUid;
                    setSharedPostId(null);
                    handleViewCreator(uid);
                  }}
                  className="flex items-center gap-2.5 text-left"
                >
                  <Avatar
                    src={sharedPostState.post.authorAvatarUrl}
                    name={sharedPostState.post.authorDisplayName}
                    size="sm"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[#0F172A] hover:underline">
                      {sharedPostState.post.authorDisplayName}
                    </p>
                    <p className="text-xs text-[#64748B]">
                      @{sharedPostState.post.authorUsername} · {formatTimestamp(sharedPostState.post.createdAt)}
                    </p>
                  </div>
                </button>
                {sharedPostState.post.overlayText && (
                  <h3 className="mt-3 text-sm font-semibold text-[#0F172A]">
                    {sharedPostState.post.overlayText}
                  </h3>
                )}
                {sharedPostState.post.caption && (
                  <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-[#334155]">
                    {sharedPostState.post.caption}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
                  <span className="font-mono text-[11px] tabular-nums text-[#64748B]">
                    {sharedPostState.post.tipsTotalCoins
                      ? `${sharedPostState.post.tipsTotalCoins.toLocaleString()} coins tipped`
                      : `${(sharedPostState.post.viewsCount || 0).toLocaleString()} views · ${(sharedPostState.post.sharesCount || 0).toLocaleString()} shares`}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShareModalPost(sharedPostState.post)}
                      className="vr-focus inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-[#EFF6FF]"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      Share
                    </button>
                    {profile?.uid !== sharedPostState.post.authorUid &&
                      isVideoPost(sharedPostState.post) && (
                        <button
                          type="button"
                          onClick={() =>
                            profile
                              ? setTipSharedPost(sharedPostState.post)
                              : setAuthModalOpen(true)
                          }
                          className="vr-focus inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#D4AF37]/60 bg-[#FFFBEB] px-4 text-xs font-semibold text-[#92400E] transition-colors hover:bg-[#FEF3C7]"
                        >
                          <Coins className="h-3.5 w-3.5 text-[#D97706]" />
                          Tip creator
                        </button>
                      )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </ModalPortal>

      <ShareSheetModal
        open={Boolean(shareModalPost)}
        onClose={() => setShareModalPost(null)}
        post={shareModalPost}
        onShared={(postId) => {
          if (sharedPostState.post && sharedPostState.post.id === postId) {
            void incrementShareCount(sharedPostState.post).catch(() => undefined);
            setSharedPostState((prev) =>
              prev.post
                ? {
                    ...prev,
                    post: { ...prev.post, sharesCount: (prev.post.sharesCount || 0) + 1 },
                  }
                : prev
            );
          }
        }}
      />

      <TipCreatorModal
        open={Boolean(tipSharedPost)}
        onClose={() => setTipSharedPost(null)}
        post={tipSharedPost}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenRewards={() => {
          setTipSharedPost(null);
          setSharedPostId(null);
          handleNavigate('wallet');
        }}
        onTipped={(res) => {
          setSharedPostState((prev) =>
            prev.post && prev.post.id === res.postId
              ? {
                  ...prev,
                  post: {
                    ...prev.post,
                    tipsCount: res.tipsCount,
                    tipsTotalCoins: res.tipsTotalCoins,
                  },
                }
              : prev
          );
        }}
      />

      {(() => {
        const activePendingRef = profile
          ? pendingReferralRewards.find(
              (item) => !dismissedRefKeys.has(`${item.referral.referredUid}_${item.role}`)
            ) || null
          : null;
        const activeRefKey = activePendingRef
          ? `${activePendingRef.referral.referredUid}_${activePendingRef.role}`
          : '';
        const showTierUpgrade = Boolean(profile && unseenTierUpgrade && !activePendingRef && !isNewAccount);

        return (
          <>
            {activePendingRef && profile && (
              <ReferralRewardModal
                open
                role={activePendingRef.role}
                amount={activePendingRef.coins}
                friendUsername={activePendingRef.referral.referredUsername}
                claiming={claimingRef}
                onClose={() => {
                  setDismissedRefKeys((prev) => new Set(prev).add(activeRefKey));
                }}
                onCollect={async () => {
                  setClaimingRef(true);
                  try {
                    const res = await claimReferralReward(
                      activePendingRef.referral.referredUid,
                      activePendingRef.role,
                      profile.uid
                    );
                    if (res.claimed) {
                      showToast(
                        `Collected +${res.coins.toLocaleString()} coins!`,
                        'success',
                        'Added to your VeloReels wallet.'
                      );
                      await Promise.all([refreshWallet(), refreshGamification()]);
                    } else {
                      showToast(res.reason || 'Reward already collected', 'info');
                      await refreshGamification();
                    }
                    setDismissedRefKeys((prev) => new Set(prev).add(activeRefKey));
                  } finally {
                    setClaimingRef(false);
                  }
                }}
              />
            )}

            {showTierUpgrade && unseenTierUpgrade && (
              <TierUpgradeModal
                open
                previousTier={unseenTierUpgrade.previousTier}
                newTier={unseenTierUpgrade.newTier}
                bonusCoins={unseenTierUpgrade.bonusCoins}
                tierConfigs={tiers}
                onClose={() => void dismissUnseenTierUpgrade()}
                onContinue={() => {
                  void dismissUnseenTierUpgrade();
                  handleNavigate('wallet');
                }}
              />
            )}
          </>
        );
      })()}

      {profile && (
        <UsernameSetupModal
          open={isNewAccount}
          profile={profile}
          onSkip={dismissNewAccountSetup}
          onComplete={async () => {
            await refreshProfile();
            setFeedRefreshSignal((s) => s + 1);
            dismissNewAccountSetup();
          }}
        />
      )}
      {profile && incomingCall && (
        <LiveCallModal
          call={incomingCall}
          myProfile={profile}
          role="callee"
          onClose={() => {
            dismissedCallIdsRef.current.add(incomingCall.id);
            setIncomingCall(null);
          }}
          onToast={(m, t) => showToast(m, t)}
        />
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <TierCacheProvider>
              <StoriesProvider>
                <VeloReelsApp />
                <PWAStatusBanners />
              </StoriesProvider>
            </TierCacheProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
