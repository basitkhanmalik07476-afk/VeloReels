import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react';
import { Loader2, type LucideIcon } from 'lucide-react';

/* ---------------------------------------------------------------------------
 * VeloReels Unified Premium Design System Primitives
 * Emerald (#123C32) · Forest (#164B3D / #26845F) · Gold (#D6B76A / #B89446)
 * Electric Blue (#1769E8) · Soft White (#F5F7F5) · Neutral Gray (#DCE5DF)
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
  neutral: 'border-[#DCE5DF] bg-[#F5F7F5] text-[#123C32] hover:border-[#C3D4CA] hover:bg-[#EAF2ED]',
  blue: 'border-[#DCE5DF] bg-[#F5F7F5] text-[#1769E8] hover:border-[#1769E8]/35 hover:bg-[#EAF1FF]',
  gold: 'border-[#D6B76A]/45 bg-[#FAF6EC] text-[#9A782C] hover:border-[#B89446] hover:bg-[#F5F0E4]',
  emerald: 'border-[#DCE5DF] bg-[#F5F7F5] text-[#123C32] hover:border-[#26845F]/35 hover:bg-[#EAF2ED]',
};

const ICON_TONE_ACTIVE: Record<NonNullable<IconButtonProps['tone']>, string> = {
  neutral: 'border-[#26845F] bg-[#EAF2ED] text-[#123C32] ring-2 ring-[#26845F]/18',
  blue: 'border-[#1769E8]/55 bg-[#EAF1FF] text-[#1769E8] ring-2 ring-[#1769E8]/18',
  gold: 'border-[#B89446] bg-[#F5F0E4] text-[#8E6D28] ring-2 ring-[#D6B76A]/40',
  emerald: 'border-[#26845F] bg-[#EAF2ED] text-[#123C32] ring-2 ring-[#26845F]/18',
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
      ? 'bg-[#D6B76A] text-[#123C32]'
      : 'bg-[#1769E8] text-white';
  return (
    <span
      className={`animate-checkin-pop inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold leading-none ring-2 ring-white tabular-nums ${palette} ${className}`}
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
      ? 'border-[#D6B76A]/55 bg-[#F5F0E4] text-[#9A782C]'
      : tone === 'neutral'
      ? 'border-[#DCE5DF] bg-[#EEF2EF] text-[#68756E]'
      : 'border-[#D8EAE0] bg-[#EAF2ED] text-[#123C32]';

  return (
    <div className="vr-card flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${iconWrap}`}>
        <Icon className="h-5 w-5" strokeWidth={1.85} />
      </div>
      <h3 className="vr-card-title mt-4">{title}</h3>
      <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#68756E]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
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
        className={`vr-input min-h-[42px] w-full px-3.5 text-sm ${
          error ? 'border-[#C94A4A] focus:border-[#C94A4A] focus:ring-[#C94A4A]/15' : ''
        } ${className}`}
        {...rest}
      />
      {error ? (
        <p className="text-xs font-medium text-[#C94A4A]">{error}</p>
      ) : (
        hint && <p className="text-xs text-[#68756E]">{hint}</p>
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
        className={`vr-input w-full px-3.5 py-2.5 text-sm ${
          error ? 'border-[#C94A4A] focus:border-[#C94A4A] focus:ring-[#C94A4A]/15' : ''
        } ${className}`}
        {...rest}
      />
      {error ? (
        <p className="text-xs font-medium text-[#C94A4A]">{error}</p>
      ) : (
        hint && <p className="text-xs text-[#68756E]">{hint}</p>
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

export { Avatar as UserAvatar } from '../Avatar.tsx';
export { ModalPortal as PremiumModal } from '../ModalPortal.tsx';

