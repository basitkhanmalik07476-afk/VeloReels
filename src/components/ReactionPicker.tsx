import { useEffect, useRef, useState } from 'react';
import { Heart, ThumbsUp } from 'lucide-react';
import { playHeartReactionSound } from '../lib/sound.ts';
import type { ReactionCounts, ReactionType } from '../types.ts';

export interface ReactionMeta {
  type: ReactionType;
  label: string;
  emoji: string;
  colorClass: string;
  bgClass: string;
}

export const REACTIONS: ReactionMeta[] = [
  { type: 'like', label: 'Like', emoji: '👍', colorClass: 'text-[#60A5FA]', bgClass: 'bg-[#2563EB]/16' },
  { type: 'love', label: 'Love', emoji: '❤️', colorClass: 'text-[#D63649]', bgClass: 'bg-[#FDECEF]' },
  { type: 'haha', label: 'Haha', emoji: '😂', colorClass: 'text-[#B88218]', bgClass: 'bg-[#FDF4DF]' },
  { type: 'wow', label: 'Wow', emoji: '😮', colorClass: 'text-[#B88218]', bgClass: 'bg-[#FDF4DF]' },
  { type: 'sad', label: 'Sad', emoji: '😢', colorClass: 'text-[#4F6B94]', bgClass: 'bg-[#EDF3FB]' },
  { type: 'angry', label: 'Angry', emoji: '😡', colorClass: 'text-[#FCA5A5]', bgClass: 'bg-[#EF4444]/16' },
];

export function getReactionMeta(type: ReactionType | null | undefined): ReactionMeta | null {
  if (!type) return null;
  return REACTIONS.find((r) => r.type === type) ?? null;
}

interface ReactionButtonProps {
  currentReaction: ReactionType | null;
  onSelect: (reaction: ReactionType) => void;
  disabled?: boolean;
  variant?: 'inline' | 'rail';
  count?: number;
  compact?: boolean;
  defaultReaction?: ReactionType;
}

export function ReactionButton({
  currentReaction,
  onSelect,
  disabled,
  variant = 'inline',
  count,
  compact = false,
  defaultReaction = 'like',
}: ReactionButtonProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [heartPulseKey, setHeartPulseKey] = useState(0);
  const longPressRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const meta = getReactionMeta(currentReaction);

  useEffect(() => {
    if (!pickerOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [pickerOpen]);

  useEffect(() => {
    return () => {
      if (longPressRef.current) window.clearTimeout(longPressRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const triggerHeartFeedback = () => {
    playHeartReactionSound();
    setHeartPulseKey((k) => k + 1);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => {
      setHeartPulseKey(0);
    }, 560);
  };

  const openPickerDelayed = () => {
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    setPickerOpen(true);
  };

  const closePickerDelayed = () => {
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => setPickerOpen(false), 180);
  };

  const handleTouchStart = () => {
    if (disabled) return;
    longPressRef.current = window.setTimeout(() => {
      setPickerOpen(true);
    }, 360);
  };

  const handleTouchEnd = () => {
    if (longPressRef.current) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  const handleQuickClick = () => {
    if (disabled) return;
    if (pickerOpen) {
      setPickerOpen(false);
      return;
    }
    const nextReaction = currentReaction ?? defaultReaction;
    // Play pulse + sound effect preview when activating the heart reaction
    if (nextReaction === 'love' && currentReaction !== 'love') {
      triggerHeartFeedback();
    }
    onSelect(nextReaction);
  };

  const handlePick = (r: ReactionType) => {
    setPickerOpen(false);
    if (r === 'love' && currentReaction !== 'love') {
      triggerHeartFeedback();
    }
    onSelect(r);
  };

  return (
    <div
      ref={containerRef}
      className="relative inline-flex"
      onMouseEnter={openPickerDelayed}
      onMouseLeave={closePickerDelayed}
    >
      {pickerOpen && (
        <div
          role="menu"
          aria-label="Choose reaction"
          className={`animate-checkin-pop vr-shadow-md absolute z-40 flex items-center gap-0.5 rounded-full border border-[#244438] bg-[#12221B]/90 px-1.5 py-1.5 sm:gap-1 sm:px-2 ${
            variant === 'rail'
              ? 'right-11 top-1/2 -translate-y-1/2 sm:right-12'
              : 'bottom-full left-0 mb-2'
          }`}
        >
          {REACTIONS.map((item) => {
            const active = currentReaction === item.type;
            return (
              <button
                key={item.type}
                type="button"
                role="menuitem"
                title={item.label}
                aria-label={item.label}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePick(item.type);
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-full text-lg transition-transform duration-150 hover:-translate-y-1 hover:scale-125 sm:h-9 sm:w-9 sm:text-xl ${
                  active ? `${item.bgClass} ring-2 ring-[#10B981]/25` : 'hover:bg-[#0B1411]'
                }`}
              >
                <span aria-hidden="true">{item.emoji}</span>
              </button>
            );
          })}
        </div>
      )}

      {variant === 'rail' ? (
        <button
          type="button"
          disabled={disabled}
          onClick={handleQuickClick}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onContextMenu={(e) => {
            e.preventDefault();
            setPickerOpen(true);
          }}
          aria-label={meta ? `${meta.label} reaction` : 'React to reel'}
          className="flex flex-col items-center gap-0.5 text-white sm:gap-1"
        >
          <span
            className={`relative flex h-10 w-10 items-center justify-center rounded-full border border-white/25 backdrop-blur-sm transition-transform active:scale-90 sm:h-11 sm:w-11 ${
              meta ? 'bg-[#12221B]/92 text-lg sm:text-xl' : 'bg-[#0B1A16]/45 text-white hover:bg-[#0B1A16]/65'
            }`}
          >
            {heartPulseKey > 0 && (
              <span
                key={`ring-${heartPulseKey}`}
                aria-hidden="true"
                className="animate-heart-ring pointer-events-none absolute inset-0 rounded-full border-2 border-[#D63649]"
              />
            )}
            {meta ? (
              <span
                key={`icon-${heartPulseKey}`}
                aria-hidden="true"
                className={heartPulseKey > 0 ? 'animate-heart-pulse inline-block' : 'inline-block'}
              >
                {meta.emoji}
              </span>
            ) : (
              <ThumbsUp className="h-[18px] w-[18px] sm:h-5 sm:w-5" />
            )}
          </span>
          {typeof count === 'number' && (
            <span className="font-mono text-[10px] font-semibold tabular-nums drop-shadow sm:text-[11px]">
              {count}
            </span>
          )}
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={handleQuickClick}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onContextMenu={(e) => {
            e.preventDefault();
            setPickerOpen(true);
          }}
          aria-label={
            meta
              ? `${meta.label} reaction`
              : defaultReaction === 'love'
              ? 'Heart reaction (with pulse and sound)'
              : 'React to post'
          }
          className={`relative inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors active:scale-95 sm:px-3 ${
            meta
              ? `${meta.colorClass} ${meta.bgClass}`
              : defaultReaction === 'love'
              ? 'text-[#CBD5E1] hover:bg-[#FDECEF] hover:text-[#D63649]'
              : 'text-[#CBD5E1] hover:bg-[#172B23]'
          }`}
        >
          {heartPulseKey > 0 && (
            <span
              key={`inline-burst-${heartPulseKey}`}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
            >
              <span className="animate-heart-ring absolute h-8 w-8 rounded-full border-2 border-[#D63649]/75" />
              <span className="animate-heart-spark-tl absolute h-1.5 w-1.5 rounded-full bg-[#D63649]" />
              <span className="animate-heart-spark-tr absolute h-1.5 w-1.5 rounded-full bg-[#FF6B81]" />
              <span className="animate-heart-spark-up absolute h-1.5 w-1.5 rounded-full bg-[#D4AF37]" />
              <span className="animate-heart-spark-side absolute h-1.5 w-1.5 rounded-full bg-[#D63649]" />
            </span>
          )}
          {meta ? (
            <>
              <span
                key={`inline-icon-${heartPulseKey}`}
                className={`text-base leading-none ${
                  heartPulseKey > 0 ? 'animate-heart-pulse inline-block' : 'inline-block'
                }`}
                aria-hidden="true"
              >
                {meta.emoji}
              </span>
              <span className={compact ? 'hidden sm:inline' : ''}>{meta.label}</span>
            </>
          ) : defaultReaction === 'love' ? (
            <>
              <Heart className="h-4 w-4 transition-transform group-hover:scale-110" />
              <span className={compact ? 'hidden sm:inline' : ''}>Love</span>
            </>
          ) : (
            <>
              <ThumbsUp className="h-4 w-4" />
              <span className={compact ? 'hidden sm:inline' : ''}>React</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}

interface ReactionSummaryProps {
  total: number;
  counts?: ReactionCounts;
  currentReaction?: ReactionType | null;
}

export function ReactionSummary({
  total,
  counts,
  currentReaction,
}: ReactionSummaryProps) {
  const [open, setOpen] = useState(false);

  if (total <= 0) return null;

  const entries = REACTIONS.map((r) => ({
    ...r,
    count: counts?.[r.type] || 0,
  }))
    .filter((e) => e.count > 0)
    .sort((a, b) => b.count - a.count);

  const fallbackMeta = getReactionMeta(currentReaction);
  const topIcons =
    entries.length > 0
      ? entries.slice(0, 3)
      : [fallbackMeta ?? REACTIONS[0]];

  return (
    <div className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-full py-0.5 text-xs text-[#94A3B8] transition-colors hover:text-[#F8FAFC]"
        aria-label="View reaction breakdown"
      >
        <span className="flex -space-x-1">
          {topIcons.map((r) => (
            <span
              key={r.type}
              className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[#12221B] bg-[#172B23] text-[11px] leading-none shadow-xs"
            >
              {r.emoji}
            </span>
          ))}
        </span>
        <span className="font-mono font-medium tabular-nums">{total.toLocaleString()}</span>
      </button>

      {open && (
        <div
          className="absolute bottom-full left-0 z-30 mb-1.5 min-w-[160px] rounded-2xl border border-[#244438] bg-[#12221B]/90 p-2.5 shadow-[0_10px_30px_rgba(18,60,50,0.16)]"
          onMouseLeave={() => setOpen(false)}
        >
          <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Reactions
          </p>
          {entries.length > 0 ? (
            <div className="space-y-1">
              {entries.map((item) => (
                <div
                  key={item.type}
                  className="flex items-center justify-between gap-3 rounded-lg px-1.5 py-1 text-xs"
                >
                  <span className="flex items-center gap-1.5 font-medium text-[#F0FDF4]">
                    <span>{item.emoji}</span>
                    {item.label}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[#F8FAFC]">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-1 text-xs text-[#94A3B8]">
              {total.toLocaleString()} total {total === 1 ? 'reaction' : 'reactions'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
