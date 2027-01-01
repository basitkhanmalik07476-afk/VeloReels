import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

type ToastVariant = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  title: string;
  message?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (title: string, variant?: ToastVariant, message?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const showToast = useCallback(
    (title: string, variant: ToastVariant = 'info', message?: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, message, variant }]);
      const timer = window.setTimeout(() => {
        dismiss(id);
      }, 4000);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-24 left-1/2 z-[130] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col gap-2 md:bottom-6 md:left-auto md:right-6 md:translate-x-0"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className="vr-toast-enter vr-glass-l3 vr-shadow-md pointer-events-auto flex items-start gap-3 rounded-2xl border border-[var(--vr-border)] px-3.5 py-3 text-[var(--vr-text)]"
          >
            {toast.variant === 'success' && (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#22C55E]/15 text-[#22C55E]">
                <CheckCircle2 className="h-4 w-4" strokeWidth={2} />
              </span>
            )}
            {toast.variant === 'error' && (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EF4444]/15 text-[#EF4444]">
                <AlertCircle className="h-4 w-4" strokeWidth={2} />
              </span>
            )}
            {toast.variant === 'info' && (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-[#60A5FA]">
                <Info className="h-4 w-4" strokeWidth={2} />
              </span>
            )}
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-sm font-semibold leading-snug text-[var(--vr-text)]">{toast.title}</p>
              {toast.message && (
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--vr-muted)]">{toast.message}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="vr-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--vr-muted)] transition-colors hover:bg-[#10B981]/15 hover:text-[var(--vr-text)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
