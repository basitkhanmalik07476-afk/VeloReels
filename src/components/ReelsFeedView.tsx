import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Ban,
  Bookmark,
  Check,
  ChevronDown,
  Coins,
  Copy,
  CornerDownRight,
  Edit3,
  Film,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Play,
  PlusSquare,
  Send,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useTierCache } from '../contexts/TierCacheContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { TierBadge } from './TierBadge.tsx';
import {
  addComment,
  blockUser,
  deleteComment,
  deletePost,
  getUserPostReaction,
  incrementShareCount,
  listBlockedIds,
  listComments,
  listFollowingIds,
  listGlobalFeedPosts,
  listSavedPostIds,
  listUserCommentReactions,
  recordEligibleView,
  setPostReaction,
  submitReport,
  toggleCommentReaction,
  toggleFollow,
  toggleSavePost,
  updateComment,
  updatePost,
} from '../lib/db.ts';
import { cleanupUnusedUpload } from '../lib/upload.ts';
import {
  FILTER_PRESETS,
  formatCompactNumber,
  formatTimestamp,
} from '../lib/validation.ts';
import {
  ASSET_IMAGES,
  isVideoPost,
  type Post,
  type PostComment,
  type PostVisibility,
  type ReactionType,
} from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { ReactionButton } from './ReactionPicker.tsx';
import { ShareSheetModal, buildPostShareUrl } from './ShareSheetModal.tsx';
import { ConfirmDeleteModal, PostEditModal } from './PostEditModal.tsx';
import { ModalPortal } from './ModalPortal.tsx';
import { TipCreatorModal } from './TipCreatorModal.tsx';

interface ReelsFeedViewProps {
  onOpenAuth: () => void;
  onNavigateCreate: () => void;
  onViewCreator: (uid: string) => void;
  onOpenRewards?: () => void;
  onBack?: () => void;
  initialPostId?: string | null;
  refreshSignal?: number;
}

export function ReelsFeedView({
  onOpenAuth,
  onNavigateCreate,
  onViewCreator,
  onOpenRewards,
  onBack,
  initialPostId,
  refreshSignal = 0,
}: ReelsFeedViewProps) {
  const { profile, refreshProfile, refreshWallet } = useAuth();
  const { tiers, getUserTier, primeUser } = useTierCache();
  const { showToast } = useToast();

  const [posts, setPosts] = useState<Post[]>([]);

  useEffect(() => {
    for (const p of posts) {
      primeUser(p.authorUid);
    }
  }, [posts, primeUser]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(true);
  const [reactionMap, setReactionMap] = useState<Record<string, ReactionType | null>>({});
  const [savedSet, setSavedSet] = useState<Set<string>>(new Set());
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());

  // Share / Edit / Delete / Tip modals
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [editPost, setEditPost] = useState<Post | null>(null);
  const [deletingPost, setDeletingPost] = useState<Post | null>(null);
  const [tipPost, setTipPost] = useState<Post | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Comments bottom sheet (nested replies + edit + delete + reactions)
  const [commentPost, setCommentPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentReactions, setCommentReactions] = useState<Record<string, ReactionType>>({});
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentPopCounts, setCommentPopCounts] = useState<Record<string, number>>({});
  const [commentSort, setCommentSort] = useState<'top' | 'newest'>('top');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutside = (e: globalThis.MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortMenuOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [sortMenuOpen]);

  // Report modal
  const [reportPost, setReportPost] = useState<Post | null>(null);
  const [reportReason, setReportReason] = useState('Inappropriate content');
  const [reportDetails, setReportDetails] = useState('');

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [globalPosts, following, blocked, saved] = await Promise.all([
        listGlobalFeedPosts(40, profile?.uid),
        profile ? listFollowingIds(profile.uid) : Promise.resolve(new Set<string>()),
        profile ? listBlockedIds(profile.uid) : Promise.resolve(new Set<string>()),
        profile ? listSavedPostIds(profile.uid) : Promise.resolve(new Set<string>()),
      ]);
      setFollowingSet(following);
      setSavedSet(saved);
      const visibleAll = globalPosts.filter((p) => !blocked.has(p.authorUid));
      const onlyReels = visibleAll.filter((p) => p.mediaType === 'reel');
      const ordered = onlyReels.length > 0 ? [...onlyReels] : [...visibleAll];
      if (initialPostId) {
        const idx = ordered.findIndex((p) => p.id === initialPostId);
        if (idx > 0) {
          const [picked] = ordered.splice(idx, 1);
          ordered.unshift(picked);
        } else if (idx === -1) {
          const fromAll = visibleAll.find((p) => p.id === initialPostId);
          if (fromAll) ordered.unshift(fromAll);
        }
      }
      setPosts(ordered);

      if (profile && ordered.length > 0) {
        const entries = await Promise.all(
          ordered
            .slice(0, 15)
            .map(async (p) => [p.id, await getUserPostReaction(p.id, profile.uid)] as const)
        );
        setReactionMap(Object.fromEntries(entries));
      } else {
        setReactionMap({});
      }
    } catch {
      setError('Unable to load the live feed right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [profile, initialPostId]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed, refreshSignal]);

  const handleSetReaction = async (
    post: Post,
    picked: ReactionType,
    onlyIfNone = false
  ) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    const prevReaction = reactionMap[post.id] ?? null;
    if (onlyIfNone && prevReaction) return;
    const prevTotal = post.likesCount;
    const prevCounts = { ...(post.reactionCounts || {}) };
    const nextReaction = onlyIfNone ? picked : prevReaction === picked ? null : picked;

    const nextCounts = { ...prevCounts };
    let nextTotal = prevTotal;
    if (prevReaction) {
      nextCounts[prevReaction] = Math.max(0, (nextCounts[prevReaction] || 0) - 1);
      if (nextCounts[prevReaction] === 0) delete nextCounts[prevReaction];
      nextTotal = Math.max(0, nextTotal - 1);
    }
    if (nextReaction) {
      nextCounts[nextReaction] = (nextCounts[nextReaction] || 0) + 1;
      nextTotal += 1;
    }

    setReactionMap((m) => ({ ...m, [post.id]: nextReaction }));
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id ? { ...p, likesCount: nextTotal, reactionCounts: nextCounts } : p
      )
    );

    try {
      const res = await setPostReaction(post, profile, nextReaction);
      setReactionMap((m) => ({ ...m, [post.id]: res.reaction }));
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? { ...p, likesCount: res.likesCount, reactionCounts: res.reactionCounts }
            : p
        )
      );
      if (res.reaction && !prevReaction) void refreshWallet();
    } catch {
      setReactionMap((m) => ({ ...m, [post.id]: prevReaction }));
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id ? { ...p, likesCount: prevTotal, reactionCounts: prevCounts } : p
        )
      );
      showToast('Could not update reaction', 'error');
    }
  };

  const handleToggleSave = async (post: Post) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    const prevSaved = savedSet.has(post.id);
    setSavedSet((prev) => {
      const next = new Set(prev);
      if (prevSaved) next.delete(post.id);
      else next.add(post.id);
      return next;
    });
    try {
      const nowSaved = await toggleSavePost(profile.uid, post.id);
      setSavedSet((prev) => {
        const next = new Set(prev);
        if (nowSaved) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      showToast(nowSaved ? 'Saved to bookmarks' : 'Removed from saved', 'success');
    } catch {
      setSavedSet((prev) => {
        const next = new Set(prev);
        if (prevSaved) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      showToast('Could not save post', 'error');
    }
  };

  const handleFollow = async (targetUid: string) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    if (targetUid === profile.uid) return;
    try {
      const nowFollowing = await toggleFollow(profile, targetUid);
      setFollowingSet((prev) => {
        const next = new Set(prev);
        if (nowFollowing) next.add(targetUid);
        else next.delete(targetUid);
        return next;
      });
      showToast(nowFollowing ? 'Creator followed' : 'Unfollowed', 'success');
    } catch {
      showToast('Could not update follow state', 'error');
    }
  };

  const handleSaveEditedPost = async (
    postId: string,
    payload: {
      overlayText: string;
      caption: string;
      hashtags: string[];
      visibility: PostVisibility;
    }
  ) => {
    await updatePost(postId, payload);
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              overlayText: payload.overlayText,
              caption: payload.caption,
              hashtags: payload.hashtags,
              visibility: payload.visibility,
              moderationStatus:
                payload.visibility === 'private'
                  ? 'private'
                  : payload.visibility === 'followers'
                  ? 'followers'
                  : 'approved',
            }
          : p
      )
    );
    showToast('Reel updated', 'success');
  };

  const handleConfirmDeletePost = async () => {
    if (!deletingPost) return;
    setDeleteBusy(true);
    try {
      await deletePost(deletingPost);
      if (deletingPost.mediaUrl) void cleanupUnusedUpload(deletingPost.mediaUrl);
      setPosts((prev) => prev.filter((p) => p.id !== deletingPost.id));
      await refreshProfile();
      setDeletingPost(null);
      showToast('Reel deleted', 'success');
    } catch {
      showToast('Could not delete reel', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleOpenComments = async (post: Post) => {
    setCommentPost(post);
    setComments([]);
    setCommentReactions({});
    setReplyTo(null);
    setEditingCommentId(null);
    setLoadingComments(true);
    try {
      const list = await listComments(post.id);
      setComments(list);
      if (profile && list.length > 0) {
        const rx = await listUserCommentReactions(
          post.id,
          list.map((c) => c.id),
          profile.uid
        );
        setCommentReactions(rx);
      }
    } catch {
      showToast('Failed to load comments', 'error');
    } finally {
      setLoadingComments(false);
    }
  };

  const handleAddComment = async () => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    if (!commentPost || !commentBody.trim()) return;
    setSubmittingComment(true);
    try {
      const added = await addComment(
        commentPost,
        profile,
        commentBody,
        replyTo?.id
      );
      setComments((prev) => [...prev, added]);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === commentPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p
        )
      );
      setCommentPost((prev) =>
        prev ? { ...prev, commentsCount: prev.commentsCount + 1 } : null
      );
      const targetPostId = commentPost.id;
      setCommentPopCounts((prev) => ({
        ...prev,
        [targetPostId]: (prev[targetPostId] || 0) + 1,
      }));
      setCommentBody('');
      setReplyTo(null);
      void refreshWallet();
      showToast(replyTo ? 'Reply posted' : 'Comment posted', 'success');
    } catch {
      showToast('Could not post comment', 'error');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleSaveCommentEdit = async (commentId: string) => {
    if (!commentPost || !editingCommentBody.trim()) return;
    try {
      await updateComment(commentPost.id, commentId, editingCommentBody.trim());
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId ? { ...c, body: editingCommentBody.trim(), edited: true } : c
        )
      );
      setEditingCommentId(null);
      setEditingCommentBody('');
      showToast('Comment updated', 'success');
    } catch {
      showToast('Could not update comment', 'error');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!commentPost) return;
    try {
      await deleteComment(commentPost, commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId && c.parentCommentId !== commentId));
      setPosts((prev) =>
        prev.map((p) =>
          p.id === commentPost.id
            ? { ...p, commentsCount: Math.max(0, p.commentsCount - 1) }
            : p
        )
      );
      setCommentPost((prev) =>
        prev ? { ...prev, commentsCount: Math.max(0, prev.commentsCount - 1) } : null
      );
      showToast('Comment deleted', 'success');
    } catch {
      showToast('Could not delete comment', 'error');
    }
  };

  const handleReactComment = async (commentId: string) => {
    if (!profile || !commentPost) {
      onOpenAuth();
      return;
    }
    try {
      const res = await toggleCommentReaction(commentPost.id, commentId, profile.uid, 'like');
      setCommentReactions((prev) => {
        const next = { ...prev };
        if (res.reaction) next[commentId] = res.reaction;
        else delete next[commentId];
        return next;
      });
      setComments((prev) =>
        prev.map((c) => (c.id === commentId ? { ...c, likesCount: res.likesCount } : c))
      );
    } catch {
      showToast('Could not react to comment', 'error');
    }
  };

  const handlePostShared = (postId: string) => {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    void incrementShareCount(target).catch(() => undefined);
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, sharesCount: p.sharesCount + 1 } : p))
    );
  };

  const handleBlock = async (post: Post) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    if (post.authorUid === profile.uid) return;
    try {
      await blockUser(profile.uid, post.authorUid);
      setPosts((prev) => prev.filter((p) => p.authorUid !== post.authorUid));
      showToast(`Blocked @${post.authorUsername}`, 'info', 'Their posts are hidden from your feed.');
    } catch {
      showToast('Could not block user', 'error');
    }
  };

  const handleSubmitReport = async () => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    if (!reportPost) return;
    try {
      await submitReport({
        reporterUid: profile.uid,
        targetType: 'post',
        targetId: reportPost.id,
        reason: reportReason,
        details: reportDetails,
      });
      setReportPost(null);
      setReportDetails('');
      showToast('Report submitted', 'success', 'Moderation will review this post.');
    } catch {
      showToast('Could not submit report', 'error');
    }
  };

  const { topLevelComments, repliesByParent } = useMemo(() => {
    const toMs = (value: unknown): number => {
      if (!value) return 0;
      if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
      if (value instanceof Date) return value.getTime();
      if (typeof value === 'string') {
        const parsed = Date.parse(value);
        return Number.isNaN(parsed) ? 0 : parsed;
      }
      if (typeof value === 'object') {
        const maybeTs = value as { toMillis?: () => number; seconds?: number };
        if (typeof maybeTs.toMillis === 'function') return maybeTs.toMillis();
        if (typeof maybeTs.seconds === 'number') return maybeTs.seconds * 1000;
      }
      return 0;
    };

    const top: PostComment[] = [];
    const byParent: Record<string, PostComment[]> = {};
    for (const c of comments) {
      if (c.parentCommentId) {
        if (!byParent[c.parentCommentId]) byParent[c.parentCommentId] = [];
        byParent[c.parentCommentId].push(c);
      } else {
        top.push(c);
      }
    }

    // Keep replies in natural chronological order within each thread
    for (const parentId of Object.keys(byParent)) {
      byParent[parentId].sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt));
    }

    // Sort top-level comments based on the selected filter dropdown
    top.sort((a, b) => {
      if (commentSort === 'newest') {
        return toMs(b.createdAt) - toMs(a.createdAt);
      }
      const likeDiff = (b.likesCount || 0) - (a.likesCount || 0);
      if (likeDiff !== 0) return likeDiff;
      const replyDiff = (byParent[b.id]?.length || 0) - (byParent[a.id]?.length || 0);
      if (replyDiff !== 0) return replyDiff;
      return toMs(b.createdAt) - toMs(a.createdAt);
    });

    return { topLevelComments: top, repliesByParent: byParent };
  }, [comments, commentSort]);

  const renderCommentNode = (c: PostComment, isReply = false) => {
    const isOwner = profile?.uid === c.authorUid;
    const isLiked = Boolean(commentReactions[c.id]);
    const isEditing = editingCommentId === c.id;
    const childReplies = repliesByParent[c.id] || [];

    return (
      <div key={c.id} className={isReply ? 'ml-9 mt-2' : ''}>
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => {
              setCommentPost(null);
              onViewCreator(c.authorUid);
            }}
            className="shrink-0 self-start"
          >
            <Avatar src={c.authorAvatarUrl} name={c.authorDisplayName} size="sm" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="rounded-xl border border-[#244438] bg-[#0B1411] px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setCommentPost(null);
                    onViewCreator(c.authorUid);
                  }}
                  className="inline-flex min-w-0 items-center gap-1 font-semibold text-[#F8FAFC] hover:underline"
                >
                  <span className="truncate">@{c.authorUsername}</span>
                  <TierBadge tier={getUserTier(c.authorUid)} tierConfigs={tiers} size="xs" interactive={false} />
                </button>
                <span className="shrink-0 text-[10px] text-[#7C9289]">
                  {formatTimestamp(c.createdAt)}
                  {c.edited ? ' · Edited' : ''}
                </span>
              </div>
              {isEditing ? (
                <div className="mt-1.5 space-y-1.5">
                  <input
                    type="text"
                    value={editingCommentBody}
                    maxLength={400}
                    onChange={(e) => setEditingCommentBody(e.target.value)}
                    className="w-full rounded-lg border border-[#10B981]/40 bg-[#12221B]/90 px-2.5 py-1.5 text-xs focus:outline-none"
                    autoFocus
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingCommentId(null)}
                      className="text-[10px] font-semibold text-[#94A3B8]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveCommentEdit(c.id)}
                      className="inline-flex items-center gap-0.5 rounded bg-[#064E3B] px-2 py-0.5 text-[10px] font-semibold text-white"
                    >
                      <Check className="h-3 w-3" /> Save
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-1 text-xs leading-relaxed text-[#F0FDF4]">{c.body}</p>
              )}
            </div>
            <div className="mt-1 flex items-center gap-3 px-2 text-[11px] text-[#94A3B8]">
              <button
                type="button"
                onClick={() => void handleReactComment(c.id)}
                className={`inline-flex items-center gap-1 ${isLiked ? 'font-semibold text-[#60A5FA]' : ''}`}
              >
                <Heart className={`h-3 w-3 ${isLiked ? 'fill-[#2563EB]' : ''}`} />
                {c.likesCount || 'Like'}
              </button>
              {!isReply && (
                <button
                  type="button"
                  onClick={() => setReplyTo(c)}
                  className="inline-flex items-center gap-1 hover:text-[#F8FAFC]"
                >
                  <CornerDownRight className="h-3 w-3" /> Reply
                </button>
              )}
              {isOwner && !isEditing && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCommentId(c.id);
                      setEditingCommentBody(c.body);
                    }}
                    className="hover:text-[#F8FAFC]"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteComment(c.id)}
                    className="text-[#FCA5A5]"
                  >
                    Delete
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
        {childReplies.map((r) => renderCommentNode(r, true))}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="mx-auto flex max-w-[420px] flex-col items-center justify-center px-0 py-0 sm:px-4 sm:py-6">
        <div className="vr-skeleton h-[100dvh] w-full sm:h-[calc(100dvh-160px)] sm:rounded-2xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <p className="text-sm text-[#FCA5A5]">{error}</p>
        <button
          type="button"
          onClick={() => void loadFeed()}
          className="mt-4 min-h-[42px] rounded-xl bg-[#064E3B] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#064E3B]"
        >
          Retry
        </button>
      </div>
    );
  }

  if (posts.length === 0) {
    return (
      <div className="animate-view-in mx-auto max-w-4xl px-4 py-8 lg:px-8 lg:py-14">
        <div className="vr-shadow overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90">
          <div className="grid items-stretch md:grid-cols-12">
            <div className="relative min-h-[280px] md:col-span-7">
              <img
                src={ASSET_IMAGES.heroStudio}
                alt="Minimalist video production studio"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B1A16]/90 via-[#064E3B]/40 to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 text-[#F1F6F3]">
                <p className="text-xs font-semibold text-[#D4AF37]">
                  Short-form Reels
                </p>
                <h1 className="mt-1.5 font-display text-2xl font-bold leading-tight text-balance sm:text-3xl">
                  Ready for the first reel
                </h1>
              </div>
            </div>
            <div className="flex flex-col justify-center p-7 md:col-span-5">
              <Film className="h-6 w-6 text-[#34D399]" />
              <h2 className="mt-4 font-display text-lg font-bold text-[#F8FAFC]">
                No reels yet
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
                Record or upload a 15–45 second vertical video in Creator Studio to share it immediately with the community.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={profile ? onNavigateCreate : onOpenAuth}
                  className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl bg-[#064E3B] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#064E3B]"
                >
                  <PlusSquare className="h-4 w-4" />
                  {profile ? 'Create first reel' : 'Sign in to create'}
                </button>
                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl border border-[#244438] px-4 text-sm font-medium text-[#F0FDF4] transition-colors hover:bg-[#172B23]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to Home
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] w-full justify-center bg-[#0B1A16] lg:h-[calc(100dvh-148px)] lg:bg-[#0B1411]">
      <div className="reels-snap no-scrollbar flex h-full w-full max-w-[430px] flex-col overflow-y-auto px-0 lg:py-3">
        {posts.map((post) => (
          <ReelCard
            key={post.id}
            post={post}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            currentReaction={reactionMap[post.id] ?? null}
            isSaved={savedSet.has(post.id)}
            isFollowing={followingSet.has(post.authorUid)}
            isSelf={profile?.uid === post.authorUid}
            viewerUid={profile?.uid}
            onBack={onBack}
            onReact={(r) => void handleSetReaction(post, r)}
            onDoubleTapLove={() => void handleSetReaction(post, 'love', true)}
            onSave={() => void handleToggleSave(post)}
            onFollow={() => void handleFollow(post.authorUid)}
            onComment={() => void handleOpenComments(post)}
            commentPopTick={commentPopCounts[post.id] || 0}
            onTip={() => (profile ? setTipPost(post) : onOpenAuth())}
            onShare={() => setSharePost(post)}
            onEdit={() => setEditPost(post)}
            onDelete={() => setDeletingPost(post)}
            onReport={() => setReportPost(post)}
            onBlock={() => void handleBlock(post)}
            onCopyLink={() => {
              void navigator.clipboard
                .writeText(buildPostShareUrl(post))
                .then(() => showToast('Link copied', 'success'))
                .catch(() => showToast('Could not copy link', 'error'));
            }}
            onViewCreator={() => onViewCreator(post.authorUid)}
            onEligibleView={(sec) => {
              if (profile) {
                void recordEligibleView(post, profile.uid, sec).then((recorded) => {
                  if (recorded) {
                    setPosts((prev) =>
                      prev.map((p) =>
                        p.id === post.id ? { ...p, viewsCount: p.viewsCount + 1 } : p
                      )
                    );
                    void refreshWallet();
                  }
                });
              }
            }}
          />
        ))}
      </div>

      {/* Comments Bottom Sheet */}
      <ModalPortal
        open={Boolean(commentPost)}
        onClose={() => {
          setCommentPost(null);
          setReplyTo(null);
          setEditingCommentId(null);
          setSortMenuOpen(false);
        }}
        ariaLabel="Reel comments"
        align="bottom-sheet"
        zIndexClass="z-[105]"
      >
        {commentPost && (
          <div
            className="animate-sheet-up vr-shadow-modal flex max-h-[78dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#244438] bg-[#12221B]/90 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-[#244438] sm:hidden" />
            <div className="flex items-center justify-between gap-2 border-b border-[#244438] px-4 py-3 sm:px-5 sm:py-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <h2 className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold text-[#F8FAFC]">
                  <span>Comments</span>
                  <span
                    key={`rhdr_${commentPost.id}_${commentPopCounts[commentPost.id] || 0}`}
                    className={`inline-flex min-w-[22px] items-center justify-center rounded-full border border-[#244438] bg-[#172B23] px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#F8FAFC] ${
                      commentPopCounts[commentPost.id] ? 'animate-comment-count-pop' : ''
                    }`}
                  >
                    {commentPost.commentsCount}
                  </span>
                </h2>

                {/* Sort Filter Dropdown */}
                <div ref={sortMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setSortMenuOpen((o) => !o)}
                    aria-haspopup="listbox"
                    aria-expanded={sortMenuOpen}
                    aria-label="Sort comments"
                    className={`inline-flex min-h-[30px] items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 ${
                      sortMenuOpen
                        ? 'border-[#2563EB]/45 bg-[#2563EB]/16 text-[#60A5FA]'
                        : 'border-[#244438] bg-[#0B1411] text-[#F8FAFC] hover:border-[#10B981]/40 hover:bg-[#172B23]'
                    }`}
                  >
                    <ArrowUpDown className="h-3 w-3 shrink-0 text-[#34D399]" />
                    <span>{commentSort === 'top' ? 'Top Comments' : 'Newest First'}</span>
                    <ChevronDown
                      className={`h-3 w-3 shrink-0 text-[#94A3B8] transition-transform ${
                        sortMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {sortMenuOpen && (
                    <div
                      role="listbox"
                      aria-label="Comment sort order"
                      className="animate-view-in vr-shadow-md absolute left-0 top-9 z-40 w-44 overflow-hidden rounded-xl border border-[#244438] bg-[#12221B]/90 py-1"
                    >
                      {(
                        [
                          { id: 'top', label: 'Top Comments', hint: 'Most liked first' },
                          { id: 'newest', label: 'Newest First', hint: 'Most recent first' },
                        ] as const
                      ).map((opt) => {
                        const selected = commentSort === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => {
                              setCommentSort(opt.id);
                              setSortMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                              selected
                                ? 'bg-[#2563EB]/16 text-[#60A5FA]'
                                : 'text-[#F0FDF4] hover:bg-[#0B1411]'
                            }`}
                          >
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold">{opt.label}</span>
                              <span
                                className={`block text-[10px] ${
                                  selected ? 'text-[#60A5FA]/80' : 'text-[#94A3B8]'
                                }`}
                              >
                                {opt.hint}
                              </span>
                            </span>
                            {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSortMenuOpen(false);
                  setCommentPost(null);
                }}
                aria-label="Close comments"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#172B23] hover:text-[#F8FAFC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
              {loadingComments ? (
                <div className="space-y-3">
                  <div className="vr-skeleton h-12 rounded-xl" />
                  <div className="vr-skeleton h-12 rounded-xl" />
                </div>
              ) : topLevelComments.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#94A3B8]">No comments yet.</p>
              ) : (
                topLevelComments.map((c) => renderCommentNode(c))
              )}
            </div>

            <div className="border-t border-[#244438] p-4">
              {replyTo && (
                <div className="mb-2 flex items-center justify-between rounded-lg bg-[#172B23] px-3 py-1.5 text-[11px] text-[#F8FAFC]">
                  <span className="truncate">
                    Replying to <strong>@{replyTo.authorUsername}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="font-semibold text-[#94A3B8]"
                  >
                    Cancel
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={400}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleAddComment();
                    }
                  }}
                  placeholder={profile ? 'Add a comment...' : 'Sign in to comment'}
                  className="vr-input min-w-0 flex-1 rounded-full px-4 py-2.5 text-sm"
                />
                <button
                  type="button"
                  disabled={submittingComment || !commentBody.trim()}
                  onClick={() => void handleAddComment()}
                  aria-label="Send comment"
                  className="vr-btn-blue vr-focus flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full disabled:opacity-40"
                >
                  <Send className="h-4 w-4" strokeWidth={1.9} />
                </button>
              </div>
            </div>
          </div>
        )}
      </ModalPortal>

      <ShareSheetModal
        open={Boolean(sharePost)}
        onClose={() => setSharePost(null)}
        post={sharePost}
        onShared={handlePostShared}
      />

      <PostEditModal
        open={Boolean(editPost)}
        onClose={() => setEditPost(null)}
        post={editPost}
        onSave={handleSaveEditedPost}
      />

      <ConfirmDeleteModal
        open={Boolean(deletingPost)}
        onClose={() => setDeletingPost(null)}
        onConfirm={handleConfirmDeletePost}
        busy={deleteBusy}
        title="Delete this reel?"
        description="This permanently removes your reel and media from VeloReels."
      />

      <TipCreatorModal
        open={Boolean(tipPost)}
        onClose={() => setTipPost(null)}
        post={tipPost}
        onOpenAuth={onOpenAuth}
        onOpenRewards={onOpenRewards}
        onTipped={(res) => {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === res.postId
                ? { ...p, tipsCount: res.tipsCount, tipsTotalCoins: res.tipsTotalCoins }
                : p
            )
          );
          showToast(`Sent ${res.amount} coins!`, 'success');
        }}
      />

      {/* Report Modal */}
      <ModalPortal
        open={Boolean(reportPost)}
        onClose={() => setReportPost(null)}
        ariaLabel="Report reel"
        align="center"
        zIndexClass="z-[110]"
      >
        <div
          className="animate-modal-pop vr-shadow-modal w-full max-w-sm rounded-2xl border border-[#244438] bg-[#12221B]/90 p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <h2 className="text-base font-semibold text-[#F8FAFC]">Report post</h2>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Select why @{reportPost?.authorUsername}&apos;s reel should be reviewed.
          </p>
          <select
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            className="vr-input mt-4 w-full px-3 py-2.5 text-sm"
          >
            <option>Inappropriate content</option>
            <option>Spam or misleading rewards</option>
            <option>Copyright / unauthorized audio</option>
            <option>Harassment or abuse</option>
          </select>
          <textarea
            rows={3}
            maxLength={400}
            value={reportDetails}
            onChange={(e) => setReportDetails(e.target.value)}
            placeholder="Optional details..."
            className="vr-input mt-3 w-full px-3 py-2 text-sm"
          />
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReportPost(null)}
              className="vr-btn-outline vr-focus min-h-[38px] px-4 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSubmitReport()}
              className="min-h-[38px] rounded-xl bg-[#064E3B] px-4 text-xs font-semibold text-white hover:bg-[#064E3B]"
            >
              Submit report
            </button>
          </div>
        </div>
      </ModalPortal>
    </div>
  );
}

interface ReelCardProps {
  post: Post;
  muted: boolean;
  currentReaction: ReactionType | null;
  isSaved: boolean;
  isFollowing: boolean;
  isSelf: boolean;
  viewerUid?: string;
  onBack?: () => void;
  onToggleMute: () => void;
  onReact: (r: ReactionType) => void;
  onDoubleTapLove: () => void;
  onSave: () => void;
  onFollow: () => void;
  onComment: () => void;
  commentPopTick: number;
  onTip: () => void;
  onShare: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCopyLink: () => void;
  onReport: () => void;
  onBlock: () => void;
  onViewCreator: () => void;
  onEligibleView: (seconds: number) => void;
}

function ReelCard({
  post,
  muted,
  currentReaction,
  isSaved,
  isFollowing,
  isSelf,
  viewerUid,
  onBack,
  onToggleMute,
  onReact,
  onDoubleTapLove,
  onSave,
  onFollow,
  onComment,
  commentPopTick,
  onTip,
  onShare,
  onEdit,
  onDelete,
  onCopyLink,
  onReport,
  onBlock,
  onViewCreator,
  onEligibleView,
}: ReelCardProps) {
  const { tiers, getUserTier } = useTierCache();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const viewReportedRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const [paused, setPaused] = useState(false);
  const [expandedCaption, setExpandedCaption] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [burstHeart, setBurstHeart] = useState<{ id: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
          if (videoRef.current) {
            videoRef.current.playbackRate = post.playbackSpeed || 1;
            void videoRef.current.play().catch(() => undefined);
            setPaused(false);
          }
          if (viewerUid && !viewReportedRef.current) {
            timerRef.current = window.setTimeout(() => {
              viewReportedRef.current = true;
              onEligibleView(5);
            }, 5000);
          }
        } else {
          if (videoRef.current) videoRef.current.pause();
          setMenuOpen(false);
          if (timerRef.current) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
          }
        }
      },
      { threshold: [0.65] }
    );

    obs.observe(el);
    return () => {
      obs.disconnect();
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    };
  }, [post.playbackSpeed, viewerUid, onEligibleView]);

  const handleSurfaceClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const now = Date.now();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (now - lastTapRef.current < 260) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
      setBurstHeart({ id: now, x, y });
      burstTimerRef.current = window.setTimeout(() => {
        setBurstHeart((current) => (current?.id === now ? null : current));
      }, 920);
      onDoubleTapLove();
    } else {
      singleTapTimerRef.current = window.setTimeout(() => {
        if (post.mediaType === 'reel' && videoRef.current) {
          if (videoRef.current.paused) {
            void videoRef.current.play().catch(() => undefined);
            setPaused(false);
          } else {
            videoRef.current.pause();
            setPaused(true);
          }
        }
      }, 240);
    }
    lastTapRef.current = now;
  };

  const cssFilter = FILTER_PRESETS[post.filterPreset]?.cssFilter || 'none';
  const isLongCaption = (post.caption || '').length > 90;

  return (
    <article
      ref={containerRef}
      className="reel-item relative mb-0 flex h-[100dvh] w-full shrink-0 overflow-hidden bg-[#0B1A16] lg:mb-4 lg:h-[calc(100dvh-168px)] lg:rounded-2xl lg:border lg:border-[#21453A] lg:shadow-xl"
    >
      <button
        type="button"
        onClick={handleSurfaceClick}
        aria-label={post.mediaType === 'reel' ? 'Tap to pause or double-tap to react' : 'Double-tap to react'}
        className="relative h-full w-full cursor-pointer text-left"
      >
        {!post.mediaUrl?.trim() ? (
          <div className="cover-diagonal-pattern flex h-full w-full items-center justify-center p-6 text-center text-sm text-[#D8EAE0]">
            {post.overlayText || post.caption || 'Media unavailable'}
          </div>
        ) : post.mediaType === 'reel' ? (
          <video
            ref={videoRef}
            src={post.mediaUrl.trim()}
            poster={post.thumbnailUrl?.trim() || undefined}
            muted={muted}
            loop
            playsInline
            className="h-full w-full object-cover"
            style={{ filter: cssFilter }}
          />
        ) : (
          <img
            src={post.mediaUrl.trim()}
            alt={post.caption || 'Photo post'}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
            style={{ filter: cssFilter }}
          />
        )}

        {paused && post.mediaType === 'reel' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55">
              <Play className="ml-0.5 h-6 w-6 fill-white text-white" />
            </span>
          </div>
        )}

        {burstHeart && (
          <span
            key={burstHeart.id}
            style={{ left: burstHeart.x, top: burstHeart.y }}
            className="pointer-events-none absolute z-20"
            aria-hidden="true"
          >
            <span className="vr-reel-heart-ring" />
            <span className="vr-reel-heart-glow" />
            {Array.from({ length: 10 }, (_, idx) => (
              <span
                key={idx}
                className={`vr-reel-spark vr-reel-spark-${idx}`}
              />
            ))}
            <span className="animate-heart-burst relative block">
              <Heart className="h-20 w-20 fill-[#FF4D6D] text-[#FF4D6D] drop-shadow-[0_10px_28px_rgba(255,77,109,0.55)]" />
            </span>
          </span>
        )}
      </button>

      <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent" />

      <div className="pointer-events-none absolute left-4 right-4 top-3.5 flex items-center justify-between text-xs text-[#F5F5F5]">
        <div className="flex items-center gap-2.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Home"
              className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-[#F5F5F5] transition-colors hover:bg-black/70"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <span className="font-medium tracking-wide drop-shadow-sm">
            {post.mediaType === 'reel' ? `Reel · ${Math.round(post.durationSec)}s` : 'Photo'}
          </span>
        </div>

        {post.mediaType === 'reel' && (
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute video' : 'Mute video'}
            className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-[#F5F5F5] transition-colors hover:bg-black/70"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

      <div className="absolute bottom-[calc(96px+env(safe-area-inset-bottom))] left-3.5 right-[62px] text-[#F5F5F5] sm:left-4 sm:right-16 lg:bottom-5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onViewCreator}
            className="flex min-w-0 items-center gap-2 text-left sm:gap-2.5"
          >
            <Avatar src={post.authorAvatarUrl} name={post.authorDisplayName} size="sm" />
            <span className="inline-flex min-w-0 items-center gap-1">
              <span className="truncate text-sm font-medium hover:underline">@{post.authorUsername}</span>
              <TierBadge tier={getUserTier(post.authorUid)} tierConfigs={tiers} size="xs" interactive={false} />
            </span>
          </button>

          {!isSelf && (
            <button
              type="button"
              onClick={onFollow}
              className={`inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full border px-3 text-[11px] font-semibold transition-colors ${
                isFollowing
                  ? 'border-white/35 bg-white/15 text-[#F1F6F3]'
                  : 'border-[#10B981] bg-[#064E3B]/90 text-white hover:bg-[#064E3B]'
              }`}
            >
              {isFollowing ? <UserCheck className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
              {isFollowing ? 'Following' : 'Follow'}
            </button>
          )}
        </div>

        {post.overlayText && (
          <p className="mt-2.5 break-words text-sm font-semibold leading-snug text-[#F5F5F5]">
            {post.overlayText}
          </p>
        )}

        {post.caption && (
          <div className={`${post.overlayText ? 'mt-1' : 'mt-2.5'} text-[13px] leading-snug text-[#F5F5F5]/95`}>
            <p className={`break-words ${expandedCaption ? '' : 'line-clamp-2'}`}>{post.caption}</p>
            {isLongCaption && (
              <button
                type="button"
                onClick={() => setExpandedCaption((v) => !v)}
                className="mt-0.5 text-xs font-medium text-[#D8EAE0]/90 hover:text-white"
              >
                {expandedCaption ? 'less' : 'more'}
              </button>
            )}
          </div>
        )}

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#D8EAE0]/85">
          {post.hashtags.slice(0, 3).map((tag) => (
            <span key={tag} className="text-[#78ADFF]">
              {tag}
            </span>
          ))}
          {post.hashtags.length > 0 && <span aria-hidden="true">·</span>}
          <span className="font-mono tabular-nums">{formatCompactNumber(post.viewsCount)} views</span>
          <span aria-hidden="true">·</span>
          <span>{formatTimestamp(post.createdAt)}</span>
        </div>
      </div>

      {/* Right Action Rail with 6-Reaction Picker */}
      <div className="absolute bottom-[calc(96px+env(safe-area-inset-bottom))] right-2.5 flex flex-col items-center gap-2.5 text-[#F5F5F5] sm:right-3 sm:gap-4 lg:bottom-5">
        <ReactionButton
          variant="rail"
          currentReaction={currentReaction}
          count={post.likesCount}
          onSelect={onReact}
        />

        <button
          type="button"
          onClick={onComment}
          aria-label="Open comments"
          className="flex flex-col items-center gap-0.5 sm:gap-1"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-90 sm:h-11 sm:w-11">
            <MessageCircle className="h-[22px] w-[22px] drop-shadow-sm sm:h-[25px] sm:w-[25px]" />
          </span>
          <span
            key={`rail_${post.id}_${commentPopTick}`}
            className={`inline-block font-mono text-[10px] tabular-nums drop-shadow-sm sm:text-[11px] ${
              commentPopTick > 0 ? 'animate-comment-count-pop' : ''
            }`}
          >
            {formatCompactNumber(post.commentsCount)}
          </span>
        </button>

        {!isSelf && isVideoPost(post) && (
          <button
            type="button"
            onClick={onTip}
            aria-label={`Tip @${post.authorUsername}`}
            className="flex flex-col items-center gap-0.5 sm:gap-1"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#D4AF37]/65 bg-gradient-to-br from-[#F7E7B8]/25 to-[#D4AF37]/20 text-[#F7E7B8] backdrop-blur-sm transition-transform hover:scale-105 active:scale-90 sm:h-11 sm:w-11">
              <Coins className="h-[20px] w-[20px] drop-shadow-sm sm:h-[22px] sm:w-[22px]" />
            </span>
            <span className="font-mono text-[10px] font-semibold tabular-nums text-[#F7E7B8] drop-shadow-sm">
              {post.tipsTotalCoins ? formatCompactNumber(post.tipsTotalCoins) : 'Tip'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onSave}
          aria-label={isSaved ? 'Remove bookmark' : 'Save post'}
          className="flex flex-col items-center gap-0.5 sm:gap-1"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-90 sm:h-11 sm:w-11">
            <Bookmark
              className={`h-[22px] w-[22px] drop-shadow-sm transition-colors sm:h-[24px] sm:w-[24px] ${
                isSaved ? 'fill-[#D4AF37] text-[#D4AF37]' : 'text-[#F5F5F5]'
              }`}
            />
          </span>
          <span className="text-[10px] font-medium drop-shadow-sm">
            {isSaved ? 'Saved' : 'Save'}
          </span>
        </button>

        <button
          type="button"
          onClick={onShare}
          aria-label="Share reel"
          className="flex flex-col items-center gap-0.5 sm:gap-1"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-90 sm:h-11 sm:w-11">
            <Share2 className="h-[21px] w-[21px] drop-shadow-sm sm:h-[23px] sm:w-[23px]" />
          </span>
          <span className="font-mono text-[10px] tabular-nums drop-shadow-sm sm:text-[11px]">
            {formatCompactNumber(post.sharesCount)}
          </span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="More options"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#F5F5F5]/85 transition-colors hover:bg-[#0B1A16]/60 hover:text-[#F5F5F5]"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>

          {menuOpen && (
            <div className="animate-view-in absolute bottom-10 right-0 z-30 w-44 overflow-hidden rounded-xl border border-[#21453A] bg-[#11251F] py-1 text-left text-xs text-[#F1F6F3] shadow-xl">
              {isSelf && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onEdit();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#17322A]"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[#D4AF37]" />
                    Edit reel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onDelete();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#F28B8B] hover:bg-[#17322A]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete reel
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onCopyLink();
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#17322A]"
              >
                <Copy className="h-3.5 w-3.5 text-[#9CB4A9]" />
                Copy link
              </button>
              {!isSelf && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onReport();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#17322A]"
                  >
                    <Flag className="h-3.5 w-3.5 text-[#9CB4A9]" />
                    Report reel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onBlock();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#F28B8B] hover:bg-[#17322A]"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Block creator
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
