"""SINAN dengue for MG residents, 2015-2025. No synthetic fallback.

Probable cases: every notification except discarded (CLASSI_FIN == 5).
Severe: dengue with alarm signs (11) and severe dengue (12).
"""
from __future__ import annotations

import logging
from pathlib import Path

import numpy as np
import pandas as pd
import pysus

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("sinan")

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "etl" / "data" / "raw"
PROC = ROOT / "etl" / "data" / "processed"
PROC.mkdir(parents=True, exist_ok=True)
RAW.mkdir(parents=True, exist_ok=True)

COLS = [
    "SG_UF", "ID_MN_RESI", "CLASSI_FIN", "SEM_NOT", "SEM_PRI",
    "DT_NOTIFIC", "DT_SIN_PRI", "NU_IDADE_N", "SOROTIPO", "NU_ANO",
]


def _age_years(code) -> float:
    s = str(code).strip()
    if not s or s in {"nan", "None", "<NA>"}:
        return np.nan
    s = s.split(".")[0]
    if not s.isdigit() or len(s) < 2:
        return np.nan
    unit, val = s[0], int(s[1:])
    if unit == "4":
        return val
    if unit == "3":
        return val / 12
    if unit in {"1", "2"}:
        return 0
    return np.nan


def _epi_parts(sem) -> tuple[int, int]:
    s = str(sem).split(".")[0]
    if len(s) < 5 or not s.isdigit():
        return (0, 0)
    if len(s) == 5:
        return int(s[:4]), int(s[4:])
    return int(s[:4]), int(s[4:6])


def _find_parquet(year: int) -> Path | None:
    yy = f"{year % 100:02d}"
    candidates = list(Path("/home/ubuntu/pysus").rglob(f"DENGBR{yy}.parquet"))
    local = RAW / f"sinan_dengue_{year}.parquet"
    if local.exists():
        candidates.append(local)
    return candidates[0] if candidates else None


def ensure_year(year: int) -> Path:
    found = _find_parquet(year)
    if found:
        log.info("ano %s já em cache: %s", year, found)
        return found
    log.info("baixando SINAN DENG %s (arquivo nacional; filtro MG em seguida)", year)
    bag = pysus.ftp.sinan(disease="DENG", year=year)
    df = bag.to_dataframe() if hasattr(bag, "to_dataframe") else bag.df
    if not isinstance(df, pd.DataFrame):
        raise RuntimeError(f"SINAN {year} não retornou tabela")
    keep = [c for c in COLS if c in df.columns]
    uf = df["SG_UF"].astype(str).str.replace(r"\.0$", "", regex=True).str.zfill(2)
    mg = df.loc[uf == "31", keep].copy()
    for c in mg.columns:
        if mg[c].dtype == object:
            mg[c] = mg[c].map(lambda v: "" if v is None or (isinstance(v, float) and np.isnan(v)) else str(v))
    out = RAW / f"sinan_mg_{year}.parquet"
    mg.to_parquet(out, index=False)
    log.info("ano %s: %s linhas MG de %s nacionais", year, len(mg), len(df))
    del df
    return out


def process_year(year: int) -> pd.DataFrame:
    path = ensure_year(year)
    # national caches are large; read only needed columns
    import pyarrow.parquet as pq
    available = set(pq.ParquetFile(path).schema.names)
    cols = [c for c in COLS if c in available]
    df = pd.read_parquet(path, columns=cols)
    if "SG_UF" in df.columns:
        uf = df["SG_UF"].astype(str).str.replace(r"\.0$", "", regex=True).str.zfill(2)
        df = df.loc[uf == "31"].copy()
    if df.empty:
        raise RuntimeError(f"SINAN {year}: nenhuma linha de residente de MG")
    classi = df["CLASSI_FIN"].astype(str).str.replace(r"\.0$", "", regex=True).str.strip()
    df = df.loc[~classi.isin(["5"])].copy()
    classi = classi.loc[df.index]
    df["grave"] = classi.isin(["11", "12"]).astype(int)
    df["idade"] = df["NU_IDADE_N"].map(_age_years) if "NU_IDADE_N" in df.columns else np.nan
    df["idade_0_19"] = (df["idade"].notna() & (df["idade"] <= 19)).astype(int)
    sero = df["SOROTIPO"].astype(str).str.replace(r"\.0$", "", regex=True).str.strip() if "SOROTIPO" in df.columns else ""
    df["sorotipo"] = sero.where(sero.isin(list("1234")), "")
    y, w = zip(*df["SEM_PRI"].map(_epi_parts)) if "SEM_PRI" in df.columns else (None, None)
    df["ano_epi"] = y
    df["sem_epi"] = w
    # symptom month from DT_SIN_PRI, fallback notification date
    dt = pd.to_datetime(df["DT_SIN_PRI"], errors="coerce") if "DT_SIN_PRI" in df.columns else pd.Series(pd.NaT, index=df.index)
    if "DT_NOTIFIC" in df.columns:
        dt = dt.fillna(pd.to_datetime(df["DT_NOTIFIC"], errors="coerce"))
    df["ano"] = dt.dt.year
    df["mes"] = dt.dt.month
    df["mun"] = df["ID_MN_RESI"].astype(str).str.replace(r"\.0$", "", regex=True).str[:6]
    df = df.loc[df["mun"].str.startswith("31") & df["ano"].notna() & df["mes"].notna()].copy()
    # reporting delay in weeks (notification epi week minus symptom epi week)
    if "SEM_NOT" in df.columns:
        yn, wn = zip(*df["SEM_NOT"].map(_epi_parts))
        df["atraso_sem"] = (np.array(yn) * 53 + np.array(wn)) - (df["ano_epi"] * 53 + df["sem_epi"])
        df.loc[(df["atraso_sem"] < 0) | (df["atraso_sem"] > 30), "atraso_sem"] = np.nan
    else:
        df["atraso_sem"] = np.nan
    weekly = (
        df.loc[df["sem_epi"].between(1, 53)]
        .groupby(["mun", "ano_epi", "sem_epi"], as_index=False)
        .agg(casos=("mun", "size"), graves=("grave", "sum"), casos_0_19=("idade_0_19", "sum"),
             atraso_mediana=("atraso_sem", "median"))
    )
    weekly["ano_arquivo"] = year
    monthly = (
        df.groupby(["mun", "ano", "mes"], as_index=False)
        .agg(casos=("mun", "size"), graves=("grave", "sum"), casos_0_19=("idade_0_19", "sum"))
    )
    monthly["ano_arquivo"] = year
    sero_counts = (
        df.loc[df["sorotipo"] != ""]
        .groupby(["mun", "sorotipo"], as_index=False)
        .size()
        .rename(columns={"size": "n"})
    )
    sero_counts["ano_arquivo"] = year
    log.info(
        "ano %s MG prováveis=%s municípios=%s graves=%s 0-19=%s sorotipo preenchido=%s",
        year, len(df), df["mun"].nunique(), int(df["grave"].sum()), int(df["idade_0_19"].sum()),
        int((df["sorotipo"] != "").sum()),
    )
    return weekly, monthly, sero_counts, {
        "year": year,
        "rows_probable_mg": int(len(df)),
        "municipalities_with_cases": int(df["mun"].nunique()),
        "severe": int(df["grave"].sum()),
        "age_0_19": int(df["idade_0_19"].sum()),
        "serotyped": int((df["sorotipo"] != "").sum()),
    }


def main(start=2015, end=2026):
    weeks, months, seros, counts = [], [], [], []
    for year in range(start, end + 1):
        try:
            w, m, s, c = process_year(year)
        except Exception as e:
            log.error("FALHA no ano %s: %s", year, e)
            raise
        weeks.append(w)
        months.append(m)
        seros.append(s)
        counts.append(c)
    wdf = pd.concat(weeks, ignore_index=True)
    mdf = pd.concat(months, ignore_index=True)
    # same notification can sit in the file year; sum across file years if duplicated keys
    wdf = wdf.groupby(["mun", "ano_epi", "sem_epi"], as_index=False).agg(
        casos=("casos", "sum"), graves=("graves", "sum"), casos_0_19=("casos_0_19", "sum"),
        atraso_mediana=("atraso_mediana", "median"))
    mdf = mdf.groupby(["mun", "ano", "mes"], as_index=False).agg(
        casos=("casos", "sum"), graves=("graves", "sum"), casos_0_19=("casos_0_19", "sum"))
    sdf = pd.concat(seros, ignore_index=True)
    sdf = sdf.groupby(["mun", "sorotipo"], as_index=False)["n"].sum()
    wdf.to_parquet(PROC / "sinan_weekly.parquet", index=False)
    mdf.to_parquet(PROC / "sinan_monthly.parquet", index=False)
    sdf.to_parquet(PROC / "sinan_serotipo.parquet", index=False)
    pd.DataFrame(counts).to_csv(PROC / "sinan_counts_by_year.csv", index=False)
    log.info("SINAN gravado. semanas=%s meses=%s", len(wdf), len(mdf))
    print(pd.DataFrame(counts).to_string(index=False))
    return pd.DataFrame(counts)


if __name__ == "__main__":
    main()
