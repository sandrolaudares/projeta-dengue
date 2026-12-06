import { setRequestLocale } from 'next-intl/server';
import { Didactic } from '@/components/Didactic';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <Didactic />;
}
