'use client';

import { useEffect, useRef, useState } from 'react';
import type { TabId } from '@/types';

interface DengueMapProps {
  activeTab: TabId;
  selectedMunicipality: string | null;
  selectedRegion: string | null;
  horizon: string;
  onMunicipalityClick: (codigo: string) => void;
}

export function DengueMap({
  activeTab,
  selectedMunicipality,
  selectedRegion,
  horizon,
  onMunicipalityClick,
}: DengueMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Map initialization will go here
    // For now, show loading state
    const timer = setTimeout(() => setIsLoading(false), 1000);
    return () => clearTimeout(timer);
  }, []);

  if (isLoading) {
    return (
      <div className="w-full h-full bg-gray-100 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto mb-4" />
          <p className="text-gray-600">Carregando mapa...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full">
      {/* Map container */}
      <div ref={mapContainer} className="absolute inset-0" />

      {/* Map Legend */}
      <div className="absolute bottom-6 left-6 bg-white rounded-lg shadow-lg p-4 max-w-xs">
        <h4 className="font-semibold text-sm mb-2">Nível de risco</h4>
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-6 h-4 bg-risk-low rounded" />
            <span className="text-sm">Baixo</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-6 h-4 bg-risk-moderate rounded" />
            <span className="text-sm">Moderado</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-6 h-4 bg-risk-high rounded" />
            <span className="text-sm">Alto</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-6 h-4 bg-risk-critical rounded" />
            <span className="text-sm">Muito alto</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-6 h-4 bg-gray-200 rounded" />
            <span className="text-sm">Sem dado</span>
          </div>
        </div>
        <p className="text-xs text-gray-500 mt-2">
          Classificação por incidência projetada (casos/100k hab.)
        </p>
      </div>

      {/* Map placeholder with mock visualization */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="text-center bg-white/90 backdrop-blur-sm rounded-lg p-6 shadow-lg">
          <svg className="w-24 h-24 mx-auto mb-4 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
          </svg>
          <p className="text-gray-700 font-medium">Mapa de Minas Gerais</p>
          <p className="text-sm text-gray-500 mt-1">
            {activeTab === 'panorama' && 'Municípios com maior projeção de casos'}
            {activeTab === 'projecoes' && `Projeções para ${horizon}`}
            {activeTab === 'internacoes' && 'Projeção de internações'}
            {activeTab === 'vulnerabilidade' && 'Índice de vulnerabilidade'}
          </p>
        </div>
      </div>
    </div>
  );
}
