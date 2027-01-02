"""Banks and car workshops of an area, for public/map/<area>/services.json.

  python tools/services.py --area almagro --src data/raw/almagro

Names, trades and addresses: Overture Maps places, fetched by fetch_overture.py (--types place).
A place is kept only when the street of its address runs past it. The exact door is an estimate:
the point of the pavement closest to where the place is mapped.
build_map.py calls `write` too, since it starts from an empty folder.
"""
import argparse
import json
import math
import re
import unicodedata
from pathlib import Path

TRADES = {
    "bank": "bank",
    **dict.fromkeys(("automotive_repair", "auto_body_shop", "engine_repair_service", "tire_dealer_and_repair",
                     "motorcycle_repair", "auto_restoration_service"), "garage"),
}
# Listed as banks by the source, but nobody has an account there.
NOT = ("western union",)
LONG = {"Teniente General Juan Domingo Perón": "Tte. Gral. Juan D. Perón", "Avenida": "Av."}
SURE = .6
DROP = {"AV", "AVENIDA", "AVDA", "AVD", "DR", "DOCTOR", "GRAL", "GENERAL", "TTE", "TENIENTE", "PRES", "PRESIDENTE", "PJE", "PASAJE", "CNEL", "C",
        "CALLE", "DE", "LA", "DEL", "FCO"}


def words(s):
    t = unicodedata.normalize("NFD", s.upper()).encode("ascii", "ignore").decode()
    return {w for w in re.findall(r"[A-Z]{2,}", t)} - DROP


def nearest(line, x, z):
    """Closest point of a polyline: distance, point, direction."""
    best = (1e9, 0, 0, 0)
    for i in range(0, len(line) - 2, 2):
        ax, az, bx, bz = line[i:i + 4]
        dx, dz = bx - ax, bz - az
        t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / ((dx * dx + dz * dz) or 1)))
        px, pz = ax + dx * t, az + dz * t
        best = min(best, (math.hypot(x - px, z - pz), px, pz, math.atan2(dz, dx)))
    return best


def inside(rings, x, z):
    odd = False
    for r in rings:
        p = list(zip(r[::2], r[1::2]))
        for (ax, az), (bx, bz) in zip(p, p[1:] + p[:1]):
            if (bz > z) != (az > z) and x < (ax - bx) * (z - bz) / (az - bz) + bx:
                odd = not odd
    return odd


def write(places, out):
    index = json.loads((out / "index.json").read_text())
    roads = json.loads((out / "roads.json").read_text())
    lon0, lat0 = index["origin"]
    found = []
    for f in json.loads(places.read_text())["features"]:
        p = f["properties"]
        kind = TRADES.get((p.get("taxonomy") or {}).get("primary"))
        if not kind or p.get("confidence", 0) < SURE or p.get("operating_status", "open") != "open":
            continue
        name = " ".join(p["names"]["primary"].split())
        if name.lower().startswith(NOT):
            continue
        while len(name) > 30:
            name = name.rsplit(" ", 1)[0]
        address = ((p.get("addresses") or [{}])[0].get("freeform") or "").strip()
        lon, lat = f["geometry"]["coordinates"]
        x, z = (lon - lon0) * 111320 * math.cos(math.radians(lat0)), -(lat - lat0) * 111320
        if not inside(index["limit"], x, z):
            continue
        said, best = words(address), None
        for cls, street, width, _, line, *_ in roads:
            if cls == "service" or not street or not words(street) & said:
                continue
            d, px, pz, a = nearest(line, x, z)
            if d < 45 and (best is None or d < best[0]):
                best = (d, px, pz, a, width, street)
        if best:
            found.append((p["confidence"], kind, name, address, x, z, *best))
    res = []
    for _, kind, name, address, x, z, _, px, pz, a, width, street in sorted(found, key=lambda s: (-s[0], s[2])):
        # The same branch is often listed twice, under slightly different names and places.
        brand = lambda n: re.sub(r"^(banco|taller|neum[aá]ticos) ", "", n.lower()).split()[0]
        if any(s["kind"] == kind and math.hypot(s["x"] - px, s["z"] - pz) < (45 if brand(s["name"]) == brand(name) else 25 if kind == "garage" else 8) for s in res):
            continue
        nx, nz = -math.sin(a), math.cos(a)
        side = 1 if (x - px) * nx + (z - pz) * nz >= 0 else -1
        off = (width / 2 - 1.6 if kind == "garage" else width / 2 + 1.5) * side
        number = max(map(int, re.findall(r"\b\d+\b", address.replace(".", ""))), default=0)
        for a, b in LONG.items():
            street = street.replace(a, b)
        res.append({"kind": kind, "name": name, "address": street + (f" {number}" if number else ""),
                    "x": round(px + nx * off, 1), "z": round(pz + nz * off, 1)})
    res.sort(key=lambda s: (s["kind"], s["x"], s["z"]))
    (out / "services.json").write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")))
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--area", default="almagro")
    ap.add_argument("--src", type=Path, required=True)
    a = ap.parse_args()
    for s in write(a.src / "place.geojson", Path("public/map") / a.area):
        print(s)
