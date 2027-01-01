import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Globe,
  Image as ImageIcon,
  Lock,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { createPost } from '../lib/db.ts';
import {
  cleanupUnusedUpload,
  formatBytes,
  MAX_POST_IMAGE_BYTES,
  MAX_POST_VIDEO_BYTES,
  uploadGeneralMedia,
} from '../lib/upload.ts';
import { extractHashtags } from '../lib/validation.ts';
import type { PostVisibility } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface CreatePostModalProps {
  open: boolean;
  initialAttachment?: 'photo' | 'video' | null;
  onClose: () => void;
  onPublished: () => void;
  onOpenAuth: () => void;
}

/**
 * Facebook-inspired monochrome post composer supporting text-only, photo,
 * and video posts. Heading/title is ALWAYS displayed below the media on Home.
 */
export function CreatePostModal({
  open,
  initialAttachment = null,
  onClose,
  onPublished,
  onOpenAuth,
}: CreatePostModalProps) {
  const { profile, refreshProfile } = useAuth();
  const { showToast } = useToast();

  const [heading, setHeading] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtagsInput, setHashtagsInput] = useState('');
  const [visibility, setVisibility] = useState<PostVisibility>('public');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isVideo, setIsVideo] = useState(false);

  const [publishing, setPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialAttachment === 'photo') {
      const id = window.setTimeout(() => imageInputRef.current?.click(), 120);
      return () => window.clearTimeout(id);
    }
    if (initialAttachment === 'video') {
      const id = window.setTimeout(() => videoInputRef.current?.click(), 120);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [open, initialAttachment]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!open) return null;

  const clearMedia = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setIsVideo(false);
    setError(null);
  };

  const resetAll = () => {
    clearMedia();
    setHeading('');
    setCaption('');
    setHashtagsInput('');
    setVisibility('public');
    setUploadProgress(0);
    setError(null);
  };

  const handleClose = () => {
    if (publishing) return;
    resetAll();
    onClose();
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>, kind: 'photo' | 'video') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    if (kind === 'photo') {
      if (!file.type.startsWith('image/')) {
        setError('Please select a JPG, PNG, WebP, or GIF image.');
        return;
      }
      if (file.size > MAX_POST_IMAGE_BYTES) {
        setError('Image exceeds the 10 MB limit.');
        return;
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(file);
      setPreviewUrl(URL.createObjectURL(file));
      setIsVideo(false);
    } else {
      if (!file.type.startsWith('video/')) {
        setError('Please select an MP4, WebM, MOV, or OGG video.');
        return;
      }
      if (file.size > MAX_POST_VIDEO_BYTES) {
        setError('Video exceeds the 100 MB limit.');
        return;
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(file);
      setPreviewUrl(URL.createObjectURL(file));
      setIsVideo(true);
    }
  };

  const combinedHashtags = Array.from(
    new Set([
      ...extractHashtags(caption),
      ...extractHashtags(
        hashtagsInput
          .split(/[\s,]+/)
          .filter(Boolean)
          .map((t) => (t.startsWith('#') ? t : `#${t}`))
          .join(' ')
      ),
    ])
  ).slice(0, 10);

  const canPublish = Boolean(
    profile && (heading.trim() || caption.trim() || selectedFile) && !publishing
  );

  const handlePublish = async () => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    if (!heading.trim() && !caption.trim() && !selectedFile) {
      setError('Add a heading, write something, or attach a photo or video.');
      return;
    }

    setPublishing(true);
    setError(null);
    setUploadProgress(0);
    let uploadedFilename = '';

    try {
      let mediaUrl = '';

      if (selectedFile) {
        const res = await uploadGeneralMedia(
          selectedFile,
          isVideo ? 'post' : 'photo',
          (pct) => setUploadProgress(Math.min(pct, 88))
        );
        mediaUrl = res.mediaUrl;
        if (!res.duplicate) {
          uploadedFilename = res.filename;
        }
      } else {
        setUploadProgress(50);
      }

      const mediaType = selectedFile && !isVideo ? 'photo' : 'post';

      await createPost({
        author: profile,
        mediaType,
        mediaUrl,
        thumbnailUrl: '',
        caption: caption.trim(),
        hashtags: combinedHashtags,
        durationSec: 0,
        filterPreset: 'natural',
        playbackSpeed: 1,
        overlayText: heading.trim(),
        aspectRatio: isVideo ? '16:9' : '4:5',
        visibility,
      });

      setUploadProgress(100);
      await refreshProfile();
      showToast(
        visibility === 'public'
          ? 'Post published to global feed'
          : visibility === 'followers'
          ? 'Post shared with followers'
          : 'Post saved privately',
        'success'
      );
      resetAll();
      onPublished();
      onClose();
    } catch (err) {
      if (uploadedFilename) {
        // Safe rollback of newly uploaded orphan asset
        void cleanupUnusedUpload(uploadedFilename);
      }
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not publish your post. Please retry.'
      );
      setUploadProgress(0);
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-[#0B1A16]/70 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label="Create post"
    >
      <div
        className="animate-modal-pop vr-shadow-modal flex h-full w-full flex-col bg-[#12221B]/90 text-[#F0FDF4] sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:overflow-hidden sm:rounded-2xl sm:border sm:border-[#244438]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#244438] px-5 py-4">
          <h2 className="text-base font-semibold tracking-tight text-[#F8FAFC]">Create Post</h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={publishing}
            aria-label="Close composer"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#244438] text-[#94A3B8] transition-colors hover:bg-[#162821] hover:text-[#F8FAFC] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* Author strip + visibility selector */}
          {profile && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar src={profile.avatarUrl} name={profile.displayName} size="md" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                    {profile.displayName}
                  </p>
                  <p className="truncate text-xs text-[#94A3B8]">@{profile.username}</p>
                </div>
              </div>

              <div className="inline-flex flex-wrap rounded-xl border border-[#244438] bg-[#0B1411] p-0.5">
                {(
                  [
                    { value: 'public', label: 'Public', icon: Globe },
                    { value: 'followers', label: 'Followers', icon: Users },
                    { value: 'private', label: 'Private', icon: Lock },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = visibility === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={publishing}
                      onClick={() => setVisibility(opt.value)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-[#12221B]/90 text-[#F8FAFC] shadow-xs'
                          : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      <Icon className="h-3 w-3" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Media Preview (clean — heading never overlaid on media) */}
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => handleFilePick(e, 'photo')}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/ogg"
            className="sr-only"
            onChange={(e) => handleFilePick(e, 'video')}
          />

          {previewUrl && selectedFile && (
            <div className="relative mt-4 overflow-hidden rounded-xl border border-[#244438] bg-[#0B1A16]">
              {isVideo ? (
                <video
                  src={previewUrl}
                  controls
                  playsInline
                  className="max-h-72 w-full object-contain"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt="Post attachment preview"
                  className="max-h-72 w-full object-contain"
                />
              )}
              <button
                type="button"
                onClick={clearMedia}
                disabled={publishing}
                aria-label="Remove attachment"
                className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-[#0B1A16]/75 text-white transition-colors hover:bg-[#0B1A16]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <div className="border-t border-[#244438] bg-[#14271F]/88 px-3 py-1.5 text-[11px] text-[#94A3B8]">
                {selectedFile.name} · {formatBytes(selectedFile.size)}
              </div>
            </div>
          )}

          {/* Heading / Title (displayed BELOW media in feed) */}
          <div className="mt-4">
            <label
              htmlFor="composer-heading"
              className="flex items-center justify-between text-xs font-medium text-[#94A3B8]"
            >
              <span>Post Heading / Title</span>
              <span className="font-mono tabular-nums">{heading.length}/120</span>
            </label>
            <input
              id="composer-heading"
              type="text"
              maxLength={120}
              disabled={publishing}
              value={heading}
              onChange={(e) => setHeading(e.target.value)}
              placeholder="e.g. My New Application (appears below media)"
              className="mt-1.5 w-full rounded-lg border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-sm text-[#F0FDF4] placeholder:text-[#7C9289] focus:border-[#10B981] focus:outline-none disabled:opacity-50"
            />
          </div>

          {/* Caption */}
          <div className="mt-3.5">
            <label
              htmlFor="composer-caption"
              className="flex items-center justify-between text-xs font-medium text-[#94A3B8]"
            >
              <span>Description / Caption</span>
              <span className="font-mono tabular-nums">{caption.length}/500</span>
            </label>
            <textarea
              id="composer-caption"
              rows={3}
              maxLength={500}
              disabled={publishing}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="What's on your mind? Add #hashtags naturally..."
              className="mt-1.5 w-full resize-none rounded-lg border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-sm leading-relaxed text-[#F0FDF4] placeholder:text-[#7C9289] focus:border-[#10B981] focus:outline-none disabled:opacity-50"
            />
          </div>

          {/* Extra Hashtags */}
          <div className="mt-3.5">
            <label
              htmlFor="composer-tags"
              className="block text-xs font-medium text-[#94A3B8]"
            >
              Hashtags (optional)
            </label>
            <input
              id="composer-tags"
              type="text"
              disabled={publishing}
              value={hashtagsInput}
              onChange={(e) => setHashtagsInput(e.target.value)}
              placeholder="#Development #MyProject"
              className="mt-1.5 w-full rounded-lg border border-[#244438] bg-[#0B1411] px-3.5 py-2 text-sm text-[#F0FDF4] placeholder:text-[#7C9289] focus:border-[#10B981] focus:outline-none disabled:opacity-50"
            />
            {combinedHashtags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {combinedHashtags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-[#2563EB]/25 bg-[#2563EB]/16 px-2 py-0.5 text-[11px] font-medium text-[#60A5FA]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Attachment quick buttons */}
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-[#244438] bg-[#14271F]/88 px-3.5 py-2.5">
            <span className="min-w-[120px] flex-1 text-xs font-medium text-[#94A3B8]">
              {selectedFile ? 'Replace media' : 'Add to your post'}
            </span>
            <button
              type="button"
              disabled={publishing}
              onClick={() => imageInputRef.current?.click()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#10B981]/30 bg-[#172B23] px-3 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#1C382C] disabled:opacity-40"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              Photo
            </button>
            <button
              type="button"
              disabled={publishing}
              onClick={() => videoInputRef.current?.click()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#2563EB]/30 bg-[#2563EB]/16 px-3 text-xs font-semibold text-[#60A5FA] transition-colors hover:bg-[#2563EB]/25 disabled:opacity-40"
            >
              <Video className="h-3.5 w-3.5" />
              Video
            </button>
          </div>

          {/* Progress */}
          {publishing && (
            <div className="mt-4 rounded-lg border border-[#244438] bg-[#14271F]/88 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#F8FAFC]">
                  {selectedFile ? 'Uploading & publishing...' : 'Publishing post...'}
                </span>
                <span className="font-mono tabular-nums text-[#94A3B8]">{uploadProgress}%</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#244438]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#2563EB] transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-[#C94A4A]/40 bg-[#C94A4A]/10 px-3.5 py-2.5 text-xs text-[#8C2F2F]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FCA5A5]" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[#244438] bg-[#14271F]/88 px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-5">
          <span className="text-xs text-[#94A3B8]">
            {visibility === 'public'
              ? 'Publishes immediately to global feed'
              : visibility === 'followers'
              ? 'Visible to your followers'
              : 'Only visible to you'}
          </span>
          <button
            type="button"
            disabled={!canPublish}
            onClick={() => void handlePublish()}
            className="min-h-[40px] shrink-0 rounded-lg bg-[#064E3B] px-6 text-xs font-semibold text-white transition-colors hover:bg-[#064E3B] disabled:opacity-40"
          >
            {publishing ? 'Publishing...' : 'Publish'}
          </button>
        </div>
      </div>
    </div>
  );
}
