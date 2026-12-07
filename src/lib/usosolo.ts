/** Land use / land cover, age of occupation and OpenStreetMap risk points (per municipality and tract). */

export type LuGroup = 'urb' | 'arv' | 'campo' | 'lav' | 'agua' | 'solo';
export const LU_GROUPS: LuGroup[] = ['urb', 'arv', 'campo', 'lav', 'agua', 'solo'];
export const LU_COLORS: Record<LuGroup, string> = {
  urb: '#e11d48',
  arv: '#15803d',
  campo: '#facc15',
  lav: '#d946ef',
  agua: '#2563eb',
  solo: '#a8a29e',
};
export const AGE_EPOCHS = [1975, 1980, 1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020];
export const AGE_COLORS = ['#4c0519', '#800f1f', '#a50f15', '#cb181d', '#ef3b2c', '#fb6a4a', '#fc9272', '#fcbba1', '#fee0d2', '#fff5eb'];

export type OsmCat = 'onibus' | 'borracharia' | 'sucata' | 'cemiterio' | 'baldio' | 'obra' | 'posto' | 'lavajato';
export const OSM_CATS: OsmCat[] = ['onibus', 'borracharia', 'sucata', 'cemiterio', 'baldio', 'obra', 'posto', 'lavajato'];
export const OSM_COLORS: Record<OsmCat, string> = {
  onibus: '#0ea5e9',
  borracharia: '#111827',
  sucata: '#92400e',
  cemiterio: '#7c3aed',
  baldio: '#65a30d',
  obra: '#f59e0b',
  posto: '#be123c',
  lavajato: '#06b6d4',
};
export const COMERCIAL_COLOR = '#9333ea';

export type LuStats = {
  urb: number | null; arv: number | null; campo: number | null; lav: number | null; agua: number | null; solo: number | null;
  imp: number | null; ocup: number | null; ano: number | null; p90: number | null;
  osm?: Partial<Record<OsmCat | 'comercial', number>>;
};

export type LuDoc = {
  codigo: string;
  prefixo: string;
  res_m: number;
  img: { coords: [number, number][]; px: [number, number]; res_m: number };
  mun: LuStats;
  setores: { cols: string[]; ids: string[]; v: (number | null)[][]; osm_cols?: string[]; osm?: number[][] };
};

/** Per-tract land-use attributes, keyed by the full tract code. */
export type SetorLu = LuStats & { osmTotal: number; com: number; osmBy: Partial<Record<OsmCat, number>> };

export function setorLuMap(doc: LuDoc | null): Map<string, SetorLu> {
  const out = new Map<string, SetorLu>();
  if (!doc) return out;
  const { cols, ids, v, osm_cols: oc, osm } = doc.setores;
  ids.forEach((suf, i) => {
    const row = v[i] || [];
    const s: Record<string, unknown> = {};
    cols.forEach((c, j) => { s[c] = row[j] ?? null; });
    const osmBy: Partial<Record<OsmCat, number>> = {};
    let total = 0;
    let com = 0;
    if (oc && osm && osm[i]) {
      oc.forEach((c, j) => {
        const val = Number(osm[i][j]) || 0;
        if (c === 'com') com = val;
        else { osmBy[c as OsmCat] = val; total += val; }
      });
    }
    out.set(doc.prefixo + suf, { ...(s as LuStats), osmTotal: total, com, osmBy });
  });
  return out;
}

/** Adds land-use attributes (prefixed lu_) to the decorated tract features. */
export function mergeSetoresLu(fc: GeoJSON.FeatureCollection | null, lu: Map<string, SetorLu>): GeoJSON.FeatureCollection | null {
  if (!fc || lu.size === 0) return fc;
  return {
    ...fc,
    features: fc.features.map((f) => {
      const p = (f.properties || {}) as Record<string, unknown>;
      const x = lu.get(String(p.id));
      if (!x) return f;
      const area = Number(p.area) || 0;
      return {
        ...f,
        properties: {
          ...p,
          lu_urb: x.urb, lu_arv: x.arv, lu_imp: x.imp, lu_ano: x.ano, lu_p90: x.p90, lu_com: x.com,
          lu_osm: x.osmTotal, lu_osmkm: area > 0 ? x.osmTotal / area : null,
        },
      };
    }),
  };
}

export type LuLayer = 'none' | 'cob' | 'idade';
