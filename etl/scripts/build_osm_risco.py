"""Pontos de risco do OpenStreetMap (potenciais criadouros e pontos de concentração) para o Dengue-MG.

Gera public/data/osm/<ibge6>.json (GeoJSON por município: pontos por categoria e polígonos de
áreas comerciais/varejo) e acrescenta contagens por setor e por município em
public/data/usosolo/<ibge6>.json (chave "osm") e public/data/osm/meta.json.

Entrada: extrato Geofabrik da região Sudeste (ODbL), por exemplo
  https://download.geofabrik.de/south-america/brazil/sudeste/sudeste-<AAMMDD>.osm.pbf
Uso: PBF=/workspace/usosolo-etl/sudeste.osm.pbf python etl/scripts/build_osm_risco.py
"""
from __future__ import annotations

import json
import os
import re
from datetime import date
from pathlib import Path

import geopandas as gpd
import numpy as np
import osmium
import pandas as pd
import shapely
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "data" / "osm"
LU_OUT = ROOT / "public" / "data" / "usosolo"
PBF = Path(os.environ.get("PBF", "/workspace/usosolo-etl/sudeste.osm.pbf"))
RAW = Path(os.environ.get("RAW_DIR", "/workspace/setores-etl"))
MALHA = Path(os.environ.get("MALHA", "/workspace/malha-2024/MG_Municipios_2024.shp"))
W, S, E, N = -51.2, -23.0, -39.7, -14.1
CATS = ["onibus", "borracharia", "sucata", "cemiterio", "baldio", "obra", "posto", "lavajato", "comercial"]
RX_BORR = re.compile(r"borrachar", re.I)
RX_SUC = re.compile(r"ferro[\s-]*velho|sucata|desmanche|reciclag", re.I)


def classify(t) -> str | None:
    g = t.get
    if g("highway") == "bus_stop" or g("amenity") == "bus_station" or (g("public_transport") == "platform" and g("bus") == "yes"):
        return "onibus"
    name = g("name") or ""
    if g("shop") == "tyres" or (g("shop") in ("car_repair", "car_parts") and RX_BORR.search(name)) or RX_BORR.search(name):
        return "borracharia"
    if g("industrial") == "scrap_yard" or g("landuse") == "scrap_yard" or g("shop") == "scrap" or (g("amenity") == "recycling" and g("recycling_type") == "centre") or (g("shop") in ("car_parts", "second_hand", "car_repair") and RX_SUC.search(name)) or RX_SUC.search(name) and g("shop"):
        return "sucata"
    if g("landuse") == "cemetery" or g("amenity") == "grave_yard":
        return "cemiterio"
    if g("landuse") in ("brownfield", "greenfield", "vacant") or g("vacant") == "yes":
        return "baldio"
    if g("landuse") == "construction" or g("building") == "construction":
        return "obra"
    if g("amenity") == "fuel":
        return "posto"
    if g("amenity") == "car_wash":
        return "lavajato"
    if g("landuse") in ("commercial", "retail"):
        return "comercial"
    return None


def rnd(c, nd=5):
    if isinstance(c, (list, tuple)):
        return [rnd(x, nd) for x in c]
    return round(float(c), nd)


def inside(lon, lat):
    return W <= lon <= E and S <= lat <= N


def extract():
    rows = []
    gj = osmium.geom.GeoJSONFactory()
    flt = osmium.filter.KeyFilter("highway", "amenity", "public_transport", "shop", "industrial", "landuse", "building", "vacant", "name")
    fp = osmium.FileProcessor(str(PBF)).with_locations().with_areas(flt).with_filter(flt)
    for o in fp:
        if o.is_way():
            continue  # vias fechadas chegam como áreas
        k = classify(o.tags)
        if not k:
            continue
        try:
            if o.is_node():
                if not inside(o.location.lon, o.location.lat):
                    continue
                geom = shape(json.loads(gj.create_point(o)))
            elif o.is_area():
                geom = shape(json.loads(gj.create_multipolygon(o)))
                if not geom.is_valid:
                    geom = shapely.make_valid(geom)
                c = geom.centroid
                if not inside(c.x, c.y):
                    continue
                if k != "comercial":
                    geom = geom.representative_point()
            else:
                continue
        except Exception:
            continue
        if k == "comercial" and geom.geom_type == "Point":
            continue
        rows.append({"k": k, "n": o.tags.get("name"), "osm": f"{'n' if o.is_node() else 'a'}{o.id}", "geometry": geom})
    return gpd.GeoDataFrame(rows, geometry="geometry", crs=4326)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    pts = extract()
    print("extraídos", len(pts), pts["k"].value_counts().to_dict(), flush=True)
    muns = gpd.read_file(MALHA).to_crs(4326)[["CD_MUN", "geometry"]]
    muns["code6"] = muns["CD_MUN"].astype(str).str[:6]
    rp = pts.copy()
    rp["geometry"] = rp.geometry.representative_point()
    rp = gpd.sjoin(rp, muns[["code6", "geometry"]], how="inner", predicate="within").drop(columns="index_right")
    pts = pts.loc[rp.index].copy()
    pts["code6"] = rp["code6"]
    # evita duplicar um mesmo ponto mapeado como nó e área: mantém tudo (tags diferentes), dedup só exata
    set_ = gpd.read_file(RAW / "MG_setores_CD2022.gpkg", columns=["CD_SETOR", "CD_MUN"]).to_crs(4326)
    set_ = set_.dissolve(by="CD_SETOR", as_index=False) if set_["CD_SETOR"].duplicated().any() else set_
    j = gpd.sjoin(rp[["k", "geometry"]], set_[["CD_SETOR", "geometry"]], how="left", predicate="within")
    j = j[~j.index.duplicated()]
    pts["setor"] = j["CD_SETOR"]
    # % do setor coberto por área comercial/varejo (cálculo em UTM 23S)
    com = pts[pts["k"] == "comercial"]
    com_area = {}
    if len(com):
        cu = com.to_crs(31983)
        su = set_.to_crs(31983)
        inter = gpd.overlay(su[["CD_SETOR", "geometry"]], gpd.GeoDataFrame(geometry=[cu.union_all()], crs=31983), how="intersection")
        inter["a"] = inter.area
        sa = su.set_index("CD_SETOR").area
        com_area = (inter.groupby("CD_SETOR")["a"].sum() / sa.reindex(inter["CD_SETOR"].unique())).to_dict()
    stats = {}
    sizes = 0
    for code6, sub in pts.groupby("code6"):
        feats = []
        for _, p in sub.iterrows():
            g = p.geometry
            if p.k == "comercial":
                g = shapely.set_precision(g.simplify(0.00005, preserve_topology=True), 1e-5)
                if g.is_empty:
                    continue
            else:
                g = shapely.set_precision(g, 1e-5)
            props = {"k": p.k}
            if p.k != "onibus" and isinstance(p.n, str) and p.n:
                props["n"] = p.n[:80]
            gm = shapely.geometry.mapping(g)
            feats.append({"type": "Feature", "geometry": {"type": gm["type"], "coordinates": rnd(gm["coordinates"])}, "properties": props})
        txt = json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, separators=(",", ":"))
        (OUT / f"{code6}.json").write_text(txt, encoding="utf-8")
        sizes += len(txt.encode())
        stats[code6] = sub["k"].value_counts().to_dict()
    # contagens por setor/município -> usosolo
    counts = pts[pts["setor"].notna() & (pts["k"] != "comercial")].groupby(["setor", "k"]).size().unstack(fill_value=0)
    n_upd = 0
    for f in LU_OUT.glob("[0-9]*.json"):
        code6 = f.stem
        d = json.loads(f.read_text(encoding="utf-8"))
        mc = stats.get(code6, {})
        d["mun"]["osm"] = {k: int(mc.get(k, 0)) for k in CATS}
        pre = d.get("prefixo", "")
        ocols = [k for k in CATS if k != "comercial"] + ["com"]
        ov = []
        for suf in d["setores"]["ids"]:
            sid = pre + suf
            vals = [int(counts.at[sid, k]) if (sid in counts.index and k in counts.columns) else 0 for k in ocols[:-1]]
            ca = com_area.get(sid)
            vals.append(round(float(min(ca, 1.0)) * 100, 1) if ca else 0)
            ov.append(vals)
        d["setores"]["osm_cols"] = ocols
        d["setores"]["osm"] = ov
        f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        n_upd += 1
    state = Path(os.environ.get("PBF_STATE", PBF.parent / "sudeste.state.txt"))
    meta = {
        "gerado_em": date.today().isoformat(),
        "fonte": "OpenStreetMap (© colaboradores do OpenStreetMap, ODbL), extrato Geofabrik Sudeste",
        "extrato": os.environ.get("PBF_NAME", PBF.name),
        "data_extrato": os.environ.get("PBF_DATE", ""),
        "categorias": {
            "onibus": "highway=bus_stop, amenity=bus_station, public_transport=platform+bus=yes",
            "borracharia": "shop=tyres ou nome com 'borracharia'",
            "sucata": "industrial=scrap_yard, shop=scrap, amenity=recycling (centre) ou comércio com nome de ferro-velho/sucata/desmanche/reciclagem",
            "cemiterio": "landuse=cemetery, amenity=grave_yard",
            "baldio": "landuse=brownfield/greenfield/vacant",
            "obra": "landuse=construction, building=construction",
            "posto": "amenity=fuel",
            "lavajato": "amenity=car_wash",
            "comercial": "landuse=commercial/retail (polígonos)",
        },
        "total": pts["k"].value_counts().to_dict(),
        "municipios_com_dados": len(stats),
        "tamanho_mb": round(sizes / 1e6, 1),
        "usosolo_atualizados": n_upd,
    }
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(meta, ensure_ascii=False)[:800])


if __name__ == "__main__":
    main()
