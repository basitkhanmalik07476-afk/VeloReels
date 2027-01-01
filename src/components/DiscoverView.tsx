import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Clock,
  Film,
  Flame,
  Hash,
  Image as ImageIcon,
  Search,
  Share2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  incrementShareCount,
  listBlockedIds,
  listFollowingIds,
  listGlobalFeedPosts,
  listMutedIds,
  listPublicCreators,
  toggleFollow,
} from '../lib/db.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useTierCache } from '../contexts/TierCacheContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { formatCompactNumber, FILTER_PRESETS } from '../lib/validation.ts';
import type { Post, PublicProfile } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { TierBadge } from './TierBadge.tsx';
import { ShareSheetModal } from './ShareSheetModal.tsx';

const RECENT_SEARCHES_KEY = 'veloreels_recent_searches';

function getEngagementScore(p: Post): number {
  return (p.viewsCount || 0) + (p.likesCount || 0) * 3 + (p.commentsCount || 0) * 5 + (p.sharesCount || 0) * 4;
}

function getTimestampSec(val: unknown): number {
  if (!val || typeof val !== 'object') return 0;
  return (val as { seconds?: number }).seconds || 0;
}

interface DiscoverViewProps {
  initialQuery?: string;
  onOpenReel?: (postId: string) => void;
  onOpenAuth: () => void;
  onViewCreator: (uid: string) => void;
}

export function DiscoverView({
  initialQuery = '',
  onOpenReel,
  onOpenAuth,
  onViewCreator,
}: DiscoverViewProps) {
  const { profile } = useAuth();
  const { tiers, getUserTier } = useTierCache();
  const { getUserStoryState } = useStories();
  const { showToast } = useToast();

  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<'all' | 'reel' | 'photo'>('all');
  const [sortBy, setSortBy] = useState<'trending' | 'latest'>('trending');
  const [posts, setPosts] = useState<Post[]>([]);
  const [creators, setCreators] = useState<PublicProfile[]>([]);
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());
  const [hiddenUids, setHiddenUids] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string').slice(0, 6) : [];
    } catch {
      return [];
    }
  });

  const saveRecentSearch = (term: string) => {
    const clean = term.trim().slice(0, 40);
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const removeRecentSearch = (term: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item !== term);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [p, c, f, blocked, muted] = await Promise.all([
          listGlobalFeedPosts(60, profile?.uid),
          listPublicCreators(32),
          profile ? listFollowingIds(profile.uid) : Promise.resolve(new Set<string>()),
          profile ? listBlockedIds(profile.uid) : Promise.resolve(new Set<string>()),
          profile ? listMutedIds(profile.uid) : Promise.resolve(new Set<string>()),
        ]);
        if (!active) return;
        const hidden = new Set<string>([...blocked, ...muted]);
        setHiddenUids(hidden);
        setPosts(p.filter((item) => !hidden.has(item.authorUid)));
        setCreators(c);
        setFollowingSet(f);
      } catch {
        // empty fallback
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [profile]);

  // Real engagement-weighted trending hashtags computed strictly from actual posts
  const trendingHashtags = useMemo(() => {
    const map = new Map<string, { tag: string; count: number; score: number }>();
    for (const p of posts) {
      const score = getEngagementScore(p) + 1;
      for (const raw of p.hashtags || []) {
        const normalized = raw.trim().replace(/^#+/, '').toLowerCase();
        if (!normalized) continue;
        const prev = map.get(normalized);
        if (prev) {
          prev.count += 1;
          prev.score += score;
        } else {
          map.set(normalized, { tag: normalized, count: 1, score });
        }
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.score - a.score || b.count - a.count)
      .slice(0, 10);
  }, [posts]);

  const trendingReels = useMemo(() => {
    return posts
      .filter((p) => p.mediaType === 'reel')
      .sort((a, b) => getEngagementScore(b) - getEngagementScore(a))
      .slice(0, 6);
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^#+/, '');
    const list = posts.filter((p) => {
      if (filter !== 'all' && p.mediaType !== filter) return false;
      if (!q) return true;
      return (
        (p.overlayText || '').toLowerCase().includes(q) ||
        p.caption.toLowerCase().includes(q) ||
        p.authorUsername.toLowerCase().includes(q) ||
        p.hashtags.some((tag) => tag.toLowerCase().replace(/^#+/, '').includes(q))
      );
    });
    return sortBy === 'trending'
      ? [...list].sort((a, b) => getEngagementScore(b) - getEngagementScore(a))
      : [...list].sort((a, b) => getTimestampSec(b.createdAt) - getTimestampSec(a.createdAt));
  }, [posts, query, filter, sortBy]);

  const filteredCreators = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@+/, '');
    const visible = creators.filter((c) => !hiddenUids.has(c.uid));
    if (!q) {
      // Prioritize suggested creators the viewer is not already following
      const unfollowed = visible.filter((c) => c.uid !== profile?.uid && !followingSet.has(c.uid));
      const pool = unfollowed.length > 0 ? unfollowed : visible;
      return [...pool].sort((a, b) => (b.followersCount || 0) - (a.followersCount || 0)).slice(0, 8);
    }
    return visible.filter(
      (c) =>
        c.username.toLowerCase().includes(q) ||
        c.displayName.toLowerCase().includes(q)
    );
  }, [creators, query, hiddenUids, profile?.uid, followingSet]);

  const handleFollow = async (targetUid: string) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    const nowFollowing = await toggleFollow(profile, targetUid);
    setFollowingSet((prev) => {
      const next = new Set(prev);
      if (nowFollowing) next.add(targetUid);
      else next.delete(targetUid);
      return next;
    });
    showToast(nowFollowing ? 'Followed creator' : 'Unfollowed', 'success');
  };

  return (
    <div className="animate-view-in mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
      <div className="flex flex-col gap-4 border-b border-[#244438] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="vr-page-title sm:text-3xl">Explore</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Trending hashtags, popular reels, photos, and suggested creators.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveRecentSearch(query);
          }}
          className="relative w-full sm:w-80"
        >
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
            strokeWidth={1.9}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search creators or #hashtags..."
            className="vr-input w-full rounded-full bg-[#12221B]/90 py-2.5 pl-11 pr-4 text-sm"
          />
        </form>
      </div>

      {recentSearches.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#94A3B8]">
            <Clock className="h-3.5 w-3.5" /> Recent:
          </span>
          {recentSearches.map((term) => (
            <span
              key={term}
              className="inline-flex items-center gap-1 rounded-full border border-[#244438] bg-[#12221B]/90 px-2.5 py-1 text-xs text-[#F0FDF4]"
            >
              <button
                type="button"
                onClick={() => setQuery(term)}
                className="font-medium hover:text-[#60A5FA]"
              >
                {term}
              </button>
              <button
                type="button"
                aria-label={`Remove ${term}`}
                onClick={() => removeRecentSearch(term)}
                className="text-[#7C9289] hover:text-[#FCA5A5]"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Trending Hashtags Strip */}
      {trendingHashtags.length > 0 && (
        <section className="mt-5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
            <Flame className="h-3.5 w-3.5 text-[#D4AF37]" />
            Trending Hashtags
          </div>
          <div className="no-scrollbar mt-2.5 flex items-center gap-2 overflow-x-auto pb-1">
            {query.trim() && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="vr-focus inline-flex shrink-0 items-center gap-1 rounded-full border border-[#244438] bg-[#172B23] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC]"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            )}
            {trendingHashtags.map((item) => {
              const isSelected = query.trim().toLowerCase().replace(/^#+/, '') === item.tag;
              return (
                <button
                  key={item.tag}
                  type="button"
                  onClick={() => {
                    const next = `#${item.tag}`;
                    setQuery(isSelected ? '' : next);
                    if (!isSelected) saveRecentSearch(next);
                  }}
                  className={`vr-focus inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'border-[#10B981]/35 bg-[#064E3B] text-white'
                      : 'border-[#244438] bg-[#12221B]/90 text-[#F8FAFC] hover:border-[#10B981]/45 hover:bg-[#172B23]'
                  }`}
                >
                  <Hash className={`h-3 w-3 ${isSelected ? 'text-[#D4AF37]' : 'text-[#34D399]'}`} />
                  <span>{item.tag}</span>
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      isSelected ? 'text-white/75' : 'text-[#94A3B8]'
                    }`}
                  >
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Trending Reels Carousel */}
      {!query.trim() && trendingReels.length > 0 && (
        <section className="mt-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              <Film className="h-4 w-4 text-[#60A5FA]" />
              Trending Reels
            </h2>
            <span className="text-xs text-[#94A3B8]">Top engagement</span>
          </div>
          <div className="no-scrollbar mt-3 flex gap-3 overflow-x-auto pb-1">
            {trendingReels.map((reel) => (
              <button
                key={reel.id}
                type="button"
                onClick={() => onOpenReel?.(reel.id)}
                className="vr-card-interactive group relative h-56 w-36 shrink-0 overflow-hidden rounded-2xl border border-[#244438] bg-[#064E3B] text-left sm:h-64 sm:w-40"
              >
                {reel.thumbnailUrl ? (
                  <img
                    src={reel.thumbnailUrl}
                    alt={reel.overlayText || reel.caption || 'Trending reel'}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    style={{ filter: FILTER_PRESETS[reel.filterPreset]?.cssFilter || 'none' }}
                  />
                ) : (
                  <video
                    src={reel.mediaUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                    style={{ filter: FILTER_PRESETS[reel.filterPreset]?.cssFilter || 'none' }}
                  />
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-2.5 text-white">
                  <p className="truncate text-[11px] font-semibold">@{reel.authorUsername}</p>
                  <p className="font-mono text-[10px] tabular-nums text-[#E2F5EB]/85">
                    {formatCompactNumber(reel.viewsCount)} views · {formatCompactNumber(reel.likesCount)} likes
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Suggested Creators Row */}
      <section className="mt-7">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <Users className="h-4 w-4 text-[#34D399]" />
            {query.trim() ? 'Matching Creators' : 'Suggested Creators'}
          </h2>
          <span className="text-xs text-[#94A3B8]">{filteredCreators.length} public</span>
        </div>

        {loading ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="vr-skeleton h-20 rounded-2xl" />
            ))}
          </div>
        ) : filteredCreators.length === 0 ? (
          <p className="mt-3 text-sm text-[#94A3B8]">No public creators match your search yet.</p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {filteredCreators.map((c) => {
              const isSelf = profile?.uid === c.uid;
              const isFollowing = followingSet.has(c.uid);
              return (
                <div
                  key={c.uid}
                  className="vr-card vr-card-interactive vr-card-enter flex items-center justify-between gap-3 p-3.5"
                >
                  <button
                    type="button"
                    onClick={() => onViewCreator(c.uid)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <Avatar
                      src={c.avatarUrl}
                      name={c.displayName}
                      size="md"
                      storyRing={getUserStoryState(c.uid)}
                    />
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 truncate text-sm font-semibold text-[#F0FDF4]">
                        <span className="truncate">{c.displayName}</span>
                        <TierBadge
                          tier={c.activeTier || getUserTier(c.uid)}
                          tierConfigs={tiers}
                          size="xs"
                          interactive={false}
                        />
                        {c.isVerified && (
                          <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" aria-label="Verified" />
                        )}
                      </p>
                      <p className="truncate text-xs text-[#94A3B8]">
                        @{c.username} · {formatCompactNumber(c.followersCount)}
                      </p>
                    </div>
                  </button>
                  {!isSelf && (
                    <button
                      type="button"
                      onClick={() => void handleFollow(c.uid)}
                      aria-label={isFollowing ? 'Unfollow creator' : 'Follow creator'}
                      className={`vr-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-all duration-150 active:scale-95 ${
                        isFollowing
                          ? 'border-[#244438] bg-[#172B23] text-[#34D399] hover:bg-[#1C382C]'
                          : 'border-[#10B981]/35 bg-[#064E3B] text-white hover:bg-[#064E3B]'
                      }`}
                    >
                      {isFollowing ? (
                        <UserCheck className="h-4 w-4" strokeWidth={1.9} />
                      ) : (
                        <UserPlus className="h-4 w-4" strokeWidth={1.9} />
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Media Filter & Grid */}
      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Community Media</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-full border border-[#244438] bg-[#12221B]/90 p-0.5">
              {(
                [
                  { id: 'trending', label: 'Popular' },
                  { id: 'latest', label: 'Latest' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortBy(s.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    sortBy === s.id
                      ? 'bg-[#064E3B] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 rounded-full border border-[#244438] bg-[#12221B]/90 p-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'reel', label: 'Reels' },
                  { id: 'photo', label: 'Photos' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    filter === tab.id
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="vr-skeleton aspect-[4/5] rounded-2xl" />
            ))}
          </div>
        ) : filteredPosts.length === 0 ? (
          <div className="vr-card mt-4 px-6 py-12 text-center">
            <p className="vr-card-title">No matching posts found</p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Try clearing your hashtag filter or check back after creators publish new posts.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {filteredPosts.map((post) => (
              <button
                key={post.id}
                type="button"
                onClick={() => {
                  if (post.mediaType === 'reel' && onOpenReel) {
                    onOpenReel(post.id);
                  } else {
                    setSelectedPost(post);
                  }
                }}
                className="vr-card-interactive vr-card-enter group relative aspect-[4/5] overflow-hidden rounded-2xl border border-[#244438] bg-[#064E3B] text-left"
              >
                {post.thumbnailUrl || (post.mediaType !== 'reel' && post.mediaUrl) ? (
                  <img
                    src={post.thumbnailUrl || post.mediaUrl}
                    alt={post.overlayText || post.caption || 'Creator post'}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    style={{ filter: FILTER_PRESETS[post.filterPreset]?.cssFilter || 'none' }}
                  />
                ) : post.mediaUrl ? (
                  <video
                    src={post.mediaUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                    style={{ filter: FILTER_PRESETS[post.filterPreset]?.cssFilter || 'none' }}
                  />
                ) : (
                  <div className="cover-diagonal-pattern flex h-full w-full items-center justify-center p-4 text-center">
                    <p className="line-clamp-4 text-xs font-medium text-[#F5F5F5]">
                      {post.overlayText || post.caption}
                    </p>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-3 text-white">
                  <div className="flex items-center justify-between text-[11px] text-[#E2F5EB]">
                    <span className="truncate font-medium">@{post.authorUsername}</span>
                    {post.mediaType === 'reel' ? (
                      <Film className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-xs">
                    {post.overlayText || post.caption || 'Untitled'}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] tabular-nums text-[#D8EAE0]/85">
                    {formatCompactNumber(post.viewsCount)} views · {formatCompactNumber(post.likesCount)} likes
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Lightbox for non-reel Explore posts */}
      {selectedPost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1A16]/75 p-4 backdrop-blur-xs"
          onClick={() => setSelectedPost(null)}
        >
          <div
            className="animate-modal-pop vr-shadow-modal relative w-full max-w-md overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 text-[#F0FDF4]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSelectedPost(null)}
              aria-label="Close preview"
              className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-[#0B1A16]/70 text-white hover:bg-[#0B1A16]"
            >
              <X className="h-4 w-4" />
            </button>
            {selectedPost.mediaUrl && (
              <div className="max-h-[60vh] w-full bg-[#0B1A16]">
                {/\.(mp4|webm|mov|ogv)(\?|$)/i.test(selectedPost.mediaUrl) ? (
                  <video
                    src={selectedPost.mediaUrl}
                    controls
                    playsInline
                    className="max-h-[60vh] w-full object-contain"
                  />
                ) : (
                  <img
                    src={selectedPost.mediaUrl}
                    alt={selectedPost.overlayText || selectedPost.caption || 'Post'}
                    className="max-h-[60vh] w-full object-contain"
                  />
                )}
              </div>
            )}
            <div className="flex items-start justify-between gap-3 p-4">
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPost(null);
                    onViewCreator(selectedPost.authorUid);
                  }}
                  className="text-xs font-semibold text-[#F8FAFC] hover:underline"
                >
                  {selectedPost.authorDisplayName} · @{selectedPost.authorUsername}
                </button>
                {selectedPost.overlayText && (
                  <h3 className="mt-2 text-sm font-semibold text-[#F0FDF4]">
                    {selectedPost.overlayText}
                  </h3>
                )}
                {selectedPost.caption && (
                  <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                    {selectedPost.caption}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSharePost(selectedPost)}
                aria-label="Share post"
                className="vr-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#244438] text-[#60A5FA] hover:bg-[#2563EB]/16"
              >
                <Share2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <ShareSheetModal
        open={Boolean(sharePost)}
        onClose={() => setSharePost(null)}
        post={sharePost}
        onShared={(postId) => {
          const target = posts.find((p) => p.id === postId);
          if (target) void incrementShareCount(target).catch(() => undefined);
        }}
      />
    </div>
  );
}
