import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Globe,
  Heart,
  Lock,
  Megaphone,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  addCommunityPostComment,
  createCommunity,
  createCommunityPost,
  deleteCommunityPost,
  joinCommunity,
  leaveCommunity,
  listCommunities,
  listCommunityMembers,
  listCommunityPosts,
  listCommunityRequests,
  reviewCommunityRequest,
  toggleCommunityPostLike,
  updateCommunityAnnouncement,
} from '../lib/expansionDb.ts';
import type {
  CommunityJoinRequest,
  CommunityMember,
  CommunityPost,
  CommunityRecord,
} from '../lib/expansionTypes.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { Avatar } from './Avatar.tsx';

export function CommunitiesView() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [communities, setCommunities] = useState<CommunityRecord[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<CommunityRecord | null>(null);
  const [members, setMembers] = useState<CommunityMember[]>([]);
  const [requests, setRequests] = useState<CommunityJoinRequest[]>([]);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [newPost, setNewPost] = useState('');
  const [announcementDraft, setAnnouncementDraft] = useState('');
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', category: 'Creators', privacy: 'public' as 'public' | 'private', rules: '' });
  const [subTab, setSubTab] = useState<'feed' | 'members' | 'requests'>('feed');

  const loadList = async () => {
    try {
      setCommunities(await listCommunities());
    } catch {
      setCommunities([]);
    }
  };

  useEffect(() => {
    void loadList();
  }, []);

  const openCommunity = async (comm: CommunityRecord) => {
    setSelected(comm);
    setSubTab('feed');
    setAnnouncementDraft(comm.announcement || '');
    const mems = await listCommunityMembers(comm.id).catch(() => []);
    setMembers(mems);
    const isOwner = profile?.uid === comm.ownerUid;
    if (isOwner) {
      setRequests(await listCommunityRequests(comm.id).catch(() => []));
    } else {
      setRequests([]);
    }
    const isMember = Boolean(profile && mems.some((m) => m.uid === profile.uid));
    if (comm.privacy === 'public' || isMember || isOwner) {
      setPosts(await listCommunityPosts(comm.id).catch(() => []));
    } else {
      setPosts([]);
    }
  };

  const handleCreate = async () => {
    if (!profile) {
      showToast('Sign in required', 'info');
      return;
    }
    if (form.name.trim().length < 2) {
      showToast('Name too short', 'error');
      return;
    }
    try {
      const created = await createCommunity(profile, form);
      setCommunities((prev) => [created, ...prev]);
      setCreateOpen(false);
      setForm({ name: '', description: '', category: 'Creators', privacy: 'public', rules: '' });
      showToast('Community created!', 'success', created.name);
      await openCommunity(created);
    } catch (err) {
      showToast('Could not create community', 'error', err instanceof Error ? err.message : 'Retry.');
    }
  };

  const filtered = communities.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q) || c.description.toLowerCase().includes(q);
  });

  if (selected) {
    const isOwner = profile?.uid === selected.ownerUid;
    const isMember = Boolean(profile && members.some((m) => m.uid === profile.uid));
    const canViewContent = selected.privacy === 'public' || isMember || isOwner;

    return (
      <div className="mx-auto max-w-3xl px-4 py-6">
        <button
          type="button"
          onClick={() => setSelected(null)}
          className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#6EE7B7] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> All Communities
        </button>

        <div className="overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 shadow-xs">
          <div className="bg-gradient-to-r from-[#064E3B] via-[#0F5132] to-[#022C22] p-6 text-white">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold">
                  {selected.privacy === 'private' ? <Lock className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                  {selected.privacy} · {selected.category}
                </div>
                <h1 className="mt-2 font-display text-2xl font-bold">{selected.name}</h1>
                <p className="mt-1 text-sm text-[#D8EAE0]">{selected.description}</p>
                <p className="mt-2 text-xs text-[#D4AF37]">
                  {members.length || selected.membersCount} member{(members.length || selected.membersCount) === 1 ? '' : 's'} · Founded by @{selected.ownerUsername}
                </p>
              </div>
              {profile && !isOwner && (
                <button
                  type="button"
                  onClick={async () => {
                    if (isMember) {
                      await leaveCommunity(selected.id, profile.uid);
                      setMembers((prev) => prev.filter((m) => m.uid !== profile.uid));
                      showToast('Left community', 'info');
                    } else {
                      const res = await joinCommunity(selected, profile);
                      if (res === 'joined') {
                        await openCommunity(selected);
                        showToast('Joined community!', 'success');
                      } else {
                        showToast('Join request sent', 'success', 'Waiting for owner approval.');
                      }
                    }
                  }}
                  className={`rounded-full px-4 py-2 text-xs font-semibold ${
                    isMember ? 'bg-white/15 text-white' : 'bg-[#D4AF37] text-[#022C22]'
                  }`}
                >
                  {isMember ? 'Leave' : selected.privacy === 'private' ? 'Request to Join' : 'Join Community'}
                </button>
              )}
            </div>
          </div>

          {selected.announcement && (
            <div className="flex items-start gap-2 border-b border-[#244438] bg-[#10B981]/14 px-5 py-3 text-xs text-[#6EE7B7]">
              <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
              <span><strong>Announcement:</strong> {selected.announcement}</span>
            </div>
          )}

          <div className="flex gap-2 border-b border-[#244438] bg-[#0B1411] px-5 py-2.5">
            {(['feed', 'members', ...(isOwner ? ['requests'] : [])] as Array<'feed' | 'members' | 'requests'>).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSubTab(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                  subTab === t ? 'bg-[#064E3B] text-white' : 'text-[#94A3B8] hover:bg-[#12221B]/90'
                }`}
              >
                {t} {t === 'requests' && requests.length > 0 ? `(${requests.length})` : ''}
              </button>
            ))}
          </div>

          <div className="p-5">
            {!canViewContent ? (
              <div className="py-12 text-center text-sm text-[#94A3B8]">
                <Lock className="mx-auto mb-2 h-8 w-8 text-[#6EE7B7]/40" />
                This is a private community. Request membership to view posts.
              </div>
            ) : subTab === 'feed' ? (
              <div className="space-y-4">
                {isOwner && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={announcementDraft}
                      onChange={(e) => setAnnouncementDraft(e.target.value)}
                      placeholder="Set pinned announcement..."
                      className="vr-input flex-1 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await updateCommunityAnnouncement(selected.id, announcementDraft);
                        setSelected({ ...selected, announcement: announcementDraft });
                        showToast('Announcement updated', 'success');
                      }}
                      className="rounded-lg bg-[#064E3B] px-3 text-xs font-semibold text-white"
                    >
                      Pin
                    </button>
                  </div>
                )}

                {isMember && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newPost}
                      onChange={(e) => setNewPost(e.target.value)}
                      placeholder="Share an update with this community..."
                      className="vr-input flex-1 px-3.5 py-2.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!profile || !newPost.trim()) return;
                        const p = await createCommunityPost(selected.id, profile, newPost);
                        setPosts((prev) => [p, ...prev]);
                        setNewPost('');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#064E3B] px-4 text-xs font-semibold text-white"
                    >
                      <Send className="h-3.5 w-3.5" /> Post
                    </button>
                  </div>
                )}

                {posts.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#94A3B8]">No posts yet. Start the discussion!</p>
                ) : (
                  posts.map((post) => {
                    const liked = Boolean(profile && (post.likedBy || []).includes(profile.uid));
                    return (
                      <div key={post.id} className="rounded-xl border border-[#244438] p-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Avatar src={post.authorAvatarUrl || ''} name={post.authorDisplayName} size="sm" />
                            <div>
                              <p className="text-xs font-semibold text-[#6EE7B7]">{post.authorDisplayName}</p>
                              <p className="text-[11px] text-[#94A3B8]">@{post.authorUsername}</p>
                            </div>
                          </div>
                          {(isOwner || profile?.uid === post.authorUid) && (
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteCommunityPost(selected.id, post.id);
                                setPosts((prev) => prev.filter((x) => x.id !== post.id));
                              }}
                              className="text-red-500 hover:text-red-300"
                              aria-label="Delete post"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        <p className="mt-2.5 text-sm leading-relaxed text-[#F0FDF4]">{post.body}</p>
                        <div className="mt-3 flex items-center gap-4 text-xs text-[#94A3B8]">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!profile) return;
                              await toggleCommunityPostLike(selected.id, post, profile.uid);
                              setPosts((prev) =>
                                prev.map((x) =>
                                  x.id === post.id
                                    ? {
                                        ...x,
                                        likedBy: liked
                                          ? (x.likedBy || []).filter((u) => u !== profile.uid)
                                          : [...(x.likedBy || []), profile.uid],
                                        likesCount: liked ? Math.max(0, x.likesCount - 1) : x.likesCount + 1,
                                      }
                                    : x
                                )
                              );
                            }}
                            className={`inline-flex items-center gap-1 font-medium ${liked ? 'text-rose-600' : ''}`}
                          >
                            <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-rose-600' : ''}`} />
                            {post.likesCount || 0}
                          </button>
                          <span>{(post.comments || []).length} replies</span>
                        </div>
                        {(post.comments || []).length > 0 && (
                          <div className="mt-3 space-y-1.5 border-t border-[#244438] pt-2.5">
                            {(post.comments || []).map((c) => (
                              <p key={c.id} className="text-xs text-[#4E5C55]">
                                <strong className="text-[#6EE7B7]">@{c.authorUsername}:</strong> {c.body}
                              </p>
                            ))}
                          </div>
                        )}
                        {isMember && (
                          <div className="mt-2.5 flex gap-2">
                            <input
                              type="text"
                              value={commentDrafts[post.id] || ''}
                              onChange={(e) => setCommentDrafts((p) => ({ ...p, [post.id]: e.target.value }))}
                              placeholder="Write a reply..."
                              className="vr-input flex-1 px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (!profile || !commentDrafts[post.id]?.trim()) return;
                                await addCommunityPostComment(selected.id, post, profile, commentDrafts[post.id]);
                                setPosts((prev) =>
                                  prev.map((x) =>
                                    x.id === post.id
                                      ? {
                                          ...x,
                                          comments: [
                                            ...(x.comments || []),
                                            { id: String(Date.now()), authorUid: profile.uid, authorUsername: profile.username, body: commentDrafts[post.id], createdAtIso: new Date().toISOString() },
                                          ],
                                        }
                                      : x
                                  )
                                );
                                setCommentDrafts((p) => ({ ...p, [post.id]: '' }));
                              }}
                              className="rounded-lg bg-[#172B23] px-2.5 py-1 text-[11px] font-semibold text-[#6EE7B7]"
                            >
                              Reply
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : subTab === 'members' ? (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {members.map((m) => (
                  <div key={m.uid} className="flex items-center justify-between rounded-xl border border-[#244438] p-3">
                    <div className="flex items-center gap-2.5">
                      <Avatar src={m.avatarUrl || ''} name={m.displayName} size="sm" />
                      <div>
                        <p className="text-xs font-semibold text-[#F0FDF4]">{m.displayName}</p>
                        <p className="text-[11px] text-[#94A3B8]">@{m.username}</p>
                      </div>
                    </div>
                    <span className="rounded-md bg-[#172B23] px-2 py-0.5 text-[10px] font-semibold capitalize text-[#6EE7B7]">{m.role}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {requests.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#94A3B8]">No pending membership requests.</p>
                ) : (
                  requests.map((r) => (
                    <div key={r.uid} className="flex items-center justify-between rounded-xl border border-[#244438] p-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar src={r.avatarUrl || ''} name={r.displayName} size="sm" />
                        <div>
                          <p className="text-xs font-semibold text-[#F0FDF4]">{r.displayName}</p>
                          <p className="text-[11px] text-[#94A3B8]">@{r.username}</p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await reviewCommunityRequest(selected.id, r, true);
                            setRequests((prev) => prev.filter((x) => x.uid !== r.uid));
                            await openCommunity(selected);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#064E3B] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          <Check className="h-3 w-3" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await reviewCommunityRequest(selected.id, r, false);
                            setRequests((prev) => prev.filter((x) => x.uid !== r.uid));
                          }}
                          className="rounded-lg border border-[#244438] px-2.5 py-1 text-[11px] text-[#94A3B8]"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-[#064E3B] via-[#0F5132] to-[#022C22] p-6 text-white shadow-sm">
        <div>
          <h1 className="font-display text-2xl font-bold">VeloReels Communities</h1>
          <p className="mt-1 text-sm text-[#D8EAE0]">Create public or private groups, pin announcements, and discuss ideas together.</p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#D4AF37] px-4 py-2.5 text-xs font-bold text-[#022C22]"
        >
          <Plus className="h-4 w-4" /> Create Community
        </button>
      </div>

      <div className="relative mb-5">
        <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#94A3B8]" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search communities by name or category..."
          className="vr-input w-full py-2.5 pl-10 pr-4 text-sm"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-12 text-center">
          <Users className="mx-auto mb-3 h-10 w-10 text-[#6EE7B7]/35" />
          <p className="text-sm font-semibold text-[#6EE7B7]">No communities yet</p>
          <p className="mt-1 text-xs text-[#94A3B8]">Start the first creator circle on VeloReels.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((comm) => (
            <button
              key={comm.id}
              type="button"
              onClick={() => openCommunity(comm)}
              className="flex flex-col rounded-2xl border border-[#244438] bg-[#12221B]/90 p-5 text-left transition-all hover:border-[#10B981] hover:shadow-md"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#172B23] px-2.5 py-0.5 text-[10px] font-semibold uppercase text-[#6EE7B7]">
                  {comm.privacy === 'private' ? <Lock className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                  {comm.privacy}
                </span>
                <span className="text-[11px] font-medium text-[#94A3B8]">{comm.category}</span>
              </div>
              <h3 className="mt-3 font-display text-base font-bold text-[#6EE7B7]">{comm.name}</h3>
              <p className="mt-1 line-clamp-2 flex-1 text-xs text-[#94A3B8]">{comm.description}</p>
              <div className="mt-4 flex items-center justify-between border-t border-[#244438] pt-3 text-[11px] text-[#94A3B8]">
                <span>{comm.membersCount || 1} members</span>
                <span className="font-semibold text-[#6EE7B7]">Open →</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#022C22]/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-t-2xl border border-[#244438] bg-[#12221B]/90 p-5 shadow-2xl sm:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#6EE7B7]">Create Community</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-full p-1.5 hover:bg-[#0B1411]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Community Name" className="vr-input w-full px-3 py-2 text-xs" />
              <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What is this community about?" className="vr-input w-full resize-none px-3 py-2 text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Category" className="vr-input px-3 py-2 text-xs" />
                <select value={form.privacy} onChange={(e) => setForm({ ...form, privacy: e.target.value as 'public' | 'private' })} className="vr-input px-3 py-2 text-xs">
                  <option value="public">Public</option>
                  <option value="private">Private (approval required)</option>
                </select>
              </div>
              <textarea rows={2} value={form.rules} onChange={(e) => setForm({ ...form, rules: e.target.value })} placeholder="Community rules (optional)" className="vr-input w-full resize-none px-3 py-2 text-xs" />
              <button type="button" onClick={handleCreate} className="w-full rounded-full bg-[#064E3B] py-2.5 text-xs font-semibold text-white">
                Launch Community
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
