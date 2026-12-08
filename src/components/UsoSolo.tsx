'use client';

import { useMemo, useState } from 'react';
import type { LuDoc, LuLayer, OsmCat, SetorLu } from '@/lib/usosolo';
import { AGE_COLORS, AGE_EPOCHS, COMERCIAL_COLOR, LU_COLORS, LU_GROUPS, OSM_CATS, OSM_COLORS } from '@/lib/usosolo';
import type { SetorMetric } from '@/lib/setores';
import { LU_SETOR_METRICS } from '@/lib/setores';
import { bp } from '@/lib/base';

type Txt = { pt: string; en: string };
const L = (en: boolean, x: Txt) => (en ? x.en : x.pt);

export const LU_GROUP_LABEL: Record<string, Txt> = {
  urb: { pt: 'Área construída', en: 'Built-up' },
  arv: { pt: 'Árvores / floresta', en: 'Trees / forest' },
  campo: { pt: 'Campo, pastagem e arbustos', en: 'Grassland, pasture, shrubs' },
  lav: { pt: 'Lavoura', en: 'Cropland' },
  agua: { pt: 'Água e áreas úmidas', en: 'Water and wetlands' },
  solo: { pt: 'Solo exposto', en: 'Bare soil' },
};
export const OSM_LABEL: Record<OsmCat | 'comercial', Txt> = {
  onibus: { pt: 'Pontos de ônibus', en: 'Bus stops' },
  borracharia: { pt: 'Borracharias', en: 'Tyre shops' },
  sucata: { pt: 'Ferros-velhos e reciclagem', en: 'Scrap yards and recycling' },
  cemiterio: { pt: 'Cemitérios', en: 'Cemeteries' },
  baldio: { pt: 'Terrenos baldios', en: 'Vacant lots' },
  obra: { pt: 'Construções (obras)', en: 'Construction sites' },
  posto: { pt: 'Postos de combustível', en: 'Fuel stations' },
  lavajato: { pt: 'Lava-jatos', en: 'Car washes' },
  comercial: { pt: 'Áreas comerciais / varejo', en: 'Commercial / retail areas' },
};
export const LU_METRIC_LABEL: Record<string, Txt> = {
  lu_p90: { pt: '% da área ocupada já ocupada em 1990', en: '% of built area already built by 1990' },
  lu_ano: { pt: 'Época mediana da ocupação', en: 'Median epoch of occupation' },
  lu_imp: { pt: '% de superfície construída (impermeável)', en: '% built-up (impervious) surface' },
  lu_urb: { pt: '% área construída (cobertura)', en: '% built-up (land cover)' },
  lu_com: { pt: '% em área comercial/varejo (OSM)', en: '% in commercial/retail area (OSM)' },
  lu_osmkm: { pt: 'Pontos de risco OSM por km²', en: 'OSM risk points per km²' },
};

export function osmLabels(en: boolean): Record<string, string> {
  return Object.fromEntries(Object.entries(OSM_LABEL).map(([k, v]) => [k, L(en, v)]));
}

export function HypothesisNote({ en }: { en: boolean }) {
  return (
    <div className="bg-amber-50 border-l-4 border-amber-500 rounded p-2 text-xs text-amber-950" data-testid="usosolo-hypothesis">
      <p className="font-semibold">{en ? 'Hypothesis to explore (literature), not a result of our data' : 'Hipótese para explorar (literatura), não resultado dos nossos dados'}</p>
      <p className="mt-0.5">{en
        ? 'Central commercial areas and areas of old occupation tend to concentrate cases (old buildings, gutters, water tanks, closed properties). Public SINAN data have no neighbourhood, so we cannot measure this here; the layers below show where these conditions are.'
        : 'Áreas comerciais centrais e de ocupação antiga tendem a concentrar casos (construções antigas, calhas, caixas d’água, imóveis fechados). O SINAN público não tem bairro, então não dá para medir isso aqui; as camadas abaixo mostram onde essas condições estão.'}</p>
    </div>
  );
}

export function LuLegend({ en, layer, osmCats, comercial, compact }: { en: boolean; layer: LuLayer; osmCats: string[]; comercial: boolean; compact?: boolean }) {
  if (layer === 'none' && osmCats.length === 0 && !comercial) return null;
  return (
    <div className="space-y-1.5 text-xs" data-testid="usosolo-legend">
      {layer === 'cob' && (
        <div>
          <div className="font-semibold">{en ? 'Land cover (ESA WorldCover 2021)' : 'Cobertura do solo (ESA WorldCover 2021)'}</div>
          <ul className={compact ? 'flex flex-wrap gap-x-2 gap-y-0.5' : 'grid grid-cols-2 gap-x-2 gap-y-0.5 mt-0.5'}>
            {LU_GROUPS.map((g) => <li key={g} className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm shrink-0" style={{ background: LU_COLORS[g] }} />{L(en, LU_GROUP_LABEL[g])}</li>)}
          </ul>
        </div>
      )}
      {layer === 'idade' && (
        <div>
          <div className="font-semibold">{en ? 'Epoch of occupation (GHSL, ≥20% built)' : 'Época da ocupação (GHSL, ≥20% construído)'}</div>
          <div className="flex h-2.5 rounded overflow-hidden border border-gray-200 mt-0.5">{AGE_COLORS.map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}</div>
          <div className="flex justify-between text-[10px] text-gray-600"><span>{en ? '≤1975 (old)' : '≤1975 (antiga)'}</span><span>1995</span><span>{en ? '2020 (recent)' : '2020 (recente)'}</span></div>
        </div>
      )}
      {(osmCats.length > 0 || comercial) && (
        <div>
          <div className="font-semibold">{en ? 'Risk points (OpenStreetMap)' : 'Pontos de risco (OpenStreetMap)'}</div>
          <ul className={compact ? 'flex flex-wrap gap-x-2 gap-y-0.5' : 'grid grid-cols-2 gap-x-2 gap-y-0.5 mt-0.5'}>
            {OSM_CATS.filter((k) => osmCats.includes(k)).map((k) => <li key={k} className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full border border-white shadow shrink-0" style={{ background: OSM_COLORS[k] }} />{L(en, OSM_LABEL[k])}</li>)}
            {comercial && <li className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm border border-dashed shrink-0" style={{ background: `${COMERCIAL_COLOR}55`, borderColor: COMERCIAL_COLOR }} />{L(en, OSM_LABEL.comercial)}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

export function LuControls({ en, layer, setLayer, osmCats, setOsmCats, comercial, setComercial, counts, mobile }: {
  en: boolean; layer: LuLayer; setLayer: (l: LuLayer) => void; osmCats: string[]; setOsmCats: (c: string[]) => void;
  comercial: boolean; setComercial: (v: boolean) => void; counts?: Partial<Record<string, number>>; mobile?: boolean;
}) {
  const btn = mobile ? 'min-h-11 px-3 rounded-lg text-sm' : 'px-2 py-1 rounded text-xs';
  const toggleCat = (k: string) => setOsmCats(osmCats.includes(k) ? osmCats.filter((x) => x !== k) : [...osmCats, k]);
  return (
    <div className="space-y-2" data-testid={mobile ? 'mobile-usosolo-controls' : 'usosolo-controls'}>
      <div>
        <div className="text-xs text-gray-600 mb-1">{en ? 'Map layer' : 'Camada no mapa'}</div>
        <div className="flex flex-wrap gap-1" role="radiogroup">
          {(['none', 'cob', 'idade'] as LuLayer[]).map((id) => (
            <button key={id} type="button" role="radio" aria-checked={layer === id} onClick={() => setLayer(id)} data-testid={`${mobile ? 'mobile-' : ''}lu-layer-${id}`}
              className={`${btn} border ${layer === id ? 'bg-primary-600 text-white border-primary-600' : 'border-gray-300 hover:bg-gray-50'}`}>
              {id === 'none' ? (en ? 'None' : 'Nenhuma') : id === 'cob' ? (en ? 'Land cover' : 'Cobertura do solo') : (en ? 'Age of occupation' : 'Idade da ocupação')}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between text-xs text-gray-600 mb-1">
          <span>{en ? 'OpenStreetMap points' : 'Pontos do OpenStreetMap'}</span>
          <span className="flex gap-2">
            <button type="button" className="underline" onClick={() => setOsmCats([...OSM_CATS])} data-testid={`${mobile ? 'mobile-' : ''}osm-all`}>{en ? 'all' : 'todos'}</button>
            <button type="button" className="underline" onClick={() => setOsmCats([])}>{en ? 'none' : 'nenhum'}</button>
          </span>
        </div>
        <ul className={mobile ? 'space-y-1' : 'grid grid-cols-2 gap-x-2 gap-y-0.5'}>
          {OSM_CATS.map((k) => (
            <li key={k}>
              <label className={`flex items-center gap-1.5 ${mobile ? 'min-h-11 text-sm' : 'text-xs'} cursor-pointer`}>
                <input type="checkbox" checked={osmCats.includes(k)} onChange={() => toggleCat(k)} data-testid={`${mobile ? 'mobile-' : ''}osm-cat-${k}`} />
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: OSM_COLORS[k] }} />
                <span>{L(en, OSM_LABEL[k])}{counts ? ` (${counts[k] ?? 0})` : ''}</span>
              </label>
            </li>
          ))}
          <li>
            <label className={`flex items-center gap-1.5 ${mobile ? 'min-h-11 text-sm' : 'text-xs'} cursor-pointer`}>
              <input type="checkbox" checked={comercial} onChange={() => setComercial(!comercial)} data-testid={`${mobile ? 'mobile-' : ''}osm-comercial`} />
              <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: `${COMERCIAL_COLOR}66` }} />
              <span>{L(en, OSM_LABEL.comercial)}{counts ? ` (${counts.comercial ?? 0})` : ''}</span>
            </label>
          </li>
        </ul>
      </div>
    </div>
  );
}

type SortKey = 'p90' | 'imp' | 'com' | 'osm' | 'idx';

export function UsoSoloPanel({ en, fmt, doc, loading, setoresLu, setores, layer, setLayer, osmCats, setOsmCats, comercial, setComercial, metric, setMetric, locale }: {
  en: boolean; fmt: Intl.NumberFormat; doc: LuDoc | null; loading: boolean; setoresLu: Map<string, SetorLu>;
  setores: GeoJSON.FeatureCollection | null; layer: LuLayer; setLayer: (l: LuLayer) => void; osmCats: string[]; setOsmCats: (c: string[]) => void;
  comercial: boolean; setComercial: (v: boolean) => void; metric: SetorMetric; setMetric: (m: SetorMetric) => void; locale: string;
}) {
  const [sort, setSort] = useState<SortKey>('p90');
  const pct = (v: number | null | undefined) => (v == null ? '—' : `${fmt.format(v)}%`);
  const m = doc?.mun;
  const rows = useMemo(() => {
    if (!setores) return [];
    const list = setores.features.map((f) => {
      const p = (f.properties || {}) as Record<string, any>;
      const x = setoresLu.get(String(p.id));
      return { id: String(p.id), b: p.b as string | null, pop: Number(p.pop) || 0, idx: p.idx as number | null, x };
    }).filter((r) => r.x && r.pop >= 50);
    const val = (r: typeof list[number]) => {
      const x = r.x!;
      return sort === 'p90' ? (x.p90 ?? -1) : sort === 'imp' ? (x.imp ?? -1) : sort === 'com' ? x.com : sort === 'osm' ? x.osmTotal : (r.idx ?? -9);
    };
    return list.sort((a, b) => val(b) - val(a)).slice(0, 15);
  }, [setores, setoresLu, sort]);
  return (
    <div className="space-y-3" data-testid="usosolo-panel">
      <HypothesisNote en={en} />
      {loading || !m ? <p className="text-xs text-gray-500">{en ? 'Loading land use…' : 'Carregando uso do solo…'}</p> : (
        <>
          <div>
            <h3 className="font-semibold">{en ? 'Municipality' : 'Município'}</h3>
            <div className="flex h-3 rounded overflow-hidden border border-gray-200 mt-1" data-testid="usosolo-bar">
              {LU_GROUPS.map((g) => (m[g] ? <span key={g} title={`${L(en, LU_GROUP_LABEL[g])}: ${pct(m[g])}`} style={{ width: `${m[g]}%`, background: LU_COLORS[g] }} /> : null))}
            </div>
            <ul className="grid grid-cols-2 gap-x-3 text-xs mt-1">
              {LU_GROUPS.map((g) => <li key={g} className="flex justify-between gap-1"><span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: LU_COLORS[g] }} />{L(en, LU_GROUP_LABEL[g])}</span><span className="tabular-nums">{pct(m[g])}</span></li>)}
            </ul>
            <dl className="grid grid-cols-2 gap-2 mt-2 text-xs">
              <div className="card p-2"><dt className="text-gray-500">{en ? 'Built-up surface (GHSL 2020)' : 'Superfície construída (GHSL 2020)'}</dt><dd className="font-semibold text-base" data-testid="usosolo-imp">{pct(m.imp)}</dd></div>
              <div className="card p-2"><dt className="text-gray-500">{en ? 'Built area already built by 1990' : 'Área ocupada que já era ocupada em 1990'}</dt><dd className="font-semibold text-base" data-testid="usosolo-p90">{pct(m.p90)}</dd></div>
            </dl>
            {m.osm && (
              <p className="text-xs text-gray-600 mt-2" data-testid="usosolo-osm-mun">
                OSM: {OSM_CATS.filter((k) => (m.osm?.[k] || 0) > 0).map((k) => `${L(en, OSM_LABEL[k]).toLowerCase()} ${m.osm?.[k]}`).join(' · ') || (en ? 'no mapped points' : 'nenhum ponto mapeado')}
                {m.osm.comercial ? ` · ${L(en, OSM_LABEL.comercial).toLowerCase()} ${m.osm.comercial}` : ''}
              </p>
            )}
          </div>
          <LuControls en={en} layer={layer} setLayer={setLayer} osmCats={osmCats} setOsmCats={setOsmCats} comercial={comercial} setComercial={setComercial} counts={m.osm} />
          <label className="block text-xs text-gray-600">{en ? 'Colour the tracts by' : 'Colorir os setores por'}
            <select className="input mt-0.5" value={metric} onChange={(e) => setMetric(e.target.value as SetorMetric)} data-testid="lu-setor-metric">
              <option value="idx">{en ? 'Vulnerability index (projection)' : 'Índice de vulnerabilidade (projeção)'}</option>
              {LU_SETOR_METRICS.map((k) => <option key={k} value={k}>{L(en, LU_METRIC_LABEL[k])}</option>)}
            </select>
          </label>
          <p className="text-[11px] text-gray-500">{en ? 'Land-use variables are for exploration; they do not change the projection or the tract weights.' : 'As variáveis de uso do solo são para exploração; não mudam a projeção nem os pesos dos setores.'}</p>
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">{en ? 'Tracts' : 'Setores'}</h3>
              <label className="text-xs text-gray-600">{en ? 'sort by' : 'ordenar por'}{' '}
                <select className="border rounded px-1 py-0.5 text-xs" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} data-testid="lu-sort">
                  <option value="p90">{en ? 'old occupation' : 'ocupação antiga'}</option>
                  <option value="imp">{en ? 'built-up' : 'construído'}</option>
                  <option value="com">{en ? 'commercial area' : 'área comercial'}</option>
                  <option value="osm">{en ? 'OSM points' : 'pontos OSM'}</option>
                  <option value="idx">{en ? 'vulnerability' : 'vulnerabilidade'}</option>
                </select>
              </label>
            </div>
            <p className="text-[11px] text-gray-500">{en ? '15 tracts with at least 50 residents.' : '15 setores com pelo menos 50 moradores.'}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs mt-1" data-testid="usosolo-table">
                <thead><tr className="text-left text-gray-500">
                  <th className="font-medium">{en ? 'Tract' : 'Setor'}</th>
                  <th className="font-medium text-right" title={L(en, LU_METRIC_LABEL.lu_imp)}>{en ? 'Built' : 'Constr.'}</th>
                  <th className="font-medium text-right" title={L(en, LU_METRIC_LABEL.lu_ano)}>{en ? 'Epoch' : 'Época'}</th>
                  <th className="font-medium text-right" title={L(en, LU_METRIC_LABEL.lu_p90)}>≤1990</th>
                  <th className="font-medium text-right" title={L(en, LU_METRIC_LABEL.lu_com)}>{en ? 'Comm.' : 'Com.'}</th>
                  <th className="font-medium text-right" title="OpenStreetMap">OSM</th>
                  <th className="font-medium text-right">{en ? 'Index' : 'Índice'}</th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t">
                      <td className="py-1 pr-1"><div className="font-mono">{r.id.slice(7)}</div>{r.b && <div className="text-gray-500 truncate max-w-[8rem]">{r.b}</div>}</td>
                      <td className="text-right tabular-nums">{pct(r.x!.imp)}</td>
                      <td className="text-right tabular-nums">{r.x!.ano ?? '—'}</td>
                      <td className="text-right tabular-nums">{pct(r.x!.p90)}</td>
                      <td className="text-right tabular-nums">{r.x!.com ? pct(r.x!.com) : '—'}</td>
                      <td className="text-right tabular-nums">{r.x!.osmTotal || '—'}</td>
                      <td className="text-right tabular-nums">{r.idx != null ? fmt.format(r.idx) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="text-[11px] text-gray-500">{en
            ? `Sources: ESA WorldCover 2021 (10 m); JRC GHSL GHS-BUILT-S R2023A (1975–2020, 100 m); OpenStreetMap contributors (ODbL); IBGE 2022 tracts. Analysis grid ≈ ${doc?.res_m ?? '—'} m.`
            : `Fontes: ESA WorldCover 2021 (10 m); JRC GHSL GHS-BUILT-S R2023A (1975–2020, 100 m); colaboradores do OpenStreetMap (ODbL); setores IBGE 2022. Grade de análise ≈ ${doc?.res_m ?? '—'} m.`}</p>
        </>
      )}
      <a href={`${locale === 'en' ? bp('/en') : bp('/pt')}/como-calculamos#usosolo`} className="text-xs text-primary-700 underline">{en ? 'How land use is computed' : 'Como calculamos o uso do solo'}</a>
    </div>
  );
}
