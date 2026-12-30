import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bell,
  Crown,
  Search,
  LogOut,
  LogIn,
  Shield,
  Users,
  CheckSquare,
  User,
  ChevronDown,
} from 'lucide-react';
import type { AppView } from '../types.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { Avatar } from './Avatar.tsx';
import { FloatingNav } from './FloatingNav.tsx';

interface AppShellProps {
  activeView: AppView;
  createMenuOpen: boolean;
  unreadNotifications: number;
  unreadMessages: number;
  onNavigate: (view: AppView) => void;
  onOpenAuth: () => void;
  onOpenCreateMenu: () => void;
  onSearch?: () => void;
  children: ReactNode;
}

export function AppShell({
  activeView,
  createMenuOpen,
  unreadNotifications,
  unreadMessages,
  onNavigate,
  onOpenAuth,
  onOpenCreateMenu,
  onSearch,
  children,
}: AppShellProps) {
  const { profile, isModerator, logout, authReady } = useAuth();
  const { getUserStoryState } = useStories();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isRewardsActive = activeView === 'wallet' || activeView === 'tasks';
  const isExploreActive = activeView === 'discover';
  const isNotificationsActive = activeView === 'notifications';
  const isImmersiveReels = activeView === 'reels';
  const isMessagesView = activeView === 'messages';

  // Close desktop profile menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-[#F5F7F5] text-[#17251F]">
      {/* Global Sticky Top Header: Logo + Brand | Search | Rewards (Crown) | Notifications (Bell) | Desktop Profile Menu */}
      <header
        className={`sticky top-0 z-40 border-b pt-safe backdrop-blur-md ${
          isImmersiveReels
            ? 'border-[#DCE5DF]/80 bg-white/95 lg:border-[#DCE5DF] lg:bg-white'
            : 'border-[#DCE5DF] bg-white/95'
        } ${isImmersiveReels ? 'hidden lg:block' : 'block'}`}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3.5 sm:px-5 lg:px-6">
          {/* Left: VeloReels Brand Identity */}
          <button
            type="button"
            onClick={() => onNavigate('feed')}
            className="flex min-w-0 items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#26845F]/40 rounded-xl"
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#123C32] font-display text-sm font-bold text-[#D6B76A] shadow-xs"
            >
              V
            </span>
            <span className="truncate font-display text-lg font-bold tracking-tight text-[#123C32] sm:text-xl">
              VeloReels
            </span>
          </button>

          {/* Right: Search | Rewards (Crown) | Notifications (Bell) | Desktop Profile/Settings Menu */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => (onSearch ? onSearch() : onNavigate('discover'))}
              aria-label="Search Explore"
              aria-current={isExploreActive ? 'page' : undefined}
              className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#26845F]/40 ${
                isExploreActive
                  ? 'border-[#1769E8]/50 bg-[#EAF1FF] text-[#1769E8] ring-2 ring-[#1769E8]/20'
                  : 'border-[#DCE5DF] bg-[#F5F7F5] text-[#1769E8] hover:border-[#1769E8]/35 hover:bg-[#EAF1FF]'
              }`}
            >
              <Search className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              aria-label="Rewards and VIP membership"
              aria-current={isRewardsActive ? 'page' : undefined}
              className={`relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B76A]/60 ${
                isRewardsActive
                  ? 'border-[#B89446] bg-[#F5F0E4] text-[#8E6D28] ring-2 ring-[#D6B76A]/45'
                  : 'border-[#D6B76A]/45 bg-[#FAF6EC] text-[#B89446] hover:border-[#B89446] hover:bg-[#F5F0E4]'
              }`}
            >
              <Crown className="h-[18px] w-[18px]" />
              {isRewardsActive && (
                <span className="absolute -bottom-0.5 left-1/2 h-1 w-3.5 -translate-x-1/2 rounded-full bg-[#B89446]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => (profile ? onNavigate('notifications') : onOpenAuth())}
              aria-label="Notifications"
              aria-current={isNotificationsActive ? 'page' : undefined}
              className={`relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#26845F]/40 ${
                isNotificationsActive
                  ? 'border-[#26845F] bg-[#EAF2ED] text-[#123C32] ring-2 ring-[#26845F]/20'
                  : 'border-[#DCE5DF] bg-[#F5F7F5] text-[#123C32] hover:border-[#26845F]/35 hover:bg-[#EAF2ED]'
              }`}
            >
              <Bell className="h-[18px] w-[18px]" />
              {unreadNotifications > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#D6B76A] px-1 font-mono text-[10px] font-bold leading-none text-[#123C32] ring-2 ring-white">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </button>

            {/* Desktop Account / Settings Dropdown (never crowds mobile header) */}
            <div ref={menuRef} className="relative ml-1 hidden lg:block">
              {!authReady ? (
                <div className="h-9 w-9 animate-pulse rounded-full bg-[#EAF2ED]" />
              ) : profile ? (
                <>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((o) => !o)}
                    aria-label="Account menu"
                    aria-expanded={menuOpen}
                    className="flex h-10 items-center gap-1.5 rounded-full border border-[#DCE5DF] bg-[#F5F7F5] pl-1 pr-2.5 text-xs font-medium text-[#123C32] transition-colors hover:border-[#C3D4CA] hover:bg-[#EAF2ED]"
                  >
                    <Avatar
                      src={profile.avatarUrl}
                      name={profile.displayName}
                      size="sm"
                      storyRing={getUserStoryState(profile.uid)}
                      className="h-7 w-7"
                    />
                    <ChevronDown className={`h-3.5 w-3.5 text-[#68756E] transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {menuOpen && (
                    <div className="animate-view-in absolute right-0 top-12 z-50 w-56 overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white py-1.5 text-left text-sm shadow-xl">
                      <div className="border-b border-[#DCE5DF] px-4 py-2.5">
                        <p className="truncate text-sm font-semibold text-[#123C32]">
                          {profile.displayName}
                        </p>
                        <p className="truncate text-xs text-[#68756E]">@{profile.username}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onNavigate('profile');
                        }}
                        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#17251F] hover:bg-[#EAF2ED]"
                      >
                        <User className="h-4 w-4 text-[#26845F]" />
                        View Profile
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onNavigate('tasks');
                        }}
                        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#17251F] hover:bg-[#EAF2ED]"
                      >
                        <CheckSquare className="h-4 w-4 text-[#26845F]" />
                        Missions & Tasks
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onNavigate('referrals');
                        }}
                        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#17251F] hover:bg-[#EAF2ED]"
                      >
                        <Users className="h-4 w-4 text-[#1769E8]" />
                        Referrals
                      </button>
                      {isModerator && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onNavigate('admin');
                          }}
                          className="flex w-full items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#17251F] hover:bg-[#EAF2ED]"
                        >
                          <Shield className="h-4 w-4 text-[#B89446]" />
                          Admin Dashboard
                        </button>
                      )}
                      <div className="my-1 border-t border-[#DCE5DF]" />
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void logout();
                        }}
                        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#C94A4A] hover:bg-[#C94A4A]/5"
                      >
                        <LogOut className="h-4 w-4" />
                        Sign out
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#123C32] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign in
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Desktop 5-Item Floating Navigation directly BELOW top header */}
      <FloatingNav
        variant="desktop"
        activeView={activeView}
        createMenuOpen={createMenuOpen}
        unreadMessages={unreadMessages}
        isImmersiveReels={isImmersiveReels}
        onNavigate={onNavigate}
        onOpenCreateMenu={onOpenCreateMenu}
      />

      {/* Main Content Area (safe bottom clearance so content never hides behind mobile floating pill) */}
      <main
        className={`flex-1 ${
          isImmersiveReels
            ? 'pb-0'
            : isMessagesView
            ? 'pb-[94px] lg:pb-0'
            : 'pb-[104px] lg:pb-8'
        }`}
      >
        {children}
      </main>

      {/* Mobile Fixed Bottom Floating Pill Navigation with Curved Concave Notch */}
      <FloatingNav
        variant="mobile"
        activeView={activeView}
        createMenuOpen={createMenuOpen}
        unreadMessages={unreadMessages}
        isImmersiveReels={isImmersiveReels}
        onNavigate={onNavigate}
        onOpenCreateMenu={onOpenCreateMenu}
      />
    </div>
  );
}
