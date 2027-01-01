#!/usr/bin/env python3
"""Cut the official bus timetable (GTFS, 200 MB) down to the lines of one area.

  python tools/extract_buses.py --gtfs data/raw/ciudad/gtfs.zip --area almagro --out data/raw/ciudad/buses.json

For each line and direction it keeps the commonest route: its shape, its stops in order.
"""
import argparse
import csv
import io
import json
import re
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

AREAS = json.loads((Path(__file__).parent / "areas.json").read_text())


def rows(z, name):
    return csv.DictReader(io.TextIOWrapper(z.open(name), "utf-8-sig"))


def main(a):
    w, s, e, n = AREAS[a.area]["bbox"]
    inside = lambda lon, lat: w <= lon <= e and s <= lat <= n
    with zipfile.ZipFile(a.gtfs) as z:
        shapes = defaultdict(list)
        for r in rows(z, "shapes.txt"):
            shapes[r["shape_id"]].append((int(r["shape_pt_sequence"]), float(r["shape_pt_lon"]), float(r["shape_pt_lat"])))
        shapes = {k: [p[1:] for p in sorted(v)] for k, v in shapes.items() if any(inside(*p[1:]) for p in v)}
        routes = {r["route_id"]: r for r in rows(z, "routes.txt")}
        count, trip, day = Counter(), {}, defaultdict(Counter)
        for t in rows(z, "trips.txt"):
            if t["shape_id"] not in shapes:
                continue
            number = re.match(r"\d+", routes[t["route_id"]]["route_short_name"])
            if not number:
                continue
            k = number.group(), int(t["direction_id"]), t["shape_id"]
            count[k] += 1
            day[k[:2]][t["trip_headsign"]] += 1
            trip.setdefault(k, (t["trip_id"], t["trip_headsign"], routes[t["route_id"]]))
        best = {}
        for k, c in count.most_common():
            best.setdefault(k[:2], k)
        wanted = {trip[k][0]: k for k in best.values()}
        calls = defaultdict(list)
        with z.open("stop_times.txt") as f:
            head = f.readline().decode("utf-8-sig").strip().replace('"', "").split(",")
            it, si, qi = (head.index(c) for c in ("trip_id", "stop_id", "stop_sequence"))
            keys = {t.encode() for t in wanted} | {f'"{t}"'.encode() for t in wanted}
            for line in f:
                c = line.split(b",")
                if c[it] in keys:
                    c = [v.strip().strip(b'"').decode() for v in c]
                    calls[c[it]].append((int(c[qi]), c[si]))
        stops = {r["stop_id"]: r for r in rows(z, "stops.txt")}
    out = []
    for (number, way), k in sorted(best.items(), key=lambda b: (int(b[0][0]), b[0][1])):
        tid, sign, route = trip[k]
        out.append({
            "line": number, "way": way, "sign": sign, "name": route["route_desc"],
            "trips": sum(day[(number, way)].values()),
            "shape": [[round(v, 6) for v in p] for p in shapes[k[2]]],
            "stops": [[stops[i]["stop_name"], round(float(stops[i]["stop_lon"]), 6), round(float(stops[i]["stop_lat"]), 6)]
                      for _, i in sorted(calls[tid])]})
    a.out.write_text(json.dumps(out, ensure_ascii=False))
    print(f"{len({o['line'] for o in out})} lines, {len(out)} directions, {sum(len(o['stops']) for o in out)} stops")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--gtfs", type=Path, required=True)
    ap.add_argument("--area", default="almagro", choices=AREAS)
    ap.add_argument("--out", type=Path, required=True)
    main(ap.parse_args())
