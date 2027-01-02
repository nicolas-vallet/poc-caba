"""Stations of the fire brigade around an area, for public/map/<area>/stations.json.

  python tools/fire_stations.py --area almagro --city data/raw/ciudad

Places: register of the City (cuarteles-y-destacamentos-de-bomberos), fetched by fetch_city.py.
build_map.py calls `write` too, since it starts from an empty folder.
"""
import argparse
import csv
import json
import math
from pathlib import Path

# The register is older than the page of the brigade, where this one has another name:
# buenosaires.gob.ar/seguridad/emergencias/bomberos-de-la-ciudad
NAMES = {"DESTACAMENTO ONCE": "Destacamento Miserere", "DESTACAMENTO GER CABALLITO": "Destacamento GER Caballito"}
STREETS = {"Peron Juan Domingo Tte General": "Tte. Gral. Juan D. Perón", "Corrientes": "Av. Corrientes", "Belgrano Av": "Av. Belgrano", "Caseros": "Av. Caseros"}
SMALL = {"De", "La"}
REACH = 3500


def title(s):
    words = [w if set(w) <= set("IVX") else w.capitalize() for w in s.split()]
    return " ".join(w.lower() if w in SMALL else w for w in words).replace("Estacion", "Estación")


def write(register, out):
    lon0, lat0 = json.loads((out / "index.json").read_text())["origin"]
    res = []
    with open(register, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            if r["gestion"] != "Policía de la Ciudad":
                continue
            x = (float(r["long"]) - lon0) * 111320 * math.cos(math.radians(lat0))
            z = -(float(r["lat"]) - lat0) * 111320
            if math.hypot(x, z) < REACH:
                street = r["calle_ofic"].strip().title()
                street = STREETS.get(street, street) + (f" {r['altura']}" if r["altura"] != "0" else "")
                res.append({"name": NAMES.get(r["dcia"]) or title(r["dcia"]), "address": street, "x": round(x, 1), "z": round(z, 1)})
    res.sort(key=lambda s: math.hypot(s["x"], s["z"]))
    (out / "stations.json").write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")))
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--area", default="almagro")
    ap.add_argument("--city", type=Path, required=True)
    a = ap.parse_args()
    for s in write(a.city / "stations.csv", Path("public/map") / a.area):
        print(s)
