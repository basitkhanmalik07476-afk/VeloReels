import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AtSign,
  Calendar,
  Camera,
  Check,
  Image as ImageIcon,
  Loader2,
  Lock,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  changeOwnUsername,
  checkUsernameAvailability,
  updateOwnProfile,
  UsernameChangeError,
} from '../lib/db.ts';
import {
  cleanupUnusedUpload,
  formatBytes,
  uploadProfileImage,
  validateProfileImageFile,
  type ProfileImageKind,
} from '../lib/upload.ts';
import {
  fetchServerTimeMs,
  formatDaysLabel,
  formatEligibleDate,
  getUsernameCooldownStatus,
  validateUsernameInput,
} from '../lib/username.ts';
import type { PublicProfile } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { CameraCaptureModal, ImageCropModal } from './ImageCropModal.tsx';
import {
  ConfirmUsernameModal,
  UsernameCooldownModal,
  UsernameSuccessModal,
} from './UsernameDialogs.tsx';

type PendingImageState =
  | { mode: 'unchanged' }
  | { mode: 'replace'; blob: Blob; previewUrl: string }
  | { mode: 'remove' };

interface ProfileEditorModalProps {
  profile: PublicProfile;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

/**
 * Full-featured monochrome profile editor with real image selection, camera capture,
 * 1:1 / 16:9 crop & zoom, pending changes preview, real XHR upload progress,
 * safe rollback cleanup, and unsaved-changes confirmation.
 */
export function ProfileEditorModal({ profile, onClose, onSaved }: ProfileEditorModalProps) {
  // Form text state prefilled from current saved profile
  const [displayName, setDisplayName] = useState(profile.displayName || '');
  const [usernameInput, setUsernameInput] = useState(profile.username || '');
  const [bio, setBio] = useState(profile.bio || '');
  const [isPrivate, setIsPrivate] = useState(Boolean(profile.isPrivate));

  // Server-synced clock for 30-day username cooldown (never relies only on device clock)
  const [serverNowMs, setServerNowMs] = useState<number>(() => Date.now());
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [usernameAvailable, setUsernameAvailable] = useState<boolean | null>(null);
  const [usernameError, setUsernameError] = useState<string | null>(null);

  // Username flow popups
  const [confirmUsernameOpen, setConfirmUsernameOpen] = useState(false);
  const [usernameSuccessInfo, setUsernameSuccessInfo] = useState<{
    username: string;
    nextDate: Date;
  } | null>(null);
  const [cooldownAlertInfo, setCooldownAlertInfo] = useState<{
    currentUsername: string;
    remainingDays: number;
    nextDate: Date | null;
  } | null>(null);

  // Pending image edits (never touch public profile until Save succeeds)
  const [pendingAvatar, setPendingAvatar] = useState<PendingImageState>({ mode: 'unchanged' });
  const [pendingCover, setPendingCover] = useState<PendingImageState>({ mode: 'unchanged' });

  // Active crop / camera dialogs
  const [cropState, setCropState] = useState<{ src: string; kind: ProfileImageKind; isObjectUrl: boolean } | null>(null);
  const [cameraKind, setCameraKind] = useState<ProfileImageKind | null>(null);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);

  // Validation, upload progress & error state
  const [formError, setFormError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Refs for file pickers and object-URL cleanup
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const createdUrlsRef = useRef<Set<string>>(new Set());

  const trackUrl = (url: string) => {
    createdUrlsRef.current.add(url);
    return url;
  };

  const revokeUrl = (url: string) => {
    if (createdUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      createdUrlsRef.current.delete(url);
    }
  };

  useEffect(() => {
    const urls = createdUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  // Sync authoritative server timestamp when editor opens
  useEffect(() => {
    let active = true;
    void fetchServerTimeMs().then(({ serverNowMs: now }) => {
      if (active) setServerNowMs(now);
    });
    return () => {
      active = false;
    };
  }, [profile.uid, profile.usernameChangedAt, profile.usernameNextChangeAt]);

  const cooldownStatus = useMemo(
    () => getUsernameCooldownStatus(profile, serverNowMs),
    [profile, serverNowMs]
  );

  const normalizedUsernameInput = useMemo(
    () => usernameInput.trim().replace(/^@+/, '').toLowerCase(),
    [usernameInput]
  );

  const usernameChanged = useMemo(
    () => cooldownStatus.eligible && normalizedUsernameInput !== (profile.username || '').toLowerCase(),
    [cooldownStatus.eligible, normalizedUsernameInput, profile.username]
  );

  // Debounced live format + uniqueness validation for eligible username edits
  useEffect(() => {
    if (!cooldownStatus.eligible) {
      setUsernameChecking(false);
      setUsernameError(null);
      setUsernameAvailable(null);
      return;
    }
    const raw = usernameInput.trim().replace(/^@+/, '');
    if (!raw || raw.toLowerCase() === (profile.username || '').toLowerCase()) {
      setUsernameChecking(false);
      setUsernameError(null);
      setUsernameAvailable(null);
      return;
    }

    const local = validateUsernameInput(raw);
    if (!local.valid) {
      setUsernameChecking(false);
      setUsernameError(local.error || 'Invalid username.');
      setUsernameAvailable(false);
      return;
    }

    let cancelled = false;
    setUsernameChecking(true);
    setUsernameError(null);
    const timer = window.setTimeout(async () => {
      const res = await checkUsernameAvailability(raw, profile.username);
      if (cancelled) return;
      setUsernameChecking(false);
      if (res.valid && res.available) {
        setUsernameAvailable(true);
        setUsernameError(null);
      } else {
        setUsernameAvailable(false);
        setUsernameError(res.error || 'Username is not available.');
      }
    }, 340);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cooldownStatus.eligible, usernameInput, profile.username]);

  // Compute live preview URLs
  const previewAvatarUrl = useMemo(() => {
    if (pendingAvatar.mode === 'replace') return pendingAvatar.previewUrl;
    if (pendingAvatar.mode === 'remove') return '';
    return profile.avatarUrl || '';
  }, [pendingAvatar, profile.avatarUrl]);

  const previewCoverUrl = useMemo(() => {
    if (pendingCover.mode === 'replace') return pendingCover.previewUrl;
    if (pendingCover.mode === 'remove') return '';
    return profile.coverUrl || '';
  }, [pendingCover, profile.coverUrl]);

  // Detect any unsaved changes across images, username, and profile fields
  const hasChanges = useMemo(() => {
    return (
      displayName !== (profile.displayName || '') ||
      usernameChanged ||
      bio !== (profile.bio || '') ||
      isPrivate !== Boolean(profile.isPrivate) ||
      pendingAvatar.mode !== 'unchanged' ||
      pendingCover.mode !== 'unchanged'
    );
  }, [displayName, usernameChanged, bio, isPrivate, pendingAvatar, pendingCover, profile]);

  const requestClose = () => {
    if (saving) return;
    if (hasChanges) {
      setShowDiscardDialog(true);
    } else {
      onClose();
    }
  };

  // Handle Escape key cleanly
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirmUsernameOpen) {
        if (!saving) setConfirmUsernameOpen(false);
      } else if (cooldownAlertInfo) {
        setCooldownAlertInfo(null);
      } else if (usernameSuccessInfo) {
        setUsernameSuccessInfo(null);
        void onSaved().then(onClose);
      } else if (showDiscardDialog) {
        setShowDiscardDialog(false);
      } else if (cropState) {
        if (cropState.isObjectUrl) revokeUrl(cropState.src);
        setCropState(null);
      } else if (cameraKind) {
        setCameraKind(null);
      } else if (!saving) {
        if (hasChanges) setShowDiscardDialog(true);
        else onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    confirmUsernameOpen,
    cooldownAlertInfo,
    usernameSuccessInfo,
    showDiscardDialog,
    cropState,
    cameraKind,
    saving,
    hasChanges,
    onClose,
    onSaved,
  ]);

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>, kind: ProfileImageKind) => {
    const file = e.target.files?.[0];
    // Reset input value so re-selecting the same file still fires onChange
    e.target.value = '';
    if (!file) return;

    setFormError(null);
    const err = validateProfileImageFile(file);
    if (err) {
      setFormError(err);
      return;
    }

    const objectUrl = trackUrl(URL.createObjectURL(file));
    setCropState({ src: objectUrl, kind, isObjectUrl: true });
  };

  const handleCropCancel = () => {
    if (cropState?.isObjectUrl) revokeUrl(cropState.src);
    setCropState(null);
  };

  const handleCropConfirm = (blob: Blob, previewUrl: string) => {
    if (!cropState) return;
    const kind = cropState.kind;
    if (cropState.isObjectUrl) revokeUrl(cropState.src);
    trackUrl(previewUrl);

    if (kind === 'avatar') {
      if (pendingAvatar.mode === 'replace') revokeUrl(pendingAvatar.previewUrl);
      setPendingAvatar({ mode: 'replace', blob, previewUrl });
    } else {
      if (pendingCover.mode === 'replace') revokeUrl(pendingCover.previewUrl);
      setPendingCover({ mode: 'replace', blob, previewUrl });
    }
    setCropState(null);
    setFormError(null);
  };

  const handleCameraCaptured = (dataUrl: string) => {
    if (!cameraKind) return;
    const kind = cameraKind;
    setCameraKind(null);
    setFormError(null);
    setCropState({ src: dataUrl, kind, isObjectUrl: false });
  };

  const handleRemoveImage = (kind: ProfileImageKind) => {
    setFormError(null);
    if (kind === 'avatar') {
      if (pendingAvatar.mode === 'replace') revokeUrl(pendingAvatar.previewUrl);
      if (profile.avatarUrl) {
        setPendingAvatar({ mode: 'remove' });
      } else {
        setPendingAvatar({ mode: 'unchanged' });
      }
    } else {
      if (pendingCover.mode === 'replace') revokeUrl(pendingCover.previewUrl);
      if (profile.coverUrl) {
        setPendingCover({ mode: 'remove' });
      } else {
        setPendingCover({ mode: 'unchanged' });
      }
    }
  };

  const handleRevertImage = (kind: ProfileImageKind) => {
    if (kind === 'avatar') {
      if (pendingAvatar.mode === 'replace') revokeUrl(pendingAvatar.previewUrl);
      setPendingAvatar({ mode: 'unchanged' });
    } else {
      if (pendingCover.mode === 'replace') revokeUrl(pendingCover.previewUrl);
      setPendingCover({ mode: 'unchanged' });
    }
  };

  const openCooldownPopup = () => {
    setCooldownAlertInfo({
      currentUsername: profile.username,
      remainingDays: cooldownStatus.remainingDays,
      nextDate: cooldownStatus.nextEligibleDate,
    });
  };

  const executeSave = async (includeUsernameChange: boolean) => {
    setFormError(null);
    setNameError(null);
    setUsernameError(null);

    const trimmedName = displayName.trim();
    const trimmedBio = bio.trim();

    setSaving(true);
    setUploadProgress(0);
    setUploadStatus(null);

    const newlyUploadedFilenames: string[] = [];
    const totalUploads =
      (pendingAvatar.mode === 'replace' ? 1 : 0) +
      (pendingCover.mode === 'replace' ? 1 : 0);
    let completedUploads = 0;

    try {
      let finalAvatarUrl = profile.avatarUrl || '';
      let finalCoverUrl = profile.coverUrl || '';

      if (pendingAvatar.mode === 'remove') {
        finalAvatarUrl = '';
      } else if (pendingAvatar.mode === 'replace') {
        setUploadStatus('Uploading profile photo...');
        const res = await uploadProfileImage(pendingAvatar.blob, 'avatar', (pct) => {
          const overall = Math.round(((completedUploads + pct / 100) / Math.max(totalUploads, 1)) * 85);
          setUploadProgress(overall);
        });
        finalAvatarUrl = res.mediaUrl;
        if (!res.duplicate && res.filename) {
          newlyUploadedFilenames.push(res.filename);
        }
        completedUploads += 1;
      }

      if (pendingCover.mode === 'remove') {
        finalCoverUrl = '';
      } else if (pendingCover.mode === 'replace') {
        setUploadStatus('Uploading cover image...');
        const res = await uploadProfileImage(pendingCover.blob, 'cover', (pct) => {
          const overall = Math.round(((completedUploads + pct / 100) / Math.max(totalUploads, 1)) * 85);
          setUploadProgress(overall);
        });
        finalCoverUrl = res.mediaUrl;
        if (!res.duplicate && res.filename) {
          newlyUploadedFilenames.push(res.filename);
        }
        completedUploads += 1;
      }

      setUploadStatus(includeUsernameChange ? 'Updating username & profile...' : 'Saving profile...');
      setUploadProgress(92);

      if (includeUsernameChange) {
        const result = await changeOwnUsername(profile.uid, usernameInput, {
          displayName: trimmedName,
          bio: trimmedBio,
          avatarUrl: finalAvatarUrl,
          coverUrl: finalCoverUrl,
          isPrivate,
        });
        setUploadProgress(100);
        setConfirmUsernameOpen(false);
        setUsernameSuccessInfo({
          username: result.username,
          nextDate: new Date(result.nextChangeAtMs),
        });
        return;
      }

      // Standard profile metadata update (does NOT start or affect username cooldown)
      await updateOwnProfile(profile.uid, {
        displayName: trimmedName,
        bio: trimmedBio,
        avatarUrl: finalAvatarUrl,
        coverUrl: finalCoverUrl,
        isPrivate,
      });

      setUploadProgress(100);
      await onSaved();
      onClose();
    } catch (err) {
      // Safely clean up ONLY unused assets uploaded during this failed attempt
      await Promise.all(newlyUploadedFilenames.map((fn) => cleanupUnusedUpload(fn)));
      setConfirmUsernameOpen(false);

      if (err instanceof UsernameChangeError && err.code === 'COOLDOWN_ACTIVE') {
        setCooldownAlertInfo({
          currentUsername: err.currentUsername || profile.username,
          remainingDays: err.remainingDays || cooldownStatus.remainingDays || 30,
          nextDate: err.nextEligibleDate || cooldownStatus.nextEligibleDate,
        });
        setUploadStatus(null);
        setUploadProgress(0);
        return;
      }

      if (
        err instanceof UsernameChangeError &&
        (err.code === 'USERNAME_TAKEN' || err.code === 'INVALID' || err.code === 'RESERVED')
      ) {
        setUsernameError(err.message);
        setUsernameAvailable(false);
        setUploadStatus(null);
        setUploadProgress(0);
        return;
      }

      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not save your profile changes. Please try again.';
      setFormError(msg);
      setUploadStatus(null);
      setUploadProgress(0);
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    setFormError(null);
    setNameError(null);
    setUsernameError(null);

    const trimmedName = displayName.trim();
    const trimmedBio = bio.trim();

    if (!trimmedName) {
      setNameError('Display name is required.');
      return;
    }
    if (trimmedName.length > 60) {
      setNameError('Display name must be 60 characters or fewer.');
      return;
    }
    if (trimmedBio.length > 240) {
      setFormError('Bio must be 240 characters or fewer.');
      return;
    }

    // Check if user attempted to modify username while eligible -> validate & confirm first
    if (usernameChanged) {
      const { serverNowMs: latestNow } = await fetchServerTimeMs();
      setServerNowMs(latestNow);
      const latestCooldown = getUsernameCooldownStatus(profile, latestNow);
      if (!latestCooldown.eligible) {
        setCooldownAlertInfo({
          currentUsername: profile.username,
          remainingDays: latestCooldown.remainingDays,
          nextDate: latestCooldown.nextEligibleDate,
        });
        return;
      }

      const local = validateUsernameInput(usernameInput);
      if (!local.valid) {
        setUsernameError(local.error || 'Please enter a valid username.');
        setUsernameAvailable(false);
        return;
      }

      setUsernameChecking(true);
      const availability = await checkUsernameAvailability(usernameInput, profile.username);
      setUsernameChecking(false);
      if (!availability.valid || !availability.available) {
        setUsernameError(availability.error || 'This username is not available.');
        setUsernameAvailable(false);
        return;
      }

      setUsernameAvailable(true);
      setConfirmUsernameOpen(true);
      return;
    }

    await executeSave(false);
  };

  const hasVisibleAvatar = Boolean(previewAvatarUrl);
  const hasVisibleCover = Boolean(previewCoverUrl);

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-stretch justify-center bg-[#0B1A16]/70 backdrop-blur-sm sm:items-center sm:p-4"
        onClick={requestClose}
        role="dialog"
        aria-modal="true"
        aria-label="Edit profile"
      >
        <div
          className="animate-view-in flex h-full w-full flex-col bg-white text-[#17251F] shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-xl sm:overflow-hidden sm:rounded-2xl sm:border sm:border-[#DCE5DF]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Sticky Top Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-[#DCE5DF] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-semibold tracking-tight text-[#123C32]">
                Edit Profile
              </h2>
              {hasChanges && (
                <span className="rounded-md border border-[#D6B76A]/50 bg-[#F5F0E4] px-2 py-0.5 text-[11px] font-medium text-[#9A782C]">
                  Unsaved
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={saving}
              aria-label="Close edit profile"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#DCE5DF] text-[#68756E] transition-colors hover:bg-[#EEF2EF] hover:text-[#123C32] disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
            {/* Hidden File Inputs (JPG, PNG, WebP) */}
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => handleFileSelected(e, 'avatar')}
            />
            <input
              ref={coverInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => handleFileSelected(e, 'cover')}
            />

            {/* Cover Image Section (16:9) */}
            <section>
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#68756E]">Cover Image (16:9)</label>
                {pendingCover.mode !== 'unchanged' && (
                  <button
                    type="button"
                    onClick={() => handleRevertImage('cover')}
                    disabled={saving}
                    className="text-xs font-medium text-[#9A782C] hover:underline disabled:opacity-40"
                  >
                    {pendingCover.mode === 'replace'
                      ? `Pending (${formatBytes(pendingCover.blob.size)}) · Undo`
                      : 'Pending removal · Undo'}
                  </button>
                )}
              </div>

              <div className="relative mt-2 aspect-video w-full overflow-hidden rounded-xl border border-[#DCE5DF] bg-[#EAF2ED]">
                {hasVisibleCover ? (
                  <>
                    <img
                      src={previewCoverUrl}
                      alt="Cover preview"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-black/15" />
                  </>
                ) : (
                  <div className="cover-diagonal-pattern flex h-full w-full flex-col items-center justify-center px-4 text-center">
                    <ImageIcon className="h-5 w-5 text-[#123C32]/60" />
                    <p className="mt-1.5 text-xs text-[#68756E]">
                      Default emerald geometric cover
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => coverInputRef.current?.click()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#1769E8]/30 bg-[#EAF1FF] px-3.5 text-xs font-semibold text-[#1769E8] transition-colors hover:bg-[#DDE9FF] disabled:opacity-40"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {hasVisibleCover ? 'Change Cover' : 'Upload Cover'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setCameraKind('cover')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-transparent px-3.5 text-xs font-medium text-[#68756E] transition-colors hover:border-[#26845F]/40 hover:text-[#123C32] disabled:opacity-40"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Take Photo
                </button>
                {hasVisibleCover && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleRemoveImage('cover')}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-transparent px-3.5 text-xs font-medium text-[#C94A4A] transition-colors hover:border-[#C94A4A]/50 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Cover
                  </button>
                )}
              </div>
            </section>

            {/* Profile Photo Section (1:1 Square -> Circular Display) */}
            <section className="mt-6 border-t border-[#DCE5DF] pt-6">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#68756E]">Profile Photo (1:1)</label>
                {pendingAvatar.mode !== 'unchanged' && (
                  <button
                    type="button"
                    onClick={() => handleRevertImage('avatar')}
                    disabled={saving}
                    className="text-xs font-medium text-[#9A782C] hover:underline disabled:opacity-40"
                  >
                    {pendingAvatar.mode === 'replace'
                      ? `Pending (${formatBytes(pendingAvatar.blob.size)}) · Undo`
                      : 'Pending removal · Undo'}
                  </button>
                )}
              </div>

              <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="shrink-0">
                  <Avatar
                    src={previewAvatarUrl}
                    name={displayName || profile.displayName}
                    size="xl"
                    className="h-20 w-20 ring-2 ring-[#D6B76A]/45"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => avatarInputRef.current?.click()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#1769E8]/30 bg-[#EAF1FF] px-3.5 text-xs font-semibold text-[#1769E8] transition-colors hover:bg-[#DDE9FF] disabled:opacity-40"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {hasVisibleAvatar ? 'Change Photo' : 'Upload Photo'}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setCameraKind('avatar')}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-transparent px-3.5 text-xs font-medium text-[#68756E] transition-colors hover:border-[#26845F]/40 hover:text-[#123C32] disabled:opacity-40"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Take Photo
                    </button>
                    {hasVisibleAvatar && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleRemoveImage('avatar')}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-transparent px-3.5 text-xs font-medium text-[#C94A4A] transition-colors hover:border-[#C94A4A]/50 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove Photo
                      </button>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-[#84928B]">
                    JPG, PNG, or WebP · Max 10 MB · Cropped & optimized automatically.
                  </p>
                </div>
              </div>
            </section>

            {/* Profile Information Form */}
            <section className="mt-6 space-y-4 border-t border-[#DCE5DF] pt-6">
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="profile-edit-display-name"
                    className="text-xs font-medium text-[#68756E]"
                  >
                    Display Name
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-[#84928B]">
                    {displayName.length}/60
                  </span>
                </div>
                <input
                  id="profile-edit-display-name"
                  type="text"
                  maxLength={60}
                  disabled={saving}
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  placeholder="Your display name"
                  className="mt-1.5 w-full rounded-lg border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2.5 text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none disabled:opacity-50"
                />
                {nameError && (
                  <p className="mt-1.5 text-xs text-[#C94A4A]">{nameError}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="profile-edit-username"
                    className="text-xs font-medium text-[#68756E]"
                  >
                    Username
                  </label>
                  {cooldownStatus.eligible ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#26845F]">
                      Eligible to change
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9A782C]">
                      <Lock className="h-3 w-3" />
                      {formatDaysLabel(cooldownStatus.remainingDays)} left
                    </span>
                  )}
                </div>

                {cooldownStatus.eligible ? (
                  <>
                    <div className="relative mt-1.5 flex items-center">
                      <AtSign className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#84928B]" />
                      <input
                        id="profile-edit-username"
                        type="text"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        maxLength={24}
                        disabled={saving}
                        value={usernameInput}
                        onChange={(e) => {
                          setUsernameInput(e.target.value);
                          setUsernameError(null);
                        }}
                        placeholder="your_username"
                        className="w-full rounded-lg border border-[#DCE5DF] bg-[#F5F7F5] py-2.5 pl-9 pr-10 font-mono text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none disabled:opacity-50"
                      />
                      {usernameChecking && (
                        <Loader2 className="absolute right-3 h-4 w-4 animate-spin text-[#1769E8]" />
                      )}
                      {!usernameChecking && usernameChanged && usernameAvailable && (
                        <Check className="absolute right-3 h-4 w-4 text-[#26845F]" />
                      )}
                    </div>

                    {usernameError ? (
                      <p className="mt-1.5 text-xs text-[#C94A4A]">{usernameError}</p>
                    ) : usernameChanged && usernameAvailable ? (
                      <p className="mt-1.5 text-xs text-[#26845F]">
                        @{normalizedUsernameInput} is available.
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs text-[#84928B]">
                        You can change your username once every 30 days.
                      </p>
                    )}
                  </>
                ) : (
                  <div className="mt-1.5 space-y-2">
                    <button
                      type="button"
                      onClick={openCooldownPopup}
                      className="flex w-full items-center justify-between rounded-lg border border-[#DCE5DF] bg-[#FAF9F5] px-3.5 py-2.5 text-left text-sm text-[#68756E] transition-colors hover:border-[#D6B76A]/60"
                    >
                      <span className="font-mono">@{profile.username}</span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-[#9A782C]">
                        <Lock className="h-3 w-3" />
                        Locked · Details
                      </span>
                    </button>
                    <p className="flex items-center gap-1.5 text-xs text-[#68756E]">
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-[#9A782C]" />
                      <span>
                        You can change your username again in{' '}
                        <span className="font-semibold text-[#123C32]">
                          {formatDaysLabel(cooldownStatus.remainingDays)}
                        </span>
                        {cooldownStatus.nextEligibleDate
                          ? ` (${formatEligibleDate(cooldownStatus.nextEligibleDate)}).`
                          : '.'}
                      </span>
                    </p>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="profile-edit-bio"
                    className="text-xs font-medium text-[#68756E]"
                  >
                    Bio
                  </label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
 bio.length >= 225 ? 'text-[#9A782C]' : 'text-[#84928B]'
 }`}
                  >
                    {bio.length}/240
                  </span>
                </div>
                <textarea
                  id="profile-edit-bio"
                  rows={3}
                  maxLength={240}
                  disabled={saving}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Tell viewers what you create..."
                  className="mt-1.5 w-full resize-none rounded-lg border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2.5 text-sm leading-relaxed text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none disabled:opacity-50"
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-[#DCE5DF] bg-[#FAF9F5] px-4 py-3.5">
                <div>
                  <p className="text-sm font-semibold text-[#123C32]">Private account</p>
                  <p className="mt-0.5 text-xs text-[#68756E]">
                    Hide your posts and collections from public discovery.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isPrivate}
                  disabled={saving}
                  onClick={() => setIsPrivate((v) => !v)}
                  className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
 isPrivate
 ? 'border-[#26845F] bg-[#26845F]'
 : 'border-[#C3D4CA] bg-[#DCE5DF]'
 }`}
                >
                  <span
                    className={`block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
 isPrivate ? 'translate-x-5' : 'translate-x-0.5'
 }`}
                  />
                </button>
              </div>
            </section>

            {/* Real Upload / Save Progress */}
            {saving && (
              <div className="mt-5 rounded-lg border border-[#DCE5DF] bg-[#FAF9F5] p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#123C32]">{uploadStatus || 'Saving changes...'}</span>
                  <span className="font-mono tabular-nums text-[#68756E]">{uploadProgress}%</span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#DCE5DF]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#26845F] to-[#1769E8] transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Inline Error Banner with Preserved Draft */}
            {formError && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#C94A4A]/40 bg-[#C94A4A]/10 px-3.5 py-3 text-xs text-[#8C2F2F]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C94A4A]" />
                <div className="flex-1">
                  <p>{formError}</p>
                  <p className="mt-1 text-[#68756E]">
                    Your text and image previews are preserved — you can fix the issue or retry saving.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer Actions */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#DCE5DF] bg-[#FAF9F5] px-5 py-4 sm:px-6">
            <span className="hidden text-xs text-[#68756E] sm:inline">
              {hasChanges ? 'Changes apply after saving.' : 'No pending changes.'}
            </span>
            <div className="flex w-full items-center justify-end gap-2.5 sm:w-auto">
              <button
                type="button"
                disabled={saving}
                onClick={requestClose}
                className="min-h-[42px] flex-1 rounded-lg border border-[#DCE5DF] px-5 text-xs font-medium text-[#68756E] transition-colors hover:bg-[#EEF2EF] hover:text-[#123C32] disabled:opacity-40 sm:flex-none"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || !hasChanges}
                onClick={() => void handleSave()}
                className="min-h-[42px] flex-1 rounded-lg bg-[#123C32] px-6 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D] disabled:opacity-40 sm:flex-none"
              >
                {saving ? 'Saving...' : formError ? 'Retry Save' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Crop Editor */}
      {cropState && (
        <ImageCropModal
          imageSrc={cropState.src}
          kind={cropState.kind}
          onCancel={handleCropCancel}
          onConfirm={handleCropConfirm}
        />
      )}

      {/* In-app Camera Capture */}
      {cameraKind && (
        <CameraCaptureModal
          kind={cameraKind}
          onCancel={() => setCameraKind(null)}
          onCapture={handleCameraCaptured}
        />
      )}

      {/* Unsaved Changes Confirmation Dialog */}
      {showDiscardDialog && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0B1A16]/75 p-4 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="discard-dialog-title"
          aria-describedby="discard-dialog-desc"
          onClick={() => setShowDiscardDialog(false)}
        >
          <div
            className="animate-view-in w-full max-w-sm rounded-2xl border border-[#DCE5DF] bg-white p-6 text-[#17251F] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="discard-dialog-title" className="text-base font-semibold text-[#123C32]">
              Discard Changes?
            </h3>
            <p id="discard-dialog-desc" className="mt-2 text-sm leading-relaxed text-[#68756E]">
              You have unsaved changes. Are you sure you want to leave?
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowDiscardDialog(false)}
                className="min-h-[40px] rounded-lg border border-[#DCE5DF] px-4 text-xs font-medium text-[#17251F] transition-colors hover:bg-[#EEF2EF]"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDiscardDialog(false);
                  onClose();
                }}
                className="min-h-[40px] rounded-lg bg-[#C94A4A] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              >
                Discard Changes
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Username Change Confirmation Popup */}
      <ConfirmUsernameModal
        open={confirmUsernameOpen}
        newUsername={normalizedUsernameInput}
        confirming={saving}
        onCancel={() => setConfirmUsernameOpen(false)}
        onConfirm={() => void executeSave(true)}
      />

      {/* Username Updated Success Popup */}
      <UsernameSuccessModal
        open={Boolean(usernameSuccessInfo)}
        newUsername={usernameSuccessInfo?.username || ''}
        nextEligibleDate={usernameSuccessInfo?.nextDate || null}
        onDone={() => {
          setUsernameSuccessInfo(null);
          void onSaved().then(onClose);
        }}
      />

      {/* Early Username Change Attempt / Cooldown Details Popup */}
      <UsernameCooldownModal
        open={Boolean(cooldownAlertInfo)}
        currentUsername={cooldownAlertInfo?.currentUsername || profile.username}
        remainingDays={cooldownAlertInfo?.remainingDays || cooldownStatus.remainingDays}
        nextEligibleDate={cooldownAlertInfo?.nextDate || cooldownStatus.nextEligibleDate}
        onClose={() => setCooldownAlertInfo(null)}
      />
    </>
  );
}
