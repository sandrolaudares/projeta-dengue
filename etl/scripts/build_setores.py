"""Setores censitários (Censo 2022) de MG para o Dengue-MG.

Gera public/data/setores/<ibge6>.json (um GeoJSON por município, carregado sob demanda)
e public/data/setores/meta.json, com:
  - geometria simplificada da malha de setores 2022 (IBGE), preservando fronteiras comuns
    (shapely.coverage_simplify);
  - atributos dos Agregados por Setores do Censo 2022 (população, domicílios, idade,
    abastecimento de água, esgoto, lixo, rendimento do responsável, densidade);
  - índice de vulnerabilidade do setor (z-scores dentro do município, pesos documentados)
    e o peso de desagregação usado no app para distribuir a projeção MUNICIPAL entre os
    setores. Não há casos observados por setor: o SINAN público não tem a localização.

Entradas (baixe para RAW_DIR, padrão /workspace/setores-etl):
  MG_setores_CD2022.gpkg
    https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_de_setores_censitarios__divisoes_intramunicipais/censo_2022/setores/gpkg/UF/MG/MG_setores_CD2022.gpkg
  raw/Agregados_por_setores_basico_BR.csv           (Agregados_por_setores_basico_BR_20260520.zip)
  raw/Agregados_por_setores_demografia_BR.csv       (Agregados_por_setores_demografia_BR.zip)
  raw/Agregados_por_setores_caracteristicas_domicilio2_BR_20250417.csv
  raw/Agregados_por_setores_renda_responsavel_BR.csv (…Rendimento_do_Responsavel/…_20260508_csv.zip)
    https://ftp.ibge.gov.br/Censos/Censo_Demografico_2022/Agregados_por_Setores_Censitarios/Agregados_por_Setor_csv/
    https://ftp.ibge.gov.br/Censos/Censo_Demografico_2022/Agregados_por_Setores_Censitarios_Rendimento_do_Responsavel/

Uso: RAW_DIR=/workspace/setores-etl python etl/scripts/build_setores.py  (requer geopandas, shapely>=2.1)
"""
from __future__ import annotations

import json
import math
import os
from datetime import date
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "data" / "setores"
RAW = Path(os.environ.get("RAW_DIR", "/workspace/setores-etl"))
TOL = float(os.environ.get("SIMPLIFY_TOL", "0.0003"))  # graus (~30 m)

# Pesos do índice (somam 1). Componentes em z-score dentro do município.
WEIGHTS = {"saneamento": 0.40, "renda": 0.30, "densidade": 0.20, "criancas": 0.10}
K = 0.35            # multiplicador de risco relativo = exp(K * índice)
MULT_MIN, MULT_MAX = 0.5, 2.0

FTP = "https://ftp.ibge.gov.br/Censos/Censo_Demografico_2022/"
SOURCES = {
    "malha": "https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_de_setores_censitarios__divisoes_intramunicipais/censo_2022/setores/gpkg/UF/MG/MG_setores_CD2022.gpkg",
    "basico": FTP + "Agregados_por_Setores_Censitarios/Agregados_por_Setor_csv/Agregados_por_setores_basico_BR_20260520.zip",
    "demografia": FTP + "Agregados_por_Setores_Censitarios/Agregados_por_Setor_csv/Agregados_por_setores_demografia_BR.zip",
    "domicilio2": FTP + "Agregados_por_Setores_Censitarios/Agregados_por_Setor_csv/Agregados_por_setores_caracteristicas_domicilio2_BR_20250417.zip",
    "renda": FTP + "Agregados_por_Setores_Censitarios_Rendimento_do_Responsavel/Agregados_por_setores_renda_responsavel_BR_20260508_csv.zip",
}


def read_mg(path: Path, key: str, cols: list[str]) -> pd.DataFrame:
    parts = []
    for ch in pd.read_csv(path, sep=";", dtype=str, usecols=[key] + cols, encoding="latin-1", chunksize=200_000):
        parts.append(ch[ch[key].str.startswith("31")])
    df = pd.concat(parts).rename(columns={key: "CD_SETOR"})
    for c in cols:
        df[c] = pd.to_numeric(df[c].str.replace(",", ".", regex=False), errors="coerce")  # "X" (sigilo) -> NaN
    return df.set_index("CD_SETOR")


def zscore(s: pd.Series) -> pd.Series:
    v = s.astype(float)
    med = v.median()
    v = v.fillna(med if np.isfinite(med) else 0.0)
    sd = v.std(ddof=0)
    if not np.isfinite(sd) or sd < 1e-12:
        return pd.Series(0.0, index=s.index)
    return ((v - v.mean()) / sd).clip(-3, 3)


def r(x, nd):
    if x is None or (isinstance(x, float) and not math.isfinite(x)):
        return None
    return round(float(x), nd)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    raw = RAW / "raw"
    bas = read_mg(raw / "Agregados_por_setores_basico_BR.csv", "CD_SETOR", ["AREA_KM2", "v0001", "v0007"])
    dem = read_mg(raw / "Agregados_por_setores_demografia_BR.csv", "CD_setor", ["V01006", "V01031", "V01032", "V01033"])
    d2_cols = ["V00111", "V00309", "V00310", "V00397", "V00398"]
    dom = read_mg(raw / "Agregados_por_setores_caracteristicas_domicilio2_BR_20250417.csv", "setor", d2_cols)
    ren = read_mg(raw / "Agregados_por_setores_renda_responsavel_BR.csv", "CD_SETOR", ["V06001", "V06004"])

    g = gpd.read_file(RAW / "MG_setores_CD2022.gpkg", columns=["CD_SETOR", "SITUACAO", "CD_MUN", "NM_MUN", "NM_BAIRRO", "NM_SUBDIST", "AREA_KM2"])
    g = g.to_crs(4326)
    # A malha traz alguns setores em mais de um polígono: junta por código.
    dup = int(g["CD_SETOR"].duplicated().sum())
    if dup:
        print("setores com várias partes:", dup)
        attrs = g.drop(columns="geometry").drop_duplicates("CD_SETOR").set_index("CD_SETOR")
        geo = g.dissolve(by="CD_SETOR")[["geometry"]]
        g = gpd.GeoDataFrame(attrs.join(geo), geometry="geometry", crs=4326).reset_index()
    df = g.set_index("CD_SETOR").join(bas[["v0001", "v0007"]]).join(dem).join(dom).join(ren)

    pop = df["v0001"].fillna(0)
    dppo = df["v0007"]
    area = df["AREA_KM2"].where(df["AREA_KM2"] > 0)
    df["pop"] = pop
    df["dens"] = pop / area
    with np.errstate(divide="ignore", invalid="ignore"):
        df["agua_def"] = (1 - df["V00111"] / dppo).clip(0, 1)
        df["esg_def"] = (1 - (df["V00309"] + df["V00310"]) / dppo).clip(0, 1)
        df["lixo_def"] = (1 - (df["V00397"] + df["V00398"]) / dppo).clip(0, 1)
        df["kids"] = ((df["V01031"] + df["V01032"] + df["V01033"]) / df["V01006"]).clip(0, 1)
    df["san_def"] = df[["agua_def", "esg_def", "lixo_def"]].mean(axis=1, skipna=True)
    df["renda"] = df["V06004"]

    meta_mun = {}
    tot_feats = 0
    tot_bytes = 0
    n_missing = {"saneamento": 0, "renda": 0, "criancas": 0}
    for cd7, sub in df.groupby("CD_MUN"):
        code6 = str(cd7)[:6]
        sub = sub.copy()
        inhab = sub["pop"] > 0
        z = pd.DataFrame(index=sub.index)
        h = sub[inhab]
        z.loc[h.index, "saneamento"] = zscore(h["san_def"])
        z.loc[h.index, "renda"] = -zscore(np.log1p(h["renda"]))
        z.loc[h.index, "densidade"] = zscore(np.log1p(h["dens"]))
        z.loc[h.index, "criancas"] = zscore(h["kids"])
        z = z.fillna(0.0)
        n_missing["saneamento"] += int(h["san_def"].isna().sum())
        n_missing["renda"] += int(h["renda"].isna().sum())
        n_missing["criancas"] += int(h["kids"].isna().sum())
        idx = sum(WEIGHTS[k] * z[k] for k in WEIGHTS)
        mult = np.exp(K * idx).clip(MULT_MIN, MULT_MAX)
        raw_w = sub["pop"] * mult
        w = raw_w / raw_w.sum() if raw_w.sum() > 0 else raw_w * 0
        rank = idx[inhab].rank(pct=True)

        geoms = shapely.coverage_simplify(np.array(sub.geometry.values), tolerance=TOL, simplify_boundary=True)
        geoms = shapely.set_precision(shapely.make_valid(geoms), 1e-5)
        # Setores minúsculos podem sumir na simplificação: usa a geometria original.
        orig = np.array(sub.geometry.values)
        lost = shapely.is_empty(geoms) | shapely.is_missing(geoms)
        if lost.any():
            geoms[lost] = shapely.set_precision(shapely.make_valid(orig[lost]), 1e-6)
        feats = []
        for (cd, row), geom in zip(sub.iterrows(), geoms):
            if geom is None or geom.is_empty:
                continue
            gj = shapely.geometry.mapping(geom)
            feats.append({
                "type": "Feature",
                "geometry": gj,
                "properties": {
                    "id": cd,
                    "u": 1 if str(row["SITUACAO"]).lower().startswith("urb") else 0,
                    "b": row["NM_BAIRRO"] if isinstance(row["NM_BAIRRO"], str) and row["NM_BAIRRO"] else None,
                    "pop": int(row["pop"]),
                    "area": r(row["AREA_KM2"], 3),
                    "dens": r(row["dens"], 0),
                    "ag": r(row["agua_def"], 3), "es": r(row["esg_def"], 3), "lx": r(row["lixo_def"], 3),
                    "san": r(row["san_def"], 3),
                    "renda": r(row["renda"], 0),
                    "kids": r(row["kids"], 3),
                    "zs": r(z.at[cd, "saneamento"], 2), "zr": r(z.at[cd, "renda"], 2),
                    "zd": r(z.at[cd, "densidade"], 2), "zc": r(z.at[cd, "criancas"], 2),
                    "idx": r(idx[cd], 3),
                    "pct": r(rank.get(cd, float("nan")) * 100, 0) if cd in rank.index else None,
                    "m": r(mult[cd], 3),
                    "w": r(w[cd], 7),
                },
            })
        txt = json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, separators=(",", ":"))
        (OUT / f"{code6}.json").write_text(txt, encoding="utf-8")
        tot_feats += len(feats)
        tot_bytes += len(txt.encode())
        meta_mun[code6] = {"setores": len(feats), "pop": int(sub["pop"].sum()), "kb": round(len(txt.encode()) / 1024)}

    meta = {
        "fonte": "IBGE, Censo Demográfico 2022: malha de setores censitários e Agregados por Setores Censitários",
        "fontes_url": SOURCES,
        "datas_fonte": {"malha": "2024-11-12", "basico": "2026-05-20", "demografia": "2024-11-12", "domicilio2": "2025-04-17", "renda": "2026-05-08"},
        "gerado_em": date.today().isoformat(),
        "municipios": len(meta_mun),
        "setores": tot_feats,
        "setores_com_populacao": int((df["pop"] > 0).sum()),
        "tamanho_total_mb": round(tot_bytes / 1e6, 1),
        "simplificacao_graus": TOL,
        "metodo": {
            "componentes": {
                "saneamento": "média dos déficits de água (sem rede geral), esgoto (sem rede geral/pluvial ou fossa séptica ligada à rede) e lixo (sem coleta direta ou caçamba), em % dos domicílios particulares permanentes ocupados",
                "renda": "rendimento nominal médio mensal do responsável (log, sinal invertido)",
                "densidade": "moradores por km² do setor (log)",
                "criancas": "proporção de moradores de 0 a 14 anos",
            },
            "pesos": WEIGHTS,
            "padronizacao": "z-score entre os setores habitados do mesmo município, limitado a ±3; valor ausente (sigilo) = mediana do município (z≈0)",
            "multiplicador": f"exp({K} × índice), limitado a [{MULT_MIN}, {MULT_MAX}]",
            "peso_setor": "população × multiplicador, normalizado para somar 1 no município",
            "casos_setor": "casos projetados do município (horizonte e cenário escolhidos) × peso do setor",
            "observacao": "Estimativa por desagregação da projeção municipal. Não são casos observados: o SINAN público não traz a localização por setor.",
        },
        "ausentes": n_missing,
        "por_municipio": meta_mun,
    }
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print({k: v for k, v in meta.items() if k not in ("por_municipio", "metodo", "fontes_url")})


if __name__ == "__main__":
    main()
