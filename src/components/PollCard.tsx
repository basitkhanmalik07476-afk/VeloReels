import { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Clock } from 'lucide-react';
import { castPollVote, getPoll, getUserPollVote } from '../lib/expansionDb.ts';
import type { PollRecord } from '../lib/expansionTypes.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';

interface PollCardProps {
  pollId: string;
  compact?: boolean;
}

export function PollCard({ pollId, compact = false }: PollCardProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [poll, setPoll] = useState<PollRecord | null>(null);
  const [myVotes, setMyVotes] = useState<number[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [voting, setVoting] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const p = await getPoll(pollId);
        if (!active || !p) return;
        setPoll(p);
        if (profile?.uid) {
          const v = await getUserPollVote(pollId, profile.uid);
          if (active) setMyVotes(v);
        }
      } catch {
        // ignore missing poll
      }
    })();
    return () => {
      active = false;
    };
  }, [pollId, profile?.uid]);

  if (!poll) return null;

  const hasVoted = Boolean(myVotes && myVotes.length > 0);
  const endsMs =
    poll.endsAt && typeof (poll.endsAt as { toMillis?: () => number }).toMillis === 'function'
      ? (poll.endsAt as { toMillis: () => number }).toMillis()
      : poll.endsAt instanceof Date
      ? poll.endsAt.getTime()
      : 0;
  const isExpired = endsMs > 0 && Date.now() > endsMs;
  const totalCount = Math.max(1, (poll.optionCounts || []).reduce((acc, n) => acc + (n || 0), 0));

  const toggleIdx = (idx: number) => {
    if (hasVoted || isExpired) return;
    if (poll.allowMultiple) {
      setSelected((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]));
    } else {
      setSelected([idx]);
    }
  };

  const handleVote = async () => {
    if (!profile) {
      showToast('Sign in to vote', 'info');
      return;
    }
    if (selected.length === 0) return;
    setVoting(true);
    try {
      const updated = await castPollVote({ pollId, voter: profile, selectedIndices: selected });
      setPoll(updated);
      setMyVotes(selected);
      showToast('Vote recorded', 'success');
    } catch (err) {
      showToast('Vote failed', 'error', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setVoting(false);
    }
  };

  return (
    <div className={`rounded-2xl border border-[#244438] bg-[#0B1411] ${compact ? 'p-3' : 'p-4'}`}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6EE7B7]">
            <BarChart3 className="h-3.5 w-3.5 text-[#10B981]" />
            {poll.allowMultiple ? 'Multi-choice Poll' : 'Poll'}
          </div>
          <p className="mt-0.5 text-sm font-semibold text-[#F0FDF4]">{poll.question}</p>
          {poll.description && <p className="mt-0.5 text-xs text-[#94A3B8]">{poll.description}</p>}
        </div>
        {isExpired && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#172B23] border border-[#244438] px-2 py-0.5 text-[10px] font-semibold text-[#94A3B8]">
            <Clock className="h-3 w-3" /> Ended
          </span>
        )}
      </div>

      <div className="space-y-2">
        {poll.options.map((opt, idx) => {
          const votes = poll.optionCounts?.[idx] || 0;
          const pct = poll.totalVotes > 0 ? Math.round((votes / totalCount) * 100) : 0;
          const chosen = hasVoted ? (myVotes || []).includes(idx) : selected.includes(idx);

          return (
            <button
              key={idx}
              type="button"
              disabled={hasVoted || isExpired}
              onClick={() => toggleIdx(idx)}
              className={`relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                chosen ? 'border-[#10B981] bg-[#12221B]/90 font-semibold text-[#6EE7B7]' : 'border-[#244438] bg-[#12221B]/90 text-[#F0FDF4] hover:border-[#10B981]'
              }`}
            >
              {(hasVoted || isExpired) && (
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 bg-[#10B981]/18 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              )}
              <div className="relative flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  {chosen && <CheckCircle2 className="h-3.5 w-3.5 text-[#6EE7B7]" />}
                  {opt}
                </span>
                {(hasVoted || isExpired) && (
                  <span className="font-mono text-[11px] font-semibold text-[#6EE7B7]">{pct}% ({votes})</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#94A3B8]">
        <span>{poll.totalVotes || 0} voter{poll.totalVotes === 1 ? '' : 's'}</span>
        {!hasVoted && !isExpired && (
          <button
            type="button"
            disabled={voting || selected.length === 0}
            onClick={handleVote}
            className="rounded-lg bg-[#064E3B] px-3 py-1 font-semibold text-white disabled:opacity-50"
          >
            {voting ? 'Voting...' : 'Submit Vote'}
          </button>
        )}
      </div>
    </div>
  );
}
