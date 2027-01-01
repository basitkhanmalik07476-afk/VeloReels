import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { Loader2, type LucideIcon } from 'lucide-react';

/* ---------------------------------------------------------------------------
 * VeloReels 5-Principle Unified Design System Primitives
 * Forest (#064E3B) · Emerald (#10B981) · Gold (#D4AF37) · Electric Blue (#2563EB)
 * Dark Base (#0B1411) · Card Glass (#12221B) · Border (#244438)
 * --------------------------------------------------------------------------- */

type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_HEIGHT: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3.5 text-xs',
  md: 'min-h-[42px] px-5 text-sm',
  lg: 'min-h-[46px] px-6 text-sm',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: LucideIcon;
}

export function PrimaryButton({
  size = 'md',
  loading = false,
  leftIcon: LeftIcon,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`vr-btn-primary vr-focus inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold disabled:cursor-not-allowed disabled:opacity-55 ${BUTTON_HEIGHT[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={2} />
      ) : (
        LeftIcon && <LeftIcon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
      )}
      {children}
    </button>
  );
}

export function SecondaryButton({
  size = 'md',
  loading = false,
  leftIcon: LeftIcon,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`vr-btn-secondary vr-focus inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold disabled:cursor-not-allowed disabled:opacity-55 ${BUTTON_HEIGHT[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={2} />
      ) : (
        LeftIcon && <LeftIcon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
      )}
      {children}
    </button>
  );
}

export function OutlineButton({
  size = 'md',
  loading = false,
  leftIcon: LeftIcon,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`vr-btn-outline vr-focus inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold disabled:cursor-not-allowed disabled:opacity-55 ${BUTTON_HEIGHT[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={2} />
      ) : (
        LeftIcon && <LeftIcon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
      )}
      {children}
    </button>
  );
}

export function DestructiveButton({
  size = 'md',
  loading = false,
  leftIcon: LeftIcon,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`vr-btn-danger vr-focus inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold disabled:cursor-not-allowed disabled:opacity-55 ${BUTTON_HEIGHT[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={2} />
      ) : (
        LeftIcon && <LeftIcon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
      )}
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  tone?: 'neutral' | 'blue' | 'gold' | 'emerald';
  label: string;
}

const ICON_TONE_IDLE: Record<NonNullable<IconButtonProps['tone']>, string> = {
  neutral: 'border-[#244438] bg-[#12221B]/80 text-[#F0FDF4] hover:border-[#10B981]/50 hover:bg-[#172B23]',
  blue: 'border-[#244438] bg-[#12221B]/80 text-[#60A5FA] hover:border-[#2563EB]/55 hover:bg-[#2563EB]/15',
  gold: 'border-[#D4AF37]/35 bg-[#D4AF37]/10 text-[#F3D986] hover:border-[#D4AF37]/65 hover:bg-[#D4AF37]/20',
  emerald: 'border-[#244438] bg-[#12221B]/80 text-[#34D399] hover:border-[#10B981]/55 hover:bg-[#10B981]/15',
};

const ICON_TONE_ACTIVE: Record<NonNullable<IconButtonProps['tone']>, string> = {
  neutral: 'border-[#10B981]/70 bg-[#10B981]/20 text-[#F8FAFC] ring-2 ring-[#10B981]/25',
  blue: 'border-[#2563EB]/75 bg-[#2563EB]/25 text-[#93C5FD] ring-2 ring-[#2563EB]/25',
  gold: 'border-[#D4AF37]/80 bg-[#D4AF37]/22 text-[#FBE6A2] ring-2 ring-[#D4AF37]/30',
  emerald: 'border-[#10B981]/75 bg-[#10B981]/22 text-[#6EE7B7] ring-2 ring-[#10B981]/25',
};

export function IconButton({
  active = false,
  tone = 'neutral',
  label,
  className = '',
  children,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={`vr-focus relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-all duration-150 active:scale-95 ${
        active ? ICON_TONE_ACTIVE[tone] : ICON_TONE_IDLE[tone]
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

interface PremiumCardProps {
  children: ReactNode;
  variant?: 'default' | 'ivory' | 'soft' | 'gold';
  interactive?: boolean;
  className?: string;
}

const CARD_VARIANT = {
  default: 'vr-card',
  ivory: 'vr-card-ivory',
  soft: 'vr-card-soft',
  gold: 'vr-card-gold',
} as const;

export function PremiumCard({
  children,
  variant = 'default',
  interactive = false,
  className = '',
}: PremiumCardProps) {
  return (
    <div
      className={`${CARD_VARIANT[variant]} ${
        interactive ? 'vr-card-interactive' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  id?: string;
  className?: string;
}

export function SectionHeader({
  title,
  subtitle,
  action,
  id,
  className = '',
}: SectionHeaderProps) {
  return (
    <div className={`flex flex-wrap items-end justify-between gap-2.5 ${className}`}>
      <div className="min-w-0">
        <h2 id={id} className="vr-section-title">
          {title}
        </h2>
        {subtitle && <p className="vr-meta mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function NotificationBadge({
  count,
  tone = 'gold',
  className = '',
}: {
  count: number;
  tone?: 'gold' | 'blue';
  className?: string;
}) {
  if (count <= 0) return null;
  const palette =
    tone === 'gold'
      ? 'bg-[#D4AF37] text-[#022C22]'
      : 'bg-[#2563EB] text-[#F8FAFC]';
  return (
    <span
      className={`animate-checkin-pop inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold leading-none ring-2 ring-[var(--vr-bg)] tabular-nums ${palette} ${className}`}
    >
      {count > 9 ? '9+' : count}
    </span>
  );
}

export function LoadingSkeleton({ className = 'h-16 w-full rounded-xl' }: { className?: string }) {
  return <div aria-hidden="true" className={`vr-skeleton ${className}`} />;
}

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  tone?: 'emerald' | 'gold' | 'neutral';
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  tone = 'emerald',
}: EmptyStateProps) {
  const iconWrap =
    tone === 'gold'
      ? 'border-[#D4AF37]/45 bg-[#D4AF37]/12 text-[#F3D986]'
      : tone === 'neutral'
      ? 'border-[#244438] bg-[#172B23] text-[#94A3B8]'
      : 'border-[#10B981]/35 bg-[#10B981]/12 text-[#34D399]';

  return (
    <div className="vr-card flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${iconWrap}`}>
        <Icon className="h-5 w-5" strokeWidth={1.85} />
      </div>
      <h3 className="vr-card-title mt-4">{title}</h3>
      <p className="mt-2 max-w-xs text-xs leading-relaxed text-[#94A3B8]">{description}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

interface InputFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function InputField({
  label,
  error,
  hint,
  id,
  className = '',
  ...rest
}: InputFieldProps) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="vr-label block">
          {label}
        </label>
      )}
      <input
        id={id}
        className={`vr-input min-h-[42px] w-full px-4 text-sm ${
          error ? 'border-[#EF4444] focus:border-[#EF4444] focus:ring-[#EF4444]/20' : ''
        } ${className}`}
        {...rest}
      />
      {error ? (
        <p className="text-xs font-medium text-[#FCA5A5]">{error}</p>
      ) : (
        hint && <p className="text-xs text-[#94A3B8]">{hint}</p>
      )}
    </div>
  );
}

interface TextareaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function TextareaField({
  label,
  error,
  hint,
  id,
  className = '',
  ...rest
}: TextareaFieldProps) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="vr-label block">
          {label}
        </label>
      )}
      <textarea
        id={id}
        className={`vr-input w-full px-4 py-2.5 text-sm ${
          error ? 'border-[#EF4444] focus:border-[#EF4444] focus:ring-[#EF4444]/20' : ''
        } ${className}`}
        {...rest}
      />
      {error ? (
        <p className="text-xs font-medium text-[#FCA5A5]">{error}</p>
      ) : (
        hint && <p className="text-xs text-[#94A3B8]">{hint}</p>
      )}
    </div>
  );
}

export function GhostButton({
  size = 'md',
  loading = false,
  leftIcon: LeftIcon,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`vr-btn-ghost vr-focus inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold disabled:cursor-not-allowed disabled:opacity-55 ${BUTTON_HEIGHT[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={2} />
      ) : (
        LeftIcon && <LeftIcon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
      )}
      {children}
    </button>
  );
}

export function AnimatedCounter({
  value,
  duration = 680,
  className = '',
  formatter,
}: {
  value: number;
  duration?: number;
  className?: string;
  formatter?: (val: number) => string;
}) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const start = prevRef.current;
    prevRef.current = value;
    if (start === value) {
      setDisplay(value);
      return;
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setDisplay(value);
      return;
    }
    const startTime = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(start + (value - start) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return (
    <span className={`tabular-nums ${className}`}>
      {formatter ? formatter(display) : display.toLocaleString()}
    </span>
  );
}

export { Avatar as UserAvatar } from '../Avatar.tsx';
export { ModalPortal as PremiumModal } from '../ModalPortal.tsx';

