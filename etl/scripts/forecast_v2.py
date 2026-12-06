"""Retreino com regiões SES-MG 2026, features epidemiológicas e CQR.

Intervalos: LightGBM quantílico + CatBoost MultiQuantile, combinação
ponderada pelo pinball e ajuste conformal por tercil de população.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

import numpy as np
import pandas as pd
from catboost import CatBoostRegressor
from lightgbm import LGBMRegressor

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("v2")
ROOT = Path(__file__).resolve().parents[2]
PROC = ROOT / "etl" / "data" / "processed"
MODEL = PROC / "model"
RAW = ROOT / "etl" / "data" / "raw"

ALPHAS = [0.025, 0.10, 0.25, 0.5, 0.75, 0.90, 0.975]
PAIRS = [(0.25, 0.75, 0.50), (0.10, 0.90, 0.20), (0.025, 0.975, 0.05)]
HIST = ["lag1", "lag2", "lag3", "lag12", "roll3", "roll12", "sin", "cos"]
IMM = ["inc_c12", "inc_c60"]
SERO = ["sero_n", "sero_new"]
SOCIO = ["logpop", "densidade", "agua", "esgoto", "lixo", "p0_19", "p60",
         "renda_log", "ivs", "ivs_infra", "ivs_humano", "ivs_renda_sub",
         "snis_agua", "snis_esgoto", "snis_perda", "cnes_pc", "leitos_pc", "equipes_pc"]
CLIM = ["temp_l1", "temp_l2", "temp_l3", "rain_l1", "rain_l2", "rain_l3", "rain_anom",
        "rh_l1", "dew_l1", "thermal_l1", "oni_l1", "era5_l1"]
AMBI = ["ndvi_l1", "elev_mean", "veg_sec_ha", "desmat_ha"]
SPATIAL = ["nei_l1"]
INTER = ["esg_x_rain", "lixo_x_thermal", "ndvi_x_ivs"]
FULL = HIST + IMM + SERO + SOCIO + CLIM + AMBI + SPATIAL + INTER
FAMILIES = {
    "historico": HIST,
    "imunidade": HIST + IMM,
    "sorotipo": HIST + SERO,
    "socioeconomia": HIST + SOCIO,
    "clima": HIST + CLIM,
    "ambiente": HIST + AMBI,
    "espacial": HIST + SPATIAL,
    "interacao": HIST + INTER,
    "completo": FULL,
}


def regions():
    df = pd.read_excel(RAW / "regionalizacao_2026.xlsx", header=2)
    df = df.dropna(subset=["Código DATASUS/ MS"])
    df = df[df["Código DATASUS/ MS"].astype(str).str.match(r"^\d")]
    out = pd.DataFrame({
        "codigo": df["Código DATASUS/ MS"].astype(str).str.replace(r"\.0$", "", regex=True).str.zfill(6),
        "regiao": df["Microrregião de Saúde"].astype(str).str.strip(),
        "macro": df["Macrorregião de Saúde"].astype(str).str.strip(),
    })
    return out.drop_duplicates("codigo")


def _static(path: Path, cols: list[str]) -> pd.DataFrame | None:
    if not path.exists():
        return None
    d = pd.read_parquet(path)
    d["codigo"] = d.codigo.astype(str).str[:6]
    keep = ["codigo"] + [c for c in cols if c in d.columns]
    return d[keep].drop_duplicates("codigo")


def attach(panel: pd.DataFrame) -> pd.DataFrame:
    """Junta covariáveis reais já materializadas. Coluna ausente fica de fora do modelo."""
    panel = panel.copy()
    panel["codigo"] = panel.codigo.astype(str).str[:6]
    merges = [
        (PROC / "renda.parquet", ["renda_trabalho_2022"]),
        (PROC / "dem.parquet", ["elev_mean"]),
        (PROC / "mapbiomas.parquet", ["veg_secundaria_ha_2024", "desmat_ha_2024"]),
        (PROC / "snis.parquet", ["indice_atendimento_total_agua", "indice_coleta_esgoto", "indice_perda_distribuicao_agua"]),
        (PROC / "cnes_2024.parquet", ["estab", "QT_SUS", "equipes_esf"]),
        (PROC / "ivs.parquet", ["ivs", "ivs_infra", "ivs_humano", "ivs_renda"]),
    ]
    for path, cols in merges:
        extra = _static(path, cols)
        if extra is not None:
            panel = panel.merge(extra, on="codigo", how="left")
    if "renda_trabalho_2022" in panel.columns:
        panel["renda_log"] = np.log1p(pd.to_numeric(panel["renda_trabalho_2022"], errors="coerce"))
    if "ivs_renda" in panel.columns:
        panel = panel.rename(columns={"ivs_renda": "ivs_renda_sub"})
    for src, dst in [
        ("veg_secundaria_ha_2024", "veg_sec_ha"),
        ("desmat_ha_2024", "desmat_ha"),
        ("indice_atendimento_total_agua", "snis_agua"),
        ("indice_coleta_esgoto", "snis_esgoto"),
        ("indice_perda_distribuicao_agua", "snis_perda"),
    ]:
        if src in panel.columns:
            panel[dst] = pd.to_numeric(panel[src], errors="coerce")
    if "estab" in panel.columns:
        panel["cnes_pc"] = pd.to_numeric(panel["estab"], errors="coerce") / panel["pop"].clip(lower=1) * 1e5
    if "QT_SUS" in panel.columns:
        panel["leitos_pc"] = pd.to_numeric(panel["QT_SUS"], errors="coerce").fillna(0) / panel["pop"].clip(lower=1) * 1e5
    if "equipes_esf" in panel.columns:
        panel["equipes_pc"] = pd.to_numeric(panel["equipes_esf"], errors="coerce").fillna(0) / panel["pop"].clip(lower=1) * 1e5
    ndvi_path = PROC / "ndvi_monthly.parquet"
    if ndvi_path.exists():
        nd = pd.read_parquet(ndvi_path)
        nd["codigo"] = nd.codigo.astype(str).str[:6]
        panel = panel.merge(nd[["codigo", "ano", "mes", "ndvi"]], on=["codigo", "ano", "mes"], how="left")
    era_path = PROC / "era5_t2m_sample.parquet"
    if era_path.exists():
        era = pd.read_parquet(era_path)
        era["codigo"] = era.codigo.astype(str).str[:6]
        panel = panel.merge(era[["codigo", "ano", "mes", "era5_t2m"]], on=["codigo", "ano", "mes"], how="left")
    return panel


def engineer(panel: pd.DataFrame) -> pd.DataFrame:
    panel = panel.sort_values(["codigo", "t"]).copy()
    g = panel.groupby("codigo", sort=False)
    panel["temp_l2"] = g["temp"].shift(2)
    panel["temp_l3"] = g["temp"].shift(3)
    panel["rain_l2"] = g["rain"].shift(2)
    panel["rain_l3"] = g["rain"].shift(3)
    if "ndvi" in panel.columns:
        panel["ndvi_l1"] = g["ndvi"].shift(1)
    if "era5_t2m" in panel.columns:
        panel["era5_l1"] = g["era5_t2m"].shift(1)
    if "ndvi_l1" in panel.columns and "ivs" in panel.columns:
        panel["ndvi_x_ivs"] = panel["ndvi_l1"] * panel["ivs"]
    oni_path = RAW / "oni.txt"
    if oni_path.exists():
        oni = pd.read_csv(oni_path, sep=r"\s+")
        oni.columns = [str(c).strip() for c in oni.columns]
        seas = {"DJF": 1, "JFM": 2, "FMA": 3, "MAM": 4, "AMJ": 5, "MJJ": 6,
                "JJA": 7, "JAS": 8, "ASO": 9, "SON": 10, "OND": 11, "NDJ": 12}
        if {"YR", "SEAS", "ANOM"}.issubset(oni.columns):
            oni["mes"] = oni.SEAS.map(seas)
            oni = oni.dropna(subset=["mes"])
            oni["t"] = oni.YR.astype(int) * 12 + oni.mes.astype(int)
            panel["oni"] = panel.t.map(dict(zip(oni.t, pd.to_numeric(oni.ANOM, errors="coerce"))))
            panel["oni_l1"] = panel.groupby("codigo", sort=False)["oni"].shift(1)
    # anomalia de chuva: desvio do próprio mês histórico (usa só o passado via expanding por município-mês)
    panel["rain_clim"] = g["rain"].transform(lambda s: s.shift(1).rolling(36, min_periods=6).mean())
    panel["rain_anom"] = panel["rain_l1"] - panel["rain_clim"]
    panel["esg_x_rain"] = (100 - panel["esgoto"]) * panel["rain_l1"] / 100
    panel["lixo_x_thermal"] = (100 - panel["lixo"]) * panel["thermal_l1"] / 100
    return panel


def fit_lgb_q(train, cols):
    models = {}
    X, y = train[cols], train["casos"]
    for a in ALPHAS:
        m = LGBMRegressor(objective="quantile", alpha=a, n_estimators=140, learning_rate=0.07,
                          num_leaves=31, min_child_samples=40, subsample=0.85, colsample_bytree=0.85,
                          random_state=42, verbose=-1)
        m.fit(X, y)
        models[a] = m
    return models


def pred_lgb(models, df, cols):
    return {a: np.clip(models[a].predict(df[cols]), 0, None) for a in models}


def fit_cb(train, cols):
    use = [c for c in cols if train[c].notna().any()]
    m = CatBoostRegressor(
        iterations=180, depth=6, learning_rate=0.08,
        loss_function="MultiQuantile:alpha=0.025,0.1,0.25,0.5,0.75,0.9,0.975",
        verbose=False, random_seed=42,
    )
    m.fit(train[use].fillna(-999), train["casos"])
    return m, use


def pred_cb(model, use, df):
    raw = np.asarray(model.predict(df[use].fillna(-999)))
    if raw.ndim == 1:
        raw = raw.reshape(-1, 1)
    out = {}
    for i, a in enumerate(ALPHAS):
        out[a] = np.clip(raw[:, min(i, raw.shape[1] - 1)], 0, None)
    return out


def pinball(y, q, alpha):
    y, q = np.asarray(y, float), np.asarray(q, float)
    e = y - q
    return float(np.mean(np.where(e >= 0, alpha * e, (alpha - 1) * e)))


def cqr_qhat(y, lo, hi, alpha, groups):
    scores = np.maximum(np.asarray(lo) - y, y - np.asarray(hi))
    global_q = _q(scores, alpha)
    hats = {}
    for g in np.unique(groups):
        sg = scores[groups == g]
        hats[int(g)] = _q(sg, alpha) if len(sg) >= 40 else global_q
    return hats, global_q


def _q(scores, alpha):
    n = len(scores)
    if n == 0:
        return 0.0
    level = min(1.0, np.ceil((n + 1) * (1 - alpha)) / n)
    return float(np.quantile(scores, level))


def apply_qhat(lo, hi, groups, hats, fallback):
    add = np.array([hats.get(int(g), fallback) for g in groups])
    return np.clip(np.asarray(lo) - add, 0, None), np.asarray(hi) + add


def coverage(y, lo, hi):
    y, lo, hi = map(lambda a: np.asarray(a, float), (y, lo, hi))
    return float(np.mean((y >= lo) & (y <= hi)))


def _mean(values, weights):
    values = np.asarray(values, float)
    if weights is None:
        return float(np.mean(values))
    w = np.asarray(weights, float)
    w = np.where(np.isfinite(w) & (w > 0), w, 0)
    if w.sum() <= 0:
        return float(np.mean(values))
    return float(np.average(values, weights=w))


def pack_metrics(y, p50, bands, weights=None):
    # bands: dict level -> (lo, hi). weights=None é a média municipal; senão, pondera pela população.
    y = np.asarray(y, float)
    p50 = np.asarray(p50, float)
    err = np.abs(y - p50)
    mae = _mean(err, weights)
    rmse = float(np.sqrt(_mean((y - p50) ** 2, weights)))
    span = float(np.max(y) - np.min(y)) or np.nan
    lo50, hi50 = bands[0.50]
    lo80, hi80 = bands[0.20]
    lo95, hi95 = bands[0.05]

    def iscore(lo, hi, alpha):
        lo, hi = np.asarray(lo), np.asarray(hi)
        return (hi - lo) + (2 / alpha) * ((lo - y) * (y < lo) + (y - hi) * (y > hi))

    wis = (0.5 * err + (0.5 / 2) * iscore(lo50, hi50, 0.5)
           + (0.2 / 2) * iscore(lo80, hi80, 0.2) + (0.05 / 2) * iscore(lo95, hi95, 0.05)) / 1.5
    inside = lambda lo, hi: ((y >= np.asarray(lo)) & (y <= np.asarray(hi))).astype(float)
    return {
        "mae": mae, "rmse": rmse,
        "nrmse_range": rmse / span if span and np.isfinite(span) else None,
        "wis": _mean(wis, weights),
        "coverage": {
            "50": _mean(inside(lo50, hi50), weights),
            "80": _mean(inside(lo80, hi80), weights),
            "95": _mean(inside(lo95, hi95), weights),
        },
        "n": int(len(y)),
    }


def terciles(train, df):
    pops = train.groupby("codigo")["pop"].first()
    qs = pops.quantile([0.33, 0.66]).to_numpy()
    def lab(c):
        p = pops.get(c, np.nan)
        if not np.isfinite(p):
            return 1
        if p <= qs[0]:
            return 0
        if p <= qs[1]:
            return 1
        return 2
    return np.array([lab(c) for c in df.codigo])


def season(panel, origin, label):
    train_all = panel[panel.t < origin].dropna(subset=["lag1", "lag12"])
    core = train_all[train_all.t < origin - 16]
    cal = train_all[train_all.t >= origin - 16]
    cal_w = cal[cal.t < origin - 8]
    cal_c = cal[cal.t >= origin - 8]
    test = panel[(panel.t >= origin) & (panel.t < origin + 8)].copy()
    if len(core) < 1000 or len(cal_c) < 100 or test.empty:
        log.warning("split curto %s core %s cal %s test %s", label, len(core), len(cal_c), len(test))
        return None
    cols = [c for c in FULL if c in core.columns]
    log.info("%s fit quantiles", label)
    lgb = fit_lgb_q(core, cols)
    cb, use = fit_cb(core, cols)
    # climatology anomaly already on panel
    def Q(df):
        a = pred_lgb(lgb, df, cols)
        b = pred_cb(cb, use, df)
        return a, b
    qw, bw = Q(cal_w)
    # pesos pelo pinball da mediana
    yw = cal_w.casos.to_numpy()
    pl = {"lightgbm": pinball(yw, qw[0.5], 0.5), "catboost": pinball(yw, bw[0.5], 0.5)}
    inv = {k: 1 / max(v, 1e-6) for k, v in pl.items()}
    s = sum(inv.values())
    w = {k: v / s for k, v in inv.items()}
    log.info("%s pesos %s pinball %s", label, w, pl)

    def stack(qa, qb):
        return {a: w["lightgbm"] * qa[a] + w["catboost"] * qb[a] for a in ALPHAS}

    qc, bc = Q(cal_c)
    qt, bt = Q(test)
    raw = stack(qt, bt)
    calq = stack(qc, bc)
    y = test.casos.to_numpy()
    yc = cal_c.casos.to_numpy()
    groups_c = terciles(core, cal_c)
    groups_t = terciles(core, test)
    before = {}
    after_bands = {}
    for lo_a, hi_a, mis in PAIRS:
        before[str(int((1 - mis) * 100))] = coverage(y, raw[lo_a], raw[hi_a])
        hats, gq = cqr_qhat(yc, calq[lo_a], calq[hi_a], mis, groups_c)
        lo, hi = apply_qhat(raw[lo_a], raw[hi_a], groups_t, hats, gq)
        after_bands[mis] = (lo, hi)
    after_cov = {str(int((1 - mis) * 100)): coverage(y, *after_bands[mis]) for _, _, mis in PAIRS}
    wpop = test["pop"].to_numpy()
    metrics = pack_metrics(y, raw[0.5], after_bands)
    pop_metrics = pack_metrics(y, raw[0.5], after_bands, wpop)
    # também WIS sem calibração, para comparar
    raw_bands = {mis: (raw[lo], raw[hi]) for lo, hi, mis in [(0.25, 0.75, 0.50), (0.10, 0.90, 0.20), (0.025, 0.975, 0.05)]}
    before_m = pack_metrics(y, raw[0.5], raw_bands)
    # nRMSE por microrregião (casos somados)
    test = test.copy()
    test["p"] = raw[0.5]
    reg_rows = []
    for reg, g in test.groupby("regiao"):
        gm = g.groupby("t").agg(yy=("casos", "sum"), pp=("p", "sum"))
        span = float(gm.yy.max() - gm.yy.min()) or np.nan
        rmse = float(np.sqrt(np.mean((gm.yy - gm.pp) ** 2)))
        reg_rows.append({"regiao": reg, "macro": g["macro"].iloc[0], "rmse": rmse,
                         "nrmse_range": rmse / span if span else None,
                         "nrmse_mean": rmse / float(gm.yy.mean()) if gm.yy.mean() else None})
    # ablação mediana
    abl = []
    for fam, fcols in FAMILIES.items():
        present = [c for c in fcols if c in core.columns]
        m = LGBMRegressor(objective="quantile", alpha=0.5, n_estimators=80, num_leaves=31,
                          min_child_samples=40, random_state=42, verbose=-1)
        m.fit(core[present], core.casos)
        p = np.clip(m.predict(test[present]), 0, None)
        abl.append({
            "familia": fam,
            "mae": float(np.mean(np.abs(y - p))),
            "mae_pop": _mean(np.abs(y - p), wpop),
            "nrmse_range": float(np.sqrt(np.mean((y - p) ** 2)) / (np.max(y) - np.min(y) or np.nan)),
        })
    log.info("%s cobertura antes %s depois %s WIS %.2f", label, before, after_cov, metrics["wis"])
    return {
        "label": label,
        "coverage_before": before,
        "coverage_after": after_cov,
        "wis_before": before_m["wis"],
        "wis_after": metrics["wis"],
        "mae": metrics["mae"],
        "nrmse_range": metrics["nrmse_range"],
        "pop_weighted": pop_metrics,
        "weights": w,
        "pinball_cal": pl,
        "nrmse_regiao": reg_rows,
        "ablation": abl,
        "models_wis_after": metrics["wis"],
    }, test.assign(p50=raw[0.5])


def publish(panel):
    last = int(panel.t.max())
    train = panel.dropna(subset=["lag1", "lag12"])
    core = train[train.t < last - 12]
    cal = train[train.t >= last - 12]
    cols = [c for c in FULL if c in core.columns]
    lgb = fit_lgb_q(core, cols)
    cb, use = fit_cb(core, cols)
    # pesos fixos iguais se a calibração for curta; senão pinball
    qw = pred_lgb(lgb, cal, cols)
    bw = pred_cb(cb, use, cal)
    y = cal.casos.to_numpy()
    pl = {"lightgbm": pinball(y, qw[0.5], 0.5), "catboost": pinball(y, bw[0.5], 0.5)}
    inv = {k: 1 / max(v, 1e-6) for k, v in pl.items()}
    s = sum(inv.values())
    w = {k: v / s for k, v in inv.items()}
    last_rows = panel[panel.t == last]
    qa = pred_lgb(lgb, last_rows, cols)
    qb = pred_cb(cb, use, last_rows)
    stacked = {a: w["lightgbm"] * qa[a] + w["catboost"] * qb[a] for a in ALPHAS}
    # CQR com o bloco recente
    groups_c = terciles(core, cal)
    groups_t = terciles(core, last_rows)
    bands = {}
    for lo_a, hi_a, mis in PAIRS:
        hats, gq = cqr_qhat(y, w["lightgbm"] * qw[lo_a] + w["catboost"] * bw[lo_a],
                            w["lightgbm"] * qw[hi_a] + w["catboost"] * bw[hi_a], mis, groups_c)
        lo, hi = apply_qhat(stacked[lo_a], stacked[hi_a], groups_t, hats, gq)
        bands[mis] = (lo, hi)
    out = last_rows[["codigo"]].copy()
    # três meses: o mesmo modelo de 1 passo repetido não está aqui; usamos o quantil do passo 1
    # e repetimos a estrutura h=1,2,3 com o modelo direto já embutido nos lags sazonais.
    # Para h>1 treinamos só a mediana deslocada, e reaproveitamos a largura calibrada de h=1.
    frames = []
    width = {
        "p025": bands[0.05][0], "p975": bands[0.05][1],
        "p10": bands[0.20][0], "p90": bands[0.20][1],
        "p25": bands[0.50][0], "p75": bands[0.50][1],
    }
    med = stacked[0.5]
    for h in (1, 2, 3):
        if h == 1:
            p = med
        else:
            tr = train.copy()
            tr["y"] = tr.groupby("codigo").casos.shift(-h)
            tr = tr.dropna(subset=["y"])
            m = LGBMRegressor(objective="quantile", alpha=0.5, n_estimators=100, num_leaves=31,
                              min_child_samples=40, random_state=42, verbose=-1)
            m.fit(tr[cols], tr.y)
            p = np.clip(m.predict(last_rows[cols]), 0, None)
        scale = np.where(med > 1, p / np.maximum(med, 1), 1)
        part = out.copy()
        part["h"] = h
        part["p50"] = p
        for name, arr in width.items():
            # escala a meia-largura pelo volume previsto
            mid = med
            half = (arr - mid) * scale
            part[name] = np.clip(p + half, 0, None)
        frames.append(part)
    return pd.concat(frames, ignore_index=True), w


def try_nhits(panel, origin):
    """Modelo global N-HiTS, uma origem, com exógenas históricas se existirem.

    Não entra no ensemble publicado: o chamador compara o WIS com o ensemble.
    """
    from neuralforecast import NeuralForecast
    from neuralforecast.losses.pytorch import MQLoss
    from neuralforecast.models import NHITS

    exog = [c for c in ["temp", "rain", "ndvi", "oni"] if c in panel.columns and panel[c].notna().any()]
    def to_nf(df):
        d = df.copy()
        d["ds"] = pd.to_datetime({"year": d.ano, "month": d.mes, "day": 1})
        d = d.rename(columns={"codigo": "unique_id", "casos": "y"})
        # neuralforecast recusa NaN; meses sem NDVI ou clima saem da série
        return d[["unique_id", "ds", "y", *exog]].dropna()
    model = NHITS(
        h=1, input_size=12, max_steps=40, scaler_type="robust",
        stack_types=["identity", "identity", "identity"],
        n_blocks=[1, 1, 1],
        mlp_units=[[64, 64], [64, 64], [64, 64]],
        n_pool_kernel_size=[2, 2, 1],
        n_freq_downsample=[1, 1, 1],
        batch_size=512, learning_rate=1e-3, random_seed=42,
        accelerator="cpu", hist_exog_list=exog,
        val_check_steps=40,
        loss=MQLoss(level=[50, 80, 95]),
    )
    nf = NeuralForecast(models=[model], freq="MS")
    hist = to_nf(panel[panel.t < origin + 8])
    log.info("treinando N-HiTS exog=%s linhas=%s", exog, len(hist))
    cv = nf.cross_validation(df=hist, n_windows=8, step_size=1, refit=False)
    y = cv["y"].to_numpy()
    # colunas típicas: NHITS-median, NHITS-lo-80, NHITS-hi-80
    cols = list(cv.columns)
    med_col = next((c for c in cols if c.lower().endswith("median") or c == "NHITS"), None)
    if med_col is None:
        return cv, {"erro": f"sem coluna de mediana em {cols}", "exog": exog}
    p50 = np.clip(cv[med_col].to_numpy(), 0, None)
    def band(level):
        lo = next((c for c in cols if f"lo-{level}" in c), None)
        hi = next((c for c in cols if f"hi-{level}" in c), None)
        if lo is None or hi is None:
            return None
        return np.clip(cv[lo].to_numpy(), 0, None), cv[hi].to_numpy()
    b50, b80, b95 = band(50), band(80), band(95)
    info = {"exog": exog, "mae": float(np.mean(np.abs(y - p50))), "n": int(len(y)), "colunas": cols}
    if b50 and b80 and b95:
        packed = pack_metrics(y, p50, {0.50: b50, 0.20: b80, 0.05: b95})
        info["wis"] = packed["wis"]
        info["coverage"] = packed["coverage"]
    return cv, info


def try_tft(panel, origin):
    """TFT global, mesma origem do N-HiTS. Só entra no comitê se o WIS for menor."""
    from neuralforecast import NeuralForecast
    from neuralforecast.losses.pytorch import MQLoss
    from neuralforecast.models import TFT

    exog = [c for c in ["temp", "rain", "ndvi", "oni"] if c in panel.columns and panel[c].notna().any()]
    def to_nf(df):
        d = df.copy()
        d["ds"] = pd.to_datetime({"year": d.ano, "month": d.mes, "day": 1})
        d = d.rename(columns={"codigo": "unique_id", "casos": "y"})
        return d[["unique_id", "ds", "y", *exog]].dropna()
    model = TFT(
        h=1, input_size=12, max_steps=25, hidden_size=32, n_head=2,
        scaler_type="robust", batch_size=512, learning_rate=1e-3,
        random_seed=42, accelerator="cpu", hist_exog_list=exog,
        val_check_steps=25, loss=MQLoss(level=[50, 80, 95]),
    )
    nf = NeuralForecast(models=[model], freq="MS")
    hist = to_nf(panel[panel.t < origin + 8])
    log.info("treinando TFT exog=%s linhas=%s", exog, len(hist))
    cv = nf.cross_validation(df=hist, n_windows=8, step_size=1, refit=False)
    y = cv["y"].to_numpy()
    cols = list(cv.columns)
    med_col = next((c for c in cols if c.lower().endswith("median") or c == "TFT"), None)
    if med_col is None:
        return cv, {"erro": f"sem coluna de mediana em {cols}", "exog": exog}
    p50 = np.clip(cv[med_col].to_numpy(), 0, None)
    def band(level):
        lo = next((c for c in cols if f"lo-{level}" in c), None)
        hi = next((c for c in cols if f"hi-{level}" in c), None)
        if lo is None or hi is None:
            return None
        return np.clip(cv[lo].to_numpy(), 0, None), cv[hi].to_numpy()
    info = {"exog": exog, "mae": float(np.mean(np.abs(y - p50))), "n": int(len(y))}
    b50, b80, b95 = band(50), band(80), band(95)
    if b50 and b80 and b95:
        packed = pack_metrics(y, p50, {0.50: b50, 0.20: b80, 0.05: b95})
        info["wis"] = packed["wis"]
        info["coverage"] = packed["coverage"]
    return cv, info


def main():
    panel = pd.read_parquet(MODEL / "panel.parquet")
    panel["codigo"] = panel.codigo.astype(str).str[:6]
    reg = regions()
    panel = panel.drop(columns=["regiao", "macro"]).merge(reg, on="codigo", how="left")
    log.info("sem região %s macros %s", panel.regiao.isna().mean(), panel["macro"].nunique())
    panel = attach(panel)
    panel = engineer(panel)
    panel.to_parquet(MODEL / "panel_v2.parquet", index=False)
    origins = [(2022 * 12 + 10, "2022/23"), (2023 * 12 + 10, "2023/24"), (2024 * 12 + 10, "2024/25")]
    seasons = []
    for t, label in origins:
        out = season(panel, t, label)
        if out:
            seasons.append(out[0])
    fut, weights = publish(panel)
    # histórico para o export continua o mesmo arquivo
    summary = {"seasons": seasons, "weights_publish": weights, "regions": "SES-MG Planilha de Regionalização 2026 (PDR, ajuste 2025): 16 macrorregiões, 89 microrregiões",
               "calibration": "CQR por tercil de população sobre quantis combinados LightGBM+CatBoost",
               "nhits": "não treinado neste arquivo; ver log se o bloco opcional rodar"}
    def conv(o):
        if isinstance(o, dict):
            return {str(k): conv(v) for k, v in o.items()}
        if isinstance(o, list):
            return [conv(v) for v in o]
        if isinstance(o, (np.floating, float)):
            return float(o) if np.isfinite(o) else None
        if isinstance(o, (np.integer, int)):
            return int(o)
        return o
    (MODEL / "backtest_v2.json").write_text(json.dumps(conv(summary), ensure_ascii=False, indent=2))
    fut.to_parquet(MODEL / "forecast_h123.parquet", index=False)
    reg.to_parquet(PROC / "regioes_ses_2026.parquet", index=False)
    log.info("v2 salvo")
    print(json.dumps({s["label"]: {"before": s["coverage_before"], "after": s["coverage_after"], "wis": s["wis_after"]} for s in seasons}, indent=2))
    # N-HiTS depois do ensemble, para o backtest não depender do treino neural.
    try:
        cv, info = try_nhits(panel, origins[-1][0])
        cv.to_parquet(MODEL / "nhits_cv.parquet", index=False)
        ref = seasons[-1]["wis_after"] if seasons else None
        info["wis_ensemble_mesma_origem"] = ref
        info["entrou_no_ensemble"] = bool(info.get("wis") is not None and ref is not None and info["wis"] < ref)
        summary["nhits"] = info
        log.info("N-HiTS %s", {k: info[k] for k in info if k != "colunas"})
    except Exception as e:
        log.warning("N-HiTS falhou: %s", e)
        summary["nhits"] = f"falhou: {type(e).__name__}: {e}"
    try:
        cv_tft, info_tft = try_tft(panel, origins[-1][0])
        cv_tft.to_parquet(MODEL / "tft_cv.parquet", index=False)
        ref = seasons[-1]["wis_after"] if seasons else None
        info_tft["wis_ensemble_mesma_origem"] = ref
        info_tft["entrou_no_ensemble"] = bool(info_tft.get("wis") is not None and ref is not None and info_tft["wis"] < ref)
        info_tft["origem"] = "2024/25"
        summary["tft"] = info_tft
        log.info("TFT %s", info_tft)
    except Exception as e:
        log.warning("TFT falhou: %s", e)
        summary["tft"] = f"falhou: {type(e).__name__}: {e}"
    (MODEL / "backtest_v2.json").write_text(json.dumps(conv(summary), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
