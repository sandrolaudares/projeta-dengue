"""Gera os JSON/GeoJSON estáticos que o site (Vercel) lê. Sem servidor."""
from __future__ import annotations

import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
PROC = ROOT / "etl" / "data" / "processed"
MODEL = PROC / "model"
PUB = ROOT / "public" / "data"
MUN = PUB / "mun"
PUB.mkdir(parents=True, exist_ok=True)
MUN.mkdir(parents=True, exist_ok=True)


def risk(inc):
    if inc is None or not np.isfinite(inc):
        return "sem_dado"
    if inc < 50:
        return "baixo"
    if inc < 150:
        return "moderado"
    if inc < 400:
        return "alto"
    return "muito_alto"


def ym_add(year, month, h):
    m = month + h
    y = year + (m - 1) // 12
    m = (m - 1) % 12 + 1
    return int(y), int(m)


def main():
    base = gpd.read_parquet(PROC / "municipios_base.parquet")
    base["codigo"] = base["codigo"].astype(str).str[:6]
    reg_path = PROC / "regioes_ses_2026.parquet"
    if reg_path.exists():
        reg = pd.read_parquet(reg_path)
        reg["codigo"] = reg.codigo.astype(str).str[:6]
        base = base.drop(columns=[c for c in ["macro", "regiao"] if c in base.columns]).merge(reg, on="codigo", how="left")
    hist = pd.read_parquet(MODEL / "history.parquet")
    hist["codigo"] = hist.codigo.astype(str).str[:6]
    fut = pd.read_parquet(MODEL / "forecast_h123.parquet")
    fut["codigo"] = fut.codigo.astype(str).str[:6]
    seas = pd.read_parquet(MODEL / "seasonal_mean.parquet")
    seas["codigo"] = seas.codigo.astype(str).str[:6]
    skill = pd.read_parquet(MODEL / "skill_municipal.parquet") if (MODEL / "skill_municipal.parquet").exists() else pd.DataFrame()
    if len(skill):
        skill["codigo"] = skill.codigo.astype(str).str[:6]
        skill = skill.groupby("codigo", as_index=False).agg(mae=("mae", "mean"), rmse=("rmse", "mean"),
                                                            nrmse_range=("nrmse_range", "mean"), casos=("casos", "sum"))
    v2_path = MODEL / "backtest_v2.json"
    if v2_path.exists():
        raw_bt = json.loads(v2_path.read_text())
        seasons = []
        for s in raw_bt.get("seasons", []):
            seasons.append({
                "label": s["label"],
                "coverage_before": s.get("coverage_before"),
                "coverage_after": s.get("coverage_after"),
                "wis_before": s.get("wis_before"),
                "models": {
                    "ensemble_cqr": {
                        "wis": s.get("wis_after"),
                        "mae": s.get("mae"),
                        "nrmse_range": s.get("nrmse_range"),
                        "coverage": s.get("coverage_after"),
                        "skill_wis_vs_naive": None,
                    }
                },
                "nrmse_regiao": s.get("nrmse_regiao"),
                "ablation": s.get("ablation"),
                "pop_weighted": s.get("pop_weighted"),
            })
        bt = {
            "seasons": seasons,
            "ablation_2024_25": next((s.get("ablation") for s in raw_bt.get("seasons", []) if s.get("label") == "2024/25"), []),
            "weights_publish": raw_bt.get("weights_publish"),
            "regions": raw_bt.get("regions"),
            "calibration": raw_bt.get("calibration"),
            "nhits": raw_bt.get("nhits"),
            "tft": raw_bt.get("tft"),
            "ablation_by_season": {s["label"]: s.get("ablation") for s in raw_bt.get("seasons", [])},
        }
    else:
        bt = json.loads((MODEL / "backtest.json").read_text())
    counts = pd.read_csv(PROC / "sinan_counts_by_year.csv") if (PROC / "sinan_counts_by_year.csv").exists() else None
    sih_counts = pd.read_csv(PROC / "sih_counts_by_month.csv") if (PROC / "sih_counts_by_month.csv").exists() else None

    # taxa de internação e custo médio por município
    h = hist.dropna(subset=["internacoes"]) if "internacoes" in hist.columns else hist.iloc[0:0]
    if len(h) and h.internacoes.notna().any():
        g = h.groupby("codigo").agg(casos=("casos", "sum"), internacoes=("internacoes", "sum"),
                                    custo=("custo", "sum"), dias=("dias", "sum"))
        g["taxa"] = (g.internacoes + 0.5) / (g.casos + 10)
        g["custo_aih"] = np.where(g.internacoes > 0, g.custo / g.internacoes, np.nan)
        g["dias_aih"] = np.where(g.internacoes > 0, g.dias / g.internacoes, np.nan)
    else:
        g = pd.DataFrame(columns=["taxa", "custo_aih", "dias_aih"])

    last = hist.sort_values("t").groupby("codigo").tail(1).set_index("codigo")
    index_rows = []
    for rec in base.itertuples():
        cod = rec.codigo
        f = fut[fut.codigo == cod]
        p3 = float(f.p50.sum()) if len(f) else None
        pop = float(rec.populacao) if pd.notna(rec.populacao) else None
        inc3 = (p3 / pop * 1e5) if p3 is not None and pop else None
        share19 = None
        sub = hist[hist.codigo == cod]
        if len(sub) and sub.casos.sum() > 0:
            share19 = float(sub.casos_0_19.sum() / sub.casos.sum())
        sk = skill[skill.codigo == cod] if len(skill) else pd.DataFrame()
        low = False
        why = []
        recent = sub.tail(36).casos.sum() if len(sub) else 0
        if recent < 8:
            low = True
            why.append("incidencia_rara")
        if len(sk) and pd.notna(sk.nrmse_range.iloc[0]) and sk.nrmse_range.iloc[0] > 1.2:
            low = True
            why.append("erro_alto_no_backtest")
        row = {
            "codigo": cod,
            "nome": rec.nome,
            "pop": None if pop is None else int(pop),
            "pop_0_19": None if pd.isna(rec.pop_0_19) else int(rec.pop_0_19),
            "pop_10_14": None if pd.isna(getattr(rec, "pop_10_14", np.nan)) else int(rec.pop_10_14),
            "macro": None if pd.isna(rec.macro) else str(rec.macro),
            "regiao": None if pd.isna(rec.regiao) else str(rec.regiao),
            "agua": None if pd.isna(rec.agua_rede_pct) else round(float(rec.agua_rede_pct), 1),
            "esgoto": None if pd.isna(rec.esgoto_adequado_pct) else round(float(rec.esgoto_adequado_pct), 1),
            "lixo": None if pd.isna(rec.coleta_lixo_pct) else round(float(rec.coleta_lixo_pct), 1),
            "densidade": None if pd.isna(rec.densidade) else round(float(rec.densidade), 1),
            "lat": round(float(rec.lat), 5),
            "lon": round(float(rec.lon), 5),
            "proj3": None if p3 is None else round(p3, 1),
            "inc3": None if inc3 is None else round(inc3, 1),
            "risco": risk(inc3),
            "confianca": "baixa" if low else "ok",
            "confianca_motivo": why,
            "mae": None if not len(sk) else round(float(sk.mae.iloc[0]), 2),
            "nrmse": None if not len(sk) or pd.isna(sk.nrmse_range.iloc[0]) else round(float(sk.nrmse_range.iloc[0]), 3),
        }
        index_rows.append(row)

        # série do município
        hh = sub.sort_values("t").tail(48)
        serie = []
        for r in hh.itertuples():
            serie.append({
                "ano": int(r.ano), "mes": int(r.mes),
                "casos": int(r.casos),
                "casos_0_19": int(r.casos_0_19),
                "inc": round(r.casos / pop * 1e5, 2) if pop else None,
                "inc_0_19": round(r.casos_0_19 / rec.pop_0_19 * 1e5, 2) if pop and pd.notna(rec.pop_0_19) and rec.pop_0_19 else None,
                "internacoes": None if pd.isna(r.internacoes) else round(float(r.internacoes), 1),
                "custo": None if pd.isna(r.custo) else round(float(r.custo), 2),
            })
        ly, lm = (int(last.loc[cod].ano), int(last.loc[cod].mes)) if cod in last.index else (2026, 10)
        proj = []
        for r in f.sort_values("h").itertuples():
            y, m = ym_add(ly, lm, int(r.h))
            c19 = None if share19 is None else round(float(r.p50) * share19, 2)
            proj.append({
                "h": int(r.h), "ano": y, "mes": m,
                "p50": round(float(r.p50), 2),
                "p25": round(float(r.p25), 2), "p75": round(float(r.p75), 2),
                "p10": round(float(r.p10), 2), "p90": round(float(r.p90), 2),
                "p025": round(float(r.p025), 2), "p975": round(float(r.p975), 2),
                "casos_0_19_p50": c19,
                "inc_p50": round(float(r.p50) / pop * 1e5, 2) if pop else None,
            })
        taxa = float(g.loc[cod].taxa) if cod in getattr(g, "index", []) else None
        custo_aih = float(g.loc[cod].custo_aih) if cod in getattr(g, "index", []) and pd.notna(g.loc[cod].custo_aih) else None
        dias_aih = float(g.loc[cod].dias_aih) if cod in getattr(g, "index", []) and pd.notna(g.loc[cod].dias_aih) else None
        anual = float(seas[seas.codigo == cod].casos.sum()) if len(seas) else 0
        cenarios = {
            "base": round(anual, 1),
            "otimista": round(anual * 0.7, 1),
            "critico": round(anual * 1.5, 1),
        }
        payload = {
            "codigo": cod, "nome": rec.nome, "pop": row["pop"], "pop_0_19": row["pop_0_19"],
            "pop_10_14": row["pop_10_14"], "macro": row["macro"], "regiao": row["regiao"],
            "agua": row["agua"], "esgoto": row["esgoto"], "lixo": row["lixo"],
            "densidade": row["densidade"], "p60": None if pd.isna(getattr(rec, "pop_60_mais", np.nan)) or not pop else round(float(rec.pop_60_mais) / pop * 100, 1),
            "historico": serie, "projecao": proj, "cenarios": cenarios,
            "taxa_internacao": None if taxa is None else round(taxa, 4),
            "custo_medio_aih": None if custo_aih is None or not np.isfinite(custo_aih) else round(custo_aih, 2),
            "dias_medios": None if dias_aih is None or not np.isfinite(dias_aih) else round(dias_aih, 2),
            "share_0_19": None if share19 is None else round(share19, 3),
            "confianca": row["confianca"], "confianca_motivo": why,
            "mae": row["mae"], "nrmse": row["nrmse"],
        }
        (MUN / f"{cod}.json").write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

    (PUB / "municipios.json").write_text(json.dumps(index_rows, ensure_ascii=False), encoding="utf-8")

    # geojson enxuto
    gdf = base.copy()
    meta = pd.DataFrame(index_rows).set_index("codigo")
    gdf["inc3"] = gdf.codigo.map(meta.inc3)
    gdf["risco"] = gdf.codigo.map(meta.risco)
    gdf["proj3"] = gdf.codigo.map(meta.proj3)
    gdf["confianca"] = gdf.codigo.map(meta.confianca)
    keep = ["codigo", "nome", "macro", "regiao", "pop", "inc3", "risco", "proj3", "confianca", "geometry"]
    # pop column name
    gdf["pop"] = gdf.populacao
    out = gdf[keep].to_crs(4326)
    out.to_file(PUB / "mg.geojson", driver="GeoJSON")

    # resumo estadual
    state_hist = hist.groupby(["ano", "mes"], as_index=False).casos.sum().tail(36)
    top = sorted([r for r in index_rows if r["inc3"] is not None], key=lambda r: -r["inc3"])[:15]
    summary = {
        "nome": "Projeta Dengue",
        "estado": "Minas Gerais",
        "municipios": int(len(index_rows)),
        "populacao": int(base.populacao.sum()),
        "casos_ultimo_ano": int(hist[hist.ano == hist.ano.max()].casos.sum()) if len(hist) else None,
        "serie_estadual": state_hist.to_dict(orient="records"),
        "top_incidencia_3m": top,
        "gerado_de": "etl/scripts/export_web.py",
    }
    (PUB / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, default=float), encoding="utf-8")

    sinan_rows = counts.to_dict(orient="records") if counts is not None else []
    sih_year = None
    if sih_counts is not None:
        sih_year = sih_counts.groupby("year").internacoes.sum().reset_index().to_dict(orient="records")
    meta_out = {
        "projeto": "Projeta Dengue",
        "financiamento": "FAPEMIG — Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26",
        "citacao": "Projeta Dengue. Financiamento: FAPEMIG APQ-04929-26. Mazoni, Carvalho e Laudares, revisão de estudos espaciais de dengue no Brasil (2005–2021).",
        "sinan_por_ano": sinan_rows,
        "sih_por_ano": sih_year,
        "backtest": bt,
        "regioes_saude": "geobr/IPEA 2013 (junção espacial). A base territorial DATASUS jun/2026 não baixou: o desenho atual de 16 macrorregiões da SES-MG não entrou.",
        "clima": "NASA POWER / MERRA-2 em todos os centróides; ERA5 via Open-Meteo onde a API respondeu (taxa limitada).",
        "ndvi": "indisponível",
        "floresta": "indisponível",
        "deploy": "Vercel, arquivos estáticos. PDF e simulador rodam no navegador.",
    }
    (PUB / "metadata.json").write_text(json.dumps(meta_out, ensure_ascii=False, default=float), encoding="utf-8")
    (PUB / "backtest.json").write_text(json.dumps(bt, ensure_ascii=False, default=float), encoding="utf-8")

    assumptions = {
        "vacina_idade_min": 10,
        "vacina_idade_max": 14,
        "vacina_doses": 2,
        "vacina_cobertura": 0.8,
        "vacina_preco_dose": None,
        "vacina_fonte": "PNI/MS: Qdenga (TAK-003), 2 doses, faixa etária publicada pelo Ministério da Saúde (10 a 14 anos). O preço unitário não é fixado aqui: informe o valor vigente da aquisição.",
        "ace_imoveis_por_agente": 800,
        "ace_fonte": "Parâmetro de planejamento usado em programas de controle vetorial (1 ACE para cerca de 800 imóveis). Editável.",
        "fumigacao_kits_por_1000_casos": 15,
        "fumigacao_preco_kit": None,
        "fumigacao_fonte": "Quantidade de referência para visita/tratamento em área de transmissão, proporcional aos casos projetados. Preço do kit é local.",
        "elasticidade_esgoto_pp": -0.015,
        "elasticidade_fonte": "Sensibilidade ilustrativa do simulador: cada ponto percentual a mais de esgoto adequado reduz a projeção de curto prazo em 1,5%, teto de 30%. Não é um efeito causal identificado.",
    }
    (PUB / "assumptions.json").write_text(json.dumps(assumptions, ensure_ascii=False, indent=2), encoding="utf-8")

    covariates = [
        {"id": "sinan", "family": "casos", "status": "disponivel"},
        {"id": "sih", "family": "assistencia", "status": "disponivel" if sih_year else "indisponivel"},
        {"id": "censo_pop", "family": "demografia", "status": "disponivel"},
        {"id": "censo_idade", "family": "demografia", "status": "disponivel"},
        {"id": "saneamento", "family": "infraestrutura", "status": "disponivel"},
        {"id": "casas_apartamentos", "family": "forma_urbana", "status": "indisponivel"},
        {"id": "densidade_domiciliar", "family": "forma_urbana", "status": "indisponivel"},
        {"id": "favela", "family": "forma_urbana", "status": "indisponivel"},
        {"id": "escolaridade_renda", "family": "forma_urbana", "status": "parcial",
         "note_pt": "Rendimento médio nominal do trabalho (Censo 2022, SIDRA 10280, variável 13536) nos 853 municípios. Não é a renda domiciliar per capita.",
         "note_en": "Mean nominal earnings of employed people (2022 Census, SIDRA table 10280, variable 13536) for all 853 municipalities. Not household per capita income."},
        {"id": "mapbiomas_urbano", "family": "forma_urbana", "status": "indisponivel"},
        {"id": "snis", "family": "infraestrutura", "status": "parcial",
         "note_pt": "SNIS água e esgoto (Base dos Dados, br_mdr_snis.municipio_agua_esgoto): atendimento total de água, coleta de esgoto e perda na distribuição. 850 municípios; último ano com dado entre 2011 e 2022.",
         "note_en": "SNIS water and sewage (Base dos Dados, br_mdr_snis.municipio_agua_esgoto): total water coverage, sewage collection and distribution loss. 850 municipalities; latest year with data between 2011 and 2022."},
        {"id": "ivs", "family": "infraestrutura", "status": "parcial",
         "note_pt": "IVS e subíndices infraestrutura, capital humano e renda/trabalho, Atlas IPEA (base municipal, total cor/sexo/domicílio). 853 municípios no ano 2010, o mais recente do arquivo. A série municipal até 2022 não veio nesse zip.",
         "note_en": "IVS and the infrastructure, human-capital and income/work sub-indices, IPEA Atlas municipal file, total race/sex/household. All 853 municipalities in 2010, the latest year in the file. A municipal series through 2022 was not in that zip."},
        {"id": "sorotipo", "family": "imunidade", "status": "parcial"},
        {"id": "imunidade_proxy", "family": "imunidade", "status": "disponivel"},
        {"id": "gal_lacen", "family": "imunidade", "status": "indisponivel"},
        {"id": "ovitrapa_liraa", "family": "vetor", "status": "entrada_opcional"},
        {"id": "clima", "family": "clima", "status": "disponivel"},
        {"id": "era5", "family": "clima", "status": "parcial",
         "note_pt": "Amostra ERA5 (ARCO no Google Cloud) no centróide, dia 15 às 12 UTC, 2015–2021, 853 municípios. Não é a média mensal. 2022 devolveu HTTP 404 nesse zarr. A série mensal usada no modelo continua NASA POWER.",
         "note_en": "ERA5 sample (ARCO on Google Cloud) at the centroid, day 15 at 12 UTC, 2015–2021, all 853 municipalities. Not the monthly mean. 2022 returned HTTP 404 on that zarr. The monthly series in the model remains NASA POWER."},
        {"id": "oni", "family": "clima", "status": "disponivel"},
        {"id": "termica", "family": "clima", "status": "disponivel"},
        {"id": "ndvi", "family": "sensoriamento", "status": "parcial",
         "note_pt": "MODIS 13A1 (Planetary Computer), média zonal no overview de ~500 m, 853 municípios, 2015–2026. Agosto, setembro e outubro de 2025 não tinham cena no catálogo.",
         "note_en": "MODIS 13A1 (Planetary Computer), zonal mean on the ~500 m overview, all 853 municipalities, 2015–2026. August, September and October 2025 had no scene in the catalog."},
        {"id": "srtm", "family": "sensoriamento", "status": "parcial",
         "note_pt": "Copernicus DEM 30 m (Planetary Computer), mínimo, média e máximo de 9 pontos no retângulo do município, 853 municípios. Não é a estatística zonal do polígono. O id segue o nome antigo SRTM.",
         "note_en": "Copernicus DEM 30 m (Planetary Computer), min, mean and max of 9 points in the municipality box, all 853. Not a polygon zonal statistic. The id keeps the old SRTM name."},
        {"id": "floresta", "family": "sensoriamento", "status": "parcial",
         "note_pt": "MapBiomas coleção 11, planilhas municipais: hectares de vegetação secundária em 2024 e desmatamento anual em 2024, 853 municípios. Não é a área da classe floresta.",
         "note_en": "MapBiomas collection 11 municipal tables: hectares of secondary vegetation in 2024 and annual deforestation in 2024, all 853 municipalities. Not the forest-class area."},
        {"id": "vizinhanca", "family": "mobilidade", "status": "disponivel"},
        {"id": "regic_antt_anac", "family": "mobilidade", "status": "indisponivel"},
        {"id": "cnes", "family": "mobilidade", "status": "parcial",
         "note_pt": "CNES de junho de 2024 (PySUS): estabelecimentos (ST), leitos SUS (LT, QT_SUS) e equipes tipo 70 (EP). Por 100 mil habitantes. Um mês, não a série mensal.",
         "note_en": "CNES for June 2024 (PySUS): establishments (ST), SUS beds (LT, QT_SUS) and type-70 teams (EP), per 100,000 people. One month, not a monthly series."},
    ]
    (PUB / "covariates.json").write_text(json.dumps(covariates, ensure_ascii=False, indent=2), encoding="utf-8")
    print("exportados", len(index_rows), "municípios; geojson", (PUB / "mg.geojson").stat().st_size)


if __name__ == "__main__":
    main()
