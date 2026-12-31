let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Synthesizes a soft, pleasant chime/pop when a user activates the Heart reaction.
 * Uses Web Audio API so zero external audio files are required and silently no-ops
 * if the browser blocks audio or does not support Web Audio.
 */
export function playHeartReactionSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;

    // Warm rising fundamental pop (C5 -> G5 soft pluck)
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(480, now);
    popOsc.frequency.exponentialRampToValueAtTime(760, now + 0.075);
    popGain.gain.setValueAtTime(0.0001, now);
    popGain.gain.linearRampToValueAtTime(0.11, now + 0.015);
    popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    popOsc.connect(popGain);
    popGain.connect(ctx.destination);
    popOsc.start(now);
    popOsc.stop(now + 0.17);

    // Subtle harmonic sparkle chime (E6 overtone)
    const chimeOsc = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chimeOsc.type = 'triangle';
    chimeOsc.frequency.setValueAtTime(1046.5, now + 0.035);
    chimeOsc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.11);
    chimeGain.gain.setValueAtTime(0.0001, now + 0.035);
    chimeGain.gain.linearRampToValueAtTime(0.055, now + 0.05);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    chimeOsc.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chimeOsc.start(now + 0.035);
    chimeOsc.stop(now + 0.24);
  } catch {
    // Gracefully ignore restricted audio environments
  }
}
