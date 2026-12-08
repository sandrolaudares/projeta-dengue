'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { bp } from '@/lib/base';

export function Relatorio() {
  const t = useTranslations();
  const locale = useLocale();
  const params = useSearchParams();
  const code = params.get('municipio') || '310620';
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    fetch(bp(`/data/mun/${code}.json`)).then((r) => r.json()).then(setD).catch(() => setD(null));
  }, [code]);
  const fmt = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: 1 });
  const en = locale === 'en';
  const p3 = d ? d.projecao.reduce((s: number, p: any) => s + p.p50, 0) : null;
  return (
    <article className="max-w-3xl mx-auto p-8 print:p-0">
      <button onClick={() => window.print()} className="btn btn-primary mb-4 print:hidden">{en ? 'Save as PDF' : 'Salvar em PDF'}</button>
      <h1 className="text-2xl font-bold">Dengue-MG — {d?.nome || code}</h1>
      <p className="text-sm mt-1">{t('app.funding')}</p>
      {!d && <p className="mt-4">{t('risk.sem_dado')}</p>}
      {d && (
        <div className="mt-4 space-y-2 text-sm">
          <p>{d.macro} · {d.regiao} · {en ? 'Population' : 'População'}: {d.pop ? fmt.format(d.pop) : '—'}</p>
          <p>{en ? 'Projected cases, next 3 months (median)' : 'Casos projetados, próximos 3 meses (mediana)'}: <strong>{p3 != null ? fmt.format(p3) : '—'}</strong></p>
          <p>{en ? '95% band (sum of monthly bands)' : 'Faixa de 95% (soma das faixas mensais)'}: {fmt.format(d.projecao.reduce((s: number, p: any) => s + p.p025, 0))} – {fmt.format(d.projecao.reduce((s: number, p: any) => s + p.p975, 0))}</p>
          <p>{en ? 'Incidence per 100,000, ages 0–19' : 'Incidência por 100 mil, 0–19 anos'}: {d.share_0_19 != null && d.pop_0_19 && p3 != null ? fmt.format((p3 * d.share_0_19) / d.pop_0_19 * 1e5) : '—'}</p>
          <p>{en ? 'Projected admissions' : 'Internações projetadas'}: {d.taxa_internacao != null && p3 != null ? fmt.format(p3 * d.taxa_internacao) : '—'}</p>
          <p>{en ? 'Mean AIH cost' : 'Custo médio da AIH'}: {d.custo_medio_aih != null ? `R$ ${fmt.format(d.custo_medio_aih)}` : '—'}</p>
          <p>{t('confidence.' + (d.confianca === 'baixa' ? 'baixa' : 'ok'))}</p>
          <h2 className="font-semibold pt-2">{en ? 'Scenarios (not the 3-month forecast)' : 'Cenários (não são a projeção de 3 meses)'}</h2>
          <p>{t('proj.base')}: {fmt.format(d.cenarios.base)} · {t('proj.otimista')}: {fmt.format(d.cenarios.otimista)} · {t('proj.critico')}: {fmt.format(d.cenarios.critico)}</p>
          <p className="text-xs text-gray-600 pt-4">{en
            ? 'Figures are model estimates from SINAN, SIH/SUS, IBGE Census 2022 and climate reanalysis. Bands are predictive intervals, not guarantees.'
            : 'Os números são estimativas do modelo a partir de SINAN, SIH/SUS, Censo IBGE 2022 e reanálise climática. As faixas são intervalos de previsão, não garantias.'}</p>
        </div>
      )}
    </article>
  );
}
