import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  UserPlus,
  UserCheck,
  Volume2,
  VolumeX,
  Flag,
  Ban,
  Send,
  X,
  Play,
  Film,
  PlusSquare,
  MoreHorizontal,
  ArrowLeft,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  addComment,
  blockUser,
  checkLikedByUser,
  incrementShareCount,
  listApprovedPosts,
  listBlockedIds,
  listComments,
  listFollowingIds,
  listSavedPostIds,
  recordEligibleView,
  submitReport,
  toggleFollow,
  toggleLike,
  toggleSavePost,
} from '../lib/db.ts';
import {
  FILTER_PRESETS,
  formatCompactNumber,
  formatTimestamp,
} from '../lib/validation.ts';
import { ASSET_IMAGES, type Post, type PostComment } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface ReelsFeedViewProps {
  onOpenAuth: () => void;
  onNavigateCreate: () => void;
  onViewCreator: (uid: string) => void;
  onBack?: () => void;
  initialPostId?: string | null;
  refreshSignal?: number;
}

export function ReelsFeedView({
  onOpenAuth,
  onNavigateCreate,
  onViewCreator,
  onBack,
  initialPostId,
  refreshSignal = 0,
}: ReelsFeedViewProps) {
  const { profile, refreshWallet } = useAuth();
  const { showToast } = useToast();

  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(true);
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [savedSet, setSavedSet] = useState<Set<string>>(new Set());
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());

  // Comments bottom sheet
  const [commentPost, setCommentPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // Report modal
  const [reportPost, setReportPost] = useState<Post | null>(null);
  const [reportReason, setReportReason] = useState('Inappropriate content');
  const [reportDetails, setReportDetails] = useState('');

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [approved, following, blocked, saved] = await Promise.all([
        listApprovedPosts(30),
        profile ? listFollowingIds(profile.uid) : Promise.resolve(new Set<string>()),
        profile ? listBlockedIds(profile.uid) : Promise.resolve(new Set<string>()),
        profile ? listSavedPostIds(profile.uid) : Promise.resolve(new Set<string>()),
      ]);
      setFollowingSet(following);
      setSavedSet(saved);
      const visibleAll = approved.filter((p) => !blocked.has(p.authorUid));
      // Dedicated Reels experience prioritizes vertical video reels; keeps initialPostId first if provided
      const onlyReels = visibleAll.filter((p) => p.mediaType === 'reel');
      const ordered = onlyReels.length > 0 ? onlyReels : visibleAll;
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
        const likesEntries = await Promise.all(
          ordered.slice(0, 15).map(async (p) => [p.id, await checkLikedByUser(p.id, profile.uid)] as const)
        );
        setLikedMap(Object.fromEntries(likesEntries));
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

  const handleToggleLike = async (post: Post, forceLike = false) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    const prevLiked = Boolean(likedMap[post.id]);
    if (forceLike && prevLiked) return;
    setLikedMap((m) => ({ ...m, [post.id]: !prevLiked }));
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? { ...p, likesCount: Math.max(0, p.likesCount + (prevLiked ? -1 : 1)) }
          : p
      )
    );
    try {
      const nowLiked = await toggleLike(post, profile);
      setLikedMap((m) => ({ ...m, [post.id]: nowLiked }));
      if (nowLiked) void refreshWallet();
    } catch {
      setLikedMap((m) => ({ ...m, [post.id]: prevLiked }));
      showToast('Could not update like', 'error');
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

  const handleOpenComments = async (post: Post) => {
    setCommentPost(post);
    setLoadingComments(true);
    try {
      const list = await listComments(post.id);
      setComments(list);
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
      const added = await addComment(commentPost, profile, commentBody);
      setComments((prev) => [added, ...prev]);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === commentPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p
        )
      );
      setCommentPost((prev) => (prev ? { ...prev, commentsCount: prev.commentsCount + 1 } : null));
      setCommentBody('');
      void refreshWallet();
      showToast('Comment posted', 'success');
    } catch {
      showToast('Could not post comment', 'error');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleShare = async (post: Post) => {
    const shareUrl = `${window.location.origin}/?post=${post.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Link copied', 'success', 'Ready to share.');
    } catch {
      showToast('Share link', 'info', shareUrl);
    }
    await incrementShareCount(post);
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, sharesCount: p.sharesCount + 1 } : p))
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

  if (loading) {
    return (
      <div className="mx-auto flex max-w-[420px] flex-col items-center justify-center px-0 py-0 sm:px-4 sm:py-6">
        <div className="h-[100dvh] w-full animate-pulse bg-[#EAF2ED] sm:h-[calc(100dvh-160px)] sm:rounded-2xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <p className="text-sm text-[#C94A4A]">{error}</p>
        <button
          type="button"
          onClick={() => void loadFeed()}
          className="mt-4 min-h-[42px] rounded-xl bg-[#123C32] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
        >
          Retry
        </button>
      </div>
    );
  }

  if (posts.length === 0) {
    return (
      <div className="animate-view-in mx-auto max-w-4xl px-4 py-8 lg:px-8 lg:py-14">
        <div className="vr-shadow overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white">
          <div className="grid items-stretch md:grid-cols-12">
            <div className="relative min-h-[280px] md:col-span-7">
              <img
                src={ASSET_IMAGES.heroStudio}
                alt="Minimalist video production studio"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B1A16]/90 via-[#123C32]/40 to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 text-[#F1F6F3]">
                <p className="text-xs font-semibold text-[#D6B76A]">
                  Verified feed · Moderator reviewed
                </p>
                <h1 className="mt-1.5 font-display text-2xl font-bold leading-tight text-balance sm:text-3xl">
                  Ready for the first reel
                </h1>
              </div>
            </div>
            <div className="flex flex-col justify-center p-7 md:col-span-5">
              <Film className="h-6 w-6 text-[#26845F]" />
              <h2 className="mt-4 font-display text-lg font-bold text-[#123C32]">
                No approved reels yet
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#68756E]">
                Every video and photo shown here comes directly from community creators and passes moderation before publishing.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={profile ? onNavigateCreate : onOpenAuth}
                  className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl bg-[#123C32] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#164B3D]"
                >
                  <PlusSquare className="h-4 w-4" />
                  {profile ? 'Create first reel' : 'Sign in to create'}
                </button>
                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl border border-[#DCE5DF] px-4 text-sm font-medium text-[#17251F] transition-colors hover:bg-[#EAF2ED]"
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
    <div className="flex h-[100dvh] w-full justify-center bg-[#0B1A16] lg:h-[calc(100dvh-132px)] lg:bg-[#F5F7F5]">
      <div className="reels-snap no-scrollbar flex h-full w-full max-w-[430px] flex-col overflow-y-auto px-0 lg:py-3">
        {posts.map((post) => (
          <ReelCard
            key={post.id}
            post={post}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            isLiked={Boolean(likedMap[post.id])}
            isSaved={savedSet.has(post.id)}
            isFollowing={followingSet.has(post.authorUid)}
            isSelf={profile?.uid === post.authorUid}
            viewerUid={profile?.uid}
            onBack={onBack}
            onLike={() => void handleToggleLike(post)}
            onDoubleTapLike={() => void handleToggleLike(post, true)}
            onSave={() => void handleToggleSave(post)}
            onFollow={() => void handleFollow(post.authorUid)}
            onComment={() => void handleOpenComments(post)}
            onShare={() => void handleShare(post)}
            onReport={() => setReportPost(post)}
            onBlock={() => void handleBlock(post)}
            onViewCreator={() => onViewCreator(post.authorUid)}
            onEligibleView={(sec) => {
              if (profile) {
                void recordEligibleView(post, profile.uid, sec).then((recorded) => {
                  if (recorded) {
                    setPosts((prev) =>
                      prev.map((p) => (p.id === post.id ? { ...p, viewsCount: p.viewsCount + 1 } : p))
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
      {commentPost && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B1A16]/70 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setCommentPost(null)}
        >
          <div
            className="animate-view-in flex max-h-[78vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#DCE5DF] bg-white shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-[#DCE5DF] sm:hidden" />
            <div className="flex items-center justify-between border-b border-[#DCE5DF] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#123C32]">
                Comments{' '}
                <span className="font-mono text-xs font-normal tabular-nums text-[#68756E]">
                  {commentPost.commentsCount}
                </span>
              </h2>
              <button
                type="button"
                onClick={() => setCommentPost(null)}
                aria-label="Close comments"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#68756E] transition-colors hover:bg-[#EAF2ED] hover:text-[#123C32]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {loadingComments ? (
                <div className="space-y-3">
                  <div className="h-12 animate-pulse rounded-lg bg-[#EAF2ED]" />
                  <div className="h-12 animate-pulse rounded-lg bg-[#EAF2ED]" />
                </div>
              ) : comments.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#68756E]">
                  No comments yet.
                </p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} className="flex gap-3">
                    <Avatar src={c.authorAvatarUrl} name={c.authorDisplayName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-[#123C32]">
                          @{c.authorUsername}
                        </span>
                        <span className="text-[#84928B]">{formatTimestamp(c.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-[#17251F]">
                        {c.body}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-[#DCE5DF] p-4">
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
                  className="min-w-0 flex-1 rounded-full border border-[#DCE5DF] bg-[#F5F7F5] px-4 py-2.5 text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={submittingComment || !commentBody.trim()}
                  onClick={() => void handleAddComment()}
                  aria-label="Send comment"
                  className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#1769E8] text-white transition-colors hover:bg-[#124DAA] disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportPost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1A16]/70 p-4 backdrop-blur-xs"
          onClick={() => setReportPost(null)}
        >
          <div
            className="animate-view-in w-full max-w-sm rounded-2xl border border-[#DCE5DF] bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-semibold text-[#123C32]">
              Report post
            </h2>
            <p className="mt-1 text-xs text-[#68756E]">
              Select why @{reportPost.authorUsername}&apos;s post should be reviewed.
            </p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="mt-4 w-full rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3 py-2.5 text-sm text-[#17251F] focus:border-[#26845F] focus:outline-none"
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
              className="mt-3 w-full rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3 py-2 text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportPost(null)}
                className="min-h-[38px] rounded-xl border border-[#DCE5DF] px-4 text-xs font-medium text-[#68756E] hover:bg-[#EAF2ED]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitReport()}
                className="min-h-[38px] rounded-xl bg-[#123C32] px-4 text-xs font-semibold text-white hover:bg-[#164B3D]"
              >
                Submit report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface ReelCardProps {
  post: Post;
  muted: boolean;
  isLiked: boolean;
  isSaved: boolean;
  isFollowing: boolean;
  isSelf: boolean;
  viewerUid?: string;
  onBack?: () => void;
  onToggleMute: () => void;
  onLike: () => void;
  onDoubleTapLike: () => void;
  onSave: () => void;
  onFollow: () => void;
  onComment: () => void;
  onShare: () => void;
  onReport: () => void;
  onBlock: () => void;
  onViewCreator: () => void;
  onEligibleView: (seconds: number) => void;
}

function ReelCard({
  post,
  muted,
  isLiked,
  isSaved,
  isFollowing,
  isSelf,
  viewerUid,
  onBack,
  onToggleMute,
  onLike,
  onDoubleTapLike,
  onSave,
  onFollow,
  onComment,
  onShare,
  onReport,
  onBlock,
  onViewCreator,
  onEligibleView,
}: ReelCardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);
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
      setBurstHeart({ id: now, x, y });
      window.setTimeout(() => setBurstHeart(null), 650);
      onDoubleTapLike();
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
      className="reel-item relative mb-0 flex h-[100dvh] w-full shrink-0 overflow-hidden bg-[#0B1A16] lg:mb-4 lg:h-[calc(100dvh-156px)] lg:rounded-2xl lg:border lg:border-[#21453A] lg:shadow-xl"
    >
      {/* Video / Photo Interactive Surface */}
      <button
        type="button"
        onClick={handleSurfaceClick}
        aria-label={post.mediaType === 'reel' ? 'Tap to pause or double-tap to like' : 'Double-tap to like'}
        className="relative h-full w-full cursor-pointer text-left"
      >
        {post.mediaType === 'reel' ? (
          <video
            ref={videoRef}
            src={post.mediaUrl}
            poster={post.thumbnailUrl || undefined}
            muted={muted}
            loop
            playsInline
            className="h-full w-full object-cover"
            style={{ filter: cssFilter }}
          />
        ) : (
          <img
            src={post.mediaUrl}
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
            className="animate-heart-burst pointer-events-none absolute z-20"
          >
            <Heart className="h-20 w-20 fill-[#F5F5F5] text-[#F5F5F5] drop-shadow-xl" />
          </span>
        )}

      </button>

      {/* Top scrim for subtle text contrast */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent" />

      {/* Minimal Top Overlay */}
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

      {/* Measured Bottom Scrim */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

      {/* Bottom Creator Info & Expandable Caption */}
      <div className="absolute bottom-[96px] left-4 right-16 text-[#F5F5F5] lg:bottom-5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onViewCreator}
            className="flex items-center gap-2.5 text-left"
          >
            <Avatar src={post.authorAvatarUrl} name={post.authorDisplayName} size="sm" />
            <span className="text-sm font-medium hover:underline">@{post.authorUsername}</span>
          </button>

          {!isSelf && (
            <button
              type="button"
              onClick={onFollow}
              className={`inline-flex min-h-[28px] items-center gap-1 rounded-full border px-3 text-[11px] font-semibold transition-colors ${
 isFollowing
 ? 'border-white/35 bg-white/15 text-[#F1F6F3]'
 : 'border-[#26845F] bg-[#123C32]/90 text-white hover:bg-[#164B3D]'
 }`}
            >
              {isFollowing ? <UserCheck className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
              {isFollowing ? 'Following' : 'Follow'}
            </button>
          )}
        </div>

        {post.overlayText && (
          <p className="mt-2.5 text-sm font-semibold leading-snug text-[#F5F5F5]">
            {post.overlayText}
          </p>
        )}

        {post.caption && (
          <div className={`${post.overlayText ? 'mt-1' : 'mt-2.5'} text-[13px] leading-snug text-[#F5F5F5]/95`}>
            <p className={expandedCaption ? '' : 'line-clamp-2'}>{post.caption}</p>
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

      {/* Right Action Rail (minimal, uncluttered) */}
      <div className="absolute bottom-[96px] right-3 flex flex-col items-center gap-4 text-[#F5F5F5] lg:bottom-5">
        <button
          type="button"
          onClick={onLike}
          aria-label="Like post"
          className="flex flex-col items-center gap-1"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90">
            <Heart
              className={`h-[26px] w-[26px] drop-shadow-sm transition-colors ${
 isLiked ? 'fill-[#4C95FF] text-[#4C95FF]' : 'text-[#F5F5F5]'
 }`}
            />
          </span>
          <span className="font-mono text-[11px] tabular-nums drop-shadow-sm">
            {formatCompactNumber(post.likesCount)}
          </span>
        </button>

        <button
          type="button"
          onClick={onComment}
          aria-label="Open comments"
          className="flex flex-col items-center gap-1"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90">
            <MessageCircle className="h-[25px] w-[25px] drop-shadow-sm" />
          </span>
          <span className="font-mono text-[11px] tabular-nums drop-shadow-sm">
            {formatCompactNumber(post.commentsCount)}
          </span>
        </button>

        <button
          type="button"
          onClick={onSave}
          aria-label={isSaved ? 'Remove bookmark' : 'Save post'}
          className="flex flex-col items-center gap-1"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90">
            <Bookmark
              className={`h-[24px] w-[24px] drop-shadow-sm transition-colors ${
 isSaved ? 'fill-[#D6B76A] text-[#D6B76A]' : 'text-[#F5F5F5]'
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
          aria-label="Share post"
          className="flex flex-col items-center gap-1"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90">
            <Share2 className="h-[23px] w-[23px] drop-shadow-sm" />
          </span>
          <span className="font-mono text-[11px] tabular-nums drop-shadow-sm">
            {formatCompactNumber(post.sharesCount)}
          </span>
        </button>

        {!isSelf && (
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
              <div className="animate-view-in absolute bottom-10 right-0 z-30 w-40 overflow-hidden rounded-xl border border-[#21453A] bg-[#11251F] py-1 text-left text-xs text-[#F1F6F3] shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onReport();
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#17322A]"
                >
                  <Flag className="h-3.5 w-3.5 text-[#9CB4A9]" />
                  Report post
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
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
