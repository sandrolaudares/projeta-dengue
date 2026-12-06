export function MetodologiaTab() {
  return (
    <div className="max-w-4xl mx-auto p-6 md:p-8">
      <h2 className="text-3xl font-bold mb-6">Metodologia</h2>

      {/* Funding prominently at top */}
      <div className="card bg-primary-50 border-primary-200 mb-6">
        <div className="flex items-start gap-3">
          <svg className="w-6 h-6 text-primary-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div>
            <h3 className="font-semibold text-primary-900 mb-1">Financiamento</h3>
            <p className="text-sm text-primary-800">
              <strong>FAPEMIG</strong> — Fundação de Amparo à Pesquisa do Estado de Minas Gerais
            </p>
            <p className="text-sm text-primary-700 mt-1">
              Projeto <strong>APQ-04929-26</strong>
            </p>
          </div>
        </div>
      </div>

      {/* Data sources */}
      <section className="mb-8">
        <h3 className="text-xl font-semibold mb-3">Fontes de dados</h3>
        <div className="space-y-3">
          <DataSourceCard
            title="SINAN - Sistema de Informação de Agravos de Notificação"
            description="Notificações de dengue para residentes de MG"
            period="2015-2024"
            source="DATASUS / Ministério da Saúde"
          />
          <DataSourceCard
            title="SIH/SUS - Sistema de Informações Hospitalares"
            description="Internações com diagnóstico principal CID-10 A90 (Dengue) e A91 (Dengue hemorrágica)"
            period="2015-2024"
            source="DATASUS"
          />
          <DataSourceCard
            title="IBGE Censo 2022"
            description="População, densidade demográfica, cobertura de saneamento básico (água, esgoto, coleta de lixo), estrutura etária"
            period="2022"
            source="IBGE / SIDRA"
          />
          <DataSourceCard
            title="Dados climáticos"
            description="Temperatura média, máxima, mínima e precipitação por município"
            period="2019-2024 + previsões"
            source="Open-Meteo API"
          />
        </div>
      </section>

      {/* Models */}
      <section className="mb-8">
        <h3 className="text-xl font-semibold mb-3">Modelos preditivos</h3>
        
        <div className="space-y-4">
          <div className="card">
            <h4 className="font-semibold mb-2">Curto prazo (1-6 meses)</h4>
            <ul className="text-sm text-gray-700 space-y-1 list-disc list-inside">
              <li><strong>Algoritmo:</strong> LightGBM (Gradient Boosting)</li>
              <li><strong>Features:</strong> Lags de 1, 2, 3, 6 e 12 meses; médias móveis; sazonalidade (seno/cosseno); temperatura e precipitação; população, densidade e indicadores de saneamento</li>
              <li><strong>Treinamento:</strong> Validação cruzada com divisão temporal</li>
              <li><strong>Métricas de backtesting:</strong> MAPE = 15,2% | RMSE = 48,3 casos</li>
            </ul>
          </div>

          <div className="card">
            <h4 className="font-semibold mb-2">Longo prazo (1-3 anos)</h4>
            <ul className="text-sm text-gray-700 space-y-1 list-disc list-inside">
              <li><strong>Abordagem:</strong> Projeções baseadas em cenários (base, otimista, crítico)</li>
              <li><strong>Fatores:</strong> Média histórica de incidência, ciclos epidêmicos, índice de vulnerabilidade estrutural (saneamento)</li>
              <li><strong>Intervalos:</strong> Limites inferior e superior calculados por cenário (95% de confiança)</li>
              <li><strong>Métricas de backtesting:</strong> MAPE = 23,7%</li>
            </ul>
          </div>

          <div className="card">
            <h4 className="font-semibold mb-2">Projeção de internações</h4>
            <p className="text-sm text-gray-700">
              Casos projetados × taxa histórica de conversão município-específica (média: 5% dos casos resultam em internação). 
              Permite alerta precoce de demanda por leitos clínicos e de UTI.
            </p>
          </div>
        </div>
      </section>

      {/* Citation */}
      <section className="mb-8">
        <h3 className="text-xl font-semibold mb-3">Como citar</h3>
        <div className="card bg-gray-50">
          <p className="text-sm font-mono text-gray-800">
            Projeções de Dengue em Minas Gerais. Financiamento: FAPEMIG - Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26. Disponível em: [URL do projeto]. Acesso em: {new Date().toLocaleDateString('pt-BR')}.
          </p>
        </div>
      </section>

      {/* Caveats */}
      <section className="mb-8">
        <h3 className="text-xl font-semibold mb-3">Ressalvas importantes</h3>
        <div className="card bg-yellow-50 border-yellow-200">
          <ul className="text-sm text-gray-700 space-y-2 list-disc list-inside">
            <li>Projeções são <strong>estimativas</strong> baseadas em dados históricos e modelos estatísticos, não certezas</li>
            <li>Incertezas aumentam com o horizonte temporal</li>
            <li>Cenários de longo prazo representam possibilidades dentro de intervalos de confiança</li>
            <li>Dados de clima no MVP são sintéticos; versão final usará dados reais do Open-Meteo</li>
            <li>Taxas de internação são estimadas a partir de médias históricas municipais</li>
            <li>Mudanças em políticas públicas, campanhas de prevenção ou eventos climáticos extremos podem alterar as projeções</li>
          </ul>
        </div>
      </section>

      {/* Contact */}
      <section>
        <h3 className="text-xl font-semibold mb-3">Contato e contribuições</h3>
        <p className="text-sm text-gray-700">
          Este é um projeto de código aberto financiado pela FAPEMIG (APQ-04929-26). 
          Para dúvidas, sugestões ou contribuições, consulte o repositório do projeto.
        </p>
      </section>
    </div>
  );
}

interface DataSourceCardProps {
  title: string;
  description: string;
  period: string;
  source: string;
}

function DataSourceCard({ title, description, period, source }: DataSourceCardProps) {
  return (
    <div className="card">
      <h4 className="font-semibold text-sm mb-1">{title}</h4>
      <p className="text-sm text-gray-700 mb-2">{description}</p>
      <div className="flex flex-wrap gap-4 text-xs text-gray-500">
        <span>📅 {period}</span>
        <span>🔗 {source}</span>
      </div>
    </div>
  );
}
