import { useEffect, useState } from 'react';
import { Forward, Search, X } from 'lucide-react';
import { ModalPortal } from '../ModalPortal.tsx';
import { Avatar } from '../Avatar.tsx';
import { searchUsersForMessaging } from '../../lib/messagingDb.ts';
import type { DirectMessage, PublicProfile } from '../../types.ts';

interface MessengerForwardModalProps {
  open: boolean;
  myUid: string;
  blockedIds: Set<string>;
  message: DirectMessage | null;
  onForward: (target: PublicProfile, msg: DirectMessage) => Promise<void>;
  onClose: () => void;
}

export function MessengerForwardModal({
  open,
  myUid,
  blockedIds,
  message,
  onForward,
  onClose,
}: MessengerForwardModalProps) {
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<PublicProfile[]>([]);
  const [sendingUid, setSendingUid] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !myUid) return;
    let active = true;
    const t = window.setTimeout(() => {
      void searchUsersForMessaging(search, myUid, blockedIds, 20).then((list) => {
        if (active) setUsers(list);
      });
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [open, search, myUid, blockedIds]);

  return (
    <ModalPortal
      open={open && Boolean(message)}
      onClose={onClose}
      ariaLabel="Forward message"
      align="center"
      zIndexClass="z-[125]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-pop flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#10B981]/25 bg-[#12221B] text-[#F8FAFC] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 bg-[#064E3B]/60 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Forward className="h-4 w-4 text-[#10B981]" />
            <h3 className="font-display text-sm font-bold">Forward Message</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close forward modal"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {message && (
          <div className="border-b border-white/10 bg-[#0B1411]/70 px-4 py-2.5">
            <p className="line-clamp-2 text-xs italic text-[#94A3B8]">“{message.body}”</p>
          </div>
        )}

        <div className="border-b border-white/10 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search recipient..."
              className="w-full rounded-full border border-white/10 bg-[#0B1411] py-2 pl-9 pr-4 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8] focus:border-[#10B981] focus:outline-none"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {users.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#94A3B8]">No users found.</p>
          ) : (
            <ul className="space-y-1">
              {users.map((u) => (
                <li
                  key={u.uid}
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 hover:bg-white/5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#F8FAFC]">{u.displayName}</p>
                      <p className="truncate text-[11px] text-[#94A3B8]">@{u.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={sendingUid === u.uid || !message}
                    onClick={async () => {
                      if (!message) return;
                      setSendingUid(u.uid);
                      try {
                        await onForward(u, message);
                        onClose();
                      } finally {
                        setSendingUid(null);
                      }
                    }}
                    className="shrink-0 rounded-lg bg-[#10B981] px-3 py-1.5 text-[11px] font-semibold text-[#022C22] hover:bg-[#34D399] disabled:opacity-50"
                  >
                    {sendingUid === u.uid ? 'Sending...' : 'Send'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
