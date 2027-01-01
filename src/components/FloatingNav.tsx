import { useEffect, useRef, useState } from 'react';
import { Film, Home, MessageCircle, Plus, User } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext.tsx';
import type { AppView } from '../types.ts';

interface FloatingNavProps {
  variant?: 'mobile' | 'desktop' | 'all';
  activeView: AppView;
  createMenuOpen: boolean;
  unreadMessages: number;
  isImmersiveReels?: boolean;
  onNavigate: (view: AppView) => void;
  onOpenCreateMenu: () => void;
}

type MainNavId = 'feed' | 'reels' | 'create' | 'messages' | 'profile';

const ITEMS: Array<{
  id: MainNavId;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'feed', label: 'Home', icon: Home },
  { id: 'reels', label: 'Reels', icon: Film },
  { id: 'create', label: 'Create', icon: Plus },
  { id: 'messages', label: 'Message', icon: MessageCircle },
  { id: 'profile', label: 'Profile', icon: User },
];

const BAR_HEIGHT = 64;
const CIRCLE_SIZE = 50;
const NOTCH_DEPTH = 28;

function getNotchDimensions(barWidth: number) {
  if (barWidth < 340) {
    return { hw: 34, s: 12, maskRadius: 33 };
  }
  return { hw: 40, s: 14, maskRadius: 38 };
}

function buildNotchPath(
  totalWidth: number,
  height: number,
  notchCenter: number,
  hw: number,
  s: number
): string {
  const d = NOTCH_DEPTH;
  const leftStart = notchCenter - hw;
  const rightEnd = notchCenter + hw;

  return [
    `M 0 0`,
    `L ${leftStart} 0`,
    `C ${leftStart + s} 0, ${notchCenter - s * 1.65} ${d}, ${notchCenter} ${d}`,
    `C ${notchCenter + s * 1.65} ${d}, ${rightEnd - s} 0, ${rightEnd} 0`,
    `L ${totalWidth} 0`,
    `L ${totalWidth} ${height}`,
    `L 0 ${height}`,
    `Z`,
  ].join(' ');
}

export function FloatingNav({
  activeView,
  createMenuOpen,
  unreadMessages,
  isImmersiveReels = false,
  onNavigate,
  onOpenCreateMenu,
}: FloatingNavProps) {
  const { isDark } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [barWidth, setBarWidth] = useState(380);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setBarWidth(next);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeIndex = ITEMS.findIndex(
    (item) => item.id !== 'create' && item.id === activeView
  );
  const hasActiveSlot = activeIndex >= 0;

  const circleOffsetY = -20;
  const slotWidth = barWidth / ITEMS.length;
  const activeCenterX = hasActiveSlot ? slotWidth * (activeIndex + 0.5) : barWidth / 2;
  const { hw: notchHalfWidth, s: notchShoulder, maskRadius } = getNotchDimensions(barWidth);

  const svgPad = 140;
  const svgWidth = barWidth * 2 + svgPad * 2;
  const notchCenterInSvg = barWidth + svgPad;
  const notchTranslateX = activeCenterX - notchCenterInSvg;

  const activeItem = hasActiveSlot ? ITEMS[activeIndex] : null;
  const ActiveIcon = activeItem?.icon || Home;

  const getBadgeCount = (id: MainNavId) => {
    if (id === 'messages') return unreadMessages;
    return 0;
  };

  return (
    <nav
      aria-label="Main navigation"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-2.5 pt-6 pb-[max(0.6rem,env(safe-area-inset-bottom))] sm:px-4"
    >
      <div className="pointer-events-auto mx-auto max-w-[560px]">
        <div
          ref={containerRef}
          className="relative mx-auto w-full select-none"
          style={{ height: `${BAR_HEIGHT}px` }}
        >
          {/* Layer 1: Theme-aware frosted glass pill with sliding curved concave notch */}
          <div
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[26px]"
            style={{
              backdropFilter: 'blur(18px)',
              WebkitBackdropFilter: 'blur(18px)',
              filter: isImmersiveReels
                ? 'drop-shadow(0 16px 36px rgba(0, 8, 6, 0.72))'
                : isDark
                ? 'drop-shadow(0 14px 32px rgba(0, 12, 8, 0.6)) drop-shadow(0 2px 6px rgba(16, 185, 129, 0.08))'
                : 'drop-shadow(0 10px 26px rgba(6, 78, 59, 0.14)) drop-shadow(0 2px 4px rgba(6, 78, 59, 0.06))',
            }}
          >
            {hasActiveSlot ? (
              <svg
                width={svgWidth}
                height={BAR_HEIGHT}
                viewBox={`0 0 ${svgWidth} ${BAR_HEIGHT}`}
                className="block will-change-transform"
                style={{
                  transform: `translate3d(${notchTranslateX}px, 0, 0)`,
                  transition: 'transform 380ms cubic-bezier(0.32, 1.22, 0.52, 1)',
                }}
                aria-hidden="true"
              >
                <path
                  d={buildNotchPath(svgWidth, BAR_HEIGHT, notchCenterInSvg, notchHalfWidth, notchShoulder)}
                  fill={isDark ? 'rgba(14, 28, 22, 0.92)' : 'rgba(255, 255, 255, 0.95)'}
                />
              </svg>
            ) : (
              <div className={`h-full w-full ${isDark ? 'bg-[#0E1C16]/92' : 'bg-white/95'}`} />
            )}
          </div>

          {/* Hairline border masking cleanly around notch */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 rounded-[26px] border ${
              isDark ? 'border-[#244438]/90' : 'border-[#CFE0D6]/90'
            }`}
            style={{
              maskImage: hasActiveSlot
                ? `radial-gradient(circle ${maskRadius}px at ${activeCenterX}px 0px, transparent 98%, black 100%)`
                : undefined,
              WebkitMaskImage: hasActiveSlot
                ? `radial-gradient(circle ${maskRadius}px at ${activeCenterX}px 0px, transparent 98%, black 100%)`
                : undefined,
            }}
          />

          {/* Layer 2: Floating Active Circular Button (Layer 4 highlighted) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 z-20 will-change-transform"
            style={{
              width: `${CIRCLE_SIZE}px`,
              height: `${CIRCLE_SIZE}px`,
              transform: hasActiveSlot
                ? `translate3d(${activeCenterX - CIRCLE_SIZE / 2}px, ${circleOffsetY}px, 0) scale(1)`
                : `translate3d(${activeCenterX - CIRCLE_SIZE / 2}px, 14px, 0) scale(0.45)`,
              opacity: hasActiveSlot ? 1 : 0,
              transition:
                'transform 380ms cubic-bezier(0.32, 1.22, 0.52, 1), opacity 220ms ease',
            }}
          >
            <div
              key={activeView}
              className={`animate-nav-circle-pop flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-[#10B981] via-[#064E3B] to-[#022C22] text-[#F8FAFC] ring-[4px] ${
                isDark ? 'ring-[#0B1411]' : 'ring-[#F2F6F3]'
              }`}
              style={{
                boxShadow: isImmersiveReels
                  ? '0 10px 26px rgba(16, 185, 129, 0.4), 0 0 0 1px rgba(212, 175, 55, 0.45)'
                  : '0 10px 24px rgba(16, 185, 129, 0.34), 0 0 0 1px rgba(16, 185, 129, 0.35)',
              }}
            >
              <ActiveIcon className="h-[21px] w-[21px]" strokeWidth={2.1} />
            </div>
            {activeItem && getBadgeCount(activeItem.id) > 0 && (
              <span className="animate-checkin-pop absolute -right-0.5 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#D4AF37] px-1 font-mono text-[10px] font-bold leading-none text-[#022C22] tabular-nums ring-2 ring-[var(--vr-bg)]">
                {getBadgeCount(activeItem.id) > 9 ? '9+' : getBadgeCount(activeItem.id)}
              </span>
            )}
          </div>

          {/* Layer 3: Interactive 5-Slot Grid */}
          <div className="relative z-10 grid h-full w-full grid-cols-5">
            {ITEMS.map((item) => {
              const Icon = item.icon;
              const isCreate = item.id === 'create';
              const isActive = !isCreate && item.id === activeView;
              const badge = getBadgeCount(item.id);

              if (isCreate) {
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={onOpenCreateMenu}
                    aria-label="Create content"
                    aria-expanded={createMenuOpen}
                    className="group flex h-full flex-col items-center justify-center gap-1 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
                  >
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#10B981] via-[#064E3B] to-[#2563EB] text-[#F8FAFC] shadow-[0_6px_18px_rgba(37,99,235,0.34)] ring-1 ring-white/15 transition-all duration-200 group-hover:scale-105 group-active:scale-95 ${
                        createMenuOpen ? 'rotate-45 ring-2 ring-[#D4AF37]' : ''
                      }`}
                    >
                      <Plus className="h-[18px] w-[18px]" strokeWidth={2.5} />
                    </span>
                    <span
                      className={`text-[10px] leading-none transition-colors sm:text-[10.5px] ${
                        createMenuOpen
                          ? isDark
                            ? 'font-bold text-[#F0FDF4]'
                            : 'font-bold text-[#064E3B]'
                          : isDark
                          ? 'font-medium text-[#94A3B8] group-hover:text-[#F8FAFC]'
                          : 'font-medium text-[#4D665C] group-hover:text-[#064E3B]'
                      }`}
                    >
                      {item.label}
                    </span>
                  </button>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  className="group relative flex h-full flex-col items-center justify-end rounded-2xl pb-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
                >
                  <span
                    className={`relative mb-1 flex items-center justify-center transition-all duration-200 ${
                      isActive
                        ? 'pointer-events-none -translate-y-4 scale-50 opacity-0'
                        : isDark
                        ? 'translate-y-0 scale-100 text-[#94A3B8] opacity-100 group-hover:-translate-y-0.5 group-hover:text-[#10B981]'
                        : 'translate-y-0 scale-100 text-[#4D665C] opacity-100 group-hover:-translate-y-0.5 group-hover:text-[#064E3B]'
                    }`}
                  >
                    <Icon className="h-[20px] w-[20px]" strokeWidth={1.9} />
                    {badge > 0 && !isActive && (
                      <span className={`animate-checkin-pop absolute -right-2 -top-1.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[#2563EB] px-1 font-mono text-[9px] font-bold leading-none text-[#F8FAFC] tabular-nums ring-2 ${isDark ? 'ring-[#0E1C16]' : 'ring-white'}`}>
                        {badge > 9 ? '9+' : badge}
                      </span>
                    )}
                  </span>

                  <span
                    className={`whitespace-nowrap text-[10px] leading-none transition-all duration-200 sm:text-[10.5px] ${
                      isActive
                        ? isDark
                          ? 'font-bold tracking-[-0.01em] text-[#F0FDF4]'
                          : 'font-bold tracking-[-0.01em] text-[#064E3B]'
                        : isDark
                        ? 'font-medium text-[#94A3B8] group-hover:text-[#F8FAFC]'
                        : 'font-medium text-[#4D665C] group-hover:text-[#064E3B]'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </nav>
  );
}
