'use client';

import { useState } from 'react';

interface MunicipalityPanelProps {
  municipalityCode: string;
  onClose: () => void;
}

type SubTab = 'resumo' | 'serie-temporal' | 'internacoes' | 'perfil-censo';

export function MunicipalityPanel({ municipalityCode, onClose }: MunicipalityPanelProps) {
  const [activeSubTab, setActiveSubTab] = useState<SubTab>('resumo');

  // Mock data - will be loaded from API
  const municipality = {
    nome: 'Belo Horizonte',
    populacao: 2315560,
    casos_recentes: 1245,
    incidencia_atual: 53.7,
    projecao_3m: 1850,
    risco: 'alto' as const,
  };

  return (
    <>
      {/* Desktop: Side panel */}
      <div className="hidden md:block absolute top-0 right-0 w-96 h-full bg-white shadow-2xl border-l border-gray-200 overflow-hidden flex flex-col z-10">
        <PanelContent
          municipality={municipality}
          activeSubTab={activeSubTab}
          onSubTabChange={setActiveSubTab}
          onClose={onClose}
        />
      </div>

      {/* Mobile: Bottom sheet */}
      <div className="md:hidden fixed inset-x-0 bottom-0 bg-white rounded-t-2xl shadow-2xl max-h-[80vh] overflow-hidden flex flex-col z-20">
        <PanelContent
          municipality={municipality}
          activeSubTab={activeSubTab}
          onSubTabChange={setActiveSubTab}
          onClose={onClose}
          mobile
        />
      </div>
    </>
  );
}

interface PanelContentProps {
  municipality: any;
  activeSubTab: SubTab;
  onSubTabChange: (tab: SubTab) => void;
  onClose: () => void;
  mobile?: boolean;
}

function PanelContent({ municipality, activeSubTab, onSubTabChange, onClose, mobile }: PanelContentProps) {
  const subTabs: { id: SubTab; label: string }[] = [
    { id: 'resumo', label: 'Resumo' },
    { id: 'serie-temporal', label: 'Série temporal' },
    { id: 'internacoes', label: 'Internações' },
    { id: 'perfil-censo', label: 'Perfil Censo' },
  ];

  return (
    <>
      {/* Header */}
      <div className="p-4 border-b border-gray-200 flex-shrink-0">
        <div className="flex items-start justify-between mb-3">
          <div>
            <h3 className="font-bold text-lg">{municipality.nome}</h3>
            <p className="text-sm text-gray-500">
              População: {municipality.populacao.toLocaleString('pt-BR')} hab.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-gray-100 transition-colors"
            aria-label="Fechar painel"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="flex gap-1 overflow-x-auto scrollbar-hide">
          {subTabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => onSubTabChange(tab.id)}
              className={`px-3 py-1.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeSubTab === tab.id
                  ? 'bg-primary-100 text-primary-700'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeSubTab === 'resumo' && (
          <div className="space-y-4">
            {/* Key metrics */}
            <div className="grid grid-cols-2 gap-3">
              <MetricCard
                label="Casos recentes"
                value={municipality.casos_recentes.toLocaleString('pt-BR')}
                subtitle="Últimos 30 dias"
              />
              <MetricCard
                label="Incidência"
                value={municipality.incidencia_atual.toFixed(1)}
                subtitle="Por 100k hab."
              />
              <MetricCard
                label="Projeção 3 meses"
                value={municipality.projecao_3m.toLocaleString('pt-BR')}
                subtitle="Casos esperados"
              />
              <MetricCard
                label="Nível de risco"
                value={
                  municipality.risco === 'baixo' ? 'Baixo' :
                  municipality.risco === 'moderado' ? 'Moderado' :
                  municipality.risco === 'alto' ? 'Alto' : 'Muito alto'
                }
                subtitle="Classificação"
                valueColor={
                  municipality.risco === 'baixo' ? 'text-risk-low' :
                  municipality.risco === 'moderado' ? 'text-risk-moderate' :
                  municipality.risco === 'alto' ? 'text-risk-high' : 'text-risk-critical'
                }
              />
            </div>

            {/* Alert if high risk */}
            {municipality.risco === 'alto' || municipality.risco === 'critico' && (
              <div className="bg-orange-50 border border-orange-200 rounded-lg p-3">
                <div className="flex items-start gap-2">
                  <svg className="w-5 h-5 text-orange-600 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <div>
                    <h4 className="font-medium text-orange-900 text-sm">Alerta de demanda por leitos</h4>
                    <p className="text-sm text-orange-700 mt-1">
                      Projeção indica possível aumento de internações. Recomenda-se monitoramento da capacidade hospitalar.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeSubTab === 'serie-temporal' && (
          <div className="text-center py-8 text-gray-500">
            <svg className="w-16 h-16 mx-auto mb-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            <p>Gráfico de série temporal</p>
            <p className="text-sm mt-1">Histórico e projeções</p>
          </div>
        )}

        {activeSubTab === 'internacoes' && (
          <div className="text-center py-8 text-gray-500">
            <svg className="w-16 h-16 mx-auto mb-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
            </svg>
            <p>Dados de internações</p>
            <p className="text-sm mt-1">SIH/SUS - CID A90/A91</p>
          </div>
        )}

        {activeSubTab === 'perfil-censo' && (
          <div className="text-center py-8 text-gray-500">
            <svg className="w-16 h-16 mx-auto mb-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
            </svg>
            <p>Perfil do município</p>
            <p className="text-sm mt-1">IBGE Censo 2022</p>
          </div>
        )}
      </div>
    </>
  );
}

interface MetricCardProps {
  label: string;
  value: string;
  subtitle: string;
  valueColor?: string;
}

function MetricCard({ label, value, subtitle, valueColor = 'text-gray-900' }: MetricCardProps) {
  return (
    <div className="card">
      <div className="text-xs text-gray-500 mb-1">{label}</div>
      <div className={`text-2xl font-bold ${valueColor}`}>{value}</div>
      <div className="text-xs text-gray-500 mt-0.5">{subtitle}</div>
    </div>
  );
}
