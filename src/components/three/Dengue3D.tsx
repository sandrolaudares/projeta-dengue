'use client';

/* Dengue 3D — Minas Gerais. CesiumJS (build estático em /cesium) + Cesium ion (token entregue em tempo de execução
   por /api/cesium-token). Tudo restrito a MG depois da abertura a partir do globo: câmera, camadas, busca, tour e perfil. */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from 'next-intl';
import { Area, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { MG_BBOX, SUSC_HEX, SUSC_TILES, buildProfileLine, haversine, heightAt, pointInRing, suscAt, terrariumGrid, type ProfilePoint } from '@/lib/terrain3d';
import { OSM_CATS, OSM_COLORS, COMERCIAL_COLOR } from '@/lib/usosolo';
import { bp } from '@/lib/base';

declare global {
  interface Window { Cesium?: any; CESIUM_BASE_URL?: string; __dengue3d?: any }
}

type Mun = { codigo: string; nome: string; pop: number; macro: string; regiao: string; lat: number; lon: number };
type St = { a: number; hi: number; cl: number[]; fw: number; bu: number; uh: number | null; s: number; z: [number, number, number]; hs: [number, number] };
type Stop = { k: 'rio' | 'urbano' | 'lago' | 'foco'; n: string | null; c: [number, number]; p: [number, number][]; b: number | null; hi: number; z: number; s: number; len?: number; a?: number; wk?: string };
type GeoItem = { label: string; lon: number; lat: number; bbox?: number[]; src: 'ion' | 'osm' };
type Addr = GeoItem & { cls: number; mun: string | null; munCode: string | null };

const OSM_PT: Record<string, string> = { onibus: 'Ponto de ônibus', borracharia: 'Borracharia', sucata: 'Ferro-velho / sucata', cemiterio: 'Cemitério', baldio: 'Terreno baldio', obra: 'Obra', posto: 'Posto de combustível', lavajato: 'Lava-jato', comercial: 'Área comercial' };
const OSM_EN: Record<string, string> = { onibus: 'Bus stop', borracharia: 'Tyre shop', sucata: 'Scrapyard', cemiterio: 'Cemetery', baldio: 'Vacant lot', obra: 'Construction site', posto: 'Fuel station', lavajato: 'Car wash', comercial: 'Commercial area' };
const CLS_PT = ['Muito baixa', 'Baixa', 'Média', 'Alta', 'Muito alta'];
const CLS_EN = ['Very low', 'Low', 'Medium', 'High', 'Very high'];
const MG_RECT = [-51.6, -23.4, -39.3, -13.8] as const;
const G3D_MAX_GE = 64; // erro geométrico máximo do tile Google mais fino num município para considerar "coberto"
const rad = (d: number) => (d * Math.PI) / 180;
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');

function loadCesium(): Promise<any> {
  if (window.Cesium) return Promise.resolve(window.Cesium);
  window.CESIUM_BASE_URL = bp('/cesium/');
  if (!document.querySelector('link[data-cesium-css]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = bp('/cesium/Widgets/widgets.css'); l.dataset.cesiumCss = '1';
    document.head.appendChild(l);
  }
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = bp('/cesium/Cesium.js'); s.async = true;
    s.onload = () => res(window.Cesium); s.onerror = rej;
    document.head.appendChild(s);
  });
}

/** Relevo de reserva, sem token: Terrain Tiles (Terrarium) da AWS Open Data. */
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
    return terrariumGrid(x, y, Math.min(level, 15), 65).then((buffer) => new C.HeightmapTerrainData({ buffer, width: 65, height: 65, childTileMask: level >= max ? 0 : 15 }));
  };
  prov.getTileDataAvailable = (x: number, y: number, level: number) => level <= (insideMG(x, y, level) ? MAX_MG : MAX_OUT);
  return prov;
}

function pointInGeom(lon: number, lat: number, g: any) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some((p: number[][][]) => pointInRing(lon, lat, p[0]));
}

/** Referência de altura inicial dos pontos/rótulos (até a posição ser ajustada ao relevo exagerado, ver efeito de reclamp). */
function ground(C: any) {
  return { heightReference: C.HeightReference.CLAMP_TO_GROUND };
}

export function Dengue3D() {
  const locale = useLocale();
  const en = locale === 'en';
  const L = (pt: string, e: string) => (en ? e : pt);
  const box = useRef<HTMLDivElement>(null);
  const V = useRef<any>(null);
  const layers = useRef<any>({});
  const ds = useRef<any>({});
  const tilesets = useRef<any>({});
  const orbitStop = useRef<null | (() => void)>(null);
  const tokenRef = useRef<string | null>(null);
  const introDoneRef = useRef(false);
  const introFns = useRef<{ skip: () => void }>({ skip: () => {} });
  const profilePts = useRef<[number, number][]>([]);
  const tourCtl = useRef({ gen: 0, paused: false });
  const limCache = useRef(new Map<string, any>());
  const lastNominatim = useRef(0);
  const geoAbort = useRef<AbortController | null>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [intro, setIntro] = useState<'wait' | 'run' | 'done'>('wait');
  const [ionOk, setIonOk] = useState<boolean | null>(null);
  const [terrainSrc, setTerrainSrc] = useState<'ion' | 'fallback' | null>(null);
  const [muns, setMuns] = useState<Mun[]>([]);
  const [stats, setStats] = useState<Record<string, St>>({});
  const [g3dCov, setG3dCov] = useState<Record<string, number>>({});
  const [ring, setRing] = useState<number[][]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [geo, setGeo] = useState<{ loading: boolean; items: GeoItem[]; msg: string | null }>({ loading: false, items: [], msg: null });
  const [addr, setAddr] = useState<Addr | null>(null);
  const [opacity, setOpacity] = useState(0.7);
  const [exag, setExag] = useState(1.5);
  const [hour, setHour] = useState(15);
  const [shadows, setShadows] = useState(false);
  const [base, setBase] = useState<'ruas' | 'satelite' | 'bing'>('ruas');
  const [b3d, setB3d] = useState<'google' | 'osm' | 'none'>('google');
  const [b3dNote, setB3dNote] = useState<string | null>(null);
  const [showPts, setShowPts] = useState(true);
  const [orbiting, setOrbiting] = useState(false);
  const [stops, setStops] = useState<Stop[] | null>(null);
  const [tourOn, setTourOn] = useState(false);
  const [tourIdx, setTourIdx] = useState(0);
  const [tourPaused, setTourPaused] = useState(false);
  const [profMode, setProfMode] = useState(false);
  const [profile, setProfile] = useState<ProfilePoint[] | null>(null);
  const [profMsg, setProfMsg] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [warn, setWarn] = useState<string | null>(null);
  const munBy = useMemo(() => new Map(muns.map((m) => [String(m.codigo), m])), [muns]);
  const fmt = useMemo(() => new Intl.NumberFormat(en ? 'en-US' : 'pt-BR', { maximumFractionDigits: 1 }), [en]);
  const covered = (code: string | null) => !!code && g3dCov[code] != null && g3dCov[code] <= G3D_MAX_GE;
  const mode: 'google' | 'osm' | 'none' = b3d === 'none' ? 'none' : b3d === 'google' && sel && covered(sel) ? 'google' : 'osm';

  // Grudar pontos na superfície VISÍVEL. O Cesium calcula a posição grudada (HeightReference) sem o exagero
  // vertical — a malha exagerada só existe na GPU —, então com exagero > 1 os pontos ficam abaixo do relevo
  // desenhado e, vistos de lado no sobrevoo, parecem flutuar. Além disso scene.sampleHeight(MostDetailed) às vezes
  // devolve alturas absurdas (ex.: −3000 m) quando o globo está oculto (modo Google 3D) ou quando o raio bate nos
  // próprios pontos. Solução: amostrar a altura do terreno (Cesium.sampleTerrainMostDetailed, sem depender do
  // globo estar visível) uma vez por ponto e posicionar o ponto em (altura − relativa) × exagero + relativa,
  // a mesma fórmula que o Cesium usa para exagerar o relevo e os 3D Tiles, com referência de altura NONE.
  // Ao mudar o exagero, as posições são recalculadas na hora a partir das alturas guardadas.
  const terrH = useRef(new WeakMap<any, { lon: number; lat: number; h: number | null }>());
  useEffect(() => {
    const C = window.Cesium; const v = V.current;
    if (!ready || !C || !v || intro !== 'done') return;
    let dead = false; let busy = false;
    const apply = () => {
      const ex = v.scene.verticalExaggeration ?? 1; const rel = v.scene.verticalExaggerationRelativeHeight ?? 0;
      let n = 0;
      for (const k of ['osm', 'cnes', 'pin', 'tour', 'prof']) {
        const d = ds.current[k]; if (!d) continue;
        for (const e of d.entities.values) {
          const c = terrH.current.get(e);
          if (!c || c.h == null) continue;
          const h = (c.h - rel) * ex + rel;
          for (const g of [e.point, e.label, e.billboard]) if (g && g.heightReference) g.heightReference = C.HeightReference.NONE;
          e.position = C.Cartesian3.fromDegrees(c.lon, c.lat, h); n++;
        }
      }
      setState('reclamped', n);
    };
    const tick = async () => {
      if (dead || busy || !V.current) return;
      busy = true;
      try {
        const fresh: { e: any; c: { lon: number; lat: number; h: number | null } }[] = [];
        for (const k of ['osm', 'cnes', 'pin', 'tour', 'prof']) {
          const d = ds.current[k]; if (!d) continue;
          for (const e of d.entities.values) {
            if (!e.position || (!e.point && !e.label && !e.billboard) || terrH.current.has(e)) continue;
            const p = e.position.getValue(v.clock.currentTime); if (!p) continue;
            const cg = C.Cartographic.fromCartesian(p);
            const c = { lon: C.Math.toDegrees(cg.longitude), lat: C.Math.toDegrees(cg.latitude), h: null as number | null };
            terrH.current.set(e, c); fresh.push({ e, c });
          }
        }
        if (fresh.length) {
          const tp = v.terrainProvider;
          const cs = fresh.map((x) => C.Cartographic.fromDegrees(x.c.lon, x.c.lat));
          let res: any[] = cs;
          try { res = await C.sampleTerrainMostDetailed(tp, cs); } catch { res = cs; }
          fresh.forEach((x, i) => { const h = res[i] && res[i].height; x.c.h = h != null && isFinite(h) ? h : null; });
          // tenta de novo mais tarde os que falharam (terreno ainda carregando)
          for (const x of fresh) if (x.c.h == null) terrH.current.delete(x.e);
        }
        apply(); // mesmo se o efeito foi reiniciado (exagero/modo), grava as posições com o exagero atual da cena
      } finally { busy = false; }
    };
    apply(); // exagero mudou: reposiciona já com as alturas guardadas
    tick();
    const timer = setInterval(tick, 3000);
    return () => { dead = true; clearInterval(timer); };
  }, [ready, intro, exag, mode, sel]);

  const setState = (k: string, v: any) => { if (window.__dengue3d) window.__dengue3d.state[k] = v; };

  // dados estáticos
  useEffect(() => {
    fetch(bp('/data/municipios.json')).then((r) => r.json()).then((a: Mun[]) => setMuns(a.map((m) => ({ ...m, codigo: String(m.codigo).slice(0, 6) })).sort((x, y) => x.nome.localeCompare(y.nome, 'pt'))));
    fetch(bp('/data/3d/stats.json')).then((r) => r.json()).then(setStats).catch(() => setStats({}));
    fetch(bp('/data/3d/google3d.json')).then((r) => r.json()).then(setG3dCov).catch(() => setG3dCov({}));
    fetch(bp('/data/3d/mg_outline.json')).then((r) => r.json()).then((f) => setRing(f.geometry.coordinates[0]));
    const p = new URLSearchParams(window.location.search).get('m');
    if (p && /^\d{6,7}$/.test(p)) setSel(p.slice(0, 6));
  }, []);

  // viewer: abre no globo (vista do espaço), depois voa até MG
  useEffect(() => {
    let dead = false;
    const tokenP = fetch(bp('/api/cesium-token'), { cache: 'no-store' }).then((r) => r.json()).then((j) => (typeof j.token === 'string' ? j.token : null)).catch(() => null);
    Promise.all([loadCesium(), tokenP]).then(([C, token]) => {
      if (dead || !box.current) return;
      tokenRef.current = token;
      if (token) C.Ion.defaultAccessToken = token;
      setIonOk(!!token);
      const viewer = new C.Viewer(box.current, {
        baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
        navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false, infoBox: true,
        selectionIndicator: true, msaaSamples: 1,
      });
      V.current = viewer;
      const sc = viewer.scene;
      sc.globe.depthTestAgainstTerrain = true; // pontos e linhas não aparecem através das montanhas
      sc.globe.enableLighting = true;
      sc.globe.baseColor = C.Color.fromCssColorString('#dfe6ea');
      sc.verticalExaggeration = 1.5;
      sc.screenSpaceCameraController.minimumZoomDistance = 80;
      viewer.clock.shouldAnimate = false;
      // relevo: Cesium World Terrain (ion) com máscara de água e normais; reserva sem token
      let terrainDone!: () => void;
      const terrainP = new Promise<void>((res) => { terrainDone = res; });
      const useFallback = (why: string) => {
        if (dead || !V.current) return;
        V.current.terrainProvider = makeTerrain(C); setTerrainSrc('fallback'); setState('terrain', 'fallback:' + why); terrainDone();
      };
      if (token) {
        try {
          const terrain = C.Terrain.fromWorldTerrain({ requestWaterMask: true, requestVertexNormals: true });
          terrain.errorEvent.addEventListener((e: any) => useFallback(String(e?.message ?? 'erro')));
          terrain.readyEvent.addEventListener((prov: any) => {
            setTerrainSrc('ion'); setState('terrain', 'ion'); terrainDone();
            prov.errorEvent.addEventListener((e: any) => { if (e && (e.statusCode === 401 || e.statusCode === 403)) useFallback('http' + e.statusCode); });
          });
          sc.setTerrain(terrain);
        } catch (e) { useFallback(String(e)); }
      } else useFallback('sem token');
      const IL = viewer.imageryLayers;
      const quiet = (p: any) => { p.errorEvent.addEventListener((e: any) => { if (e) e.retry = false; }); return p; };
      const esri = (svc: string, credit: string, max = 19) => quiet(new C.UrlTemplateImageryProvider({ url: `https://server.arcgisonline.com/ArcGIS/rest/services/${svc}/MapServer/tile/{z}/{y}/{x}`, maximumLevel: max, credit: new C.Credit(credit) }));
      layers.current.ruas = IL.addImageryProvider(esri('World_Street_Map', 'Ruas: Esri, HERE, Garmin, © OpenStreetMap contributors, GIS user community'));
      layers.current.sat = IL.addImageryProvider(esri('World_Imagery', 'Imagem: Esri, Maxar, Earthstar Geographics', 18));
      layers.current.sat.show = false;
      layers.current.susc = IL.addImageryProvider(quiet(new C.UrlTemplateImageryProvider({ url: SUSC_TILES, minimumLevel: 5, maximumLevel: 11, rectangle: C.Rectangle.fromDegrees(...MG_BBOX), credit: new C.Credit('Suscetibilidade: Projeta Dengue — Copernicus DEM GLO-90, ESA WorldCover, OSM, GHSL') })));
      layers.current.susc.alpha = 0.7;
      layers.current.roads = IL.addImageryProvider(esri('Reference/World_Transportation', 'Esri'));
      layers.current.labels = IL.addImageryProvider(esri('Reference/World_Boundaries_and_Places', 'Esri'));
      layers.current.roads.show = false; layers.current.labels.show = false;
      ['mg', 'mun', 'osm', 'cnes', 'alta', 'tour', 'prof', 'pin'].forEach((k) => { ds.current[k] = new C.CustomDataSource(k); viewer.dataSources.add(ds.current[k]); });
      window.__dengue3d = { viewer, C, state: { intro: 'wait' } };

      // câmera: globo → Minas Gerais
      const rect = C.Rectangle.fromDegrees(...MG_RECT);
      viewer.camera.setView({ destination: C.Cartesian3.fromDegrees(-38, -14, 26_000_000) });
      const finishIntro = () => {
        if (introDoneRef.current) return;
        introDoneRef.current = true;
        sc.screenSpaceCameraController.maximumZoomDistance = 2_600_000;
        setIntro('done'); setState('intro', 'done');
      };
      introFns.current.skip = () => { viewer.camera.cancelFlight(); viewer.camera.setView({ destination: rect }); finishIntro(); };
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduce) { viewer.camera.setView({ destination: rect }); finishIntro(); }
      else {
        // o globo só aparece quando o relevo assíncrono do ion responde; espera (até 7 s) para a abertura não começar no escuro
        Promise.race([terrainP, new Promise((r) => setTimeout(r, 7000))]).then(() => setTimeout(() => {
          if (dead || introDoneRef.current) return;
          setIntro('run'); setState('intro', 'run');
          viewer.camera.flyTo({ destination: rect, duration: 5.5, easingFunction: C.EasingFunction.CUBIC_IN_OUT, complete: finishIntro, cancel: finishIntro });
        }, 1800));
      }
      // depois da abertura, a câmera fica sobre MG
      viewer.camera.moveEnd.addEventListener(() => {
        if (!introDoneRef.current || orbitStop.current) return;
        const c = viewer.camera.positionCartographic;
        const lon = C.Math.toDegrees(c.longitude), lat = C.Math.toDegrees(c.latitude);
        if (lon < MG_BBOX[0] - 3 || lon > MG_BBOX[2] + 3 || lat < MG_BBOX[1] - 3 || lat > MG_BBOX[3] + 3) {
          setWarn('mg');
          viewer.camera.flyTo({ destination: rect, duration: 1.5 });
        }
      });
      setReady(true);
    }).catch((e) => setErr(String(e)));
    return () => { dead = true; if (V.current && !V.current.isDestroyed()) V.current.destroy(); V.current = null; };
  }, []);

  // contorno de MG e escurecimento fora do estado (só depois da abertura)
  useEffect(() => {
    const C = window.Cesium; if (!ready || !C || ring.length === 0) return;
    const d = ds.current.mg; d.entities.removeAll();
    if (intro !== 'done') return;
    const flat = (r: number[][]) => C.Cartesian3.fromDegreesArray(r.flat());
    d.entities.add({ polygon: { hierarchy: new C.PolygonHierarchy(C.Cartesian3.fromDegreesArray([-62, -32, -28, -32, -28, -6, -62, -6]), [new C.PolygonHierarchy(flat(ring))]), material: C.Color.fromCssColorString('#0f172a').withAlpha(0.42), classificationType: C.ClassificationType.BOTH } });
    d.entities.add({ polyline: { positions: flat(ring), width: 2.5, clampToGround: true, classificationType: C.ClassificationType.BOTH, material: C.Color.fromCssColorString('#1e3a8a') } });
  }, [ready, ring, intro]);

  useEffect(() => { if (layers.current.susc) layers.current.susc.alpha = opacity; }, [opacity, ready]);
  useEffect(() => { if (V.current) V.current.scene.verticalExaggeration = exag; }, [exag, ready]);
  useEffect(() => {
    if (!layers.current.ruas) return;
    layers.current.ruas.show = base === 'ruas';
    layers.current.sat.show = base === 'satelite';
    layers.current.roads.show = base === 'satelite'; layers.current.labels.show = base === 'satelite';
    // Bing só é criado quando alguém escolhe: cada criação gasta uma "sessão" de imagens globais do plano gratuito do ion
    const C = window.Cesium;
    if (base === 'bing' && !layers.current.bing && C && tokenRef.current && V.current) {
      const bl = C.ImageryLayer.fromProviderAsync(C.IonImageryProvider.fromAssetId(3), { show: true });
      V.current.imageryLayers.add(bl, 1); layers.current.bing = bl;
    }
    if (layers.current.bing) layers.current.bing.show = base === 'bing';
  }, [base, ready]);
  useEffect(() => {
    const C = window.Cesium; const v = V.current; if (!v || !C) return;
    const now = new Date();
    v.clock.currentTime = C.JulianDate.fromDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), Math.floor(hour) + 3, Math.round((hour % 1) * 60))));
    v.shadows = shadows;
    v.terrainShadows = shadows ? C.ShadowMode.ENABLED : C.ShadowMode.DISABLED;
  }, [hour, shadows, ready]);
  // Durante qualquer sobrevoo (tour da água ou órbita) os pontos somem; voltam quando o sobrevoo termina.
  const flying = tourOn || orbiting;
  useEffect(() => {
    if (!ds.current.osm) return;
    ds.current.osm.show = showPts && !flying;
    ds.current.cnes.show = showPts && !flying;
    ds.current.pin.show = !flying;
    for (const e of ds.current.tour.entities.values) if (e.label) e.label.show = !flying;
    setState('pointsHidden', flying);
  }, [flying, showPts, ready, stops]);

  // edifícios e malha 3D do Cesium: Google Photorealistic 3D Tiles (padrão onde há cobertura) ou Cesium OSM Buildings
  useEffect(() => {
    const C = window.Cesium; const v = V.current;
    if (!ready || !C || !v || intro !== 'done' || !tokenRef.current) return;
    let dead = false;
    const sc = v.scene;
    const mobile = window.matchMedia?.('(max-width: 768px)').matches;
    const ensure = async (k: 'google' | 'osm') => {
      if (tilesets.current[k]) return tilesets.current[k];
      try {
        const ts = k === 'google' ? await C.Cesium3DTileset.fromIonAssetId(2275207, { maximumScreenSpaceError: mobile ? 32 : 16 }) : await C.createOsmBuildingsAsync();
        if (dead || !V.current) return null;
        ts.enableCollision = true; // necessário para HeightReference grudar pontos/rótulos nos 3D Tiles (Google e OSM Buildings)
        sc.primitives.add(ts); tilesets.current[k] = ts; setState('tileset_' + k, 'loaded');
        return ts;
      } catch (e) {
        setState('tileset_' + k, 'erro');
        setB3dNote(k === 'google' ? L('Google 3D indisponível agora (cota do ion?); usando o Cesium OSM Buildings.', 'Google 3D unavailable (ion quota?); using Cesium OSM Buildings.') : L('Cesium OSM Buildings indisponível.', 'Cesium OSM Buildings unavailable.'));
        if (k === 'google') setB3d('osm');
        return null;
      }
    };
    (async () => {
      for (const k of ['google', 'osm'] as const) if (tilesets.current[k]) tilesets.current[k].show = mode === k;
      if (mode !== 'none') {
        const ts = await ensure(mode as 'google' | 'osm');
        if (ts) ts.show = true;
      }
      sc.globe.show = mode !== 'google';
      setState('mode', mode);
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, ready, intro]);

  const stopMotion = useCallback(() => {
    const C = window.Cesium;
    if (orbitStop.current) { orbitStop.current(); orbitStop.current = null; }
    tourCtl.current.gen++;
    if (V.current && C) V.current.camera.lookAtTransform(C.Matrix4.IDENTITY);
    setOrbiting(false); setTourOn(false); setTourPaused(false);
  }, []);

  const flyToMun = useCallback((code: string, dur = 2.5) => {
    const C = window.Cesium; const v = V.current; const st = stats[code]; const m = munBy.get(code);
    if (!C || !v || !m) return Promise.resolve();
    const rad_ = Math.max(2500, Math.sqrt((st?.a ?? 300) * 1e6) * 0.75);
    const c = st ? st.hs : [m.lon, m.lat];
    const sphere = new C.BoundingSphere(C.Cartesian3.fromDegrees(c[0], c[1], (st?.z[1] ?? 700) * exag), rad_);
    return new Promise<void>((res) => v.camera.flyToBoundingSphere(sphere, { offset: new C.HeadingPitchRange(C.Math.toRadians(20), C.Math.toRadians(-32), rad_ * 2.4), duration: dur, complete: res, cancel: res }));
  }, [stats, munBy, exag]);

  // município selecionado (só depois da abertura): contorno, pontos OSM, CNES, polígonos de suscetibilidade alta e paradas do tour
  useEffect(() => {
    const C = window.Cesium; if (!ready || !C || !sel || !munBy.size || intro !== 'done') return;
    if (!munBy.has(sel)) { setSel(null); return; }
    let dead = false;
    stopMotion();
    const url = new URL(window.location.href); url.searchParams.set('m', sel); window.history.replaceState(null, '', url);
    ['mun', 'osm', 'cnes', 'alta', 'tour'].forEach((k) => ds.current[k].entities.removeAll());
    setStops(null);
    flyToMun(sel);
    fetch(bp(`/data/limites/${sel}.json`)).then((r) => r.json()).then((f) => {
      if (dead) return;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (const p of polys) ds.current.mun.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray(p[0].flat()), width: 4, clampToGround: true, classificationType: C.ClassificationType.BOTH, material: C.Color.fromCssColorString('#dc2626') } });
    }).catch(() => {});
    const pin = (color: string, size: number) => ({ pixelSize: size, color: C.Color.fromCssColorString(color), outlineColor: C.Color.WHITE, outlineWidth: 1.5, ...ground(C), scaleByDistance: new C.NearFarScalar(2000, 1.2, 60000, 0.45) });
    fetch(bp(`/data/osm/${sel}.json`)).then((r) => (r.ok ? r.json() : null)).then((fc) => {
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
      setState('osm', ds.current.osm.entities.values.length);
    }).catch(() => {});
    fetch(bp(`/data/cnes/${sel}.json`)).then((r) => (r.ok ? r.json() : null)).then((fc) => {
      if (dead || !fc) return;
      for (const f of fc.features) ds.current.cnes.entities.add({ name: f.properties.n, description: `CNES ${f.properties.c ?? ''} · ${f.properties.k ?? ''}`, position: C.Cartesian3.fromDegrees(...(f.geometry.coordinates as [number, number])), point: pin('#16a34a', 9) });
      setState('cnes', ds.current.cnes.entities.values.length);
    }).catch(() => {});
    // suscetibilidade alta/muito alta desenhada sobre as construções 3D (classificação do Cesium)
    fetch(bp(`/data/3d/alta/${sel}.json`)).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (dead || !d) return;
      const col = C.Color.fromCssColorString('#ea580c').withAlpha(0.55);
      let n = 0;
      for (const rings of (d.p as number[][][]).slice(0, 6000)) {
        ds.current.alta.entities.add({ polygon: { hierarchy: new C.PolygonHierarchy(C.Cartesian3.fromDegreesArray(rings[0]), rings.slice(1).map((h) => new C.PolygonHierarchy(C.Cartesian3.fromDegreesArray(h)))), material: col, classificationType: C.ClassificationType.CESIUM_3D_TILE } });
        n++;
      }
      setState('alta', n);
    }).catch(() => {});
    fetch(bp(`/data/3d/tour/${sel}.json`)).then((r) => (r.ok ? r.json() : { stops: [] })).then((d) => {
      if (dead) return;
      const ss: Stop[] = d.stops ?? [];
      setStops(ss); setState('stops', ss.length);
      ss.forEach((s, i) => {
        if (s.p.length >= 2) ds.current.tour.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray(s.p.flat()), width: 5, clampToGround: true, classificationType: C.ClassificationType.BOTH, material: C.Color.fromCssColorString('#0284c7') } });
        ds.current.tour.entities.add({ name: `${i + 1}`, position: C.Cartesian3.fromDegrees(s.c[0], s.c[1]), label: { text: String(i + 1), font: 'bold 14px sans-serif', fillColor: C.Color.WHITE, outlineColor: C.Color.fromCssColorString('#0369a1'), outlineWidth: 4, style: C.LabelStyle.FILL_AND_OUTLINE, ...ground(C), scaleByDistance: new C.NearFarScalar(1500, 1.2, 40000, 0.5) } });
      });
    }).catch(() => setStops([]));
    setState('selected', sel);
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, ready, munBy.size, intro]);

  useEffect(() => { if (ds.current.alta) ds.current.alta.show = mode !== 'none'; }, [mode, ready]);

  // sobrevoo orbital simples do município
  const toggleOrbit = () => {
    const C = window.Cesium; const v = V.current; if (!C || !v || !sel) return;
    if (orbitStop.current) { stopMotion(); return; }
    stopMotion();
    const st = stats[sel]; const m = munBy.get(sel);
    const c = st ? st.hs : m ? [m.lon, m.lat] : [-44.6, -18.6];
    const range = Math.max(5000, Math.sqrt((st?.a ?? 300) * 1e6) * 1.6);
    const center = C.Cartesian3.fromDegrees(c[0], c[1], (st?.z[1] ?? 700) * exag);
    let hd = 0;
    const rm = v.clock.onTick.addEventListener(() => { hd += 0.0025; v.camera.lookAt(center, new C.HeadingPitchRange(hd, C.Math.toRadians(-28), range)); });
    orbitStop.current = () => { rm(); };
    setOrbiting(true);
    setState('orbiting', true);
  };

  // ---- Tour da água do município
  const KIND_PT: Record<string, string> = { rio: 'Rio', urbano: 'Trecho urbano à beira d’água', lago: 'Lago / represa', foco: 'Mancha de suscetibilidade alta' };
  const KIND_EN: Record<string, string> = { rio: 'River', urbano: 'Urban stretch beside water', lago: 'Lake / reservoir', foco: 'High-susceptibility patch' };
  const stopTitle = (s: Stop) => {
    const kind = s.k === 'rio' ? (s.wk === 'stream' ? L('Córrego', 'Stream') : s.wk === 'canal' ? L('Canal', 'Canal') : L('Rio', 'River')) : (en ? KIND_EN : KIND_PT)[s.k];
    return s.n && (s.k === 'rio' || s.k === 'lago') ? `${kind} — ${s.n}` : s.n ? `${kind} — ${s.n}` : s.k === 'rio' ? `${kind} ${L('sem nome no OSM', 'unnamed in OSM')}` : kind;
  };
  const animateStop = async (stop: Stop, gen: number) => {
    const C = window.Cesium; const v = V.current; const ctl = tourCtl.current;
    const zc = stop.z * exag;
    const R = stop.k === 'lago' ? 2600 : stop.k === 'foco' ? 1500 : 1000;
    const pitch = C.Math.toRadians(-26);
    const hd0 = stop.b != null ? rad(stop.b) : rad(20);
    const cum = [0];
    for (let i = 1; i < stop.p.length; i++) cum.push(cum[i - 1] + haversine(stop.p[i - 1], stop.p[i]));
    const total = cum[cum.length - 1];
    const posAt = (f: number): [number, number, number] => {
      if (stop.p.length < 2 || total === 0) return [stop.p[0][0], stop.p[0][1], hd0 + f * rad(70)];
      const d = f * total; let k = 1; while (k < cum.length - 1 && cum[k] < d) k++;
      const t = cum[k] === cum[k - 1] ? 0 : (d - cum[k - 1]) / (cum[k] - cum[k - 1]);
      const a = stop.p[k - 1], b = stop.p[k];
      const kx = Math.cos(rad(a[1]));
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2((b[0] - a[0]) * kx, b[1] - a[1])];
    };
    const p0 = stop.p[0];
    await new Promise<void>((res) => v.camera.flyToBoundingSphere(new C.BoundingSphere(C.Cartesian3.fromDegrees(p0[0], p0[1], zc), 200), { offset: new C.HeadingPitchRange(hd0, pitch, R), duration: 3.5, complete: res, cancel: res }));
    if (ctl.gen !== gen) return;
    const T = stop.p.length >= 2 ? Math.min(16, Math.max(7, total / 140)) : 9;
    let t = 0, last = performance.now(), hd = hd0;
    await new Promise<void>((res) => {
      const tick = (now: number) => {
        if (ctl.gen !== gen || !V.current) { res(); return; }
        const dt = Math.min(0.1, (now - last) / 1000); last = now;
        if (ctl.paused) { requestAnimationFrame(tick); return; }
        t += dt;
        const f = Math.min(1, t / T); const e = f * f * (3 - 2 * f);
        const [lon, lat, h] = posAt(stop.p.length >= 2 ? e : f);
        let diff = ((h - hd + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        hd += diff * (stop.p.length >= 2 ? 0.06 : 1);
        v.camera.lookAt(C.Cartesian3.fromDegrees(lon, lat, zc), new C.HeadingPitchRange(hd, pitch, R));
        if (f >= 1) { res(); return; }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    if (ctl.gen === gen) v.camera.lookAtTransform(C.Matrix4.IDENTITY);
  };
  const playTour = async (start = 0) => {
    if (!stops || !stops.length || !V.current) return;
    stopMotion();
    const ctl = tourCtl.current; const gen = ++ctl.gen; ctl.paused = false;
    setTourOn(true); setTourPaused(false);
    for (let i = start; i < stops.length; i++) {
      if (ctl.gen !== gen) return;
      setTourIdx(i); setState('tour', i);
      await animateStop(stops[i], gen);
    }
    if (ctl.gen === gen) { setTourOn(false); setTourPaused(false); setState('tour', 'end'); }
  };
  const tourToggle = () => { tourCtl.current.paused = !tourCtl.current.paused; setTourPaused(tourCtl.current.paused); };
  const stopProfileAlong = async (s: Stop) => {
    const C = window.Cesium; if (!C || s.p.length < 2) return;
    ds.current.prof.entities.removeAll();
    setProfMsg(L('Calculando perfil…', 'Computing profile…'));
    const path = s.p as [number, number][];
    const pr = await buildProfileLine(path, ring);
    showProfile(pr, path);
    setProfMsg(null);
  };

  // ---- perfil topográfico
  const showProfile = (pr: ProfilePoint[], path: [number, number][]) => {
    const C = window.Cesium;
    setProfile(pr);
    setProfMsg(pr.some((x) => !x.inMG) ? L('Atenção: parte da linha sai de Minas Gerais; esses trechos não têm suscetibilidade calculada.', 'Warning: part of the line leaves Minas Gerais; those stretches have no susceptibility.') : null);
    ds.current.prof.entities.removeAll();
    ds.current.prof.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray(path.flat()), width: 4, clampToGround: true, classificationType: C.ClassificationType.BOTH, material: C.Color.BLACK.withAlpha(0.85) } });
    let run: number[][] = [];
    const flush = () => { if (run.length > 1) ds.current.prof.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray(run.flat()), width: 8, clampToGround: true, classificationType: C.ClassificationType.BOTH, material: C.Color.fromCssColorString('#ea580c') } }); run = []; };
    pr.forEach((x) => { if (x.cls >= 4) run.push([x.lon, x.lat]); else flush(); });
    flush();
    setState('profile', pr.length);
  };
  useEffect(() => {
    const C = window.Cesium; const v = V.current; if (!C || !v || !profMode) return;
    const h = new C.ScreenSpaceEventHandler(v.scene.canvas);
    profilePts.current = [];
    ds.current.prof.entities.removeAll();
    setProfMsg(L('Clique no ponto inicial (A) dentro de MG.', 'Click the start point (A) inside MG.'));
    h.setInputAction(async (ev: any) => {
      let p: any = null;
      try { p = v.scene.pickPosition(ev.position); } catch { /* sem profundidade */ }
      if (!p) { const ray = v.camera.getPickRay(ev.position); p = ray && v.scene.globe.pick(ray, v.scene); }
      if (!p) return;
      const cg = C.Cartographic.fromCartesian(p);
      const ll: [number, number] = [C.Math.toDegrees(cg.longitude), C.Math.toDegrees(cg.latitude)];
      if (!pointInRing(ll[0], ll[1], ring)) { setProfMsg(L('Esse ponto está fora de Minas Gerais. O perfil só funciona dentro de MG.', 'That point is outside Minas Gerais. The profile only works inside MG.')); return; }
      profilePts.current.push(ll);
      ds.current.prof.entities.add({ position: C.Cartesian3.fromDegrees(ll[0], ll[1]), point: { pixelSize: 10, color: C.Color.BLACK, outlineColor: C.Color.WHITE, outlineWidth: 2, ...ground(C) }, label: { text: profilePts.current.length === 1 ? 'A' : 'B', font: 'bold 14px sans-serif', pixelOffset: new C.Cartesian2(0, -18), ...ground(C), fillColor: C.Color.BLACK, outlineColor: C.Color.WHITE, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE } });
      if (profilePts.current.length === 1) { setProfMsg(L('Agora clique no ponto final (B).', 'Now click the end point (B).')); return; }
      const [a, b] = profilePts.current;
      setProfMsg(L('Calculando perfil…', 'Computing profile…'));
      const pr = await buildProfileLine([a, b], ring);
      showProfile(pr, [a, b]);
      setProfMode(false);
    }, C.ScreenSpaceEventType.LEFT_CLICK);
    return () => h.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profMode, ready, ring]);

  const profileByCode = () => {
    const st = sel ? stats[sel] : null; if (!st) return;
    const half = Math.max(0.01, Math.sqrt(st.a) / 111 / 2);
    const a: [number, number] = [st.hs[0] - half, st.hs[1]]; const b: [number, number] = [st.hs[0] + half, st.hs[1]];
    setProfMsg(L('Calculando perfil…', 'Computing profile…'));
    buildProfileLine([a, b], ring).then((pr) => showProfile(pr, [a, b]));
  };

  // ---- busca: municípios (local) + endereços em MG (geocodificador do ion; Nominatim como reserva)
  const munMatches = useMemo(() => (q.trim().length >= 2 ? muns.filter((x) => norm(x.nome).includes(norm(q.trim()))).slice(0, 5) : []), [q, muns]);
  const insideMG = (lon: number, lat: number) => ring.length > 0 && pointInRing(lon, lat, ring);
  const geocode = useCallback(async (text: string, signal: AbortSignal): Promise<{ items: GeoItem[]; outside: number; failed: boolean }> => {
    const token = tokenRef.current;
    const ion = async (t: string): Promise<GeoItem[]> => {
      const r = await fetch(`https://api.cesium.com/v1/geocode/search?text=${encodeURIComponent(t)}&access_token=${token}`, { signal });
      if (!r.ok) throw new Error('ion ' + r.status);
      const j = await r.json();
      return (j.features ?? []).filter((f: any) => f.bbox).map((f: any) => ({ label: f.properties.label as string, lon: (f.bbox[0] + f.bbox[2]) / 2, lat: (f.bbox[1] + f.bbox[3]) / 2, bbox: f.bbox, src: 'ion' as const }));
    };
    const osm = async (t: string): Promise<GeoItem[]> => {
      const wait = lastNominatim.current + 1100 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastNominatim.current = Date.now();
      const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(t)}&format=jsonv2&viewbox=${MG_BBOX[0]},${MG_BBOX[3]},${MG_BBOX[2]},${MG_BBOX[1]}&bounded=1&countrycodes=br&limit=6`, { signal });
      if (!r.ok) throw new Error('osm ' + r.status);
      return (await r.json()).map((x: any) => ({ label: x.display_name as string, lon: +x.lon, lat: +x.lat, bbox: x.boundingbox ? [+x.boundingbox[2], +x.boundingbox[0], +x.boundingbox[3], +x.boundingbox[1]] : undefined, src: 'osm' as const }));
    };
    let raw: GeoItem[] = []; let failed = false;
    try {
      if (!token) throw new Error('sem token');
      raw = await ion(text);
      let ins = raw.filter((i) => insideMG(i.lon, i.lat));
      // só nome de rua/lugar, sem cidade: tenta de novo com viés para MG
      if (!ins.length && !text.includes(',') && !/\b(mg|minas)\b/i.test(text)) {
        const extra = await ion(`${text}, Minas Gerais`);
        raw = raw.concat(extra);
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e;
      try { raw = await osm(text); } catch (e2: any) { if (e2?.name === 'AbortError') throw e2; failed = true; }
    }
    const seen = new Set<string>(); const items: GeoItem[] = []; let outside = 0;
    for (const i of raw) {
      const key = `${i.label}|${i.lon.toFixed(3)}|${i.lat.toFixed(3)}`;
      if (seen.has(key)) continue; seen.add(key);
      if (insideMG(i.lon, i.lat)) items.push(i); else outside++;
    }
    return { items: items.slice(0, 6), outside, failed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ring]);
  const runGeocode = useCallback((text: string) => {
    geoAbort.current?.abort();
    const ac = new AbortController(); geoAbort.current = ac;
    setGeo({ loading: true, items: [], msg: null });
    geocode(text, ac.signal).then(({ items, outside, failed }) => {
      if (ac.signal.aborted) return;
      setState('geo', { n: items.length, outside });
      setGeo({ loading: false, items, msg: failed ? L('Busca de endereços indisponível agora.', 'Address search unavailable right now.') : items.length ? null : outside ? L('Esse endereço fica fora de Minas Gerais — o Dengue 3D só atende MG.', 'That address is outside Minas Gerais — Dengue 3D covers MG only.') : L('Nenhum endereço encontrado em MG. Tente “rua, cidade”.', 'No address found in MG. Try “street, city”.') });
    }).catch((e) => { if (e?.name !== 'AbortError') setGeo({ loading: false, items: [], msg: L('Busca de endereços indisponível agora.', 'Address search unavailable right now.') }); });
  }, [geocode]);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 4 || ring.length === 0) { geoAbort.current?.abort(); setGeo({ loading: false, items: [], msg: null }); return; }
    const id = setTimeout(() => runGeocode(t), 500);
    return () => clearTimeout(id);
  }, [q, ring.length, runGeocode]);

  const findMun = async (lon: number, lat: number) => {
    const near = muns.map((m) => ({ m, d: (m.lon - lon) ** 2 + (m.lat - lat) ** 2 })).sort((a, b) => a.d - b.d).slice(0, 6);
    for (const { m } of near) {
      let g = limCache.current.get(m.codigo);
      if (!g) { try { g = (await (await fetch(bp(`/data/limites/${m.codigo}.json`))).json()).geometry; limCache.current.set(m.codigo, g); } catch { continue; } }
      if (pointInGeom(lon, lat, g)) return m;
    }
    return null;
  };
  const pickAddr = async (it: GeoItem) => {
    const C = window.Cesium; const v = V.current; if (!C || !v) return;
    setQ(''); setGeo({ loading: false, items: [], msg: null });
    stopMotion();
    const [cls, m, h] = await Promise.all([suscAt(it.lon, it.lat), findMun(it.lon, it.lat), heightAt(it.lon, it.lat, 12)]);
    const a: Addr = { ...it, cls, mun: m?.nome ?? null, munCode: m?.codigo ?? null };
    setAddr(a); setState('addr', { label: it.label, cls, mun: a.mun });
    ds.current.pin.entities.removeAll();
    ds.current.pin.entities.add({ name: it.label, position: C.Cartesian3.fromDegrees(it.lon, it.lat), point: { pixelSize: 14, color: C.Color.fromCssColorString('#e11d48'), outlineColor: C.Color.WHITE, outlineWidth: 3, ...ground(C) }, label: { text: it.label.split(',')[0], font: 'bold 13px sans-serif', fillColor: C.Color.BLACK, outlineColor: C.Color.WHITE, outlineWidth: 4, style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -24), ...ground(C) } });
    const diag = it.bbox ? haversine([it.bbox[0], it.bbox[1]], [it.bbox[2], it.bbox[3]]) : 400;
    const r = Math.max(250, Math.min(6000, diag / 2));
    await new Promise<void>((res) => v.camera.flyToBoundingSphere(new C.BoundingSphere(C.Cartesian3.fromDegrees(it.lon, it.lat, (h ?? 700) * exag), r), { offset: new C.HeadingPitchRange(C.Math.toRadians(15), C.Math.toRadians(-35), r * 3.2), duration: 3, complete: res, cancel: res }));
  };
  const submitSearch = () => {
    if (munMatches.length) { setSel(munMatches[0].codigo); setQ(''); return; }
    if (geo.items.length) { pickAddr(geo.items[0]); return; }
    if (q.trim().length >= 3) runGeocode(q.trim());
  };

  const st = sel ? stats[sel] : null;
  const m = sel ? munBy.get(sel) : null;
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
    return { len, min: Math.min(...hs), max: Math.max(...hs), smax: Math.max(...profile.map((p) => p.slope ?? 0)), hi: (profile.filter((p) => p.cls >= 4).length / profile.length) * 100 };
  }, [profile]);
  const home = en ? bp('/en') : bp('/');
  const how = en ? bp('/en/como-calculamos#d3') : bp('/pt/como-calculamos#d3');
  const cur = stops && tourOn ? stops[tourIdx] : null;
  const showDrop = q.trim().length >= 2 && (munMatches.length > 0 || geo.loading || geo.items.length > 0 || !!geo.msg);

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden" data-testid="d3-shell">
      <header className="bg-gradient-to-r from-primary-700 to-primary-900 text-white shrink-0 px-3 py-2 flex items-center gap-3" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
        <div className="min-w-0 flex-1">
          <h1 className="text-base md:text-xl font-bold truncate">Dengue 3D — Minas Gerais</h1>
          <p className="hidden md:block text-xs text-primary-100">{L('Relevo, declividade e água: onde a água pode parar (hipótese de possíveis focos, não casos observados).', 'Terrain, slope and water: where water may pool (a hypothesis of possible breeding sites, not observed cases).')}</p>
        </div>
        <a href={sel ? `${home}?municipio=${sel}` : home} className="text-sm underline underline-offset-2 whitespace-nowrap" data-testid="d3-back">{L('← Mapa 2D', '← 2D map')}</a>
        <a href={how} className="hidden md:inline text-sm underline underline-offset-2">{L('Como calculamos', 'How we calculate')}</a>
        <a href={`${en ? bp('/pt') : bp('/en')}/3d${sel ? `?m=${sel}` : ''}`} className="px-2 py-1 rounded bg-white/15 font-semibold text-sm">{en ? 'PT' : 'EN'}</a>
      </header>
      <div className="relative flex-1 min-h-0">
        <div ref={box} className="absolute inset-0" data-testid="d3-viewer" />
        {err && <div className="absolute inset-0 flex items-center justify-center bg-white/90 p-6 text-center">{L('Não foi possível iniciar o 3D (WebGL). ', 'Could not start 3D (WebGL). ')}{err}</div>}
        {intro !== 'done' && ready && (
          <div className="absolute inset-x-0 bottom-10 z-30 flex flex-col items-center gap-2 pointer-events-none" data-testid="d3-intro">
            <p className="bg-black/60 text-white rounded-full px-4 py-1.5 text-sm">{intro === 'run' ? L('Do espaço até Minas Gerais…', 'From space to Minas Gerais…') : L('Dengue 3D — Minas Gerais', 'Dengue 3D — Minas Gerais')}</p>
            <button onClick={() => introFns.current.skip()} className="pointer-events-auto bg-white/90 rounded-full px-4 py-1.5 text-sm font-semibold shadow" data-testid="d3-skip">{L('Pular abertura ›', 'Skip intro ›')}</button>
          </div>
        )}
        {cur && <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-black/70 text-white text-sm rounded-xl px-4 py-1.5 z-20 max-w-[90%] text-center" data-testid="d3-tour-caption">💧 {tourIdx + 1}/{stops!.length} · {stopTitle(cur)}</div>}
        {warn === 'mg' && <button onClick={() => setWarn(null)} className="absolute top-12 left-1/2 -translate-x-1/2 bg-amber-100 border border-amber-300 text-amber-900 text-xs rounded px-3 py-1 z-20">{L('O Dengue 3D mostra só Minas Gerais — voltamos para o estado. ×', 'Dengue 3D shows Minas Gerais only — back to the state. ×')}</button>}
        <button className="md:hidden absolute top-2 right-2 z-30 bg-white rounded-lg shadow px-3 py-2 text-sm font-semibold" onClick={() => setPanelOpen((o) => !o)} data-testid="d3-panel-toggle">{panelOpen ? L('Ocultar painel', 'Hide panel') : L('Painel', 'Panel')}</button>
        {panelOpen && (
          <aside className="absolute z-20 bg-white/95 backdrop-blur shadow-xl overflow-y-auto text-sm md:top-3 md:left-3 md:w-[23rem] md:max-h-[calc(100%-1.5rem)] md:rounded-xl max-md:left-0 max-md:right-0 max-md:bottom-0 max-md:max-h-[42vh] max-md:rounded-t-2xl p-3 space-y-3" data-testid="d3-panel" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
            <div className="relative">
              <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submitSearch(); }} placeholder={L('Município ou endereço em MG (rua, cidade)…', 'MG municipality or address (street, city)…')} className="w-full border rounded-lg px-3 py-2" data-testid="d3-search" aria-label={L('Buscar município ou endereço em MG', 'Search an MG municipality or address')} />
              {showDrop && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border rounded-lg shadow z-30 max-h-72 overflow-y-auto" data-testid="d3-results">
                  {munMatches.length > 0 && <p className="px-3 pt-2 text-[11px] font-semibold text-gray-500 uppercase">{L('Municípios', 'Municipalities')}</p>}
                  {munMatches.map((x) => <button key={x.codigo} className="w-full text-left px-3 py-2 hover:bg-primary-50" onClick={() => { setSel(x.codigo); setQ(''); }} data-testid={`d3-opt-${x.codigo}`}>{x.nome} <span className="text-gray-500 text-xs">· {x.macro}</span></button>)}
                  {(geo.loading || geo.items.length > 0 || geo.msg) && <p className="px-3 pt-2 text-[11px] font-semibold text-gray-500 uppercase">{L('Endereços em MG', 'Addresses in MG')}</p>}
                  {geo.loading && <p className="px-3 py-2 text-xs text-gray-500">{L('Buscando endereços…', 'Searching addresses…')}</p>}
                  {geo.items.map((it, i) => <button key={i} className="w-full text-left px-3 py-2 hover:bg-primary-50 text-xs" onClick={() => pickAddr(it)} data-testid={`d3-addr-${i}`}>📍 {it.label}</button>)}
                  {geo.msg && !geo.loading && <p className="px-3 py-2 text-xs text-amber-800 bg-amber-50" data-testid="d3-geo-msg">{geo.msg}</p>}
                </div>
              )}
            </div>
            {addr && (
              <section className="border rounded-lg p-2 bg-rose-50 text-xs space-y-1" data-testid="d3-addr-card">
                <div className="flex justify-between gap-2"><b>📍 {addr.label}</b><button aria-label={L('Remover pin', 'Remove pin')} onClick={() => { setAddr(null); ds.current.pin.entities.removeAll(); }}>×</button></div>
                <p>{L('Município', 'Municipality')}: <b data-testid="d3-addr-mun">{addr.mun ?? '—'}</b> · {L('suscetibilidade ao acúmulo de água', 'water-accumulation susceptibility')}: <b data-testid="d3-addr-cls" style={{ color: addr.cls >= 4 ? '#c2410c' : undefined }}>{addr.cls ? (en ? CLS_EN : CLS_PT)[addr.cls - 1] : '—'}</b></p>
                {addr.munCode && addr.munCode !== sel && <button className="btn-3d" onClick={() => setSel(addr.munCode)}>{L('Abrir o município', 'Open municipality')}</button>}
                <p className="text-[10px] text-gray-500">{addr.src === 'ion' ? L('Geocodificação: Cesium ion / Microsoft Bing.', 'Geocoding: Cesium ion / Microsoft Bing.') : '© OpenStreetMap contributors (Nominatim).'}</p>
              </section>
            )}

            <section className="space-y-1" data-testid="d3-legend">
              <h2 className="font-semibold">{L('Suscetibilidade ao acúmulo de água', 'Water-accumulation susceptibility')}</h2>
              <div className="flex rounded overflow-hidden">{SUSC_HEX.map((c, i) => <div key={c} className="flex-1 h-3" style={{ background: c }} title={(en ? CLS_EN : CLS_PT)[i]} />)}</div>
              <div className="flex justify-between text-[11px] text-gray-600"><span>{L('muito baixa', 'very low')}</span><span>{L('muito alta', 'very high')}</span></div>
              <label className="flex items-center gap-2 text-xs">{L('Opacidade', 'Opacity')}<input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(+e.target.value)} className="flex-1" data-testid="d3-opacity" /></label>
              <p className="text-[11px] text-gray-600 flex items-center gap-1"><i className="inline-block w-3 h-3" style={{ background: '#ea580c' }} />{L('Laranja sobre as construções 3D: zona de suscetibilidade alta ou muito alta.', 'Orange over 3D buildings: high or very high susceptibility zone.')}</p>
              <p className="text-[11px] text-gray-600 bg-amber-50 border border-amber-200 rounded p-1.5">{L('Hipótese: terreno plano, em baixada, perto de rios/lagos e construído tende a reter água e recipientes. Não é caso de dengue observado; serve para orientar vistoria.', 'Hypothesis: flat, low-lying, built-up land near rivers/lakes tends to retain water and containers. It is not observed dengue; it is meant to guide inspections.')}</p>
            </section>

            {m && (
              <section className="border-t pt-2 space-y-1" data-testid="d3-mun">
                <div className="flex justify-between items-start gap-2">
                  <div><h2 className="font-bold text-base">{m.nome}</h2><p className="text-xs text-gray-500">{m.macro} · {m.regiao} · {fmt.format(m.pop)} {L('hab.', 'inhab.')}</p></div>
                  <button onClick={() => { stopMotion(); setSel(null); setStops(null); ['mun', 'osm', 'cnes', 'alta', 'tour'].forEach((k) => ds.current[k].entities.removeAll()); }} aria-label={L('Fechar', 'Close')} className="px-2">×</button>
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
                    </dl>
                  </>
                ) : <p className="text-xs text-gray-500">…</p>}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button onClick={toggleOrbit} className="btn-3d" data-testid="d3-orbit">{orbiting ? L('⏸ Pausar sobrevoo', '⏸ Pause flyover') : L('▶ Sobrevoar município', '▶ Fly around municipality')}</button>
                  <button onClick={profileByCode} className="btn-3d" data-testid="d3-autoprofile">{L('Perfil leste–oeste', 'East–west profile')}</button>
                  <button onClick={() => flyToMun(sel!)} className="btn-3d">{L('Recentrar', 'Recentre')}</button>
                </div>
              </section>
            )}

            <section className="border-t pt-2 space-y-1.5" data-testid="d3-tour-section">
              <h2 className="font-semibold">{L('💧 Tour da água do município', '💧 Municipality water tour')}</h2>
              {!sel && <p className="text-xs text-gray-600">{L('Escolha um dos 853 municípios na busca acima para gerar o tour: rios e córregos, lagos e represas, trechos urbanos à beira d’água e as maiores manchas de suscetibilidade alta.', 'Pick any of the 853 municipalities in the search above to generate the tour: rivers and streams, lakes and reservoirs, urban stretches beside water and the largest high-susceptibility patches.')}</p>}
              {sel && stops === null && <p className="text-xs text-gray-500">{L('Carregando paradas…', 'Loading stops…')}</p>}
              {sel && stops && stops.length === 0 && <p className="text-xs text-gray-600">{L('Este município quase não tem água mapeada no OpenStreetMap/WorldCover. Use o sobrevoo simples acima.', 'This municipality has almost no mapped water in OpenStreetMap/WorldCover. Use the simple flyover above.')}</p>}
              {sel && stops && stops.length > 0 && (
                <>
                  <ol className="text-xs space-y-0.5" data-testid="d3-stops">
                    {stops.map((s, i) => (
                      <li key={i}><button className={`text-left w-full rounded px-1.5 py-0.5 hover:bg-primary-50 ${tourOn && i === tourIdx ? 'bg-sky-100 font-semibold' : ''}`} onClick={() => playTour(i)}>{i + 1}. {stopTitle(s)}</button></li>
                    ))}
                  </ol>
                  <div className="flex flex-wrap gap-1.5">
                    {!tourOn ? <button onClick={() => playTour(0)} className="btn-3d" data-testid="d3-tour">{L('▶ Iniciar tour', '▶ Start tour')} ({stops.length})</button> : (
                      <>
                        <button onClick={tourToggle} className="btn-3d" data-testid="d3-tour-pause">{tourPaused ? L('▶ Continuar', '▶ Resume') : L('⏸ Pausar', '⏸ Pause')}</button>
                        <button onClick={() => (tourIdx + 1 < stops.length ? playTour(tourIdx + 1) : stopMotion())} className="btn-3d" data-testid="d3-tour-next">{L('⏭ Próxima', '⏭ Next')}</button>
                        <button onClick={stopMotion} className="btn-3d" data-testid="d3-tour-stop">{L('⏹ Parar', '⏹ Stop')}</button>
                      </>
                    )}
                  </div>
                  {cur && (
                    <div className="text-xs bg-sky-50 border border-sky-200 rounded p-2 space-y-1" data-testid="d3-stop-info">
                      <p className="font-semibold">{tourIdx + 1}. {stopTitle(cur)}</p>
                      <p>{L('Suscetibilidade alta/muito alta no entorno (~1,5 km)', 'High/very high susceptibility nearby (~1.5 km)')}: <b>{fmt.format(cur.hi)}%</b> · {L('declividade média', 'mean slope')} <b>{fmt.format(cur.s)}°</b> · {L('altitude', 'elevation')} <b>{cur.z} m</b>{cur.len ? <> · {L('trecho', 'stretch')} {fmt.format(cur.len)} km</> : null}{cur.a ? <> · {fmt.format(cur.a)} km²</> : null}</p>
                      {cur.p.length >= 2 && <button className="btn-3d" onClick={() => stopProfileAlong(cur)} data-testid="d3-stop-profile">{L('📈 Perfil de elevação ao longo do trecho', '📈 Elevation profile along the stretch')}</button>}
                    </div>
                  )}
                  <p className="text-[11px] text-gray-600" data-testid="d3-tour-hide-note">{L('Os pontos (CNES, pontos de risco OSM, pin de endereço e números das paradas) ficam ocultos durante o sobrevoo e voltam quando ele para.', 'Points (CNES, OSM risk points, address pin and stop numbers) are hidden during the flyover and return when it stops.')}</p>
                  <p className="text-[11px] text-gray-500">{L('Paradas geradas de OSM (cursos d’água), ESA WorldCover (lagos) e da suscetibilidade; rio abaixo, na ordem do OSM.', 'Stops come from OSM waterways, ESA WorldCover (lakes) and the susceptibility layer; downstream, in OSM order.')}</p>
                </>
              )}
            </section>

            <section className="border-t pt-2 space-y-1.5">
              <h2 className="font-semibold">{L('Ferramentas 3D', '3D tools')}</h2>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => { stopMotion(); setProfile(null); setProfMode((x) => !x); }} className={`btn-3d ${profMode ? 'ring-2 ring-primary-500' : ''}`} data-testid="d3-profile">{profMode ? L('Cancelar perfil', 'Cancel profile') : L('📈 Perfil topográfico (2 cliques)', '📈 Topographic profile (2 clicks)')}</button>
              </div>
              {profMsg && <p className="text-xs bg-primary-50 border border-primary-100 rounded p-1.5" data-testid="d3-prof-msg">{profMsg}</p>}
              <label className="flex items-center gap-2 text-xs">{L('Exagero vertical', 'Vertical exaggeration')} <b>{exag.toFixed(1)}×</b><input type="range" min={1} max={5} step={0.5} value={exag} onChange={(e) => setExag(+e.target.value)} className="flex-1" data-testid="d3-exag" /></label>
              <label className="flex items-center gap-2 text-xs">{L('Sol (hora local)', 'Sun (local time)')} <b>{String(Math.floor(hour)).padStart(2, '0')}:{hour % 1 ? '30' : '00'}</b><input type="range" min={5.5} max={18.5} step={0.5} value={hour} onChange={(e) => setHour(+e.target.value)} className="flex-1" data-testid="d3-sun" /></label>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                <label className="flex items-center gap-1"><input type="checkbox" checked={shadows} onChange={(e) => setShadows(e.target.checked)} />{L('Sombras', 'Shadows')}</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={showPts} onChange={(e) => setShowPts(e.target.checked)} />{L('Pontos OSM + CNES', 'OSM + CNES points')}</label>
              </div>
              <div className="text-xs space-y-1" data-testid="d3-b3d">
                <p className="font-medium">{L('Construções 3D (Cesium)', '3D buildings (Cesium)')}</p>
                <div className="flex flex-wrap gap-1" role="group">
                  {([['google', L('Google fotorrealista', 'Google photorealistic')], ['osm', 'Cesium OSM Buildings'], ['none', L('Nenhuma', 'None')]] as const).map(([k, lbl]) => (
                    <button key={k} onClick={() => { setB3d(k); setB3dNote(null); }} disabled={ionOk === false && k !== 'none'} className={`px-2 py-1 rounded border ${b3d === k ? 'bg-primary-100 border-primary-300' : ''} disabled:opacity-40`} data-testid={`d3-b3d-${k}`}>{lbl}</button>
                  ))}
                </div>
                {sel && (b3d === 'google' && !covered(sel) ? <p className="text-[11px] text-amber-800">{L('Sem cobertura detalhada do Google neste município: usando o Cesium OSM Buildings.', 'No detailed Google coverage in this municipality: using Cesium OSM Buildings.')}</p> : mode === 'google' ? <p className="text-[11px] text-gray-600" data-testid="d3-google-note">{L('Google 3D ativo: o relevo do globo fica oculto e só as zonas altas (laranja) aparecem sobre as construções.', 'Google 3D on: the globe terrain is hidden and only high zones (orange) show over buildings.')}</p> : null)}
                {!sel && b3d === 'google' && <p className="text-[11px] text-gray-600">{L('O Google 3D liga sozinho ao escolher um município com cobertura.', 'Google 3D turns on by itself when you pick a covered municipality.')}</p>}
                {b3dNote && <p className="text-[11px] text-amber-800">{b3dNote}</p>}
                {ionOk === false && <p className="text-[11px] text-amber-800">{L('Modo sem token: relevo e mapa base abertos; sem Google 3D, OSM Buildings nem Bing.', 'No-token mode: open terrain and basemap; no Google 3D, OSM Buildings or Bing.')}</p>}
              </div>
              <div className="flex flex-wrap gap-1 text-xs" role="group" aria-label={L('Mapa base', 'Basemap')}>
                {(['ruas', 'satelite', ...(ionOk ? ['bing'] : [])] as ('ruas' | 'satelite' | 'bing')[]).map((b) => <button key={b} onClick={() => setBase(b)} className={`px-2 py-1 rounded border ${base === b ? 'bg-primary-100 border-primary-300' : ''}`} data-testid={`d3-base-${b}`}>{b === 'ruas' ? L('Ruas (Esri)', 'Streets (Esri)') : b === 'satelite' ? L('Satélite (Esri)', 'Satellite (Esri)') : L('Bing aéreo + rótulos', 'Bing aerial + labels')}</button>)}
              </div>
              <p className="text-[11px] text-gray-500" data-testid="d3-terrain-src">{L('Relevo', 'Terrain')}: {terrainSrc === 'ion' ? 'Cesium World Terrain (ion, água + normais)' : terrainSrc === 'fallback' ? L('Terrain Tiles (reserva sem token)', 'Terrain Tiles (token-free fallback)') : '…'}</p>
              {showPts && sel && <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-gray-700">{OSM_CATS.map((k) => <span key={k} className="flex items-center gap-1"><i className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: (OSM_COLORS as any)[k] }} />{(en ? OSM_EN : OSM_PT)[k]}</span>)}<span className="flex items-center gap-1"><i className="inline-block w-2.5 h-2.5 rounded-full bg-green-600" />CNES</span></div>}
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
              <p>{L('Dados', 'Data')}: Copernicus DEM GLO-90 (ESA/Airbus), Cesium World Terrain e Cesium OSM Buildings (Cesium ion), Google Photorealistic 3D Tiles (© Google, via Cesium ion), Bing Maps (© Microsoft), ESA WorldCover 2021, GHSL BUILT-S 2020 (JRC), OpenStreetMap (ODbL), CNES/DATASUS, IBGE 2024. {L('Mapa base', 'Basemap')}: Esri / Bing. <a href={how} className="underline text-primary-700">{L('Como calculamos', 'How we calculate')}</a></p>
              <p>CesiumJS (Apache 2.0). {mode === 'google' && <b>Google Maps Platform — Photorealistic 3D Tiles © Google.</b>}</p>
            </footer>
          </aside>
        )}
      </div>
    </div>
  );
}
