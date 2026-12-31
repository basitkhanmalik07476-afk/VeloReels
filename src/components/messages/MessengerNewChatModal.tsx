import { useEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, Clock, Search, X } from 'lucide-react';
import { ModalPortal } from '../ModalPortal.tsx';
import { Avatar } from '../Avatar.tsx';
import { TierBadge } from '../TierBadge.tsx';
import {
  formatLastActive,
  searchUsersForMessaging,
} from '../../lib/messagingDb.ts';
import type { PublicProfile, UserPresence } from '../../types.ts';

const RECENT_SEARCH_KEY = 'veloreels_recent_msg_searches_v1';

interface MessengerNewChatModalProps {
  open: boolean;
  myUid: string;
  blockedIds: Set<string>;
  presenceMap: Record<string, UserPresence>;
  onSelectUser: (user: PublicProfile) => void;
  onClose: () => void;
}

function loadRecentQueries(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecentQuery(q: string) {
  const clean = q.trim();
  if (clean.length < 2) return;
  try {
    const next = [clean, ...loadRecentQueries().filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function MessengerNewChatModal({
  open,
  myUid,
  blockedIds,
  presenceMap,
  onSelectUser,
  onClose,
}: MessengerNewChatModalProps) {
  const [queryText, setQueryText] = useState('');
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setRecent(loadRecentQueries());
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 60);
  }, [open]);

  // Debounced live Firestore user search
  useEffect(() => {
    if (!open || !myUid) return;
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void searchUsersForMessaging(queryText, myUid, blockedIds, 30)
        .then((list) => {
          if (!active) return;
          setResults(list);
          setActiveIndex(0);
        })
        .catch(() => {
          if (active) setResults([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, queryText, myUid, blockedIds]);

  const handleChoose = (user: PublicProfile) => {
    if (queryText.trim()) saveRecentQuery(queryText);
    onSelectUser(user);
    setQueryText('');
  };

  const statusText = useMemo(() => {
    return (uid: string) => {
      const p = presenceMap[uid];
      return p && p.showOnlineStatus && p.online ? 'Active now' : formatLastActive(p);
    };
  }, [presenceMap]);

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      ariaLabel="New message"
      align="bottom-sheet"
      zIndexClass="z-[115]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up flex max-h-[84dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#10B981]/25 bg-[#12221B] text-[#F8FAFC] shadow-2xl sm:max-w-md sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 bg-[#064E3B]/60 px-5 py-4">
          <div>
            <h2 className="font-display text-sm font-bold text-[#F8FAFC]">New Message</h2>
            <p className="text-[11px] text-[#94A3B8]">Find creators by name or @username</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new message modal"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-white/10 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              ref={inputRef}
              type="search"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveIndex((i) => Math.min(i + 1, Math.max(0, results.length - 1)));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveIndex((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter' && results[activeIndex]) {
                  e.preventDefault();
                  handleChoose(results[activeIndex]);
                } else if (e.key === 'Escape') {
                  onClose();
                }
              }}
              placeholder="Search people by name or @username..."
              className="w-full rounded-full border border-white/10 bg-[#0B1411] py-2.5 pl-10 pr-9 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8] focus:border-[#10B981] focus:outline-none"
            />
            {queryText && (
              <button
                type="button"
                onClick={() => setQueryText('')}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {!queryText && recent.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] text-[#94A3B8]">
                <Clock className="h-3 w-3" /> Recent:
              </span>
              {recent.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setQueryText(q)}
                  className="rounded-full border border-white/10 bg-[#0B1411] px-2.5 py-0.5 text-[10px] text-[#F8FAFC] hover:border-[#10B981]/50 hover:text-[#10B981]"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {loading ? (
            <div className="space-y-2 p-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-white/5" />
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-[#F8FAFC]">No users found</p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Try a different name or username. Blocked accounts are hidden automatically.
              </p>
            </div>
          ) : (
            <ul className="space-y-1" role="listbox" aria-label="Search results">
              {results.map((user, idx) => {
                const isOnline = Boolean(presenceMap[user.uid]?.showOnlineStatus && presenceMap[user.uid]?.online);
                const label = statusText(user.uid);
                return (
                  <li key={user.uid} role="option" aria-selected={idx === activeIndex}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleChoose(user)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                        idx === activeIndex
                          ? 'bg-[#064E3B]/70 ring-1 ring-[#10B981]/35'
                          : 'hover:bg-white/5'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <Avatar src={user.avatarUrl} name={user.displayName} size="md" />
                        {isOnline && (
                          <span
                            className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#12221B] bg-[#10B981]"
                            aria-label="Online"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[#F8FAFC]">
                            {user.displayName}
                          </span>
                          {user.isVerified && (
                            <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-label="Verified" />
                          )}
                          {user.activeTier && (
                            <TierBadge tier={user.activeTier} size="xs" interactive={false} />
                          )}
                        </div>
                        <p className="truncate text-xs text-[#94A3B8]">
                          @{user.username}
                          {label ? ` · ${label}` : ''}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
