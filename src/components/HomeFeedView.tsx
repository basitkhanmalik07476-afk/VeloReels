import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Coins,
  Copy,
  EyeOff,
  Film,
  Flag,
  Globe,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  MoreHorizontal,
  PenSquare,
  Play,
  RefreshCw,
  Send,
  Share2,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  addComment,
  checkLikedByUser,
  incrementShareCount,
  listApprovedPosts,
  listBlockedIds,
  listComments,
  listFollowingIds,
  listPublicCreators,
  listSavedPostIds,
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
import type { CreateLaunchOption, Post, PostComment, PublicProfile } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { StoriesBar } from './StoriesBar.tsx';

interface HomeFeedViewProps {
  refreshSignal: number;
  onOpenAuth: () => void;
  onLaunchCreate: (option: CreateLaunchOption) => void;
  onOpenReels: (postId?: string) => void;
  onViewCreator: (uid: string) => void;
  onSearchTag: (tag: string) => void;
  onOpenRewards: () => void;
}

const HIDDEN_POSTS_KEY = 'veloreels_hidden_posts_v1';
const PAGE_SIZE = 10;

function loadHiddenPostIds(): Set<string> {
  try {
    const raw = localStorage.getItem(HIDDEN_POSTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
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

export function HomeFeedView({
  refreshSignal,
  onOpenAuth,
  onLaunchCreate,
  onOpenReels,
  onViewCreator,
  onSearchTag,
  onOpenRewards,
}: HomeFeedViewProps) {
  const { profile, wallet } = useAuth();
  const { getUserStoryState, openStoryViewer } = useStories();
  const { showToast } = useToast();

  const [feedTab, setFeedTab] = useState<'forYou' | 'following'>('forYou');
  const [allPosts, setAllPosts] = useState<Post[]>([]);
  const [creators, setCreators] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [savedSet, setSavedSet] = useState<Set<string>>(new Set());
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());
  const [hiddenSet, setHiddenSet] = useState<Set<string>>(() => loadHiddenPostIds());
  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(new Set());
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [failedMediaIds, setFailedMediaIds] = useState<Set<string>>(new Set());

  // Comments modal
  const [commentPost, setCommentPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // Report modal
  const [reportPost, setReportPost] = useState<Post | null>(null);
  const [reportReason, setReportReason] = useState('Misleading or inappropriate content');
  const [reportDetails, setReportDetails] = useState('');

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [approved, publicCreators, following, blocked, saved] =
        await Promise.all([
          listApprovedPosts(60),
          listPublicCreators(12),
          profile ? listFollowingIds(profile.uid) : Promise.resolve(new Set<string>()),
          profile ? listBlockedIds(profile.uid) : Promise.resolve(new Set<string>()),
          profile ? listSavedPostIds(profile.uid) : Promise.resolve(new Set<string>()),
        ]);

      const visible = approved.filter((p) => !blocked.has(p.authorUid));
      setAllPosts(visible);
      setCreators(publicCreators.filter((c) => c.uid !== profile?.uid && !blocked.has(c.uid)));
      setFollowingSet(following);
      setSavedSet(saved);

      if (profile && visible.length > 0) {
        const likes = await Promise.all(
          visible.slice(0, 20).map(async (p) => [p.id, await checkLikedByUser(p.id, profile.uid)] as const)
        );
        setLikedMap(Object.fromEntries(likes));
      } else {
        setLikedMap({});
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

  // Separate Home social posts (photo / text / video posts) from Reels
  const reelPreviews = useMemo(
    () => allPosts.filter((p) => p.mediaType === 'reel').slice(0, 12),
    [allPosts]
  );

  const feedPosts = useMemo(() => {
    const socialPosts = allPosts.filter(
      (p) => p.mediaType !== 'reel' && !hiddenSet.has(p.id)
    );
    if (feedTab === 'following') {
      return socialPosts.filter((p) => followingSet.has(p.authorUid) || p.authorUid === profile?.uid);
    }
    return socialPosts;
  }, [allPosts, feedTab, followingSet, hiddenSet, profile?.uid]);

  const paginatedPosts = feedPosts.slice(0, visibleCount);
  const hasMore = visibleCount < feedPosts.length;

  const handleToggleLike = async (post: Post) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    const prevLiked = Boolean(likedMap[post.id]);
    setLikedMap((m) => ({ ...m, [post.id]: !prevLiked }));
    setAllPosts((prev) =>
      prev.map((p) =>
        p.id === post.id ? { ...p, likesCount: Math.max(0, p.likesCount + (prevLiked ? -1 : 1)) } : p
      )
    );
    try {
      const nowLiked = await toggleLike(post, profile);
      setLikedMap((m) => ({ ...m, [post.id]: nowLiked }));
    } catch {
      setLikedMap((m) => ({ ...m, [post.id]: prevLiked }));
      setAllPosts((prev) =>
        prev.map((p) =>
          p.id === post.id ? { ...p, likesCount: Math.max(0, p.likesCount + (prevLiked ? 1 : -1)) } : p
        )
      );
      showToast('Could not update like', 'error');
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

  const handleShare = async (post: Post) => {
    const shareUrl = `${window.location.origin}/?post=${post.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      await incrementShareCount(post);
      setAllPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, sharesCount: p.sharesCount + 1 } : p))
      );
      showToast('Post link copied', 'success');
    } catch {
      showToast('Could not copy link', 'error');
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
    setCommentText('');
    setCommentsLoading(true);
    try {
      const list = await listComments(post.id);
      setComments(list);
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
      const created = await addComment(commentPost, profile, commentText.trim());
      setComments((prev) => [created, ...prev]);
      setCommentText('');
      setAllPosts((prev) =>
        prev.map((p) => (p.id === commentPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p))
      );
      showToast('Comment posted', 'success');
    } catch {
      showToast('Could not post comment', 'error');
    } finally {
      setSubmittingComment(false);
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

  return (
    <div className="bg-[#F5F7F5] text-[#17251F]">
      {/* Main Layout: Centered Feed + Optional Right Sidebar */}
      <div className="mx-auto flex max-w-6xl justify-center gap-6 px-3 py-4 sm:px-4 lg:px-6 lg:py-5">
        <div className="w-full min-w-0 max-w-[600px] space-y-4">
          {/* 1. Post Composer Card */}
          <section className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white p-4">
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
                className="flex min-h-[42px] flex-1 items-center rounded-full border border-[#DCE5DF] bg-[#F5F7F5] px-4 text-left text-sm text-[#68756E] transition-colors hover:border-[#C3D4CA] hover:bg-[#EAF2ED]"
              >
                {profile
                  ? `What's on your mind, ${profile.displayName.split(' ')[0]}?`
                  : "What's on your mind?"}
              </button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#DCE5DF] pt-3">
              <button
                type="button"
                onClick={() => (profile ? onLaunchCreate('photo') : onOpenAuth())}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-[#26845F] transition-colors hover:bg-[#EAF2ED]"
              >
                <ImageIcon className="h-4 w-4" />
                Photo
              </button>
              <button
                type="button"
                onClick={() => (profile ? onLaunchCreate('video') : onOpenAuth())}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-[#1769E8] transition-colors hover:bg-[#EAF1FF]"
              >
                <Video className="h-4 w-4" />
                Video
              </button>
              <button
                type="button"
                onClick={() => (profile ? onLaunchCreate('post') : onOpenAuth())}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-[#9A782C] transition-colors hover:bg-[#F5F0E4]"
              >
                <PenSquare className="h-4 w-4" />
                Create Post
              </button>
            </div>
          </section>

          {/* 2. Horizontal Stories Strip (Live Real Data Only) */}
          <StoriesBar
            onCreateStory={() => (profile ? onLaunchCreate('story') : onOpenAuth())}
          />

          {/* 3. Feed Filters & Quick Reels Switch */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-full border border-[#DCE5DF] bg-white p-1">
              <button
                type="button"
                onClick={() => {
                  setFeedTab('forYou');
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
 feedTab === 'forYou'
 ? 'bg-[#1769E8] text-white'
 : 'text-[#68756E] hover:text-[#123C32]'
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
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
 feedTab === 'following'
 ? 'bg-[#1769E8] text-white'
 : 'text-[#68756E] hover:text-[#123C32]'
 }`}
              >
                Following
              </button>
            </div>

            <button
              type="button"
              onClick={() => onOpenReels()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#DCE5DF] bg-white px-3.5 text-xs font-semibold text-[#123C32] transition-colors hover:border-[#26845F] hover:bg-[#EAF2ED]"
            >
              <Film className="h-3.5 w-3.5 text-[#26845F]" />
              Watch Reels
            </button>
          </div>

          {/* 4. Connected Reels Discovery Strip (Real Approved Reels Only) */}
          {reelPreviews.length > 0 && (
            <section className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#123C32]">
                  <Film className="h-4 w-4 text-[#26845F]" />
                  Reels
                </h2>
                <button
                  type="button"
                  onClick={() => onOpenReels()}
                  className="text-xs font-medium text-[#1769E8] hover:underline"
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
                    className="group relative aspect-[9/16] w-[112px] shrink-0 overflow-hidden rounded-xl border border-[#DCE5DF] bg-[#123C32] text-left"
                  >
                    {reel.thumbnailUrl ? (
                      <img
                        src={reel.thumbnailUrl}
                        alt={reel.overlayText || reel.caption || 'Reel'}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <video
                        src={reel.mediaUrl}
                        muted
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-cover"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B1A16]/85 via-transparent to-[#0B1A16]/20" />
                    <span className="absolute bottom-2 left-2 right-2 flex items-center gap-1 font-mono text-[10px] tabular-nums text-[#F1F6F3]">
                      <Play className="h-3 w-3 fill-[#D6B76A] text-[#D6B76A]" />
                      {formatCompactNumber(reel.viewsCount)}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 5. Main Social Feed (Creator -> Media -> Heading -> Caption -> Hashtags -> Footer) */}
          {loading ? (
            <div className="space-y-4">
              {[0, 1].map((i) => (
                <div
                  key={i}
                  className="overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white p-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 animate-pulse rounded-full bg-[#EAF2ED]" />
                    <div className="space-y-1.5">
                      <div className="h-3.5 w-32 animate-pulse rounded bg-[#EAF2ED]" />
                      <div className="h-2.5 w-20 animate-pulse rounded bg-[#EAF2ED]" />
                    </div>
                  </div>
                  <div className="mt-4 h-64 w-full animate-pulse rounded-xl bg-[#EAF2ED]" />
                  <div className="mt-4 h-4 w-48 animate-pulse rounded bg-[#EAF2ED]" />
                  <div className="mt-2 h-3 w-full animate-pulse rounded bg-[#EAF2ED]" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white px-6 py-12 text-center">
              <p className="text-sm font-medium text-[#123C32]">{error}</p>
              <button
                type="button"
                onClick={() => void loadFeed()}
                className="mt-4 inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-[#123C32] px-5 text-xs font-semibold text-white hover:bg-[#164B3D]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          ) : paginatedPosts.length === 0 ? (
            <div className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white px-6 py-14 text-center">
              <h3 className="text-base font-semibold text-[#123C32]">
                {feedTab === 'following' ? 'No posts from people you follow yet' : 'Your Home feed is quiet'}
              </h3>
              <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-[#68756E]">
                {feedTab === 'following'
                  ? 'Follow creators in Explore or switch to For You to see public community posts.'
                  : 'Create the first post with a heading, photo, or video to start the conversation.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => (profile ? onLaunchCreate('post') : onOpenAuth())}
                  className="min-h-[40px] rounded-xl bg-[#123C32] px-5 text-xs font-semibold text-white hover:bg-[#164B3D]"
                >
                  Create Post
                </button>
                <button
                  type="button"
                  onClick={() => onSearchTag('')}
                  className="min-h-[40px] rounded-xl border border-[#DCE5DF] px-5 text-xs font-semibold text-[#1769E8] hover:bg-[#EAF1FF]"
                >
                  Find Creators
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {paginatedPosts.map((post) => {
                const isSelf = profile?.uid === post.authorUid;
                const isLiked = Boolean(likedMap[post.id]);
                const isSaved = savedSet.has(post.id);
                const isFollowing = followingSet.has(post.authorUid);
                const isExpanded = expandedCaptions.has(post.id);
                const hasLongCaption = post.caption.length > 160;
                const hasMedia = Boolean(post.mediaUrl);
                const isVideoMedia =
                  hasMedia && /\.(mp4|webm|mov|ogv)(\?|$)/i.test(post.mediaUrl);
                const cssFilter = FILTER_PRESETS[post.filterPreset]?.cssFilter || 'none';
                const mediaFailed = failedMediaIds.has(post.id);

                return (
                  <article
                    key={post.id}
                    className="vr-shadow overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white transition-colors"
                  >
                    {/* 1. Creator Information FIRST */}
                    <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
                      <div className="flex min-w-0 flex-1 items-center gap-3 text-left">
                        <button
                          type="button"
                          onClick={() =>
                            getUserStoryState(post.authorUid) !== 'none'
                              ? openStoryViewer(post.authorUid)
                              : onViewCreator(post.authorUid)
                          }
                          aria-label={
                            getUserStoryState(post.authorUid) !== 'none'
                              ? `View ${post.authorDisplayName}'s story`
                              : `View ${post.authorDisplayName}'s profile`
                          }
                          className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#26845F]/40"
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
                            <span className="truncate text-sm font-semibold text-[#123C32] hover:underline">
                              {post.authorDisplayName}
                            </span>
                            <span className="truncate text-xs text-[#68756E]">
                              @{post.authorUsername}
                            </span>
                          </div>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#84928B]">
                            <span>{formatTimestamp(post.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <Globe className="h-3 w-3" />
                            <span>Public</span>
                          </p>
                        </button>
                      </div>

                      <div className="relative flex shrink-0 items-center gap-1.5">
                        {!isSelf && !isFollowing && (
                          <button
                            type="button"
                            onClick={() => void handleFollow(post.authorUid)}
                            className="inline-flex h-8 items-center gap-1 rounded-full bg-[#123C32] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
                          >
                            <UserPlus className="h-3 w-3" />
                            Follow
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setOpenMenuId((cur) => (cur === post.id ? null : post.id))}
                          aria-label="Post options"
                          className="flex h-8 w-8 items-center justify-center rounded-full text-[#68756E] transition-colors hover:bg-[#EAF2ED] hover:text-[#123C32]"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>

                        {openMenuId === post.id && (
                          <div className="animate-view-in absolute right-0 top-9 z-20 w-44 overflow-hidden rounded-xl border border-[#DCE5DF] bg-white py-1 text-xs text-[#17251F] shadow-xl">
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  void handleFollow(post.authorUid);
                                }}
                                className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#EAF2ED]"
                              >
                                {isFollowing ? (
                                  <UserCheck className="h-3.5 w-3.5 text-[#26845F]" />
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
                                void handleShare(post);
                              }}
                              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#EAF2ED]"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Copy link
                            </button>
                            <button
                              type="button"
                              onClick={() => handleHidePost(post.id)}
                              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#EAF2ED]"
                            >
                              <EyeOff className="h-3.5 w-3.5" />
                              Hide post
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setReportPost(post);
                                }}
                                className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#C94A4A] hover:bg-[#C94A4A]/5"
                              >
                                <Flag className="h-3.5 w-3.5" />
                                Report post
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 2. Clean Unmodified Media SECOND (ZERO automatic heading overlay!) */}
                    {hasMedia && (
                      <div className="w-full overflow-hidden border-y border-[#DCE5DF] bg-[#0B1A16]">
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

                    {/* 3. Heading -> 4. Caption -> 5. Hashtags (ALL STRICTLY BELOW MEDIA) */}
                    {(post.overlayText || post.caption || post.hashtags.length > 0) && (
                      <div className="px-4 py-3.5">
                        {post.overlayText && (
                          <h3 className="text-[15px] font-semibold leading-snug text-[#123C32]">
                            {post.overlayText}
                          </h3>
                        )}

                        {post.caption && (
                          <div className={post.overlayText ? 'mt-1.5' : ''}>
                            <p
                              className={`text-sm leading-relaxed text-[#46554E] whitespace-pre-wrap ${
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
                                className="mt-1 text-xs font-semibold text-[#1769E8] hover:underline"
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
                                className="text-xs font-medium text-[#1769E8] hover:underline"
                              >
                                {tag}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 6. Post Footer Actions */}
                    <div className="grid grid-cols-4 border-t border-[#DCE5DF] px-2 py-1">
                      <button
                        type="button"
                        onClick={() => void handleToggleLike(post)}
                        className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs font-medium transition-colors hover:bg-[#EAF1FF] ${
 isLiked
 ? 'text-[#1769E8] font-semibold'
 : 'text-[#68756E]'
 }`}
                      >
                        <Heart className={`h-4 w-4 ${isLiked ? 'fill-[#1769E8]' : ''}`} />
                        <span className="font-mono tabular-nums">
                          {post.likesCount > 0 ? formatCompactNumber(post.likesCount) : 'Like'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleOpenComments(post)}
                        className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-[#68756E] transition-colors hover:bg-[#EAF1FF] hover:text-[#1769E8]"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span className="font-mono tabular-nums">
                          {post.commentsCount > 0 ? formatCompactNumber(post.commentsCount) : 'Comment'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleShare(post)}
                        className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-[#68756E] transition-colors hover:bg-[#EAF1FF] hover:text-[#1769E8]"
                      >
                        <Share2 className="h-4 w-4" />
                        <span>Share</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleSave(post)}
                        className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs font-medium transition-colors hover:bg-[#F5F0E4] ${
 isSaved
 ? 'text-[#B89446] font-semibold'
 : 'text-[#68756E]'
 }`}
                      >
                        <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
                        <span>{isSaved ? 'Saved' : 'Save'}</span>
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
                    className="min-h-[40px] rounded-full border border-[#DCE5DF] bg-white px-6 text-xs font-semibold text-[#1769E8] transition-colors hover:bg-[#EAF1FF]"
                  >
                    Load more posts
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Desktop Contextual Right Sidebar (Real Data Only) */}
        <aside className="hidden w-72 shrink-0 space-y-4 xl:block">
          {profile && wallet && (
            <button
              type="button"
              onClick={onOpenRewards}
              className="vr-shadow flex w-full items-center justify-between rounded-2xl border border-[#D6B76A]/60 bg-[#F5F0E4] p-4 text-left transition-colors hover:border-[#B89446]"
            >
              <div>
                <p className="text-xs font-semibold text-[#8E6D28]">
                  Coin Balance
                </p>
                <p className="mt-0.5 font-mono text-2xl font-bold tabular-nums text-[#17251F]">
                  {formatCompactNumber(wallet.availableCoins)}
                </p>
              </div>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D6B76A]/45 bg-white/80 text-[#B89446]">
                <Coins className="h-5 w-5" />
              </span>
            </button>
          )}

          {creators.length > 0 && (
            <section className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white p-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#123C32]">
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
                          <p className="truncate text-xs font-semibold text-[#123C32] hover:underline">
                            {creator.displayName}
                          </p>
                          <p className="truncate text-[11px] text-[#68756E]">
                            @{creator.username}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleFollow(creator.uid)}
                        className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
 isFollowing
 ? 'border-[#DCE5DF] bg-[#EAF2ED] text-[#26845F]'
 : 'border-[#123C32] bg-[#123C32] text-white hover:bg-[#164B3D]'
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

      {/* Comments Bottom Sheet / Modal */}
      {commentPost && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B1A16]/70 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setCommentPost(null)}
        >
          <div
            className="animate-view-in flex max-h-[82vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#DCE5DF] bg-white text-[#17251F] shadow-2xl sm:max-w-md sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#DCE5DF] px-5 py-4">
              <h3 className="text-sm font-semibold text-[#123C32]">
                Comments ({formatCompactNumber(commentPost.commentsCount)})
              </h3>
              <button
                type="button"
                onClick={() => setCommentPost(null)}
                aria-label="Close comments"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#DCE5DF] text-[#68756E] hover:bg-[#EAF2ED]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {commentsLoading ? (
                <div className="space-y-3">
                  {[0, 1].map((i) => (
                    <div key={i} className="h-12 animate-pulse rounded-lg bg-[#EAF2ED]" />
                  ))}
                </div>
              ) : comments.length === 0 ? (
                <p className="py-10 text-center text-xs text-[#68756E]">
                  No comments yet. Be the first to reply.
                </p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} className="flex gap-2.5">
                    <Avatar src={c.authorAvatarUrl} name={c.authorDisplayName} size="sm" />
                    <div className="min-w-0 flex-1 rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-[#123C32]">{c.authorDisplayName}</span>
                        <span className="shrink-0 text-[10px] text-[#84928B]">
                          {formatTimestamp(c.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#17251F]">{c.body}</p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center gap-2 border-t border-[#DCE5DF] px-4 py-3">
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
                placeholder={profile ? 'Write a comment...' : 'Sign in to comment'}
                className="flex-1 rounded-full border border-[#DCE5DF] bg-[#F5F7F5] px-4 py-2 text-xs text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none"
              />
              <button
                type="button"
                disabled={submittingComment || !commentText.trim()}
                onClick={() => void handleSubmitComment()}
                aria-label="Send comment"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1769E8] text-white transition-colors hover:bg-[#124DAA] disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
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
            className="animate-view-in w-full max-w-sm rounded-2xl border border-[#DCE5DF] bg-white p-5 text-[#17251F] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-[#123C32]">Report Post</h3>
            <p className="mt-1 text-xs text-[#68756E]">
              Help keep VeloReels safe by telling moderators why you are reporting this post.
            </p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="mt-3 w-full rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3 py-2 text-xs text-[#17251F] focus:border-[#26845F] focus:outline-none"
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
              className="mt-2.5 w-full rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3 py-2 text-xs text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportPost(null)}
                className="min-h-[36px] rounded-xl border border-[#DCE5DF] px-4 text-xs font-medium text-[#68756E] hover:bg-[#EAF2ED]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitReport()}
                className="min-h-[36px] rounded-xl bg-[#C94A4A] px-4 text-xs font-semibold text-white hover:bg-[#B33C3C]"
              >
                Submit Report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
