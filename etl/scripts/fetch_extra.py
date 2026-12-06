"""Covariáveis extras reais. Se a fonte falha, o arquivo não é criado."""
from __future__ import annotations

import logging
from pathlib import Path

import pandas as pd
import requests

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("extra")
ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "etl" / "data" / "raw"
PROC = ROOT / "etl" / "data" / "processed"
PROC.mkdir(parents=True, exist_ok=True)


def try_income():
    """Rendimento médio do Censo 2022, se a tabela municipal existir no SIDRA."""
    # 7395 é uma tabela candidata de rendimento; se 500/404, tenta 7435.
    for agg, var, clas in [
        (7395, 5934, None),
        (7435, 5934, None),
        (10086, 93, None),
    ]:
        url = f"https://servicodados.ibge.gov.br/api/v3/agregados/{agg}/periodos/2022/variaveis/{var}"
        try:
            r = requests.get(url, params={"localidades": "N6[N3[31]]"}, timeout=40)
            log.info("SIDRA %s %s", agg, r.status_code)
            if r.status_code != 200:
                continue
            data = r.json()
            rows = []
            for varj in data:
                for res in varj.get("resultados", []):
                    for serie in res.get("series", []):
                        val = serie.get("serie", {}).get("2022")
                        if val in (None, "-", "...", ""):
                            continue
                        rows.append({"codigo": str(serie["localidade"]["id"])[:6], "renda": float(val)})
            if len(rows) > 100:
                df = pd.DataFrame(rows).groupby("codigo", as_index=False).renda.mean()
                df.to_parquet(PROC / "renda.parquet", index=False)
                log.info("renda %s municípios tabela %s", df.codigo.nunique(), agg)
                return
        except Exception as e:
            log.warning("renda %s: %s", agg, e)
    log.warning("renda municipal do Censo 2022 não obtida")


def try_snis():
    url = "https://www.gov.br/cidades/pt-br/acesso-a-informacao/acoes-e-programas/saneamento/sinisa/arquivos/SINISA_AGUA_Planilhas_2023_v2.1.1.zip"
    dest = RAW / "sinisa_agua_2023.zip"
    try:
        r = requests.get(url, timeout=60, headers={"User-Agent": "projeta-dengue"})
        log.info("SINISA %s %s", r.status_code, len(r.content))
        if r.status_code == 200 and r.content[:2] == b"PK":
            dest.write_bytes(r.content)
            log.info("SINISA zip salvo")
        else:
            log.warning("SINISA não é um zip direto")
    except Exception as e:
        log.warning("SINISA falhou: %s", e)


def try_ndvi():
    # sem login Earthdata/GEE não há MOD13 municipal público estável conhecido
    log.warning("NDVI MODIS municipal: sem credencial AppEEARS/GEE; não baixado")


if __name__ == "__main__":
    try_income()
    try_snis()
    try_ndvi()
