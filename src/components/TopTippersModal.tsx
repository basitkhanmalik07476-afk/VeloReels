import { useCallback, useEffect, useState } from 'react';
import { Coins, Crown, Medal, Sparkles, Trophy, X } from 'lucide-react';
import { listTopTippers } from '../lib/db.ts';
import type { TipperStat } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { ModalPortal } from './ModalPortal.tsx';

interface TopTippersModalProps {
  open: boolean;
  onClose: () => void;
  currentUid?: string;
  isAdmin?: boolean;
  onViewCreator?: (uid: string) => void;
  onExploreReels?: () => void;
}

const RANK_STYLE = [
  {
    ring: 'border-[#D4AF37] bg-gradient-to-b from-[#FAF3DC] via-[#FFFDF7] to-[#12221B] shadow-[0_10px_28px_rgba(214,183,106,0.22)]',
    badge: 'bg-gradient-to-br from-[#F5E0A3] via-[#D4AF37] to-[#B89124] text-[#F8FAFC]',
    avatarRing: 'ring-[#D4AF37]',
    order: 'sm:order-2 sm:-translate-y-2',
    label: 'Champion',
  },
  {
    ring: 'border-[#C5D1CC] bg-gradient-to-b from-[#F2F6F4] to-[#12221B]',
    badge: 'bg-gradient-to-br from-[#E7ECEA] via-[#CBD5D1] to-[#98A6A0] text-[#F0FDF4]',
    avatarRing: 'ring-[#B4C1BC]',
    order: 'sm:order-1',
    label: 'Runner-Up',
  },
  {
    ring: 'border-[#D9B69A] bg-gradient-to-b from-[#FAF1E8] to-[#12221B]',
    badge: 'bg-gradient-to-br from-[#F2D5BC] via-[#CD966C] to-[#9E6A43] text-white',
    avatarRing: 'ring-[#CD966C]',
    order: 'sm:order-3',
    label: 'Third Place',
  },
] as const;

export function TopTippersModal({
  open,
  onClose,
  currentUid,
  isAdmin = false,
  onViewCreator,
  onExploreReels,
}: TopTippersModalProps) {
  const [tippers, setTippers] = useState<TipperStat[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listTopTippers(25, currentUid, isAdmin);
      setTippers(data);
    } catch {
      setError('Could not load the leaderboard right now. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [currentUid, isAdmin]);

  useEffect(() => {
    if (!open) return;
    void loadLeaderboard();
  }, [open, loadLeaderboard]);

  const podium = tippers.slice(0, 3);
  const rest = tippers.slice(3);
  const totalCoinsTipped = tippers.reduce((sum, t) => sum + t.totalCoinsSent, 0);

  const handleSelectCreator = (uid: string) => {
    if (!onViewCreator) return;
    onClose();
    onViewCreator(uid);
  };

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      ariaLabel="Top Tippers Leaderboard"
      align="bottom-sheet"
      zIndexClass="z-[115]"
    >
      <div
        className="animate-sheet-up vr-shadow-modal flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#D4AF37]/55 bg-[#12221B]/90 text-[#F0FDF4] sm:max-h-[84dvh] sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#244438] sm:hidden" />

        {/* Header */}
        <div className="relative shrink-0 overflow-hidden bg-gradient-to-br from-[#064E3B] via-[#175142] to-[#10B981] px-5 pb-5 pt-5 text-white sm:px-6">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-[#D4AF37]/25 blur-2xl"
          />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/70 bg-gradient-to-br from-[#F7E7B8] via-[#D4AF37] to-[#B89124] text-[#F8FAFC] shadow-md">
                <Trophy className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate font-display text-xl font-bold tracking-tight text-white">
                  Top Tippers
                </h2>
                <p className="text-xs text-[#DCEBE3]">
                  Most generous supporters across VeloReels creators
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close leaderboard"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {!loading && tippers.length > 0 && (
            <div className="relative mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 backdrop-blur-xs">
                <p className="text-[10px] font-medium uppercase tracking-wider text-[#DCEBE3]">
                  Coins Tipped
                </p>
                <p className="mt-0.5 flex items-center gap-1 font-mono text-base font-bold tabular-nums text-[#F7E7B8]">
                  <Coins className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {totalCoinsTipped.toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 backdrop-blur-xs">
                <p className="text-[10px] font-medium uppercase tracking-wider text-[#DCEBE3]">
                  Ranked Supporters
                </p>
                <p className="mt-0.5 flex items-center gap-1 font-mono text-base font-bold tabular-nums text-white">
                  <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {tippers.length}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
          {loading ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="vr-skeleton h-32 rounded-2xl" />
                ))}
              </div>
              {[0, 1, 2].map((i) => (
                <div key={i} className="vr-skeleton h-14 rounded-xl" />
              ))}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#C94A4A]/25 bg-[#C94A4A]/5 px-6 py-10 text-center">
              <p className="text-sm font-semibold text-[#FCA5A5]">{error}</p>
              <button
                type="button"
                onClick={() => void loadLeaderboard()}
                className="mt-4 min-h-[40px] rounded-full bg-[#064E3B] px-5 text-xs font-semibold text-white hover:bg-[#064E3B]"
              >
                Retry
              </button>
            </div>
          ) : tippers.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#D4AF37]/45 bg-[#172B23]/85 px-6 py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D4AF37]/65 bg-[#12221B]/90 text-[#D4AF37] shadow-xs">
                <Trophy className="h-7 w-7" />
              </div>
              <h3 className="mt-4 font-display text-lg font-bold text-[#F8FAFC]">
                Be the first top tipper
              </h3>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#94A3B8]">
                No coin tips have been sent yet. Tip your favorite creators on Reels or video posts to claim the #1 crown.
              </p>
              {onExploreReels && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onExploreReels();
                  }}
                  className="mt-5 min-h-[42px] rounded-full bg-gradient-to-r from-[#064E3B] to-[#10B981] px-6 text-xs font-semibold text-white shadow-sm hover:brightness-105"
                >
                  Explore Reels
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Top 3 Podium */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:items-end sm:pt-2">
                {podium.map((tipper, idx) => {
                  const style = RANK_STYLE[idx];
                  const isMe = tipper.uid === currentUid;
                  return (
                    <button
                      key={tipper.uid}
                      type="button"
                      onClick={() => handleSelectCreator(tipper.uid)}
                      className={`group relative flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-transform hover:-translate-y-0.5 sm:flex-col sm:gap-2 sm:text-center ${style.ring} ${style.order}`}
                    >
                      <div className="relative shrink-0">
                        <Avatar
                          src={tipper.avatarUrl}
                          name={tipper.displayName}
                          size={idx === 0 ? 'lg' : 'md'}
                          className={`ring-2 ring-offset-2 ${style.avatarRing}`}
                        />
                        <span
                          className={`absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-bold shadow-sm ring-2 ring-[#0B1411] ${style.badge}`}
                        >
                          {idx === 0 ? (
                            <Crown className="h-3.5 w-3.5" />
                          ) : idx === 1 ? (
                            <Medal className="h-3.5 w-3.5" />
                          ) : (
                            idx + 1
                          )}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1 sm:w-full">
                        <p className="truncate text-sm font-bold text-[#F8FAFC] group-hover:underline">
                          {tipper.displayName}
                          {isMe ? ' (You)' : ''}
                        </p>
                        <p className="truncate text-[11px] text-[#94A3B8]">
                          @{tipper.username}
                        </p>
                        <p className="mt-1 inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums text-[#F3D986] sm:mt-1.5">
                          <Coins className="h-3.5 w-3.5 text-[#D4AF37]" />
                          {tipper.totalCoinsSent.toLocaleString()}
                        </p>
                        <p className="text-[10px] font-medium text-[#94A3B8]">
                          {tipper.tipsCount} {tipper.tipsCount === 1 ? 'tip' : 'tips'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Ranked List #4+ */}
              {rest.length > 0 && (
                <div className="overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90">
                  <ul className="divide-y divide-[#244438]">
                    {rest.map((tipper, i) => {
                      const rank = i + 4;
                      const isMe = tipper.uid === currentUid;
                      return (
                        <li key={tipper.uid}>
                          <button
                            type="button"
                            onClick={() => handleSelectCreator(tipper.uid)}
                            className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                              isMe ? 'bg-[#172B23]/85' : 'hover:bg-[#0B1411]'
                            }`}
                          >
                            <span className="w-6 shrink-0 text-center font-mono text-xs font-bold tabular-nums text-[#94A3B8]">
                              #{rank}
                            </span>
                            <Avatar
                              src={tipper.avatarUrl}
                              name={tipper.displayName}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                                {tipper.displayName}
                                {isMe ? ' (You)' : ''}
                              </p>
                              <p className="truncate text-[11px] text-[#94A3B8]">
                                @{tipper.username} · {tipper.tipsCount}{' '}
                                {tipper.tipsCount === 1 ? 'tip' : 'tips'}
                              </p>
                            </div>
                            <span className="inline-flex shrink-0 items-center gap-1 font-mono text-sm font-bold tabular-nums text-[#F3D986]">
                              <Coins className="h-3.5 w-3.5 text-[#D4AF37]" />
                              {tipper.totalCoinsSent.toLocaleString()}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="pb-safe-modal shrink-0 border-t border-[#244438] bg-[#12221B]/90 px-5 pt-3 sm:px-6 sm:pb-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] w-full rounded-full bg-[#064E3B] text-sm font-semibold text-white transition-colors hover:bg-[#064E3B]"
          >
            Close
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
