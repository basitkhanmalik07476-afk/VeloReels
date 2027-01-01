import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Camera,
  Upload,
  SwitchCamera,
  Square,
  RotateCcw,
  Scissors,
  Volume2,
  Type,
  SlidersHorizontal,
  CheckCircle2,
  AlertCircle,
  Save,
  Send,
  Image as ImageIcon,
  Film,
  RefreshCw,
  Columns2,
  SplitSquareHorizontal,
  Eye,
  Play,
  Pause,
  MoveHorizontal,
  Check,
  Globe,
  Users,
  Lock,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { createPost } from '../lib/db.ts';
import {
  extractHashtags,
  FILTER_PRESETS,
  formatDuration,
} from '../lib/validation.ts';
import {
  ASSET_IMAGES,
  type FilterPreset,
  type MediaType,
  type PostVisibility,
} from '../types.ts';
import { AiCreatorAssistant } from './AiCreatorAssistant.tsx';
import { DraftsSchedulerPanel } from './DraftsSchedulerPanel.tsx';
import { saveDraft } from '../lib/expansionDb.ts';
import {
  cleanupUnusedUpload,
  uploadMediaDirect,
  type DirectUploadStage,
} from '../lib/upload.ts';

const MIN_REEL_SEC = 15;
const MAX_REEL_SEC = 45;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

interface CreateStudioViewProps {
  onOpenAuth: () => void;
  onPostCreated: () => void;
  initialMode?: 'record' | 'upload';
  initialMediaType?: 'reel' | 'photo';
}

export function CreateStudioView({
  onOpenAuth,
  onPostCreated,
  initialMode = 'record',
  initialMediaType = 'reel',
}: CreateStudioViewProps) {
  const { profile, refreshProfile } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'record' | 'upload'>(initialMode);
  const [mediaType, setMediaType] = useState<MediaType>(initialMediaType);
  const [visibility, setVisibility] = useState<PostVisibility>('public');

  // Camera state
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const compareVideoRef = useRef<HTMLVideoElement | null>(null);
  const splitStageRef = useRef<HTMLDivElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // Media file state
  const [selectedFile, setSelectedFile] = useState<File | Blob | null>(null);
  const [selectedMime, setSelectedMime] = useState<string>('video/webm');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rawDurationSec, setRawDurationSec] = useState<number>(0);

  // Editor controls
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(30);
  const [aspectRatio, setAspectRatio] = useState<'9:16' | '4:5' | '1:1'>('9:16');
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [filterPreset, setFilterPreset] = useState<FilterPreset>('natural');
  const [hoveredFilter, setHoveredFilter] = useState<FilterPreset | null>(null);
  const [compareMode, setCompareMode] = useState<'single' | 'split' | 'sideBySide'>('single');
  const [splitPosition, setSplitPosition] = useState<number>(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [peekOriginal, setPeekOriginal] = useState(false);
  const [filterThumbUrl, setFilterThumbUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [overlayText, setOverlayText] = useState('');
  const [volume, setVolume] = useState<number>(1);
  const [caption, setCaption] = useState('');

  // Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState<DirectUploadStage>('preparing');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  const activeFilter: FilterPreset = hoveredFilter ?? filterPreset;
  const activeFilterCss = peekOriginal ? 'none' : FILTER_PRESETS[activeFilter].cssFilter;

  const stopCamera = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setCameraActive(false);
    setIsRecording(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.playbackRate = playbackSpeed;
      previewVideoRef.current.volume = volume;
    }
    if (compareVideoRef.current) {
      compareVideoRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed, volume, previewUrl, compareMode]);

  useEffect(() => {
    if (compareMode === 'single' || mediaType !== 'reel') return;
    const primary = previewVideoRef.current;
    const secondary = compareVideoRef.current;
    if (!primary || !secondary) return;
    if (Number.isFinite(primary.currentTime)) {
      secondary.currentTime = primary.currentTime;
    }
    if (!primary.paused) {
      void secondary.play().catch(() => undefined);
    } else {
      secondary.pause();
    }
  }, [compareMode, mediaType, previewUrl]);

  useEffect(() => {
    if (!isDraggingSplit) return;
    const updateFromClientX = (clientX: number) => {
      const el = splitStageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setSplitPosition(Math.min(96, Math.max(4, pct)));
    };
    const handleMove = (e: PointerEvent) => updateFromClientX(e.clientX);
    const handleUp = () => setIsDraggingSplit(false);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [isDraggingSplit]);

  const startCamera = async (nextFacing: 'user' | 'environment' = facingMode) => {
    setCameraError(null);
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API is unavailable in this browser. Try uploading a video file instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 720 }, height: { ideal: 1280 } },
        audio: true,
      });
      mediaStreamRef.current = stream;
      setCameraActive(true);
      setFacingMode(nextFacing);
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play().catch(() => undefined);
      }
    } catch {
      setCameraError(
        'Camera and microphone permission denied or unavailable. Please allow access or switch to Upload.'
      );
    }
  };

  const handleToggleCameraFacing = () => {
    const next = facingMode === 'user' ? 'environment' : 'user';
    void startCamera(next);
  };

  const startRecording = () => {
    if (!mediaStreamRef.current) return;
    chunksRef.current = [];
    const mimeCandidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    try {
      const recorder = supportedMime
        ? new MediaRecorder(mediaStreamRef.current, { mimeType: supportedMime })
        : new MediaRecorder(mediaStreamRef.current);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const mime = (recorder.mimeType || 'video/webm').split(';')[0];
        const blob = new Blob(chunksRef.current, { type: mime });
        const url = URL.createObjectURL(blob);
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setSelectedFile(blob);
        setSelectedMime(mime);
        setMediaType('reel');
        setPreviewUrl(url);
        stopCamera();
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);

      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_REEL_SEC) {
            if (recorderRef.current && recorderRef.current.state !== 'inactive') {
              recorderRef.current.stop();
            }
            if (timerRef.current) window.clearInterval(timerRef.current);
            showToast('Maximum length reached', 'info', 'Recording stopped at 45 seconds.');
          }
          return next;
        });
      }, 1000);
    } catch {
      showToast('Recording error', 'error', 'Could not start MediaRecorder on this device.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setIsRecording(false);
    setRawDurationSec(recordSeconds);
    setTrimStart(0);
    setTrimEnd(Math.max(recordSeconds, MIN_REEL_SEC));
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);

    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');

    if (!isVideo && !isImage) {
      showToast('Unsupported file', 'error', 'Please choose an MP4, WebM, MOV, JPEG, PNG, or WebP file.');
      return;
    }

    if (isVideo && file.size > MAX_VIDEO_BYTES) {
      showToast('Video too large', 'error', 'Videos must be 100 MB or smaller.');
      return;
    }

    if (isImage && file.size > MAX_IMAGE_BYTES) {
      showToast('Image too large', 'error', 'Images must be 10 MB or smaller.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(file);
    setSelectedFile(file);
    setSelectedMime(file.type);
    setPreviewUrl(url);
    setMediaType(isVideo ? 'reel' : 'photo');
    setFilterThumbUrl(null);
    setIsPlaying(false);
    setCurrentTime(0);
    if (isImage) {
      setRawDurationSec(0);
      setAspectRatio('4:5');
    } else {
      setAspectRatio('9:16');
    }
  };

  const captureFilterThumb = () => {
    const video = previewVideoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;
    try {
      const targetW = 180;
      const targetH = Math.max(100, Math.round((video.videoHeight / video.videoWidth) * targetW));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, targetW, targetH);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      if (dataUrl.length > 64) {
        setFilterThumbUrl(dataUrl);
      }
    } catch {
      // ignore canvas capture failures
    }
  };

  const handleVideoMetadataLoaded = () => {
    const el = previewVideoRef.current;
    if (!el) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration) : recordSeconds;
    setRawDurationSec(dur);
    setTrimStart(0);
    setTrimEnd(Math.min(dur, MAX_REEL_SEC));
    if (compareVideoRef.current) {
      compareVideoRef.current.playbackRate = playbackSpeed;
      compareVideoRef.current.currentTime = el.currentTime || 0;
    }
  };

  const handleTogglePlayback = () => {
    const primary = previewVideoRef.current;
    if (!primary) return;
    if (primary.paused) {
      void primary.play().catch(() => undefined);
    } else {
      primary.pause();
    }
  };

  const handleSeek = (nextSec: number) => {
    const primary = previewVideoRef.current;
    if (!primary) return;
    const bounded = Math.max(0, Math.min(rawDurationSec || primary.duration || 0, nextSec));
    primary.currentTime = bounded;
    if (compareVideoRef.current) {
      compareVideoRef.current.currentTime = bounded;
    }
    setCurrentTime(bounded);
  };

  const handleRetake = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setFilterThumbUrl(null);
    setHoveredFilter(null);
    setCompareMode('single');
    setPeekOriginal(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setRawDurationSec(0);
    setRecordSeconds(0);
    setUploadProgress(0);
    setUploadError(null);
  };

  const saveDraftMeta = () => {
    try {
      localStorage.setItem(
        'veloreels_studio_draft',
        JSON.stringify({
          caption,
          filterPreset,
          playbackSpeed,
          overlayText,
          aspectRatio,
          mediaType,
          savedAt: new Date().toISOString(),
        })
      );
      showToast('Draft settings saved', 'success', 'Caption, filter, speed, and overlay preferences saved locally.');
    } catch {
      showToast('Draft save failed', 'error', 'Browser storage is unavailable.');
    }
  };

  const loadDraftMeta = () => {
    try {
      const raw = localStorage.getItem('veloreels_studio_draft');
      if (!raw) {
        showToast('No draft found', 'info', 'Save a draft first to restore editor settings.');
        return;
      }
      const parsed = JSON.parse(raw) as {
        caption?: string;
        filterPreset?: FilterPreset;
        playbackSpeed?: number;
        overlayText?: string;
        aspectRatio?: '9:16' | '4:5' | '1:1';
      };
      if (parsed.caption) setCaption(parsed.caption);
      if (parsed.filterPreset) setFilterPreset(parsed.filterPreset);
      if (parsed.playbackSpeed) setPlaybackSpeed(parsed.playbackSpeed);
      if (parsed.overlayText) setOverlayText(parsed.overlayText);
      if (parsed.aspectRatio) setAspectRatio(parsed.aspectRatio);
      showToast('Draft restored', 'success');
    } catch {
      showToast('Could not read draft', 'error');
    }
  };

  const captureEditedThumbnail = (): string => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 360;
      canvas.height = aspectRatio === '1:1' ? 360 : aspectRatio === '4:5' ? 450 : 640;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';

      ctx.filter = FILTER_PRESETS[filterPreset].cssFilter;
      if (mediaType === 'reel' && previewVideoRef.current) {
        const video = previewVideoRef.current;
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
          const w = video.videoWidth * scale;
          const h = video.videoHeight * scale;
          ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        }
      } else if (previewUrl) {
        const imgEl = document.getElementById('studio-image-preview') as HTMLImageElement | null;
        if (imgEl && imgEl.naturalWidth > 0) {
          const scale = Math.max(canvas.width / imgEl.naturalWidth, canvas.height / imgEl.naturalHeight);
          const w = imgEl.naturalWidth * scale;
          const h = imgEl.naturalHeight * scale;
          ctx.drawImage(imgEl, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        }
      }

      // Keep uploaded thumbnail clean without automatically burning the post heading onto it
      return canvas.toDataURL('image/jpeg', 0.72);
    } catch {
      return '';
    }
  };

  const effectiveDuration =
    mediaType === 'reel'
      ? Math.max(0, Math.round(trimEnd - trimStart))
      : 0;

  const isDurationValid =
    mediaType !== 'reel' || (effectiveDuration >= MIN_REEL_SEC && effectiveDuration <= MAX_REEL_SEC);

  const handlePublish = async () => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    if (!selectedFile) {
      showToast('No media selected', 'error', 'Record a reel or choose a video/photo first.');
      return;
    }
    if (!isDurationValid) {
      showToast(
        'Invalid reel duration',
        'error',
        `Reels must be between ${MIN_REEL_SEC} and ${MAX_REEL_SEC} seconds. Current: ${effectiveDuration}s.`
      );
      return;
    }

    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setUploading(true);
    setUploadProgress(2);
    setUploadStage('preparing');
    setUploadError(null);

    let uploadedKeyOrUrl: string | null = null;
    let postCreated = false;

    try {
      const filename =
        selectedFile instanceof File
          ? selectedFile.name
          : `${mediaType}_${Date.now()}.${
              selectedMime.includes('mp4')
                ? 'mp4'
                : selectedMime.includes('jpeg')
                ? 'jpg'
                : selectedMime.includes('png')
                ? 'png'
                : selectedMime.includes('webp')
                ? 'webp'
                : 'webm'
            }`;

      // 1. Direct browser-to-Cloudflare R2 upload (single-PUT or multipart + server HeadObject verify)
      const uploaded = await uploadMediaDirect(selectedFile, {
        mediaType,
        filename,
        durationSec: mediaType === 'reel' ? effectiveDuration : 0,
        onProgress: (pct) => setUploadProgress(pct),
        onStage: (stage) => setUploadStage(stage),
        signal: controller.signal,
      });

      if (!uploaded.verified || !uploaded.mediaUrl) {
        throw new Error('Upload could not be verified on cloud storage. Please retry.');
      }

      uploadedKeyOrUrl = uploaded.key || uploaded.mediaUrl;
      setUploadStage('processing');
      setUploadProgress(94);

      // 2. Extract thumbnail from edited frame & save metadata in Firestore
      const thumbnailUrl = captureEditedThumbnail();
      await createPost({
        author: profile,
        mediaType,
        mediaUrl: uploaded.mediaUrl,
        thumbnailUrl,
        caption,
        hashtags: extractHashtags(caption),
        durationSec: mediaType === 'reel' ? effectiveDuration : 0,
        filterPreset,
        playbackSpeed,
        overlayText,
        aspectRatio,
        fileHash: uploaded.fileHash,
        visibility,
      });
      postCreated = true;

      await refreshProfile();
      setUploadStage('done');
      setUploadProgress(100);
      showToast(
        visibility === 'public'
          ? 'Published to global feed'
          : visibility === 'followers'
          ? 'Shared with followers'
          : 'Saved privately',
        'success',
        visibility === 'public'
          ? 'Your post is now live for everyone to discover.'
          : visibility === 'followers'
          ? 'Your post is visible to your followers.'
          : 'Only you can view this post.'
      );
      handleRetake();
      setCaption('');
      setOverlayText('');
      onPostCreated();
    } catch (err) {
      // Clean up orphaned cloud object if upload succeeded but DB publish failed
      if (uploadedKeyOrUrl && !postCreated) {
        void cleanupUnusedUpload(uploadedKeyOrUrl);
      }
      const cancelled = controller.signal.aborted;
      const msg = cancelled
        ? 'Upload cancelled.'
        : err instanceof Error
        ? err.message
        : 'Upload failed.';
      setUploadStage(cancelled ? 'cancelled' : 'failed');
      setUploadError(msg);
      showToast(cancelled ? 'Upload cancelled' : 'Upload failed', cancelled ? 'info' : 'error', msg);
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
      }
      setUploading(false);
    }
  };

  if (!profile) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <div className="vr-shadow overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white">
          <div className="grid items-stretch md:grid-cols-2">
            <img
              src={ASSET_IMAGES.creatorStudio}
              alt="Creator studio gimbal"
              referrerPolicy="no-referrer"
              className="h-64 w-full object-cover md:h-full"
            />
            <div className="flex flex-col justify-center p-8">
              <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
                Creator Studio
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[#64748B]">
                Record 15–45 second vertical reels with your camera, apply filters, adjust playback speed, add headings, and publish photos or reels straight to moderation.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="mt-6 inline-flex min-h-[44px] w-fit items-center justify-center rounded-xl bg-[#064E3B] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#064E3B]"
              >
                Sign in to create
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const aspectClass =
    aspectRatio === '1:1'
      ? 'aspect-square'
      : aspectRatio === '4:5'
      ? 'aspect-[4/5]'
      : 'aspect-[9/16]';

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
      <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            Creator Studio
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Reels require 15–45 seconds · Max 100 MB video · Max 10 MB photo
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('record');
              handleRetake();
            }}
            className={`flex min-h-[38px] items-center gap-2 rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
 mode === 'record'
 ? 'bg-[#2563EB] text-white shadow-xs'
 : 'text-[#64748B] hover:text-[#0F172A]'
 }`}
          >
            <Camera className="h-3.5 w-3.5" />
            Record
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setMode('upload');
              handleRetake();
            }}
            className={`flex min-h-[38px] items-center gap-2 rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
 mode === 'upload'
 ? 'bg-[#2563EB] text-white shadow-xs'
 : 'text-[#64748B] hover:text-[#0F172A]'
 }`}
          >
            <Upload className="h-3.5 w-3.5" />
            Upload
          </button>
        </div>
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-12">
        {/* Left: Live Camera / Video Preview Stage */}
        <div className="lg:col-span-6">
          {/* Comparison Mode Switcher when media is loaded */}
          {previewUrl && (
            <div className="mx-auto mb-3 flex max-w-[520px] flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter comparison view"
                className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={compareMode === 'single'}
                  onClick={() => setCompareMode('single')}
                  className={`flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
 compareMode === 'single'
 ? 'bg-[#2563EB] text-white shadow-xs'
 : 'text-[#64748B] hover:text-[#0F172A]'
 }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Preview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={compareMode === 'split'}
                  onClick={() => {
                    setPeekOriginal(false);
                    setCompareMode('split');
                  }}
                  className={`flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
 compareMode === 'split'
 ? 'bg-[#2563EB] text-white shadow-xs'
 : 'text-[#64748B] hover:text-[#0F172A]'
 }`}
                >
                  <SplitSquareHorizontal className="h-3.5 w-3.5" />
                  Split
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={compareMode === 'sideBySide'}
                  onClick={() => {
                    setPeekOriginal(false);
                    setCompareMode('sideBySide');
                  }}
                  className={`flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
 compareMode === 'sideBySide'
 ? 'bg-[#2563EB] text-white shadow-xs'
 : 'text-[#64748B] hover:text-[#0F172A]'
 }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  Side-by-Side
                </button>
              </div>

              {compareMode === 'single' && activeFilter !== 'natural' && (
                <button
                  type="button"
                  onPointerDown={() => setPeekOriginal(true)}
                  onPointerUp={() => setPeekOriginal(false)}
                  onPointerLeave={() => setPeekOriginal(false)}
                  onPointerCancel={() => setPeekOriginal(false)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') setPeekOriginal(true);
                  }}
                  onKeyUp={() => setPeekOriginal(false)}
                  className={`inline-flex min-h-[32px] select-none items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
 peekOriginal
 ? 'border-[#D4AF37] bg-[#FFFBEB] text-[#92400E]'
 : 'border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F1F5F9]'
 }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  {peekOriginal ? 'Original' : 'Hold to compare'}
                </button>
              )}
            </div>
          )}

          {/* Camera / Upload empty stage */}
          {!previewUrl && (
            <div className={`relative mx-auto w-full max-w-[360px] overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] ${aspectClass}`}>
              {mode === 'record' && (
                <>
                  <video
                    ref={liveVideoRef}
                    muted
                    playsInline
                    className={`h-full w-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
                    style={{ filter: FILTER_PRESETS[activeFilter].cssFilter }}
                  />
                  {!cameraActive && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-[#064E3B] to-[#022C22] p-6 text-center text-white">
                      <Camera className="h-10 w-10 text-[#D4AF37]" />
                      <p className="mt-3 text-sm font-semibold text-white">Ready to record a reel</p>
                      <p className="mt-1 text-xs text-[#D8EAE0]">
                        Allow camera and microphone access to start filming.
                      </p>
                      {cameraError && (
                        <p className="mt-3 rounded-lg bg-[#DC2626]/25 px-3 py-2 text-xs text-white">
                          {cameraError}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => void startCamera(facingMode)}
                        className="mt-5 min-h-[42px] rounded-xl bg-[#D4AF37] px-5 text-xs font-bold text-[#0F172A] transition-opacity hover:opacity-90"
                      >
                        Enable Camera
                      </button>
                    </div>
                  )}

                  {cameraActive && (
                    <>
                      <div className="absolute left-3 right-3 top-3 flex items-center justify-between text-xs font-mono tabular-nums text-white">
                        <span className="rounded-md bg-[#0F172A]/45 px-2.5 py-1 backdrop-blur-sm">
                          {formatDuration(recordSeconds)} / {formatDuration(MAX_REEL_SEC)}
                        </span>
                        <span className="rounded-md bg-[#0F172A]/45 px-2.5 py-1 backdrop-blur-sm">
                          -{formatDuration(MAX_REEL_SEC - recordSeconds)} left
                        </span>
                      </div>

                      <div className="absolute bottom-4 left-0 right-0 flex items-center justify-center gap-5">
                        <button
                          type="button"
                          onClick={handleToggleCameraFacing}
                          aria-label="Switch front or rear camera"
                          className="flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/75"
                        >
                          <SwitchCamera className="h-5 w-5" />
                        </button>

                        {!isRecording ? (
                          <button
                            type="button"
                            onClick={startRecording}
                            aria-label="Start recording"
                            className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-[#064E3B] transition-transform active:scale-95"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={stopRecording}
                            aria-label="Stop recording"
                            className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-[#C94A4A] transition-transform active:scale-95"
                          >
                            <Square className="h-6 w-6 fill-white text-white" />
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}

              {mode === 'upload' && (
                <label className="flex h-full w-full cursor-pointer flex-col items-center justify-center border-2 border-dashed border-[#2563EB]/35 bg-gradient-to-br from-[#F1F5F9] to-[#2563EB]/16 p-8 text-center text-white transition-colors hover:border-[#2563EB]/65">
                  <Upload className="h-10 w-10 text-[#2563EB]" />
                  <p className="mt-3 text-sm font-bold">Select a video or photo</p>
                  <p className="mt-1.5 text-xs text-[#64748B]">
                    Reels: MP4, WebM, MOV (15–45s, max 100 MB)
                    <br />
                    Photos: JPEG, PNG, WebP (max 10 MB)
                  </p>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/ogg,image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
              )}
            </div>
          )}

          {/* Loaded Media Preview Stage (Single / Split Wipe / Side-by-Side) */}
          {previewUrl && (
            <div className="mx-auto w-full max-w-[520px]">
              <div
                ref={splitStageRef}
                className={
                  compareMode === 'sideBySide'
                    ? 'grid grid-cols-2 gap-3'
                    : `relative mx-auto w-full max-w-[360px] overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] ${aspectClass}`
                }
              >
                {/* Original Layer (rendered underneath in Split, or as left pane in Side-by-Side) */}
                {compareMode !== 'single' && (
                  <div
                    className={
                      compareMode === 'sideBySide'
                        ? `relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] ${aspectClass}`
                        : 'absolute inset-0'
                    }
                  >
                    {mediaType === 'reel' ? (
                      <video
                        ref={compareVideoRef}
                        src={previewUrl}
                        muted
                        playsInline
                        loop
                        onLoadedMetadata={(e) => {
                          e.currentTarget.playbackRate = playbackSpeed;
                          const primary = previewVideoRef.current;
                          if (primary && Number.isFinite(primary.currentTime)) {
                            e.currentTarget.currentTime = primary.currentTime;
                          }
                          if (primary && !primary.paused) {
                            void e.currentTarget.play().catch(() => undefined);
                          }
                        }}
                        className="pointer-events-none h-full w-full object-cover"
                      />
                    ) : (
                      <img
                        src={previewUrl}
                        alt="Original unfiltered preview"
                        referrerPolicy="no-referrer"
                        className="pointer-events-none h-full w-full object-cover"
                      />
                    )}
                    <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                      Original
                    </span>
                  </div>
                )}

                {/* Primary Filtered Layer (stays mounted across modes to preserve video playback state) */}
                <div
                  className={
                    compareMode === 'sideBySide'
                      ? `relative overflow-hidden rounded-2xl border border-[#2563EB]/70 bg-[#F8FAFC] ${aspectClass}`
                      : 'relative h-full w-full'
                  }
                  style={
                    compareMode === 'split'
                      ? { clipPath: `inset(0 0 0 ${splitPosition}%)` }
                      : undefined
                  }
                >
                  {mediaType === 'reel' ? (
                    <video
                      ref={previewVideoRef}
                      src={previewUrl}
                      controls={compareMode === 'single'}
                      playsInline
                      loop
                      onLoadedMetadata={handleVideoMetadataLoaded}
                      onLoadedData={captureFilterThumb}
                      onPlay={() => {
                        setIsPlaying(true);
                        if (compareVideoRef.current) {
                          compareVideoRef.current.currentTime = previewVideoRef.current?.currentTime ?? 0;
                          void compareVideoRef.current.play().catch(() => undefined);
                        }
                      }}
                      onPause={() => {
                        setIsPlaying(false);
                        compareVideoRef.current?.pause();
                      }}
                      onSeeked={(e) => {
                        const t = e.currentTarget.currentTime;
                        setCurrentTime(t);
                        if (compareVideoRef.current) {
                          compareVideoRef.current.currentTime = t;
                        }
                      }}
                      onTimeUpdate={(e) => {
                        const v = e.currentTarget;
                        if (trimEnd > trimStart && v.currentTime >= trimEnd) {
                          v.currentTime = trimStart;
                          if (compareVideoRef.current) compareVideoRef.current.currentTime = trimStart;
                        }
                        setCurrentTime(v.currentTime);
                        if (
                          compareVideoRef.current &&
                          Math.abs(compareVideoRef.current.currentTime - v.currentTime) > 0.25
                        ) {
                          compareVideoRef.current.currentTime = v.currentTime;
                        }
                      }}
                      className="h-full w-full object-cover transition-[filter] duration-150"
                      style={{ filter: activeFilterCss }}
                    />
                  ) : (
                    <img
                      id="studio-image-preview"
                      src={previewUrl}
                      alt="Filtered upload preview"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-[filter] duration-150"
                      style={{ filter: activeFilterCss }}
                    />
                  )}

                  {/* Active filter label */}
                  {compareMode !== 'single' ? (
                    <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-md bg-[#064E3B]/90 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                      {FILTER_PRESETS[activeFilter].label}
                    </span>
                  ) : (
                    (peekOriginal || hoveredFilter !== null) && (
                      <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                        {peekOriginal ? 'Original (comparing)' : `Preview: ${FILTER_PRESETS[activeFilter].label}`}
                      </span>
                    )
                  )}
                </div>

                {/* Draggable Split Divider Handle */}
                {compareMode === 'split' && (
                  <>
                    <div
                      className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-white shadow-[0_0_10px_rgba(0,0,0,0.65)]"
                      style={{ left: `${splitPosition}%` }}
                    >
                      <button
                        type="button"
                        role="slider"
                        aria-label="Drag to compare original and filtered preview"
                        aria-valuemin={4}
                        aria-valuemax={96}
                        aria-valuenow={Math.round(splitPosition)}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          setIsDraggingSplit(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowLeft') {
                            e.preventDefault();
                            setSplitPosition((p) => Math.max(4, p - 4));
                          } else if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            setSplitPosition((p) => Math.min(96, p + 4));
                          }
                        }}
                        className="pointer-events-auto absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full border-2 border-white bg-[#064E3B]/90 text-white shadow-lg backdrop-blur-sm transition-transform hover:scale-105 active:scale-95"
                      >
                        <MoveHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Synchronized compact playback bar for Split & Side-by-Side video modes */}
              {mediaType === 'reel' && compareMode !== 'single' && (
                <div className="mx-auto mt-3 flex max-w-[520px] items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 shadow-[var(--vr-shadow)]">
                  <button
                    type="button"
                    onClick={handleTogglePlayback}
                    aria-label={isPlaying ? 'Pause synchronized videos' : 'Play synchronized videos'}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#064E3B] text-white transition-colors hover:bg-[#064E3B]"
                  >
                    {isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-white" />
                    ) : (
                      <Play className="h-3.5 w-3.5 translate-x-[1px] fill-white" />
                    )}
                  </button>
                  <span className="w-10 shrink-0 font-mono text-[11px] tabular-nums text-[#64748B]">
                    {formatDuration(currentTime)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(rawDurationSec, 1)}
                    step={0.1}
                    value={Math.min(currentTime, Math.max(rawDurationSec, 1))}
                    onChange={(e) => handleSeek(Number(e.target.value))}
                    aria-label="Seek synchronized video timeline"
                    className="w-full accent-[#2563EB]"
                  />
                  <span className="w-10 shrink-0 text-right font-mono text-[11px] tabular-nums text-[#64748B]">
                    {formatDuration(rawDurationSec)}
                  </span>
                </div>
              )}

              {/* Split wipe hint */}
              {compareMode === 'split' && (
                <p className="mt-2 text-center text-[11px] text-[#64748B]">
                  Drag the divider handle left or right to compare Original vs {FILTER_PRESETS[activeFilter].label}
                </p>
              )}

              <div className={`mx-auto mt-3 flex items-center justify-between text-xs text-[#64748B] ${compareMode === 'sideBySide' ? 'max-w-[520px]' : 'max-w-[360px]'}`}>
                <span className="flex items-center gap-1.5">
                  {mediaType === 'reel' ? <Film className="h-3.5 w-3.5" /> : <ImageIcon className="h-3.5 w-3.5" />}
                  {mediaType === 'reel'
                    ? `Duration: ${effectiveDuration}s (target 15–45s)`
                    : 'Image post'}
                </span>
                <button
                  type="button"
                  onClick={handleRetake}
                  className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retake
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Editor & Publish Controls */}
        <div className="space-y-6 lg:col-span-6">
          {/* Post Format & Aspect */}
          <section className="vr-shadow rounded-2xl border border-[#E2E8F0] bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0F172A]">Edit & Formatting</h2>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={loadDraftMeta}
                  className="text-[#64748B] hover:text-[#0F172A]"
                >
                  Load draft
                </button>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <button
                  type="button"
                  onClick={saveDraftMeta}
                  className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline"
                >
                  <Save className="h-3 w-3" />
                  Save draft
                </button>
              </div>
            </div>

            {/* Crop Aspect Ratio */}
            <div className="mt-4">
              <span className="text-xs font-medium text-[#64748B]">Crop Aspect Ratio</span>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {(['9:16', '4:5', '1:1'] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspectRatio(ratio)}
                    className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
 aspectRatio === ratio
 ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
 : 'border-[#E2E8F0] text-[#64748B] hover:bg-[#F1F5F9]'
 }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive Visual Filter Preview Tiles */}
            <div className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Visual Filter
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-[#64748B]">
                    {hoveredFilter
                      ? `Previewing ${FILTER_PRESETS[hoveredFilter].label}`
                      : FILTER_PRESETS[filterPreset].description}
                  </span>
                  {filterPreset !== 'natural' && (
                    <button
                      type="button"
                      onClick={() => setFilterPreset('natural')}
                      className="font-semibold text-[#2563EB] hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div
                className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
                onMouseLeave={() => setHoveredFilter(null)}
              >
                {(Object.keys(FILTER_PRESETS) as FilterPreset[]).map((key) => {
                  const preset = FILTER_PRESETS[key];
                  const isSelected = filterPreset === key;
                  const thumbSrc =
                    mediaType === 'reel'
                      ? filterThumbUrl || ASSET_IMAGES.creatorStudio
                      : previewUrl || ASSET_IMAGES.creatorStudio;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilterPreset(key)}
                      onMouseEnter={() => setHoveredFilter(key)}
                      onFocus={() => setHoveredFilter(key)}
                      onBlur={() => setHoveredFilter(null)}
                      aria-pressed={isSelected}
                      aria-label={`${preset.label} filter: ${preset.description}`}
                      className={`group relative overflow-hidden rounded-xl border text-left transition-all ${
 isSelected
 ? 'border-[#2563EB] ring-2 ring-[#2563EB]/25'
 : 'border-[#E2E8F0] hover:border-[#10B981]/60'
 }`}
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F8FAFC]">
                        <img
                          src={thumbSrc}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                          style={{ filter: preset.cssFilter }}
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-2 pb-1.5 pt-4">
                          <span className="block truncate text-[11px] font-semibold text-white">
                            {preset.label}
                          </span>
                        </div>
                        {isSelected && (
                          <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#2563EB] text-white shadow-sm">
                            <Check className="h-3 w-3 stroke-[3]" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
              {previewUrl && (
                <p className="mt-2 text-[11px] text-[#64748B]">
                  Hover any tile to live-preview · Click to apply · Switch to Split or Side-by-Side above to compare against original
                </p>
              )}
            </div>

            {/* Video-only controls: speed, trim, volume */}
            {mediaType === 'reel' && (
              <div className="mt-5 space-y-4 border-t border-[#E2E8F0] pt-5">
                <div>
                  <span className="text-xs font-medium text-[#64748B]">Playback Speed</span>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {[0.5, 1, 1.5, 2].map((speed) => (
                      <button
                        key={speed}
                        type="button"
                        onClick={() => setPlaybackSpeed(speed)}
                        className={`min-h-[38px] rounded-xl border font-mono text-xs font-semibold tabular-nums transition-colors ${
 playbackSpeed === speed
 ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
 : 'border-[#E2E8F0] text-[#64748B] hover:bg-[#F1F5F9]'
 }`}
                      >
                        {speed}x
                      </button>
                    ))}
                  </div>
                </div>

                {rawDurationSec > 0 && (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                      <span className="flex items-center gap-1.5 font-medium">
                        <Scissors className="h-3.5 w-3.5" />
                        Trim Clip
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatDuration(trimStart)} – {formatDuration(trimEnd)} ({effectiveDuration}s)
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <label className="text-[11px] text-[#64748B]">
                        Start ({trimStart}s)
                        <input
                          type="range"
                          min={0}
                          max={Math.max(0, trimEnd - 1)}
                          value={trimStart}
                          onChange={(e) => setTrimStart(Number(e.target.value))}
                          className="mt-1 w-full accent-[#2563EB]"
                        />
                      </label>
                      <label className="text-[11px] text-[#64748B]">
                        End ({trimEnd}s)
                        <input
                          type="range"
                          min={Math.min(rawDurationSec, trimStart + 1)}
                          max={Math.max(rawDurationSec, 1)}
                          value={trimEnd}
                          onChange={(e) => setTrimEnd(Number(e.target.value))}
                          className="mt-1 w-full accent-[#2563EB]"
                        />
                      </label>
                    </div>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between text-xs text-[#64748B]">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Volume2 className="h-3.5 w-3.5" />
                      Audio Volume
                    </span>
                    <span className="font-mono tabular-nums">{Math.round(volume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="mt-2 w-full accent-[#2563EB]"
                  />
                </div>
              </div>
            )}

            {/* Post Heading / Title (displayed cleanly below media) */}
            <div className="mt-5">
              <label
                htmlFor="overlay-text"
                className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]"
              >
                <Type className="h-3.5 w-3.5" />
                Post Heading / Title (optional)
              </label>
              <input
                id="overlay-text"
                type="text"
                maxLength={120}
                value={overlayText}
                onChange={(e) => setOverlayText(e.target.value)}
                placeholder="Shown cleanly below your uploaded photo or video"
                className="vr-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
              />
            </div>
          </section>

          {/* Caption & Publish */}
          <section className="vr-shadow rounded-2xl border border-[#E2E8F0] bg-white p-5">
            <label htmlFor="post-caption" className="block text-sm font-bold text-[#0F172A]">
              Caption & Hashtags
            </label>
            <textarea
              id="post-caption"
              rows={3}
              maxLength={500}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write a story, credit original audio, and add #hashtags..."
              className="vr-input mt-2 w-full px-3.5 py-2.5 text-sm"
            />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[#64748B]">
              <span className="break-words text-[#2563EB]">{extractHashtags(caption).join(' ') || 'Use #tags for discovery'}</span>
              <span className="shrink-0 font-mono tabular-nums">{caption.length}/500</span>
            </div>

            {mediaType === 'reel' && previewUrl && !isDurationValid && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#D4AF37]/55 bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Reels must be between {MIN_REEL_SEC} and {MAX_REEL_SEC} seconds long (currently {effectiveDuration}s). Record longer or trim to fit.
                </span>
              </div>
            )}

            {uploading && (
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
                  <span>
                    {uploadStage === 'preparing'
                      ? 'Preparing upload...'
                      : uploadStage === 'verifying'
                      ? 'Verifying cloud upload...'
                      : uploadStage === 'processing'
                      ? 'Publishing post...'
                      : 'Uploading directly to cloud...'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums">{uploadProgress}%</span>
                    <button
                      type="button"
                      onClick={() => uploadAbortRef.current?.abort()}
                      className="font-semibold text-[#DC2626] hover:underline"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#064E3B] to-[#2563EB] transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {uploadError && (
              <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-[#C94A4A]/10 px-3.5 py-2.5 text-xs text-[#DC2626]">
                <span>{uploadError}</span>
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  className="inline-flex shrink-0 items-center gap-1 font-semibold underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </button>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
              <span className="text-xs font-semibold text-[#0F172A]">Visibility</span>
              <div className="inline-flex flex-wrap gap-1">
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
                      onClick={() => setVisibility(opt.value)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-white text-[#0F172A] shadow-xs'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      <Icon className="h-3 w-3" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-xs text-[#64748B]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#059669]" />
                {visibility === 'public'
                  ? 'Publishes immediately to global feed'
                  : visibility === 'followers'
                  ? 'Visible to your followers'
                  : 'Only visible to you'}
              </span>

              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={async () => {
                    if (!profile) {
                      onOpenAuth();
                      return;
                    }
                    setSavingDraft(true);
                    try {
                      await saveDraft(profile.uid, {
                        mediaType,
                        caption,
                        hashtags: extractHashtags(caption),
                        visibility,
                        filterPreset,
                      });
                      showToast('Saved to drafts', 'success', 'Resume anytime in Drafts & Scheduler.');
                    } catch {
                      showToast('Could not save draft', 'error');
                    } finally {
                      setSavingDraft(false);
                    }
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-4 text-xs font-semibold text-[#064E3B] hover:bg-[#F1F5F9]"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingDraft ? 'Saving...' : 'Save Draft'}
                </button>
                <button
                  type="button"
                  onClick={() => setDraftsOpen(true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 text-xs font-semibold text-[#064E3B] hover:bg-[#F1F5F9]"
                >
                  Drafts & Schedule
                </button>
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  disabled={uploading || !selectedFile || !isDurationValid}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#064E3B] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#064E3B] disabled:opacity-50 sm:flex-none"
                >
                  <Send className="h-4 w-4" />
                  {uploading ? 'Publishing...' : mediaType === 'reel' ? 'Publish Reel' : 'Publish Photo'}
                </button>
              </div>
            </div>
          </section>

          <AiCreatorAssistant
            mediaType={mediaType === 'reel' ? 'reel' : 'photo'}
            currentCaption={caption}
            onApplyCaption={(text) => setCaption(text)}
            onApplyHashtags={(tags) => {
              const formatted = tags.map((t) => `#${t}`).join(' ');
              setCaption((prev) => `${prev.trim()} ${formatted}`.trim());
            }}
          />
        </div>
      </div>

      <DraftsSchedulerPanel
        open={draftsOpen}
        onClose={() => setDraftsOpen(false)}
        onResumeDraft={(draft) => {
          setCaption(draft.caption || '');
          setVisibility(draft.visibility || 'public');
          showToast('Draft loaded', 'success');
        }}
      />
    </div>
  );
}
