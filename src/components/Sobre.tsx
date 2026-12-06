'use client';

import { useLocale, useTranslations } from 'next-intl';

export function Sobre() {
  const t = useTranslations();
  const locale = useLocale();
  const howHref = locale === 'en' ? '/en/como-calculamos' : '/pt/como-calculamos';
  const homeHref = locale === 'en' ? '/en' : '/';
  const other = locale === 'en' ? 'pt' : 'en';
  const otherHref = locale === 'en' ? '/pt/sobre' : '/en/about';

  return (
    <article className="max-w-3xl mx-auto p-4 md:p-8 space-y-6" data-testid="about-page">
      <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm" aria-label={locale === 'en' ? 'Page' : 'Página'}>
        <a href={homeHref} className="font-semibold text-primary-700 underline underline-offset-2">{t('app.title')}</a>
        <a href={howHref} className="text-primary-700 underline underline-offset-2">{t('panel.how')}</a>
        <a href={otherHref} className="ml-auto px-2 py-1 rounded bg-gray-100 font-semibold" hrefLang={other}>
          {other.toUpperCase()}
        </a>
      </nav>
      <header className="space-y-3">
        <h1 className="text-3xl font-bold">{t('about.title')}</h1>
        <p className="text-lg text-gray-800 leading-relaxed">{t('about.lead')}</p>
      </header>
      <section className="card space-y-3">
        <p className="text-gray-800 leading-relaxed">{t('about.description')}</p>
        <p className="text-sm text-gray-600 leading-relaxed">{t('app.funding')}</p>
        <p>
          <a href={howHref} className="text-primary-700 underline underline-offset-2" data-testid="about-how-link">
            {t('about.how')}
          </a>
        </p>
      </section>
      <p>
        <a href={homeHref} className="text-primary-700 underline underline-offset-2">{t('about.home')}</a>
      </p>
    </article>
  );
}
