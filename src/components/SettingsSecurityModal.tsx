import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  Mail,
  Phone,
  Shield,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { sendEmailVerification } from 'firebase/auth';
import {
  exportUserPersonalData,
  getPrivacySettings,
  savePrivacySettings,
} from '../lib/expansionDb.ts';
import { DEFAULT_PRIVACY_SETTINGS, type PrivacySecuritySettings } from '../lib/expansionTypes.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { PWAInstallButton } from './PWAOverlays.tsx';

interface SettingsSecurityModalProps {
  open: boolean;
  onClose: () => void;
}

interface SessionVerificationInfo {
  emailVerified: boolean;
  phoneVerified: boolean;
  signInProvider: string;
  authTimeIso: string | null;
  expiresAtIso: string | null;
  smsProviderConfigured: boolean;
}

export function SettingsSecurityModal({ open, onClose }: SettingsSecurityModalProps) {
  const { profile, firebaseUser, logout, getIdToken } = useAuth();
  const { showToast } = useToast();
  const [settings, setSettings] = useState<PrivacySecuritySettings>(DEFAULT_PRIVACY_SETTINGS);
  const [hiddenWordInput, setHiddenWordInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sendingVerify, setSendingVerify] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sessionInfo, setSessionInfo] = useState<SessionVerificationInfo | null>(null);

  useEffect(() => {
    if (!open || !profile?.uid) return;
    getPrivacySettings(profile.uid).then(setSettings).catch(() => {});

    let active = true;
    void (async () => {
      try {
        const token = await getIdToken();
        if (!token) return;
        const res = await fetch('/api/security/session-info', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; session?: SessionVerificationInfo };
        if (active && data.ok && data.session) {
          setSessionInfo(data.session);
        }
      } catch {
        // non-fatal
      }
    })();
    return () => {
      active = false;
    };
  }, [open, profile?.uid, getIdToken]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !profile) return null;

  const isEmailVerified = sessionInfo?.emailVerified ?? Boolean(firebaseUser?.emailVerified);
  const isPhoneVerified = sessionInfo?.phoneVerified ?? Boolean(firebaseUser?.phoneNumber);

  const handleSendEmailVerification = async () => {
    if (!firebaseUser) return;
    setSendingVerify(true);
    try {
      await sendEmailVerification(firebaseUser);
      showToast('Verification email sent', 'success', 'Check your inbox and sign back in once verified.');
    } catch (err) {
      showToast(
        'Could not send email',
        'error',
        err instanceof Error ? err.message : 'Please try again later.'
      );
    } finally {
      setSendingVerify(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await savePrivacySettings(profile.uid, settings);
      showToast('Privacy & security saved', 'success');
    } catch (err) {
      showToast('Save failed', 'error', err instanceof Error ? err.message : 'Retry.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const data = await exportUserPersonalData(profile.uid);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `veloreels-data-${profile.username}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Data exported', 'success', 'Downloaded your personal JSON archive.');
    } catch {
      showToast('Export failed', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Security and Privacy Settings"
    >
      <div className="animate-sheet-up flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#E2E8F0] bg-white text-[#0F172A] shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#064E3B] px-6 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 text-[#D4AF37]" />
            <h2 className="font-display text-base font-semibold">Security, Privacy &amp; App</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-full bg-white/15 p-2 transition-colors hover:bg-white/25"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs sm:p-6">
          {/* Install VeloReels App (PWA) */}
          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2.5">
            <div className="flex items-center gap-2 font-semibold text-[#0F172A]">
              <Smartphone className="h-4 w-4 text-[#10B981]" />
              Install VeloReels App
            </div>
            <p className="text-[11px] leading-relaxed text-[#64748B]">
              Install VeloReels on Android, iPhone/iPad, or desktop for a standalone app experience.
            </p>
            <PWAInstallButton variant="card" />
          </div>

          {/* Real Backend Verification Status */}
          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
            <p className="font-semibold text-[#0F172A]">Account Verification Status</p>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-[#2563EB]" />
                <div className="min-w-0">
                  <p className="font-semibold text-[#0F172A]">Email Verification</p>
                  <p className="truncate text-[11px] text-[#64748B]">
                    {isEmailVerified ? 'Verified by identity provider' : 'Not yet verified'}
                  </p>
                </div>
              </div>
              {isEmailVerified ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#16A34A]/12 px-2.5 py-1 text-[10px] font-semibold text-[#15803D]">
                  <CheckCircle2 className="h-3 w-3" /> Verified
                </span>
              ) : (
                <button
                  type="button"
                  disabled={sendingVerify}
                  onClick={() => void handleSendEmailVerification()}
                  className="shrink-0 rounded-full bg-[#2563EB] px-3 py-1 text-[10px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                >
                  {sendingVerify ? 'Sending...' : 'Verify'}
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-[#064E3B]" />
                <div className="min-w-0">
                  <p className="font-semibold text-[#0F172A]">Phone OTP Verification</p>
                  <p className="text-[11px] text-[#64748B]">
                    {isPhoneVerified
                      ? 'Verified phone linked'
                      : sessionInfo?.smsProviderConfigured
                      ? 'SMS provider ready'
                      : 'Requires SMS provider setup on server'}
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                  isPhoneVerified
                    ? 'bg-[#16A34A]/12 text-[#15803D]'
                    : 'bg-[#F1F5F9] text-[#64748B]'
                }`}
              >
                {isPhoneVerified ? 'Verified' : 'Unavailable'}
              </span>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5">
              <div className="flex items-center gap-2 font-semibold text-[#064E3B]">
                <Lock className="h-3.5 w-3.5 text-[#10B981]" />
                Two-Factor Authentication (2FA)
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#64748B]">
                Protected by Google OAuth ({sessionInfo?.signInProvider || 'google.com'}). Enable 2-Step Verification in your Google Account security settings for authenticator/hardware key protection.
              </p>
            </div>
          </div>

          {/* Privacy Controls */}
          <div className="space-y-3">
            <label className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-3">
              <span className="font-medium text-[#0F172A]">Private Account</span>
              <input
                type="checkbox"
                checked={settings.privateAccount}
                onChange={(e) => setSettings({ ...settings, privateAccount: e.target.checked })}
                className="h-4 w-4 accent-[#064E3B]"
              />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-3">
              <span className="font-medium text-[#0F172A]">Show Online Activity Status</span>
              <input
                type="checkbox"
                checked={settings.showActivityStatus}
                onChange={(e) => setSettings({ ...settings, showActivityStatus: e.target.checked })}
                className="h-4 w-4 accent-[#064E3B]"
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-[#475569]">Message Requests</label>
                <select
                  value={settings.allowMessageRequests}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      allowMessageRequests: e.target.value as PrivacySecuritySettings['allowMessageRequests'],
                    })
                  }
                  className="vr-input w-full px-3 py-2 text-xs"
                >
                  <option value="everyone">Everyone</option>
                  <option value="followers">Followers Only</option>
                  <option value="nobody">Nobody</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-[#475569]">Who Can Comment</label>
                <select
                  value={settings.commentPermission}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      commentPermission: e.target.value as PrivacySecuritySettings['commentPermission'],
                    })
                  }
                  className="vr-input w-full px-3 py-2 text-xs"
                >
                  <option value="everyone">Everyone</option>
                  <option value="followers">Followers Only</option>
                  <option value="nobody">Disabled</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-[#0F172A]">Hidden Words (Comment Filter)</label>
            <div className="flex gap-2">
              <input
                value={hiddenWordInput}
                onChange={(e) => setHiddenWordInput(e.target.value)}
                placeholder="Add word or phrase..."
                className="vr-input min-w-0 flex-1 px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const w = hiddenWordInput.trim().toLowerCase();
                  if (!w || settings.hiddenWords.includes(w)) return;
                  setSettings({ ...settings, hiddenWords: [...settings.hiddenWords, w] });
                  setHiddenWordInput('');
                }}
                className="rounded-lg bg-[#064E3B] px-3.5 text-xs font-semibold text-white hover:bg-[#053E2F]"
              >
                Add
              </button>
            </div>
            {settings.hiddenWords.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {settings.hiddenWords.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() =>
                      setSettings({ ...settings, hiddenWords: settings.hiddenWords.filter((x) => x !== w) })
                    }
                    className="rounded-full border border-[#E2E8F0] bg-[#F1F5F9] px-2.5 py-1 text-[11px] font-medium text-[#064E3B] hover:bg-[#E2E8F0]"
                  >
                    {w} ×
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="vr-btn-primary w-full rounded-full py-2.5 text-xs font-semibold disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Security Preferences'}
          </button>

          <div className="space-y-2.5 border-t border-[#E2E8F0] pt-4">
            <button
              type="button"
              disabled={exporting}
              onClick={handleExport}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white py-2.5 text-xs font-semibold text-[#064E3B] transition-colors hover:bg-[#F8FAFC]"
            >
              <Download className="h-4 w-4 text-[#10B981]" />
              {exporting ? 'Preparing archive...' : 'Export My Personal Data (JSON)'}
            </button>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2] py-2.5 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#FEE2E2]"
              >
                <Trash2 className="h-4 w-4" /> Request Account Deletion
              </button>
            ) : (
              <div className="rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2] p-3.5 text-[#7F1D1D]">
                <p className="font-semibold">Confirm Deletion Notice</p>
                <p className="mt-1 text-[11px] leading-relaxed">
                  Automated server-side Firebase Auth deletion requires Blaze Admin IAM. Click below to sign out safely and submit a deletion request to your platform administrator.
                </p>
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await logout();
                      onClose();
                      showToast('Signed out', 'info', 'Contact admin to finalize full Auth account removal.');
                    }}
                    className="rounded-lg bg-[#DC2626] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#B91C1C]"
                  >
                    Sign Out &amp; Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[11px] font-medium text-[#0F172A]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
