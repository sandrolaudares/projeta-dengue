"""Dengue 3D: suscetibilidade ao acúmulo de água (hipótese de focos), estado inteiro de MG.

Grade: a mesma do GHSL do Uso do solo (EPSG:4326, 1/1200° ≈ 90 m, -51,2 -23,0 -39,7 -14,1).
Entradas
  * Copernicus DEM GLO-90 (ESA/Airbus, AWS Open Data) -> declividade e altura relativa ao fundo
    de vale local (elevação − mínimo numa janela de 17 px ≈ 1,5 km; aproximação do HAND);
  * água: ESA WorldCover 2021 classe 80 + cursos d'água do OpenStreetMap (build_3d_osm.py);
  * GHSL BUILT-S 2020 (% de área construída do pixel).
Índice (0–1) = 0,35·plano + 0,30·baixada + 0,20·perto d'água + 0,15·construído
  plano   = 1 − declividade/8°          (limitado a 0–1)
  baixada = 1 − altura relativa/20 m
  água    = 1 − distância/1000 m
  constr. = construído/30 %
Classes 1–5: cortes em 0,2 / 0,4 / 0,6 / 0,8. É uma hipótese de onde a água pode parar, não caso
observado. Saídas em public/data/3d: tiles/{z}/{x}/{y}.png (z5–z11, paleta), stats.json, tour.json.
"""
from __future__ import annotations

import glob
import json
import math
import os
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.merge import merge
from rasterio.transform import from_origin
from scipy import ndimage
from shapely import wkb as swkb

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / "public" / "data"
OUT = PUB / "3d"
WORK = Path(os.environ.get("WORK", "/workspace/dengue3d-etl"))
USO = Path(os.environ.get("USO", "/workspace/usosolo-etl"))
MALHA = Path(os.environ.get("MALHA", "/workspace/malha-2024/MG_Municipios_2024.shp"))
W, S, E, N = -51.2, -23.0, -39.7, -14.1
RES = 1 / 1200
H, WD = 10680, 13800
T = from_origin(W, N, RES, RES)
ZMIN, ZMAX = 5, 11
PAL = [(0, 0, 0), (237, 248, 177), (199, 233, 180), (65, 182, 196), (34, 94, 168), (8, 29, 88)]
ALPHA = [0, 70, 120, 175, 215, 235]
PX_Y = 110540 * RES  # m por pixel na vertical


def log(*a):
    print(*a, flush=True)


def dem():
    tifs = sorted(glob.glob(str(WORK / "dem" / "*.tif")))
    log("DEM tiles", len(tifs))
    arr, tr = merge(tifs, bounds=(W, S, E, N), res=RES, nodata=-9999, resampling=Resampling.bilinear)
    z = arr[0].astype(np.float32, copy=False); del arr
    assert z.shape == (H, WD), z.shape
    z[z < -500] = np.nan
    return z


def slope_deg(z):
    out = np.zeros_like(z)
    lat = N - (np.arange(H) + 0.5) * RES
    for r0 in range(0, H, 1000):
        a, b = max(0, r0 - 1), min(H, r0 + 1001)
        blk = np.nan_to_num(z[a:b], nan=0.0)
        gy, gx = np.gradient(blk)
        px_x = (111320 * np.cos(np.radians(lat[a:b])) * RES)[:, None]
        s = np.degrees(np.arctan(np.hypot(gx / px_x, gy / PX_Y))).astype(np.float32)
        out[r0:min(H, r0 + 1000)] = s[r0 - a:r0 - a + min(1000, H - r0)]
    return out


def water_mask():
    m = np.zeros((H, WD), bool)
    for f in sorted(glob.glob(str(USO / "wc" / "*.tif"))):
        with rasterio.open(f) as r:
            b = r.bounds
            c0 = round((b.left - W) / RES); r0 = round((N - b.top) / RES)
            nh = round((b.top - b.bottom) / RES); nw = round((b.right - b.left) / RES)
            a = r.read(1, out_shape=(nh, nw), resampling=Resampling.nearest) == 80
            rr0, cc0 = max(r0, 0), max(c0, 0)
            rr1, cc1 = min(r0 + nh, H), min(c0 + nw, WD)
            if rr1 > rr0 and cc1 > cc0:
                m[rr0:rr1, cc0:cc1] |= a[rr0 - r0:rr1 - r0, cc0 - c0:cc1 - c0]
    log("WorldCover água px", int(m.sum()))
    ww = np.load(WORK / "waterways.npy", allow_pickle=True)
    geoms = [swkb.loads(g) for g in ww]
    log("cursos OSM", len(geoms))
    for i in range(0, len(geoms), 200_000):
        r = rasterize(((g, 1) for g in geoms[i:i + 200_000]), out_shape=(H, WD), transform=T, all_touched=True, dtype="uint8")
        m |= r.astype(bool)
    log("água total px", int(m.sum()))
    return m


def water_dist(m, cap=1500.0):
    d = np.full((H, WD), cap, np.float32)
    ov, step = 24, 2048
    px_x = 111320 * math.cos(math.radians(19)) * RES
    for r0 in range(0, H, step):
        for c0 in range(0, WD, step):
            a, b = max(0, r0 - ov), min(H, r0 + step + ov)
            c, e = max(0, c0 - ov), min(WD, c0 + step + ov)
            blk = m[a:b, c:e]
            if not blk.any():
                continue
            dd = ndimage.distance_transform_edt(~blk, sampling=(PX_Y, px_x)).astype(np.float32)
            rr1, cc1 = min(H, r0 + step), min(WD, c0 + step)
            d[r0:rr1, c0:cc1] = np.minimum(dd[r0 - a:rr1 - a, c0 - c:cc1 - c], cap)
    return d


def tiles(cls):
    n_out = 0
    size = 0
    for z in range(ZMIN, ZMAX + 1):
        n = 2 ** z
        x0 = int((W + 180) / 360 * n); x1 = int((E + 180) / 360 * n)
        def ty(lat):
            return int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
        y0, y1 = ty(N), ty(S)
        for x in range(x0, x1 + 1):
            px = (x + (np.arange(256) + 0.5) / 256) / n * 360 - 180
            col = np.floor((px - W) / RES).astype(int)
            okc = (col >= 0) & (col < WD)
            for y in range(y0, y1 + 1):
                py = (y + (np.arange(256) + 0.5) / 256) / n
                lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * py))))
                row = np.floor((N - lat) / RES).astype(int)
                okr = (row >= 0) & (row < H)
                if not okr.any() or not okc.any():
                    continue
                img = np.zeros((256, 256), np.uint8)
                rr = np.clip(row, 0, H - 1); cc = np.clip(col, 0, WD - 1)
                img[:] = cls[rr[:, None], cc[None, :]]
                img[~okr, :] = 0; img[:, ~okc] = 0
                if not img.any():
                    continue
                p = OUT / "tiles" / str(z) / str(x)
                p.mkdir(parents=True, exist_ok=True)
                im = Image.fromarray(img, "P")
                im.putpalette([v for c in PAL for v in c] + [0] * (768 - 3 * len(PAL)))
                f = p / f"{y}.png"
                im.save(f, optimize=True, transparency=bytes(ALPHA))
                n_out += 1; size += f.stat().st_size
        log("z", z, "tiles", n_out, "MB", round(size / 1e6, 1))
    return n_out, size


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    z = dem(); log("DEM ok", np.nanmin(z), np.nanmax(z))
    s = slope_deg(z); log("slope ok")
    zf = np.where(np.isnan(z), np.float32(9999), z)
    rel = zf - ndimage.minimum_filter(zf, size=17)
    del zf
    log("rel ok")
    m = water_mask()
    d = water_dist(m); log("dist ok")
    del m
    with rasterio.open(USO / "ghsl_built2020_mg.tif") as r:
        built = r.read(1)
    score = (0.35 * np.clip(1 - s / 8, 0, 1)).astype(np.float32)
    score += 0.30 * np.clip(1 - rel / 20, 0, 1)
    score += 0.20 * np.clip(1 - d / 1000, 0, 1)
    score += 0.15 * np.clip(built.astype(np.float32) / 30, 0, 1)
    gdf = gpd.read_file(MALHA).to_crs(4326)
    gdf["code6"] = gdf["CD_MUN"].astype(str).str[:6]
    codes = list(gdf["code6"])
    lab = rasterize(((g, i + 1) for i, g in enumerate(gdf.geometry)), out_shape=(H, WD), transform=T, dtype="int16")
    cls = np.ones((H, WD), np.uint8)
    for cut in (0.2, 0.4, 0.6, 0.8):
        cls += (score >= cut)
    del score, rel
    cls[(lab == 0) | np.isnan(z)] = 0
    log("classes", np.bincount(cls.ravel(), minlength=6).tolist())
    with rasterio.open(WORK / "susc_class_mg.tif", "w", driver="GTiff", height=H, width=WD, count=1, dtype="uint8", crs="EPSG:4326", transform=T, compress="deflate") as o:
        o.write(cls, 1)
    # descarrega para disco e relê em memmap (o estado inteiro tem 147 M pixels)
    for nm, arr in (("z", z), ("s", s), ("d", d), ("built", built), ("lab", lab), ("cls", cls)):
        np.save(WORK / f"_{nm}.npy", arr)
    del z, s, d, built, lab, cls
    import gc; gc.collect()
    z, s, d, built, lab, cls = (np.load(WORK / f"_{nm}.npy", mmap_mode="r") for nm in ("z", "s", "d", "built", "lab", "cls"))
    # estatísticas por município (em blocos de linhas, para caber na memória)
    K = len(codes) + 1
    lat = N - (np.arange(H) + 0.5) * RES
    pxa_all = (111320 * np.cos(np.radians(lat)) * RES * PX_Y / 1e6)
    acc = {k: np.zeros(K) for k in ["area", "cnt", "hi", "fw", "bu", "bh", "sl", "z", "c1", "c2", "c3", "c4", "c5"]}
    for r0 in range(0, H, 500):
        r1 = min(H, r0 + 500)
        L = lab[r0:r1].ravel().astype(np.intp)
        cb = cls[r0:r1].ravel(); sb = s[r0:r1].ravel(); db = d[r0:r1].ravel(); bb = built[r0:r1].ravel()
        zb = np.nan_to_num(z[r0:r1], nan=0.0).ravel()
        hi = cb >= 4; bu = bb >= 5
        bc = lambda w: np.bincount(L, weights=w, minlength=K)
        acc["area"] += bc(np.repeat(pxa_all[r0:r1], WD))
        acc["cnt"] += np.bincount(L, minlength=K)
        acc["hi"] += bc(hi); acc["fw"] += bc((sb < 2) & (db <= 500)); acc["bu"] += bc(bu); acc["bh"] += bc(bu & hi)
        acc["sl"] += bc(sb); acc["z"] += bc(zb)
        for k in range(1, 6):
            acc[f"c{k}"] += bc(cb == k)
    area, cnt, c_hi, c_fw, c_bu, c_bh, s_sl, s_z = (acc[k] for k in ["area", "cnt", "hi", "fw", "bu", "bh", "sl", "z"])
    c_cl = [acc[f"c{k}"] for k in range(1, 6)]
    zz = np.nan_to_num(np.asarray(z), nan=0.0)
    lab = np.asarray(lab); cls = np.asarray(cls); built = np.asarray(built)
    hi = cls >= 4; bu = built >= 5
    idx = np.arange(1, K)
    zmin = ndimage.minimum(zz, lab, idx); zmax = ndimage.maximum(zz, lab, idx)
    hot = ndimage.uniform_filter((hi & bu).astype(np.float32) + 0.2 * hi.astype(np.float32), size=11)
    pos = ndimage.maximum_position(hot, lab, idx)
    stats = {}
    for i, code in enumerate(codes, start=1):
        if cnt[i] == 0:
            continue
        r, c = pos[i - 1]
        stats[code] = {
            "a": round(float(area[i]), 1),
            "hi": round(100 * c_hi[i] / cnt[i], 1),
            "cl": [round(100 * cc[i] / cnt[i], 1) for cc in c_cl],
            "fw": round(100 * c_fw[i] / cnt[i], 1),
            "bu": round(100 * c_bu[i] / cnt[i], 2),
            "uh": round(100 * c_bh[i] / c_bu[i], 1) if c_bu[i] else None,
            "s": round(float(s_sl[i] / cnt[i]), 1),
            "z": [round(float(zmin[i - 1])), round(float(s_z[i] / cnt[i])), round(float(zmax[i - 1]))],
            "hs": [round(W + (c + 0.5) * RES, 5), round(N - (r + 0.5) * RES, 5)],
        }
    (OUT / "stats.json").write_text(json.dumps(stats, separators=(",", ":")))
    muns = {m_["codigo"][:6] if isinstance(m_["codigo"], str) else str(m_["codigo"])[:6]: m_ for m_ in json.loads((PUB / "municipios.json").read_text(encoding="utf-8"))}
    best = {}
    for code, st in stats.items():
        mm = muns.get(code)
        if not mm:
            continue
        score_m = c_bh[codes.index(code) + 1]
        mac = mm.get("macro") or "?"
        if mac not in best or score_m > best[mac][0]:
            best[mac] = (score_m, code, mm.get("nome"))
    tour = sorted(({"macro": k, "codigo": v[1], "nome": v[2], "hs": stats[v[1]]["hs"]} for k, v in best.items()), key=lambda t: -stats[t["codigo"]]["hs"][1])
    (OUT / "tour.json").write_text(json.dumps(tour, ensure_ascii=False, separators=(",", ":")))
    log("stats", len(stats), "tour", len(tour))
    del built, hot, hi, bu, zz
    n, size = tiles(cls)
    meta = {"grade": "EPSG:4326 1/1200° (~90 m)", "pesos": {"plano": 0.35, "baixada": 0.30, "agua": 0.20, "construido": 0.15},
            "cortes": [0.2, 0.4, 0.6, 0.8], "tiles": {"zmin": ZMIN, "zmax": ZMAX, "n": n, "mb": round(size / 1e6, 1)},
            "paleta": PAL[1:], "fontes": ["Copernicus DEM GLO-90 (ESA/Airbus, AWS Open Data)", "ESA WorldCover 2021 v200", "OpenStreetMap (ODbL) via Geofabrik 2026-12-06", "GHSL BUILT-S 2020 (JRC)", "IBGE malha municipal 2024"]}
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    log("FIM", meta["tiles"])


if __name__ == "__main__":
    main()
