"""Police stations of an area, for public/map/<area>/police.json.

  python tools/police_stations.py --area almagro --city data/raw/ciudad

Places: register of the City (comisarias-policia-de-la-ciudad), fetched by fetch_city.py.
Only those one can get to, inside the zone, are kept. Two in the same building make one.
build_map.py calls `write` too, since it starts from an empty folder.
"""
import argparse
import json
import math
from pathlib import Path

from services import inside


def write(register, out):
    index = json.loads((out / "index.json").read_text())
    lon0, lat0 = index["origin"]
    res = []
    for f in json.loads(register.read_text())["features"]:
        p, c = f["properties"], f["geometry"]["coordinates"]
        x = (c[0] - lon0) * 111320 * math.cos(math.radians(lat0))
        z = -(c[1] - lat0) * 111320
        if not inside(index["limit"], x, z) or any(math.hypot(s["x"] - x, s["z"] - z) < 20 for s in res):
            continue
        res.append({"name": p["nombre"], "address": f"{p['calle'].title()} {p['altura']}", "x": round(x, 1), "z": round(z, 1)})
    (out / "police.json").write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")))
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--area", default="almagro")
    ap.add_argument("--city", type=Path, required=True)
    a = ap.parse_args()
    for s in write(a.city / "police.geojson", Path("public/map") / a.area):
        print(s)
