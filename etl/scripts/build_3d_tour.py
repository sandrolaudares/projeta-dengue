"""Dengue 3D: paradas do "Tour da água" por município e polígonos de suscetibilidade alta (para o desenho
sobre os modelos 3D do Cesium).

Para cada um dos 853 municípios de MG (todas as entradas em ./etl/scripts/build_3d_susc.py e build_3d_osm.py):
  * public/data/3d/tour/<ibge6>.json — de 4 a 8 paradas ordenadas por um caminho curto:
      rio    trecho de um rio/córrego do OSM (o mais longo do município; ordem do OSM = rio abaixo)
      urbano trecho de rio/córrego com mais área construída (GHSL) a menos de ~300 m
      lago   lago/represa (ESA WorldCover classe 80, mancha compacta ≥ 0,2 km²; nome do OSM se houver perto)
      foco   maior mancha contínua de suscetibilidade alta/muito alta (plano, baixada, perto d'água)
    cada parada: k, n (nome ou null), c (centro), p (caminho [lon,lat…], 1 a 6 pontos), b (rumo do caminho em
    graus, ou null), hi (% de suscetibilidade alta/muito alta num raio de ~1,5 km), z (altitude, m), s (declividade
    média, °), len (km do trecho) ou a (km² do lago);
  * public/data/3d/alta/<ibge6>.json — polígonos (anéis planos lon,lat) das classes 4–5 recortados ao município.

Uso: python etl/scripts/build_3d_tour.py   (precisa de /workspace/dengue3d-etl: dem/, waterways*.npy, water_names.json,
susc_class_mg.tif; e /workspace/usosolo-etl: ghsl_built2020_mg.tif, wc/)
"""
from __future__ import annotations

import glob
import json
import math
import os
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
import shapely
from rasterio.enums import Resampling
from rasterio.features import rasterize, shapes
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, shape
from shapely.ops import linemerge, transform
from shapely import wkb as swkb

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_3d_susc as S  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "data" / "3d"
WORK, USO, MALHA = S.WORK, S.USO, S.MALHA
RES, W0, N0, H, WD = S.RES, S.W, S.N, S.H, S.WD


def log(*a):
    print(*a, flush=True)


def wc_water():
    m = np.zeros((H, WD), bool)
    for f in sorted(glob.glob(str(USO / "wc" / "*.tif"))):
        with rasterio.open(f) as r:
            b = r.bounds
            c0 = round((b.left - W0) / RES); r0 = round((N0 - b.top) / RES)
            nh = round((b.top - b.bottom) / RES); nw = round((b.right - b.left) / RES)
            a = r.read(1, out_shape=(nh, nw), resampling=Resampling.nearest) == 80
            rr0, cc0 = max(r0, 0), max(c0, 0); rr1, cc1 = min(r0 + nh, H), min(c0 + nw, WD)
            if rr1 > rr0 and cc1 > cc0:
                m[rr0:rr1, cc0:cc1] |= a[rr0 - r0:rr1 - r0, cc0 - c0:cc1 - c0]
    return m


def bearing(a, b):
    kx = math.cos(math.radians((a[1] + b[1]) / 2))
    return (math.degrees(math.atan2((b[0] - a[0]) * kx, b[1] - a[1])) + 360) % 360


def main():
    (OUT / "tour").mkdir(parents=True, exist_ok=True)
    (OUT / "alta").mkdir(parents=True, exist_ok=True)
    with rasterio.open(WORK / "susc_class_mg.tif") as r:
        cls = r.read(1)
    with rasterio.open(USO / "ghsl_built2020_mg.tif") as r:
        built = r.read(1)
    z = S.dem()
    sl = np.minimum(S.slope_deg(z) * 2, 250).astype(np.uint8)
    zi = np.where(np.isnan(z), -32768, np.round(z)).astype(np.int16)
    del z
    wc = wc_water()
    log("rasters ok")
    lines = [swkb.loads(g) for g in np.load(WORK / "waterways.npy", allow_pickle=True)]
    kinds = json.loads((WORK / "waterways_kind.json").read_text())
    names = json.loads((WORK / "waterways_name.json").read_text(encoding="utf-8"))
    tree = shapely.STRtree(lines)
    wn = json.loads((WORK / "water_names.json").read_text(encoding="utf-8"))
    wn_xy = np.array([[p[0] * 105000, p[1] * 110540] for p in wn]) if wn else np.zeros((0, 2))
    wn_tree = cKDTree(wn_xy) if len(wn) else None
    gdf = gpd.read_file(MALHA).to_crs(4326)
    gdf["code6"] = gdf["CD_MUN"].astype(str).str[:6]
    muns = {str(m["codigo"])[:6]: m for m in json.loads((ROOT / "public/data/municipios.json").read_text(encoding="utf-8"))}
    stats = json.loads((OUT / "stats.json").read_text())
    tot = {"rio": 0, "urbano": 0, "lago": 0, "foco": 0}
    nst = []
    sz_alta = 0
    for n_i, (code, geom) in enumerate(zip(gdf["code6"], gdf.geometry)):
        x0, y0, x1, y1 = geom.bounds
        c0 = max(0, int((x0 - W0) / RES) - 2); c1 = min(WD, int((x1 - W0) / RES) + 3)
        r0 = max(0, int((N0 - y1) / RES) - 2); r1 = min(H, int((N0 - y0) / RES) + 3)
        tr = rasterio.transform.from_origin(W0 + c0 * RES, N0 - r0 * RES, RES, RES)
        shp = (r1 - r0, c1 - c0)
        inside = rasterize([(geom, 1)], out_shape=shp, transform=tr, dtype="uint8", all_touched=False).astype(bool)
        cw = cls[r0:r1, c0:c1]; bw = built[r0:r1, c0:c1]; zw = zi[r0:r1, c0:c1]; sw = sl[r0:r1, c0:c1]; ww = wc[r0:r1, c0:c1]
        hi = (cw >= 4) & inside
        # ---- polígonos de suscetibilidade alta
        polys = []
        if hi.any():
            for g, v in shapes(hi.astype("uint8"), mask=hi, transform=tr, connectivity=4):
                p = shape(g).simplify(0.0005)
                if p.is_empty or p.area < 2 * RES * RES:
                    continue
                for q in (p.geoms if p.geom_type == "MultiPolygon" else [p]):
                    if q.area < 2 * RES * RES:
                        continue
                    rings = [q.exterior] + list(q.interiors)
                    polys.append([[round(v_, 4) for xy in rg.coords for v_ in xy] for rg in rings])
        txt = json.dumps({"p": polys}, separators=(",", ":"))
        (OUT / "alta" / f"{code}.json").write_text(txt); sz_alta += len(txt)
        # ---- tour
        lat0 = (y0 + y1) / 2; kx = 111320 * math.cos(math.radians(lat0)); ky = 110540
        to_m = lambda x, y, z=None: (x * kx, y * ky)
        to_deg = lambda x, y, z=None: (x / kx, y / ky)
        center = (muns[code]["lon"], muns[code]["lat"]) if code in muns else ((x0 + x1) / 2, (y0 + y1) / 2)
        bd = ndimage.maximum_filter((bw >= 5), size=7)
        px = lambda lon, lat: (min(shp[0] - 1, max(0, int((N0 - lat) / RES) - r0)), min(shp[1] - 1, max(0, int((lon - W0) / RES) - c0)))

        def local(lon, lat, rad=8):
            rr, cc = px(lon, lat)
            a, b_ = max(0, rr - rad), min(shp[0], rr + rad + 1); c_, d_ = max(0, cc - rad), min(shp[1], cc + rad + 1)
            cs = cw[a:b_, c_:d_]; ok = cs > 0
            h = 100 * float((cs[ok] >= 4).mean()) if ok.any() else 0.0
            zs = zw[a:b_, c_:d_]; zs = zs[zs > -32768]
            return h, (float(np.median(zs)) if zs.size else None), float(sw[a:b_, c_:d_].mean() / 2)

        cands = []
        # rios
        cl = [i for i in tree.query(geom) if kinds[i] in ("river", "stream", "canal")]
        groups = {}
        for i in cl:
            seg = lines[i].intersection(geom)
            if seg.is_empty:
                continue
            parts = [seg] if seg.geom_type == "LineString" else [g for g in getattr(seg, "geoms", []) if g.geom_type == "LineString"]
            for part in parts:
                key = names[i] or f"_anon{i}"
                groups.setdefault(key, []).append((part, kinds[i]))
        rivers = []
        for key, parts in groups.items():
            merged = linemerge([p for p, _ in parts])
            segs = [merged] if merged.geom_type == "LineString" else list(merged.geoms)
            best = max(segs, key=lambda s: s.length)
            ml = transform(to_m, best)
            tot_len = sum(transform(to_m, s).length for s in segs)
            if ml.length < 800:
                continue
            kind = parts[0][1]
            rivers.append({"name": None if key.startswith("_anon") else key, "kind": kind, "line": ml, "len": ml.length, "total": tot_len})
        rivers.sort(key=lambda r: -(r["len"] * (1.6 if r["kind"] == "river" else 1.0) * (1.4 if r["name"] else 1.0)))
        urban_best = None
        for ri, rv in enumerate(rivers[:4]):
            ml = rv["line"]; L = ml.length
            ds = np.arange(0, L, 100.0)
            if len(ds) < 3:
                continue
            pts = [ml.interpolate(d) for d in ds]
            ll = [(p.x / kx, p.y / ky) for p in pts]
            ub = np.array([bd[px(*q)] for q in ll], float)
            win = min(len(ds), 20)
            if len(ds) > win:
                sc = np.convolve(ub, np.ones(win) / win, mode="valid")
                st_u = int(np.argmax(sc)); u_score = float(sc[st_u])
            else:
                st_u, u_score = 0, float(ub.mean())
            # trecho "natural": centro do curso
            st_n = max(0, (len(ds) - win) // 2)
            for kind, st_i, score in (("rio", st_n, 0.0), ("urbano", st_u, u_score)):
                if kind == "rio" and ri > 1:
                    continue
                if kind == "urbano" and u_score < 0.35:
                    continue
                seg_ll = ll[st_i:st_i + win]
                idx = np.unique(np.linspace(0, len(seg_ll) - 1, min(5, len(seg_ll))).round().astype(int))
                path = [seg_ll[i] for i in idx]
                m = [local(*q) for q in seg_ll[::4] or seg_ll]
                cands.append({"k": kind, "n": rv["name"], "wk": rv["kind"], "p": path, "c": seg_ll[len(seg_ll) // 2],
                              "hi": float(np.mean([a[0] for a in m])), "z": float(np.median([a[1] for a in m if a[1] is not None] or [0])),
                              "s": float(np.mean([a[2] for a in m])), "len": len(seg_ll) * 0.1, "score": (2 if kind == "rio" and ri == 0 else 1) + score * 2 + (0.5 if rv["name"] else 0)})
        # lagos / represas (WorldCover classe 80, manchas compactas)
        wl = ww & inside
        if wl.any():
            lab, nl = ndimage.label(wl)
            objs = ndimage.find_objects(lab)
            areas = ndimage.sum(wl, lab, range(1, nl + 1))
            for li in np.argsort(-areas)[:3]:
                if areas[li] < 25:
                    continue
                sl_ = objs[li]
                hh = sl_[0].stop - sl_[0].start; wd_ = sl_[1].stop - sl_[1].start
                if min(hh, wd_) < 4:
                    continue
                rr, cc = ndimage.center_of_mass(lab == li + 1)
                lon_, lat_ = W0 + (c0 + cc + 0.5) * RES, N0 - (r0 + rr + 0.5) * RES
                name = None
                if wn_tree is not None:
                    d, j = wn_tree.query([lon_ * 105000, lat_ * 110540])
                    if d < 2500:
                        name = wn[j][2]
                h_, z_, s_ = local(lon_, lat_, 12)
                cands.append({"k": "lago", "n": name, "p": [(lon_, lat_)], "c": (lon_, lat_), "hi": h_, "z": z_ or 0, "s": s_, "a": float(areas[li] * 0.0081), "score": 1.2 + min(1.0, areas[li] / 400)})
        # focos: maiores manchas contínuas de classes 4–5 (com área construída pesando mais)
        if hi.any():
            hd = ndimage.binary_dilation(hi, structure=np.ones((3, 3)), iterations=2)
            lab, nl = ndimage.label(hd)
            if nl:
                sc = ndimage.sum(hi.astype(float) + 2 * (hi & (bw >= 5)), lab, range(1, nl + 1))
                for li in np.argsort(-sc)[:3]:
                    if sc[li] < 8:
                        continue
                    rr, cc = ndimage.center_of_mass(hi & (lab == li + 1))
                    lon_, lat_ = W0 + (c0 + cc + 0.5) * RES, N0 - (r0 + rr + 0.5) * RES
                    h_, z_, s_ = local(lon_, lat_, 10)
                    cands.append({"k": "foco", "n": None, "p": [(lon_, lat_)], "c": (lon_, lat_), "hi": h_, "z": z_ or 0, "s": s_, "score": 0.8 + min(1.0, sc[li] / 300)})
        # seleção: separação ≥ 1,5 km, no máximo 8, com variedade (≤3 rios, ≤2 urbanos, ≤2 lagos, ≤3 focos)
        cands.sort(key=lambda c: -c["score"])
        chosen = []; cnt = {}
        lim = {"rio": 3, "urbano": 2, "lago": 2, "foco": 3}
        for c in cands:
            if len(chosen) >= 8 or cnt.get(c["k"], 0) >= lim[c["k"]]:
                continue
            if any(math.hypot((c["c"][0] - o["c"][0]) * kx, (c["c"][1] - o["c"][1]) * ky) < 1500 for o in chosen):
                continue
            chosen.append(c); cnt[c["k"]] = cnt.get(c["k"], 0) + 1
        # ordem: vizinho mais próximo a partir do centro urbano
        order = []; cur = center; left = chosen[:]
        while left:
            j = min(range(len(left)), key=lambda i: math.hypot((left[i]["c"][0] - cur[0]) * kx, (left[i]["c"][1] - cur[1]) * ky))
            order.append(left.pop(j)); cur = order[-1]["c"]
        stops = []
        for c in order:
            p = [[round(x, 5), round(y, 5)] for x, y in c["p"]]
            b = round(bearing(p[0], p[-1])) if len(p) >= 2 else None
            d = {"k": c["k"], "n": c["n"], "c": [round(c["c"][0], 5), round(c["c"][1], 5)], "p": p, "b": b, "hi": round(c["hi"], 1), "z": round(c["z"]), "s": round(c["s"], 1)}
            if "len" in c: d["len"] = round(c["len"], 1)
            if "a" in c: d["a"] = round(c["a"], 2)
            if "wk" in c: d["wk"] = c["wk"]
            stops.append(d); tot[c["k"]] += 1
        (OUT / "tour" / f"{code}.json").write_text(json.dumps({"stops": stops}, ensure_ascii=False, separators=(",", ":")))
        nst.append(len(stops))
        if n_i % 100 == 0:
            log(n_i, code, len(stops), cnt)
    ns = np.array(nst)
    log("FIM paradas por município: min", ns.min(), "média", ns.mean().round(2), "máx", ns.max(), "sem paradas", int((ns == 0).sum()), "<4:", int((ns < 4).sum()), tot, "alta MB", round(sz_alta / 1e6, 1))


if __name__ == "__main__":
    main()
