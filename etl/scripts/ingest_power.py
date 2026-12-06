"""Clima mensal real via NASA POWER (MERRA-2): temperatura, ponto de orvalho,
umidade, vento, pressão e chuva no centróide. Complementa o ERA5 do Open-Meteo
quando a API limita a taxa. Não inventa valores.
"""
from __future__ import annotations

import logging
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np
import pandas as pd
import requests

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("power")
ROOT = Path(__file__).resolve().parents[2]
PROC = ROOT / "etl" / "data" / "processed"


def one(codigo, lat, lon):
    r = requests.get(
        "https://power.larc.nasa.gov/api/temporal/monthly/point",
        params={
            "parameters": "T2M,T2MDEW,RH2M,WS10M,WD10M,PS,PRECTOTCORR",
            "community": "RE",
            "longitude": lon,
            "latitude": lat,
            "start": "2015",
            "end": "2025",
            "format": "JSON",
        },
        timeout=60,
    )
    r.raise_for_status()
    param = r.json()["properties"]["parameter"]
    rows = []
    keys = list(param["T2M"].keys())
    for k in keys:
        if not str(k).isdigit() or len(str(k)) != 6:
            continue
        ano, mes = int(str(k)[:4]), int(str(k)[4:])
        wd = float(param["WD10M"][k])
        ws = float(param["WS10M"][k])
        if wd < -900 or ws < -900:
            continue
        rad = np.deg2rad(wd)
        rows.append({
            "codigo": codigo, "ano": ano, "mes": mes,
            "temp": float(param["T2M"][k]),
            "dew": float(param["T2MDEW"][k]),
            "rh": float(param["RH2M"][k]),
            "pressure": float(param["PS"][k]),
            "wind": ws,
            "wind_u": float(-ws * np.sin(rad)),
            "wind_v": float(-ws * np.cos(rad)),
            "rain": float(param["PRECTOTCORR"][k]) * 30.0,
            "cold14_days": np.nan,
            "fonte": "nasa_power_merra2",
        })
    return pd.DataFrame(rows)


def main():
    pts = pd.read_csv(PROC / "centroids.csv")
    pts["codigo"] = pts.codigo.astype(str).str[:6]
    outp = PROC / "power_monthly.parquet"
    done = set()
    parts = []
    if outp.exists():
        prev = pd.read_parquet(outp)
        parts.append(prev)
        done = set(prev.codigo.astype(str))
    todo = pts[~pts.codigo.isin(done)]
    log.info("POWER faltam %s", len(todo))
    ok = 0
    batch = []
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(one, rec.codigo, rec.lat, rec.lon): rec.codigo for rec in todo.itertuples()}
        for fut in as_completed(futs):
            cod = futs[fut]
            try:
                batch.append(fut.result())
                ok += 1
                if ok % 40 == 0:
                    log.info("POWER %s/%s", ok, len(todo))
                    parts.append(pd.concat(batch, ignore_index=True))
                    pd.concat(parts, ignore_index=True).to_parquet(outp, index=False)
                    batch = []
            except Exception as e:
                log.warning("falha %s %s", cod, e)
                time.sleep(0.5)
    if batch:
        parts.append(pd.concat(batch, ignore_index=True))
    if not parts:
        raise RuntimeError("NASA POWER sem dados")
    df = pd.concat(parts, ignore_index=True)
    df.to_parquet(outp, index=False)
    log.info("POWER municípios %s linhas %s", df.codigo.nunique(), len(df))


if __name__ == "__main__":
    main()
