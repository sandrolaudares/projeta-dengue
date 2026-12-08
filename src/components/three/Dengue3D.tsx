'use client';

/* Dengue 3D — Minas Gerais. CesiumJS (build estático em /cesium, sem token do Cesium ion).
   Tudo restrito a MG: câmera, relevo detalhado, camadas, busca, sobrevoos e perfil. */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from 'next-intl';
import { Area, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { MG_BBOX, SUSC_HEX, SUSC_TILES, buildProfile, haversine, pointInRing, suscAt, terrariumGrid, type ProfilePoint } from '@/lib/terrain3d';
import { OSM_CATS, OSM_COLORS, COMERCIAL_COLOR } from '@/lib/usosolo';

declare global {
  interface Window { Cesium?: any; CESIUM_BASE_URL?: string; __dengue3d?: any }
}

type Mun = { codigo: string; nome: string; pop: number; macro: string; regiao: string; lat: number; lon: number; risco?: string };
type St = { a: number; hi: number; cl: number[]; fw: number; bu: number; uh: number | null; s: number; z: [number, number, number]; hs: [number, number] };
type TourStop = { macro: string; codigo: string; nome: string; hs: [number, number] };

const OSM_PT: Record<string, string> = { onibus: 'Ponto de ônibus', borracharia: 'Borracharia', sucata: 'Ferro-velho / sucata', cemiterio: 'Cemitério', baldio: 'Terreno baldio', obra: 'Obra', posto: 'Posto de combustível', lavajato: 'Lava-jato', comercial: 'Área comercial' };
const OSM_EN: Record<string, string> = { onibus: 'Bus stop', borracharia: 'Tyre shop', sucata: 'Scrapyard', cemiterio: 'Cemetery', baldio: 'Vacant lot', obra: 'Construction site', posto: 'Fuel station', lavajato: 'Car wash', comercial: 'Commercial area' };
const CLS_PT = ['Muito baixa', 'Baixa', 'Média', 'Alta', 'Muito alta'];
const CLS_EN = ['Very low', 'Low', 'Medium', 'High', 'Very high'];

function loadCesium(): Promise<any> {
  if (window.Cesium) return Promise.resolve(window.Cesium);
  window.CESIUM_BASE_URL = '/cesium/';
  if (!document.querySelector('link[data-cesium-css]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = '/cesium/Widgets/widgets.css'; l.dataset.cesiumCss = '1';
    document.head.appendChild(l);
  }
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = '/cesium/Cesium.js'; s.async = true;
    s.onload = () => res(window.Cesium); s.onerror = rej;
    document.head.appendChild(s);
  });
}

/** Relevo sem token: Terrain Tiles (Terrarium) da AWS Open Data. Detalhe total só sobre MG. */
function makeTerrain(C: any) {
  const ts = new C.WebMercatorTilingScheme();
  const MAX_MG = 13, MAX_OUT = 7;
  const [w, s, e, n] = MG_BBOX;
  const prov = new C.CustomHeightmapTerrainProvider({ width: 65, height: 65, tilingScheme: ts, callback: () => undefined,
    credit: new C.Credit('Relevo: Terrain Tiles (Mapzen/Tilezen, AWS Open Data — SRTM, GMTED, ETOPO)') });
  const insideMG = (x: number, y: number, level: number) => {
    const r = ts.tileXYToRectangle(x, y, level);
    return C.Math.toDegrees(r.east) > w && C.Math.toDegrees(r.west) < e && C.Math.toDegrees(r.north) > s && C.Math.toDegrees(r.south) < n;
  };
  prov.requestTileGeometry = (x: number, y: number, level: number) => {
    const max = insideMG(x, y, level) ? MAX_MG : MAX_OUT;
    const lv = Math.min(level, 15);
    return terrariumGrid(x, y, lv, 65).then((buffer) => new C.HeightmapTerrainData({ buffer, width: 65, height: 65, childTileMask: level >= max ? 0 : 15 }));
  };
  prov.getTileDataAvailable = (x: number, y: number, level: number) => level <= (insideMG(x, y, level) ? MAX_MG : MAX_OUT);
  return prov;
}

export function Dengue3D() {
  const locale = useLocale();
  const en = locale === 'en';
  const L = (pt: string, e: string) => (en ? e : pt);
  const box = useRef<HTMLDivElement>(null);
  const V = useRef<any>(null);
  const layers = useRef<any>({});
  const ds = useRef<any>({});
  const orbitStop = useRef<null | (() => void)>(null);
  const tourAbort = useRef(false);
  const profilePts = useRef<[number, number][]>([]);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [muns, setMuns] = useState<Mun[]>([]);
  const [stats, setStats] = useState<Record<string, St>>({});
  const [tour, setTour] = useState<TourStop[]>([]);
  const [ring, setRing] = useState<number[][]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [opacity, setOpacity] = useState(0.7);
  const [exag, setExag] = useState(1.5);
  const [hour, setHour] = useState(15);
  const [shadows, setShadows] = useState(false);
  const [base, setBase] = useState<'ruas' | 'satelite'>('ruas');
  const [showBld, setShowBld] = useState(true);
  const [showPts, setShowPts] = useState(true);
  const [orbiting, setOrbiting] = useState(false);
  const [touring, setTouring] = useState<string | null>(null);
  const [profMode, setProfMode] = useState(false);
  const [profile, setProfile] = useState<ProfilePoint[] | null>(null);
  const [profMsg, setProfMsg] = useState<string | null>(null);
  const [bldInfo, setBldInfo] = useState<{ n: number; hi: number; c: [number, number] } | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [warn, setWarn] = useState<string | null>(null);
  const munBy = useMemo(() => new Map(muns.map((m) => [String(m.codigo), m])), [muns]);
  const fmt = useMemo(() => new Intl.NumberFormat(en ? 'en-US' : 'pt-BR', { maximumFractionDigits: 1 }), [en]);

  // dados
  useEffect(() => {
    fetch('/data/municipios.json').then((r) => r.json()).then((a: Mun[]) => setMuns(a.map((m) => ({ ...m, codigo: String(m.codigo).slice(0, 6) })).sort((x, y) => x.nome.localeCompare(y.nome, 'pt'))));
    fetch('/data/3d/stats.json').then((r) => r.json()).then(setStats).catch(() => setStats({}));
    fetch('/data/3d/tour.json').then((r) => r.json()).then(setTour).catch(() => setTour([]));
    fetch('/data/3d/mg_outline.json').then((r) => r.json()).then((f) => setRing(f.geometry.coordinates[0]));
    const p = new URLSearchParams(window.location.search).get('m');
    if (p && /^\d{6,7}$/.test(p)) setSel(p.slice(0, 6));
  }, []);

  // viewer
  useEffect(() => {
    let dead = false;
    loadCesium().then((C) => {
      if (dead || !box.current) return;
      const viewer = new C.Viewer(box.current, {
        baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
        navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false, infoBox: true,
        selectionIndicator: true, terrainProvider: makeTerrain(C), skyBox: false, msaaSamples: 1,
      });
      V.current = viewer;
      const sc = viewer.scene;
      sc.globe.depthTestAgainstTerrain = false;
      sc.globe.enableLighting = true;
      sc.globe.baseColor = C.Color.fromCssColorString('#dfe6ea');
      sc.verticalExaggeration = 1.5;
      sc.screenSpaceCameraController.maximumZoomDistance = 2_600_000;
      sc.screenSpaceCameraController.minimumZoomDistance = 150;
      viewer.clock.shouldAnimate = false;
      const IL = viewer.imageryLayers;
      const quiet = (p: any) => { p.errorEvent.addEventListener((e: any) => { if (e) e.retry = false; }); return p; };
      // Mapa base sem chave: Esri World Street Map (ruas e nomes) ou Esri World Imagery + ruas/nomes de referência.
      const esri = (svc: string, credit: string, max = 19) => quiet(new C.UrlTemplateImageryProvider({ url: `https://server.arcgisonline.com/ArcGIS/rest/services/${svc}/MapServer/tile/{z}/{y}/{x}`, maximumLevel: max, credit: new C.Credit(credit) }));
      layers.current.ruas = IL.addImageryProvider(esri('World_Street_Map', 'Ruas: Esri, HERE, Garmin, © OpenStreetMap contributors, GIS user community'));
      layers.current.sat = IL.addImageryProvider(esri('World_Imagery', 'Imagem: Esri, Maxar, Earthstar Geographics', 18));
      layers.current.sat.show = false;
      layers.current.susc = IL.addImageryProvider(quiet(new C.UrlTemplateImageryProvider({ url: SUSC_TILES, minimumLevel: 5, maximumLevel: 11, rectangle: C.Rectangle.fromDegrees(...MG_BBOX), credit: new C.Credit('Suscetibilidade: Projeta Dengue — Copernicus DEM GLO-90, ESA WorldCover, OSM, GHSL') })));
      layers.current.susc.alpha = 0.7;
      layers.current.roads = IL.addImageryProvider(esri('Reference/World_Transportation', 'Esri'));
      layers.current.labels = IL.addImageryProvider(esri('Reference/World_Boundaries_and_Places', 'Esri'));
      layers.current.roads.show = false; layers.current.labels.show = false;
      viewer.camera.setView({ destination: C.Rectangle.fromDegrees(-51.6, -23.4, -39.3, -13.8) });
      // manter a câmera sobre MG
      viewer.camera.moveEnd.addEventListener(() => {
        if (orbitStop.current || tourAbort.current === false && false) return;
        const c = viewer.camera.positionCartographic;
        const lon = C.Math.toDegrees(c.longitude), lat = C.Math.toDegrees(c.latitude);
        if (lon < MG_BBOX[0] - 3 || lon > MG_BBOX[2] + 3 || lat < MG_BBOX[1] - 3 || lat > MG_BBOX[3] + 3) {
          setWarn('mg');
          viewer.camera.flyTo({ destination: C.Rectangle.fromDegrees(-51.6, -23.4, -39.3, -13.8), duration: 1.5 });
        }
      });
      ['osm', 'cnes', 'bld', 'mun', 'prof', 'mg'].forEach((k) => { ds.current[k] = new C.CustomDataSource(k); viewer.dataSources.add(ds.current[k]); });
      window.__dengue3d = { viewer, C, state: {} };
      setReady(true);
    }).catch((e) => setErr(String(e)));
    return () => { dead = true; if (V.current && !V.current.isDestroyed()) V.current.destroy(); V.current = null; };
  }, []);

  // contorno de MG e escurecimento fora do estado
  useEffect(() => {
    const C = window.Cesium; if (!ready || !C || ring.length === 0) return;
    const d = ds.current.mg; d.entities.removeAll();
    const flat = (r: number[][]) => C.Cartesian3.fromDegreesArray(r.flat());
    d.entities.add({ polygon: { hierarchy: new C.PolygonHierarchy(C.Cartesian3.fromDegreesArray([-62, -32, -28, -32, -28, -6, -62, -6]), [new C.PolygonHierarchy(flat(ring))]), material: C.Color.fromCssColorString('#0f172a').withAlpha(0.42), classificationType: C.ClassificationType.TERRAIN } });
    d.entities.add({ polyline: { positions: flat(ring), width: 2.5, clampToGround: true, material: C.Color.fromCssColorString('#1e3a8a') } });
  }, [ready, ring]);

  useEffect(() => { if (layers.current.susc) layers.current.susc.alpha = opacity; }, [opacity, ready]);
  useEffect(() => { if (V.current) V.current.scene.verticalExaggeration = exag; }, [exag, ready]);
  useEffect(() => { if (layers.current.ruas) { layers.current.ruas.show = base === 'ruas'; layers.current.sat.show = base === 'satelite'; layers.current.roads.show = base === 'satelite'; layers.current.labels.show = base === 'satelite'; } }, [base, ready]);
  useEffect(() => {
    const C = window.Cesium; const v = V.current; if (!v || !C) return;
    const now = new Date();
    v.clock.currentTime = C.JulianDate.fromDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), Math.floor(hour) + 3, Math.round((hour % 1) * 60))));
    v.shadows = shadows;
    v.terrainShadows = shadows ? C.ShadowMode.ENABLED : C.ShadowMode.DISABLED;
  }, [hour, shadows, ready]);
  useEffect(() => { if (ds.current.bld) ds.current.bld.show = showBld; }, [showBld, ready]);
  useEffect(() => { if (ds.current.osm) { ds.current.osm.show = showPts; ds.current.cnes.show = showPts; } }, [showPts, ready]);

  const stopMotion = useCallback(() => {
    const C = window.Cesium;
    if (orbitStop.current) { orbitStop.current(); orbitStop.current = null; }
    tourAbort.current = true;
    if (V.current && C) V.current.camera.lookAtTransform(C.Matrix4.IDENTITY);
    setOrbiting(false); setTouring(null);
  }, []);

  const flyToMun = useCallback((code: string, dur = 2.5) => {
    const C = window.Cesium; const v = V.current; const st = stats[code]; const m = munBy.get(code);
    if (!C || !v || !m) return Promise.resolve();
    const rad = Math.max(2500, Math.sqrt((st?.a ?? 300) * 1e6) * 0.75);
    const c = st ? st.hs : [m.lon, m.lat];
    const sphere = new C.BoundingSphere(C.Cartesian3.fromDegrees(c[0], c[1], (st?.z[1] ?? 700) * exag), rad);
    return new Promise<void>((res) => v.camera.flyToBoundingSphere(sphere, { offset: new C.HeadingPitchRange(C.Math.toRadians(20), C.Math.toRadians(-32), rad * 2.4), duration: dur, complete: res, cancel: res }));
  }, [stats, munBy, exag]);

  // município selecionado: contorno, pontos OSM, CNES e edifícios
  useEffect(() => {
    const C = window.Cesium; if (!ready || !C || !sel || !munBy.size) return;
    if (!munBy.has(sel)) { setSel(null); return; }
    let dead = false;
    stopMotion();
    const url = new URL(window.location.href); url.searchParams.set('m', sel); window.history.replaceState(null, '', url);
    ['mun', 'osm', 'cnes', 'bld'].forEach((k) => ds.current[k].entities.removeAll());
    setBldInfo(null);
    flyToMun(sel);
    fetch(`/data/limites/${sel}.json`).then((r) => r.json()).then((f) => {
      if (dead) return;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (const p of polys) ds.current.mun.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray(p[0].flat()), width: 4, clampToGround: true, material: C.Color.fromCssColorString('#dc2626') } });
    }).catch(() => {});
    const pin = (color: string, size: number) => ({ pixelSize: size, color: C.Color.fromCssColorString(color), outlineColor: C.Color.WHITE, outlineWidth: 1.5, heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY, scaleByDistance: new C.NearFarScalar(2000, 1.2, 60000, 0.45) });
    fetch(`/data/osm/${sel}.json`).then((r) => (r.ok ? r.json() : null)).then((fc) => {
      if (dead || !fc) return;
      for (const f of fc.features) {
        const k = f.properties.k;
        let pos: number[] | null = null;
        if (f.geometry.type === 'Point') pos = f.geometry.coordinates;
        else if (f.geometry.type === 'Polygon') pos = f.geometry.coordinates[0][0];
        if (!pos) continue;
        const lbl = (en ? OSM_EN : OSM_PT)[k] ?? k;
        ds.current.osm.entities.add({ name: lbl, description: `${lbl} — OpenStreetMap. ${L('Possível ponto de acúmulo de água/recipientes (hipótese).', 'Possible water/container accumulation point (hypothesis).')}`, position: C.Cartesian3.fromDegrees(pos[0], pos[1]), point: { ...pin((OSM_COLORS as any)[k] ?? COMERCIAL_COLOR, k === 'onibus' ? 4 : 8), distanceDisplayCondition: new C.DistanceDisplayCondition(0, k === 'onibus' ? 9000 : 80000) } });
      }
      window.__dengue3d.state.osm = ds.current.osm.entities.values.length;
    }).catch(() => {});
    fetch(`/data/cnes/${sel}.json`).then((r) => (r.ok ? r.json() : null)).then((fc) => {
      if (dead || !fc) return;
      for (const f of fc.features) ds.current.cnes.entities.add({ name: f.properties.n, description: `CNES ${f.properties.c ?? ''} · ${f.properties.k ?? ''}`, position: C.Cartesian3.fromDegrees(...(f.geometry.coordinates as [number, number])), point: pin('#16a34a', 9) });
      window.__dengue3d.state.cnes = ds.current.cnes.entities.values.length;
    }).catch(() => {});
    fetch(`/data/3d/buildings/${sel}.json`).then((r) => (r.ok ? r.json() : null)).then(async (fc) => {
      if (dead || !fc) { window.__dengue3d.state.buildings = 0; return; }
      const cls = await Promise.all(fc.features.map((f: any) => { const r = f.geometry.coordinates[0]; return suscAt(r[0][0], r[0][1]); }));
      if (dead) return;
      const hiC = C.Color.fromCssColorString('#ea580c'), loC = C.Color.fromCssColorString('#f1f5f9');
      let hi = 0;
      fc.features.forEach((f: any, i: number) => {
        const isHi = cls[i] >= 4; if (isHi) hi++;
        ds.current.bld.entities.add({
          name: L('Edifício (OSM)', 'Building (OSM)'),
          description: `${L('Altura estimada', 'Estimated height')}: ${f.properties.h} m · ${L('suscetibilidade', 'susceptibility')}: ${cls[i] ? (en ? CLS_EN : CLS_PT)[cls[i] - 1] : '—'}`,
          polygon: { hierarchy: C.Cartesian3.fromDegreesArray(f.geometry.coordinates[0].flat()), height: 0, heightReference: C.HeightReference.CLAMP_TO_GROUND, extrudedHeight: f.properties.h, extrudedHeightReference: C.HeightReference.RELATIVE_TO_GROUND, material: isHi ? hiC : loC, outline: false },
        });
      });
      setBldInfo({ n: fc.features.length, hi, c: fc.center });
      window.__dengue3d.state.buildings = fc.features.length;
    }).catch(() => {});
    window.__dengue3d.state.selected = sel;
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, ready, munBy.size]);

  // sobrevoo orbital
  const toggleOrbit = () => {
    const C = window.Cesium; const v = V.current; if (!C || !v) return;
    if (orbitStop.current) { stopMotion(); return; }
    stopMotion();
    const code = sel; const st = code ? stats[code] : null; const m = code ? munBy.get(code) : null;
    const c = st ? st.hs : m ? [m.lon, m.lat] : [-44.6, -18.6];
    const range = code ? Math.max(5000, Math.sqrt((st?.a ?? 300) * 1e6) * 1.6) : 900_000;
    const center = C.Cartesian3.fromDegrees(c[0], c[1], code ? (st?.z[1] ?? 700) * exag : 0);
    let hd = 0;
    const rm = v.clock.onTick.addEventListener(() => { hd += 0.0025; v.camera.lookAt(center, new C.HeadingPitchRange(hd, C.Math.toRadians(-28), range)); });
    orbitStop.current = () => { rm(); };
    setOrbiting(true);
    window.__dengue3d.state.orbiting = true;
  };

  // tour pelo estado (um ponto quente por macrorregião)
  const runTour = async () => {
    const C = window.Cesium; const v = V.current; if (!C || !v || !tour.length) return;
    if (touring) { stopMotion(); return; }
    stopMotion();
    tourAbort.current = false;
    for (const stop of tour) {
      if (tourAbort.current) break;
      setTouring(`${stop.nome} · ${stop.macro}`);
      window.__dengue3d.state.tour = stop.codigo;
      await new Promise<void>((res) => v.camera.flyToBoundingSphere(new C.BoundingSphere(C.Cartesian3.fromDegrees(stop.hs[0], stop.hs[1], (stats[stop.codigo]?.z[1] ?? 700) * exag), 2500), { offset: new C.HeadingPitchRange(C.Math.toRadians(35), C.Math.toRadians(-30), 7000), duration: 4, complete: res, cancel: res }));
      if (tourAbort.current) break;
      await new Promise((r) => setTimeout(r, 2500));
    }
    if (!tourAbort.current) setTouring(null);
  };

  // perfil topográfico (dois cliques)
  useEffect(() => {
    const C = window.Cesium; const v = V.current; if (!C || !v || !profMode) return;
    const h = new C.ScreenSpaceEventHandler(v.scene.canvas);
    profilePts.current = [];
    ds.current.prof.entities.removeAll();
    setProfMsg(L('Clique no ponto inicial (A) dentro de MG.', 'Click the start point (A) inside MG.'));
    h.setInputAction(async (ev: any) => {
      const ray = v.camera.getPickRay(ev.position);
      const p = ray && v.scene.globe.pick(ray, v.scene);
      if (!p) return;
      const cg = C.Cartographic.fromCartesian(p);
      const ll: [number, number] = [C.Math.toDegrees(cg.longitude), C.Math.toDegrees(cg.latitude)];
      if (!pointInRing(ll[0], ll[1], ring)) { setProfMsg(L('Esse ponto está fora de Minas Gerais. O perfil só funciona dentro de MG.', 'That point is outside Minas Gerais. The profile only works inside MG.')); return; }
      profilePts.current.push(ll);
      ds.current.prof.entities.add({ position: C.Cartesian3.fromDegrees(ll[0], ll[1]), point: { pixelSize: 10, color: C.Color.BLACK, outlineColor: C.Color.WHITE, outlineWidth: 2, heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY }, label: { text: profilePts.current.length === 1 ? 'A' : 'B', font: 'bold 14px sans-serif', pixelOffset: new C.Cartesian2(0, -18), heightReference: C.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY, fillColor: C.Color.BLACK, outlineColor: C.Color.WHITE, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE } });
      if (profilePts.current.length === 1) { setProfMsg(L('Agora clique no ponto final (B).', 'Now click the end point (B).')); return; }
      const [a, b] = profilePts.current;
      setProfMsg(L('Calculando perfil…', 'Computing profile…'));
      const pr = await buildProfile(a, b, ring);
      setProfile(pr);
      const out = pr.some((x) => !x.inMG);
      setProfMsg(out ? L('Atenção: parte da linha sai de Minas Gerais; esses trechos não têm suscetibilidade calculada.', 'Warning: part of the line leaves Minas Gerais; those stretches have no susceptibility.') : null);
      ds.current.prof.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray([...a, ...b]), width: 4, clampToGround: true, material: C.Color.BLACK.withAlpha(0.85) } });
      let run: number[][] = [];
      const flush = () => { if (run.length > 1) ds.current.prof.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray(run.flat()), width: 8, clampToGround: true, material: C.Color.fromCssColorString('#ea580c') } }); run = []; };
      pr.forEach((x) => { if (x.cls >= 4) run.push([x.lon, x.lat]); else flush(); });
      flush();
      window.__dengue3d.state.profile = pr.length;
      setProfMode(false);
    }, C.ScreenSpaceEventType.LEFT_CLICK);
    return () => h.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profMode, ready, ring]);

  const profileByCode = () => {
    // perfil automático atravessando o município (oeste→leste pelo ponto quente)
    const st = sel ? stats[sel] : null; if (!st) return;
    const half = Math.max(0.01, Math.sqrt(st.a) / 111 / 2);
    const a: [number, number] = [st.hs[0] - half, st.hs[1]]; const b: [number, number] = [st.hs[0] + half, st.hs[1]];
    const C = window.Cesium; ds.current.prof.entities.removeAll();
    setProfMsg(L('Calculando perfil…', 'Computing profile…'));
    buildProfile(a, b, ring).then((pr) => {
      setProfile(pr);
      setProfMsg(pr.some((x) => !x.inMG) ? L('Atenção: parte da linha sai de Minas Gerais.', 'Warning: part of the line leaves Minas Gerais.') : null);
      ds.current.prof.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray([...a, ...b]), width: 4, clampToGround: true, material: C.Color.BLACK.withAlpha(0.85) } });
      let run: number[][] = [];
      const flush = () => { if (run.length > 1) ds.current.prof.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray(run.flat()), width: 8, clampToGround: true, material: C.Color.fromCssColorString('#ea580c') } }); run = []; };
      pr.forEach((x) => { if (x.cls >= 4) run.push([x.lon, x.lat]); else flush(); });
      flush();
      window.__dengue3d.state.profile = pr.length;
    });
  };

  const st = sel ? stats[sel] : null;
  const m = sel ? munBy.get(sel) : null;
  const matches = q.trim().length >= 2 ? muns.filter((x) => x.nome.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').includes(q.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, ''))).slice(0, 8) : [];
  const profRuns = useMemo(() => {
    if (!profile) return [] as [number, number][];
    const out: [number, number][] = []; let s0: number | null = null;
    profile.forEach((p, i) => { if (p.cls >= 4 && s0 == null) s0 = p.km; if ((p.cls < 4 || i === profile.length - 1) && s0 != null) { out.push([s0, p.km]); s0 = null; } });
    return out;
  }, [profile]);
  const profSummary = useMemo(() => {
    if (!profile) return null;
    const hs = profile.map((p) => p.h).filter((x): x is number => x != null);
    const len = profile[profile.length - 1].d;
    const hiLen = profile.filter((p) => p.cls >= 4).length / profile.length;
    return { len, min: Math.min(...hs), max: Math.max(...hs), smax: Math.max(...profile.map((p) => p.slope ?? 0)), hi: hiLen * 100 };
  }, [profile]);
  const home = en ? '/en' : '/';
  const how = en ? '/en/como-calculamos#d3' : '/pt/como-calculamos#d3';

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden" data-testid="d3-shell">
      <header className="bg-gradient-to-r from-primary-700 to-primary-900 text-white shrink-0 px-3 py-2 flex items-center gap-3" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
        <div className="min-w-0 flex-1">
          <h1 className="text-base md:text-xl font-bold truncate">Dengue 3D — Minas Gerais</h1>
          <p className="hidden md:block text-xs text-primary-100">{L('Relevo, declividade e água: onde a água pode parar (hipótese de possíveis focos, não casos observados).', 'Terrain, slope and water: where water may pool (a hypothesis of possible breeding sites, not observed cases).')}</p>
        </div>
        <a href={sel ? `${home}${home.endsWith('/') ? '' : '/'}?municipio=${sel}`.replace('//?', '/?') : home} className="text-sm underline underline-offset-2 whitespace-nowrap" data-testid="d3-back">{L('← Mapa 2D', '← 2D map')}</a>
        <a href={how} className="hidden md:inline text-sm underline underline-offset-2">{L('Como calculamos', 'How we calculate')}</a>
        <a href={`${en ? '/pt' : '/en'}/3d${sel ? `?m=${sel}` : ''}`} className="px-2 py-1 rounded bg-white/15 font-semibold text-sm">{en ? 'PT' : 'EN'}</a>
      </header>
      <div className="relative flex-1 min-h-0">
        <div ref={box} className="absolute inset-0" data-testid="d3-viewer" />
        {err && <div className="absolute inset-0 flex items-center justify-center bg-white/90 p-6 text-center">{L('Não foi possível iniciar o 3D (WebGL). ', 'Could not start 3D (WebGL). ')}{err}</div>}
        {touring && <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-black/70 text-white text-sm rounded-full px-4 py-1.5 z-20" data-testid="d3-tour-caption">✈ {touring}</div>}
        {warn === 'mg' && <button onClick={() => setWarn(null)} className="absolute top-12 left-1/2 -translate-x-1/2 bg-amber-100 border border-amber-300 text-amber-900 text-xs rounded px-3 py-1 z-20">{L('O Dengue 3D mostra só Minas Gerais — voltamos para o estado. ×', 'Dengue 3D shows Minas Gerais only — back to the state. ×')}</button>}
        <button className="md:hidden absolute top-2 right-2 z-30 bg-white rounded-lg shadow px-3 py-2 text-sm font-semibold" onClick={() => setPanelOpen((o) => !o)} data-testid="d3-panel-toggle">{panelOpen ? L('Ocultar painel', 'Hide panel') : L('Painel', 'Panel')}</button>
        {panelOpen && (
          <aside className="absolute z-20 bg-white/95 backdrop-blur shadow-xl overflow-y-auto text-sm md:top-3 md:left-3 md:w-[23rem] md:max-h-[calc(100%-1.5rem)] md:rounded-xl max-md:left-0 max-md:right-0 max-md:bottom-0 max-md:max-h-[42vh] max-md:rounded-t-2xl p-3 space-y-3" data-testid="d3-panel" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
            <div className="relative">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Buscar município de MG…', 'Search an MG municipality…')} className="w-full border rounded-lg px-3 py-2" data-testid="d3-search" aria-label={L('Buscar município', 'Search municipality')} />
              {matches.length > 0 && (
                <ul className="absolute left-0 right-0 top-full mt-1 bg-white border rounded-lg shadow z-30 max-h-60 overflow-y-auto">
                  {matches.map((x) => <li key={x.codigo}><button className="w-full text-left px-3 py-2 hover:bg-primary-50" onClick={() => { setSel(x.codigo); setQ(''); }} data-testid={`d3-opt-${x.codigo}`}>{x.nome} <span className="text-gray-500 text-xs">· {x.macro}</span></button></li>)}
                </ul>
              )}
            </div>

            <section className="space-y-1" data-testid="d3-legend">
              <h2 className="font-semibold">{L('Suscetibilidade ao acúmulo de água', 'Water-accumulation susceptibility')}</h2>
              <div className="flex rounded overflow-hidden">{SUSC_HEX.map((c, i) => <div key={c} className="flex-1 h-3" style={{ background: c }} title={(en ? CLS_EN : CLS_PT)[i]} />)}</div>
              <div className="flex justify-between text-[11px] text-gray-600"><span>{L('muito baixa', 'very low')}</span><span>{L('muito alta', 'very high')}</span></div>
              <label className="flex items-center gap-2 text-xs">{L('Opacidade', 'Opacity')}<input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(+e.target.value)} className="flex-1" data-testid="d3-opacity" /></label>
              <p className="text-[11px] text-gray-600 bg-amber-50 border border-amber-200 rounded p-1.5">{L('Hipótese: terreno plano, em baixada, perto de rios/lagos e construído tende a reter água e recipientes. Não é caso de dengue observado; serve para orientar vistoria.', 'Hypothesis: flat, low-lying, built-up land near rivers/lakes tends to retain water and containers. It is not observed dengue; it is meant to guide inspections.')}</p>
            </section>

            {m && (
              <section className="border-t pt-2 space-y-1" data-testid="d3-mun">
                <div className="flex justify-between items-start gap-2">
                  <div><h2 className="font-bold text-base">{m.nome}</h2><p className="text-xs text-gray-500">{m.macro} · {m.regiao} · {fmt.format(m.pop)} {L('hab.', 'inhab.')}</p></div>
                  <button onClick={() => { setSel(null); ['mun', 'osm', 'cnes', 'bld'].forEach((k) => ds.current[k].entities.removeAll()); }} aria-label={L('Fechar', 'Close')} className="px-2">×</button>
                </div>
                {st ? (
                  <>
                    <div className="flex rounded overflow-hidden h-3" title="1–5">{st.cl.map((p, i) => <div key={i} style={{ width: `${p}%`, background: SUSC_HEX[i] }} />)}</div>
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                      <dt className="text-gray-600">{L('Área alta + muito alta', 'High + very high area')}</dt><dd className="font-semibold" data-testid="d3-hi">{fmt.format(st.hi)}%</dd>
                      <dt className="text-gray-600">{L('Plano (<2°) a ≤500 m da água', 'Flat (<2°) ≤500 m from water')}</dt><dd className="font-semibold">{fmt.format(st.fw)}%</dd>
                      <dt className="text-gray-600">{L('Área construída em zona alta', 'Built-up area in high zone')}</dt><dd className="font-semibold">{st.uh == null ? '—' : `${fmt.format(st.uh)}%`}</dd>
                      <dt className="text-gray-600">{L('Declividade média', 'Mean slope')}</dt><dd className="font-semibold">{fmt.format(st.s)}°</dd>
                      <dt className="text-gray-600">{L('Altitude mín · média · máx', 'Elevation min · mean · max')}</dt><dd className="font-semibold">{st.z.join(' · ')} m</dd>
                      <dt className="text-gray-600">{L('Área do município', 'Municipal area')}</dt><dd className="font-semibold">{fmt.format(st.a)} km²</dd>
                      {bldInfo && <><dt className="text-gray-600">{L('Edifícios 3D (OSM, centro)', '3D buildings (OSM, centre)')}</dt><dd className="font-semibold" data-testid="d3-bld">{bldInfo.n} · {bldInfo.hi} {L('em zona alta', 'in high zone')}</dd></>}
                    </dl>
                  </>
                ) : <p className="text-xs text-gray-500">…</p>}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button onClick={toggleOrbit} className="btn-3d" data-testid="d3-orbit">{orbiting ? L('⏸ Pausar sobrevoo', '⏸ Pause flyover') : L('▶ Sobrevoar município', '▶ Fly around municipality')}</button>
                  <button onClick={profileByCode} className="btn-3d" data-testid="d3-autoprofile">{L('Perfil leste–oeste', 'East–west profile')}</button>
                  <button onClick={() => flyToMun(sel!)} className="btn-3d">{L('Recentrar', 'Recentre')}</button>
                  {bldInfo && bldInfo.n > 0 && <button onClick={() => { const C = window.Cesium; stopMotion(); V.current.camera.flyToBoundingSphere(new C.BoundingSphere(C.Cartesian3.fromDegrees(bldInfo.c[0], bldInfo.c[1], (st?.z[1] ?? 700) * exag), 600), { offset: new C.HeadingPitchRange(C.Math.toRadians(30), C.Math.toRadians(-30), 1800), duration: 2.5 }); }} className="btn-3d" data-testid="d3-goto-bld">{L('🏙 Ver edifícios 3D', '🏙 See 3D buildings')}</button>}
                </div>
              </section>
            )}

            <section className="border-t pt-2 space-y-1.5">
              <h2 className="font-semibold">{L('Ferramentas 3D', '3D tools')}</h2>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={runTour} className="btn-3d" data-testid="d3-tour">{touring ? L('⏹ Parar tour', '⏹ Stop tour') : L('✈ Tour por MG (focos por macro)', '✈ MG tour (hotspots by macro)')}</button>
                <button onClick={() => { stopMotion(); setProfile(null); setProfMode((x) => !x); }} className={`btn-3d ${profMode ? 'ring-2 ring-primary-500' : ''}`} data-testid="d3-profile">{profMode ? L('Cancelar perfil', 'Cancel profile') : L('📈 Perfil topográfico (2 cliques)', '📈 Topographic profile (2 clicks)')}</button>
                {!sel && <button onClick={toggleOrbit} className="btn-3d" data-testid="d3-orbit-state">{orbiting ? '⏸' : L('▶ Girar MG', '▶ Spin MG')}</button>}
              </div>
              {profMsg && <p className="text-xs bg-primary-50 border border-primary-100 rounded p-1.5" data-testid="d3-prof-msg">{profMsg}</p>}
              <label className="flex items-center gap-2 text-xs">{L('Exagero vertical', 'Vertical exaggeration')} <b>{exag.toFixed(1)}×</b><input type="range" min={1} max={5} step={0.5} value={exag} onChange={(e) => setExag(+e.target.value)} className="flex-1" data-testid="d3-exag" /></label>
              <label className="flex items-center gap-2 text-xs">{L('Sol (hora local)', 'Sun (local time)')} <b>{String(Math.floor(hour)).padStart(2, '0')}:{hour % 1 ? '30' : '00'}</b><input type="range" min={5.5} max={18.5} step={0.5} value={hour} onChange={(e) => setHour(+e.target.value)} className="flex-1" data-testid="d3-sun" /></label>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                <label className="flex items-center gap-1"><input type="checkbox" checked={shadows} onChange={(e) => setShadows(e.target.checked)} />{L('Sombras', 'Shadows')}</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={showBld} onChange={(e) => setShowBld(e.target.checked)} />{L('Edifícios 3D', '3D buildings')}</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={showPts} onChange={(e) => setShowPts(e.target.checked)} />{L('Pontos OSM + CNES', 'OSM + CNES points')}</label>
              </div>
              <div className="flex gap-1 text-xs" role="group" aria-label={L('Mapa base', 'Basemap')}>
                {(['ruas', 'satelite'] as const).map((b) => <button key={b} onClick={() => setBase(b)} className={`px-2 py-1 rounded border ${base === b ? 'bg-primary-100 border-primary-300' : ''}`} data-testid={`d3-base-${b}`}>{b === 'ruas' ? L('Ruas (OSM)', 'Streets (OSM)') : L('Satélite', 'Satellite')}</button>)}
              </div>
              {showPts && sel && <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-gray-700">{OSM_CATS.map((k) => <span key={k} className="flex items-center gap-1"><i className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: (OSM_COLORS as any)[k] }} />{(en ? OSM_EN : OSM_PT)[k]}</span>)}<span className="flex items-center gap-1"><i className="inline-block w-2.5 h-2.5 rounded-full bg-green-600" />CNES</span><span className="flex items-center gap-1"><i className="inline-block w-2.5 h-2.5 bg-orange-600" />{L('edifício em zona alta', 'building in high zone')}</span></div>}
            </section>

            {profile && profSummary && (
              <section className="border-t pt-2" data-testid="d3-profile-chart">
                <h2 className="font-semibold">{L('Perfil topográfico', 'Topographic profile')}</h2>
                <p className="text-xs text-gray-600">{fmt.format(profSummary.len / 1000)} km · {Math.round(profSummary.min)}–{Math.round(profSummary.max)} m · {L('decl. máx.', 'max slope')} {fmt.format(profSummary.smax)}° · {L('alta suscet.', 'high susc.')} {fmt.format(profSummary.hi)}%</p>
                <div className="h-40">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={profile} margin={{ top: 6, right: 4, left: -18, bottom: 0 }}>
                      <XAxis dataKey="km" type="number" domain={['dataMin', 'dataMax']} tick={{ fontSize: 10 }} unit=" km" />
                      <YAxis yAxisId="h" tick={{ fontSize: 10 }} domain={['auto', 'auto']} />
                      <YAxis yAxisId="s" orientation="right" tick={{ fontSize: 10 }} unit="°" width={30} />
                      {profRuns.map(([a, b], i) => <ReferenceArea key={i} yAxisId="h" x1={a} x2={b} fill="#ea580c" fillOpacity={0.2} />)}
                      <Area yAxisId="h" dataKey="h" stroke="#1e3a8a" fill="#93c5fd" fillOpacity={0.5} isAnimationActive={false} name={L('altitude (m)', 'elevation (m)')} />
                      <Line yAxisId="s" dataKey="slope" stroke="#9333ea" dot={false} strokeWidth={1} isAnimationActive={false} name={L('declividade (°)', 'slope (°)')} />
                      <Tooltip formatter={(v: any) => (typeof v === 'number' ? fmt.format(v) : v)} labelFormatter={(v: any) => `${v} km`} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-gray-600">{L('Faixas laranja = trechos com suscetibilidade alta ou muito alta. Altitude do Terrain Tiles (≈30 m no Brasil); declividade calculada ao longo da linha.', 'Orange bands = high or very high susceptibility stretches. Elevation from Terrain Tiles (≈30 m in Brazil); slope computed along the line.')}</p>
              </section>
            )}

            <footer className="border-t pt-2 text-[11px] text-gray-600 space-y-1">
              <p>{L('Financiamento: FAPEMIG, processo APQ-04929-26.', 'Funding: FAPEMIG, grant APQ-04929-26.')}</p>
              <p>{L('Dados', 'Data')}: Copernicus DEM GLO-90 (ESA/Airbus), Terrain Tiles (AWS Open Data), ESA WorldCover 2021, GHSL BUILT-S 2020 (JRC), OpenStreetMap (ODbL), CNES/DATASUS, IBGE 2024. {L('Mapa base', 'Basemap')}: Esri World Street Map / World Imagery (Esri, HERE, Garmin, Maxar, © OpenStreetMap). <a href={how} className="underline text-primary-700">{L('Como calculamos', 'How we calculate')}</a></p>
              <p>CesiumJS (Apache 2.0).</p>
            </footer>
          </aside>
        )}
      </div>
    </div>
  );
}
