import { setRequestLocale } from 'next-intl/server';
import { Relatorio } from '@/components/Relatorio';
import { Suspense } from 'react';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Suspense fallback={<div className="p-8">…</div>}>
      <Relatorio />
    </Suspense>
  );
}
