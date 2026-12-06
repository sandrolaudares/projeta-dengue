"""ERA5 (Open-Meteo archive) mensal no centróide + elevação DEM + ONI.

NDVI MODIS mensal e perda florestal MapBiomas ficam sem dado se a fonte
pública não responder — o script não inventa valor.
"""
from __future__ import annotations

import logging
import math
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np
import pandas as pd
import requests

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("climate")
ROOT = Path(__file__).resolve().parents[2]
PROC = ROOT / "etl" / "data" / "processed"
RAW = ROOT / "etl" / "data" / "raw"

DAILY = ",".join([
    "temperature_2m_mean", "dew_point_2m_mean", "relative_humidity_2m_mean",
    "surface_pressure_mean", "wind_speed_10m_mean", "wind_direction_10m_dominant",
    "precipitation_sum",
])


def one(codigo, lat, lon):
    import time
    time.sleep(1.2)
    r = None
    for attempt in range(4):
        r = requests.get("https://archive-api.open-meteo.com/v1/archive", params={
        "latitude": lat, "longitude": lon,
        "start_date": "2015-01-01", "end_date": "2026-11-30",
        "daily": DAILY, "timezone": "America/Sao_Paulo",
        }, timeout=90)
        if r.status_code == 429:
            time.sleep(8 * (attempt + 1))
            continue
        r.raise_for_status()
        break
    else:
        r.raise_for_status()
    d = r.json()["daily"]
    df = pd.DataFrame(d)
    df["time"] = pd.to_datetime(df["time"])
    df["codigo"] = codigo
    df["ano"] = df["time"].dt.year
    df["mes"] = df["time"].dt.month
    # vento u/v a partir de velocidade e direção meteorológica
    rad = np.deg2rad(df["wind_direction_10m_dominant"].astype(float))
    spd = df["wind_speed_10m_mean"].astype(float)
    df["wind_u"] = -spd * np.sin(rad)
    df["wind_v"] = -spd * np.cos(rad)
    df["cold14"] = (df["temperature_2m_mean"] < 14).astype(int)
    g = df.groupby(["codigo", "ano", "mes"], as_index=False).agg(
        temp=("temperature_2m_mean", "mean"),
        dew=("dew_point_2m_mean", "mean"),
        rh=("relative_humidity_2m_mean", "mean"),
        pressure=("surface_pressure_mean", "mean"),
        wind=("wind_speed_10m_mean", "mean"),
        wind_u=("wind_u", "mean"),
        wind_v=("wind_v", "mean"),
        rain=("precipitation_sum", "sum"),
        cold14_days=("cold14", "sum"),
    )
    elev = r.json().get("elevation")
    return g, elev


def elevations(pts: pd.DataFrame) -> pd.DataFrame:
    """Centróide + 4 cantos do retângulo de ~0,15° para min/mean/max aproximados."""
    rows = []
    coords = []
    for rec in pts.itertuples():
        samples = [
            ("c", rec.lat, rec.lon),
            ("n", rec.lat + 0.12, rec.lon),
            ("s", rec.lat - 0.12, rec.lon),
            ("e", rec.lat, rec.lon + 0.12),
            ("w", rec.lat, rec.lon - 0.12),
        ]
        for kind, la, lo in samples:
            coords.append((rec.codigo, kind, la, lo))
    out = []
    for i in range(0, len(coords), 80):
        chunk = coords[i:i+80]
        r = requests.get("https://api.open-meteo.com/v1/elevation", params={
            "latitude": ",".join(str(c[2]) for c in chunk),
            "longitude": ",".join(str(c[3]) for c in chunk),
        }, timeout=60)
        r.raise_for_status()
        elevs = r.json()["elevation"]
        for (codigo, kind, la, lo), ev in zip(chunk, elevs):
            out.append({"codigo": codigo, "kind": kind, "elev": ev})
        log.info("elevação %s/%s", min(i+80, len(coords)), len(coords))
    e = pd.DataFrame(out)
    g = e.groupby("codigo").agg(elev_min=("elev", "min"), elev_mean=("elev", "mean"), elev_max=("elev", "max"),
                                elev_centroid=("elev", "first")).reset_index()
    # first is not centroid; fix
    cen = e.loc[e.kind == "c", ["codigo", "elev"]].rename(columns={"elev": "elev_centroid"})
    g = g.drop(columns=["elev_centroid"]).merge(cen, on="codigo")
    return g


def main():
    pts = pd.read_csv(PROC / "centroids.csv")
    done_path = PROC / "climate_monthly.parquet"
    done = set()
    parts = []
    elev_cent = {}
    if done_path.exists():
        prev = pd.read_parquet(done_path)
        parts.append(prev)
        done = set(prev.codigo.astype(str))
        log.info("clima já tem %s municípios", len(done))
    todo = pts[~pts.codigo.astype(str).isin(done)]
    log.info("faltam %s municípios", len(todo))

    def work(rec):
        g, elev = one(str(rec.codigo), rec.lat, rec.lon)
        return g, str(rec.codigo), elev

    ok = 0
    with ThreadPoolExecutor(max_workers=2) as ex:
        futs = {ex.submit(work, rec): rec.codigo for rec in todo.itertuples()}
        batch = []
        for fut in as_completed(futs):
            cod = futs[fut]
            try:
                g, codigo, elev = fut.result()
                batch.append(g)
                elev_cent[codigo] = elev
                ok += 1
                if ok % 25 == 0:
                    log.info("clima ok %s/%s", ok, len(todo))
                    if batch:
                        parts.append(pd.concat(batch, ignore_index=True))
                        pd.concat(parts, ignore_index=True).to_parquet(done_path, index=False)
                        batch = []
            except Exception as e:
                log.warning("falha %s: %s", cod, e)
        if batch:
            parts.append(pd.concat(batch, ignore_index=True))
    if not parts:
        raise RuntimeError("Nenhum clima obtido")
    clim = pd.concat(parts, ignore_index=True)
    clim.to_parquet(done_path, index=False)
    log.info("clima linhas %s municípios %s", len(clim), clim.codigo.nunique())

    elev = elevations(pts)
    if elev_cent:
        extra = pd.DataFrame([{"codigo": k, "elev_api": v} for k, v in elev_cent.items()])
        elev = elev.merge(extra, on="codigo", how="left")
    elev.to_parquet(PROC / "elevation.parquet", index=False)

    # ONI NOAA
    oni = pd.read_csv(RAW / "oni.txt", sep=r"\s+")
    oni.to_parquet(PROC / "oni.parquet", index=False)
    log.info("ONI %s", oni.columns.tolist()[:8])


if __name__ == "__main__":
    main()
