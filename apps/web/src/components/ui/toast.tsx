'use client';

import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

type ToastVariant = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, variant: ToastVariant = 'success') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setItems((prev) => [...prev.slice(-2), { id, message, variant }]);
      setTimeout(() => remove(id), 3800);
    },
    [remove],
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 lg:bottom-6"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role="status"
            className="animate-sheet-up pointer-events-auto flex max-w-md items-center gap-2.5 rounded-full border border-[var(--border-hairline)] bg-[var(--ink-primary)] px-4 py-2.5 text-sm font-medium text-[var(--bg-surface)] shadow-lg"
          >
            {item.variant === 'success' && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34B582]" />
            )}
            {item.variant === 'error' && (
              <AlertCircle className="h-4 w-4 shrink-0 text-[#F3997D]" />
            )}
            {item.variant === 'info' && <Info className="h-4 w-4 shrink-0 text-[#A5B4FC]" />}
            <span className="leading-snug">{item.message}</span>
            <button
              type="button"
              onClick={() => remove(item.id)}
              aria-label="Dismiss notification"
              className="ml-1 rounded-full p-0.5 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
