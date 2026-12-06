import { Suspense } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { ProjetaApp } from '@/components/ProjetaApp';
import { SplashScreen } from '@/components/SplashScreen';
import pt from '../../messages/pt.json';

export default function Page() {
  return (
    <NextIntlClientProvider locale="pt" messages={pt}>
      <NuqsAdapter>
        <SplashScreen />
        <Suspense fallback={<div className="p-8">…</div>}>
          <ProjetaApp />
        </Suspense>
      </NuqsAdapter>
    </NextIntlClientProvider>
  );
}
