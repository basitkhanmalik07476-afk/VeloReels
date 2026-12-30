import { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { StoriesProvider } from './contexts/StoriesContext.tsx';
import { ToastProvider } from './contexts/ToastContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AppShell } from './components/AppShell.tsx';
import { AuthGateModal } from './components/AuthGateModal.tsx';
import { HomeFeedView } from './components/HomeFeedView.tsx';
import { ReelsFeedView } from './components/ReelsFeedView.tsx';
import { DiscoverView } from './components/DiscoverView.tsx';
import { MessagesView } from './components/MessagesView.tsx';
import { CreateStudioView } from './components/CreateStudioView.tsx';
import { CreateMenuModal } from './components/CreateMenuModal.tsx';
import { CreatePostModal } from './components/CreatePostModal.tsx';
import { CreateStoryModal, GlobalStoryViewer } from './components/StoriesBar.tsx';
import { TasksView } from './components/TasksView.tsx';
import { WalletView } from './components/WalletView.tsx';
import { ReferralsView } from './components/ReferralsView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';
import { UsernameSetupModal } from './components/UsernameSetupModal.tsx';
import {
  getPublicProfile,
  listNotifications,
  resolveUidByUsername,
  subscribeConversations,
} from './lib/db.ts';
import type { AppView, CreateLaunchOption } from './types.ts';

const VIEW_TO_PATH: Record<AppView, string> = {
  feed: '/',
  reels: '/reels',
  messages: '/messages',
  profile: '/profile',
  discover: '/explore',
  wallet: '/rewards',
  tasks: '/tasks',
  referrals: '/referrals',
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
  chatUid: string | null;
} {
  if (typeof window === 'undefined') {
    return { view: 'feed', reelId: null, chatUid: null };
  }
  const params = new URLSearchParams(window.location.search);
  const view = pathToView(window.location.pathname);
  return {
    view,
    reelId: params.get('reel') || null,
    chatUid: params.get('chat') || null,
  };
}

function VeloReelsApp() {
  const { profile, isNewAccount, dismissNewAccountSetup, refreshProfile } = useAuth();
  const [initialRoute] = useState(getInitialRouteState);
  const [activeView, setActiveView] = useState<AppView>(initialRoute.view);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [viewedCreatorUid, setViewedCreatorUid] = useState<string | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [feedRefreshSignal, setFeedRefreshSignal] = useState(0);

  // Connected navigation & creation state
  const [initialReelId, setInitialReelId] = useState<string | null>(initialRoute.reelId);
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

  // Enforce permanent Light Theme and clear any previously saved dark preference
  useEffect(() => {
    document.documentElement.classList.remove('dark');
    try {
      localStorage.removeItem('veloreels_theme_v2');
    } catch {
      // ignore storage errors
    }
  }, []);

  // Browser Back / Forward navigation sync
  useEffect(() => {
    const onPopState = () => {
      const next = pathToView(window.location.pathname);
      const params = new URLSearchParams(window.location.search);
      setActiveView(next);
      setInitialReelId(params.get('reel') || null);
      setTargetMessageUid(params.get('chat') || null);
      if (next !== 'profile') {
        setViewedCreatorUid(null);
      } else {
        const handle = params.get('creator');
        if (!handle) {
          setViewedCreatorUid(null);
        } else {
          void resolveUidByUsername(handle).then((uid) => {
            if (uid) setViewedCreatorUid(uid);
          });
        }
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Load real unread notification count immediately when user signs in
  useEffect(() => {
    let active = true;
    async function loadUnread() {
      if (!profile) {
        setUnreadNotifications(0);
        return;
      }
      try {
        const list = await listNotifications(profile.uid);
        if (active) setUnreadNotifications(list.filter((n) => !n.isRead).length);
      } catch {
        // non-fatal
      }
    }
    void loadUnread();
    return () => {
      active = false;
    };
  }, [profile]);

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
    pushRoute('profile');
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
      {activeView === 'feed' && (
        <HomeFeedView
          refreshSignal={feedRefreshSignal}
          onOpenAuth={() => setAuthModalOpen(true)}
          onLaunchCreate={handleLaunchCreate}
          onOpenReels={handleOpenReels}
          onViewCreator={handleViewCreator}
          onSearchTag={handleSearchTag}
          onOpenRewards={() => handleNavigate('wallet')}
        />
      )}
      {activeView === 'reels' && (
        <ReelsFeedView
          initialPostId={initialReelId}
          onBack={() => handleNavigate('feed')}
          onOpenAuth={() => setAuthModalOpen(true)}
          onNavigateCreate={() => handleLaunchCreate('reel')}
          onViewCreator={handleViewCreator}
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
        />
      )}
      {activeView === 'referrals' && (
        <ReferralsView onOpenAuth={() => setAuthModalOpen(true)} />
      )}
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
          onProfileUpdated={() => setFeedRefreshSignal((s) => s + 1)}
        />
      )}
      {activeView === 'notifications' && (
        <NotificationsView
          onOpenAuth={() => setAuthModalOpen(true)}
          onReadCountChange={setUnreadNotifications}
        />
      )}
      {activeView === 'admin' && <AdminDashboardView />}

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
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <StoriesProvider>
            <VeloReelsApp />
          </StoriesProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
