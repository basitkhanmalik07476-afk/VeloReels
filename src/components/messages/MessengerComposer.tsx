import { useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Reply,
  RotateCcw,
  Send,
  Smile,
  X,
} from 'lucide-react';
import { VoiceNoteButton } from '../VoiceNoteButton.tsx';
import {
  formatFileSize,
  uploadChatAttachmentWithProgress,
  type UploadProgressResult,
  type UploadStage,
} from '../../lib/messagingDb.ts';
import type { DirectMessage } from '../../types.ts';

const QUICK_EMOJIS = [
  '😀', '😂', '😍', '🔥', '👏', '❤️', '🙏', '✨',
  '😎', '🥳', '💯', '👍', '🤝', '😮', '😢', '🎉',
  '💎', '👑', '🚀', '💬', '✅', '🤩', '🫶', '🌟',
];

const MAX_MULTI_ATTACHMENTS = 6;

interface QueuedAttachment {
  id: string;
  file: File;
  stage: UploadStage;
  progress: number;
  previewUrl?: string;
  result?: UploadProgressResult;
  error?: string;
  abortController?: AbortController;
}

interface MessengerComposerProps {
  draft: string;
  onDraftChange: (val: string) => void;
  sending: boolean;
  disabled?: boolean;
  disabledReason?: string;
  replyTo: DirectMessage | null;
  onCancelReply: () => void;
  onSend: (attachments?: UploadProgressResult[]) => Promise<void>;
  onVoiceUploaded: (payload: { url: string; durationSec: number }) => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

const STAGE_LABELS: Record<UploadStage, string> = {
  preparing: 'Preparing',
  uploading: 'Uploading',
  processing: 'Processing',
  ready: 'Ready to send',
  failed: 'Failed',
};

export function MessengerComposer({
  draft,
  onDraftChange,
  sending,
  disabled,
  disabledReason,
  replyTo,
  onCancelReply,
  onSend,
  onVoiceUploaded,
  onToast,
}: MessengerComposerProps) {
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [queue, setQueue] = useState<QueuedAttachment[]>([]);

  const photosInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const anyFileInputRef = useRef<HTMLInputElement | null>(null);

  const isAnyUploading = queue.some(
    (q) => q.stage === 'preparing' || q.stage === 'uploading' || q.stage === 'processing'
  );
  const readyItems = queue.filter((q) => q.stage === 'ready' && q.result);

  const startUploadForItem = async (itemId: string, file: File) => {
    const controller = new AbortController();
    setQueue((prev) =>
      prev.map((q) =>
        q.id === itemId
          ? { ...q, stage: 'preparing', progress: 0, error: undefined, abortController: controller }
          : q
      )
    );

    try {
      const result = await uploadChatAttachmentWithProgress(
        file,
        (pct) => {
          setQueue((prev) =>
            prev.map((q) => (q.id === itemId ? { ...q, progress: pct } : q))
          );
        },
        {
          signal: controller.signal,
          onStage: (stage) => {
            setQueue((prev) =>
              prev.map((q) => (q.id === itemId ? { ...q, stage } : q))
            );
          },
        }
      );
      setQueue((prev) =>
        prev.map((q) =>
          q.id === itemId
            ? {
                ...q,
                stage: 'ready',
                progress: 100,
                result,
                error: undefined,
                abortController: undefined,
              }
            : q
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      if (msg === 'Upload cancelled.') {
        setQueue((prev) => {
          const target = prev.find((x) => x.id === itemId);
          if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
          return prev.filter((x) => x.id !== itemId);
        });
        return;
      }
      setQueue((prev) =>
        prev.map((q) =>
          q.id === itemId
            ? { ...q, stage: 'failed', error: msg, abortController: undefined }
            : q
        )
      );
      onToast(msg, 'error');
    }
  };

  const enqueueFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setAttachMenuOpen(false);
    const availableSlots = Math.max(0, MAX_MULTI_ATTACHMENTS - queue.length);
    if (availableSlots === 0) {
      onToast(`Maximum ${MAX_MULTI_ATTACHMENTS} attachments per message.`, 'info');
      return;
    }
    const files = Array.from(fileList).slice(0, availableSlots);
    const newItems: QueuedAttachment[] = files.map((file) => {
      const isImg = file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|heic|heif)$/i.test(file.name);
      return {
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        stage: 'preparing' as UploadStage,
        progress: 0,
        previewUrl: isImg ? URL.createObjectURL(file) : undefined,
      };
    });

    setQueue((prev) => [...prev, ...newItems]);
    for (const item of newItems) {
      void startUploadForItem(item.id, item.file);
    }

    // Reset all inputs so selecting same file again triggers change
    [photosInputRef, videoInputRef, cameraInputRef, docInputRef, anyFileInputRef].forEach((ref) => {
      if (ref.current) ref.current.value = '';
    });
  };

  const removeQueueItem = (itemId: string) => {
    setQueue((prev) => {
      const target = prev.find((q) => q.id === itemId);
      if (target?.abortController) {
        target.abortController.abort();
      }
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((q) => q.id !== itemId);
    });
  };

  const retryQueueItem = (item: QueuedAttachment) => {
    void startUploadForItem(item.id, item.file);
  };

  const handleSubmit = async () => {
    if (disabled || sending || isAnyUploading) return;
    if (!draft.trim() && readyItems.length === 0) return;

    const attachmentsToSend = readyItems.map((q) => q.result!).filter(Boolean);
    // Clean up local object URLs
    queue.forEach((q) => {
      if (q.previewUrl) URL.revokeObjectURL(q.previewUrl);
    });
    setQueue((prev) => prev.filter((q) => q.stage === 'failed'));
    setEmojiOpen(false);
    setAttachMenuOpen(false);
    await onSend(attachmentsToSend);
  };

  if (disabled) {
    return (
      <div className="shrink-0 border-t border-white/10 bg-[#F8FAFC] px-4 py-3 text-center text-xs text-[#64748B]">
        {disabledReason || 'Messaging is currently unavailable in this conversation.'}
      </div>
    );
  }

  return (
    <div className="relative shrink-0 border-t border-white/10 bg-white px-2.5 py-2.5 sm:px-3.5 sm:py-3">
      {/* Hidden specialized inputs */}
      <input
        ref={photosInputRef}
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        className="hidden"
        onChange={(e) => enqueueFiles(e.target.files)}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*,.3gp,.m4v,.mov"
        className="hidden"
        onChange={(e) => enqueueFiles(e.target.files)}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        className="hidden"
        onChange={(e) => enqueueFiles(e.target.files)}
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,application/pdf,text/plain,text/csv"
        multiple
        className="hidden"
        onChange={(e) => enqueueFiles(e.target.files)}
      />
      <input
        ref={anyFileInputRef}
        type="file"
        accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
        multiple
        className="hidden"
        onChange={(e) => enqueueFiles(e.target.files)}
      />

      {/* Reply preview bar */}
      {replyTo && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border-l-2 border-[#10B981] bg-[#F8FAFC] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Reply className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#10B981]">
                Replying to message
              </p>
              <p className="truncate text-xs text-[#64748B]">{replyTo.body}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label="Cancel reply"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Attachment Queue (supports multiple images, video thumbnail, docs, retry & cancel) */}
      {queue.length > 0 && (
        <div className="mb-2 space-y-1.5">
          {queue.map((item) => {
            const thumb =
              item.result?.thumbnailUrl ||
              (item.result?.attachmentType === 'image' ? item.result.url : item.previewUrl);
            const isVideo =
              item.result?.attachmentType === 'video' || item.file.type.startsWith('video/');
            const isBusy =
              item.stage === 'preparing' ||
              item.stage === 'uploading' ||
              item.stage === 'processing';

            return (
              <div
                key={item.id}
                className={`rounded-xl border bg-[#F8FAFC] p-2 ${
                  item.stage === 'failed'
                    ? 'border-rose-500/50'
                    : item.stage === 'ready'
                    ? 'border-[#10B981]/50'
                    : 'border-white/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {thumb ? (
                      <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg ring-1 ring-white/10">
                        <img
                          src={thumb}
                          alt={item.file.name}
                          className="h-full w-full object-cover"
                        />
                        {isVideo && (
                          <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 font-mono text-[8px] text-white">
                            {item.result?.videoDurationSec
                              ? `${item.result.videoDurationSec}s`
                              : 'VID'}
                          </span>
                        )}
                      </div>
                    ) : isVideo ? (
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#064E3B] text-[#10B981]">
                        <Film className="h-5 w-5" />
                      </span>
                    ) : (
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]">
                        <FileText className="h-5 w-5" />
                      </span>
                    )}

                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#0F172A]">
                        {item.file.name}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="font-mono text-[#64748B]">
                          {formatFileSize(item.file.size)}
                        </span>
                        <span aria-hidden="true" className="text-white/20">
                          ·
                        </span>
                        {item.stage === 'ready' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#10B981]">
                            <CheckCircle2 className="h-3 w-3" /> {STAGE_LABELS.ready}
                          </span>
                        ) : item.stage === 'failed' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-400">
                            <AlertCircle className="h-3 w-3" /> {item.error || 'Failed'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#D4AF37]">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            {STAGE_LABELS[item.stage]}
                            {item.stage === 'uploading' ? ` ${item.progress}%` : '...'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {item.stage === 'failed' && (
                      <button
                        type="button"
                        onClick={() => retryQueueItem(item)}
                        aria-label="Retry upload"
                        title="Retry upload"
                        className="flex h-7 items-center gap-1 rounded-full bg-[#064E3B] px-2 text-[10px] font-semibold text-[#10B981] hover:bg-[#10B981] hover:text-[#022C22]"
                      >
                        <RotateCcw className="h-3 w-3" /> Retry
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeQueueItem(item.id)}
                      aria-label={isBusy ? 'Cancel upload' : 'Remove attachment'}
                      title={isBusy ? 'Cancel' : 'Remove'}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isBusy && (
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-[#10B981] transition-all duration-150"
                      style={{
                        width: `${item.stage === 'uploading' ? Math.max(5, item.progress) : 92}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Attachment Action Menu Popover */}
      {attachMenuOpen && (
        <div
          className="animate-modal-pop absolute bottom-full left-2.5 z-30 mb-2 grid w-[248px] max-w-[calc(100vw-2rem)] grid-cols-2 gap-1.5 rounded-2xl border border-[#E2E8F0] bg-white p-2 shadow-xl"
          role="menu"
          aria-label="Attachment options"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => photosInputRef.current?.click()}
            className="flex items-center gap-2 rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-left text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#064E3B] hover:text-white"
          >
            <ImageIcon className="h-4 w-4 text-[#10B981]" /> Photos
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => videoInputRef.current?.click()}
            className="flex items-center gap-2 rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-left text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#064E3B] hover:text-white"
          >
            <Film className="h-4 w-4 text-[#D97706]" /> Video
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => cameraInputRef.current?.click()}
            className="flex items-center gap-2 rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-left text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#064E3B] hover:text-white"
          >
            <Camera className="h-4 w-4 text-[#059669]" /> Camera
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => docInputRef.current?.click()}
            className="flex items-center gap-2 rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-left text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#064E3B] hover:text-white"
          >
            <FileText className="h-4 w-4 text-[#2563EB]" /> Document
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => anyFileInputRef.current?.click()}
            className="col-span-2 flex items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#334155] transition-colors hover:border-[#10B981]/50 hover:bg-[#ECFDF5] hover:text-[#064E3B]"
          >
            <FolderOpen className="h-4 w-4" /> Browse Gallery / Files
          </button>
        </div>
      )}

      {/* Emoji popover */}
      {emojiOpen && (
        <div
          className="animate-modal-pop absolute bottom-full left-12 z-30 mb-2 grid w-[240px] max-w-[calc(100vw-2rem)] grid-cols-6 gap-1 rounded-2xl border border-[#10B981]/30 bg-white p-2 shadow-2xl"
          role="dialog"
          aria-label="Emoji picker"
        >
          {QUICK_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => {
                onDraftChange(draft + em);
                setEmojiOpen(false);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-lg transition-transform hover:scale-125 hover:bg-white/10"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
        className="flex min-w-0 items-end gap-1.5 sm:gap-2"
      >
        <button
          type="button"
          onClick={() => {
            setAttachMenuOpen((o) => !o);
            setEmojiOpen(false);
          }}
          aria-label="Attach photos, videos, camera, or documents"
          title="Attach media or documents"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors ${
            attachMenuOpen
              ? 'border-[#10B981] bg-[#064E3B] text-[#10B981]'
              : 'border-white/10 bg-[#F8FAFC] text-[#64748B] hover:border-[#10B981]/50 hover:text-[#10B981]'
          }`}
        >
          <Paperclip className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            setEmojiOpen((o) => !o);
            setAttachMenuOpen(false);
          }}
          aria-label="Insert emoji"
          title="Emoji"
          className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#F8FAFC] text-[#64748B] transition-colors hover:border-[#D4AF37]/50 hover:text-[#D4AF37] sm:flex"
        >
          <Smile className="h-4 w-4" />
        </button>

        <textarea
          rows={1}
          maxLength={1000}
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder={readyItems.length > 0 ? 'Add a caption...' : 'Message...'}
          aria-label="Write a message"
          className="max-h-28 min-h-[40px] min-w-0 flex-1 resize-none rounded-2xl border border-white/10 bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#10B981] focus:outline-none sm:px-4"
        />

        <VoiceNoteButton
          disabled={sending || isAnyUploading}
          previewBeforeSend
          onUploaded={(res) => {
            void onVoiceUploaded(res);
          }}
        />

        <button
          type="submit"
          disabled={sending || isAnyUploading || (!draft.trim() && readyItems.length === 0)}
          aria-label={sending ? 'Sending message' : 'Send message'}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#10B981] text-[#022C22] shadow-md transition-all hover:bg-[#34D399] active:scale-95 disabled:opacity-40"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" strokeWidth={2.2} />
          )}
        </button>
      </form>
    </div>
  );
}
