"""NDVI MODIS (zonal no overview 500 m ×4) e elevação Copernicus DEM 30 m.

Fontes: Microsoft Planetary Computer, sem login. Falhas ficam no log e no JSON.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import planetary_computer as pc
import rasterio
from pystac_client import Client
from rasterio.features import rasterize
from rasterio.windows import Window
from shapely.geometry import box, mapping

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("eo")
ROOT = Path(__file__).resolve().parents[2]
PROC = ROOT / "etl" / "data" / "processed"
STATUS = {}

BBOX = [-51.3, -23.1, -39.7, -14.1]


def municipalities():
    g = gpd.read_parquet(PROC / "municipios_base.parquet")
    g["codigo"] = g.codigo.astype(str).str[:6]
    return g.to_crs(4674)


def fetch_ndvi(gdf: gpd.GeoDataFrame):
    cat = Client.open("https://planetarycomputer.microsoft.com/api/stac/v1", modifier=pc.sign_inplace)
    out_path = PROC / "ndvi_monthly.parquet"
    done = set()
    parts = []
    if out_path.exists():
        prev = pd.read_parquet(out_path)
        parts.append(prev)
        done = set(zip(prev.ano.astype(int), prev.mes.astype(int)))
        log.info("NDVI já tem %s meses", len(done))
    rows = []
    for year in range(2015, 2027):
        for month in range(1, 13):
            if (year, month) in done:
                continue
            if year == 2026 and month > 11:
                break
            start = f"{year}-{month:02d}-01"
            end = f"{year}-{month:02d}-28"
            try:
                items = list(cat.search(collections=["modis-13A1-061"], bbox=BBOX, datetime=f"{start}/{end}", max_items=40).items())
            except Exception as e:
                STATUS["ndvi_search"] = f"{type(e).__name__}: {e}"
                log.warning("busca %s-%s %s", year, month, e)
                continue
            # um composto por tile: o mais próximo do dia 15
            best = {}
            for it in items:
                # id MOD13A1.A2020017.h13v11...
                parts_id = it.id.split(".")
                doy = int(parts_id[1][5:8]) if len(parts_id) > 1 and parts_id[1].startswith("A") else 0
                tile = parts_id[2] if len(parts_id) > 2 else it.id
                dist = abs(doy - ((month - 1) * 30 + 15))
                if tile not in best or dist < best[tile][0]:
                    best[tile] = (dist, it)
            acc = {}  # codigo -> [sum, count]
            for tile, (_, it) in best.items():
                try:
                    href = it.assets["500m_16_days_NDVI"].href
                    with rasterio.open(href) as src:
                        data = src.read(1, out_shape=(src.height // 4, src.width // 4))
                        transform = src.transform * rasterio.Affine.scale(4, 4)
                        bounds = src.bounds
                        tile_box = box(bounds.left, bounds.bottom, bounds.right, bounds.top)
                        sub = gdf[gdf.geometry.intersects(gpd.GeoSeries([tile_box], crs=src.crs).to_crs(gdf.crs).iloc[0])]
                        if sub.empty:
                            # geometries are geographic; reproject tile box
                            tb = gpd.GeoSeries([tile_box], crs=src.crs).to_crs(gdf.crs).iloc[0]
                            sub = gdf[gdf.intersects(tb)]
                        if sub.empty:
                            continue
                        geoms = [(mapping(geom), i + 1) for i, geom in enumerate(sub.to_crs(src.crs).geometry)]
                        zones = rasterize(geoms, out_shape=data.shape, transform=transform, fill=0, dtype="int32")
                        valid = (data > -2000) & (data < 10000) & (zones > 0)
                        z = zones[valid]
                        v = data[valid].astype("float64") * 0.0001
                        if z.size == 0:
                            continue
                        sumv = np.bincount(z, weights=v)
                        cnt = np.bincount(z)
                        codes = sub.codigo.to_numpy()
                        for i, code in enumerate(codes, start=1):
                            if i < len(cnt) and cnt[i] > 0:
                                acc.setdefault(code, [0.0, 0])
                                acc[code][0] += float(sumv[i])
                                acc[code][1] += int(cnt[i])
                except Exception as e:
                    log.warning("tile %s %s-%s %s", tile, year, month, e)
                    STATUS.setdefault("ndvi_tile_errors", []).append(f"{year}-{month} {tile}: {type(e).__name__}: {e}")
            for code, (s, c) in acc.items():
                rows.append({"codigo": code, "ano": year, "mes": month, "ndvi": s / c})
            log.info("NDVI %s-%02d municípios %s", year, month, len(acc))
            if len(rows) > 2000:
                parts.append(pd.DataFrame(rows))
                pd.concat(parts, ignore_index=True).to_parquet(out_path, index=False)
                rows = []
    if rows:
        parts.append(pd.DataFrame(rows))
    if parts:
        df = pd.concat(parts, ignore_index=True)
        df.to_parquet(out_path, index=False)
        log.info("NDVI salvo %s linhas %s mun", len(df), df.codigo.nunique())
        STATUS["ndvi"] = f"ok {df.codigo.nunique()} mun {df.ano.min()}-{df.ano.max()}"
    else:
        STATUS["ndvi"] = "sem linhas"


def fetch_dem(gdf: gpd.GeoDataFrame):
    """Amostra 9 pontos no retângulo de cada município no Copernicus DEM 30 m e resume min/média/máx."""
    import planetary_computer as pc
    from pystac_client import Client
    cat = Client.open("https://planetarycomputer.microsoft.com/api/stac/v1")
    # pontos
    recs = []
    for r in gdf.itertuples():
        minx, miny, maxx, maxy = r.geometry.bounds
        xs = np.linspace(minx, maxx, 3)
        ys = np.linspace(miny, maxy, 3)
        for x in xs:
            for y in ys:
                recs.append((r.codigo, float(y), float(x)))
    pts = pd.DataFrame(recs, columns=["codigo", "lat", "lon"])
    # agrupa por célula de 1 grau
    pts["lat0"] = np.floor(pts.lat).astype(int)
    pts["lon0"] = np.floor(pts.lon).astype(int)
    vals = []
    for (lat0, lon0), sub in pts.groupby(["lat0", "lon0"]):
        # recuo de 0,05°: o tile vizinho encosta no limite e devolve 0
        bbox = [lon0 + 0.05, lat0 + 0.05, lon0 + 0.95, lat0 + 0.95]
        try:
            items = list(cat.search(collections=["cop-dem-glo-30"], bbox=bbox, limit=4).items())
            if not items:
                raise RuntimeError("sem tile")
            cx, cy = lon0 + 0.5, lat0 + 0.5
            chosen = next((it for it in items if it.bbox[0] <= cx <= it.bbox[2] and it.bbox[1] <= cy <= it.bbox[3]), items[0])
            href = pc.sign(chosen.assets["data"].href)
            with rasterio.open(href) as src:
                coords = [(lo, la) for la, lo in zip(sub.lat, sub.lon)]
                sampled = list(src.sample(coords, masked=True))
                bounds = src.bounds
            for code, arr, la, lo in zip(sub.codigo, sampled, sub.lat, sub.lon):
                if not (bounds.left <= lo <= bounds.right and bounds.bottom <= la <= bounds.top):
                    continue
                v = float(arr[0])
                if np.isfinite(v) and v > 1:
                    vals.append({"codigo": code, "elev": v})
            log.info("DEM %s,%s pontos %s", lat0, lon0, len(sub))
        except Exception as e:
            log.warning("DEM %s %s: %s", lat0, lon0, e)
            STATUS.setdefault("dem_errors", []).append(f"{lat0},{lon0}: {type(e).__name__}: {e}")
    if not vals:
        STATUS["dem"] = "sem pontos"
        return
    d = pd.DataFrame(vals)
    g = d.groupby("codigo").elev.agg(elev_min="min", elev_mean="mean", elev_max="max").reset_index()
    g.to_parquet(PROC / "dem.parquet", index=False)
    STATUS["dem"] = f"ok {len(g)} mun"
    log.info("DEM %s", STATUS["dem"])


if __name__ == "__main__":
    import pandas as pd
    gdf = municipalities()
    try:
        fetch_dem(gdf)
    except Exception as e:
        STATUS["dem"] = f"{type(e).__name__}: {e}"
        log.exception("DEM")
    try:
        fetch_ndvi(gdf)
    except Exception as e:
        STATUS["ndvi"] = f"{type(e).__name__}: {e}"
        log.exception("NDVI")
    (PROC / "eo_status.json").write_text(json.dumps(STATUS, ensure_ascii=False, indent=2))
    print(json.dumps(STATUS, ensure_ascii=False, indent=2)[:2000])
