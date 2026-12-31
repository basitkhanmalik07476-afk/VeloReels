import { useEffect, useState } from 'react';
import { Flame, CheckCircle2 } from 'lucide-react';
import { checkInDailyStreak, getDailyStreak } from '../lib/expansionDb.ts';
import type { DailyStreakRecord } from '../lib/expansionTypes.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';

export function DailyStreakCard() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [streak, setStreak] = useState<DailyStreakRecord | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!profile?.uid) return;
    getDailyStreak(profile.uid).then(setStreak).catch(() => {});
  }, [profile?.uid]);

  if (!profile) return null;

  const today = new Date().toISOString().slice(0, 10);
  const checkedInToday = streak?.lastCheckInDay === today;

  const handleCheckIn = async () => {
    setChecking(true);
    try {
      const next = await checkInDailyStreak(profile.uid);
      setStreak(next);
      showToast(`${next.currentStreak}-day streak active!`, 'success', 'Keep checking in daily to hit milestones.');
    } catch {
      showToast('Check-in failed', 'error');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#D4AF37]/40 bg-gradient-to-r from-[#064E3B] to-[#022C22] p-4 text-white">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#D4AF37]/20 text-[#D4AF37]">
          <Flame className="h-6 w-6" />
        </span>
        <div>
          <p className="font-display text-base font-bold">
            {streak?.currentStreak || 0} Day Activity Streak
          </p>
          <p className="text-[11px] text-[#D8EAE0]">
            Best: {streak?.longestStreak || 0} days · Total check-ins: {streak?.totalCheckIns || 0}
          </p>
        </div>
      </div>
      <button
        type="button"
        disabled={checkedInToday || checking}
        onClick={handleCheckIn}
        className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition-opacity ${
          checkedInToday ? 'bg-[#10B981]/25 text-[#10B981]' : 'bg-[#D4AF37] text-[#022C22] hover:opacity-90'
        }`}
      >
        <CheckCircle2 className="h-4 w-4" />
        {checkedInToday ? 'Checked in today' : checking ? 'Checking in...' : 'Check In'}
      </button>
    </div>
  );
}
