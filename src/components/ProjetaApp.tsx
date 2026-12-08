'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryState, parseAsString } from 'nuqs';
import {
  Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid,
} from 'recharts';
import { DengueMap, CNES_COLORS, esc } from '@/components/Map/DengueMap';
import { setorLuMap, mergeSetoresLu, type LuDoc, type LuLayer } from '@/lib/usosolo';
import { UsoSoloPanel, LuLegend, LuControls, osmLabels, LU_METRIC_LABEL } from '@/components/UsoSolo';
import { SETOR_METRICS, LU_SETOR_METRICS, NO_DATA_COLOR, decorateSetores, municipalTotal, setorPaint, setorScale, topSetores } from '@/lib/setores';
import type { SetorMetric, SetorScale, SetorProps, MunTotal } from '@/lib/setores';
import type { CnesLabels } from '@/components/Map/DengueMap';
import { BottomSheet, MapIconButton } from '@/components/mobile/BottomSheet';
import {
  RISK_COLOR, defaultMetricForTab, viewMetrics,
  type HorizonId, type MapLevel, type MapMetric, type ScenarioId,
} from '@/lib/mapView';
import { bp, PUBLICATIONS_URL } from '@/lib/base';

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
  const [cnesOn, setCnesOn] = useState(true);
  const [cnesInfo, setCnesInfo] = useState<{ codigo: string; count: number } | null>(null);
  const [cnesMeta, setCnesMeta] = useState<{ competencia?: string } | null>(null);
  const [setoresRaw, setSetoresRaw] = useState<{ codigo: string; fc: GeoJSON.FeatureCollection } | null>(null);
  const [setorMetric, setSetorMetric] = useState<SetorMetric>('inc');
  const [setoresOn, setSetoresOn] = useState(true);
  const [legendOpen, setLegendOpen] = useState(true);
  const [themeOpacity, setThemeOpacity] = useState(0.5);
  const [luDoc, setLuDoc] = useState<{ codigo: string; d: LuDoc | null } | null>(null);
  const [osmFc, setOsmFc] = useState<{ codigo: string; fc: GeoJSON.FeatureCollection } | null>(null);
  const [luLayer, setLuLayer] = useState<LuLayer>('none');
  const [osmCats, setOsmCats] = useState<string[]>([]);
  const [comOn, setComOn] = useState(false);
  const luTouched = useRef(false);
  const [cmpDetail, setCmpDetail] = useState<Serie | null>(null);
  const [qMin, setQMin] = useState('');
  const [qMax, setQMax] = useState('');
  const [qInd, setQInd] = useState<'inc' | 'cases' | 'risk'>('inc');
  const [priceDose, setPriceDose] = useState('');
  const [priceKit, setPriceKit] = useState('');
  const [cover, setCover] = useState(0.8);
  const [esgotoExtra, setEsgotoExtra] = useState(0);
  useEffect(() => {
    if (!mun) { setSetoresRaw(null); return; }
    let live = true;
    fetch(bp(`/data/setores/${mun}.json`))
      .then((r) => (r.ok ? r.json() : { type: 'FeatureCollection', features: [] }))
      .then((fc) => { if (live) setSetoresRaw({ codigo: mun, fc }); })
      .catch(() => { if (live) setSetoresRaw({ codigo: mun, fc: { type: 'FeatureCollection', features: [] } }); });
    return () => { live = false; };
  }, [mun]);
  const luWanted = Boolean(mun) && (sub === 'usosolo' || luLayer !== 'none' || osmCats.length > 0 || comOn);
  useEffect(() => {
    if (!mun || !luWanted) return undefined;
    let live = true;
    if (!luDoc || luDoc.codigo !== mun) {
      fetch(bp(`/data/usosolo/${mun}.json`)).then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (live) setLuDoc({ codigo: mun, d }); })
        .catch(() => { if (live) setLuDoc({ codigo: mun, d: null }); });
    }
    if (!osmFc || osmFc.codigo !== mun) {
      fetch(bp(`/data/osm/${mun}.json`)).then((r) => (r.ok ? r.json() : { type: 'FeatureCollection', features: [] }))
        .then((fc) => { if (live) setOsmFc({ codigo: mun, fc }); })
        .catch(() => { if (live) setOsmFc({ codigo: mun, fc: { type: 'FeatureCollection', features: [] } }); });
    }
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mun, luWanted]);
  useEffect(() => {
    // First time the Uso do solo tab opens: show the land-cover layer, the risk points and commercial areas.
    if (sub !== 'usosolo' || luTouched.current) return;
    luTouched.current = true;
    setLuLayer('cob');
    setOsmCats(['onibus', 'borracharia', 'sucata', 'cemiterio', 'baldio', 'obra']);
    setComOn(true);
    setSetorMetric('lu_p90');
  }, [sub]);
  useEffect(() => {
    fetch(bp('/data/cnes/meta.json')).then((r) => (r.ok ? r.json() : null)).then(setCnesMeta).catch(() => setCnesMeta(null));
  }, []);
  useEffect(() => {
    fetch(bp('/data/municipios.json')).then((r) => r.json()).then(setList).catch(() => setList([]));
    fetch(bp('/data/metadata.json')).then((r) => r.json()).then(setMeta).catch(() => setMeta(null));
    fetch(bp('/data/covariates.json')).then((r) => r.json()).then(setCov).catch(() => setCov([]));
    fetch(bp('/data/assumptions.json')).then((r) => r.json()).then((a) => { setAssumptions(a); setCover(a.vacina_cobertura); }).catch(() => setAssumptions(null));
  }, []);

  useEffect(() => {
    if (!mun) { setDetail(null); return; }
    fetch(bp(`/data/mun/${mun}.json`)).then((r) => r.ok ? r.json() : null).then(setDetail).catch(() => setDetail(null));
  }, [mun]);
  useEffect(() => {
    if (!cmp) { setCmpDetail(null); return; }
    fetch(bp(`/data/mun/${cmp}.json`)).then((r) => r.ok ? r.json() : null).then(setCmpDetail).catch(() => setCmpDetail(null));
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
  const cnesLabels: CnesLabels = {
    cnes: t('cnes.popup.cnes'),
    type: t('cnes.popup.type'),
    neighborhood: t('cnes.popup.neighborhood'),
    ownership: t('cnes.popup.ownership'),
    categories: Object.fromEntries(['atencao_basica', 'urgencia', 'hospital', 'laboratorio', 'especialidades', 'saude_mental', 'farmacia', 'vacinacao', 'hemocentro', 'promocao_saude'].map((k) => [k, t(`cnes.cat.${k}`)])),
    owners: Object.fromEntries(['publica', 'empresarial', 'sem_fins_lucrativos', 'pessoa_fisica'].map((k) => [k, t(`cnes.owner.${k}`)])),
  };
  const competencia = cnesMeta?.competencia ? `${cnesMeta.competencia.slice(4, 6)}/${cnesMeta.competencia.slice(0, 4)}` : '';
  const munName = (detail && detail.codigo === mun ? detail.nome : (list || []).find((m) => m.codigo === mun)?.nome) || '';
  const munItem = mun ? (list || []).find((m) => m.codigo === mun) : undefined;
  const munTotal: MunTotal = useMemo(
    () => municipalTotal(munItem as any, detail && (detail as any).codigo === mun ? (detail as any) : null, mapHorizon, mapScenario),
    [munItem, detail, mun, mapHorizon, mapScenario],
  );
  const setoresFc = useMemo(
    () => (setoresRaw && setoresRaw.codigo === mun ? decorateSetores(setoresRaw.fc, munTotal) : null),
    [setoresRaw, mun, munTotal],
  );
  const luCur = luDoc && luDoc.codigo === mun ? luDoc.d : null;
  const luMap = useMemo(() => setorLuMap(luCur), [luCur]);
  const setoresFcLu = useMemo(() => mergeSetoresLu(setoresFc, luMap), [setoresFc, luMap]);
  const osmCur = osmFc && osmFc.codigo === mun ? osmFc.fc : null;
  const luImage = luCur && luLayer !== 'none' ? { url: bp(`/data/usosolo/${mun}_${luLayer}.webp`), coords: luCur.img.coords } : null;
  const en = locale === 'en';
  const osmLbl = useMemo(() => osmLabels(locale === 'en'), [locale]);
  const setorScaleNow = useMemo(() => setorScale(setoresFcLu, setorMetric), [setoresFcLu, setorMetric]);
  const setorFill = useMemo(() => setorPaint(setorScaleNow), [setorScaleNow]);
  const setoresTop = useMemo(() => topSetores(setoresFc), [setoresFc]);
  const fmt0 = useMemo(() => new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: 0 }), [locale]);
  const fmtPct = (v: number | null | undefined) => (v == null ? '—' : `${fmt.format(v * 100)}%`);
  const setorPopupHtml = (p: Record<string, unknown>) => {
    const q = p as unknown as SetorProps & { share?: number };
    const row = (k: string, v: string | null) => (v ? `<div style="margin-top:2px"><span style="color:#6b7280">${esc(k)}:</span> ${esc(v)}</div>` : '');
    const range = q.lo_est != null && q.hi_est != null ? `${fmt.format(q.lo_est)}–${fmt.format(q.hi_est)}` : null;
    return `<div style="font:13px/1.35 system-ui,sans-serif;max-width:280px" data-testid="setor-popup">`
      + `<div style="font-weight:600;font-size:14px;padding-right:12px">${esc(t('setores.popup.setor'))} ${esc(q.id)}</div>`
      + (q.b ? `<div style="color:#374151">${esc(q.b)}</div>` : '')
      + `<div style="color:#6b7280;font-size:12px">${esc(q.u ? t('setores.popup.urbano') : t('setores.popup.rural'))} · ${esc(t('setores.popup.pop'))}: ${esc(fmt0.format(q.pop || 0))}</div>`
      + `<div style="margin-top:6px;padding:4px 6px;background:#fff7ed;border-radius:6px">`
      + row(t('setores.popup.casos'), q.casos_est != null ? fmt.format(q.casos_est) : null)
      + row(t('setores.popup.intervalo'), range)
      + row(t('setores.popup.inc'), q.inc_est != null ? `${fmt.format(q.inc_est)} ${t('setores.popup.per100k')}` : null)
      + `</div>`
      + row(t('setores.popup.idx'), q.idx != null ? `${fmt.format(q.idx)}${q.pct != null ? ` (${t('setores.popup.pct', { pct: q.pct })})` : ''}` : null)
      + row(t('setores.popup.mult'), q.m != null ? `×${fmt.format(q.m)}` : null)
      + row(t('setores.popup.san'), q.san != null ? `${fmtPct(q.san)} (${t('setores.popup.agua')} ${fmtPct(q.ag)}, ${t('setores.popup.esgoto')} ${fmtPct(q.es)}, ${t('setores.popup.lixo')} ${fmtPct(q.lx)})` : null)
      + row(t('setores.popup.renda'), q.renda != null ? `R$ ${fmt0.format(q.renda)}` : null)
      + row(t('setores.popup.dens'), q.dens != null ? `${fmt0.format(q.dens)} ${t('setores.popup.densUnit')}` : null)
      + row(t('setores.popup.kids'), q.kids != null ? fmtPct(q.kids) : null)
      + ((p as any).lu_imp != null
        ? `<div style="margin-top:6px;padding:4px 6px;background:#f5f3ff;border-radius:6px">`
          + `<div style="font-weight:600;font-size:12px">${esc(en ? 'Land use' : 'Uso do solo')}</div>`
          + row(en ? 'Built-up surface' : 'Superfície construída', `${fmt.format((p as any).lu_imp)}%`)
          + row(en ? 'Median epoch of occupation' : 'Época mediana da ocupação', (p as any).lu_ano != null ? String((p as any).lu_ano) : null)
          + row(en ? 'Built by 1990' : 'Ocupado até 1990', (p as any).lu_p90 != null ? `${fmt.format((p as any).lu_p90)}%` : null)
          + row(en ? 'Commercial/retail area' : 'Área comercial/varejo', (p as any).lu_com ? `${fmt.format((p as any).lu_com)}%` : null)
          + row(en ? 'OSM risk points' : 'Pontos de risco OSM', (p as any).lu_osm ? String((p as any).lu_osm) : null)
          + `</div>`
        : '')
      + `<div style="margin-top:6px;font-size:11px;color:#9a3412">${esc(t('setores.estimate'))}</div></div>`;
  };
  const cnesCountText = !mun ? '' : cnesInfo && cnesInfo.codigo === mun
    ? (cnesInfo.count > 0 ? t('cnes.count', { count: cnesInfo.count, nome: munName }) : t('cnes.none', { nome: munName }))
    : '…';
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
  const [mobilePanel, setMobilePanel] = useState<null | 'filters' | 'search' | 'legend' | 'info' | 'menu'>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const filtersOpen = mobilePanel === 'filters' || mobilePanel === 'search';

  useEffect(() => {
    if (mobilePanel !== 'search') return undefined;
    const id = window.setTimeout(() => searchInputRef.current?.focus(), 50);
    return () => window.clearTimeout(id);
  }, [mobilePanel]);

  useEffect(() => {
    if (!mobilePanel) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobilePanel(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [mobilePanel]);

  function togglePanel(id: 'filters' | 'search' | 'legend' | 'info' | 'menu') {
    setMobilePanel((current) => (current === id ? null : id));
  }

  const sens = assumptions ? Math.max(-0.3, esgotoExtra * assumptions.elasticidade_esgoto_pp) : 0;

  return (
    <div className="app-shell flex flex-col h-screen overflow-x-hidden" data-testid="app-shell">
      <header className="bg-gradient-to-r from-primary-700 to-primary-900 text-white shrink-0" data-testid="app-header" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="px-3 py-2 md:px-4 md:py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg md:text-2xl font-bold truncate leading-tight">{t('app.title')}</h1>
            <p className="hidden md:block text-primary-100 text-sm">{t('app.subtitle')}</p>
          </div>
          <div className="hidden md:flex items-center gap-2">
            <a href={locale === 'en' ? bp('/en/3d') : bp('/pt/3d')} className="px-2 py-1 rounded bg-amber-400 text-primary-900 text-sm font-bold shadow-sm hover:bg-amber-300" data-testid="nav-3d">{t('nav3d')}</a>
            <a href={locale === 'en' ? bp('/en/about') : bp('/pt/sobre')} className="text-sm underline underline-offset-2">{t('about.nav')}</a>
            <a href={locale === 'en' ? bp('/en/como-calculamos') : bp('/pt/como-calculamos')} className="text-sm underline underline-offset-2">{t('panel.how')}</a>
            <a href={PUBLICATIONS_URL} className="text-sm underline underline-offset-2" data-testid="nav-pubs">{t('navPubs')}</a>
            <a href={locale === 'pt' ? bp('/en') : bp('/')} className="px-2 py-1 rounded bg-white/15 font-semibold" hrefLang={other}>
              {other.toUpperCase()}
            </a>
          </div>
          <button
            type="button"
            className="md:hidden flex items-center justify-center min-w-11 min-h-11 rounded-lg hover:bg-white/10"
            aria-label={t('ui.menu')}
            aria-expanded={mobilePanel === 'menu'}
            data-testid="mobile-hamburger"
            onClick={() => togglePanel('menu')}
          >
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </div>
      </header>
      <nav className="hidden md:flex gap-1 px-2 bg-white border-b overflow-x-auto" aria-label="tabs">
        {TABS.map((id) => (
          <button key={id} onClick={() => setTab(id)} className={`px-3 py-2 text-sm font-medium border-b-2 ${active === id ? 'border-primary-600 text-primary-700' : 'border-transparent text-gray-600'}`} aria-current={active === id ? 'page' : undefined}>
            {t(`tabs.${id}`)}
          </button>
        ))}
      </nav>
      <div className="flex-1 flex min-h-0 relative">
        {filtersOpen && (
          <button
            type="button"
            className="md:hidden fixed inset-0 z-20 bg-slate-900/40"
            aria-label={t('ui.close')}
            data-testid="mobile-filters-backdrop"
            onClick={() => setMobilePanel(null)}
          />
        )}
        <aside
          data-open={filtersOpen ? 'true' : 'false'}
          data-testid="map-filters"
          className={`bg-white p-3 space-y-3 overflow-y-auto md:w-80 md:border-r md:relative md:translate-y-0 md:max-h-none md:pointer-events-auto md:visible md:z-auto ${
            filtersOpen
              ? 'max-md:fixed max-md:left-0 max-md:right-0 max-md:bottom-0 max-md:z-30 max-md:rounded-t-2xl max-md:shadow-2xl max-md:max-h-[min(85vh,calc(100dvh-4rem))] max-md:translate-y-0'
              : 'max-md:fixed max-md:left-0 max-md:right-0 max-md:bottom-0 max-md:z-30 max-md:translate-y-full max-md:pointer-events-none max-md:invisible'
          }`}
          style={filtersOpen ? { paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' } : undefined}
        >
          <div className="md:hidden flex items-center gap-2 -mt-1 -mx-1 pb-2 border-b">
            <span className="flex-1 text-base font-semibold px-2">{mobilePanel === 'search' ? t('ui.search') : t('ui.filters')}</span>
            <button type="button" onClick={() => setMobilePanel(null)} className="flex items-center justify-center min-w-11 min-h-11 rounded-full hover:bg-gray-100" aria-label={t('ui.close')} data-testid="mobile-filters-close">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <label className="block text-sm font-medium">{t('search.label')}
            <input ref={searchInputRef} className="input mt-1" value={q} placeholder={t('search.placeholder')} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} aria-autocomplete="list" data-testid="mun-search" />
          </label>
          {open && hits.length > 0 && (
            <ul className="border rounded-lg bg-white shadow max-h-48 overflow-auto" role="listbox">
              {hits.map((m) => (
                <li key={m.codigo}><button className="w-full text-left px-3 min-h-11 hover:bg-primary-50" onClick={() => { setMun(m.codigo); setQ(m.nome); setOpen(false); setMobilePanel(null); }}>{m.nome}</button></li>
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
                <button key={id} onClick={() => setHorizon(id)} aria-pressed={horizon === id} className={`px-3 min-h-11 rounded text-sm ${horizon === id ? 'bg-primary-600 text-white' : 'bg-gray-100'}`}>{t(`horizon.${key}`)}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-sm font-medium mb-1">{t('proj.titleCenario')}</div>
            <div className="flex flex-wrap gap-1">
              {(['base', 'otimista', 'critico'] as const).map((id) => (
                <button key={id} onClick={() => setCenario(id)} aria-pressed={mapScenario === id} className={`px-3 min-h-11 rounded text-sm ${mapScenario === id ? 'bg-primary-600 text-white' : 'bg-gray-100'}`}>{t(`proj.${id}`)}</button>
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
              <div className="md:hidden text-sm space-y-1">
                <div className="font-semibold">{queryRows().length} {t('query.rows')}</div>
                {queryRows().slice(0, 30).map((m) => (
                  <button key={m.codigo} className="w-full text-left py-2 min-h-11 border-b hover:bg-gray-50" onClick={() => { setMun(m.codigo); setMobilePanel(null); }}>
                    {m.nome} <span className="text-gray-500">{m.inc3 ?? '—'}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {active === 'comparar' && (
            <div className="card space-y-2 md:hidden">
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
            <ol className="md:hidden text-sm space-y-1">
              <div className="font-semibold mb-1">{t('panorama.top')}</div>
              {top.map(({ m, v }, i) => (
                <li key={m.codigo}><button className="w-full text-left py-2 min-h-11 hover:underline" onClick={() => { setMun(m.codigo); setMobilePanel(null); }}>{i + 1}. {m.nome} — {fmt.format(v.inc || 0)}</button></li>
              ))}
            </ol>
          )}
        </aside>
        <div className="flex-1 relative min-h-0 min-w-0" data-testid="map-stage">
          {active !== 'metodologia' && (
            <DengueMap
              level={mapLevel}
              metric={mapMetric}
              horizon={mapHorizon}
              scenario={mapScenario}
              macro={macro}
              selectedMunicipality={mun}
              allowedCodes={consultaCodes}
              cnesVisible={cnesOn}
              cnesLabels={cnesLabels}
              onCnesLoaded={setCnesInfo}
              setores={setoresFcLu}
              setorFillColor={setorFill}
              luImage={luImage}
              osm={osmCur}
              osmCats={osmCats}
              comercialVisible={comOn}
              osmLabels={osmLbl}
              setoresVisible={setoresOn}
              setorPopupHtml={setorPopupHtml}
              leftInset={legendOpen ? 288 + 16 : 0}
              themeOpacity={themeOpacity}
              onFeatureClick={(info) => {
                setMobilePanel(null);
                if (info.level === 'municipio' && info.codigo) setMun(info.codigo);
                else if (info.level === 'macro' && info.codigo) setMacro(info.codigo);
                else if (info.level === 'regiao' && info.macro) setMacro(info.macro);
              }}
            />
          )}
          {active !== 'metodologia' && (
            <div className="hidden md:flex flex-col gap-2 absolute bottom-4 left-4 w-72 max-h-[calc(100%-2rem)] z-10 pointer-events-none" data-testid="legend-stack">
              <button
                type="button"
                className="self-start pointer-events-auto bg-white rounded-full shadow px-3 py-1.5 text-sm font-medium flex items-center gap-1.5 hover:bg-gray-50"
                onClick={() => setLegendOpen((v) => !v)}
                aria-expanded={legendOpen}
                data-testid="legend-collapse"
              >
                <span aria-hidden="true">{legendOpen ? '▾' : '▸'}</span>
                {legendOpen ? t('ui.collapseLegend') : t('ui.expandLegend')}
              </button>
              {legendOpen && <div className="flex flex-col gap-2 overflow-y-auto min-h-0 pointer-events-auto">
              {mun && (
                <div className="bg-white rounded-lg shadow p-3 text-sm pointer-events-auto" data-testid="theme-opacity">
                  <ThemeOpacitySlider t={t} value={themeOpacity} onChange={setThemeOpacity} />
                </div>
              )}
              {mun && (luLayer !== 'none' || osmCats.length > 0 || comOn) && (
                <div className="bg-white rounded-lg shadow p-3 text-sm" data-testid="usosolo-legend-card">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-semibold">{en ? 'Land use' : 'Uso do solo'}</span>
                    <button type="button" className="text-xs px-2 py-1 rounded border border-gray-300 hover:bg-gray-50" onClick={() => setSub('usosolo')} data-testid="usosolo-open">{en ? 'options' : 'opções'}</button>
                  </div>
                  <LuLegend en={en} layer={luLayer} osmCats={osmCats} comercial={comOn} />
                </div>
              )}
              {mun && (
                <div className="bg-white rounded-lg shadow p-3 text-sm" data-testid="setores-legend">
                  <SetoresLegend t={t} fmt={fmt} metric={setorMetric} setMetric={setSetorMetric} scale={setorScaleNow} on={setoresOn} setOn={setSetoresOn} loading={!setoresFcLu} count={setoresFcLu?.features.length ?? 0} en={en} />
                </div>
              )}
              {mun && (
                <div className="bg-white rounded-lg shadow p-3 text-sm pointer-events-auto" data-testid="cnes-legend">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{t('cnes.title')}</span>
                    <button type="button" className="text-xs px-2 py-1 rounded border border-gray-300 hover:bg-gray-50" onClick={() => setCnesOn((v) => !v)} aria-pressed={cnesOn} aria-label={t('cnes.toggle')} data-testid="cnes-toggle">
                      {cnesOn ? t('cnes.hide') : t('cnes.show')}
                    </button>
                  </div>
                  <CnesKey t={t} compact />
                  <p className="text-xs text-gray-600 mt-1" data-testid="cnes-count">{cnesCountText}</p>
                  <p className="text-[11px] text-gray-500 mt-0.5">{t('cnes.source', { competencia })}</p>
                </div>
              )}
              <div className={`${mun ? 'bg-white/90' : 'bg-white'} rounded-lg shadow p-3 text-sm pointer-events-none ${mun && setoresOn && setoresFc && setoresFc.features.length > 0 ? 'hidden' : ''}`} data-testid="risk-legend">
              <div className="font-semibold mb-1">{t(`legend.title_${mapMetric}`)}</div>
              {mapMetric === 'risco' || mapMetric === 'inc' ? (
                (['baixo', 'moderado', 'alto', 'muito_alto', 'sem_dado'] as const).map((k) => (
                  <div key={k} className="flex items-center gap-2"><span className="w-5 h-3 rounded" style={{ background: RISK_COLOR[k] }} />{t(`risk.${k}`)}</div>
                ))
              ) : (
                <p className="text-xs text-gray-600">{t(`legend.scale_${mapMetric}`)}</p>
              )}
              {!mun && <p className="text-xs text-gray-500 mt-1">{mapHorizon === '3m' ? t('legend.hint') : t('legend.hintScenario')}</p>}
              </div>
              </div>}
            </div>
          )}
          {active !== 'metodologia' && mun && (
            <div
              className="md:hidden absolute z-10 left-3 bg-white/95 shadow-lg rounded-xl px-3 py-2 text-xs max-w-[calc(100%-5.5rem)]"
              style={{ bottom: 'calc(42vh + 0.5rem)' }}
              data-testid="mobile-cnes-legend"
            >
              {luLayer === 'none' && setoresOn && setoresFc && setoresFc.features.length > 0 && (
                <button type="button" className="block w-full text-left mb-1" onClick={() => togglePanel('legend')} data-testid="mobile-setores-chip">
                  <span className="font-medium">{t(`setores.m.${setorMetric}`)}</span>
                  <SetorRamp scale={setorScaleNow} fmt={fmt} metric={setorMetric} compact />
                </button>
              )}
              {luLayer !== 'none' && <button type="button" className="block w-full text-left mb-1" onClick={() => togglePanel('legend')} data-testid="mobile-usosolo-chip"><LuLegend en={en} layer={luLayer} osmCats={[]} comercial={false} compact /></button>}
              {luLayer === 'none' && <CnesKey t={t} compact />}
              <p className="text-gray-600 mt-0.5">{cnesCountText}</p>
            </div>
          )}
          {active !== 'metodologia' && (
            <button
              type="button"
              className="md:hidden absolute z-10 left-3 flex items-center gap-2 bg-white/95 shadow-lg rounded-full pl-3 pr-3 min-h-11 max-w-[calc(100%-5.5rem)]"
              style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
              onClick={() => togglePanel('legend')}
              aria-expanded={mobilePanel === 'legend'}
              data-testid="mobile-legend-chip"
            >
              <span className="flex gap-0.5 shrink-0" aria-hidden="true">
                {(['baixo', 'moderado', 'alto', 'muito_alto'] as const).map((k) => (
                  <span key={k} className="w-2.5 h-2.5 rounded-full" style={{ background: RISK_COLOR[k] }} />
                ))}
              </span>
              <span className="text-sm font-medium truncate">{t('ui.legend')}</span>
            </button>
          )}
          {active !== 'metodologia' && (
            <div
              className="md:hidden absolute z-10 flex flex-col gap-2"
              style={{ top: '0.75rem', right: 'max(0.75rem, env(safe-area-inset-right))' }}
              data-testid="mobile-toolbar"
            >
              <MapIconButton label={t('ui.search')} active={mobilePanel === 'search'} onClick={() => togglePanel('search')} testId="mobile-btn-search">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path strokeLinecap="round" d="M20 20l-3-3" /></svg>
              </MapIconButton>
              <MapIconButton label={t('ui.filters')} active={mobilePanel === 'filters'} onClick={() => togglePanel('filters')} testId="mobile-btn-filters">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="M4 6h16M7 12h10M10 18h4" /></svg>
              </MapIconButton>
              <MapIconButton label={t('ui.legend')} active={mobilePanel === 'legend'} onClick={() => togglePanel('legend')} testId="mobile-btn-legend">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="M5 7h14M5 12h14M5 17h10" /></svg>
              </MapIconButton>
              <MapIconButton label={cnesOn ? `${t('cnes.hide')} · ${t('cnes.title')}` : `${t('cnes.show')} · ${t('cnes.title')}`} active={cnesOn} onClick={() => setCnesOn((v) => !v)} testId="mobile-btn-cnes">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="M12 5v14M5 12h14" /><rect x="3" y="3" width="18" height="18" rx="3" /></svg>
              </MapIconButton>
              <MapIconButton label={t('ui.info')} active={mobilePanel === 'info'} onClick={() => togglePanel('info')} testId="mobile-btn-info">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path strokeLinecap="round" d="M12 11v6M12 8h.01" /></svg>
              </MapIconButton>
            </div>
          )}
          {active === 'panorama' && !mun && (
            <div className="absolute z-10 left-3 right-16 top-3 md:left-1/2 md:right-auto md:-translate-x-1/2 md:w-[min(640px,92%)] pointer-events-none">
              <div className="bg-white/95 md:bg-white shadow rounded-xl px-3 py-2 md:p-4 pointer-events-auto">
                <h2 className="hidden md:block font-bold text-lg">{t('panorama.question')}</h2>
                <p className="text-base md:text-3xl font-bold text-primary-700 md:mt-1">{list ? high : '…'} <span className="text-xs md:text-base font-medium text-gray-600">{t('panorama.high')}</span></p>
              </div>
            </div>
          )}
          {active === 'metodologia' && (
            <div className="absolute inset-0 overflow-y-auto bg-gray-50 p-4 md:p-8">
              <Metodologia t={t} meta={meta} cov={cov} locale={locale} />
            </div>
          )}
          {active === 'consultas' && (
            <div className="hidden md:block absolute top-3 right-3 w-80 max-h-[70%] overflow-auto card pointer-events-auto text-sm">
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
              setores={setoresFcLu} setoresTop={setoresTop} munTotal={munTotal} setorMetric={setorMetric} setSetorMetric={setSetorMetric}
              lu={{ doc: luCur, loading: !luDoc || luDoc.codigo !== mun, map: luMap, layer: luLayer, setLayer: setLuLayer, osmCats, setOsmCats, comOn, setComOn }}
            />
          )}
          {active === 'comparar' && (
            <div className="hidden md:block absolute top-3 right-3 w-96 card pointer-events-auto space-y-2">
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
            <ol className="hidden md:block absolute bottom-4 right-4 w-72 max-h-64 overflow-auto card text-sm pointer-events-auto">
              <div className="font-semibold mb-1">{t('panorama.top')}</div>
              {top.map(({ m, v }, i) => (
                <li key={m.codigo}><button className="w-full text-left py-0.5 hover:underline" onClick={() => setMun(m.codigo)}>{i + 1}. {m.nome} — {fmt.format(v.inc || 0)}</button></li>
              ))}
            </ol>
          )}
        </div>
      </div>
      <footer className="hidden md:block bg-gray-800 text-gray-200 text-xs px-4 py-2">{t('app.funding')}</footer>

      <BottomSheet open={mobilePanel === 'menu'} title={t('ui.menu')} onClose={() => setMobilePanel(null)} closeLabel={t('ui.close')} testId="mobile-menu-sheet">
        <div className="space-y-2">
          <p className="text-sm font-medium text-gray-500">{t('ui.tabs')}</p>
          <div className="grid grid-cols-2 gap-2">
            {TABS.map((id) => (
              <button key={id} onClick={() => { setTab(id); setMobilePanel(id === 'metodologia' ? null : 'filters'); }} className={`min-h-11 rounded-lg px-3 text-sm font-medium ${active === id ? 'bg-primary-600 text-white' : 'bg-gray-100'}`}>
                {t(`tabs.${id}`)}
              </button>
            ))}
          </div>
          <a href={locale === 'en' ? bp('/en/3d') : bp('/pt/3d')} className="flex items-center min-h-11 text-primary-700 font-semibold underline underline-offset-2" data-testid="mobile-nav-3d">{t('nav3d')}</a>
          <a href={locale === 'en' ? bp('/en/about') : bp('/pt/sobre')} className="flex items-center min-h-11 text-primary-700 underline underline-offset-2">{t('about.nav')}</a>
          <a href={locale === 'en' ? bp('/en/como-calculamos') : bp('/pt/como-calculamos')} className="flex items-center min-h-11 text-primary-700 underline underline-offset-2">{t('panel.how')}</a>
          <a href={PUBLICATIONS_URL} className="flex items-center min-h-11 text-primary-700 underline underline-offset-2" data-testid="mobile-nav-pubs">{t('navPubs')}</a>
          <a href={locale === 'pt' ? bp('/en') : bp('/')} className="flex items-center justify-center min-h-11 rounded-lg bg-gray-100 font-semibold" hrefLang={other}>{other.toUpperCase()}</a>
          <p className="text-xs text-gray-600 pt-2">{t('app.funding')}</p>
        </div>
      </BottomSheet>
      <BottomSheet open={mobilePanel === 'legend'} title={t('ui.legend')} onClose={() => setMobilePanel(null)} closeLabel={t('ui.close')} testId="mobile-legend-sheet">
        <div className="space-y-2 text-sm">
          <div className="font-semibold">{t(`legend.title_${mapMetric}`)}</div>
          {mapMetric === 'risco' || mapMetric === 'inc' ? (
            (['baixo', 'moderado', 'alto', 'muito_alto', 'sem_dado'] as const).map((k) => (
              <div key={k} className="flex items-center gap-2 min-h-11"><span className="w-6 h-4 rounded" style={{ background: RISK_COLOR[k] }} />{t(`risk.${k}`)}</div>
            ))
          ) : (
            <p className="text-gray-600">{t(`legend.scale_${mapMetric}`)}</p>
          )}
          <p className="text-xs text-gray-500">{mapHorizon === '3m' ? t('legend.hint') : t('legend.hintScenario')}</p>
          {mun && (
            <div className="border-t pt-2" data-testid="mobile-theme-opacity">
              <ThemeOpacitySlider t={t} value={themeOpacity} onChange={setThemeOpacity} mobile />
            </div>
          )}
          {mun && (<>
            <div className="border-t pt-2 space-y-2" data-testid="mobile-usosolo-legend">
              <span className="font-semibold">{en ? 'Land use and risk points' : 'Uso do solo e pontos de risco'}</span>
              <LuControls en={en} layer={luLayer} setLayer={(l) => { luTouched.current = true; setLuLayer(l); }} osmCats={osmCats} setOsmCats={setOsmCats} comercial={comOn} setComercial={setComOn} mobile />
              <LuLegend en={en} layer={luLayer} osmCats={osmCats} comercial={comOn} />
            </div>
            <div className="border-t pt-2 space-y-1" data-testid="mobile-setores-legend">
              <SetoresLegend t={t} fmt={fmt} metric={setorMetric} setMetric={setSetorMetric} scale={setorScaleNow} on={setoresOn} setOn={setSetoresOn} loading={!setoresFcLu} count={setoresFcLu?.features.length ?? 0} en={en} mobile />
            </div>
          </>)}
          <div className="border-t pt-2 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{t('cnes.title')}</span>
              <button type="button" className="min-h-11 px-3 rounded-lg border border-gray-300 text-sm" onClick={() => setCnesOn((v) => !v)} aria-pressed={cnesOn} data-testid="mobile-cnes-toggle">{cnesOn ? t('cnes.hide') : t('cnes.show')}</button>
            </div>
            <CnesKey t={t} />
            {mun && <p className="text-gray-600">{cnesCountText}</p>}
            <p className="text-xs text-gray-500">{t('cnes.source', { competencia })}</p>
          </div>
        </div>
      </BottomSheet>
      <BottomSheet open={mobilePanel === 'info'} title={t('ui.info')} onClose={() => setMobilePanel(null)} closeLabel={t('ui.close')} testId="mobile-info-sheet">
        <div className="space-y-3 text-sm">
          <p className="text-base font-semibold">{t('app.title')}</p>
          <p>{t('about.lead')}</p>
          <p className="text-gray-600">{t('app.funding')}</p>
          <a href={locale === 'en' ? bp('/en/3d') : bp('/pt/3d')} className="flex items-center min-h-11 text-primary-700 font-semibold underline underline-offset-2" data-testid="mobile-nav-3d">{t('nav3d')}</a>
          <a href={locale === 'en' ? bp('/en/about') : bp('/pt/sobre')} className="flex items-center min-h-11 text-primary-700 underline underline-offset-2">{t('about.nav')}</a>
          <a href={locale === 'en' ? bp('/en/como-calculamos') : bp('/pt/como-calculamos')} className="flex items-center min-h-11 text-primary-700 underline underline-offset-2">{t('panel.how')}</a>
          <a href={PUBLICATIONS_URL} className="flex items-center min-h-11 text-primary-700 underline underline-offset-2" data-testid="mobile-nav-pubs">{t('navPubs')}</a>
        </div>
      </BottomSheet>
    </div>
  );
}

function ThemeOpacitySlider({ t, value, onChange, mobile }: { t: (k: string) => string; value: number; onChange: (v: number) => void; mobile?: boolean }) {
  return (
    <label className="block">
      <span className="flex items-center justify-between gap-2 text-xs font-semibold">
        <span>{t('basemap.opacity')}</span>
        <span className="tabular-nums font-normal text-gray-600">{Math.round(value * 100)}%</span>
      </span>
      <input
        type="range"
        min={20}
        max={85}
        step={1}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className={mobile ? 'w-full h-11' : 'w-full mt-1'}
        aria-label={t('basemap.opacity')}
        data-testid={mobile ? 'mobile-theme-opacity-slider' : 'theme-opacity-slider'}
      />
      <span className="block text-[11px] text-gray-500">{t('basemap.opacityHint')}</span>
      <span className="block text-[10px] text-gray-500 mt-0.5">{t('basemap.attr')}</span>
    </label>
  );
}

function SetorRamp({ scale, fmt, metric, compact }: { scale: SetorScale; fmt: Intl.NumberFormat; metric: SetorMetric; compact?: boolean }) {
  const f = (v: number) => (metric === 'san' ? `${Math.round(v * 100)}%`
    : metric === 'lu_ano' ? String(Math.round(v))
      : (metric === 'lu_p90' || metric === 'lu_imp' || metric === 'lu_urb' || metric === 'lu_com') ? `${fmt.format(v)}%` : fmt.format(v));
  return (
    <div className={compact ? 'mt-0.5' : 'mt-1'} data-testid="setor-ramp">
      <div className="flex h-2.5 rounded overflow-hidden border border-gray-200">
        {scale.colors.map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}
      </div>
      <div className="flex justify-around text-[10px] text-gray-600 tabular-nums">
        {scale.breaks.map((b) => <span key={b}>{f(b)}</span>)}
      </div>
    </div>
  );
}

function SetoresLegend({ t, fmt, metric, setMetric, scale, on, setOn, loading, count, mobile, en }: {
  t: any; fmt: Intl.NumberFormat; metric: SetorMetric; setMetric: (m: SetorMetric) => void; scale: SetorScale;
  on: boolean; setOn: (f: (v: boolean) => boolean) => void; loading: boolean; count: number; mobile?: boolean; en?: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{t('setores.title')}</span>
        <button type="button" className={`${mobile ? 'min-h-11 px-3 rounded-lg text-sm' : 'text-xs px-2 py-1 rounded'} border border-gray-300 hover:bg-gray-50`} onClick={() => setOn((v) => !v)} aria-pressed={on} aria-label={t('setores.toggle')} data-testid={mobile ? 'mobile-setores-toggle' : 'setores-toggle'}>
          {on ? t('setores.hide') : t('setores.show')}
        </button>
      </div>
      <label className="block text-xs text-gray-600">{t('setores.metric')}
        <select className={`input mt-0.5 ${mobile ? '' : 'py-1 text-sm'}`} value={metric} onChange={(e) => setMetric(e.target.value as SetorMetric)} data-testid={mobile ? 'mobile-setor-metric' : 'setor-metric'}>
          {SETOR_METRICS.map((m) => <option key={m} value={m}>{t(`setores.m.${m}`)}</option>)}
          <optgroup label={en ? 'Land use (exploration)' : 'Uso do solo (exploração)'}>
            {LU_SETOR_METRICS.map((m) => <option key={m} value={m}>{en ? LU_METRIC_LABEL[m].en : LU_METRIC_LABEL[m].pt}</option>)}
          </optgroup>
        </select>
      </label>
      {loading ? <p className="text-xs text-gray-500">{t('setores.loading')}</p> : count === 0 ? <p className="text-xs text-gray-500">{t('setores.none')}</p> : (
        <>
          <SetorRamp scale={scale} fmt={fmt} metric={metric} />
          {metric === 'idx' && <div className="flex justify-between text-[10px] text-gray-500"><span>{t('setores.idxLow')}</span><span>{t('setores.idxHigh')}</span></div>}
          <div className="flex items-center gap-1.5 text-xs text-gray-600"><span className="inline-block w-3 h-3 rounded-sm" style={{ background: NO_DATA_COLOR }} />{t('setores.noData')}</div>
          <p className="text-xs text-gray-600">{t('setores.count', { count })}</p>
        </>
      )}
      <p className="text-[11px] text-orange-800 bg-orange-50 rounded px-1.5 py-1">{t('setores.estimate')}</p>
      <p className="text-[11px] text-gray-500">{t('setores.source')}</p>
    </div>
  );
}

function SetoresPanel({ t, fmt, locale, setores, top, total, metric, setMetric }: {
  t: any; fmt: Intl.NumberFormat; locale: string; setores: GeoJSON.FeatureCollection | null; top: SetorProps[]; total: MunTotal; metric: SetorMetric; setMetric: (m: SetorMetric) => void;
}) {
  const sum = setores ? setores.features.reduce((s, f) => s + (Number((f.properties as SetorProps).casos_est) || 0), 0) : null;
  return (
    <div className="space-y-3" data-testid="setores-panel">
      <p className="text-orange-900 bg-orange-50 border border-orange-200 rounded p-2 text-xs">{t('setores.panel.intro')}</p>
      <div>
        <p>{t('setores.panel.total')}: <strong data-testid="setores-total">{total.casos != null ? fmt.format(total.casos) : '—'}</strong></p>
        {total.lo != null && total.hi != null && (
          <p className="text-xs text-gray-600">{fmt.format(total.lo)}–{fmt.format(total.hi)} ({total.kind === 'modelo' ? t('setores.panel.interval95') : t('setores.panel.intervalScen')})</p>
        )}
        {sum != null && <p className="text-xs text-gray-600">{t('setores.panel.sum')}: <span data-testid="setores-sum">{fmt.format(sum)}</span> · {t('setores.count', { count: setores!.features.length })}</p>}
      </div>
      <label className="block text-xs text-gray-600">{t('setores.metric')}
        <select className="input mt-0.5" value={metric} onChange={(e) => setMetric(e.target.value as SetorMetric)} data-testid="panel-setor-metric">
          {SETOR_METRICS.map((m) => <option key={m} value={m}>{t(`setores.m.${m}`)}</option>)}
        </select>
      </label>
      <div>
        <h3 className="font-semibold">{t('setores.panel.top')}</h3>
        <p className="text-xs text-gray-500">{t('setores.panel.topHint')}</p>
        {!setores ? <p className="text-xs">{t('setores.loading')}</p> : top.length === 0 ? <p className="text-xs">{t('setores.none')}</p> : (
          <table className="w-full text-xs mt-1" data-testid="setores-top">
            <thead><tr className="text-left text-gray-500"><th className="font-medium">{t('setores.panel.cols.setor')}</th><th className="font-medium text-right">{t('setores.panel.cols.casos')}</th><th className="font-medium text-right">{t('setores.panel.cols.inc')}</th><th className="font-medium text-right">{t('setores.panel.cols.idx')}</th></tr></thead>
            <tbody>
              {top.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="py-1 pr-1"><div className="font-mono">{p.id.slice(7)}</div>{p.b && <div className="text-gray-500 truncate max-w-[10rem]">{p.b}</div>}</td>
                  <td className="text-right tabular-nums">{p.casos_est != null ? fmt.format(p.casos_est) : '—'}</td>
                  <td className="text-right tabular-nums">{p.inc_est != null ? fmt.format(p.inc_est) : '—'}</td>
                  <td className="text-right tabular-nums">{p.idx != null ? fmt.format(p.idx) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-[11px] text-gray-500">{t('setores.source')}</p>
      <a href={`${locale === 'en' ? bp('/en') : bp('/pt')}/como-calculamos#setores`} className="text-xs text-primary-700 underline">{t('setores.panel.method')}</a>
    </div>
  );
}

function CnesKey({ t, compact }: { t: (k: string) => string; compact?: boolean }) {
  const items = [
    ['ubs', CNES_COLORS.ubs],
    ['hospital', CNES_COLORS.hospital],
    ['upa', CNES_COLORS.upa],
    ['other', CNES_COLORS.other],
  ] as const;
  return (
    <ul className={compact ? 'flex flex-wrap gap-x-3 gap-y-0.5' : 'mt-1 space-y-0.5'} data-testid="cnes-key">
      {items.map(([k, c]) => (
        <li key={k} className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 rounded-full border border-slate-800 shrink-0" style={{ background: c }} />
          <span>{t(`cnes.${k}`)}</span>
        </li>
      ))}
    </ul>
  );
}

function MunPanel(props: any) {
  const { detail, t, fmt, sub, setSub, onClose, horizon, sens, doses, kits, hosp, priceDose, setPriceDose, priceKit, setPriceKit, cover, setCover, esgotoExtra, setEsgotoExtra, assumptions, locale, setores, setoresTop, munTotal, setorMetric, setSetorMetric, lu } = props;
  if (!detail) return <aside className="absolute right-0 top-0 h-full w-full md:w-96 bg-white shadow-xl p-4 max-md:top-auto max-md:max-h-[85vh] max-md:rounded-t-2xl">…</aside>;
  const projCases = detail.projecao.reduce((s: number, p: any) => s + p.p50, 0) * (1 + sens);
  const years = horizon === '6m' ? 0.5 : horizon === '1a' ? 1 : horizon === '2a' ? 2 : horizon === '3a' ? 3 : null;
  const scenario = years ? detail.cenarios.base * years : projCases;
  const chart = [
    ...detail.historico.slice(-24).map((h: any) => ({ x: `${h.ano}-${String(h.mes).padStart(2, '0')}`, casos: h.casos, inf: null, sup: null })),
    ...detail.projecao.map((p: any) => ({ x: `${p.ano}-${String(p.mes).padStart(2, '0')}`, casos: null, inf: p.p50, sup: p.p975 })),
  ];
  return (
    <aside className="absolute right-0 top-0 bottom-0 md:bottom-auto md:h-full w-full md:w-[26rem] bg-white shadow-2xl border-l z-30 flex flex-col max-md:h-[42vh] max-h-[85vh] md:max-h-none max-md:top-auto max-md:rounded-t-2xl" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="p-3 border-b">
        <div className="flex justify-between gap-2">
          <div>
            <h2 className="font-bold text-lg">{detail.nome}</h2>
            <p className="text-xs text-gray-500">{detail.macro} · {detail.regiao}</p>
          </div>
          <button onClick={onClose} aria-label={t('panel.close')} className="px-2">×</button>
        </div>
        <div className="flex gap-1 mt-2 overflow-x-auto text-sm">
          {['resumo', 'setores', 'usosolo', 'serie', 'internacoes', 'censo', 'insumos'].map((id) => (
            <button key={id} onClick={() => setSub(id)} data-testid={`panel-tab-${id}`} className={`px-2 py-1 rounded whitespace-nowrap ${sub === id ? 'bg-primary-100 text-primary-800' : ''}`}>{t(`panel.${id}`)}</button>
          ))}
        </div>
        <a href={`${locale === 'en' ? bp('/en') : bp('/pt')}/3d?m=${detail.codigo}`} className="inline-block mt-2 mr-2 px-2 py-1 rounded bg-amber-400 text-primary-900 text-xs font-bold" data-testid="panel-ver-3d">{t('panel.ver3d')}</a>
        <a href={`${locale === 'en' ? bp('/en') : bp('/pt')}/relatorio?municipio=${detail.codigo}`} className="text-xs text-primary-700 underline">{locale === 'en' ? 'PDF report' : 'Relatório PDF'}</a>
        {' · '}
        <a href={locale === 'en' ? bp('/en/como-calculamos') : bp('/pt/como-calculamos')} className="text-xs text-primary-700 underline">{t('panel.how')}</a>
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
        {sub === 'setores' && (
          <SetoresPanel t={t} fmt={fmt} locale={locale} setores={setores} top={setoresTop} total={munTotal} metric={setorMetric} setMetric={setSetorMetric} />
        )}
        {sub === 'usosolo' && (
          <UsoSoloPanel
            en={locale === 'en'} fmt={fmt} locale={locale} doc={lu.doc} loading={lu.loading} setoresLu={lu.map} setores={setores}
            layer={lu.layer} setLayer={lu.setLayer} osmCats={lu.osmCats} setOsmCats={lu.setOsmCats} comercial={lu.comOn} setComercial={lu.setComOn}
            metric={setorMetric} setMetric={setSetorMetric}
          />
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
