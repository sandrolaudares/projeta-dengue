import { bp } from '@/lib/base';
export type HorizonId = '3m' | '6m' | '1a' | '2a' | '3a';
export type ScenarioId = 'base' | 'otimista' | 'critico';
export type MapLevel = 'municipio' | 'regiao' | 'macro';
export type MapMetric = 'risco' | 'inc' | 'casos' | 'internacoes' | 'vulnerabilidade';

export const HORIZON_YEARS: Record<HorizonId, number | null> = {
  '3m': null,
  '6m': 0.5,
  '1a': 1,
  '2a': 2,
  '3a': 3,
};

export const SCENARIO_FACTOR: Record<ScenarioId, number> = {
  base: 1,
  otimista: 0.7,
  critico: 1.5,
};

export const RISK_COLOR: Record<string, string> = {
  baixo: '#059669',
  moderado: '#d97706',
  alto: '#ea580c',
  muito_alto: '#b91c1c',
  sem_dado: '#d1d5db',
};

export const LEVEL_SOURCE: Record<MapLevel, string> = {
  municipio: bp('/data/mg.geojson'),
  regiao: bp('/data/regioes.geojson'),
  macro: bp('/data/macro.geojson'),
};

export function riskFromInc(inc: number | null | undefined): string {
  if (inc == null || !Number.isFinite(inc)) return 'sem_dado';
  if (inc < 50) return 'baixo';
  if (inc < 150) return 'moderado';
  if (inc < 400) return 'alto';
  return 'muito_alto';
}

export type MapPropsIn = {
  pop?: number | null;
  proj3?: number | null;
  inc3?: number | null;
  risco?: string | null;
  anual?: number | null;
  taxa_internacao?: number | null;
  internacoes3?: number | null;
  vuln?: number | null;
};

export type MapViewMetrics = {
  casos: number | null;
  inc: number | null;
  risco: string;
  internacoes: number | null;
  vuln: number | null;
};

/** Same rule as the municipality panel: 3 months uses the model; longer horizons scale last-year cases. */
export function viewMetrics(p: MapPropsIn, horizon: HorizonId, scenario: ScenarioId): MapViewMetrics {
  const years = HORIZON_YEARS[horizon] ?? null;
  const mult = SCENARIO_FACTOR[scenario] ?? 1;
  const pop = p.pop != null && Number.isFinite(Number(p.pop)) ? Number(p.pop) : null;
  let casos: number | null;
  if (years == null) {
    casos = p.proj3 != null && Number.isFinite(Number(p.proj3)) ? Number(p.proj3) * mult : null;
  } else {
    casos = p.anual != null && Number.isFinite(Number(p.anual)) ? Number(p.anual) * years * mult : null;
  }
  const inc = casos != null && pop ? (casos / pop) * 1e5 : null;
  let internacoes: number | null = null;
  if (casos != null && p.taxa_internacao != null && Number.isFinite(Number(p.taxa_internacao))) {
    internacoes = casos * Number(p.taxa_internacao);
  } else if (years == null && p.internacoes3 != null && Number.isFinite(Number(p.internacoes3))) {
    internacoes = Number(p.internacoes3) * mult;
  }
  return {
    casos,
    inc,
    risco: riskFromInc(inc),
    internacoes,
    vuln: p.vuln != null && Number.isFinite(Number(p.vuln)) ? Number(p.vuln) : null,
  };
}

export function decorateFeatureCollection(
  fc: GeoJSON.FeatureCollection,
  horizon: HorizonId,
  scenario: ScenarioId,
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (fc.features || []).map((f) => {
      const props = { ...(f.properties || {}) } as Record<string, unknown>;
      const view = viewMetrics(props as MapPropsIn, horizon, scenario);
      return {
        ...f,
        properties: {
          ...props,
          casos_view: view.casos,
          inc_view: view.inc,
          risco_view: view.risco,
          internacoes_view: view.internacoes,
          vuln_view: view.vuln,
        },
      };
    }),
  };
}

export function unionBBox(
  fc: GeoJSON.FeatureCollection,
  predicate: (props: Record<string, unknown>) => boolean,
): [number, number, number, number] | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const f of fc.features || []) {
    const props = (f.properties || {}) as Record<string, unknown>;
    if (!predicate(props)) continue;
    const bbox = props.bbox as number[] | undefined;
    if (Array.isArray(bbox) && bbox.length === 4) {
      w = Math.min(w, bbox[0]);
      s = Math.min(s, bbox[1]);
      e = Math.max(e, bbox[2]);
      n = Math.max(n, bbox[3]);
    }
  }
  if (!Number.isFinite(w) || !Number.isFinite(s) || !Number.isFinite(e) || !Number.isFinite(n)) return null;
  return [w, s, e, n];
}

export function defaultMetricForTab(tab: string): MapMetric {
  if (tab === 'internacoes') return 'internacoes';
  if (tab === 'vulnerabilidade') return 'vulnerabilidade';
  if (tab === 'projecoes') return 'casos';
  return 'risco';
}

export function paintForMetric(metric: MapMetric): unknown {
  if (metric === 'vulnerabilidade') {
    return [
      'case',
      ['==', ['get', 'vuln_view'], null], '#d1d5db',
      ['interpolate', ['linear'], ['get', 'vuln_view'],
        0, '#059669',
        5, '#84cc16',
        12, '#d97706',
        25, '#ea580c',
        40, '#b91c1c',
      ],
    ];
  }
  if (metric === 'casos') {
    return [
      'case',
      ['==', ['get', 'casos_view'], null], '#d1d5db',
      ['interpolate', ['linear'], ['get', 'casos_view'],
        0, '#ecfdf5',
        20, '#059669',
        80, '#d97706',
        250, '#ea580c',
        800, '#b91c1c',
      ],
    ];
  }
  if (metric === 'internacoes') {
    return [
      'case',
      ['==', ['get', 'internacoes_view'], null], '#d1d5db',
      ['interpolate', ['linear'], ['get', 'internacoes_view'],
        0, '#eff6ff',
        1, '#93c5fd',
        5, '#3b82f6',
        20, '#1d4ed8',
        80, '#1e3a8a',
      ],
    ];
  }
  if (metric === 'inc') {
    return [
      'case',
      ['==', ['get', 'inc_view'], null], '#d1d5db',
      ['interpolate', ['linear'], ['get', 'inc_view'],
        0, '#059669',
        50, '#84cc16',
        150, '#d97706',
        400, '#ea580c',
        800, '#b91c1c',
      ],
    ];
  }
  return [
    'match',
    ['get', 'risco_view'],
    'baixo', '#059669',
    'moderado', '#d97706',
    'alto', '#ea580c',
    'muito_alto', '#b91c1c',
    '#d1d5db',
  ];
}
