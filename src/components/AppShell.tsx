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
  Sun,
  Moon,
} from 'lucide-react';
import type { AppView } from '../types.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useTheme } from '../contexts/ThemeContext.tsx';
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
  const { isDark, toggleTheme } = useTheme();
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
    <div className="vr-glass-l1 vr-ambient-canvas flex min-h-screen flex-col overflow-x-clip text-[var(--vr-text)]">
      {/* Principle 5: Subtle Ambient Lighting Layer (compositor-friendly, non-blocking) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="vr-ambient-orb-emerald absolute -left-32 -top-32 h-[420px] w-[420px] rounded-full opacity-90" />
        <div className="vr-ambient-orb-gold absolute -right-24 top-16 h-[360px] w-[360px] rounded-full opacity-75" />
        <div className="vr-ambient-orb-blue absolute bottom-0 left-1/3 h-[380px] w-[520px] rounded-full opacity-60" />
      </div>

      {/* Global Sticky Glass Header (Layer 3): Logo + Brand | Search | Rewards | Notifications | Desktop Profile Menu */}
      <header
        className={`vr-glass-l3 sticky top-0 z-40 border-x-0 border-t-0 border-b border-[var(--vr-border)] pt-safe ${
          isImmersiveReels ? 'hidden lg:block' : 'block'
        }`}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
          {/* Left: VeloReels Brand Identity */}
          <button
            type="button"
            onClick={() => onNavigate('feed')}
            className="flex min-w-0 items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 rounded-xl"
          >
            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#064E3B] ring-1 ring-[#10B981]/45 shadow-[0_0_16px_rgba(16,185,129,0.25)]">
              <img
                src="/assets/aistudio/Gemini_Generated_Image_b51155daeb43f75e_7ed04be5.jpeg"
                alt="VeloReels logo"
                className="h-full w-full object-cover scale-105"
              />
            </span>
            <span className="hidden truncate font-display text-[17px] font-bold tracking-tight text-[var(--vr-text)] min-[360px]:inline sm:text-xl">
              Velo<span className="text-[#10B981]">Reels</span>
            </span>
          </button>

          {/* Right: Search | Rewards (Crown) | Notifications (Bell) | Desktop Profile/Settings Menu */}
          <div className="flex shrink-0 items-center gap-2">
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
                  unreadNotifications > 0 && !isNotificationsActive ? 'text-[var(--vr-text)]' : ''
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

            {/* Account / Settings Dropdown (accessible on mobile, tablet & desktop) */}
            <div ref={menuRef} className="relative ml-0.5 sm:ml-1">
              {!authReady ? (
                <LoadingSkeleton className="h-9 w-9 rounded-full" />
              ) : profile ? (
                <>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((o) => !o)}
                    aria-label="Account menu"
                    aria-expanded={menuOpen}
                    className={`vr-focus flex h-9 items-center gap-1.5 rounded-full border pl-1 pr-2 text-xs font-medium transition-all duration-150 active:scale-[0.98] sm:h-10 sm:gap-2 sm:pr-3 ${
                      isDark
                        ? 'border-[#244438] bg-[#12221B]/85 text-[#F0FDF4] hover:border-[#10B981]/50 hover:bg-[#172B23]'
                        : 'border-[#CFE0D6] bg-white/90 text-[#064E3B] hover:border-[#10B981]/60 hover:bg-[#F0FDF4]'
                    }`}
                  >
                    <Avatar
                      src={profile.avatarUrl}
                      name={profile.displayName}
                      size="sm"
                      storyRing={getUserStoryState(profile.uid)}
                      className="h-7 w-7"
                    />
                    <ChevronDown className={`hidden h-3.5 w-3.5 transition-transform sm:block ${menuOpen ? 'rotate-180 text-[#10B981]' : 'text-[var(--vr-muted)]'}`} />
                  </button>

                  {menuOpen && (
                    <div className="animate-view-in vr-glass-l3 absolute right-0 top-12 z-50 w-60 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-[var(--vr-border)] py-2 text-left text-sm">
                      <div className="border-b border-[var(--vr-border)] px-4 py-3">
                        <p className="truncate text-sm font-semibold text-[var(--vr-text)]">
                          {profile.displayName}
                        </p>
                        <p className="truncate text-xs text-[var(--vr-muted)]">@{profile.username}</p>
                      </div>
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onNavigate('profile');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-xs font-medium text-[var(--vr-text)] transition-colors hover:bg-[#10B981]/12"
                        >
                          <User className="h-4 w-4 text-[#10B981]" />
                          View Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onNavigate('tasks');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-xs font-medium text-[var(--vr-text)] transition-colors hover:bg-[#10B981]/12"
                        >
                          <CheckSquare className="h-4 w-4 text-[#10B981]" />
                          Missions & Tasks
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onNavigate('communities');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-xs font-medium text-[var(--vr-text)] transition-colors hover:bg-[#10B981]/12"
                        >
                          <Users className="h-4 w-4 text-[#10B981]" />
                          Communities
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onNavigate('live');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-xs font-medium text-[var(--vr-text)] transition-colors hover:bg-[#10B981]/12"
                        >
                          <span className="ml-0.5 mr-0.5 h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
                          Live Hub
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onNavigate('referrals');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-xs font-medium text-[var(--vr-text)] transition-colors hover:bg-[#10B981]/12"
                        >
                          <Users className="h-4 w-4 text-[#2563EB]" />
                          Referrals
                        </button>
                        {isModerator && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onNavigate('admin');
                            }}
                            className={`flex w-full items-center gap-3 px-4 py-2.5 text-xs font-medium transition-colors hover:bg-[#D4AF37]/12 ${
                              isDark ? 'text-[#F3D986]' : 'text-[#8C6D1F]'
                            }`}
                          >
                            <Shield className="h-4 w-4 text-[#D4AF37]" />
                            Admin Dashboard
                          </button>
                        )}
                      </div>
                      <div className="my-1 border-t border-[var(--vr-border)]" />
                      <button
                        type="button"
                        onClick={toggleTheme}
                        className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-[var(--vr-text)] transition-colors hover:bg-[#10B981]/12"
                      >
                        <span className="flex items-center gap-3">
                          {isDark ? (
                            <Sun className="h-4 w-4 text-[#D4AF37]" />
                          ) : (
                            <Moon className="h-4 w-4 text-[#2563EB]" />
                          )}
                          {isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void logout();
                        }}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-xs font-medium text-[#EF4444] transition-colors hover:bg-[#EF4444]/12"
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
                  className="vr-btn-primary vr-focus inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold sm:gap-2 sm:px-4"
                >
                  <LogIn className="h-3.5 w-3.5" strokeWidth={1.9} />
                  <span className="hidden min-[380px]:inline">Sign in</span>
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
