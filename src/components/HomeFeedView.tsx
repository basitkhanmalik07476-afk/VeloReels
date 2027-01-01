import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  CheckSquare,
  Coins,
  Compass,
  Copy,
  CornerDownRight,
  Crown,
  Edit3,
  EyeOff,
  Film,
  Flag,
  Globe,
  Heart,
  Home,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  MoreHorizontal,
  PenSquare,
  Play,
  RefreshCw,
  Send,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useTierCache } from '../contexts/TierCacheContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { TierBadge } from './TierBadge.tsx';
import {
  addComment,
  deleteComment,
  deletePost,
  getPublicProfile,
  getUserPostReaction,
  incrementShareCount,
  listBlockedIds,
  listComments,
  listFollowingIds,
  listGlobalFeedPosts,
  listPublicCreators,
  listSavedPostIds,
  listUserCommentReactions,
  setPostReaction,
  submitReport,
  subscribeConversations,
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
  isVideoPost,
  type AppView,
  type Conversation,
  type CreateLaunchOption,
  type Post,
  type PostComment,
  type PostVisibility,
  type PublicProfile,
  type ReactionType,
} from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { StoriesBar } from './StoriesBar.tsx';
import { ReactionButton, ReactionSummary } from './ReactionPicker.tsx';
import { ShareSheetModal, buildPostShareUrl } from './ShareSheetModal.tsx';
import { ConfirmDeleteModal, PostEditModal } from './PostEditModal.tsx';
import { ModalPortal } from './ModalPortal.tsx';
import { TipCreatorModal } from './TipCreatorModal.tsx';
import { AnimatedCounter } from './ui/DesignSystem.tsx';

interface HomeFeedViewProps {
  refreshSignal: number;
  onOpenAuth: () => void;
  onLaunchCreate: (option: CreateLaunchOption) => void;
  onOpenReels: (postId?: string) => void;
  onViewCreator: (uid: string) => void;
  onSearchTag: (tag: string) => void;
  onOpenRewards: () => void;
  onNavigate?: (view: AppView) => void;
  onMessageCreator?: (uid: string) => void;
}

const HIDDEN_POSTS_KEY = 'veloreels_hidden_posts_v1';
const PAGE_SIZE = 10;

function loadHiddenPostIds(): Set<string> {
  try {
    const raw = localStorage.getItem(HIDDEN_POSTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return new Set(
      Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
    );
  } catch {
    return new Set();
  }
}

function saveHiddenPostIds(ids: Set<string>) {
  try {
    localStorage.setItem(HIDDEN_POSTS_KEY, JSON.stringify(Array.from(ids).slice(-200)));
  } catch {
    // ignore
  }
}

function getVisibilityMeta(post: Post) {
  const v =
    post.visibility ||
    (post.moderationStatus === 'private'
      ? 'private'
      : post.moderationStatus === 'followers'
      ? 'followers'
      : 'public');
  if (v === 'private') return { label: 'Private', icon: Lock };
  if (v === 'followers') return { label: 'Followers', icon: Users };
  return { label: 'Public', icon: Globe };
}

export function HomeFeedView({
  refreshSignal,
  onOpenAuth,
  onLaunchCreate,
  onOpenReels,
  onViewCreator,
  onSearchTag,
  onOpenRewards,
  onNavigate,
  onMessageCreator,
}: HomeFeedViewProps) {
  const { profile, wallet, refreshProfile } = useAuth();
  const { tiers, getUserTier, primeUser } = useTierCache();
  const { getUserStoryState, openStoryViewer } = useStories();
  const { showToast } = useToast();

  const [feedTab, setFeedTab] = useState<'forYou' | 'following'>('forYou');
  const [allPosts, setAllPosts] = useState<Post[]>([]);
  const [creators, setCreators] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    for (const c of creators) {
      primeUser(c.uid, (c.activeTier as import('../lib/tiers.ts').MembershipTierId) || 'bronze');
    }
    for (const p of allPosts.slice(0, visibleCount)) {
      primeUser(p.authorUid);
    }
  }, [creators, allPosts, visibleCount, primeUser]);

  const [reactionMap, setReactionMap] = useState<Record<string, ReactionType | null>>({});
  const [savedSet, setSavedSet] = useState<Set<string>>(new Set());
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());
  const [hiddenSet, setHiddenSet] = useState<Set<string>>(() => loadHiddenPostIds());
  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(new Set());
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [failedMediaIds, setFailedMediaIds] = useState<Set<string>>(new Set());

  // Right sidebar live Messenger recent chats
  const [recentConvs, setRecentConvs] = useState<Conversation[]>([]);
  const [chatPartners, setChatPartners] = useState<Record<string, PublicProfile>>({});

  // Share, Edit, Delete, Tip modals
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [editPost, setEditPost] = useState<Post | null>(null);
  const [deletingPost, setDeletingPost] = useState<Post | null>(null);
  const [tipPost, setTipPost] = useState<Post | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Comments modal with nested replies, edit, delete, and reactions
  const [commentPost, setCommentPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentReactions, setCommentReactions] = useState<Record<string, ReactionType>>({});
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentPopCounts, setCommentPopCounts] = useState<Record<string, number>>({});

  // Report modal
  const [reportPost, setReportPost] = useState<Post | null>(null);
  const [reportReason, setReportReason] = useState('Misleading or inappropriate content');
  const [reportDetails, setReportDetails] = useState('');

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [globalPosts, publicCreators, following, blocked, saved] =
        await Promise.all([
          listGlobalFeedPosts(60, profile?.uid),
          listPublicCreators(24),
          profile ? listFollowingIds(profile.uid) : Promise.resolve(new Set<string>()),
          profile ? listBlockedIds(profile.uid) : Promise.resolve(new Set<string>()),
          profile ? listSavedPostIds(profile.uid) : Promise.resolve(new Set<string>()),
        ]);

      const visible = globalPosts.filter((p) => !blocked.has(p.authorUid));
      setAllPosts(visible);
      setCreators(publicCreators.filter((c) => c.uid !== profile?.uid && !blocked.has(c.uid)));
      setFollowingSet(following);
      setSavedSet(saved);

      if (profile && visible.length > 0) {
        const reactions = await Promise.all(
          visible
            .slice(0, 24)
            .map(async (p) => [p.id, await getUserPostReaction(p.id, profile.uid)] as const)
        );
        setReactionMap(Object.fromEntries(reactions));
      } else {
        setReactionMap({});
      }
    } catch {
      setError('Unable to load your feed right now. Check your connection and retry.');
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed, refreshSignal]);

  // Subscribe to recent live conversations for the right sidebar Messenger widget
  useEffect(() => {
    if (!profile?.uid) {
      setRecentConvs([]);
      return;
    }
    const unsub = subscribeConversations(
      profile.uid,
      (list) => setRecentConvs(list.slice(0, 5)),
      () => setRecentConvs([])
    );
    return () => unsub();
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile?.uid || recentConvs.length === 0) return;
    const missing = recentConvs
      .map((c) => c.participantUids.find((u) => u !== profile.uid))
      .filter((u): u is string => typeof u === 'string' && u.length > 0 && !chatPartners[u]);
    if (missing.length === 0) return;
    let active = true;
    void Promise.all(
      Array.from(new Set(missing)).map(async (uid) => {
        const p = await getPublicProfile(uid).catch(() => null);
        return p ? ([uid, p] as const) : null;
      })
    ).then((entries) => {
      if (!active) return;
      const updates: Record<string, PublicProfile> = {};
      for (const e of entries) if (e) updates[e[0]] = e[1];
      if (Object.keys(updates).length > 0) {
        setChatPartners((prev) => ({ ...prev, ...updates }));
      }
    });
    return () => {
      active = false;
    };
  }, [recentConvs, profile?.uid, chatPartners]);

  // Close open 3-dot post menu on outside click
  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuId]);

  const followedCreators = useMemo(
    () => creators.filter((c) => followingSet.has(c.uid)).slice(0, 6),
    [creators, followingSet]
  );

  const reelPreviews = useMemo(
    () => allPosts.filter((p) => p.mediaType === 'reel').slice(0, 12),
    [allPosts]
  );

  const feedPosts = useMemo(() => {
    const socialPosts = allPosts.filter(
      (p) => p.mediaType !== 'reel' && !hiddenSet.has(p.id)
    );
    if (feedTab === 'following') {
      return socialPosts.filter(
        (p) => followingSet.has(p.authorUid) || p.authorUid === profile?.uid
      );
    }
    return socialPosts;
  }, [allPosts, feedTab, followingSet, hiddenSet, profile?.uid]);

  const paginatedPosts = feedPosts.slice(0, visibleCount);
  const hasMore = visibleCount < feedPosts.length;

  const handleSetReaction = async (post: Post, picked: ReactionType) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    const prevReaction = reactionMap[post.id] ?? null;
    const prevTotal = post.likesCount;
    const prevCounts = { ...(post.reactionCounts || {}) };

    // Optimistic state update
    const nextReaction = prevReaction === picked ? null : picked;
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
    setAllPosts((prev) =>
      prev.map((p) =>
        p.id === post.id ? { ...p, likesCount: nextTotal, reactionCounts: nextCounts } : p
      )
    );

    try {
      const res = await setPostReaction(post, profile, nextReaction);
      setReactionMap((m) => ({ ...m, [post.id]: res.reaction }));
      setAllPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? { ...p, likesCount: res.likesCount, reactionCounts: res.reactionCounts }
            : p
        )
      );
    } catch {
      setReactionMap((m) => ({ ...m, [post.id]: prevReaction }));
      setAllPosts((prev) =>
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
    setSavedSet((s) => {
      const next = new Set(s);
      if (prevSaved) next.delete(post.id);
      else next.add(post.id);
      return next;
    });
    try {
      const nowSaved = await toggleSavePost(profile.uid, post.id);
      setSavedSet((s) => {
        const next = new Set(s);
        if (nowSaved) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      showToast(nowSaved ? 'Saved to bookmarks' : 'Removed from saved', 'success');
    } catch {
      setSavedSet((s) => {
        const next = new Set(s);
        if (prevSaved) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      showToast('Could not save post', 'error');
    }
  };

  const handleCopyPostLink = async (post: Post) => {
    const shareUrl = buildPostShareUrl(post);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Post link copied', 'success');
    } catch {
      showToast('Could not copy link', 'error');
    }
  };

  const handlePostShared = (postId: string) => {
    const target = allPosts.find((p) => p.id === postId);
    if (!target) return;
    void incrementShareCount(target).catch(() => undefined);
    setAllPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, sharesCount: p.sharesCount + 1 } : p))
    );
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
    setAllPosts((prev) =>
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
    showToast('Post updated', 'success');
  };

  const handleConfirmDeletePost = async () => {
    if (!deletingPost) return;
    setDeleteBusy(true);
    try {
      await deletePost(deletingPost);
      if (deletingPost.mediaUrl) {
        void cleanupUnusedUpload(deletingPost.mediaUrl);
      }
      setAllPosts((prev) => prev.filter((p) => p.id !== deletingPost.id));
      await refreshProfile();
      setDeletingPost(null);
      showToast('Post deleted', 'success');
    } catch {
      showToast('Could not delete post', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleFollow = async (targetUid: string) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    try {
      const nowFollowing = await toggleFollow(profile, targetUid);
      setFollowingSet((prev) => {
        const next = new Set(prev);
        if (nowFollowing) next.add(targetUid);
        else next.delete(targetUid);
        return next;
      });
      showToast(nowFollowing ? 'Following creator' : 'Unfollowed creator', 'success');
    } catch {
      showToast('Could not update follow state', 'error');
    }
  };

  const handleHidePost = (postId: string) => {
    setOpenMenuId(null);
    setHiddenSet((prev) => {
      const next = new Set(prev);
      next.add(postId);
      saveHiddenPostIds(next);
      return next;
    });
    showToast('Post hidden from your feed', 'info');
  };

  const handleOpenComments = async (post: Post) => {
    setCommentPost(post);
    setComments([]);
    setCommentReactions({});
    setCommentText('');
    setReplyTo(null);
    setEditingCommentId(null);
    setCommentsLoading(true);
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
      showToast('Could not load comments', 'error');
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleSubmitComment = async () => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    if (!commentPost || !commentText.trim()) return;
    setSubmittingComment(true);
    try {
      const created = await addComment(
        commentPost,
        profile,
        commentText.trim(),
        replyTo?.id
      );
      setComments((prev) => [...prev, created]);
      setCommentText('');
      setReplyTo(null);
      setAllPosts((prev) =>
        prev.map((p) =>
          p.id === commentPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p
        )
      );
      setCommentPost((prev) =>
        prev ? { ...prev, commentsCount: prev.commentsCount + 1 } : prev
      );
      const targetPostId = commentPost.id;
      setCommentPopCounts((prev) => ({
        ...prev,
        [targetPostId]: (prev[targetPostId] || 0) + 1,
      }));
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
      setAllPosts((prev) =>
        prev.map((p) =>
          p.id === commentPost.id
            ? { ...p, commentsCount: Math.max(0, p.commentsCount - 1) }
            : p
        )
      );
      setCommentPost((prev) =>
        prev ? { ...prev, commentsCount: Math.max(0, prev.commentsCount - 1) } : prev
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
        details: reportDetails.trim(),
      });
      setReportPost(null);
      setReportDetails('');
      showToast('Report submitted for review', 'success');
    } catch {
      showToast('Could not submit report', 'error');
    }
  };

  // Group comments into top-level and nested replies
  const { topLevelComments, repliesByParent } = useMemo(() => {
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
    return { topLevelComments: top, repliesByParent: byParent };
  }, [comments]);

  const navShortcuts: Array<{ view: AppView; label: string; icon: typeof Home; accent: string }> = [
    { view: 'feed', label: 'Home Feed', icon: Home, accent: 'text-[#F8FAFC]' },
    { view: 'reels', label: 'Reels', icon: Film, accent: 'text-[#34D399]' },
    { view: 'discover', label: 'Explore', icon: Compass, accent: 'text-[#60A5FA]' },
    { view: 'messages', label: 'Messages', icon: MessageCircle, accent: 'text-[#60A5FA]' },
    { view: 'wallet', label: 'Rewards & VIP', icon: Crown, accent: 'text-[#D4AF37]' },
    { view: 'tasks', label: 'Daily Tasks', icon: CheckSquare, accent: 'text-[#34D399]' },
  ];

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
            className="shrink-0 self-start rounded-full"
          >
            <Avatar src={c.authorAvatarUrl} name={c.authorDisplayName} size="sm" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="rounded-2xl border border-[#244438] bg-[#0B1411] px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCommentPost(null);
                    onViewCreator(c.authorUid);
                  }}
                  className="inline-flex min-w-0 items-center gap-1 text-left text-xs font-semibold text-[#F8FAFC] hover:underline"
                >
                  <span className="truncate">{c.authorDisplayName}</span>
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
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSaveCommentEdit(c.id);
                      }
                    }}
                    className="w-full rounded-lg border border-[#10B981]/40 bg-[#12221B]/90 px-2.5 py-1.5 text-xs text-[#F0FDF4] focus:outline-none"
                    autoFocus
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingCommentId(null)}
                      className="rounded-md px-2 py-1 text-[10px] font-semibold text-[#94A3B8] hover:bg-[#172B23]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveCommentEdit(c.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-[#064E3B] px-2.5 py-1 text-[10px] font-semibold text-white"
                    >
                      <Check className="h-3 w-3" /> Save
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-[#F0FDF4]">
                  {c.body}
                </p>
              )}
            </div>

            <div className="mt-1 flex items-center gap-3 px-2 text-[11px] font-medium text-[#94A3B8]">
              <button
                type="button"
                onClick={() => void handleReactComment(c.id)}
                className={`inline-flex items-center gap-1 hover:text-[#60A5FA] ${
                  isLiked ? 'font-semibold text-[#60A5FA]' : ''
                }`}
              >
                <Heart className={`h-3 w-3 ${isLiked ? 'fill-[#2563EB]' : ''}`} />
                <span>{c.likesCount ? c.likesCount : 'Like'}</span>
              </button>

              {!isReply && (
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(c);
                    setCommentText('');
                  }}
                  className="inline-flex items-center gap-1 hover:text-[#F8FAFC]"
                >
                  <CornerDownRight className="h-3 w-3" />
                  Reply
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
                    className="text-[#FCA5A5] hover:underline"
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

  return (
    <div className="text-[#F0FDF4]">
      {/* Desktop Three-Column Layout */}
      <div className="mx-auto flex max-w-[1380px] justify-center gap-6 px-4 py-4 sm:px-6 lg:py-6">
        {/* LEFT SIDEBAR — Profile Summary, Shortcuts, Followed Creators */}
        <aside className="sticky top-[76px] hidden w-64 shrink-0 self-start space-y-4 lg:block">
          {profile ? (
            <button
              type="button"
              onClick={() => onViewCreator(profile.uid)}
              className="vr-glass-l2 vr-card-interactive w-full rounded-2xl p-4 text-left"
            >
              <div className="flex items-center gap-3">
                <Avatar
                  src={profile.avatarUrl}
                  name={profile.displayName}
                  size="md"
                  storyRing={getUserStoryState(profile.uid)}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#F8FAFC]">
                    {profile.displayName}
                  </p>
                  <p className="truncate text-xs text-[#94A3B8]">@{profile.username}</p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#244438] pt-3 text-center">
                <div>
                  <p className="font-mono text-xs font-bold tabular-nums text-[#F8FAFC]">
                    {formatCompactNumber(profile.postsCount)}
                  </p>
                  <p className="text-[10px] text-[#94A3B8]">Posts</p>
                </div>
                <div>
                  <p className="font-mono text-xs font-bold tabular-nums text-[#F8FAFC]">
                    {formatCompactNumber(profile.followersCount)}
                  </p>
                  <p className="text-[10px] text-[#94A3B8]">Followers</p>
                </div>
                <div>
                  <p className="font-mono text-xs font-bold tabular-nums text-[#F8FAFC]">
                    {formatCompactNumber(profile.followingCount)}
                  </p>
                  <p className="text-[10px] text-[#94A3B8]">Following</p>
                </div>
              </div>
            </button>
          ) : (
            <div className="vr-glass-l2 rounded-2xl p-4">
              <p className="text-sm font-bold text-[#F8FAFC]">Welcome to VeloReels</p>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                Sign in to publish posts, react, comment, chat, and collect coins.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="vr-btn-primary mt-4 min-h-[40px] w-full rounded-full text-xs font-semibold"
              >
                Sign in
              </button>
            </div>
          )}

          <nav
            aria-label="Quick shortcuts"
            className="vr-shadow space-y-1 rounded-2xl border border-[#244438] bg-[#12221B]/90 p-2.5"
          >
            {navShortcuts.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => {
                    if (item.view === 'reels') onOpenReels();
                    else if (item.view === 'wallet') onOpenRewards();
                    else if (onNavigate) onNavigate(item.view);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-[#F0FDF4] transition-colors hover:bg-[#172B23]"
                >
                  <Icon className={`h-4 w-4 ${item.accent}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {followedCreators.length > 0 && (
            <section className="vr-shadow rounded-2xl border border-[#244438] bg-[#12221B]/90 p-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
                Following
              </h2>
              <div className="mt-3 space-y-2.5">
                {followedCreators.map((c) => (
                  <button
                    key={c.uid}
                    type="button"
                    onClick={() => onViewCreator(c.uid)}
                    className="flex w-full items-center gap-2.5 rounded-xl p-1 text-left transition-colors hover:bg-[#0B1411]"
                  >
                    <Avatar
                      src={c.avatarUrl}
                      name={c.displayName}
                      size="sm"
                      storyRing={getUserStoryState(c.uid)}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#F8FAFC]">
                        {c.displayName}
                      </p>
                      <p className="truncate text-[10px] text-[#94A3B8]">@{c.username}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </aside>

        {/* CENTER COLUMN — Composer, Stories, Reels Strip, Feed */}
        <div className="w-full min-w-0 max-w-[600px] flex-1 space-y-4">
          {/* 1. Post Composer Card */}
          <section className="vr-shadow rounded-2xl border border-[#244438] bg-[#12221B]/90 p-4">
            <div className="flex items-center gap-3">
              <Avatar
                src={profile?.avatarUrl}
                name={profile?.displayName || 'Guest'}
                size="md"
                storyRing={getUserStoryState(profile?.uid)}
              />
              <button
                type="button"
                onClick={() => (profile ? onLaunchCreate('post') : onOpenAuth())}
                className="flex min-h-[42px] flex-1 items-center rounded-full border border-[#244438] bg-[#0B1411] px-4 text-left text-sm text-[#94A3B8] transition-colors hover:border-[#2F5A4A] hover:bg-[#172B23]"
              >
                {profile
                  ? `What's on your mind, ${profile.displayName.split(' ')[0]}?`
                  : "What's on your mind?"}
              </button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-[#244438] pt-3 sm:gap-2">
              <button
                type="button"
                onClick={() => (profile ? onLaunchCreate('photo') : onOpenAuth())}
                className="flex min-h-[38px] items-center justify-center gap-1 whitespace-nowrap rounded-xl px-1.5 text-[11px] font-medium text-[#34D399] transition-colors hover:bg-[#172B23] sm:gap-1.5 sm:text-xs"
              >
                <ImageIcon className="h-4 w-4 shrink-0" />
                Photo
              </button>
              <button
                type="button"
                onClick={() => (profile ? onLaunchCreate('video') : onOpenAuth())}
                className="flex min-h-[38px] items-center justify-center gap-1 whitespace-nowrap rounded-xl px-1.5 text-[11px] font-medium text-[#60A5FA] transition-colors hover:bg-[#2563EB]/16 sm:gap-1.5 sm:text-xs"
              >
                <Video className="h-4 w-4 shrink-0" />
                Video
              </button>
              <button
                type="button"
                onClick={() => (profile ? onLaunchCreate('post') : onOpenAuth())}
                className="flex min-h-[38px] items-center justify-center gap-1 whitespace-nowrap rounded-xl px-1.5 text-[11px] font-medium text-[#F3D986] transition-colors hover:bg-[#D4AF37]/14 sm:gap-1.5 sm:text-xs"
              >
                <PenSquare className="h-4 w-4 shrink-0" />
                <span className="sm:hidden">Post</span>
                <span className="hidden sm:inline">Create Post</span>
              </button>
            </div>
          </section>

          {/* 2. Horizontal Stories Strip */}
          <StoriesBar
            onCreateStory={() => (profile ? onLaunchCreate('story') : onOpenAuth())}
          />

          {/* 3. Feed Filters & Quick Reels Switch */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-full border border-[#244438] bg-[#12221B]/90 p-1">
              <button
                type="button"
                onClick={() => {
                  setFeedTab('forYou');
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-colors sm:px-4 ${
                  feedTab === 'forYou'
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                For You
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!profile) {
                    onOpenAuth();
                    return;
                  }
                  setFeedTab('following');
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-colors sm:px-4 ${
                  feedTab === 'following'
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Following
              </button>
            </div>

            <button
              type="button"
              onClick={() => onOpenReels()}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#244438] bg-[#12221B]/90 px-3 text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#10B981] hover:bg-[#172B23] sm:px-3.5"
            >
              <Film className="h-3.5 w-3.5 shrink-0 text-[#34D399]" />
              Watch Reels
            </button>
          </div>

          {/* 4. Connected Reels Discovery Strip */}
          {reelPreviews.length > 0 && (
            <section className="vr-shadow rounded-2xl border border-[#244438] bg-[#12221B]/90 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <Film className="h-4 w-4 text-[#34D399]" />
                  Reels
                </h2>
                <button
                  type="button"
                  onClick={() => onOpenReels()}
                  className="text-xs font-medium text-[#60A5FA] hover:underline"
                >
                  Open full screen
                </button>
              </div>
              <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                {reelPreviews.map((reel) => (
                  <button
                    key={reel.id}
                    type="button"
                    onClick={() => onOpenReels(reel.id)}
                    className="group relative aspect-[9/16] w-[112px] shrink-0 overflow-hidden rounded-xl border border-[#244438] bg-[#064E3B] text-left"
                  >
                    {reel.thumbnailUrl?.trim() ? (
                      <img
                        src={reel.thumbnailUrl.trim()}
                        alt={reel.overlayText || reel.caption || 'Reel'}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : reel.mediaUrl?.trim() ? (
                      <video
                        src={reel.mediaUrl.trim()}
                        muted
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="cover-diagonal-pattern flex h-full w-full items-center justify-center p-2 text-center">
                        <Film className="h-5 w-5 text-[#D4AF37]" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B1A16]/85 via-transparent to-[#0B1A16]/20" />
                    <span className="absolute bottom-2 left-2 right-2 flex items-center gap-1 font-mono text-[10px] tabular-nums text-[#F1F6F3]">
                      <Play className="h-3 w-3 fill-[#D4AF37] text-[#D4AF37]" />
                      {formatCompactNumber(reel.viewsCount)}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 5. Main Social Feed */}
          {loading ? (
            <div className="space-y-4">
              {[0, 1].map((i) => (
                <div
                  key={i}
                  className="vr-card overflow-hidden p-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="vr-skeleton h-10 w-10 rounded-full" />
                    <div className="space-y-2">
                      <div className="vr-skeleton h-3.5 w-32 rounded-md" />
                      <div className="vr-skeleton h-2.5 w-20 rounded-md" />
                    </div>
                  </div>
                  <div className="vr-skeleton mt-4 h-64 w-full rounded-xl" />
                  <div className="vr-skeleton mt-4 h-4 w-48 rounded-md" />
                  <div className="vr-skeleton mt-2 h-3 w-full rounded-md" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="vr-card px-6 py-12 text-center">
              <p className="text-sm font-medium text-[#F8FAFC]">{error}</p>
              <button
                type="button"
                onClick={() => void loadFeed()}
                className="vr-btn-primary vr-focus mt-4 inline-flex min-h-[38px] items-center gap-2 px-5 text-xs font-semibold"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.9} />
                Retry
              </button>
            </div>
          ) : paginatedPosts.length === 0 ? (
            <div className="vr-card px-6 py-14 text-center">
              <h3 className="vr-card-title text-base">
                {feedTab === 'following'
                  ? 'No posts from people you follow yet'
                  : 'Your Home feed is quiet'}
              </h3>
              <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-[#94A3B8]">
                {feedTab === 'following'
                  ? 'Follow creators in Explore or switch to For You to see public community posts.'
                  : 'Create the first post with a heading, photo, or video to start the conversation.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => (profile ? onLaunchCreate('post') : onOpenAuth())}
                  className="vr-btn-primary vr-focus min-h-[40px] px-5 text-xs font-semibold"
                >
                  Create Post
                </button>
                <button
                  type="button"
                  onClick={() => onSearchTag('')}
                  className="vr-btn-outline vr-focus min-h-[40px] px-5 text-xs font-semibold text-[#60A5FA] hover:border-[#2563EB]/40 hover:bg-[#2563EB]/16"
                >
                  Find Creators
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {paginatedPosts.map((post) => {
                const isSelf = profile?.uid === post.authorUid;
                const currentReaction = reactionMap[post.id] ?? null;
                const isSaved = savedSet.has(post.id);
                const isFollowing = followingSet.has(post.authorUid);
                const isExpanded = expandedCaptions.has(post.id);
                const hasLongCaption = post.caption.length > 160;
                const hasMedia = Boolean(post.mediaUrl);
                const isVideoMedia =
                  hasMedia && /\.(mp4|webm|mov|ogv)(\?|$)/i.test(post.mediaUrl);
                const cssFilter = FILTER_PRESETS[post.filterPreset]?.cssFilter || 'none';
                const mediaFailed = failedMediaIds.has(post.id);
                const vis = getVisibilityMeta(post);
                const VisIcon = vis.icon;

                return (
                  <article
                    key={post.id}
                    className="vr-card vr-card-interactive vr-card-enter overflow-hidden"
                  >
                    {/* 1. Creator Header */}
                    <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
                      <div className="flex min-w-0 flex-1 items-center gap-3 text-left">
                        <button
                          type="button"
                          onClick={() =>
                            getUserStoryState(post.authorUid) !== 'none'
                              ? openStoryViewer(post.authorUid)
                              : onViewCreator(post.authorUid)
                          }
                          aria-label={`View ${post.authorDisplayName}`}
                          className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/40"
                        >
                          <Avatar
                            src={post.authorAvatarUrl}
                            name={post.authorDisplayName}
                            size="md"
                            storyRing={getUserStoryState(post.authorUid)}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onViewCreator(post.authorUid)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="truncate text-sm font-semibold text-[#F8FAFC] hover:underline">
                              {post.authorDisplayName}
                            </span>
                            <TierBadge
                              tier={getUserTier(post.authorUid)}
                              tierConfigs={tiers}
                              size="xs"
                              interactive={false}
                            />
                            <span className="truncate text-xs text-[#94A3B8]">
                              @{post.authorUsername}
                            </span>
                          </div>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#7C9289]">
                            <span>{formatTimestamp(post.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <VisIcon className="h-3 w-3" />
                            <span>{vis.label}</span>
                          </p>
                        </button>
                      </div>

                      <div
                        className="relative flex shrink-0 items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!isSelf && !isFollowing && (
                          <button
                            type="button"
                            onClick={() => void handleFollow(post.authorUid)}
                            className="inline-flex h-8 items-center gap-1 rounded-full bg-[#064E3B] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#064E3B]"
                          >
                            <UserPlus className="h-3 w-3" />
                            Follow
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuId((cur) => (cur === post.id ? null : post.id))
                          }
                          aria-label="Post options"
                          className="flex h-8 w-8 items-center justify-center rounded-full text-[#94A3B8] transition-colors hover:bg-[#172B23] hover:text-[#F8FAFC]"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>

                        {openMenuId === post.id && (
                          <div className="animate-view-in vr-shadow-md absolute right-0 top-9 z-20 w-48 overflow-hidden rounded-xl border border-[#244438] bg-[#12221B]/90 py-1 text-xs text-[#F0FDF4]">
                            {isSelf && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setEditPost(post);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                                >
                                  <Edit3 className="h-3.5 w-3.5 text-[#F8FAFC]" />
                                  Edit post
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setDeletingPost(post);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#FCA5A5] hover:bg-[#C94A4A]/5"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Delete post
                                </button>
                              </>
                            )}
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  void handleFollow(post.authorUid);
                                }}
                                className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                              >
                                {isFollowing ? (
                                  <UserCheck className="h-3.5 w-3.5 text-[#34D399]" />
                                ) : (
                                  <UserPlus className="h-3.5 w-3.5" />
                                )}
                                {isFollowing ? 'Unfollow creator' : 'Follow creator'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                void handleCopyPostLink(post);
                              }}
                              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Copy link
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setSharePost(post);
                              }}
                              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                              Share
                            </button>
                            {!isSelf && isVideoPost(post) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  if (profile) setTipPost(post);
                                  else onOpenAuth();
                                }}
                                className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#F3D986] hover:bg-[#172B23]/85"
                              >
                                <Coins className="h-3.5 w-3.5 text-[#D4AF37]" />
                                Tip creator
                              </button>
                            )}
                            {!isSelf && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleHidePost(post.id)}
                                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                                >
                                  <EyeOff className="h-3.5 w-3.5" />
                                  Hide post
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setReportPost(post);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#FCA5A5] hover:bg-[#C94A4A]/5"
                                >
                                  <Flag className="h-3.5 w-3.5" />
                                  Report post
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 2. Clean Unmodified Media */}
                    {hasMedia && (
                      <div className="w-full overflow-hidden border-y border-[#244438] bg-[#0B1A16]">
                        {mediaFailed ? (
                          <div className="flex h-48 items-center justify-center bg-[#0E201B] text-xs text-[#9CB4A9]">
                            Media failed to load.
                          </div>
                        ) : isVideoMedia ? (
                          <video
                            src={post.mediaUrl}
                            controls
                            playsInline
                            preload="metadata"
                            onError={() => setFailedMediaIds((s) => new Set(s).add(post.id))}
                            className="max-h-[520px] w-full object-contain"
                            style={{ filter: cssFilter }}
                          />
                        ) : (
                          <img
                            src={post.mediaUrl}
                            alt={post.overlayText || post.caption || 'Uploaded post image'}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={() => setFailedMediaIds((s) => new Set(s).add(post.id))}
                            className="max-h-[560px] w-full object-contain"
                            style={{ filter: cssFilter }}
                          />
                        )}
                      </div>
                    )}

                    {/* 3. Heading -> Caption -> Hashtags strictly BELOW media */}
                    {(post.overlayText || post.caption || post.hashtags.length > 0) && (
                      <div className="px-4 py-3.5">
                        {post.overlayText && (
                          <h3 className="text-[15px] font-semibold leading-snug text-[#F8FAFC]">
                            {post.overlayText}
                          </h3>
                        )}

                        {post.caption && (
                          <div className={post.overlayText ? 'mt-1.5' : ''}>
                            <p
                              className={`whitespace-pre-wrap text-sm leading-relaxed text-[#E2E8F0] ${
                                isExpanded || !hasLongCaption ? '' : 'line-clamp-3'
                              }`}
                            >
                              {post.caption}
                            </p>
                            {hasLongCaption && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedCaptions((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(post.id)) next.delete(post.id);
                                    else next.add(post.id);
                                    return next;
                                  })
                                }
                                className="mt-1 text-xs font-semibold text-[#60A5FA] hover:underline"
                              >
                                {isExpanded ? 'Show less' : 'See more'}
                              </button>
                            )}
                          </div>
                        )}

                        {post.hashtags.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-x-2 gap-y-1">
                            {post.hashtags.map((tag) => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => onSearchTag(tag)}
                                className="text-xs font-medium text-[#60A5FA] hover:underline"
                              >
                                {tag}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 4. Reaction Summary & Stats Row */}
                    {(post.likesCount > 0 ||
                      post.commentsCount > 0 ||
                      post.sharesCount > 0 ||
                      (post.tipsTotalCoins || 0) > 0) && (
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#244438] px-4 py-2 text-xs text-[#94A3B8]">
                        <ReactionSummary
                          total={post.likesCount}
                          counts={post.reactionCounts}
                          currentReaction={currentReaction}
                        />
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          {(post.tipsTotalCoins || 0) > 0 && (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums text-[#F3D986]">
                              <Coins className="h-3 w-3 text-[#D4AF37]" />
                              {formatCompactNumber(post.tipsTotalCoins || 0)} tipped
                            </span>
                          )}
                          {post.commentsCount > 0 && (
                            <button
                              type="button"
                              onClick={() => void handleOpenComments(post)}
                              className="inline-flex items-center gap-1 hover:underline"
                            >
                              <span
                                key={`${post.id}_${commentPopCounts[post.id] || 0}`}
                                className={`inline-block font-mono tabular-nums ${
                                  commentPopCounts[post.id] ? 'animate-comment-count-pop' : ''
                                }`}
                              >
                                {formatCompactNumber(post.commentsCount)}
                              </span>
                              <span>{post.commentsCount === 1 ? 'comment' : 'comments'}</span>
                            </button>
                          )}
                          {post.sharesCount > 0 && (
                            <span>
                              {formatCompactNumber(post.sharesCount)}{' '}
                              {post.sharesCount === 1 ? 'share' : 'shares'}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 5. Footer Actions */}
                    <div
                      className={`grid border-t border-[#244438] px-1.5 py-1 sm:px-2 ${
                        !isSelf && isVideoPost(post) ? 'grid-cols-5' : 'grid-cols-4'
                      }`}
                    >
                      <div className="flex min-w-0 items-center justify-center">
                        <ReactionButton
                          currentReaction={currentReaction}
                          compact={!isSelf && isVideoPost(post)}
                          defaultReaction="love"
                          onSelect={(r) => void handleSetReaction(post, r)}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleOpenComments(post)}
                        className="flex min-h-[40px] items-center justify-center gap-1 rounded-xl text-xs font-semibold text-[#CBD5E1] transition-colors hover:bg-[#2563EB]/16 hover:text-[#60A5FA]"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span className={!isSelf && isVideoPost(post) ? 'hidden sm:inline' : ''}>
                          Comment
                        </span>
                      </button>

                      {!isSelf && isVideoPost(post) && (
                        <button
                          type="button"
                          onClick={() => (profile ? setTipPost(post) : onOpenAuth())}
                          aria-label={`Tip @${post.authorUsername}`}
                          className="flex min-h-[40px] items-center justify-center gap-1 rounded-xl text-xs font-semibold text-[#F3D986] transition-colors hover:bg-[#172B23]/85 hover:text-[#F8FAFC]"
                        >
                          <Coins className="h-4 w-4 text-[#D4AF37]" />
                          <span>Tip</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setSharePost(post)}
                        className="flex min-h-[40px] items-center justify-center gap-1 rounded-xl text-xs font-semibold text-[#CBD5E1] transition-colors hover:bg-[#2563EB]/16 hover:text-[#60A5FA]"
                      >
                        <Share2 className="h-4 w-4" />
                        <span className={!isSelf && isVideoPost(post) ? 'hidden sm:inline' : ''}>
                          Share
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleSave(post)}
                        className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl text-xs font-semibold transition-colors hover:bg-[#D4AF37]/14 ${
                          isSaved ? 'text-[#D4AF37]' : 'text-[#CBD5E1]'
                        }`}
                      >
                        <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
                        <span className={!isSelf && isVideoPost(post) ? 'hidden sm:inline' : ''}>
                          {isSaved ? 'Saved' : 'Save'}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}

              {hasMore && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                    className="min-h-[40px] rounded-full border border-[#244438] bg-[#12221B]/90 px-6 text-xs font-semibold text-[#60A5FA] transition-colors hover:bg-[#2563EB]/16"
                  >
                    Load more posts
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT SIDEBAR — Coin Balance, Live Messenger, Suggested Creators */}
        <aside className="sticky top-[76px] hidden w-72 shrink-0 self-start space-y-4 xl:block">
          {profile && wallet && (
            <button
              type="button"
              onClick={onOpenRewards}
              className="vr-glass-l4 vr-card-interactive flex w-full items-center justify-between rounded-2xl p-4 text-left"
            >
              <div>
                <p className="text-xs font-semibold text-[#F3D986]">Coin Balance</p>
                <p className="mt-1 font-mono text-2xl font-bold tracking-tight text-[#F8FAFC]">
                  <AnimatedCounter value={wallet.availableCoins} formatter={formatCompactNumber} />
                </p>
              </div>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/15 text-[#F3D986] shadow-[0_0_16px_rgba(212,175,55,0.2)]">
                <Coins className="h-5 w-5" />
              </span>
            </button>
          )}

          {/* Live Messenger Recent Chats */}
          {profile && (
            <section className="vr-shadow rounded-2xl border border-[#244438] bg-[#12221B]/90 p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
                  Messenger
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate?.('messages')}
                  className="text-[11px] font-semibold text-[#60A5FA] hover:underline"
                >
                  Open all
                </button>
              </div>
              {recentConvs.length === 0 ? (
                <p className="mt-3 text-xs text-[#94A3B8]">
                  No conversations yet. Visit a creator profile to start chatting.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {recentConvs.map((conv) => {
                    const otherUid = conv.participantUids.find((u) => u !== profile.uid) || '';
                    const partner = otherUid ? chatPartners[otherUid] : undefined;
                    const isUserA = conv.participantUids[0] === profile.uid;
                    const unread = isUserA ? conv.unreadForUidA : conv.unreadForUidB;
                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => {
                          if (otherUid && onMessageCreator) onMessageCreator(otherUid);
                          else onNavigate?.('messages');
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition-colors hover:bg-[#172B23]"
                      >
                        <Avatar
                          src={partner?.avatarUrl}
                          name={partner?.displayName || 'Creator'}
                          size="sm"
                          storyRing={getUserStoryState(otherUid)}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[#F8FAFC]">
                            {partner?.displayName || 'Creator'}
                          </p>
                          <p className="truncate text-[10px] text-[#94A3B8]">
                            {conv.lastMessageText || 'Say hello'}
                          </p>
                        </div>
                        {unread > 0 && (
                          <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2563EB] px-1 font-mono text-[9px] font-bold text-white">
                            {unread > 9 ? '9+' : unread}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {creators.length > 0 && (
            <section className="vr-shadow rounded-2xl border border-[#244438] bg-[#12221B]/90 p-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
                Suggested Creators
              </h2>
              <div className="mt-3 space-y-3">
                {creators.slice(0, 5).map((creator) => {
                  const isFollowing = followingSet.has(creator.uid);
                  return (
                    <div key={creator.uid} className="flex items-center justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => onViewCreator(creator.uid)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <Avatar
                          src={creator.avatarUrl}
                          name={creator.displayName}
                          size="sm"
                          storyRing={getUserStoryState(creator.uid)}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#F8FAFC] hover:underline">
                            {creator.displayName}
                          </p>
                          <p className="truncate text-[11px] text-[#94A3B8]">
                            @{creator.username}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleFollow(creator.uid)}
                        className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                          isFollowing
                            ? 'border-[#244438] bg-[#172B23] text-[#34D399]'
                            : 'border-[#10B981]/35 bg-[#064E3B] text-white hover:bg-[#064E3B]'
                        }`}
                      >
                        {isFollowing ? 'Following' : 'Follow'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </aside>
      </div>

      {/* Comments Sheet / Modal with Nested Replies */}
      <ModalPortal
        open={Boolean(commentPost)}
        onClose={() => {
          setCommentPost(null);
          setReplyTo(null);
          setEditingCommentId(null);
        }}
        ariaLabel="Comments"
        align="bottom-sheet"
        zIndexClass="z-[105]"
      >
        {commentPost && (
          <div
            className="animate-sheet-up vr-shadow-modal flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#244438] bg-[#12221B]/90 text-[#F0FDF4] sm:max-w-md sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#244438] px-5 py-4">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#F8FAFC]">
                <span>Comments</span>
                <span
                  key={`hdr_${commentPost.id}_${commentPopCounts[commentPost.id] || 0}`}
                  className={`inline-flex min-w-[22px] items-center justify-center rounded-full border border-[#244438] bg-[#172B23] px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#F8FAFC] ${
                    commentPopCounts[commentPost.id] ? 'animate-comment-count-pop' : ''
                  }`}
                >
                  {formatCompactNumber(commentPost.commentsCount)}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setCommentPost(null)}
                aria-label="Close comments"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#244438] text-[#94A3B8] hover:bg-[#172B23]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {commentsLoading ? (
                <div className="space-y-3">
                  {[0, 1].map((i) => (
                    <div key={i} className="vr-skeleton h-12 rounded-xl" />
                  ))}
                </div>
              ) : topLevelComments.length === 0 ? (
                <p className="py-10 text-center text-xs text-[#94A3B8]">
                  No comments yet. Be the first to reply.
                </p>
              ) : (
                topLevelComments.map((c) => renderCommentNode(c))
              )}
            </div>

            <div className="border-t border-[#244438] px-4 py-3">
              {replyTo && (
                <div className="mb-2 flex items-center justify-between rounded-lg bg-[#172B23] px-3 py-1.5 text-[11px] text-[#F8FAFC]">
                  <span className="truncate">
                    Replying to <strong>@{replyTo.authorUsername}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="ml-2 font-semibold text-[#94A3B8] hover:text-[#F8FAFC]"
                  >
                    Cancel
                  </button>
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={400}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSubmitComment();
                    }
                  }}
                  placeholder={
                    profile
                      ? replyTo
                        ? `Reply to @${replyTo.authorUsername}...`
                        : 'Write a comment...'
                      : 'Sign in to comment'
                  }
                  className="vr-input flex-1 rounded-full px-4 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={submittingComment || !commentText.trim()}
                  onClick={() => void handleSubmitComment()}
                  aria-label="Send comment"
                  className="vr-btn-blue vr-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={1.9} />
                </button>
              </div>
            </div>
          </div>
        )}
      </ModalPortal>

      {/* Share Sheet Modal */}
      <ShareSheetModal
        open={Boolean(sharePost)}
        onClose={() => setSharePost(null)}
        post={sharePost}
        onShared={handlePostShared}
      />

      {/* Owner Edit Post Modal */}
      <PostEditModal
        open={Boolean(editPost)}
        onClose={() => setEditPost(null)}
        post={editPost}
        onSave={handleSaveEditedPost}
      />

      {/* Owner Confirm Delete Modal */}
      <ConfirmDeleteModal
        open={Boolean(deletingPost)}
        onClose={() => setDeletingPost(null)}
        onConfirm={handleConfirmDeletePost}
        busy={deleteBusy}
        title="Delete this post?"
        description="This permanently removes your post and its media from VeloReels."
      />

      {/* Tip Creator Modal for Video Posts */}
      <TipCreatorModal
        open={Boolean(tipPost)}
        onClose={() => setTipPost(null)}
        post={tipPost}
        onOpenAuth={onOpenAuth}
        onOpenRewards={onOpenRewards}
        onTipped={(res) => {
          setAllPosts((prev) =>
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
        ariaLabel="Report Post"
        align="center"
        zIndexClass="z-[110]"
      >
        <div
          className="animate-modal-pop vr-shadow-modal w-full max-w-sm rounded-2xl border border-[#244438] bg-[#12221B]/90 p-5 text-[#F0FDF4]"
          onClick={(e) => e.stopPropagation()}
        >
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Report Post</h3>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Help keep VeloReels safe by telling moderators why you are reporting this post.
          </p>
          <select
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            className="vr-input mt-3 w-full px-3 py-2 text-xs"
          >
            <option>Misleading or inappropriate content</option>
            <option>Spam or scam</option>
            <option>Harassment or hate speech</option>
            <option>Copyright infringement</option>
          </select>
          <textarea
            rows={2}
            maxLength={400}
            value={reportDetails}
            onChange={(e) => setReportDetails(e.target.value)}
            placeholder="Optional details..."
            className="vr-input mt-2.5 w-full px-3 py-2 text-xs"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReportPost(null)}
              className="vr-btn-outline vr-focus min-h-[36px] px-4 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSubmitReport()}
              className="vr-btn-danger vr-focus min-h-[36px] px-4 text-xs font-semibold"
            >
              Submit Report
            </button>
          </div>
        </div>
      </ModalPortal>
    </div>
  );
}
