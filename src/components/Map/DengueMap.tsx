'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { MapLevel, MapMetric, HorizonId, ScenarioId } from '@/lib/mapView';
import { COMERCIAL_COLOR, OSM_CATS, OSM_COLORS } from '@/lib/usosolo';
import {
  LEVEL_SOURCE,
  decorateFeatureCollection,
  paintForMetric,
  unionBBox,
} from '@/lib/mapView';
import { bp } from '@/lib/base';

export type DengueMapProps = {
  level: MapLevel;
  metric: MapMetric;
  horizon: HorizonId;
  scenario: ScenarioId;
  macro: string | null;
  selectedMunicipality: string | null;
  allowedCodes?: Set<string> | null;
  cnesVisible?: boolean;
  cnesLabels?: CnesLabels;
  onCnesLoaded?: (info: { codigo: string; count: number } | null) => void;
  /** Census tracts of the selected municipality, already decorated with the estimates. */
  setores?: GeoJSON.FeatureCollection | null;
  setorFillColor?: unknown;
  setoresVisible?: boolean;
  setorPopupHtml?: (props: Record<string, unknown>) => string;
  /** Land-use overlay image (WebP clipped to the municipality) or null. */
  luImage?: { url: string; coords: [number, number][] } | null;
  /** OpenStreetMap risk points and commercial areas of the selected municipality. */
  osm?: GeoJSON.FeatureCollection | null;
  osmCats?: string[];
  comercialVisible?: boolean;
  osmLabels?: Record<string, string>;
  /** Fill / land-use / tract opacity when a municipality is selected (so OSM streets show through). */
  themeOpacity?: number;
  /** Desktop: width (px) covered by the legend stack on the left, kept clear when zooming to a municipality. */
  leftInset?: number;
  onFeatureClick: (info: { level: MapLevel; codigo: string; nome: string; macro: string | null; regiao: string | null }) => void;
};

export type CnesLabels = {
  cnes: string;
  type: string;
  neighborhood: string;
  ownership: string;
  categories: Record<string, string>;
  owners: Record<string, string>;
};

export const CNES_COLORS = {
  ubs: '#16a34a',
  hospital: '#dc2626',
  upa: '#ea580c',
  other: '#6366f1',
} as const;

const CNES_GROUP_EXPR: any = [
  'match', ['get', 'k'],
  'atencao_basica', CNES_COLORS.ubs,
  'hospital', CNES_COLORS.hospital,
  'urgencia', CNES_COLORS.upa,
  CNES_COLORS.other,
];

const OSM_COLOR_EXPR: any = ['match', ['get', 'k'], ...OSM_CATS.flatMap((k) => [k, OSM_COLORS[k]]), '#6b7280'];

export function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

const DEFAULT_CENTER: [number, number] = [-44.6, -18.5];
const DEFAULT_ZOOM = 5.2;

const OSM_ATTR = '© OpenStreetMap © OpenFreeMap';
const CARTO_ATTR = '© OpenStreetMap © CARTO';
const HIDE_BASEMAP_FILL = /^(park|landcover|landuse|ne2)/;

function cartoTiles(kind: string): string[] {
  return ['a', 'b', 'c', 'd'].map((s) => `https://${s}.basemaps.cartocdn.com/${kind}/{z}/{x}/{y}@2x.png`);
}

const CARTO_STYLE = {
  version: 8 as const,
  sources: {
    'carto-streets': { type: 'raster' as const, tiles: cartoTiles('light_nolabels'), tileSize: 256, maxzoom: 20, attribution: CARTO_ATTR },
    'carto-labels': { type: 'raster' as const, tiles: cartoTiles('light_only_labels'), tileSize: 256, maxzoom: 20, attribution: CARTO_ATTR },
  },
  layers: [
    { id: 'bg', type: 'background' as const, paint: { 'background-color': '#e7eef6' } },
    { id: 'carto-streets', type: 'raster' as const, source: 'carto-streets' },
    { id: 'carto-labels', type: 'raster' as const, source: 'carto-labels' },
  ],
};

/** OpenFreeMap Positron (vector, no key). Falls back to CARTO light raster if the style cannot be fetched. */
async function loadBasemapStyle(): Promise<any> {
  try {
    const ctrl = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(8000) : undefined;
    const r = await fetch('https://tiles.openfreemap.org/styles/positron', ctrl ? { signal: ctrl } : undefined);
    if (!r.ok) throw new Error(String(r.status));
    const style = await r.json();
    style.layers = (style.layers || []).filter((l: { id: string }) => !HIDE_BASEMAP_FILL.test(l.id));
    if (style.sources?.openmaptiles) style.sources.openmaptiles.attribution = OSM_ATTR;
    return style;
  } catch {
    return CARTO_STYLE;
  }
}

/** Positron roads are near-white (made for a pale canvas) and vanish under choropleths. Darken them. */
function emphasizeStreets(map: any) {
  const colors: Record<string, string> = {
    highway_path: '#78716c',
    highway_minor: '#44403c',
    highway_major_casing: '#1c1917',
    highway_major_inner: '#292524',
    highway_major_subtle: '#57534e',
    highway_motorway_casing: '#1c1917',
    highway_motorway_inner: '#1c1917',
    highway_motorway_subtle: '#44403c',
    highway_motorway_bridge_casing: '#1c1917',
    highway_motorway_bridge_inner: '#1c1917',
    railway: '#57534e',
    railway_dashline: '#57534e',
    railway_service: '#78716c',
    railway_service_dashline: '#78716c',
    railway_transit: '#78716c',
    railway_transit_dashline: '#78716c',
  };
  for (const [id, color] of Object.entries(colors)) {
    if (!map.getLayer(id)) continue;
    try {
      map.setPaintProperty(id, 'line-color', color);
      map.setPaintProperty(id, 'line-opacity', 1);
    } catch { /* ignore missing paint */ }
  }
}

function firstLabelLayer(map: any): string | undefined {
  const layers = map.getStyle()?.layers || [];
  return layers.find((l: { type: string; id: string }) => l.type === 'symbol' || l.id === 'carto-labels')?.id;
}

function reportBasemap(map: any) {
  if (typeof window === 'undefined') return;
  const style = map.getStyle() || { sources: {}, layers: [] };
  const srcs = Object.keys(style.sources || {});
  const roadIds = (style.layers || [])
    .filter((l: { id: string; type: string }) => l.type === 'line' && /highway|railway|road_/.test(l.id) && map.getLayer(l.id))
    .map((l: { id: string }) => l.id);
  let roadFeatures = 0;
  try {
    // First argument is a point/box; passing options there would query a single pixel.
    const canvas = map.getCanvas();
    const box: [[number, number], [number, number]] = [[0, 0], [canvas.width, canvas.height]];
    roadFeatures = roadIds.length ? map.queryRenderedFeatures(box, { layers: roadIds }).length : 0;
  } catch { /* style not ready */ }
  const rasterOn = srcs.includes('carto-streets') && map.getLayer('carto-streets');
  window.__dengueMapState = {
    ...(window.__dengueMapState || {}),
    hasBasemap: srcs.includes('openmaptiles') || srcs.includes('carto-streets'),
    basemapSource: srcs.includes('openmaptiles') ? 'openfreemap' : (srcs.includes('carto-streets') ? 'carto' : 'none'),
    roadFeatures,
    themeOpacity: map.getPaintProperty?.('fill', 'fill-opacity') ?? null,
    rasterBasemap: Boolean(rasterOn),
  };
}

type Cache = Partial<Record<MapLevel, GeoJSON.FeatureCollection>>;

declare global {
  interface Window {
    __dengueMap?: unknown;
    __dengueMapState?: Record<string, unknown>;
  }
}

export function DengueMap({
  level,
  metric,
  horizon,
  scenario,
  macro,
  selectedMunicipality,
  allowedCodes,
  cnesVisible = true,
  cnesLabels,
  onCnesLoaded,
  setores = null,
  setorFillColor,
  setoresVisible = true,
  setorPopupHtml,
  leftInset = 0,
  themeOpacity = 0.50,
  luImage = null,
  osm = null,
  osmCats = [],
  comercialVisible = false,
  osmLabels,
  onFeatureClick,
}: DengueMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const readyRef = useRef(false);
  const cacheRef = useRef<Cache>({});
  const onClickRef = useRef(onFeatureClick);
  onClickRef.current = onFeatureClick;
  const stateRef = useRef({ level, metric, horizon, scenario, macro, selectedMunicipality, allowedCodes, leftInset, themeOpacity });
  stateRef.current = { level, metric, horizon, scenario, macro, selectedMunicipality, allowedCodes, leftInset, themeOpacity };
  const lastFitKey = useRef<string | null>(null);
  const cnesCache = useRef<Record<string, GeoJSON.FeatureCollection>>({});
  const cnesWanted = useRef<string | null>(null);
  const cnesLoadedCode = useRef<string | null>(null);
  const cnesLabelsRef = useRef(cnesLabels);
  cnesLabelsRef.current = cnesLabels;
  const onCnesRef = useRef(onCnesLoaded);
  onCnesRef.current = onCnesLoaded;
  const cnesVisibleRef = useRef(cnesVisible);
  cnesVisibleRef.current = cnesVisible;
  const popupRef = useRef<any>(null);
  const setorRef = useRef({ setores, setorFillColor, setoresVisible });
  setorRef.current = { setores, setorFillColor, setoresVisible };
  const setorPopupRef = useRef(setorPopupHtml);
  setorPopupRef.current = setorPopupHtml;

  const syncSetores = useCallback(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current || !map.getSource('setores')) return;
    const { setores: fc, setorFillColor: color, setoresVisible: vis } = setorRef.current;
    map.getSource('setores').setData(fc || { type: 'FeatureCollection', features: [] });
    if (color) map.setPaintProperty('setores-fill', 'fill-color', color);
    if (stateRef.current.selectedMunicipality) {
      map.setPaintProperty('setores-fill', 'fill-opacity', stateRef.current.themeOpacity ?? 0.5);
    }
    const v = vis && fc ? 'visible' : 'none';
    map.setLayoutProperty('setores-fill', 'visibility', v);
    map.setLayoutProperty('setores-line', 'visibility', v);
    if (typeof window !== 'undefined') {
      window.__dengueMapState = {
        ...(window.__dengueMapState || {}),
        setoresCount: fc ? fc.features.length : 0,
        setoresVisible: v === 'visible',
        setorColor: JSON.stringify(color ?? null),
      };
    }
  }, []);
  const mglRef = useRef<any>(null);
  const luRef = useRef({ luImage, osm, osmCats, comercialVisible });
  luRef.current = { luImage, osm, osmCats, comercialVisible };
  const osmLabelsRef = useRef(osmLabels);
  osmLabelsRef.current = osmLabels;
  const luUrlRef = useRef<string | null>(null);

  const syncLu = useCallback(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current || !map.getSource('lu-img')) return;
    const { luImage: img, osm: fc, osmCats: cats, comercialVisible: com } = luRef.current;
    if (img && luUrlRef.current !== img.url) {
      map.getSource('lu-img').updateImage({ url: img.url, coordinates: img.coords });
      luUrlRef.current = img.url;
    }
    map.setPaintProperty('lu-img', 'raster-opacity', stateRef.current.themeOpacity ?? 0.5);
    map.setLayoutProperty('lu-img', 'visibility', img ? 'visible' : 'none');
    map.getSource('osm').setData(fc || { type: 'FeatureCollection', features: [] });
    map.setFilter('osm-pts', ['in', ['get', 'k'], ['literal', cats && cats.length ? cats : ['__none__']]]);
    map.setLayoutProperty('osm-pts', 'visibility', cats && cats.length ? 'visible' : 'none');
    map.setLayoutProperty('osm-com-fill', 'visibility', com ? 'visible' : 'none');
    map.setLayoutProperty('osm-com-line', 'visibility', com ? 'visible' : 'none');
    if (typeof window !== 'undefined') {
      const feats = fc?.features || [];
      window.__dengueMapState = {
        ...(window.__dengueMapState || {}),
        luImage: img ? img.url : null,
        osmCount: feats.filter((f) => f.properties?.k !== 'comercial').length,
        osmComercial: feats.filter((f) => f.properties?.k === 'comercial').length,
        osmCats: cats || [],
        comercialVisible: Boolean(com),
      };
    }
  }, []);

  const syncCnes = useCallback(async () => {
    const map = mapRef.current;
    if (!map || !readyRef.current || !map.getSource('cnes')) return;
    const code = stateRef.current.selectedMunicipality;
    cnesWanted.current = code;
    map.setLayoutProperty('cnes-halo', 'visibility', cnesVisibleRef.current ? 'visible' : 'none');
    map.setLayoutProperty('cnes-pts', 'visibility', cnesVisibleRef.current ? 'visible' : 'none');
    if (cnesLoadedCode.current === code) return;
    popupRef.current?.remove();
    if (!code) {
      cnesLoadedCode.current = null;
      map.getSource('cnes').setData({ type: 'FeatureCollection', features: [] });
      onCnesRef.current?.(null);
      if (typeof window !== 'undefined' && window.__dengueMapState) window.__dengueMapState.cnesCount = 0;
      return;
    }
    let fc = cnesCache.current[code];
    if (!fc) {
      try {
        const r = await fetch(bp(`/data/cnes/${code}.json`));
        fc = r.ok ? await r.json() : { type: 'FeatureCollection', features: [] };
      } catch {
        fc = { type: 'FeatureCollection', features: [] };
      }
      cnesCache.current[code] = fc;
    }
    if (cnesWanted.current !== code || !mapRef.current?.getSource('cnes')) return;
    cnesLoadedCode.current = code;
    mapRef.current.getSource('cnes').setData(fc);
    onCnesRef.current?.({ codigo: code, count: fc.features.length });
    if (typeof window !== 'undefined') {
      window.__dengueMapState = { ...(window.__dengueMapState || {}), cnesCount: fc.features.length, cnesCode: code };
    }
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    let dead = false;
    let map: any;
    (async () => {
      const maplibregl = await import('maplibre-gl');
      mglRef.current = maplibregl;
      maplibregl.setWorkerUrl(bp('/maplibre-gl-worker.mjs'));
      if (dead || !containerRef.current) return;
      const basemapStyle = await loadBasemapStyle();
      if (dead || !containerRef.current) return;
      map = new maplibregl.Map({
        container: containerRef.current,
        style: basemapStyle as any,
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        maxPitch: 0,
        attributionControl: false,
      });
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      mapRef.current = map;
      if (typeof window !== 'undefined') window.__dengueMap = map;
      const ro = new ResizeObserver(() => { try { map.resize(); } catch { /* ignore */ } });
      if (containerRef.current) ro.observe(containerRef.current);
      map._resizeObserver = ro;
      map.on('load', () => {
        const below = firstLabelLayer(map);
        emphasizeStreets(map);
        map.addSource('mg', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: 'fill',
          type: 'fill',
          source: 'mg',
          paint: { 'fill-color': '#d1d5db', 'fill-opacity': 0.88 },
        }, below);
        map.addLayer({
          id: 'line',
          type: 'line',
          source: 'mg',
          paint: { 'line-color': '#ffffff', 'line-width': 0.4 },
        }, below);
        map.addSource('setores', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: 'setores-fill',
          type: 'fill',
          source: 'setores',
          layout: { visibility: 'none' },
          paint: { 'fill-color': '#fdba74', 'fill-opacity': 0.82 },
        }, below);
        map.addLayer({
          id: 'setores-line',
          type: 'line',
          source: 'setores',
          layout: { visibility: 'none' },
          paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.2, 13, 0.8], 'line-opacity': 0.85 },
        }, below);
        map.addSource('lu-img', {
          type: 'image',
          url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
          coordinates: [[-44, -19], [-43.99, -19], [-43.99, -19.01], [-44, -19.01]],
        });
        map.addLayer({
          id: 'lu-img',
          type: 'raster',
          source: 'lu-img',
          layout: { visibility: 'none' },
          paint: { 'raster-opacity': 0.5, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 },
        }, below);
        map.addSource('osm', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: 'osm-com-fill',
          type: 'fill',
          source: 'osm',
          filter: ['==', ['get', 'k'], 'comercial'],
          layout: { visibility: 'none' },
          paint: { 'fill-color': COMERCIAL_COLOR, 'fill-opacity': 0.28 },
        }, below);
        map.addLayer({
          id: 'osm-com-line',
          type: 'line',
          source: 'osm',
          filter: ['==', ['get', 'k'], 'comercial'],
          layout: { visibility: 'none' },
          paint: { 'line-color': COMERCIAL_COLOR, 'line-width': 1.4, 'line-dasharray': [2, 1] },
        }, below);
        map.addLayer({
          id: 'osm-pts',
          type: 'circle',
          source: 'osm',
          filter: ['in', ['get', 'k'], ['literal', ['__none__']]],
          layout: { visibility: 'none' },
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2.2, 12, 4, 15, 6],
            'circle-color': OSM_COLOR_EXPR,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 8, 0.4, 13, 1.2],
            // Bus stops are dense in big cities: they fade in from zoom 11.5.
            'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['==', ['get', 'k'], 'onibus'], 0, 1], 12.5, 1],
            'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['==', ['get', 'k'], 'onibus'], 0, 1], 12.5, 1],
          },
        });
        map.on('click', 'osm-pts', (e: any) => {
          if (map.queryRenderedFeatures(e.point, { layers: ['cnes-pts'] }).length > 0) return;
          const f = e.features?.[0];
          if (!f || !mglRef.current) return;
          const p = f.properties || {};
          const label = osmLabelsRef.current?.[p.k] ?? p.k;
          const html = `<div style="font:13px/1.35 system-ui,sans-serif;max-width:240px" data-testid="osm-popup"><div style="font-weight:600;font-size:14px;padding-right:12px">${esc(label)}</div>`
            + (p.n ? `<div style="margin-top:2px">${esc(p.n)}</div>` : '')
            + `<div style="margin-top:4px;font-size:11px;color:#6b7280">© OpenStreetMap</div></div>`;
          popupRef.current?.remove();
          popupRef.current = new mglRef.current.Popup({ closeButton: true, maxWidth: '260px', offset: 8 })
            .setLngLat(f.geometry.coordinates.slice())
            .setHTML(html)
            .addTo(map);
        });
        map.on('mouseenter', 'osm-pts', () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', 'osm-pts', () => { map.getCanvas().style.cursor = ''; });
        map.on('click', 'setores-fill', (e: any) => {
          if (map.queryRenderedFeatures(e.point, { layers: ['cnes-pts', 'osm-pts'] }).length > 0) return;
          const f = e.features?.[0];
          const build = setorPopupRef.current;
          if (!f || !build || !mglRef.current) return;
          popupRef.current?.remove();
          popupRef.current = new mglRef.current.Popup({ closeButton: true, maxWidth: '300px', offset: 6 })
            .setLngLat(e.lngLat)
            .setHTML(build(f.properties || {}))
            .addTo(map);
        });
        map.addSource('selmun', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: 'sel-halo',
          type: 'line',
          source: 'selmun',
          layout: { 'line-join': 'round' },
          paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.9 },
        }, below);
        map.addLayer({
          id: 'sel',
          type: 'line',
          source: 'selmun',
          layout: { 'line-join': 'round' },
          paint: { 'line-color': '#0f172a', 'line-width': 3.2 },
        }, below);
        map.addSource('cnes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: 'cnes-halo',
          type: 'circle',
          source: 'cnes',
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 5, 10, 8, 13, 11],
            'circle-color': '#ffffff',
            'circle-opacity': 0.95,
          },
        });
        map.addLayer({
          id: 'cnes-pts',
          type: 'circle',
          source: 'cnes',
          layout: { 'circle-sort-key': ['match', ['get', 'k'], 'hospital', 3, 'urgencia', 2, 'atencao_basica', 1, 0] },
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3.5, 10, 6, 13, 8.5],
            'circle-color': CNES_GROUP_EXPR,
            'circle-stroke-color': '#0f172a',
            'circle-stroke-width': 0.6,
          },
        });
        map.on('click', 'cnes-pts', (e: any) => {
          const f = e.features?.[0];
          const L = cnesLabelsRef.current;
          if (!f || !mglRef.current) return;
          const p = f.properties || {};
          const cat = L?.categories?.[p.k] ?? p.k;
          const own = L?.owners?.[p.s] ?? p.s;
          const row = (k: string, v: unknown) => (v ? `<div style="margin-top:2px"><span style="color:#6b7280">${esc(k)}:</span> ${esc(v)}</div>` : '');
          const html = `<div style="font:13px/1.35 system-ui,sans-serif;max-width:240px"><div style="font-weight:600;font-size:14px;padding-right:12px">${esc(p.n)}</div>`
            + row(L?.type ?? 'Type', cat) + row(L?.neighborhood ?? 'Neighborhood', p.b) + row(L?.ownership ?? 'Ownership', own) + row(L?.cnes ?? 'CNES', p.c) + '</div>';
          popupRef.current?.remove();
          popupRef.current = new mglRef.current.Popup({ closeButton: true, maxWidth: '260px', offset: 10 })
            .setLngLat(f.geometry.coordinates.slice())
            .setHTML(html)
            .addTo(map);
        });
        map.on('mouseenter', 'cnes-pts', () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', 'cnes-pts', () => { map.getCanvas().style.cursor = ''; });
        map.on('click', 'fill', (e: any) => {
          if (map.queryRenderedFeatures(e.point, { layers: ['cnes-pts', 'setores-fill', 'osm-pts'] }).length > 0) return;
          const p = e.features?.[0]?.properties;
          if (!p) return;
          onClickRef.current({
            level: stateRef.current.level,
            codigo: String(p.codigo ?? ''),
            nome: String(p.nome ?? p.codigo ?? ''),
            macro: p.macro ? String(p.macro) : null,
            regiao: p.regiao ? String(p.regiao) : null,
          });
        });
        map.on('mouseenter', 'fill', () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', 'fill', () => { map.getCanvas().style.cursor = ''; });
        readyRef.current = true;
        applyView(map, cacheRef, stateRef.current, lastFitKey, true);
        syncCnes();
        syncSetores();
        syncLu();
        reportBasemap(map);
        map.on('moveend', () => reportBasemap(map));
        map.on('idle', () => reportBasemap(map));
      });
    })();
    return () => {
      dead = true;
      readyRef.current = false;
      try { popupRef.current?.remove(); } catch { /* ignore */ }
      try { map?._resizeObserver?.disconnect(); } catch { /* ignore */ }
      map?.remove();
      mapRef.current = null;
      if (typeof window !== 'undefined' && window.__dengueMap === map) {
        delete window.__dengueMap;
        delete window.__dengueMapState;
      }
    };
    // Init once; updates go through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    applyView(map, cacheRef, stateRef.current, lastFitKey, false);
  }, [level, metric, horizon, scenario, macro, selectedMunicipality, allowedCodes, themeOpacity]);

  useEffect(() => {
    syncSetores();
  }, [setores, setorFillColor, setoresVisible, syncSetores]);

  useEffect(() => {
    syncLu();
  }, [luImage, osm, osmCats, comercialVisible, syncLu]);

  useEffect(() => {
    syncCnes();
  }, [selectedMunicipality, cnesVisible, syncCnes]);

  return <div ref={containerRef} className="absolute inset-0" data-testid="dengue-map" />;
}

const limiteCache: Record<string, GeoJSON.Feature | null> = {};

async function loadLimite(code: string): Promise<GeoJSON.Feature | null> {
  if (code in limiteCache) return limiteCache[code];
  try {
    const r = await fetch(bp(`/data/limites/${code}.json`));
    const j = r.ok ? await r.json() : null;
    const feat: GeoJSON.Feature | null = j?.type === 'Feature' ? j : (j?.features?.[0] ?? null);
    limiteCache[code] = feat;
    return feat;
  } catch {
    limiteCache[code] = null;
    return null;
  }
}

/** Padding that keeps the municipality clear of the right panel (desktop) or the bottom sheet (mobile). */
function fitPadding(map: any, leftInset = 0) {
  const c = map.getContainer() as HTMLElement;
  const w = c.clientWidth;
  const h = c.clientHeight;
  const desktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;
  if (desktop) {
    const right = Math.min(26 * 16 + 24, Math.round(w * 0.5));
    // Keep the municipality clear of the legend stack when there is room for it.
    const left = leftInset > 0 && w - right - leftInset - 72 >= 360 ? leftInset + 24 : 56;
    return { top: 56, bottom: 56, left, right };
  }
  // Mobile: toolbar on the right, municipality sheet takes the bottom 42% of the viewport.
  return { top: 24, bottom: Math.round((typeof window !== 'undefined' ? window.innerHeight : h) * 0.42) + 72, left: 24, right: 64 };
}

async function applyView(
  map: any,
  cache: { current: Cache },
  state: {
    level: MapLevel;
    metric: MapMetric;
    horizon: HorizonId;
    scenario: ScenarioId;
    macro: string | null;
    selectedMunicipality: string | null;
    allowedCodes?: Set<string> | null;
    leftInset?: number;
    themeOpacity?: number;
  },
  lastFitKey: { current: string | null },
  first: boolean,
) {
  const url = LEVEL_SOURCE[state.level];
  const loadLevel = async (lv: MapLevel) => {
    if (!cache.current[lv]) {
      const raw = await fetch(LEVEL_SOURCE[lv]).then((r) => r.json());
      cache.current[lv] = raw;
    }
    return cache.current[lv];
  };
  await loadLevel(state.level);
  // The selected municipality's geometry is needed whatever level is shown.
  const munFc = state.selectedMunicipality ? await loadLevel('municipio') : null;
  const limite = state.selectedMunicipality ? await loadLimite(state.selectedMunicipality) : null;
  // If the user already changed level while this fetch was in flight, bail.
  if (!map.getSource('mg')) return;
  const raw = cache.current[state.level];
  if (!raw) return;
  let decorated = decorateFeatureCollection(raw, state.horizon, state.scenario);
  const parts: any[] = ['all'];
  if (state.macro) parts.push(['==', ['get', 'macro'], state.macro]);
  if (state.allowedCodes && state.allowedCodes.size > 0 && state.level === 'municipio') {
    parts.push(['in', ['get', 'codigo'], ['literal', Array.from(state.allowedCodes)]]);
  }
  const filter = parts.length === 1 ? null : parts;
  map.setFilter('fill', filter);
  map.setFilter('line', filter);
  map.setPaintProperty('fill', 'fill-color', paintForMetric(state.metric));
  map.setPaintProperty('line', 'line-width', state.level === 'macro' ? 1.4 : state.level === 'regiao' ? 0.8 : 0.4);

  // Selected municipality: thick outline, other municipalities faded.
  // Prefer the high-detail 2024 outline (lazy-loaded) so zoomed-in shapes stay faithful.
  let selFeature = state.selectedMunicipality && munFc
    ? munFc.features.find((f) => String(f.properties?.codigo) === state.selectedMunicipality) || null
    : null;
  if (selFeature && limite?.geometry) {
    const bbox = (limite.properties as { bbox?: number[] } | null)?.bbox || selFeature.properties?.bbox;
    selFeature = { ...selFeature, geometry: limite.geometry, properties: { ...selFeature.properties, bbox } };
    if (state.level === 'municipio') {
      decorated = {
        ...decorated,
        features: decorated.features.map((f) => (
          String(f.properties?.codigo) === state.selectedMunicipality
            ? { ...f, geometry: limite.geometry, properties: { ...f.properties, bbox } }
            : f
        )),
      };
    }
  }
  map.getSource('mg').setData(decorated);
  map.getSource('selmun')?.setData({ type: 'FeatureCollection', features: selFeature ? [selFeature] : [] });
  map.setPaintProperty(
    'fill',
    'fill-opacity',
    selFeature && state.level === 'municipio'
      ? ['case', ['==', ['get', 'codigo'], state.selectedMunicipality], state.themeOpacity ?? 0.5, 0.16]
      : 0.88,
  );

  const pred = (props: Record<string, unknown>) => {
    if (state.macro && props.macro !== state.macro) return false;
    if (state.allowedCodes && state.allowedCodes.size > 0 && state.level === 'municipio') {
      return state.allowedCodes.has(String(props.codigo));
    }
    return true;
  };
  const selBBox = selFeature?.properties?.bbox as [number, number, number, number] | undefined;
  const fitKey = selBBox
    ? `mun|${state.selectedMunicipality}`
    : `${state.level}|${state.macro || ''}|${state.allowedCodes ? Array.from(state.allowedCodes).sort().join(',') : ''}`;
  if (first || lastFitKey.current !== fitKey) {
    lastFitKey.current = fitKey;
    if (selBBox) {
      map.fitBounds([[selBBox[0], selBBox[1]], [selBBox[2], selBBox[3]]], {
        padding: fitPadding(map, state.leftInset || 0),
        maxZoom: 13,
        duration: first ? 0 : 700,
      });
    } else {
      const bbox = unionBBox(decorated, pred);
      if (bbox) {
        map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], {
          padding: 48,
          maxZoom: state.macro ? 8 : 6.2,
          duration: first ? 0 : 600,
        });
      } else if (!state.macro) {
        map.easeTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, duration: first ? 0 : 400 });
      }
    }
  }

  const src = map.getSource('mg');
  const n = decorated.features.length;
  if (typeof window !== 'undefined') {
    window.__dengueMapState = {
      ...(window.__dengueMapState || {}),
      selected: state.selectedMunicipality,
      selectedFound: Boolean(selFeature),
      limiteDetail: Boolean(selFeature && limite?.geometry),
      level: state.level,
      metric: state.metric,
      horizon: state.horizon,
      scenario: state.scenario,
      macro: state.macro,
      featureCount: n,
      filteredCount: decorated.features.filter((f) => pred((f.properties || {}) as Record<string, unknown>)).length,
      sourceUrl: url,
      hasSourceData: Boolean(src),
      sampleIds: decorated.features.slice(0, 3).map((f) => f.properties?.codigo),
      themeOpacity: state.themeOpacity ?? 0.5,
    };
    reportBasemap(map);
  }
}
