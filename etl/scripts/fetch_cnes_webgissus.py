"""Baixa os estabelecimentos de saúde (CNES) por município da API pública do WebGIS SUS-MG
(https://webgissus-mg.vercel.app, app FAPEMIG APQ-04929-26, dados CNES/DATASUS)
e grava public/data/cnes/<ibge6>.json (GeoJSON enxuto) + index.json.
"""
from __future__ import annotations

import json
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / "public" / "data"
OUT = PUB / "cnes"
API = "https://webgissus-mg.vercel.app/api"
CD7: dict[str, str] = {}


def ibge7_map() -> dict[str, str]:
    """6 dígitos -> 7 dígitos, a partir da lista oficial da API (evita calcular o dígito verificador)."""
    data = get(f"{API}/municipios")
    items = data if isinstance(data, list) else data.get("municipios", data.get("data", []))
    return {str(m["cd"])[:6]: str(m["cd"]) for m in items}


def get(url: str):
    last = None
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "dengue-mg-etl"}), timeout=60) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"{url}: {last}")


def one(code6: str):
    fc = get(f"{API}/municipios/{CD7[code6]}/estabelecimentos")
    feats, total, sem = [], 0, 0
    for f in fc["features"]:
        total += 1
        p = f["properties"]
        if not p.get("coordOk") or not f.get("geometry"):
            sem += 1
            continue
        lon, lat = f["geometry"]["coordinates"][:2]
        feats.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
            "properties": {"c": p["cnes"], "n": p["nome"], "k": p["categoria"], "b": p.get("bairro"), "s": p.get("natureza")},
        })
    (OUT / f"{code6}.json").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return code6, total, len(feats), sem


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    meta = get(f"{API}/meta")
    muns = json.loads((PUB / "municipios.json").read_text())
    CD7.update(ibge7_map())
    codes = [str(m["codigo"]) for m in muns]
    missing = [c for c in codes if c not in CD7]
    print("sem correspondência na API:", missing)
    codes = [c for c in codes if c in CD7]
    stats = {}
    with ThreadPoolExecutor(max_workers=4) as ex:
        for code6, total, ok, sem in ex.map(one, codes):
            stats[code6] = {"total": total, "com_coord": ok, "sem_coord": sem}
    index = {
        "fonte": "CNES/DATASUS via API pública do WebGIS SUS-MG (https://webgissus-mg.vercel.app)",
        "competencia": meta.get("competencia"),
        "atualizado_em_fonte": meta.get("atualizadoEm"),
        "municipios": len(stats),
        "municipios_com_coord": sum(1 for s in stats.values() if s["com_coord"] > 0),
        "estabelecimentos": sum(s["total"] for s in stats.values()),
        "estabelecimentos_com_coord": sum(s["com_coord"] for s in stats.values()),
        "por_municipio": stats,
    }
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    summary = {k: v for k, v in index.items() if k != "por_municipio"}
    (OUT / "meta.json").write_text(json.dumps(summary, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(summary)


if __name__ == "__main__":
    main()
