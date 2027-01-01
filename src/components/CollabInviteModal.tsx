import { useEffect, useState } from 'react';
import { Check, Handshake, Send, X } from 'lucide-react';
import {
  listMyCollabInvites,
  respondCollabInvite,
  sendCollabInvite,
} from '../lib/expansionDb.ts';
import { listPublicCreators } from '../lib/db.ts';
import type { CollabInvite } from '../lib/expansionTypes.ts';
import type { Post, PublicProfile } from '../types.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { Avatar } from './Avatar.tsx';

interface CollabInviteModalProps {
  open: boolean;
  onClose: () => void;
  post?: Post | null;
}

export function CollabInviteModal({ open, onClose, post }: CollabInviteModalProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [invites, setInvites] = useState<CollabInvite[]>([]);
  const [users, setUsers] = useState<PublicProfile[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !profile?.uid) return;
    listMyCollabInvites(profile.uid).then(setInvites).catch(() => {});
    if (post) {
      listPublicCreators(24)
        .then((list) => setUsers(list.filter((u) => u.uid !== profile.uid)))
        .catch(() => {});
    }
  }, [open, profile?.uid, post]);

  if (!open || !profile) return null;

  const handleInvite = async (target: PublicProfile) => {
    if (!post) return;
    setBusy(true);
    try {
      await sendCollabInvite({
        postId: post.id,
        inviter: profile,
        invitee: target,
        captionPreview: post.caption || 'VeloReels Post',
      });
      showToast('Invite sent', 'success', `Waiting for @${target.username} to accept.`);
      onClose();
    } catch (err) {
      showToast('Could not send invite', 'error', err instanceof Error ? err.message : 'Retry later.');
    } finally {
      setBusy(false);
    }
  };

  const handleRespond = async (inv: CollabInvite, accept: boolean) => {
    setBusy(true);
    try {
      await respondCollabInvite(inv, accept, profile);
      setInvites((prev) => prev.map((i) => (i.id === inv.id ? { ...i, status: accept ? 'accepted' : 'declined' } : i)));
      showToast(accept ? 'Collaboration accepted' : 'Collaboration declined', accept ? 'success' : 'info');
    } finally {
      setBusy(false);
    }
  };

  const filtered = users.filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q);
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#022C22]/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Collaborations">
      <div className="flex max-h-[84vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#244438] bg-[#12221B]/90 shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between bg-[#064E3B] px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <Handshake className="h-4 w-4 text-[#D4AF37]" />
            <h2 className="font-display text-base font-semibold">
              {post ? 'Invite Collaborator' : 'Collaboration Invites'}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2 hover:bg-white/20">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {post ? (
            <>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search creators to collaborate with..."
                className="vr-input w-full px-3 py-2 text-xs"
              />
              <div className="space-y-2">
                {filtered.map((u) => (
                  <div key={u.uid} className="flex items-center justify-between rounded-xl border border-[#244438] px-3 py-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#F0FDF4]">{u.displayName}</p>
                        <p className="truncate text-[11px] text-[#94A3B8]">@{u.username}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleInvite(u)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#064E3B] px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      <Send className="h-3 w-3" /> Invite
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : invites.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#94A3B8]">No collaboration invites yet.</p>
          ) : (
            <div className="space-y-2.5">
              {invites.map((inv) => (
                <div key={inv.id} className="rounded-xl border border-[#244438] p-3">
                  <p className="text-xs font-semibold text-[#064E3B]">
                    @{inv.inviterUsername} invited you to collaborate
                  </p>
                  <p className="mt-1 line-clamp-2 text-[11px] text-[#94A3B8]">{inv.captionPreview}</p>
                  {inv.status === 'pending' ? (
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRespond(inv, true)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#064E3B] px-3 py-1 text-[11px] font-semibold text-white"
                      >
                        <Check className="h-3 w-3" /> Accept
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRespond(inv, false)}
                        className="rounded-lg border border-[#244438] px-3 py-1 text-[11px] font-medium text-[#94A3B8]"
                      >
                        Decline
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2 text-[11px] font-semibold capitalize text-[#34D399]">{inv.status}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
