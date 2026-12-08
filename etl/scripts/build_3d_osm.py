"""Dengue 3D: cursos d'água do OpenStreetMap (para a suscetibilidade) e edifícios 3D do núcleo urbano.

Uma passada no extrato Geofabrik Sudeste (ODbL):
  * waterway=river/stream/canal/drain/ditch dentro de MG -> /workspace/dengue3d-etl/waterways.wkb.npy
    (usado por build_3d_susc.py para a distância à água);
  * building=* em um raio do centro urbano de cada município (centro = média ponderada pela
    população dos setores urbanos do Censo 2022) -> public/data/3d/buildings/<ibge6>.json
    com a altura estimada (height, building:levels × 3 m, ou 6 m).

Uso: PBF=/workspace/usosolo-etl/sudeste.osm.pbf python etl/scripts/build_3d_osm.py
"""
from __future__ import annotations

import json
import math
import os
import re
from collections import defaultdict
from pathlib import Path

import numpy as np
import osmium
import shapely
from shapely.geometry import LineString, Polygon

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / "public" / "data"
OUT = PUB / "3d" / "buildings"
WORK = Path(os.environ.get("WORK", "/workspace/dengue3d-etl"))
PBF = Path(os.environ.get("PBF", "/workspace/usosolo-etl/sudeste.osm.pbf"))
W, S, E, N = -51.2, -23.0, -39.7, -14.1
WATERWAYS = {"river", "stream", "canal", "drain", "ditch"}
MAX_BUILDINGS = int(os.environ.get("MAX_BUILDINGS", "3500"))
NUM = re.compile(r"[-+]?\d+(?:[.,]\d+)?")


def centers():
    """Centro urbano por município e raio (m)."""
    out = {}
    for f in sorted((PUB / "setores").glob("[0-9]*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        sx = sy = sw = 0.0
        allx = ally = alln = 0.0
        pop = 0
        for ft in d.get("features", []):
            p = ft["properties"]
            c = shapely.geometry.shape(ft["geometry"]).representative_point()
            w = float(p.get("pop") or 0)
            pop += w
            allx += c.x; ally += c.y; alln += 1
            if p.get("u") and w > 0:
                sx += c.x * w; sy += c.y * w; sw += w
        if sw > 0:
            cx, cy = sx / sw, sy / sw
        elif alln:
            cx, cy = allx / alln, ally / alln
        else:
            continue
        r = 1200 if pop < 50_000 else 1800 if pop < 300_000 else 2600
        out[f.stem] = (cx, cy, r)
    return out


def to_num(v):
    if not v:
        return None
    m = NUM.search(v)
    return float(m.group(0).replace(",", ".")) if m else None


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)
    cen = centers()
    print("centros", len(cen), flush=True)
    # grade de 0,05° -> municípios candidatos (busca rápida)
    grid = defaultdict(list)
    for code, (cx, cy, r) in cen.items():
        dlat = r / 110540 + 1e-3
        dlon = r / (111320 * math.cos(math.radians(cy))) + 1e-3
        for gx in range(int((cx - dlon) // 0.05), int((cx + dlon) // 0.05) + 1):
            for gy in range(int((cy - dlat) // 0.05), int((cy + dlat) // 0.05) + 1):
                grid[(gx, gy)].append(code)
    waters = []
    blds = defaultdict(list)
    flt = osmium.filter.KeyFilter("waterway", "building")
    fp = osmium.FileProcessor(str(PBF), osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(flt)
    n = 0
    for w in fp:
        if not w.is_way():
            continue
        n += 1
        tags = w.tags
        try:
            coords = [(nd.lon, nd.lat) for nd in w.nodes]
        except osmium.InvalidLocationError:
            continue
        if len(coords) < 2:
            continue
        ww = tags.get("waterway")
        if ww in WATERWAYS:
            xs = [c[0] for c in coords]; ys = [c[1] for c in coords]
            if max(xs) < W or min(xs) > E or max(ys) < S or min(ys) > N:
                continue
            waters.append((ww, LineString(coords).wkb))
            continue
        b = tags.get("building")
        if not b or b == "no" or len(coords) < 4 or coords[0] != coords[-1]:
            continue
        x0 = sum(c[0] for c in coords[:-1]) / (len(coords) - 1)
        y0 = sum(c[1] for c in coords[:-1]) / (len(coords) - 1)
        if not (W <= x0 <= E and S <= y0 <= N):
            continue
        cands = grid.get((int(x0 // 0.05), int(y0 // 0.05)))
        if not cands:
            continue
        for code in cands:
            cx, cy, r = cen[code]
            d = math.hypot((x0 - cx) * 111320 * math.cos(math.radians(cy)), (y0 - cy) * 110540)
            if d <= r:
                h = to_num(tags.get("height"))
                lv = to_num(tags.get("building:levels"))
                if h is None:
                    h = lv * 3.0 if lv else 6.0
                h = max(3.0, min(h, 250.0))
                blds[code].append((d, h, coords))
                break
    print("ways", n, "cursos d'água", len(waters), "municípios com edifícios", len(blds), flush=True)
    np.save(WORK / "waterways.npy", np.array([wkb for _, wkb in waters], dtype=object), allow_pickle=True)
    (WORK / "waterways_kind.json").write_text(json.dumps([k for k, _ in waters]))
    tot = 0
    meta = {}
    for code, lst in blds.items():
        lst.sort(key=lambda t: t[0])
        lst = lst[:MAX_BUILDINGS]
        feats = []
        for _, h, coords in lst:
            poly = Polygon(coords)
            if not poly.is_valid or poly.area <= 0:
                continue
            ring = [[round(x, 6), round(y, 6)] for x, y in poly.exterior.coords]
            feats.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {"h": round(h, 1)}})
        cx, cy, r = cen[code]
        txt = json.dumps({"type": "FeatureCollection", "center": [round(cx, 5), round(cy, 5)], "radius_m": r, "features": feats}, separators=(",", ":"))
        (OUT / f"{code}.json").write_text(txt)
        tot += len(txt)
        meta[code] = len(feats)
    (OUT / "meta.json").write_text(json.dumps({"fonte": "OpenStreetMap (ODbL), extrato Geofabrik Sudeste 2026-12-06", "max_por_municipio": MAX_BUILDINGS,
                                               "altura": "height, ou building:levels × 3 m, ou 6 m", "municipios": meta, "tamanho_mb": round(tot / 1e6, 1)}, ensure_ascii=False))
    print("edifícios MB", tot / 1e6, "municípios", len(meta), flush=True)


if __name__ == "__main__":
    main()
