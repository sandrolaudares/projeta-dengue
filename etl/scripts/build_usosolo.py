"""Uso e cobertura do solo e idade da ocupação por município e setor censitário (Dengue-MG).

Gera public/data/usosolo/<ibge6>.json (estatísticas do município e de cada setor), as imagens
public/data/usosolo/<ibge6>_cob.webp (cobertura) e <ibge6>_idade.webp (época da ocupação),
recortadas no município, e public/data/usosolo/meta.json.

Fontes (públicas, sem login):
  * ESA WorldCover 2021 v200, 10 m (s3://esa-worldcover, CC BY 4.0)
      https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_<tile>_Map.tif
  * JRC GHSL GHS-BUILT-S R2023A, 100 m, épocas 1975–2020 (CC BY 4.0)
      https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_S_GLOBE_R2023A/GHS_BUILT_S_E<ano>_GLOBE_R2023A_54009_100/V1-0/tiles/
  * IBGE malha de setores 2022 (MG_setores_CD2022.gpkg) e malha municipal 2024.
Por que não MapBiomas: em 07/12/2026 os GeoTIFFs da Coleção 11 em storage.googleapis.com/mapbiomas-public
retornam 403 para acesso anônimo e as tabelas por município não estão publicadas; o acesso exige
Google Earth Engine ou conta na plataforma. O script aceita trocar a fonte quando houver esse acesso.

Uso: RAW_DIR=/workspace/setores-etl LU_DIR=/workspace/usosolo-etl python etl/scripts/build_usosolo.py
"""
from __future__ import annotations

import glob
import json
import math
import os
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor
from datetime import date
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.merge import merge
from rasterio.transform import from_origin
from rasterio.warp import reproject
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "data" / "usosolo"
RAW = Path(os.environ.get("RAW_DIR", "/workspace/setores-etl"))
LU = Path(os.environ.get("LU_DIR", "/workspace/usosolo-etl"))
MALHA = Path(os.environ.get("MALHA", "/workspace/malha-2024/MG_Municipios_2024.shp"))
ONLY = [c for c in os.environ.get("ONLY", "").split(",") if c]
MAX_PX = 9_000_000          # pixels por município na grade de análise
IMG_MAX = int(os.environ.get("IMG_MAX", "1400"))   # lado maior das imagens
EPOCHS = [1975, 1980, 1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020]
BUILT_THR = 0.20             # célula GHSL "ocupada" com >= 20% de área construída
R0 = 1 / 12000               # resolução WorldCover (graus)
GH_RES = 1 / 1200            # 3" (~90 m) para a pilha GHSL em EPSG:4326
MG_BOUNDS = (-51.2, -23.0, -39.7, -14.1)

# grupos (índice -> chave); WorldCover -> grupo
GROUPS = ["nd", "urb", "arv", "campo", "lav", "agua", "solo"]
GROUP_COLORS = {"urb": (225, 29, 72), "arv": (21, 128, 61), "campo": (250, 204, 21), "lav": (217, 70, 239), "agua": (37, 99, 235), "solo": (168, 162, 158)}
WC2G = np.zeros(256, np.uint8)
for v, g in {10: 2, 95: 2, 20: 3, 30: 3, 100: 3, 40: 4, 50: 1, 80: 5, 90: 5, 60: 6, 70: 6}.items():
    WC2G[v] = g
COLS = ["urb", "arv", "campo", "lav", "agua", "solo", "imp", "ocup", "ano", "p90"]
# época de ocupação (1..10) -> cor; mais antiga = mais escura
AGE_COLORS = [(76, 5, 25), (128, 15, 31), (165, 15, 21), (203, 24, 29), (239, 59, 44), (251, 106, 74), (252, 146, 114), (252, 187, 161), (254, 224, 210), (255, 245, 235)]


def ghsl_stack() -> tuple[Path, Path]:
    """Primeira época ocupada (0 = não ocupada até 2020) e % construída em 2020, em EPSG:4326 sobre MG."""
    first_p, b20_p = LU / "ghsl_first_epoch_mg.tif", LU / "ghsl_built2020_mg.tif"
    if first_p.exists() and b20_p.exists():
        return first_p, b20_p
    w, s, e, n = MG_BOUNDS
    W, H = int(round((e - w) / GH_RES)), int(round((n - s) / GH_RES))
    tr = from_origin(w, n, GH_RES, GH_RES)
    first = np.zeros((H, W), np.uint8)
    b20 = None
    for i, ep in enumerate(EPOCHS, start=1):
        dst = np.zeros((H, W), np.float32)
        for z in sorted(glob.glob(str(LU / "ghsl" / f"GHS_BUILT_S_E{ep}_*.zip"))):
            tif = Path(z).with_suffix(".tif")
            if not tif.exists():
                with zipfile.ZipFile(z) as zf:
                    zf.extract(tif.name, tif.parent)
            with rasterio.open(tif) as src:
                part = np.zeros((H, W), np.float32)
                reproject(rasterio.band(src, 1), part, dst_transform=tr, dst_crs="EPSG:4326", resampling=Resampling.bilinear, src_nodata=src.nodata, dst_nodata=0)
                dst = np.maximum(dst, part)
        frac = dst / 10000.0
        first[(first == 0) & (frac >= BUILT_THR)] = i
        if ep == 2020:
            b20 = np.clip(np.round(frac * 100), 0, 100).astype(np.uint8)
        print("GHSL época", ep, "ocupadas", int((frac >= BUILT_THR).sum()), flush=True)
    prof = dict(driver="GTiff", width=W, height=H, count=1, dtype="uint8", crs="EPSG:4326", transform=tr, compress="deflate", tiled=True)
    with rasterio.open(first_p, "w", **prof) as d:
        d.write(first, 1)
    with rasterio.open(b20_p, "w", **prof) as d:
        d.write(b20, 1)
    return first_p, b20_p


def to_img(rgba: np.ndarray, path: Path) -> int:
    Image.fromarray(rgba, "RGBA").save(path, "WEBP", lossless=True, method=6)
    return path.stat().st_size


def r(x, nd=1):
    return None if x is None or not math.isfinite(x) else round(float(x), nd)


def process(args):
    code6, code7, mun_geom_wkb, setores, wc_files, first_p, b20_p = args
    import shapely
    mun_geom = shapely.from_wkb(mun_geom_wkb)
    w, s, e, n = mun_geom.bounds
    px = ((e - w) / R0) * ((n - s) / R0)
    f = max(1, math.ceil(math.sqrt(px / MAX_PX)))
    res = R0 * f
    bounds = (w - res, s - res, e + res, n + res)
    srcs = [rasterio.open(p) for p in wc_files]
    srcs = [x for x in srcs if not (x.bounds.right < bounds[0] or x.bounds.left > bounds[2] or x.bounds.top < bounds[1] or x.bounds.bottom > bounds[3])]
    wc, tr = merge(srcs, bounds=bounds, res=res, nodata=0, resampling=Resampling.nearest)
    for x in srcs:
        x.close()
    wc = wc[0]
    H, W = wc.shape
    grp = WC2G[wc]
    with rasterio.open(first_p) as fs, rasterio.open(b20_p) as bs:
        fe, _ = merge([fs], bounds=bounds, res=res, nodata=0, resampling=Resampling.nearest)
        b2, _ = merge([bs], bounds=bounds, res=res, nodata=0, resampling=Resampling.nearest)
    fe, b2 = fe[0][:H, :W], b2[0][:H, :W]
    ids = [sid for sid, _ in setores]
    shapes = [(shapely.from_wkb(g), i + 1) for i, (_, g) in enumerate(setores)]
    sid = rasterize(shapes, out_shape=(H, W), transform=tr, fill=0, dtype="int32") if shapes else np.zeros((H, W), np.int32)
    mmask = rasterize([(mun_geom, 1)], out_shape=(H, W), transform=tr, fill=0, dtype="uint8").astype(bool)
    mmask |= sid > 0
    N = len(ids) + 1
    # setores sem pixel (muito pequenos): usa o pixel do ponto representativo
    cnt = np.bincount(sid.ravel(), minlength=N)
    extra = []
    inv = ~tr
    for i in np.where(cnt[1:] == 0)[0]:
        pt = shapes[i][0].representative_point()
        c, rr = inv * (pt.x, pt.y)
        rr, c = int(min(max(rr, 0), H - 1)), int(min(max(c, 0), W - 1))
        extra.append((i + 1, rr, c))
    flat_sid = sid.ravel()
    G = len(GROUPS)
    gc = np.bincount(flat_sid * G + grp.ravel(), minlength=N * G).reshape(N, G)
    imp = np.bincount(flat_sid, weights=b2.ravel().astype(np.float64), minlength=N)
    urban = fe.ravel() > 0
    age_cnt = np.bincount(flat_sid[urban] * 11 + fe.ravel()[urban], minlength=N * 11).reshape(N, 11)
    for i, rr, c in extra:
        gc[i, grp[rr, c]] += 1
        imp[i] += b2[rr, c]
        if fe[rr, c] > 0:
            age_cnt[i, fe[rr, c]] += 1
        cnt[i] += 1

    def stats(gcount, impsum, ages, total):
        valid = gcount[1:].sum()
        o = {k: (r(100 * gcount[j] / valid) if valid else None) for j, k in enumerate(GROUPS) if j > 0}
        o["imp"] = r(impsum / total) if total else None
        na = ages[1:].sum()
        o["ocup"] = r(100 * na / total) if total else None   # % da área ocupada (GHSL 2020)
        if na:
            cum = np.cumsum(ages[1:])
            med = int(np.searchsorted(cum, na / 2.0))
            o["ano"] = EPOCHS[med]
            o["p90"] = r(100 * ages[1:5].sum() / na)          # ocupada até 1990, % da área ocupada hoje
        else:
            o["ano"] = None
            o["p90"] = None
        return o

    rows = {"cols": COLS, "ids": [], "v": []}
    for i, k in enumerate(ids, start=1):
        st = stats(gc[i], imp[i], age_cnt[i], cnt[i])
        rows["ids"].append(k[7:] if k.startswith(code7) else k)
        rows["v"].append([st[c] for c in COLS])
    # município: todos os pixels dentro do limite
    mflat = mmask.ravel()
    mg = np.bincount(grp.ravel()[mflat], minlength=G)
    mimp = float(b2.ravel()[mflat].astype(np.float64).sum())
    mfe = fe.ravel()[mflat]
    mages = np.bincount(mfe, minlength=11)
    mun = stats(mg, mimp, np.concatenate([[0], mages[1:]]), int(mflat.sum()))

    # imagens (recortadas no município)
    step = max(1, math.ceil(max(H, W) / IMG_MAX))
    g2, m2, f2 = grp[::step, ::step], mmask[::step, ::step], fe[::step, ::step]
    h2, w2 = g2.shape
    cob = np.zeros((h2, w2, 4), np.uint8)
    for j, k in enumerate(GROUPS):
        if j == 0:
            continue
        sel = (g2 == j) & m2
        cob[sel, :3] = GROUP_COLORS[k]
        cob[sel, 3] = 255
    ida = np.zeros((h2, w2, 4), np.uint8)
    for j in range(1, 11):
        sel = (f2 == j) & m2
        ida[sel, :3] = AGE_COLORS[j - 1]
        ida[sel, 3] = 255
    # cantos da imagem (topo-esquerdo, ...) em lon/lat
    x0, y0 = tr.c, tr.f
    x1, y1 = x0 + w2 * step * tr.a, y0 + h2 * step * tr.e
    kb_c = to_img(cob, OUT / f"{code6}_cob.webp")
    kb_i = to_img(ida, OUT / f"{code6}_idade.webp")
    doc = {
        "codigo": code6,
        "prefixo": code7,
        "res_m": round(res * 111320 * math.cos(math.radians((s + n) / 2))),
        "img": {"coords": [[r(x0, 6), r(y0, 6)], [r(x1, 6), r(y0, 6)], [r(x1, 6), r(y1, 6)], [r(x0, 6), r(y1, 6)]], "px": [w2, h2], "res_m": round(res * step * 111320 * math.cos(math.radians((s + n) / 2)))},
        "mun": mun,
        "setores": rows,
    }
    txt = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    (OUT / f"{code6}.json").write_text(txt, encoding="utf-8")
    return code6, len(txt), kb_c, kb_i, mun


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    first_p, b20_p = ghsl_stack()
    wc_files = sorted(glob.glob(str(LU / "wc" / "*.tif")))
    print("WorldCover tiles", len(wc_files), flush=True)
    muns = gpd.read_file(MALHA).to_crs(4326)
    muns["code6"] = muns["CD_MUN"].astype(str).str[:6]
    g = gpd.read_file(RAW / "MG_setores_CD2022.gpkg", columns=["CD_SETOR", "CD_MUN"]).to_crs(4326)
    g = g.dissolve(by="CD_SETOR", as_index=False) if g["CD_SETOR"].duplicated().any() else g
    g["code6"] = g["CD_MUN"].astype(str).str[:6]
    by = {c: list(zip(sub["CD_SETOR"], sub.geometry.to_wkb())) for c, sub in g.groupby("code6")}
    jobs = []
    for _, m in muns.iterrows():
        if ONLY and m.code6 not in ONLY:
            continue
        jobs.append((m.code6, str(m.CD_MUN), m.geometry.wkb, by.get(m.code6, []), wc_files, str(first_p), str(b20_p)))
    # maiores primeiro, para equilibrar
    jobs.sort(key=lambda j: -len(j[3]))
    tot_json = tot_c = tot_i = 0
    summary = {}
    with ProcessPoolExecutor(max_workers=int(os.environ.get("WORKERS", "4"))) as ex:
        for k, (code6, nj, kc, ki, mun) in enumerate(ex.map(process, jobs, chunksize=1)):
            tot_json += nj; tot_c += kc; tot_i += ki
            summary[code6] = mun
            if k % 50 == 0:
                print(k, code6, nj, kc, ki, flush=True)
    meta = {
        "gerado_em": date.today().isoformat(),
        "municipios": len(summary),
        "tamanho_mb": {"json": round(tot_json / 1e6, 1), "cob_webp": round(tot_c / 1e6, 1), "idade_webp": round(tot_i / 1e6, 1)},
        "fontes": {
            "cobertura": {"nome": "ESA WorldCover 2021 v200 (10 m)", "ano": 2021, "licenca": "CC BY 4.0", "url": "https://esa-worldcover.org/"},
            "construido": {"nome": "JRC GHSL GHS-BUILT-S R2023A (100 m), épocas 1975–2020", "licenca": "CC BY 4.0", "url": "https://ghsl.jrc.ec.europa.eu/ghs_buS2023.php"},
            "setores": "IBGE, malha de setores censitários 2022",
            "municipios": "IBGE, malha municipal 2024",
        },
        "mapbiomas": "Coleção 11 (1985–2025) não usada: GeoTIFFs públicos no GCS retornam 403 para acesso anônimo em 07/12/2026; requer Google Earth Engine ou conta na plataforma.",
        "grupos": {
            "urb": "Área construída (WorldCover 50)", "arv": "Cobertura arbórea e mangue (10, 95)",
            "campo": "Campo, pastagem e arbustos (20, 30, 100)", "lav": "Lavoura (40)",
            "agua": "Água e áreas úmidas (80, 90)", "solo": "Solo exposto (60, 70)",
        },
        "idade": {"limiar_construido": BUILT_THR, "epocas": EPOCHS,
                   "ano": "época mediana em que as células hoje ocupadas passaram a ter >= 20% de área construída",
                   "p90": "% da área ocupada em 2020 que já estava ocupada em 1990"},
        "imp": "média da fração construída GHSL 2020 na área do setor (proxy de superfície impermeável)",
        "estado": summary,
    }
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("total MB json", tot_json / 1e6, "cob", tot_c / 1e6, "idade", tot_i / 1e6)


if __name__ == "__main__":
    main()
