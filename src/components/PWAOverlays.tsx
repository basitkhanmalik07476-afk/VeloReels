import { useState } from 'react';
import {
  Download,
  RefreshCw,
  Share,
  Smartphone,
  Wifi,
  WifiOff,
  X,
  PlusSquare,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall, useServiceWorkerUpdate } from '../hooks/usePWA.ts';
import { ModalPortal } from './ModalPortal.tsx';

interface PWAInstallButtonProps {
  variant?: 'menu' | 'pill' | 'card';
  onInstalled?: () => void;
}

export function PWAInstallButton({ variant = 'pill', onInstalled }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="flex items-center gap-2 rounded-xl border border-[#16A34A]/30 bg-[#16A34A]/10 px-3.5 py-2.5 text-xs font-medium text-[#15803D]">
          <Smartphone className="h-4 w-4 shrink-0" />
          VeloReels is installed on this device.
        </div>
      );
    }
    return null;
  }

  // Only show an install action when the browser genuinely supports it or on iOS Safari
  if (!isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const result = await install();
        if (result === 'accepted') onInstalled?.();
      } finally {
        setInstalling(false);
      }
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      {variant === 'menu' ? (
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleClick()}
          className="flex w-full items-center gap-3 px-4 py-2.5 text-xs font-medium text-[#064E3B] transition-colors hover:bg-[#10B981]/10 disabled:opacity-50"
        >
          <Download className="h-4 w-4 text-[#10B981]" />
          {installing ? 'Installing...' : isIOS ? 'Add to Home Screen' : 'Install VeloReels App'}
        </button>
      ) : variant === 'card' ? (
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleClick()}
          className="vr-focus flex w-full items-center justify-center gap-2 rounded-xl bg-[#064E3B] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#053E2F] disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          {installing ? 'Opening installer...' : isIOS ? 'How to Install on iPhone / iPad' : 'Install VeloReels App'}
        </button>
      ) : (
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleClick()}
          title={isIOS ? 'Add VeloReels to Home Screen' : 'Install VeloReels App'}
          className="vr-focus inline-flex h-9 items-center gap-1.5 rounded-full border border-[#10B981]/35 bg-[#10B981]/10 px-3 text-xs font-semibold text-[#064E3B] transition-colors hover:bg-[#10B981]/20 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5 text-[#10B981]" />
          <span className="hidden sm:inline">{isIOS ? 'Install' : 'Install App'}</span>
        </button>
      )}

      <ModalPortal
        open={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
        ariaLabel="Install VeloReels on iPhone or iPad"
        align="center"
        zIndexClass="z-[130]"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="animate-modal-pop w-full max-w-sm rounded-3xl border border-[#E2E8F0] bg-white p-6 text-[#0F172A] shadow-2xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src="/pwa-192x192.png"
                alt="VeloReels"
                className="h-11 w-11 rounded-2xl border border-[#E2E8F0] object-cover"
              />
              <div>
                <h3 className="font-display text-base font-bold text-[#0F172A]">
                  Install VeloReels
                </h3>
                <p className="text-xs text-[#64748B]">iPhone &amp; iPad (Safari)</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              aria-label="Close install instructions"
              className="rounded-full p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <ol className="mt-5 space-y-3 text-sm text-[#334155]">
            <li className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <Share className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
              <span>
                Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
              </span>
            </li>
            <li className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <PlusSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#064E3B]" />
              <span>
                Scroll down and choose <strong>Add to Home Screen</strong>.
              </span>
            </li>
            <li className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
              <span>
                Tap <strong>Add</strong> to launch VeloReels in full-screen standalone mode.
              </span>
            </li>
          </ol>

          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="mt-5 w-full rounded-full bg-[#064E3B] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#053E2F]"
          >
            Got it
          </button>
        </div>
      </ModalPortal>
    </>
  );
}

export function PWAStatusBanners() {
  const { isOnline, justReconnected } = useOnlineStatus();
  const { needRefresh, applyUpdate, dismissUpdate } = useServiceWorkerUpdate();
  const [updating, setUpdating] = useState(false);

  return (
    <>
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-50 flex justify-center px-3 pt-2 pointer-events-none"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[#D97706]/35 bg-[#FFFBEB] px-4 py-1.5 text-xs font-semibold text-[#92400E] shadow-md">
            <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
            You&apos;re offline &mdash; some actions wait until you reconnect.
          </div>
        </div>
      )}

      {isOnline && justReconnected && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-50 flex justify-center px-3 pt-2 pointer-events-none"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[#16A34A]/35 bg-[#F0FDF4] px-4 py-1.5 text-xs font-semibold text-[#166534] shadow-md">
            <Wifi className="h-3.5 w-3.5 shrink-0 text-[#16A34A]" />
            Back online
          </div>
        </div>
      )}

      {needRefresh && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 z-[125] w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 md:bottom-6 md:left-6 md:translate-x-0"
        >
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#10B981]/35 bg-white p-3.5 text-[#0F172A] shadow-xl">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#10B981]/12 text-[#064E3B]">
                <RefreshCw className={`h-4 w-4 ${updating ? 'animate-spin' : ''}`} />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0F172A]">Update available</p>
                <p className="truncate text-[11px] text-[#64748B]">
                  Reload to use the latest version of VeloReels.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={updating}
                onClick={() => {
                  setUpdating(true);
                  void applyUpdate();
                }}
                className="rounded-full bg-[#064E3B] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#053E2F] disabled:opacity-50"
              >
                {updating ? 'Updating' : 'Reload'}
              </button>
              <button
                type="button"
                onClick={dismissUpdate}
                aria-label="Dismiss update notification"
                className="rounded-full p-1.5 text-[#64748B] hover:bg-[#F1F5F9]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
