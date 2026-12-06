'use client';

import { useEffect, useRef } from 'react';
import type { MapLevel, MapMetric, HorizonId, ScenarioId } from '@/lib/mapView';
import {
  LEVEL_SOURCE,
  decorateFeatureCollection,
  paintForMetric,
  unionBBox,
} from '@/lib/mapView';

export type DengueMapProps = {
  level: MapLevel;
  metric: MapMetric;
  horizon: HorizonId;
  scenario: ScenarioId;
  macro: string | null;
  selectedMunicipality: string | null;
  allowedCodes?: Set<string> | null;
  onFeatureClick: (info: { level: MapLevel; codigo: string; nome: string; macro: string | null; regiao: string | null }) => void;
};

const DEFAULT_CENTER: [number, number] = [-44.6, -18.5];
const DEFAULT_ZOOM = 5.2;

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
  onFeatureClick,
}: DengueMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const readyRef = useRef(false);
  const cacheRef = useRef<Cache>({});
  const onClickRef = useRef(onFeatureClick);
  onClickRef.current = onFeatureClick;
  const stateRef = useRef({ level, metric, horizon, scenario, macro, selectedMunicipality, allowedCodes });
  stateRef.current = { level, metric, horizon, scenario, macro, selectedMunicipality, allowedCodes };
  const lastFitKey = useRef<string | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    let dead = false;
    let map: any;
    (async () => {
      const maplibregl = await import('maplibre-gl');
      maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');
      if (dead || !containerRef.current) return;
      map = new maplibregl.Map({
        container: containerRef.current,
        style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e7eef6' } }] },
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        attributionControl: false,
      });
      mapRef.current = map;
      if (typeof window !== 'undefined') window.__dengueMap = map;
      const ro = new ResizeObserver(() => { try { map.resize(); } catch { /* ignore */ } });
      if (containerRef.current) ro.observe(containerRef.current);
      map._resizeObserver = ro;
      map.on('load', () => {
        map.addSource('mg', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: 'fill',
          type: 'fill',
          source: 'mg',
          paint: { 'fill-color': '#d1d5db', 'fill-opacity': 0.88 },
        });
        map.addLayer({
          id: 'line',
          type: 'line',
          source: 'mg',
          paint: { 'line-color': '#ffffff', 'line-width': 0.4 },
        });
        map.addLayer({
          id: 'sel',
          type: 'line',
          source: 'mg',
          filter: ['==', ['get', 'codigo'], ''],
          paint: { 'line-color': '#0f172a', 'line-width': 2.2 },
        });
        map.on('click', 'fill', (e: any) => {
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
      });
    })();
    return () => {
      dead = true;
      readyRef.current = false;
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
  }, [level, metric, horizon, scenario, macro, selectedMunicipality, allowedCodes]);

  return <div ref={containerRef} className="absolute inset-0" data-testid="dengue-map" />;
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
  },
  lastFitKey: { current: string | null },
  first: boolean,
) {
  const url = LEVEL_SOURCE[state.level];
  if (!cache.current[state.level]) {
    const raw = await fetch(url).then((r) => r.json());
    cache.current[state.level] = raw;
  }
  // If the user already changed level while this fetch was in flight, bail.
  if (!map.getSource('mg')) return;
  const raw = cache.current[state.level];
  if (!raw) return;
  const decorated = decorateFeatureCollection(raw, state.horizon, state.scenario);
  map.getSource('mg').setData(decorated);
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
  if (state.level === 'municipio' && state.selectedMunicipality) {
    map.setFilter('sel', ['==', ['get', 'codigo'], state.selectedMunicipality]);
  } else {
    map.setFilter('sel', ['==', ['get', 'codigo'], '']);
  }

  const pred = (props: Record<string, unknown>) => {
    if (state.macro && props.macro !== state.macro) return false;
    if (state.allowedCodes && state.allowedCodes.size > 0 && state.level === 'municipio') {
      return state.allowedCodes.has(String(props.codigo));
    }
    return true;
  };
  const fitKey = `${state.level}|${state.macro || ''}|${state.allowedCodes ? Array.from(state.allowedCodes).sort().join(',') : ''}`;
  if (first || lastFitKey.current !== fitKey) {
    lastFitKey.current = fitKey;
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

  const src = map.getSource('mg');
  const n = decorated.features.length;
  if (typeof window !== 'undefined') {
    window.__dengueMapState = {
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
    };
  }
}
