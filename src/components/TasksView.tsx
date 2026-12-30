import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Coins, Calendar, Gift } from 'lucide-react';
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
        showToast('Daily login claimed', 'success', `+${res.amount} virtual coins added to your wallet.`);
      } else {
        setDailyClaimedToday(true);
        showToast('Already claimed today', 'info', res.reason);
      }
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
        showToast('Task reward claimed', 'success', `+${task.rewardCoins} coins earned.`);
      } else {
        showToast('Could not claim reward', 'info', res.reason);
      }
    } finally {
      setClaimingId(null);
    }
  };

  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D6B76A]/45 bg-[#F5F0E4] text-[#9A782C]">
          <Gift className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-[#123C32]">Tasks & Challenges</h1>
        <p className="mt-2 text-sm text-[#68756E]">
          Sign in to complete daily challenges, claim your login bonus, and earn virtual coins.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 min-h-[44px] rounded-xl bg-[#123C32] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#164B3D]"
        >
          Sign in to start earning
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 lg:px-8 lg:py-8">
      <div className="flex flex-col gap-4 border-b border-[#DCE5DF] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#123C32] sm:text-3xl">
            Tasks & Challenges
          </h1>
          <p className="mt-1 text-sm text-[#68756E]">
            Complete verified activities to earn promotional virtual coins.
          </p>
        </div>

        <button
          type="button"
          disabled={dailyClaiming || dailyClaimedToday}
          onClick={() => void handleDailyClaim()}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 text-xs font-semibold transition-colors whitespace-nowrap ${
 dailyClaimedToday
 ? 'border border-[#26845F]/35 bg-[#EAF2ED] text-[#164B3D]'
 : 'bg-[#D6B76A] text-[#123C32] shadow-sm hover:bg-[#C9A858]'
 }`}
        >
          {dailyClaimedToday ? <CheckCircle2 className="h-4 w-4" /> : <Calendar className="h-4 w-4" />}
          {dailyClaimedToday ? 'Daily Bonus Claimed' : dailyClaiming ? 'Claiming...' : 'Claim Daily Login Bonus'}
        </button>
      </div>

      {loading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl bg-[#EEF2EF]" />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-[#DCE5DF] bg-white px-6 py-12 text-center shadow-[var(--vr-shadow)]">
          <p className="text-sm font-medium text-[#17251F]">No active tasks published yet</p>
          <p className="mt-1 text-xs text-[#68756E]">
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
                className="flex flex-col justify-between rounded-2xl border border-[#DCE5DF] bg-white p-5 shadow-[var(--vr-shadow)] transition-colors hover:border-[#C3D4CA]"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-[#68756E]">
                        {task.category.charAt(0).toUpperCase() + task.category.slice(1)} · {task.dailyLimit ? 'Daily' : 'One-time'} · Target {task.targetCount}
                      </p>
                      <h2 className="mt-1 font-display text-lg font-semibold text-[#123C32]">{task.title}</h2>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 rounded-lg border border-[#D6B76A]/40 bg-[#F5F0E4] px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-[#9A782C]">
                      <Coins className="h-3.5 w-3.5" />
                      +{task.rewardCoins}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-[#68756E]">
                    {task.description}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[#DCE5DF] pt-4">
                  <span className="text-xs text-[#84928B]">
                    Ends {task.endDate}
                  </span>
                  <button
                    type="button"
                    disabled={done || claimingId === task.id}
                    onClick={() => void handleClaimTask(task)}
                    className={`min-h-[38px] rounded-xl px-4 text-xs font-semibold transition-colors ${
 done
 ? 'border border-[#26845F]/30 bg-[#EAF2ED] text-[#164B3D]'
 : 'bg-[#123C32] text-white hover:bg-[#164B3D] disabled:opacity-60'
 }`}
                  >
                    {done ? 'Claimed' : claimingId === task.id ? 'Claiming...' : 'Claim Reward'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
