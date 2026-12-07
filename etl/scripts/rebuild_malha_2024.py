"""Reconstrói as geometrias municipais do Dengue-MG a partir da Malha Municipal 2024 do IBGE.

Causa do problema anterior: ingest_ibge.py e build_map_aggregates.py aplicavam
shapely.simplify(0.002°, preserve_topology=True) (~220 m), o que reduziu João
Monlevade de 1.808 para 38 vértices (Hausdorff ≈ 195 m, aparência de “estrela”).

Fonte: IBGE, Malha Municipal 2024, SIRGAS 2000 (EPSG:4674).
Reprojeção para EPSG:4326 (a diferença SIRGAS 2000 / WGS 84 é desprezível nesta escala).
Simplificação com shapely.coverage_simplify, que preserva fronteiras comuns.

Saídas:
  public/data/mg.geojson              — todos os 853, tolerância de visão estadual
  public/data/limites/<ibge6>.json    — detalhe alto, carregado ao selecionar o município
  public/data/macro.geojson           — 16 macrorregiões, dissolvidas da mesma malha
  public/data/regioes.geojson         — 89 regiões, dissolvidas da mesma malha
  public/data/malha_meta.json         — fonte, CRS, datas, IoU
  public/data/setores/<ibge6>.json    — recorte visual à malha 2024 (atributos do Censo 2022)

Uso:
  RAW_DIR=/workspace/malha-2024 python etl/scripts/rebuild_malha_2024.py
  (requer geopandas, shapely>=2.1). Baixa a malha se o zip não estiver em RAW_DIR.
"""
from __future__ import annotations

import gzip
import json
import math
import os
import urllib.request
import zipfile
from datetime import date
from pathlib import Path

import geopandas as gpd
import numpy as np
import shapely
from shapely.geometry import mapping, shape
from shapely.ops import unary_union
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / "public" / "data"
RAW = Path(os.environ.get("RAW_DIR", "/workspace/malha-2024"))
STATE_TOL = float(os.environ.get("STATE_TOL", "0.0005"))   # ~55 m, visão estadual
DETAIL_TOL = float(os.environ.get("DETAIL_TOL", "0.0001")) # ~11 m, município selecionado
SOURCE_URL = "https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_municipais/municipio_2024/UFs/MG/MG_Municipios_2024.zip"
SOURCE_DATE = "2025-04-29"  # Last-Modified no geoftp


def verts(g) -> int:
    if g is None or g.is_empty:
        return 0
    if g.geom_type == "Polygon":
        return sum(len(r.coords) for r in [g.exterior, *g.interiors])
    if g.geom_type == "MultiPolygon":
        return sum(verts(p) for p in g.geoms)
    return 0


def clean(g, precision=1e-6):
    if g is None or g.is_empty:
        return None
    g = shapely.set_precision(make_valid(g), precision)
    if g is None or g.is_empty:
        return None
    if g.geom_type == "GeometryCollection":
        parts = [p for p in g.geoms if p.geom_type in ("Polygon", "MultiPolygon") and not p.is_empty]
        if not parts:
            return None
        g = unary_union(parts)
    return g


def bbox(g):
    minx, miny, maxx, maxy = g.bounds
    return [round(minx, 5), round(miny, 5), round(maxx, 5), round(maxy, 5)]


def iou(a, b) -> float:
    u = a.union(b).area
    return float(a.intersection(b).area / u) if u else 0.0


def ensure_zip() -> Path:
    RAW.mkdir(parents=True, exist_ok=True)
    z = RAW / "MG_Municipios_2024.zip"
    if not z.exists():
        print("baixando", SOURCE_URL)
        urllib.request.urlretrieve(SOURCE_URL, z)
    return z


def load_official() -> gpd.GeoDataFrame:
    z = ensure_zip()
    gdf = gpd.read_file(f"zip://{z}")
    if str(gdf.crs).upper() not in {"EPSG:4674", "EPSG:4674"} and gdf.crs and gdf.crs.to_epsg() != 4674:
        print("aviso: CRS de origem é", gdf.crs, "— reprojetando de qualquer forma via 4674 se possível")
    print("malha oficial", len(gdf), "CRS", gdf.crs)
    gdf = gdf.to_crs(4326)
    gdf["codigo"] = gdf["CD_MUN"].astype(str).str[:6]
    if gdf["codigo"].duplicated().any():
        gdf = gdf.dissolve(by="codigo", as_index=False)
    return gdf


def coverage(geoms, tol):
    arr = np.array(geoms)
    out = shapely.coverage_simplify(arr, tolerance=tol, simplify_boundary=True)
    return [clean(g) or clean(o) for g, o in zip(out, geoms)]


def feature(props, geom):
    p = dict(props)
    p["bbox"] = bbox(geom)
    return {"type": "Feature", "geometry": mapping(geom), "properties": p}


def write_fc(path: Path, features):
    raw = json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")).encode()
    path.write_bytes(raw)
    return len(raw), len(gzip.compress(raw, 9))


def dissolve(mg_features, group_key: str):
    groups: dict[str, list] = {}
    stats: dict[str, dict] = {}
    keys_copy = (
        "pop", "proj3", "inc3", "risco", "anual", "taxa_internacao", "internacoes3",
        "agua", "esgoto", "lixo", "vuln", "densidade", "n_mun",
    )
    for feat in mg_features:
        p = feat["properties"]
        key = str(p[group_key])
        g = clean(shape(feat["geometry"]))
        if g is None:
            continue
        groups.setdefault(key, []).append(g)
        s = stats.setdefault(key, {"n": 0, "macros": set(), "regioes": set(), "props": []})
        s["n"] += 1
        s["props"].append(p)
        if p.get("macro"):
            s["macros"].add(p["macro"])
        if p.get("regiao"):
            s["regioes"].add(p["regiao"])
    features = []
    for key, geoms in groups.items():
        union = clean(unary_union(geoms))
        if union is None:
            raise SystemExit(f"união vazia para {group_key}={key}")
        s = stats[key]
        # soma/média a partir das propriedades já presentes em mg.geojson
        pop = sum(float(p["pop"] or 0) for p in s["props"])
        proj3 = sum(float(p["proj3"] or 0) for p in s["props"] if p.get("proj3") is not None)
        anual = sum(float(p["anual"] or 0) for p in s["props"] if p.get("anual") is not None)
        internacoes3 = sum(float(p["internacoes3"] or 0) for p in s["props"] if p.get("internacoes3") is not None)
        def wavg(field):
            num = den = 0.0
            for p in s["props"]:
                if p.get(field) is not None and p.get("pop"):
                    num += float(p[field]) * float(p["pop"])
                    den += float(p["pop"])
            return round(num / den, 1) if den else None
        inc3 = round(proj3 / pop * 1e5, 1) if pop else None
        if inc3 is None:
            risco = "sem_dado"
        elif inc3 < 50:
            risco = "baixo"
        elif inc3 < 150:
            risco = "moderado"
        elif inc3 < 400:
            risco = "alto"
        else:
            risco = "muito_alto"
        agua, esgoto, lixo = wavg("agua"), wavg("esgoto"), wavg("lixo")
        vuln_vals = []
        for v in (agua, esgoto, lixo):
            if v is not None:
                vuln_vals.append(max(0.0, 100.0 - float(v)))
        props = {
            "codigo": key,
            "nome": key,
            "macro": key if group_key == "macro" else (next(iter(s["macros"])) if len(s["macros"]) == 1 else None),
            "regiao": key if group_key == "regiao" else None,
            "pop": int(round(pop)) if pop else None,
            "proj3": round(proj3, 1),
            "inc3": inc3,
            "risco": risco,
            "anual": round(anual, 1),
            "taxa_internacao": round(internacoes3 / proj3, 4) if proj3 else None,
            "internacoes3": round(internacoes3, 2),
            "agua": agua,
            "esgoto": esgoto,
            "lixo": lixo,
            "vuln": round(sum(vuln_vals) / len(vuln_vals), 2) if vuln_vals else None,
            "n_mun": s["n"],
            "nivel": group_key,
        }
        features.append(feature(props, union))
    return features


def clip_setores(official: dict[str, object]) -> dict:
    """Recorta os setores à malha 2024 para o desenho coincidir com o limite municipal.

    Os atributos (população etc.) continuam sendo os do Censo 2022. Em quase todos
    os municípios a malha 2022 já coincide com a de 2024; em uns poucos (inclui
    João Monlevade) houve ajuste de limite.
    """
    out_dir = PUB / "setores"
    changed = 0
    dropped = 0
    ious = {}
    for code, mun in official.items():
        path = out_dir / f"{code}.json"
        if not path.exists():
            continue
        fc = json.loads(path.read_text())
        # Só recorta se o união dos setores escapa do limite 2024 (ajuste de divisa).
        union = clean(unary_union([shape(f["geometry"]) for f in fc["features"]]), precision=1e-6)
        if union is not None and iou(union, mun) >= 0.99:
            ious[code] = iou(union, mun)
            continue
        new_feats = []
        for f in fc["features"]:
            g = clean(shape(f["geometry"]), precision=1e-5)
            if g is None:
                continue
            inter = clean(g.intersection(mun), precision=1e-5)
            if inter is None or inter.is_empty:
                # setor inteiramente fora do limite 2024 (ajuste de divisa)
                dropped += 1
                continue
            f = dict(f)
            f["geometry"] = mapping(inter)
            new_feats.append(f)
            changed += 1
        if new_feats:
            ug = clean(unary_union([shape(f["geometry"]) for f in new_feats]))
            if ug is not None:
                ious[code] = iou(ug, mun)
        raw = json.dumps({"type": "FeatureCollection", "features": new_feats}, ensure_ascii=False, separators=(",", ":"))
        path.write_text(raw, encoding="utf-8")
    return {"setores_recortados": changed, "setores_fora_do_limite_2024": dropped,
            "iou_min_apos_recorte": round(min(ious.values()), 6) if ious else None,
            "municipios_iou_lt_0_99": sorted(c for c, v in ious.items() if v < 0.99)}


def main() -> None:
    official = load_official()
    current = json.loads((PUB / "mg.geojson").read_text())
    props = {str(f["properties"]["codigo"]): f["properties"] for f in current["features"]}
    missing = [c for c in official["codigo"] if c not in props]
    extra = [c for c in props if c not in set(official["codigo"])]
    if missing or extra:
        raise SystemExit(f"código divergente da malha 2024: missing={missing[:10]} extra={extra[:10]}")

    geoms = [clean(g) for g in official.geometry.values]
    codes = official["codigo"].tolist()
    names = official["NM_MUN"].tolist()
    official_map = {c: g for c, g in zip(codes, geoms)}

    # métricas ANTES (geometria atualmente publicada)
    before = []
    for f in current["features"]:
        code = str(f["properties"]["codigo"])
        gc, go = clean(shape(f["geometry"])), official_map[code]
        before.append({"codigo": code, "iou": iou(go, gc), "v_off": verts(go), "v_cur": verts(gc)})

    state_geoms = coverage(geoms, STATE_TOL)
    detail_geoms = coverage(geoms, DETAIL_TOL)

    after_state, after_detail = [], []
    mg_feats, lim_dir = [], PUB / "limites"
    lim_dir.mkdir(parents=True, exist_ok=True)
    # limpa limites antigos
    for p in lim_dir.glob("*.json"):
        p.unlink()

    for code, name, go, gs, gd in zip(codes, names, geoms, state_geoms, detail_geoms):
        if gs is None or gd is None:
            raise SystemExit(f"geometria vazia após simplificar {code} {name}")
        p = props[code]
        # não arrastar bbox velho
        mg_feats.append(feature(p, gs))
        (lim_dir / f"{code}.json").write_text(
            json.dumps(feature({k: p[k] for k in ("codigo", "nome") if k in p}, gd), ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        after_state.append({"codigo": code, "nome": name, "iou": iou(go, gs), "v_off": verts(go), "v_state": verts(gs), "v_detail": verts(gd)})
        after_detail.append(iou(go, gd))

    raw, gz = write_fc(PUB / "mg.geojson", mg_feats)
    macro_feats = dissolve(mg_feats, "macro")
    reg_feats = dissolve(mg_feats, "regiao")
    mraw, mgz = write_fc(PUB / "macro.geojson", macro_feats)
    rraw, rgz = write_fc(PUB / "regioes.geojson", reg_feats)

    print("recortando setores à malha 2024…")
    clip_info = clip_setores(official_map)

    def dist(rows, key="iou"):
        xs = sorted(r[key] if isinstance(r, dict) else r for r in rows)
        n = len(xs)
        def q(p): return xs[min(n - 1, int(p * (n - 1)))]
        return {"n": n, "min": round(xs[0], 6), "p01": round(q(0.01), 6), "p05": round(q(0.05), 6),
                "median": round(q(0.5), 6), "mean": round(sum(xs) / n, 6), "max": round(xs[-1], 6),
                "n_lt_0_98": sum(1 for v in xs if v < 0.98), "n_lt_0_99": sum(1 for v in xs if v < 0.99)}

    mon_b = next(r for r in before if r["codigo"] == "313620")
    mon_a = next(r for r in after_state if r["codigo"] == "313620")
    meta = {
        "fonte": "IBGE, Malha Municipal 2024 (MG_Municipios_2024)",
        "fonte_url": SOURCE_URL,
        "data_fonte": SOURCE_DATE,
        "gerado_em": date.today().isoformat(),
        "crs_origem": "EPSG:4674 (SIRGAS 2000, geográfico)",
        "crs_armazenado": "EPSG:4326",
        "reprojecao": "4674 → 4326. SIRGAS 2000 e WGS 84 compartilham o elipsoide GRS80; a diferença é desprezível nesta escala (sub-metro).",
        "exibicao": "MapLibre GL usa Web Mercator (EPSG:3857) só na tela. A ~20°S, num município de ~14 km, a variação de escala é da ordem de 0,1% — não explica a forma distorcida anterior.",
        "simplificacao": {
            "metodo": "shapely.coverage_simplify (preserva fronteiras comuns entre municípios)",
            "tolerancia_estadual_graus": STATE_TOL,
            "tolerancia_detalhe_graus": DETAIL_TOL,
        },
        "municipios": 853,
        "tamanho_mg_geojson_mb": round(raw / 1e6, 2),
        "tamanho_mg_gzip_mb": round(gz / 1e6, 2),
        "tamanho_macro_mb": round(mraw / 1e6, 2),
        "tamanho_regioes_mb": round(rraw / 1e6, 2),
        "iou_antes": dist(before),
        "iou_depois_estadual": dist(after_state),
        "iou_depois_detalhe": dist(after_detail),
        "joao_monlevade_313620": {
            "antes": mon_b,
            "depois_estadual": {k: mon_a[k] for k in mon_a},
            "iou_detalhe": round(next(v for c, v in zip(codes, after_detail) if c == "313620"), 6),
        },
        "setores": clip_info,
        "observacao_setores": "Os setores censitários vêm da malha do Censo 2022. Em quase todos os municípios ela coincide com a Malha Municipal 2024; em uns poucos (entre eles João Monlevade) houve ajuste de limite. O desenho dos setores foi recortado ao limite 2024; os atributos permanecem os do Censo 2022. Não são casos observados.",
    }
    (PUB / "malha_meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: meta[k] for k in meta if k != "observacao_setores"}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
