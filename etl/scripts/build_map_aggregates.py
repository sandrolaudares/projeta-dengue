"""Dissolve municipal geometries into PDR-MG 2026 macrorregiões (16) and regiões (89).

Reads public/data/mg.geojson and public/data/mun/*.json, enriches municipal
properties (annual baseline, admission rate, vulnerability) and writes
public/data/macro.geojson and public/data/regioes.geojson.
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

from shapely.geometry import mapping, shape
from shapely.ops import unary_union
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / "public" / "data"
MUN_DIR = PUB / "mun"


def risk(inc):
    if inc is None:
        return "sem_dado"
    try:
        inc = float(inc)
    except (TypeError, ValueError):
        return "sem_dado"
    if inc != inc:
        return "sem_dado"
    if inc < 50:
        return "baixo"
    if inc < 150:
        return "moderado"
    if inc < 400:
        return "alto"
    return "muito_alto"


def vuln_of(agua, esgoto, lixo):
    vals = []
    for v in (agua, esgoto, lixo):
        if v is not None:
            vals.append(max(0.0, 100.0 - float(v)))
    if not vals:
        return None
    return round(sum(vals) / len(vals), 2)


def geom_bbox(geom):
    minx, miny, maxx, maxy = geom.bounds
    return [round(minx, 5), round(miny, 5), round(maxx, 5), round(maxy, 5)]


def as_valid(g):
    if g is None or g.is_empty:
        return None
    if not g.is_valid:
        g = make_valid(g)
    if g.is_empty:
        return None
    if g.geom_type == "GeometryCollection":
        parts = [p for p in g.geoms if p.geom_type in ("Polygon", "MultiPolygon") and not p.is_empty]
        if not parts:
            return None
        g = unary_union(parts)
    return g


def main():
    extras = {}
    for path in sorted(MUN_DIR.glob("*.json")):
        d = json.loads(path.read_text())
        extras[str(d["codigo"])] = {
            "anual": d.get("cenarios", {}).get("base"),
            "taxa_internacao": d.get("taxa_internacao"),
            "agua": d.get("agua"),
            "esgoto": d.get("esgoto"),
            "lixo": d.get("lixo"),
            "densidade": d.get("densidade"),
        }

    mg = json.loads((PUB / "mg.geojson").read_text())

    for feat in mg["features"]:
        p = feat["properties"]
        code = str(p["codigo"])
        ex = extras.get(code, {})
        pop = p.get("pop")
        proj3 = p.get("proj3")
        anual = ex.get("anual")
        taxa = ex.get("taxa_internacao")
        internacoes3 = None if proj3 is None or taxa is None else round(float(proj3) * float(taxa), 2)
        p.update({
            "anual": anual,
            "taxa_internacao": taxa,
            "internacoes3": internacoes3,
            "agua": ex.get("agua") if ex.get("agua") is not None else p.get("agua"),
            "esgoto": ex.get("esgoto") if ex.get("esgoto") is not None else p.get("esgoto"),
            "lixo": ex.get("lixo") if ex.get("lixo") is not None else p.get("lixo"),
            "densidade": ex.get("densidade") if ex.get("densidade") is not None else p.get("densidade"),
            "vuln": vuln_of(ex.get("agua"), ex.get("esgoto"), ex.get("lixo")),
        })
        g = as_valid(shape(feat["geometry"]))
        if g is not None:
            p["bbox"] = geom_bbox(g)

    (PUB / "mg.geojson").write_text(json.dumps(mg, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    def dissolve(group_key: str, out_name: str):
        groups = defaultdict(list)
        stats = defaultdict(lambda: {
            "pop": 0.0, "proj3": 0.0, "anual": 0.0, "internacoes3": 0.0,
            "n": 0, "n_taxa": 0, "agua_w": 0.0, "esgoto_w": 0.0, "lixo_w": 0.0,
            "w_agua": 0.0, "w_esgoto": 0.0, "w_lixo": 0.0, "macros": set(), "regioes": set(),
        })
        for feat in mg["features"]:
            p = feat["properties"]
            key = p[group_key]
            g = as_valid(shape(feat["geometry"]))
            if g is None:
                continue
            groups[key].append(g)
            s = stats[key]
            s["n"] += 1
            pop = float(p["pop"] or 0)
            s["pop"] += pop
            if p.get("proj3") is not None:
                s["proj3"] += float(p["proj3"])
            if p.get("anual") is not None:
                s["anual"] += float(p["anual"])
            if p.get("internacoes3") is not None:
                s["internacoes3"] += float(p["internacoes3"])
                s["n_taxa"] += 1
            if p.get("agua") is not None and pop:
                s["agua_w"] += float(p["agua"]) * pop
                s["w_agua"] += pop
            if p.get("esgoto") is not None and pop:
                s["esgoto_w"] += float(p["esgoto"]) * pop
                s["w_esgoto"] += pop
            if p.get("lixo") is not None and pop:
                s["lixo_w"] += float(p["lixo"]) * pop
                s["w_lixo"] += pop
            if p.get("macro"):
                s["macros"].add(p["macro"])
            if p.get("regiao"):
                s["regioes"].add(p["regiao"])

        features = []
        for key, geoms in groups.items():
            union = as_valid(unary_union(geoms))
            if union is None:
                raise SystemExit(f"empty union for {group_key}={key}")
            # Não simplificar de novo: a malha já foi simplificada em rebuild_malha_2024.py
            # com coverage_simplify, e um simplify(0.002) extra destoa as fronteiras.
            s = stats[key]
            pop = s["pop"] or None
            proj3 = round(s["proj3"], 1) if s["n"] else None
            inc3 = round(s["proj3"] / pop * 1e5, 1) if pop else None
            anual = round(s["anual"], 1) if s["n"] else None
            agua = round(s["agua_w"] / s["w_agua"], 1) if s["w_agua"] else None
            esgoto = round(s["esgoto_w"] / s["w_esgoto"], 1) if s["w_esgoto"] else None
            lixo = round(s["lixo_w"] / s["w_lixo"], 1) if s["w_lixo"] else None
            internacoes3 = round(s["internacoes3"], 2) if s["n_taxa"] else None
            taxa = round(s["internacoes3"] / s["proj3"], 4) if s["n_taxa"] and s["proj3"] else None
            props = {
                "codigo": str(key),
                "nome": str(key),
                "macro": str(key) if group_key == "macro" else (next(iter(s["macros"])) if len(s["macros"]) == 1 else None),
                "regiao": str(key) if group_key == "regiao" else None,
                "pop": None if pop is None else int(round(pop)),
                "proj3": proj3,
                "inc3": inc3,
                "risco": risk(inc3),
                "anual": anual,
                "taxa_internacao": taxa,
                "internacoes3": internacoes3,
                "agua": agua,
                "esgoto": esgoto,
                "lixo": lixo,
                "vuln": vuln_of(agua, esgoto, lixo),
                "n_mun": s["n"],
                "nivel": group_key,
                "bbox": geom_bbox(union),
            }
            features.append({"type": "Feature", "properties": props, "geometry": mapping(union)})

        dest = PUB / out_name
        dest.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"wrote {dest} features={len(features)}")
        return features

    macros = dissolve("macro", "macro.geojson")
    regs = dissolve("regiao", "regioes.geojson")
    if len(macros) != 16 or len(regs) != 89:
        raise SystemExit(f"unexpected counts macro={len(macros)} regiao={len(regs)}")

    # keep municipios.json in sync
    rows = json.loads((PUB / "municipios.json").read_text())
    props = {str(f["properties"]["codigo"]): f["properties"] for f in mg["features"]}
    for r in rows:
        p = props[str(r["codigo"])]
        r["anual"] = p.get("anual")
        r["taxa_internacao"] = p.get("taxa_internacao")
        r["internacoes3"] = p.get("internacoes3")
        r["vuln"] = p.get("vuln")
    (PUB / "municipios.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("ok")


if __name__ == "__main__":
    main()
