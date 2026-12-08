import { NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { SplashScreen } from '@/components/SplashScreen';
import { bp } from '@/lib/base';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const messages = (await import(`../../../messages/${locale}.json`)).default;
  return {
    title: messages.meta.title,
    description: messages.meta.description,
    alternates: {
      languages: { pt: bp('/'), en: bp('/en'), 'x-default': bp('/') },
    },
    openGraph: { title: messages.meta.title, description: messages.meta.description, locale: locale === 'en' ? 'en_US' : 'pt_BR' },
  };
}

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!routing.locales.includes(locale as 'pt' | 'en')) notFound();
  setRequestLocale(locale);
  const messages = await getMessages();
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <NuqsAdapter>
        <SplashScreen />
        {children}
      </NuqsAdapter>
    </NextIntlClientProvider>
  );
}
