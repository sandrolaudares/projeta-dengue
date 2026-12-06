import { Suspense } from 'react';
import { setRequestLocale } from 'next-intl/server';
import { ProjetaApp } from '@/components/ProjetaApp';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Suspense fallback={<div className="p-8">…</div>}>
      <ProjetaApp />
    </Suspense>
  );
}
