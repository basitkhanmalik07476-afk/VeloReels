import { useEffect, useRef, useState } from 'react';
import { Home, Film, Plus, MessageCircle, User } from 'lucide-react';
import type { AppView } from '../types.ts';

interface FloatingNavProps {
  variant: 'mobile' | 'desktop';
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

const BAR_HEIGHT_MOBILE = 66;
const BAR_HEIGHT_DESKTOP = 60;
const CIRCLE_SIZE_MOBILE = 52;
const CIRCLE_SIZE_DESKTOP = 48;
const NOTCH_HALF_WIDTH = 44;
const NOTCH_SHOULDER = 16;
const NOTCH_DEPTH = 30;

function buildNotchPath(totalWidth: number, height: number, notchCenter: number): string {
  const hw = NOTCH_HALF_WIDTH;
  const s = NOTCH_SHOULDER;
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
  variant,
  activeView,
  createMenuOpen,
  unreadMessages,
  isImmersiveReels = false,
  onNavigate,
  onOpenCreateMenu,
}: FloatingNavProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [barWidth, setBarWidth] = useState(variant === 'mobile' ? 360 : 620);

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

  // Only the 4 route tabs use the floating active circle; Create opens its modal menu cleanly.
  const activeIndex = ITEMS.findIndex(
    (item) => item.id !== 'create' && item.id === activeView
  );
  const hasActiveSlot = activeIndex >= 0;

  const isMobile = variant === 'mobile';
  const barHeight = isMobile ? BAR_HEIGHT_MOBILE : BAR_HEIGHT_DESKTOP;
  const circleSize = isMobile ? CIRCLE_SIZE_MOBILE : CIRCLE_SIZE_DESKTOP;
  const circleOffsetY = isMobile ? -20 : -18;

  const slotWidth = barWidth / ITEMS.length;
  const activeCenterX = hasActiveSlot ? slotWidth * (activeIndex + 0.5) : barWidth / 2;

  // Wide SVG lets the smooth concave notch translate horizontally with zero seams at any width
  const svgPad = 140;
  const svgWidth = barWidth * 2 + svgPad * 2;
  const notchCenterInSvg = barWidth + svgPad;
  const notchTranslateX = activeCenterX - notchCenterInSvg;

  const activeItem = hasActiveSlot ? ITEMS[activeIndex] : null;
  const ActiveIcon = activeItem?.icon || Home;

  const navContent = (
    <div
      ref={containerRef}
      className="relative mx-auto w-full select-none"
      style={{ height: `${barHeight}px` }}
    >
      {/* Layer 1: White rounded pill surface with sliding curved concave notch (clipped only to pill bounds) */}
      <div
        className={`pointer-events-none absolute inset-0 overflow-hidden ${
          isMobile ? 'rounded-[28px]' : 'rounded-[24px]'
        }`}
        style={{
          filter: isImmersiveReels
            ? 'drop-shadow(0 10px 26px rgba(11, 26, 22, 0.45))'
            : 'drop-shadow(0 8px 22px rgba(18, 60, 50, 0.11)) drop-shadow(0 1px 3px rgba(18, 60, 50, 0.06))',
        }}
      >
        {hasActiveSlot ? (
          <svg
            width={svgWidth}
            height={barHeight}
            viewBox={`0 0 ${svgWidth} ${barHeight}`}
            className="block will-change-transform"
            style={{
              transform: `translate3d(${notchTranslateX}px, 0, 0)`,
              transition: 'transform 380ms cubic-bezier(0.32, 1.22, 0.52, 1)',
            }}
            aria-hidden="true"
          >
            <path
              d={buildNotchPath(svgWidth, barHeight, notchCenterInSvg)}
              fill="#FFFFFF"
            />
          </svg>
        ) : (
          <div className="h-full w-full bg-white" />
        )}
      </div>

      {/* Subtle hairline outline visible without obstructing the curved notch */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 border border-[#DCE5DF]/70 ${
          isMobile ? 'rounded-[28px]' : 'rounded-[24px]'
        }`}
        style={{
          maskImage: hasActiveSlot
            ? `radial-gradient(circle 42px at ${activeCenterX}px 0px, transparent 98%, black 100%)`
            : undefined,
          WebkitMaskImage: hasActiveSlot
            ? `radial-gradient(circle 42px at ${activeCenterX}px 0px, transparent 98%, black 100%)`
            : undefined,
        }}
      />

      {/* Layer 2: Floating Active Circular Button (OUTSIDE overflow-hidden so never clipped!) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 z-20 will-change-transform"
        style={{
          width: `${circleSize}px`,
          height: `${circleSize}px`,
          transform: hasActiveSlot
            ? `translate3d(${activeCenterX - circleSize / 2}px, ${circleOffsetY}px, 0) scale(1)`
            : `translate3d(${activeCenterX - circleSize / 2}px, 14px, 0) scale(0.45)`,
          opacity: hasActiveSlot ? 1 : 0,
          transition:
            'transform 380ms cubic-bezier(0.32, 1.22, 0.52, 1), opacity 220ms ease',
        }}
      >
        <div
          key={activeView}
          className="animate-nav-circle-pop flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-[#164B3D] to-[#123C32] text-white ring-[4px] ring-[#F5F7F5]"
          style={{
            boxShadow: isImmersiveReels
              ? '0 8px 22px rgba(18, 60, 50, 0.45), 0 0 0 1px rgba(214, 183, 106, 0.35)'
              : '0 8px 20px rgba(18, 60, 50, 0.28), 0 2px 6px rgba(18, 60, 50, 0.16)',
            borderColor: isImmersiveReels ? 'rgba(11, 26, 22, 0.55)' : undefined,
          }}
        >
          <ActiveIcon className={isMobile ? 'h-[22px] w-[22px]' : 'h-5 w-5'} strokeWidth={2.2} />
        </div>
        {activeItem?.id === 'messages' && unreadMessages > 0 && (
          <span className="absolute -right-0.5 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#D6B76A] px-1 font-mono text-[10px] font-bold leading-none text-[#123C32] ring-2 ring-white">
            {unreadMessages > 9 ? '9+' : unreadMessages}
          </span>
        )}
      </div>

      {/* Layer 3: Interactive 5-Slot Grid */}
      <div className="relative z-10 grid h-full w-full grid-cols-5">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const isCreate = item.id === 'create';
          const isActive = !isCreate && item.id === activeView;

          if (isCreate) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={onOpenCreateMenu}
                aria-label="Create content"
                aria-expanded={createMenuOpen}
                className="group flex h-full flex-col items-center justify-center gap-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#26845F]/50 rounded-2xl"
              >
                <span
                  className={`flex items-center justify-center rounded-full bg-gradient-to-br from-[#123C32] via-[#164B3D] to-[#1769E8] text-white shadow-[0_4px_14px_rgba(23,105,232,0.28)] transition-all duration-200 group-hover:scale-105 group-active:scale-95 ${
                    isMobile ? 'h-9 w-9' : 'h-8 w-8'
                  } ${createMenuOpen ? 'rotate-45 ring-2 ring-[#D6B76A]' : ''}`}
                >
                  <Plus className="h-[19px] w-[19px]" strokeWidth={2.5} />
                </span>
                <span
                  className={`text-[10.5px] leading-none transition-colors ${
                    createMenuOpen
                      ? 'font-bold text-[#123C32]'
                      : 'font-medium text-[#164B3D]/80 group-hover:text-[#123C32]'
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
              className="group relative flex h-full flex-col items-center justify-end pb-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#26845F]/50 rounded-2xl"
            >
              {/* Resting icon (hidden smoothly when lifted into the floating circle) */}
              <span
                className={`relative mb-1 flex items-center justify-center transition-all duration-200 ${
                  isActive
                    ? 'pointer-events-none -translate-y-4 scale-50 opacity-0'
                    : 'translate-y-0 scale-100 text-[#26845F] opacity-100 group-hover:-translate-y-0.5 group-hover:text-[#123C32]'
                }`}
              >
                <Icon className={isMobile ? 'h-[21px] w-[21px]' : 'h-[19px] w-[19px]'} strokeWidth={1.9} />
                {item.id === 'messages' && unreadMessages > 0 && !isActive && (
                  <span className="absolute -right-2 -top-1.5 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#1769E8] px-1 font-mono text-[9px] font-bold leading-none text-white ring-2 ring-white">
                    {unreadMessages > 9 ? '9+' : unreadMessages}
                  </span>
                )}
              </span>

              <span
                className={`whitespace-nowrap text-[11px] leading-none transition-all duration-200 ${
                  isActive
                    ? 'font-bold text-[#123C32] tracking-[-0.01em]'
                    : 'font-medium text-[#68756E] group-hover:text-[#123C32]'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  if (variant === 'mobile') {
    return (
      <nav
        aria-label="Main mobile navigation"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pt-6 pb-[max(0.65rem,env(safe-area-inset-bottom))] lg:hidden"
      >
        <div className="pointer-events-auto mx-auto max-w-[460px]">
          {navContent}
        </div>
      </nav>
    );
  }

  return (
    <nav
      aria-label="Main desktop navigation"
      className="sticky top-14 z-30 hidden border-b border-[#DCE5DF]/80 bg-[#F5F7F5]/92 px-6 pb-2.5 pt-6 backdrop-blur-md lg:block"
    >
      <div className="mx-auto max-w-[680px]">
        {navContent}
      </div>
    </nav>
  );
}
