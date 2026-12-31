import { useEffect, useMemo, useState } from 'react';
import { Ban, Search, ShieldCheck, X } from 'lucide-react';
import { ModalPortal } from '../ModalPortal.tsx';
import { Avatar } from '../Avatar.tsx';
import { listBlockedProfiles, unblockUser } from '../../lib/messagingDb.ts';
import type { PublicProfile } from '../../types.ts';
import { MessengerConfirmDialog } from './MessengerConfirmDialog.tsx';

interface MessengerBlockedModalProps {
  open: boolean;
  myUid: string;
  onClose: () => void;
  onUnblocked: (uid: string) => void;
  onToast: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

export function MessengerBlockedModal({
  open,
  myUid,
  onClose,
  onUnblocked,
  onToast,
}: MessengerBlockedModalProps) {
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [confirmTarget, setConfirmTarget] = useState<PublicProfile | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !myUid) return;
    let active = true;
    setLoading(true);
    void listBlockedProfiles(myUid)
      .then((list) => {
        if (active) setProfiles(list);
      })
      .catch(() => {
        if (active) onToast('Could not load blocked users', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, myUid, onToast]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@/, '');
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q)
    );
  }, [profiles, search]);

  const handleConfirmUnblock = async () => {
    if (!confirmTarget) return;
    setBusy(true);
    try {
      await unblockUser(myUid, confirmTarget.uid);
      setProfiles((prev) => prev.filter((p) => p.uid !== confirmTarget.uid));
      onUnblocked(confirmTarget.uid);
      onToast(`Unblocked @${confirmTarget.username}`, 'success');
      setConfirmTarget(null);
    } catch {
      onToast('Could not unblock user', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalPortal
        open={open}
        onClose={onClose}
        ariaLabel="Blocked users"
        align="bottom-sheet"
        zIndexClass="z-[115]"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="animate-sheet-up flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#10B981]/25 bg-[#12221B] text-[#F8FAFC] shadow-2xl sm:max-w-md sm:rounded-2xl"
        >
          <div className="flex items-center justify-between border-b border-white/10 bg-[#064E3B]/60 px-5 py-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
                <Ban className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate font-display text-sm font-bold text-[#F8FAFC]">
                  Blocked Users
                </h2>
                <p className="text-[11px] text-[#94A3B8]">
                  Blocked accounts cannot message you or send requests
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close blocked users"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="border-b border-white/10 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search blocked users..."
                className="w-full rounded-full border border-white/10 bg-[#0B1411] py-2 pl-9 pr-8 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8] focus:border-[#10B981] focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
            {loading ? (
              <div className="space-y-2.5">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-xl bg-white/5" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#10B981]/15 text-[#10B981]">
                  <ShieldCheck className="h-6 w-6" />
                </span>
                <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">
                  {search ? 'No matching blocked accounts' : 'No blocked users'}
                </p>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  {search
                    ? 'Try a different name or username.'
                    : 'Accounts you block will appear here for easy management.'}
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {filtered.map((user) => (
                  <li
                    key={user.uid}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0B1411]/70 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar src={user.avatarUrl} name={user.displayName} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#F8FAFC]">
                          {user.displayName}
                        </p>
                        <p className="truncate text-[11px] text-[#94A3B8]">@{user.username}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(user)}
                      className="shrink-0 rounded-lg border border-[#10B981]/40 bg-[#064E3B]/50 px-3 py-1.5 text-[11px] font-semibold text-[#10B981] transition-colors hover:bg-[#10B981] hover:text-[#022C22]"
                    >
                      Unblock
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </ModalPortal>

      <MessengerConfirmDialog
        open={Boolean(confirmTarget)}
        title={`Unblock @${confirmTarget?.username || ''}?`}
        description="They will be able to message you again based on your privacy settings. Old declined requests and deleted conversations will not be automatically restored."
        confirmLabel="Unblock user"
        tone="primary"
        busy={busy}
        onConfirm={handleConfirmUnblock}
        onClose={() => setConfirmTarget(null)}
      />
    </>
  );
}
