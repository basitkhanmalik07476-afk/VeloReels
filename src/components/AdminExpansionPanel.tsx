import { useEffect, useState } from 'react';
import { CheckCircle2, Coins, Gift, Server, Sliders, XCircle } from 'lucide-react';
import {
  fetchIntegrationStatus,
  getEconomyConfig,
  getFeatureFlags,
  listVirtualGifts,
  saveEconomyConfig,
  saveFeatureFlags,
  saveVirtualGift,
} from '../lib/expansionDb.ts';
import {
  DEFAULT_ECONOMY_CONFIG,
  DEFAULT_FEATURE_FLAGS,
  type EconomyConfig,
  type FeatureFlagsConfig,
  type IntegrationStatus,
  type VirtualGiftItem,
} from '../lib/expansionTypes.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';

export function AdminExpansionPanel() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [section, setSection] = useState<'flags' | 'economy' | 'gifts' | 'integrations'>('flags');
  const [flags, setFlags] = useState<FeatureFlagsConfig>(DEFAULT_FEATURE_FLAGS);
  const [economy, setEconomy] = useState<EconomyConfig>(DEFAULT_ECONOMY_CONFIG);
  const [gifts, setGifts] = useState<VirtualGiftItem[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getFeatureFlags().then(setFlags).catch(() => {});
    getEconomyConfig().then(setEconomy).catch(() => {});
    listVirtualGifts().then(setGifts).catch(() => {});
    fetchIntegrationStatus()
      .then((res) => {
        setIntegrations(res.integrations);
        setNotes(res.notes);
      })
      .catch(() => {});
  }, []);

  const saveFlags = async () => {
    if (!profile) return;
    setSaving(true);
    try {
      await saveFeatureFlags(flags, profile.uid);
      showToast('Feature flags updated', 'success');
    } catch {
      showToast('Failed to save flags', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveEcon = async () => {
    if (!profile) return;
    setSaving(true);
    try {
      await saveEconomyConfig(economy, profile.uid);
      showToast('Economy & withdrawal rules saved', 'success');
    } catch {
      showToast('Failed to save rules', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'flags' as const, label: 'Feature Flags', Icon: Sliders },
          { id: 'economy' as const, label: 'Creator Economy', Icon: Coins },
          { id: 'gifts' as const, label: 'Virtual Gifts', Icon: Gift },
          { id: 'integrations' as const, label: 'Integrations Status', Icon: Server },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
              section === id ? 'bg-[#064E3B] text-white' : 'border border-[#244438] bg-[#12221B]/90 text-[#94A3B8]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      {section === 'flags' && (
        <div className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#064E3B]">Platform Module Toggles</h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(Object.keys(DEFAULT_FEATURE_FLAGS) as Array<keyof FeatureFlagsConfig>)
              .filter((k) => typeof DEFAULT_FEATURE_FLAGS[k] === 'boolean')
              .map((key) => (
                <label key={key} className="flex items-center justify-between rounded-xl border border-[#244438] px-3 py-2 text-xs">
                  <span className="font-medium capitalize text-[#F0FDF4]">{key.replace(/Enabled$/, '').replace(/([A-Z])/g, ' $1')}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(flags[key])}
                    onChange={(e) => setFlags({ ...flags, [key]: e.target.checked })}
                    className="h-4 w-4 accent-[#064E3B]"
                  />
                </label>
              ))}
          </div>
          <button type="button" disabled={saving} onClick={saveFlags} className="rounded-full bg-[#064E3B] px-5 py-2 text-xs font-semibold text-white">
            {saving ? 'Saving...' : 'Save Feature Flags'}
          </button>
        </div>
      )}

      {section === 'economy' && (
        <div className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#064E3B]">Creator Earnings & Withdrawal Rules</h3>
          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Creator Revenue Share (%)</span>
              <input type="number" min={10} max={95} value={economy.creatorSharePercent} onChange={(e) => setEconomy({ ...economy, creatorSharePercent: Number(e.target.value) })} className="vr-input w-full px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Coin to USD Rate</span>
              <input type="number" step="0.001" min={0.001} value={economy.coinToUsdRate} onChange={(e) => setEconomy({ ...economy, coinToUsdRate: Number(e.target.value) })} className="vr-input w-full px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Min Withdrawal (Coins)</span>
              <input type="number" min={100} value={economy.minWithdrawalCoins} onChange={(e) => setEconomy({ ...economy, minWithdrawalCoins: Number(e.target.value) })} className="vr-input w-full px-3 py-2" />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Withdrawal Fee (%)</span>
              <input type="number" min={0} max={30} value={economy.withdrawalFeePercent} onChange={(e) => setEconomy({ ...economy, withdrawalFeePercent: Number(e.target.value) })} className="vr-input w-full px-3 py-2" />
            </label>
          </div>
          <button type="button" disabled={saving} onClick={saveEcon} className="rounded-full bg-[#064E3B] px-5 py-2 text-xs font-semibold text-white">
            {saving ? 'Saving...' : 'Save Economy Rules'}
          </button>
        </div>
      )}

      {section === 'gifts' && (
        <div className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#064E3B]">Virtual Gifts Catalog</h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {gifts.map((gift) => (
              <div key={gift.id} className="flex items-center justify-between gap-2 rounded-xl border border-[#244438] p-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{gift.emoji}</span>
                  <div>
                    <p className="font-semibold text-[#064E3B]">{gift.name}</p>
                    <p className="text-[11px] text-[#94A3B8]">{gift.coinPrice} coins</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const updated = { ...gift, isActive: !gift.isActive };
                    await saveVirtualGift(updated);
                    setGifts((prev) => prev.map((g) => (g.id === gift.id ? updated : g)));
                    showToast(`${gift.name} ${updated.isActive ? 'enabled' : 'paused'}`, 'success');
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    gift.isActive ? 'bg-[#10B981]/18 text-[#6EE7B7]' : 'bg-[#172B23] text-[#94A3B8]'
                  }`}
                >
                  {gift.isActive ? 'Active' : 'Paused'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'integrations' && (
        <div className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#064E3B]">Read-Only External Service Status</h3>
            <p className="text-[11px] text-[#94A3B8]">API keys and secrets are configured exclusively via server environment variables.</p>
          </div>
          {integrations && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {[
                { label: 'Cloudflare R2 Storage', ok: integrations.r2Configured },
                { label: 'Gemini AI Assistant', ok: integrations.geminiConfigured },
                { label: 'Live Streaming Provider', ok: integrations.liveStreamConfigured },
                { label: 'WebRTC TURN Relay', ok: integrations.turnServerConfigured },
                { label: 'Payout Provider', ok: integrations.payoutProviderConfigured },
                { label: 'External Cron Scheduler', ok: integrations.schedulerWorkerConfigured },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between rounded-xl border border-[#244438] px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-[#F0FDF4]">{item.label}</span>
                  <span className={`inline-flex items-center gap-1 font-semibold ${item.ok ? 'text-[#6EE7B7]' : 'text-amber-200'}`}>
                    {item.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                    {item.ok ? 'Configured' : 'Not set'}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="space-y-1.5 rounded-xl bg-[#0B1411] p-3 text-[11px] text-[#4E5C55]">
            {Object.entries(notes).map(([k, v]) => (
              <p key={k}><strong className="capitalize text-[#064E3B]">{k}:</strong> {v}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
