import { useEffect, useState } from 'react';
import { Heart, Search, UserMinus, UserPlus, X } from 'lucide-react';
import {
  addCloseFriend,
  listCloseFriends,
  removeCloseFriend,
} from '../lib/expansionDb.ts';
import type { CloseFriendRecord } from '../lib/expansionTypes.ts';
import { listPublicCreators } from '../lib/db.ts';
import type { PublicProfile } from '../types.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { Avatar } from './Avatar.tsx';

interface CloseFriendsModalProps {
  open: boolean;
  onClose: () => void;
}

export function CloseFriendsModal({ open, onClose }: CloseFriendsModalProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [friends, setFriends] = useState<CloseFriendRecord[]>([]);
  const [candidates, setCandidates] = useState<PublicProfile[]>([]);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!open || !profile?.uid) return;
    Promise.all([
      listCloseFriends(profile.uid).catch(() => []),
      listPublicCreators(30).catch(() => []),
    ]).then(([cf, cand]) => {
      setFriends(cf);
      setCandidates(cand.filter((u) => u.uid !== profile.uid));
    });
  }, [open, profile?.uid]);

  if (!open || !profile) return null;

  const friendUids = new Set(friends.map((f) => f.uid));
  const filtered = candidates.filter((c) => {
    if (c.uid === profile.uid) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return c.username.toLowerCase().includes(q) || c.displayName.toLowerCase().includes(q);
  });

  const handleAdd = async (user: PublicProfile) => {
    await addCloseFriend(profile.uid, user);
    setFriends((prev) => [...prev, { uid: user.uid, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl }]);
    showToast('Added to Close Friends', 'success', `@${user.username} can now view your exclusive stories.`);
  };

  const handleRemove = async (friendUid: string) => {
    await removeCloseFriend(profile.uid, friendUid);
    setFriends((prev) => prev.filter((f) => f.uid !== friendUid));
    showToast('Removed from Close Friends', 'info');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#022C22]/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Close Friends">
      <div className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#244438] bg-[#12221B]/90 shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between bg-[#064E3B] px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <Heart className="h-4 w-4 text-[#10B981]" />
            <div>
              <h2 className="font-display text-base font-semibold">Close Friends</h2>
              <p className="text-[11px] text-[#D8EAE0]">Private list — only you can see or edit this</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2 hover:bg-white/20">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[#244438] p-3">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#94A3B8]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search people by name or @username"
              className="vr-input w-full py-2 pl-9 pr-3 text-xs"
            />
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {friends.length > 0 && (
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#6EE7B7]">
                In your list ({friends.length})
              </h3>
              <div className="space-y-2">
                {friends.map((f) => (
                  <div key={f.uid} className="flex items-center justify-between rounded-xl border border-[#10B981]/30 bg-[#10B981]/14 px-3 py-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={f.avatarUrl || ''} name={f.displayName} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#6EE7B7]">{f.displayName}</p>
                        <p className="truncate text-[11px] text-[#94A3B8]">@{f.username}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemove(f.uid)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-[#12221B]/90 px-2.5 py-1 text-[11px] font-semibold text-red-300"
                    >
                      <UserMinus className="h-3 w-3" /> Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
              Add People
            </h3>
            <div className="space-y-2">
              {filtered.filter((c) => !friendUids.has(c.uid)).map((c) => (
                <div key={c.uid} className="flex items-center justify-between rounded-xl border border-[#244438] px-3 py-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar src={c.avatarUrl} name={c.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#F0FDF4]">{c.displayName}</p>
                      <p className="truncate text-[11px] text-[#94A3B8]">@{c.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAdd(c)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#064E3B] px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    <UserPlus className="h-3 w-3" /> Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
