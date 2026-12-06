"""Amostra ERA5 (ARCO, Google Cloud) no centróide: dia 15, 12 UTC.

Não é a média mensal. O arquivo horário público termina em 2022.
Cada mês baixa um chunk global (~2 MB) e lê só os 853 pontos.
"""
from __future__ import annotations

import json
from pathlib import Path

import numcodecs
import numpy as np
import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[2]
PROC = ROOT / "etl" / "data" / "processed"
BASE = "https://storage.googleapis.com/gcp-public-data-arco-era5/ar/1959-2022-full_37-1h-0p25deg-chunk-1.zarr-v2"
T0 = pd.Timestamp("1959-01-01")


def decode(blob: bytes) -> np.ndarray:
    raw = numcodecs.blosc.decompress(blob)
    return np.frombuffer(raw, dtype="<f4").reshape(721, 1440)


def main():
    cen = pd.read_csv(PROC / "centroids.csv")
    cen["codigo"] = cen.codigo.astype(str).str[:6]
    lat_i = np.clip(np.rint((90 - cen.lat.to_numpy()) / 0.25).astype(int), 0, 720)
    lon_i = np.rint((cen.lon.to_numpy() % 360) / 0.25).astype(int) % 1440
    rows = []
    errors = []
    sess = requests.Session()
    for year in range(2015, 2023):
        for month in range(1, 13):
            ts = pd.Timestamp(year=year, month=month, day=15, hour=12)
            idx = int((ts - T0) / pd.Timedelta(hours=1))
            url = f"{BASE}/2m_temperature/{idx}.0.0"
            try:
                r = sess.get(url, timeout=60)
                r.raise_for_status()
                grid = decode(r.content)
                vals = grid[lat_i, lon_i] - 273.15
                for code, v in zip(cen.codigo, vals):
                    rows.append({"codigo": code, "ano": year, "mes": month, "era5_t2m": float(v)})
                print(f"{year}-{month:02d} ok med {np.nanmedian(vals):.1f}", flush=True)
            except Exception as e:
                errors.append(f"{year}-{month:02d}: {type(e).__name__}: {e}")
                print("ERR", errors[-1], flush=True)
    df = pd.DataFrame(rows)
    df.to_parquet(PROC / "era5_t2m_sample.parquet", index=False)
    (PROC / "era5_status.json").write_text(json.dumps({
        "fonte": "ARCO-ERA5 gs://gcp-public-data-arco-era5 (1959-2022-full_37-1h)",
        "metodo": "amostra do dia 15 às 12 UTC no centróide, não a média mensal",
        "linhas": int(len(df)),
        "municipios": int(df.codigo.nunique()) if len(df) else 0,
        "erros": errors,
    }, ensure_ascii=False, indent=2))
    print("salvo", len(df), "erros", len(errors))


if __name__ == "__main__":
    main()
