import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Pause, Play, Send, Square, Trash2 } from 'lucide-react';
import { uploadMediaAsset } from '../lib/expansionDb.ts';
import { useToast } from '../contexts/ToastContext.tsx';

interface VoiceNoteButtonProps {
  onUploaded: (result: { url: string; durationSec: number }) => void;
  disabled?: boolean;
  /** When true, stops into a preview bar where user can listen, cancel, or send */
  previewBeforeSend?: boolean;
}

export function VoiceNoteButton({
  onUploaded,
  disabled,
  previewBeforeSend = true,
}: VoiceNoteButtonProps) {
  const { showToast } = useToast();
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedMime, setRecordedMime] = useState('audio/webm');
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);

  const stopTimer = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopTimer();
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  const clearPreview = () => {
    previewAudioRef.current?.pause();
    setPreviewPlaying(false);
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedUrl(null);
    setRecordedBlob(null);
    setRecordedDuration(0);
    setSeconds(0);
  };

  const uploadBlob = async (blob: Blob, mimeType: string, durationSec: number) => {
    setUploading(true);
    try {
      const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm';
      const uploaded = await uploadMediaAsset(blob, 'voice', `voice_${Date.now()}.${ext}`);
      onUploaded({ url: uploaded.url, durationSec });
      clearPreview();
      showToast('Voice note sent', 'success', `${durationSec}s clip delivered.`);
    } catch (err) {
      showToast(
        'Upload failed',
        'error',
        err instanceof Error ? err.message : 'Could not upload audio.'
      );
    } finally {
      setUploading(false);
    }
  };

  const startRecording = async () => {
    if (disabled || recording || uploading) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast(
        'Recording unsupported',
        'error',
        'Your browser does not support voice message recording.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4'];
      const mimeType =
        preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || 'audio/webm';
      const rec = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        stopTimer();
        const durationSec = Math.max(1, Math.round((Date.now() - startRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 200) {
          setSeconds(0);
          return;
        }
        if (previewBeforeSend) {
          const url = URL.createObjectURL(blob);
          setRecordedBlob(blob);
          setRecordedUrl(url);
          setRecordedMime(mimeType);
          setRecordedDuration(durationSec);
        } else {
          void uploadBlob(blob, mimeType, durationSec);
        }
      };
      recorderRef.current = rec;
      startRef.current = Date.now();
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
      rec.start();
    } catch {
      showToast(
        'Microphone unavailable',
        'error',
        'Allow microphone permission in browser settings to record voice messages.'
      );
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recording) {
      recorderRef.current.stop();
      setRecording(false);
    }
  };

  const togglePreviewPlay = async () => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (previewPlaying) {
      el.pause();
      setPreviewPlaying(false);
    } else {
      try {
        await el.play();
        setPreviewPlaying(true);
      } catch {
        setPreviewPlaying(false);
      }
    }
  };

  if (uploading) {
    return (
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#10B981]/30 bg-[#F8FAFC] text-[#10B981]">
        <Loader2 className="h-4 w-4 animate-spin" />
      </span>
    );
  }

  if (recordedBlob && recordedUrl) {
    return (
      <div className="flex shrink-0 items-center gap-1 rounded-full border border-[#10B981]/40 bg-[#F8FAFC] px-1.5 py-1">
        <audio
          ref={previewAudioRef}
          src={recordedUrl}
          onEnded={() => setPreviewPlaying(false)}
        />
        <button
          type="button"
          onClick={clearPreview}
          aria-label="Discard voice recording"
          title="Cancel"
          className="flex h-7 w-7 items-center justify-center rounded-full text-rose-400 hover:bg-rose-500/20"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void togglePreviewPlay()}
          aria-label={previewPlaying ? 'Pause preview' : 'Preview recording'}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#064E3B] text-[#10B981] hover:bg-[#10B981] hover:text-[#022C22]"
        >
          {previewPlaying ? (
            <Pause className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
          )}
        </button>
        <span className="px-1 font-mono text-[10px] font-semibold text-[#0F172A]">
          {recordedDuration}s
        </span>
        <button
          type="button"
          onClick={() => void uploadBlob(recordedBlob, recordedMime, recordedDuration)}
          aria-label="Send voice note"
          title="Send voice note"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#10B981] text-[#022C22] hover:bg-[#34D399]"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={recording ? stopRecording : () => void startRecording()}
      aria-label={recording ? 'Stop voice recording' : 'Record voice message'}
      title={recording ? `Recording ${seconds}s — tap to stop` : 'Record voice message'}
      className={`flex h-10 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
        recording
          ? 'animate-pulse bg-rose-600 text-white'
          : 'border border-white/10 bg-[#F8FAFC] text-[#64748B] hover:border-[#10B981]/50 hover:text-[#10B981]'
      }`}
    >
      {recording ? (
        <>
          <Square className="h-3.5 w-3.5 fill-white" />
          <span className="font-mono text-[10px]">{seconds}s</span>
        </>
      ) : (
        <Mic className="h-4 w-4" />
      )}
    </button>
  );
}
