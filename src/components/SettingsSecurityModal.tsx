import { useEffect, useState } from 'react';
import { Download, Lock, Moon, Shield, Sun, Trash2, X } from 'lucide-react';
import {
  exportUserPersonalData,
  getPrivacySettings,
  savePrivacySettings,
} from '../lib/expansionDb.ts';
import { DEFAULT_PRIVACY_SETTINGS, type PrivacySecuritySettings } from '../lib/expansionTypes.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useTheme } from '../contexts/ThemeContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';

interface SettingsSecurityModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsSecurityModal({ open, onClose }: SettingsSecurityModalProps) {
  const { profile, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const [settings, setSettings] = useState<PrivacySecuritySettings>(DEFAULT_PRIVACY_SETTINGS);
  const [hiddenWordInput, setHiddenWordInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open || !profile?.uid) return;
    getPrivacySettings(profile.uid).then(setSettings).catch(() => {});
  }, [open, profile?.uid]);

  if (!open || !profile) return null;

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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#022C22]/65 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Security and Privacy Settings">
      <div className="vr-glass-l3 animate-sheet-up flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-[#244438] bg-[#064E3B] px-6 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 text-[#D4AF37]" />
            <h2 className="font-display text-base font-semibold">Security, Privacy & Appearance</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close settings" className="rounded-full bg-white/10 p-2 transition-colors hover:bg-white/20">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6 text-xs">
          {/* Appearance / Theme Switcher */}
          <div className="rounded-2xl border border-[#244438] bg-[#0B1411]/80 p-4">
            <p className="font-semibold text-[#F8FAFC]">Appearance Theme</p>
            <p className="mt-1 text-[11px] text-[#94A3B8]">
              Switch between deep dark emerald and soft daylight emerald. Saved automatically on this device.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`vr-focus flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                  theme === 'dark'
                    ? 'border-[#10B981] bg-[#064E3B] text-[#F8FAFC] shadow-[0_0_16px_rgba(16,185,129,0.22)]'
                    : 'border-[#244438] bg-[#12221B]/60 text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <Moon className="h-3.5 w-3.5 text-[#34D399]" />
                Dark Emerald
              </button>
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`vr-focus flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                  theme === 'light'
                    ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F3D986]'
                    : 'border-[#244438] bg-[#12221B]/60 text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <Sun className="h-3.5 w-3.5 text-[#D4AF37]" />
                Soft Light
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[#244438] bg-[#0B1411]/80 p-4">
            <div className="flex items-center gap-2 font-semibold text-[#6EE7B7]">
              <Lock className="h-4 w-4 text-[#10B981]" />
              Two-Factor Authentication (2FA)
            </div>
            <p className="mt-1 leading-relaxed text-[#94A3B8]">
              Your VeloReels login is protected by Google OAuth. Enable 2-Step Verification inside your Google Account security settings for full hardware/app-based protection.
            </p>
          </div>

          <div className="space-y-3">
            <label className="flex items-center justify-between gap-3">
              <span className="font-medium text-[#F0FDF4]">Private Account</span>
              <input
                type="checkbox"
                checked={settings.privateAccount}
                onChange={(e) => setSettings({ ...settings, privateAccount: e.target.checked })}
                className="h-4 w-4 accent-[#064E3B]"
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span className="font-medium text-[#F0FDF4]">Show Online Activity Status</span>
              <input
                type="checkbox"
                checked={settings.showActivityStatus}
                onChange={(e) => setSettings({ ...settings, showActivityStatus: e.target.checked })}
                className="h-4 w-4 accent-[#064E3B]"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium text-[#94A3B8]">Message Requests</label>
                <select
                  value={settings.allowMessageRequests}
                  onChange={(e) => setSettings({ ...settings, allowMessageRequests: e.target.value as PrivacySecuritySettings['allowMessageRequests'] })}
                  className="vr-input w-full px-2.5 py-2 text-xs"
                >
                  <option value="everyone">Everyone</option>
                  <option value="followers">Followers Only</option>
                  <option value="nobody">Nobody</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-[#94A3B8]">Who Can Comment</label>
                <select
                  value={settings.commentPermission}
                  onChange={(e) => setSettings({ ...settings, commentPermission: e.target.value as PrivacySecuritySettings['commentPermission'] })}
                  className="vr-input w-full px-2.5 py-2 text-xs"
                >
                  <option value="everyone">Everyone</option>
                  <option value="followers">Followers Only</option>
                  <option value="nobody">Disabled</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-[#F0FDF4]">Hidden Words (Comment Filter)</label>
            <div className="flex gap-2">
              <input
                value={hiddenWordInput}
                onChange={(e) => setHiddenWordInput(e.target.value)}
                placeholder="Add word or phrase..."
                className="vr-input flex-1 px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const w = hiddenWordInput.trim().toLowerCase();
                  if (!w || settings.hiddenWords.includes(w)) return;
                  setSettings({ ...settings, hiddenWords: [...settings.hiddenWords, w] });
                  setHiddenWordInput('');
                }}
                className="rounded-lg bg-[#064E3B] px-3 text-xs font-semibold text-white"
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
                    onClick={() => setSettings({ ...settings, hiddenWords: settings.hiddenWords.filter((x) => x !== w) })}
                    className="rounded-full bg-[#172B23] px-2.5 py-1 text-[11px] font-medium text-[#6EE7B7]"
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
            className="w-full rounded-full bg-[#064E3B] py-2.5 text-xs font-semibold text-white"
          >
            {saving ? 'Saving...' : 'Save Security Preferences'}
          </button>

          <div className="border-t border-[#244438] pt-4 space-y-2.5">
            <button
              type="button"
              disabled={exporting}
              onClick={handleExport}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#244438] py-2.5 text-xs font-semibold text-[#6EE7B7] hover:bg-[#0B1411]"
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Preparing archive...' : 'Export My Personal Data (JSON)'}
            </button>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/30 py-2.5 text-xs font-semibold text-red-300 hover:bg-red-500/12"
              >
                <Trash2 className="h-4 w-4" /> Request Account Deletion
              </button>
            ) : (
              <div className="rounded-xl border border-red-500/30 bg-red-500/12 p-3 text-red-200">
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
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white"
                  >
                    Sign Out & Confirm Notice
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg border border-red-500/30 bg-[#12221B]/90 px-3 py-1.5 text-[11px]">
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
