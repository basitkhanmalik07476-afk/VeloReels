import { useState } from 'react';
import type { StoryRingState } from '../contexts/StoriesContext.tsx';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  storyRing?: StoryRingState;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-lg',
  xl: 'h-24 w-24 text-2xl',
};

const RING_PAD: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'p-[1.5px]',
  sm: 'p-[2px]',
  md: 'p-[2px]',
  lg: 'p-[2.5px]',
  xl: 'p-[3px]',
};

export function Avatar({
  src,
  name,
  size = 'md',
  className = '',
  storyRing = 'none',
}: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const initials = (name || 'V')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const cleanSrc = typeof src === 'string' ? src.trim() : '';

  const inner =
    cleanSrc && !failed ? (
      <img
        src={cleanSrc}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${SIZE_CLASSES[size]} shrink-0 rounded-full object-cover transition-transform duration-200 ${
          storyRing === 'none' ? `ring-1 ring-[#DCE5DF] ${className}` : 'ring-1 ring-[#D8EAE0]/70'
        }`}
      />
    ) : (
      <div
        aria-label={name}
        className={`${SIZE_CLASSES[size]} flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#164B3D] to-[#123C32] font-display font-semibold text-[#F5F7F5] transition-transform duration-200 ${
          storyRing === 'none' ? `ring-1 ring-[#D6B76A]/35 ${className}` : ''
        }`}
      >
        {initials}
      </div>
    );

  if (storyRing === 'none') {
    return inner;
  }

  // Premium Emerald Green Story Ring (unviewed: #26845F -> #123C32 with smooth pulse, viewed: #C8D2CB)
  const ringStyle =
    storyRing === 'unviewed'
      ? 'vr-story-ring-pulse bg-gradient-to-tr from-[#123C32] via-[#26845F] to-[#2FA877]'
      : 'bg-[#C8D2CB]';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full transition-transform duration-200 ${RING_PAD[size]} ${ringStyle} ${className}`}
    >
      <span className="flex items-center justify-center rounded-full bg-white p-[1.5px]">
        {inner}
      </span>
    </span>
  );
}
