'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

export const SPLASH_STORAGE_KEY = 'dengue-mg-splash-dismissed';

export function SplashScreen() {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const enterRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(SPLASH_STORAGE_KEY) === '1') return;
    } catch {
      // If storage is blocked, still show the splash once in this mount.
    }
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    try {
      sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    } catch {
      /* ignore */
    }
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const id = window.setTimeout(() => enterRef.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const nodes = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hasAttribute('hidden') && el.tabIndex !== -1);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('keydown', onKey);
      previousFocus.current?.focus?.();
    };
  }, [open, close]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 sm:p-6 bg-slate-900/70 backdrop-blur-sm"
      onClick={close}
      data-testid="splash-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="splash-title"
        aria-describedby="splash-developed splash-funding"
        className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden outline-none"
        onClick={(event) => event.stopPropagation()}
        data-testid="splash-dialog"
      >
        <div className="bg-gradient-to-r from-primary-700 to-primary-900 text-white px-6 py-5 sm:px-8 sm:py-6">
          <p className="text-sm text-primary-100">{t('app.subtitle')}</p>
          <h1 id="splash-title" className="text-3xl sm:text-4xl font-bold tracking-tight mt-1">
            {t('app.title')}
          </h1>
        </div>
        <div className="px-6 py-5 sm:px-8 sm:py-6 space-y-4">
          <p id="splash-developed" className="text-base sm:text-lg text-gray-800 leading-relaxed">
            {t('splash.developed')}
          </p>
          <p id="splash-funding" className="text-sm text-gray-600 leading-relaxed">
            {t('app.funding')}
          </p>
          <button
            ref={enterRef}
            type="button"
            onClick={close}
            className="btn btn-primary w-full min-h-11 text-base"
            data-testid="splash-enter"
          >
            {t('splash.enter')}
          </button>
        </div>
      </div>
    </div>
  );
}
