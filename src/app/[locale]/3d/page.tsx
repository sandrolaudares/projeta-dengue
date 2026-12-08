import { setRequestLocale } from 'next-intl/server';
import { Dengue3DLoader } from '@/components/three/Dengue3DLoader';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const en = locale === 'en';
  return {
    title: 'Dengue 3D — Minas Gerais',
    description: en
      ? '3D terrain of Minas Gerais with a water-accumulation susceptibility layer (hypothesis of possible breeding sites), flyovers and topographic profiles.'
      : 'Relevo 3D de Minas Gerais com a suscetibilidade ao acúmulo de água (hipótese de possíveis focos), sobrevoos e perfil topográfico.',
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <Dengue3DLoader />;
}
