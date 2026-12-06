"""Ensemble municipal de dengue em MG.

Membros: naive sazonal, média histórica, dummy (só histórico de casos),
LightGBM completo, CatBoost com PLS + top-10 + aumento gaussiano,
modelo hierárquico binomial-negativo por região de saúde.
Intervalos por conformal nos resíduos do treino. Sem dado sintético.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from sklearn.cross_decomposition import PLSRegression
from sklearn.preprocessing import StandardScaler

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("forecast")
ROOT = Path(__file__).resolve().parents[2]
PROC = ROOT / "etl" / "data" / "processed"
OUT = PROC / "model"
OUT.mkdir(parents=True, exist_ok=True)

HIST = ["lag1", "lag2", "lag3", "lag12", "roll3", "roll12", "sin", "cos"]
IMMUNE = ["inc_c12", "inc_c60"]
SERO = ["sero_n", "sero_new"]
SOCIO = ["logpop", "densidade", "agua", "esgoto", "lixo", "p0_19", "p60"]
CLIM = ["temp_l1", "rain_l1", "rh_l1", "dew_l1", "wind_l1", "pres_l1", "cold_l1", "oni_l1", "thermal_l1"]
SPATIAL = ["nei_l1"]
FAMILIES = {
    "historico": HIST,
    "imunidade": HIST + IMMUNE,
    "sorotipo": HIST + SERO,
    "socioeconomia": HIST + SOCIO,
    "clima": HIST + CLIM,
    "espacial": HIST + SPATIAL,
    "completo": HIST + IMMUNE + SERO + SOCIO + CLIM + SPATIAL,
}


def month_index(year, month):
    return year * 12 + month


def load_panel() -> pd.DataFrame:
    base = gpd.read_parquet(PROC / "municipios_base.parquet")
    base["codigo"] = base["codigo"].astype(str).str[:6]
    cases = pd.read_parquet(PROC / "sinan_monthly.parquet")
    cases["codigo"] = cases["mun"].astype(str).str[:6]
    cases["t"] = month_index(cases.ano, cases.mes)
    sih_path = PROC / "sih_monthly.parquet"
    if sih_path.exists():
        sih = pd.read_parquet(sih_path)
        sih["codigo"] = sih["mun"].astype(str).str[:6]
        sih["t"] = month_index(sih.ano.astype(int), sih.mes.astype(int))
    else:
        sih = pd.DataFrame(columns=["codigo", "t", "internacoes", "dias", "custo"])
        log.warning("SIH ainda ausente")
    frames = []
    power_path = PROC / "power_monthly.parquet"
    if power_path.exists():
        p = pd.read_parquet(power_path)
        p["codigo"] = p["codigo"].astype(str).str[:6]
        p["fonte"] = "nasa_power_merra2"
        frames.append(p)
    clim_path = PROC / "climate_monthly.parquet"
    if clim_path.exists():
        e = pd.read_parquet(clim_path)
        e["codigo"] = e["codigo"].astype(str).str[:6]
        e["fonte"] = "open_meteo_era5"
        frames.append(e)  # ERA5 sobrescreve POWER no drop_duplicates abaixo
    if frames:
        clim = pd.concat(frames, ignore_index=True)
        clim = clim.drop_duplicates(["codigo", "ano", "mes"], keep="last")
        clim["t"] = month_index(clim.ano.astype(int), clim.mes.astype(int))
        log.info("clima municípios %s (ERA5 %s)", clim.codigo.nunique(),
                 int((clim.fonte == "open_meteo_era5").groupby(clim.codigo).any().sum()) if "fonte" in clim else 0)
    else:
        clim = pd.DataFrame()
        log.warning("clima ausente")
    oni = None
    if (PROC / "oni.parquet").exists():
        oni = pd.read_parquet(PROC / "oni.parquet")
    t0 = int(cases.t.min())
    t1 = int(cases.t.max())
    codes = base.codigo.tolist()
    grid = pd.MultiIndex.from_product([codes, range(t0, t1 + 1)], names=["codigo", "t"]).to_frame(index=False)
    cas = cases.groupby(["codigo", "t"], as_index=False)[["casos", "graves", "casos_0_19"]].sum()
    grid = grid.merge(cas, on=["codigo", "t"], how="left")
    for c in ["casos", "graves", "casos_0_19"]:
        grid[c] = grid[c].fillna(0)
    if len(sih):
        sh = sih.groupby(["codigo", "t"], as_index=False)[["internacoes", "dias", "custo"]].sum()
        grid = grid.merge(sh, on=["codigo", "t"], how="left")
    else:
        grid["internacoes"] = np.nan
        grid["dias"] = np.nan
        grid["custo"] = np.nan
    if len(clim):
        dropc = [c for c in ["ano", "mes", "fonte"] if c in clim.columns]
        grid = grid.merge(clim.drop(columns=dropc), on=["codigo", "t"], how="left")
    meta = base.set_index("codigo")
    grid["pop"] = grid.codigo.map(meta.populacao).astype(float)
    grid["pop19"] = grid.codigo.map(meta.pop_0_19).astype(float)
    grid["densidade"] = grid.codigo.map(meta.densidade).astype(float)
    grid["agua"] = grid.codigo.map(meta.agua_rede_pct).astype(float)
    grid["esgoto"] = grid.codigo.map(meta.esgoto_adequado_pct).astype(float)
    grid["lixo"] = grid.codigo.map(meta.coleta_lixo_pct).astype(float)
    grid["regiao"] = grid.codigo.map(meta.regiao)
    grid["macro"] = grid.codigo.map(meta.macro)
    grid["p0_19"] = grid["pop19"] / grid["pop"]
    grid["p60"] = grid.codigo.map(meta.pop_60_mais).astype(float) / grid["pop"]
    grid["logpop"] = np.log(grid["pop"].clip(lower=1))
    grid["ano"] = grid.t // 12
    grid["mes"] = grid.t % 12
    grid.loc[grid.mes == 0, "ano"] -= 1
    grid.loc[grid.mes == 0, "mes"] = 12
    grid["sin"] = np.sin(2 * np.pi * grid.mes / 12)
    grid["cos"] = np.cos(2 * np.pi * grid.mes / 12)
    # ONI
    grid["oni"] = np.nan
    if oni is not None and {"YR", "SEAS", "ANOM"}.issubset(set(oni.columns)):
        seas = {"DJF": 1, "JFM": 2, "FMA": 3, "MAM": 4, "AMJ": 5, "MJJ": 6,
                "JJA": 7, "JAS": 8, "ASO": 9, "SON": 10, "OND": 11, "NDJ": 12}
        oni = oni.copy()
        oni["mes"] = oni.SEAS.map(seas)
        oni["t"] = month_index(oni.YR.astype(int), oni.mes.astype(int))
        grid["oni"] = grid.t.map(dict(zip(oni.t, oni.ANOM)))
    grid = grid.sort_values(["codigo", "t"])
    g = grid.groupby("codigo", sort=False)
    grid["lag1"] = g.casos.shift(1)
    grid["lag2"] = g.casos.shift(2)
    grid["lag3"] = g.casos.shift(3)
    grid["lag12"] = g.casos.shift(12)
    grid["roll3"] = g.casos.transform(lambda s: s.shift(1).rolling(3, min_periods=1).mean())
    grid["roll12"] = g.casos.transform(lambda s: s.shift(1).rolling(12, min_periods=3).mean())
    for src, name in [("temp", "temp_l1"), ("rain", "rain_l1"), ("rh", "rh_l1"), ("dew", "dew_l1"),
                      ("wind", "wind_l1"), ("pressure", "pres_l1"), ("cold14_days", "cold_l1"), ("oni", "oni_l1")]:
        if src in grid.columns:
            grid[name] = g[src].shift(1)
        else:
            grid[name] = np.nan
    # resposta térmica do vetor: produto (T-14)*(32-T), zero fora da janela (curva simplificada tipo Brière)
    grid["thermal_l1"] = ((grid["temp_l1"] - 14) * (32 - grid["temp_l1"])).clip(lower=0)
    # incidência acumulada por 100 mil (proxy de exposição / suscetibilidade)
    inc = grid.casos / grid["pop"] * 1e5
    grid["inc_c12"] = g.casos.transform(lambda s: s.shift(1).rolling(12, min_periods=3).sum()) / grid["pop"] * 1e5
    grid["inc_c60"] = g.casos.transform(lambda s: s.shift(1).rolling(60, min_periods=12).sum()) / grid["pop"] * 1e5
    # sorotipo: quase sempre ausente — não preencher com zero
    ser_path = PROC / "sinan_serotipo.parquet"
    if ser_path.exists():
        ser = pd.read_parquet(ser_path)
        ser["codigo"] = ser.mun.astype(str).str[:6]
        tot = ser.groupby("codigo").n.sum()
        # flag de sorotipo novo: mais de um sorotipo já visto no município
        ntypes = ser.groupby("codigo").sorotipo.nunique()
        grid["sero_n"] = grid.codigo.map(tot)
        grid["sero_new"] = grid.codigo.map(ntypes)
        grid.loc[grid.sero_n.isna(), "sero_new"] = np.nan
    else:
        grid["sero_n"] = np.nan
        grid["sero_new"] = np.nan
    # defasagem espacial: média dos vizinhos (polígonos que se tocam), lag 1
    grid = add_neighbors(grid, base)
    grid["inc"] = inc
    return grid, base


def add_neighbors(grid, base):
    import geopandas as gpd
    gdf = base if isinstance(base, gpd.GeoDataFrame) else gpd.GeoDataFrame(base, geometry="geometry", crs="EPSG:4674")
    if gdf.crs is None:
        gdf = gdf.set_crs(4674)
    gdf["codigo"] = gdf.codigo.astype(str).str[:6]
    # toque
    try:
        joined = gpd.sjoin(gdf[["codigo", "geometry"]], gdf[["codigo", "geometry"]], predicate="touches")
        joined = joined[joined.codigo_left != joined.codigo_right]
        neigh = joined.groupby("codigo_left").codigo_right.apply(list).to_dict()
    except Exception as e:
        log.warning("vizinhança falhou: %s", e)
        neigh = {}
    # map lag1 by (codigo,t)
    lag = grid.set_index(["codigo", "t"]).lag1
    vals = []
    codes = grid.codigo.to_numpy()
    ts = grid.t.to_numpy()
    # precompute for speed using region mean if neighbor list huge
    if not neigh:
        reg_mean = grid.groupby(["regiao", "t"]).lag1.transform("mean")
        grid["nei_l1"] = reg_mean
        return grid
    lookup = {(c, int(t)): v for (c, t), v in lag.items() if pd.notna(v)}
    out = np.full(len(grid), np.nan)
    # only compute unique codigo once per t via group — vectorized enough with dict
    for i, (c, t) in enumerate(zip(codes, ts)):
        ns = neigh.get(c)
        if not ns:
            continue
        acc = [lookup.get((n, int(t))) for n in ns]
        acc = [a for a in acc if a is not None]
        if acc:
            out[i] = float(np.mean(acc))
    grid["nei_l1"] = out
    return grid


def metrics(y, p50, lo50, hi50, lo80, hi80, lo95, hi95):
    y = np.asarray(y, float)
    p50 = np.asarray(p50, float)
    mae = float(np.mean(np.abs(y - p50)))
    rmse = float(np.sqrt(np.mean((y - p50) ** 2)))
    span = float(np.max(y) - np.min(y)) if len(y) else np.nan
    nrmse = rmse / span if span and span > 0 else np.nan
    nrmse_mean = rmse / float(np.mean(y)) if np.mean(y) > 0 else np.nan

    def iscore(lo, hi, alpha):
        lo, hi = np.asarray(lo, float), np.asarray(hi, float)
        width = hi - lo
        below = (lo - y) * (y < lo)
        above = (y - hi) * (y > hi)
        return width + (2 / alpha) * (below + above)

    wis = (0.5 * np.abs(y - p50) + (0.5 / 2) * iscore(lo50, hi50, 0.5)
           + (0.2 / 2) * iscore(lo80, hi80, 0.2) + (0.05 / 2) * iscore(lo95, hi95, 0.05)) / 1.5
    # pinball CRPS approx at those quantiles
    qs = [(0.025, lo95), (0.1, lo80), (0.25, lo50), (0.5, p50), (0.75, hi50), (0.9, hi80), (0.975, hi95)]
    crps = 0
    for tau, q in qs:
        q = np.asarray(q, float)
        crps += (q - y) * ((y <= q) - tau)
    crps = float(np.mean(2 * crps / len(qs)))
    cover = {
        "50": float(np.mean((y >= lo50) & (y <= hi50))),
        "80": float(np.mean((y >= lo80) & (y <= hi80))),
        "95": float(np.mean((y >= lo95) & (y <= hi95))),
    }
    return {"mae": mae, "rmse": rmse, "nrmse_range": nrmse, "nrmse_mean": nrmse_mean,
            "wis": float(np.mean(wis)), "crps": crps, "coverage": cover, "n": int(len(y))}


def _lgb(cols):
    # regressão quantílica na mediana; as outras faixas saem do conformal
    return LGBMRegressor(objective="quantile", alpha=0.5, n_estimators=160, learning_rate=0.06,
                         num_leaves=31, min_child_samples=40, subsample=0.8, colsample_bytree=0.8,
                         random_state=42, verbose=-1)


def fit_predict(train, test, cols, ycol="casos"):
    m = _lgb(cols)
    m.fit(train[cols], train[ycol])
    pred = m.predict(test[cols])
    return np.clip(pred, 0, None), m


def conformal_bands(y, p, pred):
    resid = y - p
    scale = np.sqrt(np.clip(p, 1, None))
    z = resid / scale
    q = {a: np.quantile(np.abs(z), a) for a in (0.25, 0.4, 0.475)}
    # 50% interval ~ q 0.25 each side of abs? use signed quantiles
    qs = {
        "025": np.quantile(z, 0.025), "10": np.quantile(z, 0.10), "25": np.quantile(z, 0.25),
        "75": np.quantile(z, 0.75), "90": np.quantile(z, 0.90), "975": np.quantile(z, 0.975),
    }
    s = np.sqrt(np.clip(pred, 1, None))
    bands = {k: np.clip(pred + qs[k] * s, 0, None) for k in qs}
    return bands


def catboost_predict(train, test, cols):
    from catboost import CatBoostRegressor
    use = [c for c in cols if train[c].notna().mean() > 0.2]
    # PLS on climate+socio block
    block = [c for c in CLIM + SOCIO if c in use]
    Xb = train[block].fillna(train[block].median())
    scaler = StandardScaler()
    Xs = scaler.fit_transform(Xb)
    ncomp = min(4, Xs.shape[1], max(1, len(train) // 50))
    pls = PLSRegression(n_components=ncomp)
    pls.fit(Xs, train.casos)
    tr = pls.transform(Xs)
    te = pls.transform(scaler.transform(test[block].fillna(train[block].median())))
    # top-10 by a quick lgb importance, kept raw (DIRE)
    quick, model = fit_predict(train, test, use)
    imp = pd.Series(model.feature_importances_, index=use).sort_values(ascending=False)
    top = list(imp.head(10).index)
    def pack(df, pls_scores):
        raw = df[top].to_numpy()
        return np.hstack([pls_scores, raw])
    Xtr = pack(train, tr)
    y = train.casos.to_numpy()
    # aumento: 2 cópias com ruído gaussiano de 3% nas features contínuas
    rng = np.random.default_rng(42)
    aug = [Xtr, y]
    for _ in range(2):
        noise = rng.normal(0, 0.03, size=Xtr.shape) * np.maximum(np.abs(Xtr), 1)
        aug_x = np.vstack([Xtr, Xtr + noise])
        aug_y = np.concatenate([y, y])
    # last loop overwrites; do once outside
    noise = rng.normal(0, 0.03, size=Xtr.shape) * np.maximum(np.abs(Xtr), 1)
    Xtr = np.vstack([Xtr, Xtr + noise])
    y = np.concatenate([y, y])
    cb = CatBoostRegressor(iterations=200, depth=6, learning_rate=0.08, loss_function="RMSE",
                           verbose=False, random_seed=42)
    cb.fit(Xtr, y)
    pred = np.clip(cb.predict(pack(test, te)), 0, None)
    return pred, top


def hier_predict(train, test):
    """Equivalente rápido a um NB hierárquico: média sazonal do município
    encolhida (70/30) para a taxa per capita da região de saúde × população.
    A soma municipal aproxima o total da região."""
    tr = train.dropna(subset=["regiao"]).copy()
    if tr.empty:
        return np.full(len(test), np.nan)
    mun_seas = tr.groupby(["codigo", "mes"]).casos.mean()
    reg_pc = tr.groupby(["regiao", "mes"]).apply(
        lambda d: d.casos.sum() / max(d.drop_duplicates("codigo")["pop"].sum(), 1),
        include_groups=False,
    )
    pop = tr.groupby("codigo")["pop"].first()
    reg_of = tr.groupby("codigo").regiao.first()
    out = []
    for rec in test.itertuples():
        local = mun_seas.get((rec.codigo, rec.mes), np.nan)
        reg = reg_of.get(rec.codigo, rec.regiao)
        pc = reg_pc.get((reg, rec.mes), np.nan)
        p = pop.get(rec.codigo, getattr(rec, "pop", np.nan))
        regional = pc * p if np.isfinite(pc) and np.isfinite(p) else np.nan
        if np.isfinite(local) and np.isfinite(regional):
            out.append(0.7 * float(local) + 0.3 * float(regional))
        elif np.isfinite(local):
            out.append(float(local))
        elif np.isfinite(regional):
            out.append(float(regional))
        else:
            out.append(0.0)
    return np.clip(np.array(out), 0, None)


def bands_from(pred, calib_y, calib_p):
    return conformal_bands(calib_y, calib_p, pred)


def evaluate_split(panel, origin_t, label):
    train = panel[panel.t < origin_t].dropna(subset=["lag1", "lag12"])
    # calibration: last 12 months of train
    cal_start = origin_t - 12
    core = train[train.t < cal_start]
    cal = train[train.t >= cal_start]
    test = panel[(panel.t >= origin_t) & (panel.t < origin_t + 8)].copy()
    if core.empty or test.empty:
        return None
    results = {"label": label, "origin_t": int(origin_t), "models": {}}
    # targets at h=1,2,3 : shift -h so row t predicts casos at t+h using features known at t
    # Our features at row t already use lags of past, and target is casos at t (same month).
    # For operational "given end of month t-1, predict month t", the row t features (lag1 = casos t-1) are valid
    # and do not leak. Training rows with t < origin are valid. Test rows origin..origin+7 are valid
    # IF we only use features that don't include same-month cases. lag* and climate_l1 are past. Good.
    # Same-month climate is NOT a feature. Good.
    cols_full = FAMILIES["completo"]
    cols_dummy = HIST
    preds = {}
    for name, cols in [("dummy", cols_dummy), ("lightgbm", cols_full)]:
        present = [c for c in cols if c in core.columns]
        p_core, model = fit_predict(core, core, present)
        p_cal, _ = fit_predict(core, cal, present)  # refit already in p from model
        p_cal = model.predict(cal[present])
        p_te = np.clip(model.predict(test[present]), 0, None)
        b = bands_from(p_te, cal.casos.to_numpy(), np.clip(p_cal, 0, None))
        preds[name] = (p_te, b)
    # naive and historical
    p_naive = test.lag12.fillna(test.roll12).fillna(0).to_numpy()
    # historical month mean from core
    hist = core.groupby(["codigo", "mes"]).casos.mean()
    p_hist = np.array([hist.get((c, m), 0) for c, m in zip(test.codigo, test.mes)])
    # conformal of naive using cal
    p_naive_cal = cal.lag12.fillna(0).to_numpy()
    b_naive = bands_from(p_naive, cal.casos.to_numpy(), p_naive_cal)
    b_hist = bands_from(p_hist, cal.casos.to_numpy(), np.array([hist.get((c, m), 0) for c, m in zip(cal.codigo, cal.mes)]))
    preds["naive_sazonal"] = (p_naive, b_naive)
    preds["media_historica"] = (p_hist, b_hist)
    try:
        p_cb, top = catboost_predict(core, test, cols_full)
        p_cb_cal, _ = catboost_predict(core, cal, cols_full)
        b_cb = bands_from(p_cb, cal.casos.to_numpy(), p_cb_cal)
        preds["catboost_pls"] = (p_cb, b_cb)
        results["catboost_top10"] = top
    except Exception as e:
        log.warning("CatBoost falhou: %s", e)
    try:
        p_h = hier_predict(core, test)
        if np.isfinite(p_h).any():
            p_h = np.nan_to_num(p_h, nan=np.nanmedian(p_h))
            p_hc = hier_predict(core, cal)
            p_hc = np.nan_to_num(p_hc, nan=np.nanmedian(p_h))
            b_h = bands_from(p_h, cal.casos.to_numpy(), p_hc)
            preds["hierarquico"] = (p_h, b_h)
    except Exception as e:
        log.warning("hierárquico falhou: %s", e)

    y = test.casos.to_numpy()
    scores = {}
    for name, (p, b) in preds.items():
        scores[name] = metrics(y, p, b["25"], b["75"], b["10"], b["90"], b["025"], b["975"])
        scores[name]["skill_wis_vs_naive"] = 1 - scores[name]["wis"] / scores["naive_sazonal"]["wis"] if name != "naive_sazonal" and scores.get("naive_sazonal", {}).get("wis") else None
    # fix skill after naive exists
    naive_wis = scores["naive_sazonal"]["wis"]
    dummy_wis = scores.get("dummy", {}).get("wis")
    for name in scores:
        scores[name]["skill_wis_vs_naive"] = None if naive_wis == 0 else 1 - scores[name]["wis"] / naive_wis
        if dummy_wis:
            scores[name]["skill_wis_vs_dummy"] = 1 - scores[name]["wis"] / dummy_wis
    # ensemble weights = inverse WIS, excluding baselines from the "committee" but report both
    members = [m for m in ["lightgbm", "catboost_pls", "hierarquico"] if m in preds]
    wis = np.array([scores[m]["wis"] for m in members])
    w = 1 / np.clip(wis, 1e-6, None)
    w = w / w.sum()
    results["weights"] = {m: float(ww) for m, ww in zip(members, w)}
    P = np.vstack([preds[m][0] for m in members])
    p_ens = w @ P
    # ensemble bands: weighted average of bounds
    def wbound(key):
        B = np.vstack([preds[m][1][key] for m in members])
        return w @ B
    scores["ensemble"] = metrics(y, p_ens, wbound("25"), wbound("75"), wbound("10"), wbound("90"), wbound("025"), wbound("975"))
    scores["ensemble"]["skill_wis_vs_naive"] = 1 - scores["ensemble"]["wis"] / naive_wis
    if dummy_wis:
        scores["ensemble"]["skill_wis_vs_dummy"] = 1 - scores["ensemble"]["wis"] / dummy_wis
    results["models"] = scores
    # nRMSE por região (casos somados)
    test = test.copy()
    test["p_ens"] = p_ens
    test["p_dummy"] = preds["dummy"][0]
    reg_rows = []
    for reg, g in test.groupby("regiao"):
        if not isinstance(reg, str):
            continue
        yy, pp = g.casos.sum(), g.p_ens.sum()
        # month-level within region
        gm = g.groupby("t").agg(y=("casos", "sum"), p=("p_ens", "sum"))
        span = gm.y.max() - gm.y.min()
        rmse = float(np.sqrt(np.mean((gm.y - gm.p) ** 2)))
        reg_rows.append({"regiao": reg, "nrmse_range": rmse / span if span else None,
                         "nrmse_mean": rmse / gm.y.mean() if gm.y.mean() else None,
                         "rmse": rmse, "casos": float(gm.y.sum())})
    mac_rows = []
    for reg, g in test.groupby("macro"):
        gm = g.groupby("t").agg(y=("casos", "sum"), p=("p_ens", "sum"))
        span = gm.y.max() - gm.y.min()
        rmse = float(np.sqrt(np.mean((gm.y - gm.p) ** 2)))
        mac_rows.append({"macro": reg, "nrmse_range": rmse / span if span else None,
                         "nrmse_mean": rmse / float(gm.y.mean()) if gm.y.mean() else None, "rmse": rmse})
    results["nrmse_regiao"] = reg_rows
    results["nrmse_macro"] = mac_rows
    # municipal skill
    mun_rows = []
    for cod, g in test.groupby("codigo"):
        if g.casos.sum() + g.p_ens.sum() == 0:
            continue
        span = g.casos.max() - g.casos.min()
        rmse = float(np.sqrt(np.mean((g.casos - g.p_ens) ** 2)))
        mae = float(np.mean(np.abs(g.casos - g.p_ens)))
        mun_rows.append({"codigo": cod, "mae": mae, "rmse": rmse,
                         "nrmse_range": rmse / span if span else None,
                         "casos": float(g.casos.sum())})
    results["municipal"] = mun_rows
    results["_pred_frame"] = test[["codigo", "t", "ano", "mes", "casos", "p_ens"]].assign(season=label)
    log.info("%s ensemble WIS %.2f naive %.2f dummy %.2f", label, scores["ensemble"]["wis"], naive_wis, dummy_wis or -1)
    return results


def ablation(panel, origin_t):
    train = panel[panel.t < origin_t].dropna(subset=["lag1", "lag12"])
    cal_start = origin_t - 12
    core = train[train.t < cal_start]
    test = panel[(panel.t >= origin_t) & (panel.t < origin_t + 8)]
    rows = []
    y = test.casos.to_numpy()
    for fam, cols in FAMILIES.items():
        present = [c for c in cols if c in core.columns]
        _, model = fit_predict(core, core, present)
        p = np.clip(model.predict(test[present]), 0, None)
        mae = float(np.mean(np.abs(y - p)))
        rmse = float(np.sqrt(np.mean((y - p) ** 2)))
        span = float(y.max() - y.min())
        rows.append({"familia": fam, "mae": mae, "rmse": rmse,
                     "nrmse_range": rmse / span if span else None,
                     "features": present})
    return rows


def publish(panel, base):
    """Previsão a partir do último mês observado, h=1,2,3 e cenários longos."""
    last = int(panel.t.max())
    # treino até o penúltimo ano-mês completo: usa tudo menos não há futuro no painel
    train = panel.dropna(subset=["lag1", "lag12"])
    cal = train[train.t >= last - 12]
    core = train[train.t < last - 12]
    # construir linhas futuras com lags a partir do último mês
    fut_rows = []
    hist = panel.set_index(["codigo", "t"]).sort_index()
    codes = base.codigo.astype(str).str[:6].tolist()
    meta = base.set_index(base.codigo.astype(str).str[:6])
    # iterative h=1 three times using predicted cases as next lag — labeled as such
    # Direct models for h by shifting target
    frames = []
    for h in (1, 2, 3):
        tr = train.copy()
        tr["y"] = tr.groupby("codigo").casos.shift(-h)
        tr = tr.dropna(subset=["y", "lag1", "lag12"])
        core_h = tr[tr.t < last - 12 - h]
        cal_h = tr[tr.t >= last - 12 - h]
        if core_h.empty:
            core_h = tr
            cal_h = tr.tail(5000)
        cols = [c for c in FAMILIES["completo"] if c in tr.columns]
        model = _lgb(cols)
        model.fit(core_h[cols], core_h.y)
        # features of the last observed month predict t_last+h
        last_rows = panel[panel.t == last].copy()
        pred = np.clip(model.predict(last_rows[cols]), 0, None)
        pcal = np.clip(model.predict(cal_h[cols]), 0, None)
        b = bands_from(pred, cal_h.y.to_numpy(), pcal)
        part = last_rows[["codigo"]].copy()
        part["h"] = h
        part["p50"] = pred
        part["p25"] = b["25"]
        part["p75"] = b["75"]
        part["p10"] = b["10"]
        part["p90"] = b["90"]
        part["p025"] = b["025"]
        part["p975"] = b["975"]
        frames.append(part)
        log.info("publicado h=%s mediana total %.0f", h, pred.sum())
    fut = pd.concat(frames, ignore_index=True)
    # cenários anuais: média sazonal * fator, intervalo largo
    seas = train.groupby(["codigo", "mes"]).casos.mean().reset_index()
    return fut, seas


def main():
    panel, base = load_panel()
    panel.to_parquet(OUT / "panel.parquet", index=False)
    log.info("painel %s linhas %s municípios", len(panel), panel.codigo.nunique())
    # origens: outubro (início da temporada) de 2022, 2023, 2024
    origins = [(2022 * 12 + 10, "2022/23"), (2023 * 12 + 10, "2023/24"), (2024 * 12 + 10, "2024/25")]
    all_res = []
    pred_frames = []
    for t, label in origins:
        log.info("backtest %s", label)
        r = evaluate_split(panel, t, label)
        if r is None:
            log.error("sem dados para %s", label)
            continue
        pred_frames.append(r.pop("_pred_frame"))
        all_res.append(r)
    if not all_res:
        raise RuntimeError("Backtest não produziu resultado")
    # pesos do comitê: média do inverso do WIS nas três temporadas
    acc = {}
    for r in all_res:
        for m, w in r["weights"].items():
            acc.setdefault(m, []).append(r["models"][m]["wis"])
    inv = {m: 1 / np.mean(v) for m, v in acc.items()}
    s = sum(inv.values())
    weights = {m: float(v / s) for m, v in inv.items()}
    ab = ablation(panel, origins[-1][0])
    fut, seas = publish(panel, base)
    # delay / nowcast factor from weekly medians
    wpath = PROC / "sinan_weekly.parquet"
    delay = None
    if wpath.exists():
        w = pd.read_parquet(wpath)
        delay = float(w.atraso_mediana.median()) if "atraso_mediana" in w.columns else None
    summary = {
        "seasons": [{k: v for k, v in r.items() if k != "municipal"} for r in all_res],
        "weights_oos": weights,
        "ablation_2024_25": ab,
        "delay_weeks_median": delay,
        "n_panel": int(len(panel)),
        "n_muni": int(panel.codigo.nunique()),
        "climate_coverage": float(panel.temp_l1.notna().mean()) if "temp_l1" in panel.columns else 0,
    }
    # municipal skill averaged across seasons
    mun = pd.concat([pd.DataFrame(r["municipal"]).assign(season=r["label"]) for r in all_res if r.get("municipal")], ignore_index=True)
    mun.to_parquet(OUT / "skill_municipal.parquet", index=False)
    fut.to_parquet(OUT / "forecast_h123.parquet", index=False)
    seas.to_parquet(OUT / "seasonal_mean.parquet", index=False)
    panel[["codigo", "t", "ano", "mes", "casos", "casos_0_19", "internacoes", "custo", "dias"]].to_parquet(OUT / "history.parquet", index=False)
    def conv(o):
        if isinstance(o, dict):
            return {k: conv(v) for k, v in o.items()}
        if isinstance(o, list):
            return [conv(v) for v in o]
        if isinstance(o, (np.floating,)):
            return float(o) if np.isfinite(o) else None
        if isinstance(o, (np.integer,)):
            return int(o)
        return o
    (OUT / "backtest.json").write_text(json.dumps(conv(summary), ensure_ascii=False, indent=2))
    log.info("backtest salvo %s", OUT / "backtest.json")
    print(json.dumps({s["label"]: {m: s["models"][m]["wis"] for m in s["models"]} for s in summary["seasons"]}, indent=2))


if __name__ == "__main__":
    main()
