import { useState } from 'react';
import { Lock, Palette, X } from 'lucide-react';
import { saveProfileCustomization } from '../lib/expansionDb.ts';
import { PROFILE_FRAMES, PROFILE_THEMES } from '../lib/expansionTypes.ts';
import { TIER_ORDER, type MembershipTierId } from '../lib/tiers.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';

interface ProfileCustomizationModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export function ProfileCustomizationModal({ open, onClose, onSaved }: ProfileCustomizationModalProps) {
  const { profile, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const [frame, setFrame] = useState(profile?.profileFrame || 'emerald');
  const [theme, setTheme] = useState(profile?.profileTheme || 'emerald');
  const [accent, setAccent] = useState(profile?.accentColor || '#10B981');
  const [saving, setSaving] = useState(false);

  if (!open || !profile) return null;

  const userTierIdx = TIER_ORDER.indexOf((profile.activeTier || 'bronze') as MembershipTierId);
  const canUseTier = (minTier: MembershipTierId) => userTierIdx >= TIER_ORDER.indexOf(minTier);

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveProfileCustomization(profile.uid, {
        profileFrame: frame,
        profileTheme: theme,
        accentColor: accent,
      });
      await refreshProfile();
      showToast('Profile style updated!', 'success');
      onSaved?.();
      onClose();
    } catch (err) {
      showToast('Update failed', 'error', err instanceof Error ? err.message : 'Retry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#022C22]/65 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Customize Profile">
      <div className="w-full max-w-lg overflow-hidden rounded-t-2xl border border-[#244438] bg-[#12221B]/90 shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between bg-[#064E3B] px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-[#D4AF37]" />
            <div>
              <h2 className="font-display text-base font-semibold">VIP Profile Customization</h2>
              <p className="text-[11px] text-[#D8EAE0]">Active tier: <span className="capitalize font-semibold text-[#D4AF37]">{profile.activeTier || 'bronze'}</span></p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2 hover:bg-white/20">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div>
            <p className="mb-2 text-xs font-semibold text-[#064E3B]">Profile Frame</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {PROFILE_FRAMES.map((item) => {
                const unlocked = canUseTier(item.minTier);
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => setFrame(item.id)}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs ${
                      frame === item.id ? 'border-[#064E3B] bg-[#172B23] font-semibold text-[#064E3B]' : 'border-[#244438] text-[#F0FDF4]'
                    } disabled:opacity-50`}
                  >
                    <span className="truncate">{item.label}</span>
                    {!unlocked && <Lock className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-[#064E3B]">Banner Theme</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {PROFILE_THEMES.map((item) => {
                const unlocked = canUseTier(item.minTier);
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => {
                      setTheme(item.id);
                      setAccent(item.accent);
                    }}
                    className={`flex items-center gap-3 rounded-xl border p-2.5 text-left text-xs ${
                      theme === item.id ? 'border-[#064E3B] bg-[#172B23] font-semibold' : 'border-[#244438]'
                    } disabled:opacity-50`}
                  >
                    <span className={`h-8 w-8 shrink-0 rounded-lg bg-gradient-to-br ${item.headerBg}`} />
                    <span className="flex-1 truncate">{item.label}</span>
                    {!unlocked && <Lock className="h-3.5 w-3.5 text-[#94A3B8]" />}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="w-full rounded-full bg-[#064E3B] py-2.5 text-xs font-semibold text-white"
          >
            {saving ? 'Applying...' : 'Save Profile Appearance'}
          </button>
        </div>
      </div>
    </div>
  );
}
