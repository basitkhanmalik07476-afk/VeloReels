import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pause,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { createStory, deleteStory, listStoryViewers } from '../lib/db.ts';
import {
  cleanupUnusedUpload,
  MAX_POST_IMAGE_BYTES,
  MAX_POST_VIDEO_BYTES,
  uploadGeneralMedia,
} from '../lib/upload.ts';
import { formatTimestamp } from '../lib/validation.ts';
import type { Story, StoryView } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface StoriesBarProps {
  onCreateStory: () => void;
}

export function StoriesBar({ onCreateStory }: StoriesBarProps) {
  const { profile } = useAuth();
  const { groups, loading, getUserStoryState, openStoryViewer } = useStories();

  const ownGroup = useMemo(
    () => (profile ? groups.find((g) => g.authorUid === profile.uid) || null : null),
    [groups, profile]
  );

  const otherGroups = useMemo(
    () => (profile ? groups.filter((g) => g.authorUid !== profile.uid) : groups),
    [groups, profile]
  );

  const ownRingState = getUserStoryState(profile?.uid);

  return (
    <section aria-label="Stories" className="py-1">
      <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
        {/* Create Story Card (always accessible) */}
        <div className="vr-card-interactive group relative flex h-40 w-[104px] shrink-0 flex-col overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 text-left shadow-[var(--vr-shadow)] hover:border-[#10B981]/50">
          <button
            type="button"
            onClick={() => (ownGroup ? openStoryViewer(ownGroup.authorUid) : onCreateStory())}
            aria-label={ownGroup ? 'View your story' : 'Create story'}
            className="vr-focus relative h-24 w-full overflow-hidden bg-[#172B23]"
          >
            {ownGroup ? (
              (() => {
                const ownLatest = ownGroup.stories[ownGroup.stories.length - 1];
                const ownMediaUrl = ownLatest?.mediaUrl?.trim() || '';
                if (!ownMediaUrl) {
                  return (
                    <div className="cover-diagonal-pattern flex h-full w-full items-center justify-center">
                      <Avatar name={profile?.displayName || 'You'} size="md" />
                    </div>
                  );
                }
                return ownLatest.mediaType === 'video' ? (
                  <video
                    src={ownMediaUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src={ownMediaUrl}
                    alt="Your story"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                );
              })()
            ) : profile?.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            ) : (
              <div className="cover-diagonal-pattern flex h-full w-full items-center justify-center">
                <Avatar name={profile?.displayName || 'You'} size="md" />
              </div>
            )}

            {ownGroup && (
              <span className="absolute left-2 top-2">
                <Avatar
                  src={profile?.avatarUrl}
                  name={profile?.displayName || 'You'}
                  size="sm"
                  storyRing={ownRingState}
                  className="h-7 w-7"
                />
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onCreateStory}
            aria-label="Add new story"
            className="relative flex flex-1 flex-col items-center justify-end px-2 pb-2.5 pt-4 text-center focus:outline-none"
          >
            <span className="absolute -top-4 left-1/2 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border-2 border-[#12221B] bg-gradient-to-br from-[#10B981] to-[#064E3B] text-white shadow-[0_4px_12px_rgba(16,185,129,0.35)] transition-transform hover:scale-105">
              <Plus className="h-4 w-4" />
            </span>
            <span className="text-[11px] font-semibold leading-tight text-[#F8FAFC]">
              {ownGroup ? 'Add Story' : 'Create Story'}
            </span>
          </button>
        </div>

        {/* Loading Skeletons */}
        {loading ? (
          [0, 1, 2].map((i) => (
            <div
              key={i}
              className="vr-skeleton h-40 w-[104px] shrink-0 rounded-2xl"
            />
          ))
        ) : groups.length === 0 ? (
          <div className="flex h-40 min-w-[200px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#2F5A4A] bg-[#14271F]/88 px-4 text-center">
            <p className="text-xs font-semibold text-[#F8FAFC]">
              No active stories
            </p>
            <p className="mt-0.5 text-[11px] text-[#94A3B8]">
              Share a photo or video moment for 24 hours.
            </p>
          </div>
        ) : (
          otherGroups.map((group) => {
            const latest = group.stories[group.stories.length - 1];
            const ringState = group.hasUnviewed ? 'unviewed' : 'viewed';
            return (
              <button
                key={group.authorUid}
                type="button"
                onClick={() => openStoryViewer(group.authorUid)}
                className={`vr-card-interactive group relative h-40 w-[104px] shrink-0 overflow-hidden rounded-2xl border bg-[#064E3B] text-left shadow-[var(--vr-shadow)] active:scale-[0.98] ${
                  group.hasUnviewed ? 'border-[#10B981]' : 'border-[#244438]'
                }`}
              >
                {!latest.mediaUrl?.trim() ? (
                  <div className="cover-diagonal-pattern flex h-full w-full items-center justify-center">
                    <Avatar name={group.authorDisplayName} size="md" />
                  </div>
                ) : latest.mediaType === 'video' ? (
                  <video
                    src={latest.mediaUrl.trim()}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src={latest.mediaUrl.trim()}
                    alt={group.authorDisplayName}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25" />

                <span className="absolute left-2 top-2">
                  <Avatar
                    src={group.authorAvatarUrl}
                    name={group.authorDisplayName}
                    size="sm"
                    storyRing={ringState}
                    className="h-7 w-7"
                  />
                </span>

                {group.stories.length > 1 && (
                  <span className="absolute right-2 top-2 rounded-full bg-black/55 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white">
                    {group.stories.length}
                  </span>
                )}

                <p className="absolute bottom-2 left-2 right-2 truncate text-[11px] font-medium text-white">
                  {group.authorDisplayName}
                </p>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}

interface GlobalStoryViewerProps {
  onViewCreator: (uid: string) => void;
}

export function GlobalStoryViewer({ onViewCreator }: GlobalStoryViewerProps) {
  const { profile, isAdmin } = useAuth();
  const {
    groups,
    viewerGroupUid,
    closeStoryViewer,
    openStoryViewer,
    markStorySeen,
    removeStory,
  } = useStories();
  const { showToast } = useToast();

  const [itemIndex, setItemIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [videoDurationMs, setVideoDurationMs] = useState<number | null>(null);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<StoryView[]>([]);
  const [viewersLoading, setViewersLoading] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const pointerHoldRef = useRef(false);

  const groupIndex = useMemo(
    () => (viewerGroupUid ? groups.findIndex((g) => g.authorUid === viewerGroupUid) : -1),
    [groups, viewerGroupUid]
  );

  const activeGroup = groupIndex >= 0 ? groups[groupIndex] : null;
  const activeStory =
    activeGroup && activeGroup.stories[itemIndex]
      ? activeGroup.stories[itemIndex]
      : activeGroup?.stories[0] || null;

  const isOwner = Boolean(profile && activeStory && profile.uid === activeStory.authorUid);

  // Reset item index whenever creator group changes
  useEffect(() => {
    setItemIndex(0);
    setProgress(0);
    setPaused(false);
    setViewersOpen(false);
    setViewers([]);
    setVideoDurationMs(null);
  }, [viewerGroupUid]);

  // If active group disappeared (e.g., all deleted), close viewer
  useEffect(() => {
    if (viewerGroupUid && groupIndex === -1) {
      closeStoryViewer();
    }
  }, [viewerGroupUid, groupIndex, closeStoryViewer]);

  // Mark seen on Firestore + reset progress on story change (and preload real viewer count for owner)
  useEffect(() => {
    if (!activeStory) return;
    markStorySeen(activeStory);
    setProgress(0);
    setVideoDurationMs(null);
    setViewersOpen(false);
    setViewers([]);

    if (profile && activeStory.authorUid === profile.uid) {
      let alive = true;
      setViewersLoading(true);
      void listStoryViewers(activeStory.id, profile.uid)
        .then((list) => {
          if (alive) setViewers(list);
        })
        .catch(() => {
          // non-fatal
        })
        .finally(() => {
          if (alive) setViewersLoading(false);
        });
      return () => {
        alive = false;
      };
    }
  }, [activeStory, markStorySeen, profile]);

  const goNext = useCallback(() => {
    if (!activeGroup) {
      closeStoryViewer();
      return;
    }
    if (itemIndex + 1 < activeGroup.stories.length) {
      setItemIndex((i) => i + 1);
      setProgress(0);
    } else if (groupIndex + 1 < groups.length) {
      openStoryViewer(groups[groupIndex + 1].authorUid);
    } else {
      closeStoryViewer();
    }
  }, [activeGroup, itemIndex, groupIndex, groups, openStoryViewer, closeStoryViewer]);

  const goPrev = useCallback(() => {
    if (!activeGroup) return;
    if (itemIndex > 0) {
      setItemIndex((i) => i - 1);
      setProgress(0);
    } else if (groupIndex > 0) {
      openStoryViewer(groups[groupIndex - 1].authorUid);
    } else {
      setProgress(0);
    }
  }, [activeGroup, itemIndex, groupIndex, groups, openStoryViewer]);

  // Sync video play/pause with viewer pause state
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeStory || activeStory.mediaType !== 'video') return;
    if (paused || viewersOpen) {
      v.pause();
    } else {
      void v.play().catch(() => undefined);
    }
  }, [paused, viewersOpen, activeStory]);

  // Progress timer for images (and fallback for videos while metadata loads)
  useEffect(() => {
    if (!activeStory || paused || viewersOpen) return;
    const stepMs = 60;
    const durationMs =
      activeStory.mediaType === 'video'
        ? Math.min(Math.max(videoDurationMs || 12000, 3000), 60000)
        : 5000;
    const increment = (stepMs / durationMs) * 100;

    const timer = window.setInterval(() => {
      if (activeStory.mediaType === 'video' && videoRef.current && videoRef.current.duration) {
        const pct = (videoRef.current.currentTime / videoRef.current.duration) * 100;
        if (Number.isFinite(pct)) {
          setProgress(Math.min(pct, 100));
          return;
        }
      }
      setProgress((p) => {
        if (p + increment >= 100) {
          window.setTimeout(goNext, 0);
          return 100;
        }
        return p + increment;
      });
    }, stepMs);

    return () => window.clearInterval(timer);
  }, [activeStory, paused, viewersOpen, videoDurationMs, goNext]);

  // Keyboard controls (Escape / Left / Right / Space)
  useEffect(() => {
    if (!viewerGroupUid) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewersOpen) setViewersOpen(false);
        else closeStoryViewer();
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerGroupUid, viewersOpen, closeStoryViewer, goNext, goPrev]);

  const handleOpenViewers = async () => {
    if (!activeStory || !profile) return;
    setViewersOpen(true);
    setViewersLoading(true);
    try {
      const list = await listStoryViewers(activeStory.id, profile.uid);
      setViewers(list);
    } catch {
      showToast('Could not load viewers', 'error');
    } finally {
      setViewersLoading(false);
    }
  };

  const handleDeleteActive = async () => {
    if (!activeStory || !activeGroup) return;
    try {
      await deleteStory(activeStory.id);
      removeStory(activeStory.id);
      showToast('Story deleted', 'success');
      if (activeGroup.stories.length <= 1) {
        if (groupIndex + 1 < groups.length) {
          openStoryViewer(groups[groupIndex + 1].authorUid);
        } else {
          closeStoryViewer();
        }
      } else if (itemIndex >= activeGroup.stories.length - 1) {
        setItemIndex(Math.max(0, activeGroup.stories.length - 2));
      }
    } catch {
      showToast('Could not delete story', 'error');
    }
  };

  if (!viewerGroupUid || !activeGroup || !activeStory) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/95 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Story viewer"
    >
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-black sm:h-[84vh] sm:max-w-sm sm:rounded-2xl sm:border sm:border-[#21453A]"
        onTouchStart={(e) => {
          const t = e.touches[0];
          touchStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          if (!start) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          if (dy > 90 && Math.abs(dy) > Math.abs(dx)) {
            closeStoryViewer();
          } else if (dx < -60 && Math.abs(dx) > Math.abs(dy)) {
            if (groupIndex + 1 < groups.length) openStoryViewer(groups[groupIndex + 1].authorUid);
            else closeStoryViewer();
          } else if (dx > 60 && Math.abs(dx) > Math.abs(dy)) {
            if (groupIndex > 0) openStoryViewer(groups[groupIndex - 1].authorUid);
          }
        }}
      >
        {/* Top Progress Bars (only for active creator's stories) */}
        <div className="absolute inset-x-3 top-3 z-20 flex gap-1">
          {activeGroup.stories.map((s, i) => (
            <div
              key={s.id}
              className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30"
            >
              <div
                className="h-full bg-[#10B981] transition-[width] duration-75"
                style={{
                  width:
                    i < itemIndex
                      ? '100%'
                      : i === itemIndex
                      ? `${progress}%`
                      : '0%',
                }}
              />
            </div>
          ))}
        </div>

        {/* Viewer Header */}
        <div className="absolute inset-x-3 top-6 z-20 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              closeStoryViewer();
              onViewCreator(activeStory.authorUid);
            }}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <Avatar
              src={activeStory.authorAvatarUrl}
              name={activeStory.authorDisplayName}
              size="sm"
              storyRing="unviewed"
            />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">
                {activeStory.authorDisplayName}
              </p>
              <p className="text-[10px] text-[#D8EAE0]/80">
                {formatTimestamp(activeStory.createdAt)}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            {paused && !viewersOpen && (
              <span className="flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[10px] font-medium text-white">
                <Pause className="h-3 w-3" />
                Paused
              </span>
            )}
            {activeStory.mediaType === 'video' && (
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute story video' : 'Mute story video'}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
            )}
            {(isOwner || isAdmin) && (
              <button
                type="button"
                onClick={() => void handleDeleteActive()}
                aria-label="Delete story"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-[#F28B8B] hover:bg-black/80"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={closeStoryViewer}
              aria-label="Close story viewer"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Story Media Area with Press-and-Hold Pause + Left/Right Tap Zones */}
        <div
          className="relative flex flex-1 select-none items-center justify-center bg-black"
          onPointerDown={() => {
            pointerHoldRef.current = false;
            window.setTimeout(() => {
              setPaused(true);
              pointerHoldRef.current = true;
            }, 180);
          }}
          onPointerUp={() => {
            if (pointerHoldRef.current) {
              setPaused(false);
            }
          }}
          onPointerLeave={() => {
            if (pointerHoldRef.current) {
              setPaused(false);
              pointerHoldRef.current = false;
            }
          }}
          onPointerCancel={() => {
            if (pointerHoldRef.current) {
              setPaused(false);
              pointerHoldRef.current = false;
            }
          }}
        >
          {!activeStory.mediaUrl?.trim() ? (
            <div className="flex h-full w-full items-center justify-center px-6 text-center text-sm text-[#D8EAE0]">
              Story media unavailable.
            </div>
          ) : activeStory.mediaType === 'video' ? (
            <video
              ref={videoRef}
              key={activeStory.id}
              src={activeStory.mediaUrl.trim()}
              autoPlay
              playsInline
              muted={muted}
              controls={false}
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) setVideoDurationMs(dur * 1000);
              }}
              onEnded={goNext}
              className="h-full w-full object-contain"
            />
          ) : (
            <img
              key={activeStory.id}
              src={activeStory.mediaUrl.trim()}
              alt={activeStory.caption || activeStory.authorDisplayName}
              referrerPolicy="no-referrer"
              draggable={false}
              className="h-full w-full object-contain"
            />
          )}

          {/* Left / Right tap zones */}
          <button
            type="button"
            aria-label="Previous story"
            onClick={() => {
              if (!pointerHoldRef.current) goPrev();
              pointerHoldRef.current = false;
            }}
            className="absolute inset-y-16 left-0 w-1/3 focus:outline-none"
          />
          <button
            type="button"
            aria-label="Next story"
            onClick={() => {
              if (!pointerHoldRef.current) goNext();
              pointerHoldRef.current = false;
            }}
            className="absolute inset-y-16 right-0 w-1/3 focus:outline-none"
          />
        </div>

        {/* Bottom Caption + Owner View Count Trigger */}
        <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col items-center bg-gradient-to-t from-black/85 via-black/45 to-transparent px-4 pb-6 pt-10 text-center">
          {activeStory.caption && (
            <p className="mb-3 text-sm leading-snug text-white">{activeStory.caption}</p>
          )}
          {isOwner && (
            <button
              type="button"
              onClick={() => void handleOpenViewers()}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/50 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-xs hover:bg-black/75"
            >
              <Eye className="h-3.5 w-3.5 text-[#D4AF37]" />
              <span className="font-mono tabular-nums">{viewers.length}</span>
              <span>{viewers.length === 1 ? 'view' : 'views'}</span>
            </button>
          )}
        </div>

        {/* Owner Story Viewers Drawer */}
        {viewersOpen && isOwner && (
          <div
            className="animate-sheet-up vr-shadow-modal absolute inset-x-0 bottom-0 z-30 flex max-h-[60%] flex-col rounded-t-2xl border-t border-[#244438] bg-[#12221B]/90 text-[#F0FDF4]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#244438] px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                <Eye className="h-4 w-4 text-[#34D399]" />
                <span>Viewers ({viewers.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setViewersOpen(false)}
                aria-label="Close viewers"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-[#244438] text-[#94A3B8] hover:bg-[#172B23]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3">
              {viewersLoading ? (
                <div className="space-y-2.5">
                  {[0, 1].map((i) => (
                    <div key={i} className="vr-skeleton h-10 rounded-xl" />
                  ))}
                </div>
              ) : viewers.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#94A3B8]">
                  No one has viewed this story yet.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {viewers.map((v) => (
                    <li key={v.id} className="flex items-center justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setViewersOpen(false);
                          closeStoryViewer();
                          onViewCreator(v.viewerUid);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <Avatar
                          src={v.viewerAvatarUrl}
                          name={v.viewerDisplayName}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#F8FAFC]">
                            {v.viewerDisplayName}
                          </p>
                          <p className="truncate text-[11px] text-[#94A3B8]">
                            @{v.viewerUsername}
                          </p>
                        </div>
                      </button>
                      <span className="shrink-0 text-[10px] text-[#7C9289]">
                        {formatTimestamp(v.viewedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* Desktop Previous / Next arrows */}
        {(itemIndex > 0 || groupIndex > 0) && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous"
            className="absolute left-2 top-1/2 z-20 hidden -translate-y-1/2 rounded-full bg-black/50 p-1.5 text-white hover:bg-black/80 sm:flex"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
        {(itemIndex + 1 < activeGroup.stories.length || groupIndex + 1 < groups.length) && (
          <button
            type="button"
            onClick={goNext}
            aria-label="Next"
            className="absolute right-2 top-1/2 z-20 hidden -translate-y-1/2 rounded-full bg-black/50 p-1.5 text-white hover:bg-black/80 sm:flex"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}

interface CreateStoryModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (story: Story) => void;
  onOpenAuth: () => void;
}

export function CreateStoryModal({
  open,
  onClose,
  onCreated,
  onOpenAuth,
}: CreateStoryModalProps) {
  const { profile } = useAuth();
  const { prependStory } = useStories();
  const { showToast } = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!open) return null;

  const isVideo = Boolean(file?.type.startsWith('video/'));

  const resetAndClose = () => {
    if (uploading) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
    setCaption('');
    setProgress(0);
    setError(null);
    onClose();
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    setError(null);
    const vid = picked.type.startsWith('video/');
    if (vid && picked.size > MAX_POST_VIDEO_BYTES) {
      setError('Story video exceeds 50 MB limit.');
      return;
    }
    if (!vid && (!picked.type.startsWith('image/') || picked.size > MAX_POST_IMAGE_BYTES)) {
      setError('Please pick a JPG, PNG, WebP, or GIF image under 10 MB.');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(picked);
    setPreviewUrl(URL.createObjectURL(picked));
  };

  const handlePublish = async () => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    if (!file) {
      setError('Select a photo or short video for your story.');
      return;
    }
    setUploading(true);
    setError(null);
    setProgress(0);
    let uploadedFilename = '';
    try {
      const uploaded = await uploadGeneralMedia(file, 'story', (pct) =>
        setProgress(Math.min(pct, 92))
      );
      uploadedFilename = uploaded.filename;
      const created = await createStory({
        author: profile,
        mediaType: isVideo ? 'video' : 'image',
        mediaUrl: uploaded.mediaUrl,
        caption,
      });
      setProgress(100);
      prependStory(created);
      onCreated?.(created);
      showToast('Story shared for 24 hours', 'success');
      resetAndClose();
    } catch (err) {
      if (uploadedFilename) void cleanupUnusedUpload(uploadedFilename);
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not share story. Please try again.'
      );
      setProgress(0);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1A16]/70 p-4 backdrop-blur-sm"
      onClick={resetAndClose}
      role="dialog"
      aria-modal="true"
      aria-label="Create story"
    >
      <div
        className="animate-modal-pop vr-shadow-modal w-full max-w-sm overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 text-[#F0FDF4]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#244438] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Create Story</h2>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#244438] text-[#94A3B8] hover:bg-[#162821]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
            className="sr-only"
            onChange={handleFile}
          />
          <input
            ref={cameraRef}
            type="file"
            accept="image/*,video/*"
            capture="environment"
            className="sr-only"
            onChange={handleFile}
          />

          {previewUrl ? (
            <div className="relative aspect-[9/14] max-h-72 w-full overflow-hidden rounded-xl border border-[#244438] bg-[#0B1A16]">
              {isVideo ? (
                <video src={previewUrl} controls playsInline className="h-full w-full object-contain" />
              ) : (
                <img src={previewUrl} alt="Story preview" className="h-full w-full object-contain" />
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
                className="absolute bottom-2.5 right-2.5 rounded-lg bg-[#0B1A16]/80 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
              >
                Change
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="flex h-44 w-full flex-col items-center justify-center rounded-xl border border-dashed border-[#2F5A4A] bg-[#0B1411] text-center transition-colors hover:border-[#10B981] hover:bg-[#172B23]"
              >
                <Upload className="h-6 w-6 text-[#34D399]" />
                <p className="mt-2 text-sm font-semibold text-[#F8FAFC]">Choose photo or video</p>
                <p className="mt-1 text-xs text-[#94A3B8]">Visible for 24 hours</p>
              </button>
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#244438] bg-[#12221B]/90 text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#10B981] hover:bg-[#172B23]"
              >
                <Camera className="h-4 w-4 text-[#34D399]" />
                Capture with camera
              </button>
            </div>
          )}

          <input
            type="text"
            maxLength={140}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Optional short caption..."
            className="vr-input mt-3.5 w-full px-3.5 py-2 text-sm"
          />

          {uploading && (
            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-[#F8FAFC]">
                <span>Uploading story...</span>
                <span className="font-mono tabular-nums">{Math.round(progress)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#244438]">
                <div
                  className="h-full bg-gradient-to-r from-[#10B981] to-[#2563EB] transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-[#C94A4A]/40 bg-[#C94A4A]/10 px-3 py-2 text-xs text-[#8C2F2F]">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FCA5A5]" />
                <span>{error}</span>
              </div>
              {file && (
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#8C2F2F] underline"
                >
                  <RotateCcw className="h-3 w-3" />
                  Retry
                </button>
              )}
            </div>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={resetAndClose}
              className="min-h-[38px] rounded-lg border border-[#244438] px-4 text-xs font-medium text-[#94A3B8] hover:bg-[#162821]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!file || uploading}
              onClick={() => void handlePublish()}
              className="min-h-[38px] rounded-lg bg-[#064E3B] px-5 text-xs font-semibold text-white hover:bg-[#064E3B] disabled:opacity-40"
            >
              {uploading ? 'Sharing...' : 'Share Story'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
