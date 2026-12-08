import { bp } from '@/lib/base';
// Utilidades do Dengue 3D: relevo sem token (Terrain Tiles/Terrarium, AWS Open Data), leitura das
// classes de suscetibilidade dos tiles PNG e geometria de Minas Gerais.

export const MG_BBOX = [-51.2, -23.0, -39.7, -14.1] as const; // W S E N
export const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const SUSC_TILES = bp('/data/3d/tiles/{z}/{x}/{y}.png');
export const SUSC_PALETTE: [number, number, number][] = [[237, 248, 177], [199, 233, 180], [65, 182, 196], [34, 94, 168], [8, 29, 88]];
export const SUSC_HEX = SUSC_PALETTE.map(([r, g, b]) => `rgb(${r},${g},${b})`);

export function lonLatToTile(lon: number, lat: number, z: number) {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n;
  return { x, y };
}

const imgCache = new Map<string, Promise<ImageData | null>>();
function loadPixels(url: string): Promise<ImageData | null> {
  let p = imgCache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => (b ? createImageBitmap(b) : null))
      .then((bmp) => {
        if (!bmp) return null;
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(bmp, 0, 0);
        return ctx.getImageData(0, 0, bmp.width, bmp.height);
      })
      .catch(() => null);
    imgCache.set(url, p);
    if (imgCache.size > 600) imgCache.delete(imgCache.keys().next().value as string);
  }
  return p;
}

const tileUrl = (tpl: string, z: number, x: number, y: number) => tpl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

/** Grade de alturas (row-major, norte→sul) para um tile WebMercator, a partir do Terrarium. */
export async function terrariumGrid(x: number, y: number, z: number, size = 65): Promise<Float32Array> {
  const out = new Float32Array(size * size);
  const im = await loadPixels(tileUrl(TERRARIUM, z, x, y));
  if (!im) return out;
  const W = im.width, d = im.data;
  const h = (px: number, py: number) => {
    const i = (py * W + px) * 4;
    return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
  };
  for (let j = 0; j < size; j++) {
    const fy = Math.min(W - 1.001, Math.max(0, (j / (size - 1)) * W - 0.5));
    const y0 = Math.floor(fy), ty = fy - y0;
    for (let i = 0; i < size; i++) {
      const fx = Math.min(W - 1.001, Math.max(0, (i / (size - 1)) * W - 0.5));
      const x0 = Math.floor(fx), tx = fx - x0;
      const v = h(x0, y0) * (1 - tx) * (1 - ty) + h(x0 + 1, y0) * tx * (1 - ty) + h(x0, y0 + 1) * (1 - tx) * ty + h(x0 + 1, y0 + 1) * tx * ty;
      out[j * size + i] = Math.max(-100, v);
    }
  }
  return out;
}

/** Altitude (m) num ponto, do Terrarium no nível z. */
export async function heightAt(lon: number, lat: number, z = 12): Promise<number | null> {
  const t = lonLatToTile(lon, lat, z);
  const tx = Math.floor(t.x), ty = Math.floor(t.y);
  const im = await loadPixels(tileUrl(TERRARIUM, z, tx, ty));
  if (!im) return null;
  const px = Math.min(im.width - 1, Math.floor((t.x - tx) * im.width));
  const py = Math.min(im.height - 1, Math.floor((t.y - ty) * im.height));
  const i = (py * im.width + px) * 4;
  return im.data[i] * 256 + im.data[i + 1] + im.data[i + 2] / 256 - 32768;
}

/** Classe de suscetibilidade (1–5; 0 = fora de MG/sem dado) lida do tile PNG z11. */
export async function suscAt(lon: number, lat: number, z = 11): Promise<number> {
  const t = lonLatToTile(lon, lat, z);
  const tx = Math.floor(t.x), ty = Math.floor(t.y);
  const im = await loadPixels(tileUrl(SUSC_TILES, z, tx, ty));
  if (!im) return 0;
  const px = Math.min(255, Math.floor((t.x - tx) * 256));
  const py = Math.min(255, Math.floor((t.y - ty) * 256));
  const i = (py * im.width + px) * 4;
  if (im.data[i + 3] === 0) return 0;
  let best = 0, bd = Infinity;
  SUSC_PALETTE.forEach(([r, g, b], k) => {
    const dd = (im.data[i] - r) ** 2 + (im.data[i + 1] - g) ** 2 + (im.data[i + 2] - b) ** 2;
    if (dd < bd) { bd = dd; best = k + 1; }
  });
  return best;
}

export function pointInRing(lon: number, lat: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function haversine(a: [number, number], b: [number, number]) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export type ProfilePoint = { d: number; km: number; h: number | null; slope: number | null; cls: number; inMG: boolean; lon: number; lat: number };

export async function buildProfileLine(path: [number, number][], ring: number[][], n = 160): Promise<ProfilePoint[]> {
  const seg: number[] = [0];
  for (let i = 1; i < path.length; i++) seg.push(seg[i - 1] + haversine(path[i - 1], path[i]));
  const total = seg[seg.length - 1];
  const z = total < 4000 ? 13 : 12;
  const at = (d: number): [number, number] => {
    let k = 1;
    while (k < seg.length - 1 && seg[k] < d) k++;
    const f = seg[k] === seg[k - 1] ? 0 : (d - seg[k - 1]) / (seg[k] - seg[k - 1]);
    return [path[k - 1][0] + (path[k][0] - path[k - 1][0]) * f, path[k - 1][1] + (path[k][1] - path[k - 1][1]) * f];
  };
  const pts = Array.from({ length: n + 1 }, (_, i) => { const d = (i / n) * total; const [lon, lat] = at(d); return [lon, lat, d] as const; });
  const res = await Promise.all(pts.map(async ([lon, lat, d]) => {
    const inMG = pointInRing(lon, lat, ring);
    const [h, cls] = await Promise.all([heightAt(lon, lat, z), inMG ? suscAt(lon, lat) : Promise.resolve(0)]);
    return { d, km: Math.round(d / 10) / 100, h: h == null ? null : Math.round(h * 10) / 10, slope: null as number | null, cls, inMG, lon, lat };
  }));
  for (let i = 0; i < res.length; i++) {
    const p = res[Math.max(0, i - 2)], q = res[Math.min(res.length - 1, i + 2)];
    if (p.h != null && q.h != null && q.d > p.d) res[i].slope = Math.round((Math.atan(Math.abs(q.h - p.h) / (q.d - p.d)) * 1800) / Math.PI) / 10;
  }
  return res;
}

export const buildProfile = (a: [number, number], b: [number, number], ring: number[][], n = 160) => buildProfileLine([a, b], ring, n);
