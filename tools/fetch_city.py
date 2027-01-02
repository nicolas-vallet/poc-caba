#!/usr/bin/env python3
"""Download the open data of the City of Buenos Aires that the map build uses.

  python tools/fetch_city.py --out data/raw/city
"""
import argparse
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE = "https://cdn.buenosaires.gob.ar/datosabiertos/datasets"
FILES = {
    # Land use survey 2022-2024: storeys and use of each address
    "uses.csv": "secretaria-de-desarrollo-urbano/relevamiento-usos-suelo/relevamiento-usos-del-suelo-2022-2024.csv",
    # City blocks, along the property line
    "blocks.geojson": "secretaria-de-desarrollo-urbano/manzanas/manzanas.geojson",
    # Street centrelines with door numbers
    "streets.geojson": "jefatura-de-gabinete-de-ministros/calles/callejero.geojson",
    # Tree censuses: streets (2017-2018) and parks
    "street_trees.csv": "arbolado-publico-lineal/arbolado-publico-lineal-2017-2018.csv",
    # Bus timetable of the metropolitan area (GTFS, 200 MB): see extract_buses.py
    "gtfs.zip": "transporte-y-obras-publicas/colectivos-gtfs/colectivos-gtfs.zip",
    # Street scenery: see decor.py
    "ramps.csv": "vados/vados.csv",
    "recycling.csv": "campanas-verdes/campanas-verdes.csv",
    "furniture.csv": "mobiliario-urbano/mobiliario-urbano.csv",
    "taxi_ranks.csv": "paradas-de-taxis/paradas-de-taxis.csv",
    "green_points.csv": "puntos-verdes/puntos-verdes.csv",
    "subte.csv": "bocas-de-subte/bocas-de-subte.csv",
    "monuments.csv": "monumentos/monumentos.csv",
    "cycle_lanes.geojson": "transporte-y-obras-publicas/ciclovias/ciclovias_WGS84.geojson",
    # Fire stations: see fire_stations.py
    "stations.csv": "cuarteles-y-destacamentos-de-bomberos/cuarteles-y-destacamentos-de-bomberos-de-policia-federal-argentina.csv",
    # Police stations: see police_stations.py
    "police.geojson": "ministerio-de-justicia-y-seguridad/comisarias-policia-ciudad/comisarias-policia-de-la-ciudad.geojson",
    "park_trees.csv": "arbolado-en-espacios-verdes/arbolado-en-espacios-verdes.csv",
}


def fetch(out, name, path, tries=6):
    for n in range(tries):
        try:
            with urllib.request.urlopen(f"{BASE}/{path}", timeout=120) as r:
                (out / name).write_bytes(r.read())
            return print(name, "ok", flush=True)
        except (urllib.error.URLError, TimeoutError) as e:   # the server often answers 503
            print(name, e, flush=True)
            time.sleep(8)
    raise SystemExit(f"{name}: unavailable, try again later")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    out = ap.parse_args().out
    out.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(lambda f: fetch(out, *f), FILES.items()))
