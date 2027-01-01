import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

let activeModalLocks = 0;
let previousBodyOverflow = '';

interface ModalPortalProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  align?: 'center' | 'bottom-sheet';
  zIndexClass?: string;
  children: ReactNode;
}

/**
 * Renders a modal directly into document.body via React Portal so ancestor
 * transforms, overflow clipping, or lower stacking contexts (sticky headers,
 * fixed bottom navigation) can never cover or misposition the dialog.
 * Handles scroll locking, Escape key dismissal, backdrop click, and focus restoration.
 */
export function ModalPortal({
  open,
  onClose,
  ariaLabel,
  align = 'bottom-sheet',
  zIndexClass = 'z-[100]',
  children,
}: ModalPortalProps) {
  const onCloseRef = useRef(onClose);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;

    if (activeModalLocks === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    activeModalLocks += 1;

    // Move keyboard focus inside the modal cleanly
    const raf = window.requestAnimationFrame(() => {
      const container = dialogRef.current;
      if (!container) return;
      const focusable = container.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable) focusable.focus({ preventScroll: true });
      else container.focus({ preventScroll: true });
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const nodes = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleKeyDown);
      activeModalLocks = Math.max(0, activeModalLocks - 1);
      if (activeModalLocks === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
      const prev = previousFocusRef.current;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`animate-fade-in fixed inset-0 ${zIndexClass} flex overscroll-contain bg-[#0F172A]/45 pt-safe ${
        align === 'bottom-sheet'
          ? 'items-end justify-center sm:items-center sm:p-6'
          : 'items-center justify-center p-4 sm:p-6'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={() => onCloseRef.current()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex w-full justify-center focus:outline-none"
      >
        {children}
      </div>
    </div>,
    document.body
  );
}
