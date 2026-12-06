'use client';

import { useEffect, useRef, useState } from 'react';

type BottomSheetProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  closeLabel?: string;
  children: React.ReactNode;
  testId?: string;
};

export function BottomSheet({ open, title, onClose, closeLabel = 'Close', children, testId }: BottomSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const startY = useRef<number | null>(null);
  const [drag, setDrag] = useState(0);

  useEffect(() => {
    if (!open) {
      setDrag(0);
      return;
    }
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const id = window.setTimeout(() => closeRef.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  const onTouchStart = (event: React.TouchEvent) => {
    startY.current = event.touches[0].clientY;
  };
  const onTouchMove = (event: React.TouchEvent) => {
    if (startY.current == null) return;
    const dy = event.touches[0].clientY - startY.current;
    setDrag(Math.max(0, dy));
  };
  const onTouchEnd = () => {
    if (drag > 80) onClose();
    else setDrag(0);
    startY.current = null;
  };

  return (
    <div className="md:hidden fixed inset-0 z-30" data-testid={testId || 'mobile-sheet'}>
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/40"
        aria-label={closeLabel}
        data-testid="mobile-backdrop"
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-sheet-title"
        className="absolute left-0 right-0 bottom-0 max-h-[min(85vh,calc(100dvh-4rem))] bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden"
        style={{
          transform: drag ? `translateY(${drag}px)` : undefined,
          paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <div className="flex justify-center pt-2 pb-1 shrink-0" data-testid="mobile-sheet-handle">
          <span className="block w-10 h-1.5 rounded-full bg-gray-300" />
        </div>
        <div className="flex items-center gap-2 px-3 pb-2 border-b shrink-0">
          <h2 id="mobile-sheet-title" className="flex-1 text-base font-semibold px-1">{title}</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="flex items-center justify-center min-w-11 min-h-11 rounded-full hover:bg-gray-100"
            aria-label={closeLabel}
            data-testid="mobile-sheet-close"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto p-4 overscroll-contain">{children}</div>
      </div>
    </div>
  );
}

export function MapIconButton({
  label,
  active,
  onClick,
  testId,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={!!active}
      onClick={onClick}
      data-testid={testId}
      className={`flex items-center justify-center min-w-11 min-h-11 rounded-full shadow-lg border border-white/60 focus:outline-none focus:ring-2 focus:ring-primary-500 ${
        active ? 'bg-primary-600 text-white' : 'bg-white text-primary-800'
      }`}
    >
      {children}
    </button>
  );
}
