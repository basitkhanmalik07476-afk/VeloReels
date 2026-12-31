import { useEffect, useState } from 'react';
import { Globe, Lock, Trash2, Users, X } from 'lucide-react';
import { ModalPortal } from './ModalPortal.tsx';
import type { Post, PostVisibility } from '../types.ts';

function deriveVisibility(post: Post): PostVisibility {
  if (post.visibility === 'public' || post.visibility === 'followers' || post.visibility === 'private') {
    return post.visibility;
  }
  if (post.moderationStatus === 'private') return 'private';
  if (post.moderationStatus === 'followers') return 'followers';
  return 'public';
}

interface PostEditModalProps {
  open: boolean;
  onClose: () => void;
  post: Post | null;
  onSave: (
    postId: string,
    payload: {
      overlayText: string;
      caption: string;
      hashtags: string[];
      visibility: PostVisibility;
    }
  ) => Promise<void>;
}

const VISIBILITY_OPTIONS: Array<{
  value: PostVisibility;
  label: string;
  desc: string;
  icon: typeof Globe;
}> = [
  { value: 'public', label: 'Public', desc: 'Visible to everyone in feeds', icon: Globe },
  { value: 'followers', label: 'Followers', desc: 'Visible to your followers', icon: Users },
  { value: 'private', label: 'Private', desc: 'Only visible to you', icon: Lock },
];

export function PostEditModal({
  open,
  onClose,
  post,
  onSave,
}: PostEditModalProps) {
  const [overlayText, setOverlayText] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtagsText, setHashtagsText] = useState('');
  const [visibility, setVisibility] = useState<PostVisibility>('public');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!post || !open) return;
    setOverlayText(post.overlayText || '');
    setCaption(post.caption || '');
    setHashtagsText((post.hashtags || []).map((t) => `#${t.replace(/^#/, '')}`).join(' '));
    setVisibility(deriveVisibility(post));
  }, [post, open]);

  if (!open || !post) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedTags = Array.from(
        new Set(
          hashtagsText
            .split(/[\s,]+/)
            .map((t) => t.replace(/^#/, '').trim().toLowerCase())
            .filter((t) => t.length > 0 && /^[a-z0-9_]+$/i.test(t))
        )
      ).slice(0, 12);

      await onSave(post.id, {
        overlayText: overlayText.trim().slice(0, 120),
        caption: caption.trim().slice(0, 600),
        hashtags: parsedTags,
        visibility,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      ariaLabel="Edit post"
      align="center"
      zIndexClass="z-[110]"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-pop vr-shadow-modal w-full max-w-md rounded-2xl border border-[#DCE5DF] bg-white"
      >
        <div className="flex items-center justify-between border-b border-[#DCE5DF] px-5 py-4">
          <h3 className="font-display text-base font-bold text-[#123C32]">
            Edit {post.mediaType === 'reel' ? 'Reel' : 'Post'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit dialog"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F5F7F5] text-[#4F6159] hover:bg-[#EAF2ED]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#17251F]">
              Heading / Title (optional)
            </label>
            <input
              type="text"
              value={overlayText}
              onChange={(e) => setOverlayText(e.target.value)}
              maxLength={120}
              placeholder="Short post title..."
              className="vr-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#17251F]">
              Caption
            </label>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={600}
              rows={3}
              placeholder="Write a caption..."
              className="vr-input w-full resize-none px-3.5 py-2.5 text-sm"
            />
            <p className="mt-1 text-right font-mono text-[10px] text-[#84928B]">
              {caption.length}/600
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#17251F]">
              Hashtags
            </label>
            <input
              type="text"
              value={hashtagsText}
              onChange={(e) => setHashtagsText(e.target.value)}
              placeholder="#travel #creator #veloreels"
              className="vr-input w-full px-3.5 py-2.5 text-sm text-[#1769E8]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#17251F]">
              Visibility
            </label>
            <div className="grid grid-cols-3 gap-2">
              {VISIBILITY_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = visibility === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setVisibility(opt.value)}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition-colors ${
                      active
                        ? 'border-[#123C32] bg-[#EAF2ED] text-[#123C32]'
                        : 'border-[#DCE5DF] bg-white text-[#68756E] hover:bg-[#F5F7F5]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="text-[11px] font-semibold">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-full border border-[#DCE5DF] px-5 text-xs font-semibold text-[#4F6159] hover:bg-[#F5F7F5]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] rounded-full bg-[#123C32] px-6 text-xs font-semibold text-white hover:bg-[#164B3D] disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </form>
    </ModalPortal>
  );
}

interface ConfirmDeleteModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title?: string;
  description?: string;
  confirmLabel?: string;
  busy?: boolean;
}

export function ConfirmDeleteModal({
  open,
  onClose,
  onConfirm,
  title = 'Delete item?',
  description = 'This action cannot be undone.',
  confirmLabel = 'Delete',
  busy = false,
}: ConfirmDeleteModalProps) {
  if (!open) return null;

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      ariaLabel={title}
      align="center"
      zIndexClass="z-[120]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-pop vr-shadow-modal w-full max-w-xs rounded-2xl border border-[#DCE5DF] bg-white p-6 text-center"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FCECEB] text-[#C94A4A]">
          <Trash2 className="h-5 w-5" />
        </div>
        <h3 className="mt-3 font-display text-base font-bold text-[#123C32]">{title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-[#68756E]">{description}</p>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[42px] flex-1 rounded-full border border-[#DCE5DF] text-xs font-semibold text-[#4F6159] hover:bg-[#F5F7F5]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className="min-h-[42px] flex-1 rounded-full bg-[#C94A4A] text-xs font-semibold text-white hover:bg-[#B23B3B] disabled:opacity-60"
          >
            {busy ? 'Deleting...' : confirmLabel}
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
