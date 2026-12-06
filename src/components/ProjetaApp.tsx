'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryState, parseAsString } from 'nuqs';
import {
  Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid,
} from 'recharts';
import { DengueMap } from '@/components/Map/DengueMap';
import {
  RISK_COLOR, defaultMetricForTab, viewMetrics,
  type HorizonId, type MapLevel, type MapMetric, type ScenarioId,
} from '@/lib/mapView';

type Mun = {
  codigo: string; nome: string; pop: number | null; pop_0_19: number | null; pop_10_14: number | null;
  macro: string | null; regiao: string | null; agua: number | null; esgoto: number | null; lixo: number | null;
  densidade: number | null; inc3: number | null; proj3: number | null; risco: string; confianca: string;
  anual: number | null; taxa_internacao: number | null; internacoes3: number | null; vuln: number | null;
  confianca_motivo: string[]; mae: number | null; nrmse: number | null;
};
type Serie = {
  codigo: string; nome: string; pop: number | null; pop_0_19: number | null; pop_10_14: number | null;
  macro: string | null; regiao: string | null; agua: number | null; esgoto: number | null; lixo: number | null;
  densidade: number | null; p60: number | null;
  historico: { ano: number; mes: number; casos: number; casos_0_19: number; inc: number | null; inc_0_19: number | null; internacoes: number | null; custo: number | null }[];
  projecao: { h: number; ano: number; mes: number; p50: number; p25: number; p75: number; p10: number; p90: number; p025: number; p975: number; casos_0_19_p50: number | null; inc_p50: number | null }[];
  cenarios: { base: number; otimista: number; critico: number };
  taxa_internacao: number | null; custo_medio_aih: number | null; dias_medios: number | null;
  share_0_19: number | null; confianca: string; confianca_motivo: string[]; mae: number | null; nrmse: number | null;
};
type Assumptions = {
  vacina_cobertura: number; vacina_doses: number; ace_imoveis_por_agente: number;
  fumigacao_kits_por_1000_casos: number; elasticidade_esgoto_pp: number;
};

const TABS = ['panorama', 'projecoes', 'internacoes', 'vulnerabilidade', 'comparar', 'consultas', 'metodologia'] as const;
type Tab = (typeof TABS)[number];

export function ProjetaApp() {
  const t = useTranslations();
  const locale = useLocale();
  const fmt = useMemo(() => new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: 1 }), [locale]);
  const [tab, setTab] = useQueryState('tab', parseAsString.withDefault('panorama'));
  const [mun, setMun] = useQueryState('municipio', parseAsString);
  const [macro, setMacro] = useQueryState('macro', parseAsString);
  const [horizon, setHorizon] = useQueryState('h', parseAsString.withDefault('3m'));
  const [nivel, setNivel] = useQueryState('nivel', parseAsString.withDefault('municipio'));
  const [cenario, setCenario] = useQueryState('cenario', parseAsString.withDefault('base'));
  const [ind, setInd] = useQueryState('ind', parseAsString);
  const [list, setList] = useState<Mun[] | null>(null);
  const [detail, setDetail] = useState<Serie | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const [cov, setCov] = useState<any[]>([]);
  const [assumptions, setAssumptions] = useState<Assumptions | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState('resumo');
  const [cmp, setCmp] = useState<string>('');
  const [cmpDetail, setCmpDetail] = useState<Serie | null>(null);
  const [qMin, setQMin] = useState('');
  const [qMax, setQMax] = useState('');
  const [qInd, setQInd] = useState<'inc' | 'cases' | 'risk'>('inc');
  const [priceDose, setPriceDose] = useState('');
  const [priceKit, setPriceKit] = useState('');
  const [cover, setCover] = useState(0.8);
  const [esgotoExtra, setEsgotoExtra] = useState(0);
  useEffect(() => {
    fetch('/data/municipios.json').then((r) => r.json()).then(setList).catch(() => setList([]));
    fetch('/data/metadata.json').then((r) => r.json()).then(setMeta).catch(() => setMeta(null));
    fetch('/data/covariates.json').then((r) => r.json()).then(setCov).catch(() => setCov([]));
    fetch('/data/assumptions.json').then((r) => r.json()).then((a) => { setAssumptions(a); setCover(a.vacina_cobertura); }).catch(() => setAssumptions(null));
  }, []);

  useEffect(() => {
    if (!mun) { setDetail(null); return; }
    fetch(`/data/mun/${mun}.json`).then((r) => r.ok ? r.json() : null).then(setDetail).catch(() => setDetail(null));
  }, [mun]);
  useEffect(() => {
    if (!cmp) { setCmpDetail(null); return; }
    fetch(`/data/mun/${cmp}.json`).then((r) => r.ok ? r.json() : null).then(setCmpDetail).catch(() => setCmpDetail(null));
  }, [cmp]);

  const filtered = useMemo(() => (list || []).filter((m) => !macro || m.macro === macro), [list, macro]);
  const macros = useMemo(() => Array.from(new Set((list || []).map((m) => m.macro).filter(Boolean))) as string[], [list]);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return (list || []).filter((m) => m.nome.toLowerCase().includes(s) || m.codigo.includes(s)).slice(0, 8);
  }, [q, list]);
  const mapHorizon = ((horizon === '6m' || horizon === '1a' || horizon === '2a' || horizon === '3a') ? horizon : '3m') as HorizonId;
  const mapScenario = ((cenario === 'otimista' || cenario === 'critico') ? cenario : 'base') as ScenarioId;
  const mapLevel = ((nivel === 'regiao' || nivel === 'macro') ? nivel : 'municipio') as MapLevel;
  const active = (tab || 'panorama') as Tab;
  const mapMetric = ((ind === 'risco' || ind === 'inc' || ind === 'casos' || ind === 'internacoes' || ind === 'vulnerabilidade')
    ? ind
    : defaultMetricForTab(active)) as MapMetric;
  const views = useMemo(
    () => filtered.map((m) => ({ m, v: viewMetrics(m, mapHorizon, mapScenario) })),
    [filtered, mapHorizon, mapScenario],
  );
  const high = views.filter((x) => x.v.risco === 'alto' || x.v.risco === 'muito_alto').length;
  const top = [...views].filter((x) => x.v.inc != null).sort((a, b) => (b.v.inc || 0) - (a.v.inc || 0)).slice(0, 12);

  const other = locale === 'pt' ? 'en' : 'pt';

  function exportCsv() {
    const rows = queryRows();
    const headers = locale === 'en'
      ? ['code', 'name', 'macro', 'region', 'incidence_3m_per_100k', 'projected_cases_3m', 'risk', 'confidence']
      : ['codigo', 'nome', 'macrorregiao', 'regiao', 'incidencia_3m_por_100mil', 'casos_projetados_3m', 'risco', 'confianca'];
    const lines = [headers.join(',')].concat(rows.map((m) =>
      [m.codigo, `"${m.nome}"`, `"${m.macro || ''}"`, `"${m.regiao || ''}"`, m.inc3 ?? '', m.proj3 ?? '', m.risco, m.confianca].join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'projeta-dengue.csv';
    a.click();
  }

  function queryRows() {
    return filtered.filter((m) => {
      const v = qInd === 'cases' ? m.proj3 : qInd === 'inc' ? m.inc3 : null;
      if (qInd === 'risk') return true;
      if (v == null) return false;
      if (qMin && v < Number(qMin)) return false;
      if (qMax && v > Number(qMax)) return false;
      return true;
    });
  }
  const consultaCodes = useMemo(() => {
    if (active !== 'consultas') return null;
    return new Set(queryRows().map((r) => r.codigo));
  }, [active, filtered, qInd, qMin, qMax]);

  const doses = detail?.pop_10_14 ? Math.round(detail.pop_10_14 * cover * (assumptions?.vacina_doses || 2)) : null;
  const kits = detail ? Math.round((detail.projecao.reduce((s, p) => s + p.p50, 0) / 1000) * (assumptions?.fumigacao_kits_por_1000_casos || 15)) : null;
  const hosp = detail && detail.taxa_internacao != null && detail.custo_medio_aih != null
    ? detail.projecao.reduce((s, p) => s + p.p50, 0) * detail.taxa_internacao * detail.custo_medio_aih : null;
  const sens = assumptions ? Math.max(-0.3, esgotoExtra * assumptions.elasticidade_esgoto_pp) : 0;

  return (
    <div className="flex flex-col h-screen">
      <header className="bg-gradient-to-r from-primary-700 to-primary-900 text-white">
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl md:text-2xl font-bold">{t('app.title')}</h1>
            <p className="text-primary-100 text-sm">{t('app.subtitle')}</p>
          </div>
          <div className="flex items-center gap-2">
            <a href={locale === 'en' ? '/en/about' : '/pt/sobre'} className="text-sm underline underline-offset-2">{t('about.nav')}</a>
            <a href={locale === 'en' ? '/en/como-calculamos' : '/pt/como-calculamos'} className="text-sm underline underline-offset-2">{t('panel.how')}</a>
            <a href={locale === 'pt' ? '/en' : '/'} className="px-2 py-1 rounded bg-white/15 font-semibold" hrefLang={other}>
              {other.toUpperCase()}
            </a>
          </div>
        </div>
      </header>
      <nav className="hidden md:flex gap-1 px-2 bg-white border-b overflow-x-auto" aria-label="tabs">
        {TABS.map((id) => (
          <button key={id} onClick={() => setTab(id)} className={`px-3 py-2 text-sm font-medium border-b-2 ${active === id ? 'border-primary-600 text-primary-700' : 'border-transparent text-gray-600'}`} aria-current={active === id ? 'page' : undefined}>
            {t(`tabs.${id}`)}
          </button>
        ))}
      </nav>
      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        <aside className="md:w-80 bg-white border-r p-3 space-y-3 overflow-y-auto">
          <label className="block text-sm font-medium">{t('search.label')}
            <input className="input mt-1" value={q} placeholder={t('search.placeholder')} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} aria-autocomplete="list" />
          </label>
          {open && hits.length > 0 && (
            <ul className="border rounded-lg bg-white shadow max-h-48 overflow-auto" role="listbox">
              {hits.map((m) => (
                <li key={m.codigo}><button className="w-full text-left px-3 py-2 hover:bg-primary-50" onClick={() => { setMun(m.codigo); setQ(m.nome); setOpen(false); }}>{m.nome}</button></li>
              ))}
            </ul>
          )}
          <label className="block text-sm font-medium">{t('region.label')}
            <select className="input mt-1" value={macro || ''} onChange={(e) => setMacro(e.target.value || null)} data-testid="map-macro">
              <option value="">{t('region.all')}</option>
              {macros.sort().map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">{t('map.level')}
            <select className="input mt-1" value={mapLevel} onChange={(e) => setNivel(e.target.value)} data-testid="map-level">
              <option value="municipio">{t('map.municipio')}</option>
              <option value="regiao">{t('map.regiao')}</option>
              <option value="macro">{t('map.macro')}</option>
            </select>
          </label>
          <div>
            <div className="text-sm font-medium mb-1">{t('horizon.label')}</div>
            <div className="flex flex-wrap gap-1">
              {[['3m', 'm3'], ['6m', 'm6'], ['1a', 'y1'], ['2a', 'y2'], ['3a', 'y3']].map(([id, key]) => (
                <button key={id} onClick={() => setHorizon(id)} aria-pressed={horizon === id} className={`px-2 py-1 rounded text-sm ${horizon === id ? 'bg-primary-600 text-white' : 'bg-gray-100'}`}>{t(`horizon.${key}`)}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-sm font-medium mb-1">{t('proj.titleCenario')}</div>
            <div className="flex flex-wrap gap-1">
              {(['base', 'otimista', 'critico'] as const).map((id) => (
                <button key={id} onClick={() => setCenario(id)} aria-pressed={mapScenario === id} className={`px-2 py-1 rounded text-sm ${mapScenario === id ? 'bg-primary-600 text-white' : 'bg-gray-100'}`}>{t(`proj.${id}`)}</button>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-1">{t('proj.note')}</p>
          </div>
          <label className="block text-sm font-medium">{t('map.metric')}
            <select className="input mt-1" value={mapMetric} onChange={(e) => setInd(e.target.value)} data-testid="map-metric">
              <option value="risco">{t('map.metricRisk')}</option>
              <option value="inc">{t('map.metricInc')}</option>
              <option value="casos">{t('map.metricCases')}</option>
              <option value="internacoes">{t('map.metricHosp')}</option>
              <option value="vulnerabilidade">{t('map.metricVuln')}</option>
            </select>
          </label>
          {active === 'consultas' && (
            <div className="card space-y-2">
              <div className="font-medium">{t('query.title')}</div>
              <select className="input" value={qInd} onChange={(e) => setQInd(e.target.value as any)}>
                <option value="inc">{t('query.inc')}</option>
                <option value="cases">{t('query.cases')}</option>
                <option value="risk">{t('query.risk')}</option>
              </select>
              <div className="flex gap-2">
                <input className="input" placeholder={t('query.min')} value={qMin} onChange={(e) => setQMin(e.target.value)} />
                <input className="input" placeholder={t('query.max')} value={qMax} onChange={(e) => setQMax(e.target.value)} />
              </div>
              <button className="btn btn-secondary w-full" onClick={exportCsv}>{t('query.export')}</button>
            </div>
          )}
        </aside>
        <div className="flex-1 relative min-h-[50vh]">
          {active !== 'metodologia' && (
            <DengueMap
              level={mapLevel}
              metric={mapMetric}
              horizon={mapHorizon}
              scenario={mapScenario}
              macro={macro}
              selectedMunicipality={mun}
              allowedCodes={consultaCodes}
              onFeatureClick={(info) => {
                if (info.level === 'municipio' && info.codigo) setMun(info.codigo);
                else if (info.level === 'macro' && info.codigo) setMacro(info.codigo);
                else if (info.level === 'regiao' && info.macro) setMacro(info.macro);
              }}
            />
          )}
          {active !== 'metodologia' && (
            <div className="absolute bottom-4 left-4 bg-white rounded-lg shadow p-3 text-sm max-w-xs z-10 pointer-events-none">
              <div className="font-semibold mb-1">{t(`legend.title_${mapMetric}`)}</div>
              {mapMetric === 'risco' || mapMetric === 'inc' ? (
                (['baixo', 'moderado', 'alto', 'muito_alto', 'sem_dado'] as const).map((k) => (
                  <div key={k} className="flex items-center gap-2"><span className="w-5 h-3 rounded" style={{ background: RISK_COLOR[k] }} />{t(`risk.${k}`)}</div>
                ))
              ) : (
                <p className="text-xs text-gray-600">{t(`legend.scale_${mapMetric}`)}</p>
              )}
              <p className="text-xs text-gray-500 mt-1">{mapHorizon === '3m' ? t('legend.hint') : t('legend.hintScenario')}</p>
            </div>
          )}
          {active === 'panorama' && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 w-[min(640px,92%)] pointer-events-none">
              <div className="card pointer-events-auto">
                <h2 className="font-bold text-lg">{t('panorama.question')}</h2>
                <p className="text-3xl font-bold text-primary-700 mt-1">{list ? high : '…'} <span className="text-base font-medium text-gray-600">{t('panorama.high')}</span></p>
              </div>
            </div>
          )}
          {active === 'metodologia' && (
            <div className="absolute inset-0 overflow-y-auto bg-gray-50 p-4 md:p-8">
              <Metodologia t={t} meta={meta} cov={cov} locale={locale} />
            </div>
          )}
          {active === 'consultas' && (
            <div className="absolute top-3 right-3 w-80 max-h-[70%] overflow-auto card pointer-events-auto text-sm">
              <div className="font-semibold mb-2">{queryRows().length} {t('query.rows')}</div>
              {queryRows().slice(0, 30).map((m) => (
                <button key={m.codigo} className="w-full text-left py-1 border-b hover:bg-gray-50" onClick={() => setMun(m.codigo)}>
                  {m.nome} <span className="text-gray-500">{m.inc3 ?? '—'}</span>
                </button>
              ))}
            </div>
          )}
          {mun && active !== 'metodologia' && (
            <MunPanel
              detail={detail} t={t} fmt={fmt} sub={sub} setSub={setSub} onClose={() => setMun(null)}
              horizon={horizon || '3m'} sens={sens} esgotoExtra={esgotoExtra} setEsgotoExtra={setEsgotoExtra}
              doses={doses} kits={kits} hosp={hosp} priceDose={priceDose} setPriceDose={setPriceDose}
              priceKit={priceKit} setPriceKit={setPriceKit} cover={cover} setCover={setCover} assumptions={assumptions}
              locale={locale}
            />
          )}
          {active === 'comparar' && (
            <div className="absolute top-3 right-3 w-96 card pointer-events-auto space-y-2">
              <h3 className="font-semibold">{t('compare.title')}</h3>
              <select className="input" value={cmp} onChange={(e) => setCmp(e.target.value)}>
                <option value="">{t('compare.b')}</option>
                {(list || []).slice().sort((a, b) => a.nome.localeCompare(b.nome)).map((m) => <option key={m.codigo} value={m.codigo}>{m.nome}</option>)}
              </select>
              {detail && cmpDetail && (
                <table className="w-full text-sm">
                  <thead><tr><th></th><th>{detail.nome}</th><th>{cmpDetail.nome}</th></tr></thead>
                  <tbody>
                    <tr><td>{t('query.inc')}</td><td>{fmt.format(detail.projecao.reduce((s, p) => s + (p.inc_p50 || 0), 0))}</td><td>{fmt.format(cmpDetail.projecao.reduce((s, p) => s + (p.inc_p50 || 0), 0))}</td></tr>
                    <tr><td>{t('vuln.esgoto')}</td><td>{detail.esgoto ?? '—'}</td><td>{cmpDetail.esgoto ?? '—'}</td></tr>
                    <tr><td>{t('vuln.lixo')}</td><td>{detail.lixo ?? '—'}</td><td>{cmpDetail.lixo ?? '—'}</td></tr>
                  </tbody>
                </table>
              )}
            </div>
          )}
          {active === 'panorama' && (
            <ol className="absolute bottom-4 right-4 w-72 max-h-64 overflow-auto card text-sm pointer-events-auto">
              <div className="font-semibold mb-1">{t('panorama.top')}</div>
              {top.map(({ m, v }, i) => (
                <li key={m.codigo}><button className="w-full text-left py-0.5 hover:underline" onClick={() => setMun(m.codigo)}>{i + 1}. {m.nome} — {fmt.format(v.inc || 0)}</button></li>
              ))}
            </ol>
          )}
        </div>
      </div>
      <nav className="md:hidden border-t bg-white overflow-x-auto flex" aria-label="tabs">
        {TABS.map((id) => (
          <button key={id} onClick={() => setTab(id)} className={`px-3 py-2 text-xs whitespace-nowrap ${active === id ? 'text-primary-700 font-semibold' : 'text-gray-600'}`}>{t(`tabs.${id}`)}</button>
        ))}
      </nav>
      <footer className="bg-gray-800 text-gray-200 text-xs px-4 py-2">{t('app.funding')}</footer>
    </div>
  );
}

function MunPanel(props: any) {
  const { detail, t, fmt, sub, setSub, onClose, horizon, sens, doses, kits, hosp, priceDose, setPriceDose, priceKit, setPriceKit, cover, setCover, esgotoExtra, setEsgotoExtra, assumptions, locale } = props;
  if (!detail) return <aside className="absolute right-0 top-0 h-full w-full md:w-96 bg-white shadow-xl p-4">…</aside>;
  const projCases = detail.projecao.reduce((s: number, p: any) => s + p.p50, 0) * (1 + sens);
  const years = horizon === '6m' ? 0.5 : horizon === '1a' ? 1 : horizon === '2a' ? 2 : horizon === '3a' ? 3 : null;
  const scenario = years ? detail.cenarios.base * years : projCases;
  const chart = [
    ...detail.historico.slice(-24).map((h: any) => ({ x: `${h.ano}-${String(h.mes).padStart(2, '0')}`, casos: h.casos, inf: null, sup: null })),
    ...detail.projecao.map((p: any) => ({ x: `${p.ano}-${String(p.mes).padStart(2, '0')}`, casos: null, inf: p.p50, sup: p.p975 })),
  ];
  return (
    <aside className="absolute right-0 top-0 bottom-0 md:bottom-auto md:h-full w-full md:w-[26rem] bg-white shadow-2xl border-l z-20 flex flex-col max-h-[85vh] md:max-h-none">
      <div className="p-3 border-b">
        <div className="flex justify-between gap-2">
          <div>
            <h2 className="font-bold text-lg">{detail.nome}</h2>
            <p className="text-xs text-gray-500">{detail.macro} · {detail.regiao}</p>
          </div>
          <button onClick={onClose} aria-label={t('panel.close')} className="px-2">×</button>
        </div>
        <div className="flex gap-1 mt-2 overflow-x-auto text-sm">
          {['resumo', 'serie', 'internacoes', 'censo', 'insumos'].map((id) => (
            <button key={id} onClick={() => setSub(id)} className={`px-2 py-1 rounded ${sub === id ? 'bg-primary-100 text-primary-800' : ''}`}>{t(`panel.${id}`)}</button>
          ))}
        </div>
        <a href={`${locale === 'en' ? '/en' : '/pt'}/relatorio?municipio=${detail.codigo}`} className="text-xs text-primary-700 underline">{locale === 'en' ? 'PDF report' : 'Relatório PDF'}</a>
        {' · '}
        <a href={locale === 'en' ? '/en/como-calculamos' : '/pt/como-calculamos'} className="text-xs text-primary-700 underline">{t('panel.how')}</a>
      </div>
      <div className="p-3 overflow-y-auto text-sm space-y-3">
        {detail.confianca === 'baixa' && (
          <div className="bg-amber-50 border border-amber-200 rounded p-2">
            <strong>{t('confidence.baixa')}</strong>
            <ul className="list-disc ml-4">{detail.confianca_motivo.map((k: string) => <li key={k}>{t(`confidence.${k}`)}</li>)}</ul>
          </div>
        )}
        {sub === 'resumo' && (
          <>
            <p>{t('query.cases')}: <strong>{fmt.format(scenario)}</strong></p>
            <p>{locale === 'en' ? 'Incidence, ages 0–19 (share of projected cases)' : 'Incidência 0–19 (parte dos casos projetados)'}: <strong>{detail.share_0_19 != null && detail.pop_0_19 ? fmt.format((projCases * detail.share_0_19) / detail.pop_0_19 * 1e5) : t('risk.sem_dado')}</strong></p>
            <p>{t('risk.' + (detail.pop && projCases != null ? (projCases / detail.pop * 1e5 < 50 ? 'baixo' : projCases / detail.pop * 1e5 < 150 ? 'moderado' : projCases / detail.pop * 1e5 < 400 ? 'alto' : 'muito_alto') : 'sem_dado'))}</p>
            <label className="block">{locale === 'en' ? 'What-if: extra sewage coverage (percentage points)' : 'E se: esgoto adequado a mais (pontos percentuais)'}
              <input type="range" min={0} max={20} value={esgotoExtra} onChange={(e) => setEsgotoExtra(Number(e.target.value))} className="w-full" />
              <span>{esgotoExtra} pp → {(sens * 100).toFixed(1)}%</span>
            </label>
          </>
        )}
        {sub === 'serie' && (
          <div className="h-56">
            <ResponsiveContainer>
              <LineChart data={chart}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="x" hide />
                <YAxis />
                <Tooltip />
                <Line dataKey="casos" stroke="#1d4ed8" dot={false} name={locale === 'en' ? 'Observed' : 'Observado'} />
                <Line dataKey="inf" stroke="#ea580c" dot={false} name="p50" />
                <Line dataKey="sup" stroke="#fdba74" dot={false} name="p97.5" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        {sub === 'internacoes' && (
          <>
            <p>{t('hosp.rate')}: {detail.taxa_internacao ?? t('risk.sem_dado')}</p>
            <p>{t('hosp.cost')}: {detail.custo_medio_aih != null ? fmt.format(detail.custo_medio_aih) : t('risk.sem_dado')}</p>
            <p>{t('hosp.days')}: {detail.dias_medios ?? t('risk.sem_dado')}</p>
            <p>{t('hosp.alert')}: {detail.taxa_internacao != null ? fmt.format(projCases * detail.taxa_internacao) : t('risk.sem_dado')}</p>
            <p className="text-gray-600">{t('hosp.alertBody')}</p>
          </>
        )}
        {sub === 'censo' && (
          <>
            <p>{t('vuln.agua')}: {detail.agua ?? '—'}</p>
            <p>{t('vuln.esgoto')}: {detail.esgoto ?? '—'}</p>
            <p>{t('vuln.lixo')}: {detail.lixo ?? '—'}</p>
            <p>{t('vuln.dens')}: {detail.densidade ?? '—'}</p>
            <p>{t('vuln.p60')}: {detail.p60 ?? '—'}%</p>
          </>
        )}
        {sub === 'insumos' && (
          <div className="space-y-2">
            <p>{t('insumos.doses')}: <strong>{doses ?? '—'}</strong></p>
            <p>{t('insumos.kits')}: <strong>{kits ?? '—'}</strong></p>
            <p>{t('insumos.hospCost')}: <strong>{hosp != null ? fmt.format(hosp * (1 + sens)) : t('risk.sem_dado')}</strong></p>
            <label className="block">{t('insumos.cover')}
              <input type="number" step="0.05" min="0" max="1" className="input" value={cover} onChange={(e) => setCover(Number(e.target.value))} />
            </label>
            <label className="block">{t('insumos.priceDose')}
              <input className="input" value={priceDose} onChange={(e) => setPriceDose(e.target.value)} />
            </label>
            <label className="block">{t('insumos.priceKit')}
              <input className="input" value={priceKit} onChange={(e) => setPriceKit(e.target.value)} />
            </label>
            {priceDose && doses != null && <p>{fmt.format(doses * Number(priceDose))}</p>}
            {priceKit && kits != null && <p>{fmt.format(kits * Number(priceKit))}</p>}
            <p className="text-xs text-gray-600">{t('insumos.hint')}</p>
            {assumptions && <p className="text-xs text-gray-500">{assumptions.vacina_fonte}</p>}
          </div>
        )}
      </div>
    </aside>
  );
}

function Metodologia({ t, meta, cov, locale }: { t: any; meta: any; cov: any[]; locale: string }) {
  const seasons = meta?.backtest?.seasons || [];
  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <h2 className="text-2xl font-bold">{t('method.title')}</h2>
      <div className="card bg-primary-50">
        <h3 className="font-semibold">{t('method.funding')}</h3>
        <p>FAPEMIG — Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26</p>
      </div>
      <div className="card">
        <h3 className="font-semibold">{t('method.cite')}</h3>
        <p className="text-sm">Dengue-MG. FAPEMIG APQ-04929-26. {t('method.review')}</p>
      </div>
      <div className="card">
        <h3 className="font-semibold">{t('method.scores')}</h3>
        {seasons.length === 0 && <p>{t('risk.sem_dado')}</p>}
        {seasons.map((s: any) => (
          <div key={s.label} className="mt-2">
            <div className="font-medium">{s.label}</div>
            {s.coverage_before && (
              <p className="text-sm">
                {s.coverage_before['50'] != null && `50/80/95% antes ${Math.round(s.coverage_before['50']*100)}/${Math.round(s.coverage_before['80']*100)}/${Math.round(s.coverage_before['95']*100)}% · depois ${Math.round(s.coverage_after['50']*100)}/${Math.round(s.coverage_after['80']*100)}/${Math.round(s.coverage_after['95']*100)}%`}
              </p>
            )}
            {s.pop_weighted && (
              <p className="text-sm">
                {locale === 'en' ? 'Population-weighted' : 'Ponderado pela população'}: WIS {Number(s.pop_weighted.wis).toFixed(2)} · MAE {Number(s.pop_weighted.mae).toFixed(2)} · 50/80/95% {Math.round(s.pop_weighted.coverage['50']*100)}/{Math.round(s.pop_weighted.coverage['80']*100)}/{Math.round(s.pop_weighted.coverage['95']*100)}%
              </p>
            )}
            <ul className="text-sm">
              {Object.entries(s.models || {}).map(([name, m]: any) => (
                <li key={name}>{name}: WIS {Number(m.wis).toFixed(2)} · MAE {Number(m.mae).toFixed(2)} · nRMSE {m.nrmse_range == null ? '—' : Number(m.nrmse_range).toFixed(3)} · cov50 {m.coverage ? Math.round(m.coverage['50'] * 100) : '—'}% · skill {m.skill_wis_vs_naive == null ? '—' : Number(m.skill_wis_vs_naive).toFixed(2)}</li>
              ))}
            </ul>
          </div>
        ))}
        {meta?.backtest?.ablation_by_season && (
          <div className="mt-3 text-sm">
            <div className="font-medium">{locale === 'en' ? 'Ablation by family and season' : 'Ablação por família e temporada'}</div>
            {Object.entries(meta.backtest.ablation_by_season).map(([season, rows]: any) => (
              <div key={season} className="mt-1">
                <div>{season}</div>
                {(rows || []).map((a: any) => (
                  <div key={season + a.familia}>{a.familia}: MAE {Number(a.mae).toFixed(2)}{a.mae_pop != null ? ` · MAE pop ${Number(a.mae_pop).toFixed(2)}` : ''}</div>
                ))}
              </div>
            ))}
          </div>
        )}
        {meta?.backtest?.nhits && (
          <p className="text-sm mt-2">N-HiTS: {typeof meta.backtest.nhits === 'string' ? meta.backtest.nhits : `WIS ${Number(meta.backtest.nhits.wis).toFixed(2)} · MAE ${Number(meta.backtest.nhits.mae).toFixed(2)} · ${meta.backtest.nhits.entrou_no_ensemble ? (locale === 'en' ? 'added to the stack' : 'entrou no comitê') : (locale === 'en' ? 'kept out of the stack' : 'fora do comitê')}`}</p>
        )}
        {meta?.backtest?.tft && (
          <p className="text-sm">TFT: {typeof meta.backtest.tft === 'string' ? meta.backtest.tft : `WIS ${Number(meta.backtest.tft.wis).toFixed(2)} · MAE ${Number(meta.backtest.tft.mae).toFixed(2)} · ${meta.backtest.tft.entrou_no_ensemble ? (locale === 'en' ? 'added to the stack' : 'entrou no comitê') : (locale === 'en' ? 'kept out of the stack' : 'fora do comitê')}`}</p>
        )}
      </div>
      <div className="card">
        <h3 className="font-semibold">{t('method.families')}</h3>
        <p className="text-sm mb-2">{t('method.review')}</p>
        <ul className="text-sm space-y-1">
          {cov.map((c) => (
            <li key={c.id}><strong>{c.id}</strong> · {c.family} · {t(`status.${c.status}`)}{c.note_pt || c.note_en ? ` — ${locale === 'en' ? (c.note_en || c.note_pt) : (c.note_pt || c.note_en)}` : ''}</li>
          ))}
        </ul>
      </div>
      <div className="card">
        <h3 className="font-semibold">{t('method.dire')}</h3>
        <p className="text-sm">{t('method.direBody')}</p>
      </div>
      {meta?.sinan_por_ano && (
        <div className="card text-sm">
          <h3 className="font-semibold">SINAN</h3>
          {meta.sinan_por_ano.map((r: any) => <div key={r.year}>{r.year}: {r.rows_probable_mg?.toLocaleString()} </div>)}
        </div>
      )}
    </div>
  );
}
