"""Dengue 3D: água do OpenStreetMap (ODbL) a partir do extrato Geofabrik Sudeste.

Uma passada no PBF e grava, em /workspace/dengue3d-etl (WORK):
  * waterways.npy / waterways_kind.json / waterways_name.json — rios, córregos, canais e drenos em MG
    (geometria WKB, tipo e nome); alimentam a distância à água (build_3d_susc.py) e o tour da água
    (build_3d_tour.py);
  * water_names.json — lagos/represas/ribeirões com nome (way fechado natural=water, landuse=reservoir
    ou waterway=riverbank): [lon, lat, nome], para nomear as massas d'água detectadas pelo WorldCover.

Uso: PBF=/workspace/usosolo-etl/sudeste.osm.pbf python etl/scripts/build_3d_osm.py
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import numpy as np
import osmium
from shapely.geometry import LineString

WORK = Path(os.environ.get("WORK", "/workspace/dengue3d-etl"))
PBF = Path(os.environ.get("PBF", "/workspace/usosolo-etl/sudeste.osm.pbf"))
W, S, E, N = -51.2, -23.0, -39.7, -14.1
WATERWAYS = {"river", "stream", "canal", "drain", "ditch"}


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    waters, kinds, names, wn = [], [], [], []
    flt = osmium.filter.KeyFilter("waterway", "natural", "landuse")
    fp = osmium.FileProcessor(str(PBF), osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(flt)
    for w in fp:
        if not w.is_way():
            continue
        tags = w.tags
        try:
            coords = [(nd.lon, nd.lat) for nd in w.nodes]
        except osmium.InvalidLocationError:
            continue
        if len(coords) < 2:
            continue
        xs = [c[0] for c in coords]; ys = [c[1] for c in coords]
        if max(xs) < W or min(xs) > E or max(ys) < S or min(ys) > N:
            continue
        ww = tags.get("waterway")
        if ww in WATERWAYS:
            waters.append(LineString(coords).wkb); kinds.append(ww); names.append(tags.get("name") or "")
            continue
        nm = tags.get("name")
        if nm and coords[0] == coords[-1] and len(coords) >= 4 and (tags.get("natural") == "water" or tags.get("landuse") == "reservoir" or ww == "riverbank"):
            wn.append([round(sum(xs[:-1]) / (len(xs) - 1), 5), round(sum(ys[:-1]) / (len(ys) - 1), 5), nm])
    np.save(WORK / "waterways.npy", np.array(waters, dtype=object), allow_pickle=True)
    (WORK / "waterways_kind.json").write_text(json.dumps(kinds))
    (WORK / "waterways_name.json").write_text(json.dumps(names, ensure_ascii=False))
    (WORK / "water_names.json").write_text(json.dumps(wn, ensure_ascii=False))
    print("cursos d'água", len(waters), "com nome", sum(1 for n in names if n), "massas nomeadas", len(wn), flush=True)


if __name__ == "__main__":
    main()
