import { useEffect, useState } from 'react';
import { Gift, Send, Sparkles, X } from 'lucide-react';
import {
  listVirtualGifts,
  sendVirtualGift,
} from '../lib/expansionDb.ts';
import type { VirtualGiftItem } from '../lib/expansionTypes.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';

interface VirtualGiftsModalProps {
  open: boolean;
  onClose: () => void;
  recipientUid: string;
  recipientUsername: string;
  postId?: string;
  availableCoins: number;
  onSent?: (gift: VirtualGiftItem) => void;
}

export function VirtualGiftsModal({
  open,
  onClose,
  recipientUid,
  recipientUsername,
  postId,
  availableCoins,
  onSent,
}: VirtualGiftsModalProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [gifts, setGifts] = useState<VirtualGiftItem[]>([]);
  const [selected, setSelected] = useState<VirtualGiftItem | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [celebrating, setCelebrating] = useState<VirtualGiftItem | null>(null);

  useEffect(() => {
    if (!open) return;
    listVirtualGifts().then((list) => {
      const active = list.filter((g) => g.isActive);
      setGifts(active);
      setSelected((prev) => prev || active[0] || null);
    });
  }, [open]);

  if (!open) return null;

  const handleSend = async () => {
    if (!profile || !selected) return;
    if (availableCoins < selected.coinPrice) {
      showToast('Not enough coins', 'error', `You need ${selected.coinPrice} coins to send ${selected.name}.`);
      return;
    }
    setSending(true);
    try {
      await sendVirtualGift({
        sender: profile,
        recipientUid,
        recipientUsername,
        gift: selected,
        postId,
        message: message.trim() || undefined,
      });
      setCelebrating(selected);
      onSent?.(selected);
      showToast(`${selected.emoji} ${selected.name} sent!`, 'success', `Delivered to @${recipientUsername}`);
      setTimeout(() => {
        setCelebrating(null);
        setMessage('');
        onClose();
      }, 1400);
    } catch (err) {
      showToast('Gift failed', 'error', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Send Virtual Gift">
      <div className="relative w-full max-w-lg overflow-hidden rounded-t-2xl border border-[#D4AF37]/40 bg-[#F8FAFC] text-[#0F172A] shadow-2xl sm:rounded-2xl">
        {celebrating && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#022C22]/90 backdrop-blur-xs">
            <span className="animate-bounce text-7xl">{celebrating.emoji}</span>
            <p className="mt-3 font-display text-xl font-bold text-[#D4AF37]">
              {celebrating.name} Delivered!
            </p>
            <p className="mt-1 text-xs text-[#D8EAE0]">To @{recipientUsername}</p>
          </div>
        )}

        <div className="flex items-center justify-between border-b border-white/10 bg-[#064E3B] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFFBEB] text-[#D4AF37]">
              <Gift className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-base font-semibold text-white">Send a Virtual Gift</h2>
              <p className="text-[11px] text-[#D8EAE0]">Support @{recipientUsername} · Balance: {availableCoins.toLocaleString()} coins</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2 text-white hover:bg-white/20">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 bg-white p-5">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {gifts.map((gift) => {
              const active = selected?.id === gift.id;
              return (
                <button
                  key={gift.id}
                  type="button"
                  onClick={() => setSelected(gift)}
                  className={`flex flex-col items-center rounded-2xl border p-3 text-center transition-all ${
                    active
                      ? 'border-[#D4AF37] bg-[#064E3B] text-white shadow-lg shadow-[#D4AF37]/15 scale-[1.03]'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:border-[#10B981]/50 hover:bg-[#ECFDF5]/60'
                  }`}
                >
                  <span className="text-3xl">{gift.emoji}</span>
                  <span className={`mt-1.5 text-xs font-semibold ${active ? 'text-white' : 'text-[#0F172A]'}`}>{gift.name}</span>
                  <span className={`mt-0.5 font-mono text-[11px] font-bold ${active ? 'text-[#D4AF37]' : 'text-[#B45309]'}`}>{gift.coinPrice} coins</span>
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="flex items-center gap-3 rounded-xl border border-[#10B981]/30 bg-[#ECFDF5] px-3.5 py-2.5 text-xs">
              <Sparkles className="h-4 w-4 shrink-0 text-[#D97706]" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[#0F172A]">{selected.name}</p>
                <p className="text-[11px] text-[#64748B]">{selected.description}</p>
              </div>
              <span className="font-mono text-xs font-bold text-[#92400E]">{selected.coinPrice}c</span>
            </div>
          )}

          <input
            type="text"
            maxLength={140}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Optional appreciation note..."
            className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
          />

          <button
            type="button"
            disabled={sending || !selected}
            onClick={handleSend}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[#D4AF37] py-3 text-sm font-bold text-[#022C22] transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {sending ? 'Sending...' : selected ? `Send ${selected.emoji} ${selected.name} (${selected.coinPrice} coins)` : 'Select a gift'}
          </button>
        </div>
      </div>
    </div>
  );
}
