import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Coins, Calendar, Gift, Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  claimDailyLoginReward,
  claimTaskReward,
  listActiveTasks,
  listUserTaskCompletions,
} from '../lib/db.ts';
import { getDayKey } from '../lib/validation.ts';
import type { TaskCompletion, TaskItem } from '../types.ts';
import { CoinSuccessModal } from './CoinSuccessModal.tsx';

interface TasksViewProps {
  onOpenAuth: () => void;
}

export function TasksView({ onOpenAuth }: TasksViewProps) {
  const { profile, privateUser, refreshWallet } = useAuth();
  const { showToast } = useToast();

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [completions, setCompletions] = useState<TaskCompletion[]>([]);
  const [loading, setLoading] = useState(true);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [dailyClaiming, setDailyClaiming] = useState(false);
  const [dailyClaimedToday, setDailyClaimedToday] = useState(false);
  const [coinPopup, setCoinPopup] = useState<{
    open: boolean;
    amount: number;
    newBalance?: number;
    title: string;
    subtitle: string;
  }>({ open: false, amount: 0, title: 'Congratulations!', subtitle: '' });

  const today = getDayKey();

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      if (!profile) {
        setTasks([]);
        setCompletions([]);
        return;
      }
      const [active, done] = await Promise.all([
        listActiveTasks(),
        listUserTaskCompletions(profile.uid),
      ]);
      setTasks(active);
      setCompletions(done);
      setDailyClaimedToday(privateUser?.dailyLoginLastClaim === today);
    } catch {
      showToast('Could not load tasks', 'error');
    } finally {
      setLoading(false);
    }
  }, [profile, privateUser, today, showToast]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const isTaskCompleted = (task: TaskItem) => {
    return completions.some(
      (c) => c.taskId === task.id && (!task.dailyLimit || c.dayKey === today)
    );
  };

  const handleDailyClaim = async () => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    setDailyClaiming(true);
    try {
      const res = await claimDailyLoginReward(profile.uid);
      if (res.awarded) {
        setDailyClaimedToday(true);
        await refreshWallet();
        setCoinPopup({
          open: true,
          amount: res.amount,
          newBalance: res.newBalance,
          title: 'Congratulations!',
          subtitle: 'Daily login bonus collected and added to your wallet.',
        });
      } else if (res.alreadyClaimed) {
        setDailyClaimedToday(true);
        showToast('Already claimed today', 'info', res.reason);
      } else {
        showToast('Could not claim bonus', 'error', res.reason || 'Please try again.');
      }
    } catch {
      showToast('Could not claim bonus', 'error', 'Please check your connection and try again.');
    } finally {
      setDailyClaiming(false);
    }
  };

  const handleClaimTask = async (task: TaskItem) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    setClaimingId(task.id);
    try {
      const res = await claimTaskReward(task, profile.uid);
      if (res.claimed) {
        await refreshWallet();
        await loadTasks();
        setCoinPopup({
          open: true,
          amount: res.amount || task.rewardCoins,
          newBalance: res.newBalance,
          title: 'Congratulations!',
          subtitle: `"${task.title}" reward collected successfully.`,
        });
      } else {
        showToast('Could not claim reward', 'error', res.reason || 'Please try again.');
      }
    } catch {
      showToast('Could not claim reward', 'error', 'Please check your connection and try again.');
    } finally {
      setClaimingId(null);
    }
  };

  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D4AF37]/45 bg-[#D4AF37]/14 text-[#F3D986]">
          <Gift className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">Tasks & Challenges</h1>
        <p className="mt-2 text-sm text-[#94A3B8]">
          Sign in to complete daily challenges, claim your login bonus, and earn virtual coins.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 min-h-[44px] rounded-xl bg-[#064E3B] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#064E3B]"
        >
          Sign in to start earning
        </button>
      </div>
    );
  }

  return (
    <div className="animate-view-in mx-auto max-w-5xl px-4 py-6 lg:px-8 lg:py-8">
      <div className="flex flex-col gap-4 border-b border-[#244438] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="vr-page-title sm:text-3xl">
            Tasks & Challenges
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Complete verified activities to earn promotional virtual coins.
          </p>
        </div>

        <button
          type="button"
          disabled={dailyClaiming || dailyClaimedToday}
          onClick={() => void handleDailyClaim()}
          className={`vr-focus inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 text-xs font-semibold transition-all duration-150 ${
            dailyClaimedToday
              ? 'border border-[#10B981]/35 bg-[#172B23] text-[#E2F5EB]'
              : 'vr-btn-gold-shimmer text-[#F8FAFC]'
          }`}
        >
          {dailyClaimedToday ? (
            <CheckCircle2 className="h-4 w-4" strokeWidth={2} />
          ) : dailyClaiming ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} />
          ) : (
            <Calendar className="h-4 w-4" strokeWidth={1.9} />
          )}
          {dailyClaimedToday ? 'Daily Bonus Claimed' : dailyClaiming ? 'Claiming...' : 'Claim Daily Login Bonus'}
        </button>
      </div>

      {loading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="vr-skeleton h-32 rounded-2xl" />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <div className="vr-card mt-6 px-6 py-12 text-center">
          <p className="vr-card-title">No active tasks published yet</p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Administrators can create dynamic challenges or initialize starter tasks from the Admin Dashboard.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {tasks.map((task) => {
            const done = isTaskCompleted(task);
            return (
              <div
                key={task.id}
                className="vr-card vr-reward-card vr-card-enter flex flex-col justify-between p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-[#94A3B8]">
                        {task.category.charAt(0).toUpperCase() + task.category.slice(1)} · {task.dailyLimit ? 'Daily' : 'One-time'} · Target {task.targetCount}
                      </p>
                      <h2 className="mt-1 font-display text-lg font-semibold text-[#F8FAFC]">{task.title}</h2>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/14 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-[#F3D986]">
                      <Coins className="h-3.5 w-3.5" strokeWidth={1.9} />
                      +{task.rewardCoins}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-[#94A3B8]">
                    {task.description}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[#244438] pt-4">
                  <span className="text-xs text-[#7C9289]">
                    Ends {task.endDate}
                  </span>
                  <button
                    type="button"
                    disabled={done || claimingId === task.id}
                    onClick={() => void handleClaimTask(task)}
                    className={`vr-focus inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-all duration-150 ${
                      done
                        ? 'border border-[#10B981]/30 bg-[#172B23] text-[#E2F5EB]'
                        : 'vr-btn-primary disabled:opacity-60'
                    }`}
                  >
                    {claimingId === task.id && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />}
                    {done ? 'Claimed' : claimingId === task.id ? 'Claiming...' : 'Claim Reward'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <CoinSuccessModal
        open={coinPopup.open}
        onClose={() => setCoinPopup((prev) => ({ ...prev, open: false }))}
        amount={coinPopup.amount}
        newBalance={coinPopup.newBalance}
        title={coinPopup.title}
        subtitle={coinPopup.subtitle}
      />
    </div>
  );
}
