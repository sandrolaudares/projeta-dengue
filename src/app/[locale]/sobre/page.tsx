import { setRequestLocale } from 'next-intl/server';
import { Sobre } from '@/components/Sobre';
import { bp } from '@/lib/base';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const messages = (await import(`../../../../messages/${locale}.json`)).default;
  return {
    title: messages.about.metaTitle,
    description: messages.about.metaDescription,
    alternates: {
      languages: { pt: bp('/pt/sobre'), en: bp('/en/about'), 'x-default': bp('/pt/sobre') },
    },
    openGraph: {
      title: messages.about.metaTitle,
      description: messages.about.metaDescription,
      locale: locale === 'en' ? 'en_US' : 'pt_BR',
    },
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <Sobre />;
}
