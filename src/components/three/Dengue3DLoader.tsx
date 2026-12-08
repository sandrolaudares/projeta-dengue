'use client';

import dynamic from 'next/dynamic';

const Dengue3D = dynamic(() => import('./Dengue3D').then((m) => m.Dengue3D), {
  ssr: false,
  loading: () => <div className="h-screen flex items-center justify-center text-gray-600">Dengue 3D — Minas Gerais…</div>,
});

export function Dengue3DLoader() {
  return <Dengue3D />;
}
