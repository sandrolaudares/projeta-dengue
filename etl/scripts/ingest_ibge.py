"""IBGE Censo 2022 + malha municipal de MG + regiões de saúde (geobr 2013).

A base territorial DATASUS de jun/2026 (ftp.datasus.gov.br) não completou o
download (conexão encerrada). O recorte de macrorregião/região usado aqui é o
do geobr/IPEA 2013, por junção espacial do centróide. Isso é dado real, mas
não é o desenho atual de 16 macrorregiões da SES-MG.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import requests
from shapely.geometry import shape

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("ibge")

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "etl" / "data" / "raw"
PROC = ROOT / "etl" / "data" / "processed"
PROC.mkdir(parents=True, exist_ok=True)

LOC = "N6[N3[31]]"


def sidra_age(categoria_idade: str) -> pd.DataFrame:
    """População Censo 2022, sexo total, uma faixa etária."""
    url = "https://servicodados.ibge.gov.br/api/v3/agregados/9514/periodos/2022/variaveis/93"
    r = requests.get(url, params={
        "localidades": LOC,
        "classificacao": f"2[6794]|286[113635]|287[{categoria_idade}]",
    }, timeout=120)
    r.raise_for_status()
    rows = []
    for var in r.json():
        for res in var.get("resultados", []):
            for serie in res.get("series", []):
                val = serie.get("serie", {}).get("2022")
                rows.append({
                    "codigo7": str(serie["localidade"]["id"]),
                    "valor": None if val in (None, "-", "...", "") else float(val),
                })
    return pd.DataFrame(rows)


def sidra(agregado: int, variavel: int, classificacao: str | None = None, periodo: str = "2022") -> pd.DataFrame:
    url = f"https://servicodados.ibge.gov.br/api/v3/agregados/{agregado}/periodos/{periodo}/variaveis/{variavel}"
    params = {"localidades": LOC}
    if classificacao:
        params["classificacao"] = classificacao
    r = requests.get(url, params=params, timeout=120)
    r.raise_for_status()
    data = r.json()
    rows = []
    for var in data:
        for res in var.get("resultados", []):
            classes = res.get("classificacoes", [])
            cat = ""
            cat_nome = ""
            if classes:
                cats = classes[0].get("categoria", {})
                if isinstance(cats, dict) and cats:
                    cat = next(iter(cats))
                    cat_nome = cats[cat]
            for serie in res.get("series", []):
                loc = serie["localidade"]
                val = serie.get("serie", {}).get(periodo)
                rows.append({
                    "codigo7": str(loc["id"]),
                    "nome": loc["nome"].replace(" - MG", ""),
                    "categoria": str(cat),
                    "categoria_nome": cat_nome,
                    "valor": None if val in (None, "-", "...", "") else float(str(val).replace(",", ".")),
                })
    return pd.DataFrame(rows)


def fetch_census() -> pd.DataFrame:
    log.info("SIDRA 4714 população, área, densidade")
    pop = sidra(4714, 93)
    area = sidra(4714, 6318)
    den = sidra(4714, 614)
    base = pop.rename(columns={"valor": "populacao"})[["codigo7", "nome", "populacao"]]
    base = base.merge(area[["codigo7", "valor"]].rename(columns={"valor": "area_km2"}), on="codigo7", how="left")
    base = base.merge(den[["codigo7", "valor"]].rename(columns={"valor": "densidade_sidra"}), on="codigo7", how="left")
    base["codigo"] = base["codigo7"].str[:6]

    log.info("SIDRA 9514 grupos de idade (Censo 2022)")
    # categorias de faixa (não idade simples) da classificação 287, sexo total 6794
    age_ids = {
        "0_4": "93070", "5_9": "93084", "10_14": "93085", "15_19": "93086",
        "60_64": "93095", "65_69": "93096", "70_74": "93097", "75_79": "93098",
        "80_84": "93099", "85_89": "93100", "90_94": "93101", "95_99": "60041",
    }
    age_parts = []
    for name, cid in age_ids.items():
        try:
            d = sidra_age(cid)
            d = d.rename(columns={"valor": name})
            age_parts.append(d[["codigo7", name]])
            log.info("idade %s ok", name)
        except Exception as e:
            log.error("idade %s indisponível: %s", name, e)
    for part in age_parts:
        base = base.merge(part, on="codigo7", how="left")
    def _sum(cols):
        have = [c for c in cols if c in base.columns]
        if not have:
            return pd.Series(np.nan, index=base.index)
        return base[have].sum(axis=1, min_count=1)
    base["pop_0_14"] = _sum(["0_4", "5_9", "10_14"])
    base["pop_15_19"] = base["15_19"] if "15_19" in base.columns else np.nan
    base["pop_0_19"] = _sum(["0_4", "5_9", "10_14", "15_19"])
    base["pop_10_14"] = base["10_14"] if "10_14" in base.columns else np.nan
    base["pop_60_mais"] = _sum(["60_64", "65_69", "70_74", "75_79", "80_84", "85_89", "90_94", "95_99"])

    def pct_from(agregado, classificacao, numerador_ids, total_id, col):
        try:
            ids = ",".join([total_id, *numerador_ids])
            d = sidra(agregado, 381, f"{classificacao}[{ids}]")
            tot = d.loc[d.categoria == total_id, ["codigo7", "valor"]].rename(columns={"valor": "_tot"})
            num = d.loc[d.categoria.isin(numerador_ids)].groupby("codigo7", as_index=False)["valor"].sum()
            m = tot.merge(num, on="codigo7", how="left")
            m[col] = np.where(m["_tot"] > 0, 100 * m["valor"] / m["_tot"], np.nan)
            return m[["codigo7", col]]
        except Exception as e:
            log.error("%s indisponível: %s", col, e)
            return pd.DataFrame(columns=["codigo7", col])

    log.info("SIDRA saneamento 6803/6805/6892")
    # água: usa rede geral como forma principal (72144)
    base = base.merge(pct_from(6803, "1821", ["72144"], "72129", "agua_rede_pct"), on="codigo7", how="left")
    # esgoto adequado: rede/pluvial/fossa ligada (46290) + fossa séptica não ligada (72112)
    base = base.merge(pct_from(6805, "11558", ["46290", "72112"], "46292", "esgoto_adequado_pct"), on="codigo7", how="left")
    # lixo coletado (2520)
    base = base.merge(pct_from(6892, "67", ["2520"], "10972", "coleta_lixo_pct"), on="codigo7", how="left")

    # domicílios e tipo (casas x apartamentos) — tenta tabelas do Censo 2022; se falhar, fica sem dado
    for label, fn in [
        ("domicilios", lambda: sidra(6812, 381)),
    ]:
        try:
            d = fn()
            if len(d):
                base = base.merge(d[["codigo7", "valor"]].rename(columns={"valor": label}), on="codigo7", how="left")
                log.info("%s ok %s", label, len(d))
        except Exception as e:
            log.warning("%s sem dado: %s", label, e)

    if "domicilios" in base.columns:
        base["moradores_por_domicilio"] = np.where(base["domicilios"] > 0, base["populacao"] / base["domicilios"], np.nan)
    else:
        base["moradores_por_domicilio"] = np.nan
        base["domicilios"] = np.nan

    base["casas_pct"] = np.nan
    base["apartamentos_pct"] = np.nan
    base["favela_pct"] = np.nan
    base["escolaridade"] = np.nan
    base["renda"] = np.nan
    log.info("municípios no censo: %s", base.codigo7.nunique())
    return base


def load_malha() -> gpd.GeoDataFrame:
    z = RAW / "MG_Municipios_2024.zip"
    if not z.exists():
        raise RuntimeError("Malha IBGE ausente")
    gdf = gpd.read_file(f"zip://{z}")
    log.info("malha colunas %s n=%s", list(gdf.columns), len(gdf))
    # official columns CD_MUN NM_MUN AREA_KM2
    colmap = {}
    for c in gdf.columns:
        cu = c.upper()
        if cu in {"CD_MUN", "CD_MUNICIPIO"}:
            colmap[c] = "codigo7"
        elif cu in {"NM_MUN", "NM_MUNICIPIO"}:
            colmap[c] = "nome_malha"
    gdf = gdf.rename(columns=colmap)
    if "codigo7" not in gdf.columns:
        raise RuntimeError(f"código do município não encontrado na malha: {list(gdf.columns)}")
    gdf["codigo7"] = gdf["codigo7"].astype(str).str[:7]
    gdf = gdf.to_crs(4674)
    # NÃO usar simplify(0.002): isso destruiu a forma de João Monlevade (1.808 → 38 vértices).
    # A geometria publicada vem de etl/scripts/rebuild_malha_2024.py (coverage_simplify).
    # Se este script rodar de novo, preserve a malha; a simplificação oficial está no rebuild.
    gdf["centroid"] = gdf.geometry.representative_point()
    gdf["lat"] = gdf.centroid.y
    gdf["lon"] = gdf.centroid.x
    return gdf


def join_health(gdf: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    reg = gpd.read_file(RAW / "health_region_2013.gpkg")
    mac = gpd.read_file(RAW / "health_macro_2013.gpkg")
    reg = reg[reg.abbrev_state == "MG"].to_crs(gdf.crs)
    mac = mac[mac.abbrev_state == "MG"].to_crs(gdf.crs)
    pts = gdf[["codigo7", "centroid"]].set_geometry("centroid")
    pts = pts.sjoin(reg[["name_health_region", "geometry"]], how="left", predicate="within")
    pts = pts.rename(columns={"name_health_region": "regiao"})
    pts = pts.drop(columns=[c for c in pts.columns if c.startswith("index_")], errors="ignore")
    pts = pts.sjoin(mac[["name_health_macroregion", "geometry"]], how="left", predicate="within")
    pts = pts.rename(columns={"name_health_macroregion": "macro"})
    pts = pts.drop(columns=[c for c in pts.columns if c.startswith("index_")], errors="ignore")
    # one row per municipality
    pts = pts.groupby("codigo7", as_index=False).agg(regiao=("regiao", "first"), macro=("macro", "first"))
    out = gdf.merge(pts, on="codigo7", how="left")
    log.info("sem região: %s sem macro: %s", out.regiao.isna().sum(), out.macro.isna().sum())
    return out


def main():
    census = fetch_census()
    malha = join_health(load_malha())
    malha = malha.merge(census.drop(columns=["nome"], errors="ignore"), on="codigo7", how="left")
    malha["codigo"] = malha["codigo7"].str[:6]
    if "nome" not in malha.columns:
        malha["nome"] = malha["nome_malha"]
    else:
        malha["nome"] = malha["nome"].fillna(malha.get("nome_malha"))
    # density from malha area if SIDRA missing
    malha_m = malha.to_crs(5880)
    malha["area_geom_km2"] = malha_m.geometry.area / 1e6
    malha["densidade"] = malha["densidade_sidra"]
    miss = malha["densidade"].isna() & malha["area_geom_km2"].gt(0)
    malha.loc[miss, "densidade"] = malha.loc[miss, "populacao"] / malha.loc[miss, "area_geom_km2"]
    keep = [c for c in [
        "codigo", "codigo7", "nome", "populacao", "area_km2", "densidade",
        "pop_0_14", "pop_0_19", "pop_10_14", "pop_15_19", "pop_60_mais",
        "agua_rede_pct", "esgoto_adequado_pct", "coleta_lixo_pct",
        "domicilios", "moradores_por_domicilio", "casas_pct", "apartamentos_pct",
        "favela_pct", "escolaridade", "renda", "macro", "regiao", "lat", "lon", "geometry",
    ] if c in malha.columns or c == "geometry"]
    out = malha[keep].copy()
    out.to_parquet(PROC / "municipios_base.parquet", index=False)
    log.info("base %s municípios", len(out))
    # centroids table for climate
    pd.DataFrame({"codigo": out.codigo, "lat": out.lat, "lon": out.lon, "nome": out.nome}).to_csv(
        PROC / "centroids.csv", index=False)
    print("municipios", len(out), "pop", int(out.populacao.sum()), "com regiao", int(out.regiao.notna().sum()))


if __name__ == "__main__":
    main()
