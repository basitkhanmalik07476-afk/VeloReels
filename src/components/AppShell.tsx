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
import { IconButton, LoadingSkeleton, NotificationBadge } from './ui/DesignSystem.tsx';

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
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-5 lg:px-6">
          {/* Left: VeloReels Brand Identity */}
          <button
            type="button"
            onClick={() => onNavigate('feed')}
            className="flex min-w-0 items-center gap-2 text-left whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#26845F]/40 rounded-xl sm:gap-2.5"
          >
            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#064E3B] ring-1 ring-[#10B981]/30 shadow-xs">
              <img
                src="/assets/aistudio/Gemini_Generated_Image_b51155daeb43f75e_7ed04be5.jpeg"
                alt="VeloReels logo"
                className="h-full w-full object-cover scale-105"
              />
            </span>
            <span className="truncate font-display text-[17px] font-bold tracking-tight text-[#064E3B] sm:text-xl">
              VeloReels
            </span>
          </button>

          {/* Right: Search | Rewards (Crown) | Notifications (Bell) | Desktop Profile/Settings Menu */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <IconButton
              tone="blue"
              active={isExploreActive}
              label="Search Explore"
              aria-current={isExploreActive ? 'page' : undefined}
              onClick={() => (onSearch ? onSearch() : onNavigate('discover'))}
              className="h-9 w-9 sm:h-10 sm:w-10"
            >
              <Search className="h-[18px] w-[18px]" strokeWidth={1.9} />
            </IconButton>

            <IconButton
              tone="gold"
              active={isRewardsActive}
              label="Rewards and VIP membership"
              aria-current={isRewardsActive ? 'page' : undefined}
              onClick={() => onNavigate('wallet')}
              className="h-9 w-9 sm:h-10 sm:w-10"
            >
              <Crown className="h-[18px] w-[18px]" strokeWidth={1.9} />
            </IconButton>

            <IconButton
              tone="emerald"
              active={isNotificationsActive}
              label="Notifications"
              aria-current={isNotificationsActive ? 'page' : undefined}
              onClick={() => (profile ? onNavigate('notifications') : onOpenAuth())}
              className="group h-9 w-9 sm:h-10 sm:w-10"
            >
              <Bell
                className={`vr-bell-wiggle h-[18px] w-[18px] ${
                  unreadNotifications > 0 && !isNotificationsActive ? 'text-[#123C32]' : ''
                }`}
                strokeWidth={1.9}
              />
              {unreadNotifications > 0 && (
                <NotificationBadge
                  count={unreadNotifications}
                  tone="gold"
                  className="absolute -right-0.5 -top-0.5"
                />
              )}
            </IconButton>

            {/* Desktop Account / Settings Dropdown (never crowds mobile header) */}
            <div ref={menuRef} className="relative ml-1 hidden lg:block">
              {!authReady ? (
                <LoadingSkeleton className="h-9 w-9 rounded-full" />
              ) : profile ? (
                <>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((o) => !o)}
                    aria-label="Account menu"
                    aria-expanded={menuOpen}
                    className="vr-focus flex h-10 items-center gap-1.5 rounded-full border border-[#DCE5DF] bg-[#F5F7F5] pl-1 pr-2.5 text-xs font-medium text-[#123C32] transition-all duration-150 hover:border-[#C3D4CA] hover:bg-[#EAF2ED] active:scale-[0.98]"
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
                    <div className="animate-view-in vr-shadow-md absolute right-0 top-12 z-50 w-56 overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white py-1.5 text-left text-sm">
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
                          onNavigate('communities');
                        }}
                        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#17251F] hover:bg-[#EAF2ED]"
                      >
                        <Users className="h-4 w-4 text-[#064E3B]" />
                        Communities
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onNavigate('live');
                        }}
                        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#17251F] hover:bg-[#EAF2ED]"
                      >
                        <span className="h-2.5 w-2.5 rounded-full bg-[#C94A4A] ml-0.5 mr-1" />
                        Live Hub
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
                  className="vr-btn-primary vr-focus inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
                >
                  <LogIn className="h-3.5 w-3.5" strokeWidth={1.9} />
                  Sign in
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area (safe bottom clearance so content never hides behind floating bottom nav on any device) */}
      <main
        className={`flex-1 ${
          isImmersiveReels
            ? 'pb-0 lg:pb-[96px]'
            : isMessagesView
            ? 'pb-[calc(124px+env(safe-area-inset-bottom))]'
            : 'pb-[calc(108px+env(safe-area-inset-bottom))]'
        }`}
      >
        {children}
      </main>

      {/* Unified Floating Bottom Pill Navigation with Curved Concave Notch on ALL devices */}
      <FloatingNav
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
