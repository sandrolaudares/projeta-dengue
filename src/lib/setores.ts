import type { HorizonId, ScenarioId } from '@/lib/mapView';
import { HORIZON_YEARS, SCENARIO_FACTOR } from '@/lib/mapView';

/** Tract (setor censitário) metrics shown on the map. */
export type SetorMetric = 'inc' | 'casos' | 'idx' | 'pop' | 'san' | 'lu_p90' | 'lu_ano' | 'lu_imp' | 'lu_urb' | 'lu_com' | 'lu_osmkm';
export const SETOR_METRICS: SetorMetric[] = ['inc', 'casos', 'idx', 'pop', 'san'];
/** Land-use tract metrics (Uso do solo tab): exploration only, they do not change the projection. */
export const LU_SETOR_METRICS: SetorMetric[] = ['lu_p90', 'lu_ano', 'lu_imp', 'lu_urb', 'lu_com', 'lu_osmkm'];
export const isLuMetric = (m: SetorMetric) => m.startsWith('lu_');

/** Property key on the decorated feature for each metric. */
export const SETOR_KEY: Record<SetorMetric, string> = {
  inc: 'inc_est',
  casos: 'casos_est',
  idx: 'idx',
  pop: 'pop',
  san: 'san',
  lu_p90: 'lu_p90',
  lu_ano: 'lu_ano',
  lu_imp: 'lu_imp',
  lu_urb: 'lu_urb',
  lu_com: 'lu_com',
  lu_osmkm: 'lu_osmkm',
};

export const SEQ_COLORS = ['#fef3c7', '#fdba74', '#f97316', '#c2410c', '#7c2d12'];
export const DIV_COLORS = ['#2563eb', '#93c5fd', '#f5f5f4', '#fca5a5', '#b91c1c'];
export const NO_DATA_COLOR = '#d1d5db';

export type SetorProps = {
  id: string;
  u: number;
  b: string | null;
  pop: number;
  area: number | null;
  dens: number | null;
  ag: number | null;
  es: number | null;
  lx: number | null;
  san: number | null;
  renda: number | null;
  kids: number | null;
  zs: number | null;
  zr: number | null;
  zd: number | null;
  zc: number | null;
  idx: number | null;
  pct: number | null;
  m: number | null;
  w: number | null;
  casos_est?: number | null;
  inc_est?: number | null;
  lo_est?: number | null;
  hi_est?: number | null;
};

export type MunTotal = { casos: number | null; lo: number | null; hi: number | null; kind: 'modelo' | 'cenarios' };

/**
 * Municipal total for the current horizon and scenario, with the same rule the map uses
 * (3 months = model; longer horizons = last-year cases × years × scenario factor).
 * Interval: 3 months = sum of the monthly 2.5% and 97.5% quantiles; longer = optimistic–critical range.
 */
export function municipalTotal(
  m: { proj3?: number | null; anual?: number | null } | null | undefined,
  detail: { projecao?: { p025?: number; p975?: number }[] } | null | undefined,
  horizon: HorizonId,
  scenario: ScenarioId,
): MunTotal {
  const years = HORIZON_YEARS[horizon] ?? null;
  const mult = SCENARIO_FACTOR[scenario] ?? 1;
  if (!m) return { casos: null, lo: null, hi: null, kind: years == null ? 'modelo' : 'cenarios' };
  if (years == null) {
    const casos = m.proj3 != null ? Number(m.proj3) * mult : null;
    const pr = (detail?.projecao || []).slice(0, 3);
    const lo = pr.length ? pr.reduce((s, p) => s + (p.p025 || 0), 0) * mult : null;
    const hi = pr.length ? pr.reduce((s, p) => s + (p.p975 || 0), 0) * mult : null;
    return { casos, lo, hi, kind: 'modelo' };
  }
  const anual = m.anual != null ? Number(m.anual) : null;
  return {
    casos: anual != null ? anual * years * mult : null,
    lo: anual != null ? anual * years * SCENARIO_FACTOR.otimista : null,
    hi: anual != null ? anual * years * SCENARIO_FACTOR.critico : null,
    kind: 'cenarios',
  };
}

/** Distributes the municipal total across tracts by their weight (renormalized so the tracts sum to the total). */
export function decorateSetores(fc: GeoJSON.FeatureCollection | null, total: MunTotal): GeoJSON.FeatureCollection | null {
  if (!fc) return null;
  const sumW = fc.features.reduce((s, f) => s + (Number((f.properties as SetorProps).w) || 0), 0);
  return {
    type: 'FeatureCollection',
    features: fc.features.map((f) => {
      const p = f.properties as SetorProps;
      const share = sumW > 0 ? (Number(p.w) || 0) / sumW : 0;
      const casos = total.casos != null ? total.casos * share : null;
      return {
        ...f,
        properties: {
          ...p,
          share,
          casos_est: casos,
          inc_est: casos != null && p.pop > 0 ? (casos / p.pop) * 1e5 : null,
          lo_est: total.lo != null ? total.lo * share : null,
          hi_est: total.hi != null ? total.hi * share : null,
        },
      };
    }),
  };
}

function quantileBreaks(values: number[], n = 5): number[] {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length < 2) return [];
  const out: number[] = [];
  for (let i = 1; i < n; i++) {
    const q = v[Math.min(v.length - 1, Math.floor((i / n) * v.length))];
    if (!out.length || q > out[out.length - 1]) out.push(q);
  }
  return out;
}

export type SetorScale = { key: string; breaks: number[]; colors: string[] };

/** Class breaks for the legend and the MapLibre step expression. */
export function setorScale(fc: GeoJSON.FeatureCollection | null, metric: SetorMetric): SetorScale {
  const key = SETOR_KEY[metric];
  if (metric === 'idx') return { key, breaks: [-0.5, -0.15, 0.15, 0.5], colors: DIV_COLORS };
  if (metric === 'san') return { key, breaks: [0.02, 0.1, 0.25, 0.5], colors: SEQ_COLORS };
  if (metric === 'lu_p90') return { key, breaks: [10, 30, 50, 75], colors: SEQ_COLORS };
  if (metric === 'lu_imp') return { key, breaks: [5, 15, 30, 45], colors: SEQ_COLORS };
  if (metric === 'lu_urb') return { key, breaks: [10, 40, 70, 90], colors: SEQ_COLORS };
  if (metric === 'lu_com') return { key, breaks: [1, 10, 30, 60], colors: SEQ_COLORS };
  if (metric === 'lu_ano') return { key, breaks: [1980, 1990, 2000, 2010], colors: [...SEQ_COLORS].reverse() };
  const vals = (fc?.features || [])
    .map((f) => f.properties as SetorProps)
    .filter((p) => p.pop > 0)
    .map((p) => Number((p as Record<string, unknown>)[key]));
  const breaks = quantileBreaks(vals);
  return { key, breaks, colors: SEQ_COLORS.slice(SEQ_COLORS.length - (breaks.length + 1)) };
}

export function setorPaint(scale: SetorScale): unknown {
  const { key, breaks, colors } = scale;
  const step: unknown[] = ['step', ['to-number', ['get', key]], colors[0]];
  breaks.forEach((b, i) => step.push(b, colors[i + 1]));
  return [
    'case',
    key.startsWith('lu_') ? ['==', ['get', key], null] : ['any', ['==', ['get', key], null], ['<=', ['get', 'pop'], 0]], NO_DATA_COLOR,
    breaks.length ? step : colors[0],
  ];
}

/** Top priority tracts: highest estimated incidence among tracts with at least `minPop` residents. */
export function topSetores(fc: GeoJSON.FeatureCollection | null, n = 10, minPop = 100): SetorProps[] {
  if (!fc) return [];
  return fc.features
    .map((f) => f.properties as SetorProps)
    .filter((p) => p.pop >= minPop && p.inc_est != null)
    .sort((a, b) => (b.inc_est! - a.inc_est!) || (b.casos_est! - a.casos_est!))
    .slice(0, n);
}
