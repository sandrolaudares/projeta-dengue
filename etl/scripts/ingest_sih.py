"""SIH/SUS RD Minas Gerais, CID principal A90/A91, por município de residência e mês."""
from __future__ import annotations

import logging
from pathlib import Path

import pandas as pd
import pysus

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("sih")

ROOT = Path(__file__).resolve().parents[2]
PROC = ROOT / "etl" / "data" / "processed"
PROC.mkdir(parents=True, exist_ok=True)

WANTED = ["DIAG_PRINC", "MUNIC_RES", "VAL_TOT", "DIAS_PERM", "ANO_CMPT", "MES_CMPT", "DT_INTER", "N_AIH"]


def one_month(year: int, month: int) -> pd.DataFrame | None:
    try:
        bag = pysus.ftp.sih(state="MG", year=year, month=month, group="RD")
    except Exception as e:
        log.warning("sem arquivo %s-%02d: %s", year, month, e)
        return None
    df = bag.to_dataframe() if hasattr(bag, "to_dataframe") else getattr(bag, "df", None)
    if not isinstance(df, pd.DataFrame) or df.empty:
        log.warning("vazio %s-%02d", year, month)
        return None
    cols = {c.upper(): c for c in df.columns}
    diag = cols.get("DIAG_PRINC")
    if diag is None:
        log.warning("DIAG_PRINC ausente %s-%02d colunas %s", year, month, list(df.columns)[:12])
        return None
    d = df[df[diag].astype(str).str.upper().str[:3].isin(["A90", "A91"])].copy()
    if d.empty:
        return pd.DataFrame(columns=["mun", "ano", "mes", "internacoes", "dias", "custo"])
    mun_c = cols.get("MUNIC_RES")
    val_c = cols.get("VAL_TOT")
    dias_c = cols.get("DIAS_PERM")
    ano_c = cols.get("ANO_CMPT") or cols.get("ANO_INTERN")
    mes_c = cols.get("MES_CMPT") or cols.get("MES_INTERN")
    out = pd.DataFrame({
        "mun": d[mun_c].astype(str).str.replace(r"\.0$", "", regex=True).str[:6] if mun_c else "",
        "ano": int(year) if ano_c is None else pd.to_numeric(d[ano_c], errors="coerce"),
        "mes": int(month) if mes_c is None else pd.to_numeric(d[mes_c], errors="coerce"),
        "dias": pd.to_numeric(d[dias_c], errors="coerce") if dias_c else pd.NA,
        "custo": pd.to_numeric(d[val_c], errors="coerce") if val_c else pd.NA,
    })
    out = out[out.mun.str.startswith("31")]
    if out.empty:
        return pd.DataFrame(columns=["mun", "ano", "mes", "internacoes", "dias", "custo"])
    g = out.groupby(["mun", "ano", "mes"], as_index=False).agg(
        internacoes=("mun", "size"), dias=("dias", "sum"), custo=("custo", "sum"))
    log.info("%s-%02d internações dengue %s", year, month, int(g.internacoes.sum()))
    return g


def main(start=2015, end=2026):
    parts = []
    counts = []
    for year in range(start, end + 1):
        year_rows = 0
        for month in range(1, 13):
            if year == 2026 and month > 9:
                break
            g = one_month(year, month)
            if g is None:
                counts.append({"year": year, "month": month, "internacoes": None, "status": "sem arquivo"})
                continue
            year_rows += int(g.internacoes.sum()) if len(g) else 0
            counts.append({"year": year, "month": month, "internacoes": int(g.internacoes.sum()) if len(g) else 0, "status": "ok"})
            if len(g):
                parts.append(g)
        log.info("ano %s total internações A90/A91 %s", year, year_rows)
    if not parts:
        raise RuntimeError("Nenhuma internação A90/A91 obtida do SIH. Sem dado.")
    df = pd.concat(parts, ignore_index=True)
    df = df.groupby(["mun", "ano", "mes"], as_index=False).agg(
        internacoes=("internacoes", "sum"), dias=("dias", "sum"), custo=("custo", "sum"))
    df.to_parquet(PROC / "sih_monthly.parquet", index=False)
    pd.DataFrame(counts).to_csv(PROC / "sih_counts_by_month.csv", index=False)
    log.info("SIH meses=%s internações=%s", len(df), int(df.internacoes.sum()))
    print(pd.DataFrame(counts).groupby("year").internacoes.sum())


if __name__ == "__main__":
    main()
