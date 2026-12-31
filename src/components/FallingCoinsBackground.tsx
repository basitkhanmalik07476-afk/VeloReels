import { useEffect, useState } from 'react';

const DESKTOP_COIN_SLOTS = 16;
const MOBILE_COIN_SLOTS = 10;
const DESKTOP_SPARKLE_SLOTS = 12;
const MOBILE_SPARKLE_SLOTS = 7;

export function FallingCoinsBackground() {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [paused, setPaused] = useState(false);
  const [compactMode, setCompactMode] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setReducedMotion(mq.matches);
    updateMotion();
    mq.addEventListener?.('change', updateMotion);

    const updateCompact = () => {
      const lowCores =
        typeof navigator !== 'undefined' &&
        typeof navigator.hardwareConcurrency === 'number' &&
        navigator.hardwareConcurrency <= 4;
      setCompactMode(window.innerWidth < 640 || lowCores);
    };
    updateCompact();
    window.addEventListener('resize', updateCompact, { passive: true });

    const handleVisibility = () => {
      setPaused(document.visibilityState === 'hidden');
    };
    handleVisibility();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      mq.removeEventListener?.('change', updateMotion);
      window.removeEventListener('resize', updateCompact);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  if (reducedMotion) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div className="vr-gold-ambient-a" />
        <div className="vr-gold-ambient-b" />
      </div>
    );
  }

  const coinCount = compactMode ? MOBILE_COIN_SLOTS : DESKTOP_COIN_SLOTS;
  const sparkleCount = compactMode ? MOBILE_SPARKLE_SLOTS : DESKTOP_SPARKLE_SLOTS;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden select-none ${
        paused ? 'vr-coins-paused' : ''
      }`}
    >
      {/* Subtle golden atmospheric gradients */}
      <div className="vr-gold-ambient-a" />
      <div className="vr-gold-ambient-b" />
      <div className="vr-gold-ambient-c" />

      {/* Delicate floating sparkles */}
      {Array.from({ length: sparkleCount }, (_, idx) => (
        <span key={`sp-${idx}`} className={`vr-sparkle vr-sparkle-slot-${idx}`} />
      ))}

      {/* Falling 3D golden coins */}
      {Array.from({ length: coinCount }, (_, idx) => (
        <span key={`cn-${idx}`} className={`vr-falling-coin-wrap vr-fall-slot-${idx}`}>
          <span className="vr-falling-coin">
            <span className="vr-falling-coin-core" />
          </span>
        </span>
      ))}
    </div>
  );
}
