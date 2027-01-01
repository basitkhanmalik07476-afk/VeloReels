import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface VoiceMessagePlayerProps {
  src: string;
  durationSec?: number;
  isMine?: boolean;
}

const SPEEDS = [1, 1.5, 2] as const;

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function VoiceMessagePlayer({ src, durationSec = 0, isMine }: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationSec);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [loadError, setLoadError] = useState(false);

  // Deterministic pseudo-waveform bars derived from src string so bubbles look natural without fake telemetry
  const bars = useMemo(() => {
    let seed = 7;
    for (let i = 0; i < src.length; i++) {
      seed = (seed * 31 + src.charCodeAt(i)) % 997;
    }
    return Array.from({ length: 24 }, (_, idx) => {
      const v = Math.sin(seed + idx * 0.9) * 0.5 + 0.5;
      return Math.round(28 + v * 68);
    });
  }, [src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = SPEEDS[speedIdx];
  }, [speedIdx]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    try {
      setLoadError(false);
      await audio.play();
      setPlaying(true);
    } catch {
      setLoadError(true);
      setPlaying(false);
    }
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setCurrentTime(audio.currentTime);
  };

  const cycleSpeed = () => {
    setSpeedIdx((i) => (i + 1) % SPEEDS.length);
  };

  return (
    <div className="flex min-w-[200px] max-w-[260px] items-center gap-2.5">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onError={() => {
          setLoadError(true);
          setPlaying(false);
        }}
      />

      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
          isMine
            ? 'bg-[#10B981] text-[#022C22] hover:bg-[#34D399]'
            : 'bg-[#064E3B] text-[#10B981] hover:bg-[#10B981] hover:text-[#022C22]'
        }`}
      >
        {playing ? (
          <Pause className="h-4 w-4 fill-current" />
        ) : (
          <Play className="h-4 w-4 translate-x-[1px] fill-current" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div
          role="slider"
          aria-label="Voice note progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onClick={handleSeek}
          className="flex h-7 cursor-pointer items-center gap-[2px]"
        >
          {bars.map((pct, idx) => {
            const active = idx / bars.length <= progress;
            return (
              <span
                key={idx}
                className={`w-[3px] rounded-full transition-colors ${
                  active
                    ? isMine
                      ? 'bg-[#10B981]'
                      : 'bg-[#D4AF37]'
                    : 'bg-white/25'
                }`}
                style={{ height: `${Math.max(22, pct)}%` }}
              />
            );
          })}
        </div>
        <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono">
          <span className={loadError ? 'text-rose-300' : 'text-[#64748B]'}>
            {loadError ? 'Audio unavailable' : `${formatSec(playing ? currentTime : duration)}`}
          </span>
          <button
            type="button"
            onClick={cycleSpeed}
            aria-label="Change playback speed"
            className="rounded bg-white/10 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-[#0F172A] hover:bg-white/20"
          >
            {SPEEDS[speedIdx]}x
          </button>
        </div>
      </div>
    </div>
  );
}
