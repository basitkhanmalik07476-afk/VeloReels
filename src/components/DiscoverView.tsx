import { useEffect, useMemo, useState } from 'react';
import { Search, Film, Image as ImageIcon, Users, UserPlus, UserCheck, X } from 'lucide-react';
import { listApprovedPosts, listFollowingIds, listPublicCreators, toggleFollow } from '../lib/db.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { formatCompactNumber, FILTER_PRESETS } from '../lib/validation.ts';
import type { Post, PublicProfile } from '../types.ts';
import { Avatar } from './Avatar.tsx';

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
  const { getUserStoryState } = useStories();
  const { showToast } = useToast();

  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<'all' | 'reel' | 'photo'>('all');
  const [posts, setPosts] = useState<Post[]>([]);
  const [creators, setCreators] = useState<PublicProfile[]>([]);
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [p, c, f] = await Promise.all([
          listApprovedPosts(36),
          listPublicCreators(24),
          profile ? listFollowingIds(profile.uid) : Promise.resolve(new Set<string>()),
        ]);
        if (!active) return;
        setPosts(p);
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

  const filteredPosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => {
      if (filter !== 'all' && p.mediaType !== filter) return false;
      if (!q) return true;
      return (
        (p.overlayText || '').toLowerCase().includes(q) ||
        p.caption.toLowerCase().includes(q) ||
        p.authorUsername.toLowerCase().includes(q) ||
        p.hashtags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [posts, query, filter]);

  const filteredCreators = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return creators.slice(0, 8);
    return creators.filter(
      (c) =>
        c.username.toLowerCase().includes(q) ||
        c.displayName.toLowerCase().includes(q)
    );
  }, [creators, query]);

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
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
      <div className="flex flex-col gap-4 border-b border-[#DCE5DF] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#123C32]">
            Explore
          </h1>
          <p className="mt-1 text-sm text-[#68756E]">
            Approved reels, photos, hashtags, and community creators.
          </p>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68756E]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search creators or #hashtags..."
            className="w-full rounded-full border border-[#DCE5DF] bg-white py-2.5 pl-11 pr-4 text-sm text-[#17251F] placeholder:text-[#84928B] transition-colors focus:border-[#26845F] focus:outline-none focus:ring-2 focus:ring-[#26845F]/20"
          />
        </div>
      </div>

      {/* Creators Row */}
      <section className="mt-6">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#123C32]">
            <Users className="h-4 w-4 text-[#26845F]" />
            Creators
          </h2>
          <span className="text-xs text-[#68756E]">
            {filteredCreators.length} public
          </span>
        </div>

        {loading ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-2xl bg-[#EAF2ED]" />
            ))}
          </div>
        ) : filteredCreators.length === 0 ? (
          <p className="mt-3 text-sm text-[#68756E]">
            No public creators match your search yet.
          </p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {filteredCreators.map((c) => {
              const isSelf = profile?.uid === c.uid;
              const isFollowing = followingSet.has(c.uid);
              return (
                <div
                  key={c.uid}
                  className="vr-shadow flex items-center justify-between gap-3 rounded-xl border border-[#DCE5DF] bg-white p-3.5 transition-colors hover:border-[#C3D4CA]"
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
                      <p className="truncate text-sm font-semibold text-[#17251F]">{c.displayName}</p>
                      <p className="truncate text-xs text-[#68756E]">
                        @{c.username} · {formatCompactNumber(c.followersCount)}
                      </p>
                    </div>
                  </button>
                  {!isSelf && (
                    <button
                      type="button"
                      onClick={() => void handleFollow(c.uid)}
                      aria-label={isFollowing ? 'Unfollow creator' : 'Follow creator'}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
 isFollowing
 ? 'border-[#DCE5DF] bg-[#EAF2ED] text-[#26845F]'
 : 'border-[#123C32] bg-[#123C32] text-white hover:bg-[#164B3D]'
 }`}
                    >
                      {isFollowing ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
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
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-[#123C32]">Community Media</h2>
          <div className="flex items-center gap-1 rounded-full border border-[#DCE5DF] bg-white p-0.5">
            {([
              { id: 'all', label: 'All' },
              { id: 'reel', label: 'Reels' },
              { id: 'photo', label: 'Photos' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
 filter === tab.id
 ? 'bg-[#1769E8] text-white'
 : 'text-[#68756E] hover:text-[#123C32]'
 }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="aspect-[3/4] animate-pulse rounded-xl bg-[#EAF2ED]" />
            ))}
          </div>
        ) : filteredPosts.length === 0 ? (
          <div className="vr-shadow mt-4 rounded-2xl border border-[#DCE5DF] bg-white px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#123C32]">
              No approved posts found
            </p>
            <p className="mt-1 text-xs text-[#68756E]">
              Publish a reel or photo from Creator Studio and approve it via moderation.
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
                className="group relative aspect-[4/5] overflow-hidden rounded-2xl border border-[#DCE5DF] bg-[#123C32] text-left"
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
                  <div className="flex items-center justify-between text-[11px] text-[#EAF2ED]">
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
            className="animate-view-in relative w-full max-w-md overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white text-[#17251F] shadow-2xl"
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
            <div className="p-4">
              <button
                type="button"
                onClick={() => {
                  setSelectedPost(null);
                  onViewCreator(selectedPost.authorUid);
                }}
                className="text-xs font-semibold text-[#123C32] hover:underline"
              >
                {selectedPost.authorDisplayName} · @{selectedPost.authorUsername}
              </button>
              {selectedPost.overlayText && (
                <h3 className="mt-2 text-sm font-semibold text-[#17251F]">
                  {selectedPost.overlayText}
                </h3>
              )}
              {selectedPost.caption && (
                <p className="mt-1 text-xs leading-relaxed text-[#68756E]">
                  {selectedPost.caption}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
