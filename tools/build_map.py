#!/usr/bin/env python3
"""Turn the raw GeoJSON layers into the streamed map the game loads.

World frame: metres around the area's origin, x to the east, z to the SOUTH
(so north is -z, as in Three.js). Everything in a tile is stored in integer
centimetres, relative to the tile's north-west corner.

  python tools/build_map.py --area almagro --raw data/raw/almagro --city data/raw/city --out public/map/almagro
"""
import argparse
import csv
import hashlib
import heapq
import json
import math
import re
import shutil
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely import STRtree
from shapely.affinity import translate
from shapely.geometry import LineString, Point, box, shape
from shapely.geometry.polygon import orient
from shapely.ops import substring, unary_union

import fire_stations
import police_stations
import services
from decor import Decor
from hospitals import Hospitals

AREAS = json.loads((Path(__file__).parent / "areas.json").read_text())
TILE = 250
MARGIN = 220          # streets kept around the neighbourhood boundary
EARTH = 6378137.0
DRIVABLE = {"primary", "secondary", "tertiary", "residential", "living_street",
            "service", "unclassified", "unknown"}
AVENUES = {"primary", "secondary", "tertiary"}
DEFAULT_WIDTH = {"primary": 13, "secondary": 12, "tertiary": 9.5, "residential": 7.5,
                 "living_street": 6, "service": 4, "unclassified": 7, "unknown": 5}
WIDTH_RANGE = {"primary": (9, 22), "secondary": (8, 22), "tertiary": (7, 16),
               "residential": (5, 12), "living_street": (4, 8)}
SHOPS = {"restaurant", "casual_eatery", "bar", "coffee_shop", "cafe", "fast_food_restaurant",
         "food_and_beverage_store", "convenience_store", "pharmacy_and_drug_store",
         "bank_or_credit_union", "hardware_home_and_garden_store", "fashion_and_apparel_store",
         "books_music_and_video_store", "electronics_store", "toys_and_games_store",
         "animal_and_pet_store", "flowers_and_gifts_store", "sporting_goods_store",
         "gas_station", "movie_theater", "theatre_venue", "laundry_service", "hotel",
         "warehouse_club_store", "personal_care_and_beauty_store", "specialty_store",
         "music_venue", "vehicle_parts_store", "gym"}


# Crown shapes the game knows, by genus (see src/world/trees.ts).
GENUS = {"Platanus": 1, "Fraxinus": 2, "Jacaranda": 3, "Tipuana": 4, "Peltophorum": 4, "Enterolobium": 4,
         "Ficus": 5, "Ligustrum": 5, "Magnolia": 5, "Citrus": 5,
         **dict.fromkeys(("Phoenix", "Washingtonia", "Syagrus", "Butia", "Trachycarpus", "Livistona", "Chamaerops"), 6),
         **dict.fromkeys(("Cupressus", "Pinus", "Araucaria", "Cedrus", "Thuja", "Casuarina", "Taxodium", "Cupressocyparis"), 7),
         "Tilia": 8, "Melia": 9, "Liquidambar": 10, "Lagerstroemia": 11, "Ceiba": 12, "Chorisia": 12,
         "Tabebuia": 13, "Handroanthus": 13, "Bauhinia": 13}
TREE_HEIGHT = {1: 13, 2: 8, 3: 8, 4: 13, 5: 6, 6: 9, 7: 12, 11: 4}


def street_key(name):
    """Same key for 'AV. MEDRANO', 'MEDRANO AV.' and 'Avenida Medrano'."""
    t = unicodedata.normalize("NFD", name.upper()).encode("ascii", "ignore").decode()
    drop = {"AV", "AVENIDA", "AVDA", "DR", "DOCTOR", "GRAL", "GENERAL", "TTE", "TENIENTE", "PJE", "PASAJE", "CNEL", "DE", "LA", "DEL"}
    words = re.findall(r"[A-Z0-9]+", t)
    return " ".join(sorted(w for w in words if w not in drop) or sorted(words))


def rnd(key):
    """Deterministic number in [0, 1) so that every build gives the same city."""
    return int.from_bytes(hashlib.md5(key.encode()).digest()[:4], "big") / 2**32


def polys(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [p for x in getattr(g, "geoms", []) for p in polys(x)]


def lines(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g]
    return [p for x in getattr(g, "geoms", []) for p in lines(x)]


def in_ranges(rules, test):
    """[from, to] parts of a segment where a linear-referenced rule matches."""
    return [tuple(r.get("between") or (0, 1)) for r in rules or [] if test(r)]


def outside(ranges):
    at, res = 0.0, []
    for a, b in sorted(ranges):
        if a > at:
            res.append((at, a))
        at = max(at, b)
    return res + ([(at, 1.0)] if at < 1 else [])


class Builder:
    def __init__(self, area, raw, city):
        self.cfg, self.raw, self.city = AREAS[area], raw, city
        div = next(f for f in self.load("division_area")
                   if f["properties"]["names"]["primary"] == self.cfg["name"]
                   and f["properties"]["subtype"] == "macrohood")
        g = shape(div["geometry"])
        c = g.centroid
        self.lon0, self.lat0 = round(c.x, 5), round(c.y, 5)
        self.hood = self.project(g)
        self.area = self.hood.buffer(MARGIN).simplify(5)
        shapely.prepare(self.area)
        k = math.pi / 180 * EARTH
        x0, z0, x1, z1 = self.area.bounds
        self.lon = [self.lon0 + x / k / math.cos(math.radians(self.lat0)) for x in (x0, x1)]
        self.lat = [self.lat0 - z / k for z in (z1, z0)]
        self.tiles = defaultdict(lambda: {"b": [], "r": [], "g": [], "t": [], "x": [], "s": [], "f": [], "m": [], "c": [],
                                          "d": [], "v": []})

    def load(self, kind):
        data = json.loads((self.raw / f"{kind}.geojson").read_text())
        self.release = data["release"]
        return data["features"]

    def project(self, g):
        k = math.pi / 180 * EARTH
        kx = k * math.cos(math.radians(self.lat0))
        return shapely.transform(g, lambda p: np.column_stack(
            [(p[:, 0] - self.lon0) * kx, -(p[:, 1] - self.lat0) * k]))

    def local(self, kind):
        for f in self.load(kind):
            g = self.project(shape(f["geometry"]))
            if g.intersects(self.area):
                yield g, f["properties"]

    def tile(self, x, z):
        return self.tiles[(math.floor(x / TILE), math.floor(z / TILE))]

    @staticmethod
    def rel(x, z):
        return [round((x % TILE) * 100), round((z % TILE) * 100)]

    # ------------------------------------------------------------ buildings
    def buildings(self):
        self.bld, self.trimmed = [], 0
        for g, p in self.local("building"):
            if p.get("is_underground") or not self.area.contains(g.centroid):
                continue
            for poly in polys(g.buffer(0).simplify(0.35)):
                if poly.area >= 8:
                    self.bld.append((orient(poly), p))
        self.reindex()

    # -------------------------------------------------- open data of the City
    def read(self, name):
        with open(self.city / name, encoding="utf-8-sig") as f:
            yield from csv.DictReader(f)

    def around(self, row):
        return bool(row["long"]) and self.lon[0] < float(row["long"]) < self.lon[1] \
            and self.lat[0] < float(row["lat"]) < self.lat[1]

    def city_blocks(self):
        """Blocks along the property line, moved into register with the streets."""
        x0, z0, x1, z1 = self.area.bounds
        near, ids = [], []
        for f in json.loads((self.city / "blocks.geojson").read_text())["features"]:
            g = self.project(shape(f["geometry"])).buffer(0)
            a, b, c, d = g.bounds
            if a < x1 + 200 and c > x0 - 200 and b < z1 + 200 and d > z0 - 200:
                near.append(g)
                ids.append(f["properties"]["sm"])
        mids = []
        for g, p in self.local("segment"):
            if p.get("class") in ("residential", "primary", "secondary", "tertiary") and g.geom_type == "LineString":
                mids += [g.interpolate(d).coords[0] for d in np.arange(10, g.length - 10, 20)]
        mids, tree = np.array([m for m in mids if self.area.contains(Point(m))]), STRtree(near)

        def clearance(dx, dz):
            """Mean distance from the centrelines to the blocks: largest when in register."""
            _, d = tree.query_nearest(shapely.points(mids - [dx, dz]), return_distance=True, all_matches=False)
            return np.minimum(d, 9).mean()

        best = max((clearance(x, z), x, z) for x in range(-80, 81, 8) for z in range(-80, 81, 8))
        for step in (3, 1, .5):
            best = max((clearance(best[1] + i * step, best[2] + j * step), best[1] + i * step, best[2] + j * step)
                       for i in range(-3, 4) for j in range(-3, 4))
        self.shift = best[1:]
        print("blocks moved by", self.shift, "clearance", round(best[0], 2), "was", round(clearance(0, 0), 2))
        self.blocks = [translate(g, *self.shift) for g in near]
        self.block_id = dict(zip(ids, self.blocks))
        self.blocktree = STRtree(self.blocks)

    def census(self):
        """Street trees of the census, and the pavement width noted beside each."""
        lines_, names = [], []
        for g, p in self.local("segment"):
            if p.get("class") in DRIVABLE - {"service"} and g.geom_type == "LineString" and p.get("names"):
                lines_.append(g)
                names.append(p["names"]["primary"])
        tree, widths, self.street_trees = STRtree(lines_), defaultdict(list), []
        for t in self.read("street_trees.csv"):
            if not self.around(t):
                continue
            q = self.project(Point(float(t["long"]), float(t["lat"])))
            if not self.area.contains(q):
                continue
            self.street_trees.append((q, t))
            try:
                w = float(t["ancho_acera"])
            except ValueError:
                continue
            if 1 <= w <= 8:
                widths[names[tree.nearest(q)]].append(w)
        self.pavement = {n: float(np.median(w)) for n, w in widths.items() if len(w) > 4}

    def door(self, street, number, block=None):
        """Where a door number is, on the property line."""
        spot = None
        for g, p in self.named.get(street_key(street), ()):
            lo = min(v for v in (p["alt_izqini"], p["alt_derini"]) if v is not None)
            hi = max(p["alt_izqfin"] or 0, p["alt_derfin"] or 0)
            if lo - 2 <= number <= hi + 2 and hi > lo:
                on = g.interpolate(min(1, max(0, (number - lo) / (hi - lo))), normalized=True)
                if block is None:
                    return on
                d = block.exterior if block.geom_type == "Polygon" else block.boundary
                q = d.interpolate(d.project(on))
                if q.distance(on) < 30 and (spot is None or q.distance(on) < spot[1]):
                    spot = q, q.distance(on)
        return spot and spot[0]

    def addresses(self):
        """Storeys and use of every parcel, at its door on the property line."""
        streets = self.named = defaultdict(list)
        for f in json.loads((self.city / "streets.geojson").read_text())["features"]:
            g, p = self.project(shape(f["geometry"])), f["properties"]
            if g.geom_type == "LineString" and g.intersects(self.area):
                for n in {street_key(p[k]) for k in ("nom_mapa", "nomoficial", "nomanter") if p[k]}:
                    streets[n].append((g, p))
        parcels, total, found, self.lot = {}, 0, 0, {}
        for u in self.read("uses.csv"):
            block = self.block_id.get(u["SMP"][:u["SMP"].rfind("-")].upper())
            if block is None or not block.intersects(self.area) or not u["PUERTA"].isdigit():
                continue
            total += 1
            spot = self.door(u["CALLE"], int(u["PUERTA"]), block)
            if not spot:
                continue
            found += 1
            m = re.search(r"\d+", u["PISOS"] or "")
            o = parcels.setdefault(u["SMP"].upper(), {"at": spot, "floors": 0, "use": set(), "block": block})
            o["floors"] = max(o["floors"], int(m.group()) if m else 0)
            o["use"].add(u["TIPO1"])
            self.lot[(street_key(u["CALLE"]), int(u["PUERTA"]))] = u["SMP"].upper()
        self.parcels = {k: o for k, o in sorted(parcels.items()) if self.area.contains(o["at"])}
        print(f"addresses placed: {found}/{total}, parcels: {len(self.parcels)}")

    def match(self):
        """Give each footprint the storeys of the doors in front of it. A footprint
        that spans several parcels is cut between their doors."""
        walls = STRtree([w for _, w in self.walls])
        doors = defaultdict(list)
        self.unmatched = {}
        for k, o in self.parcels.items():
            if not o["floors"]:
                continue
            best = min(((self.walls[j][1].distance(o["at"]), j) for j in walls.query(o["at"], "dwithin", distance=7)),
                       default=None)
            if best is None:
                self.unmatched[k] = o
            else:
                i, w = self.walls[best[1]]
                doors[i].append((w, o))
        out = []
        for i, (b, p) in enumerate(self.bld):
            mine = doors.get(i)
            if not mine:
                out.append((b, p))
                continue
            w = max((w for w, _ in mine), key=lambda w: w.length)
            (x1, y1), (x2, y2) = w.coords
            ux, uy = (x2 - x1) / w.length, (y2 - y1) / w.length
            along = lambda q: (q.x - x1) * ux + (q.y - y1) * uy
            spots = sorted((along(o["at"]), o["floors"]) for v, o in mine
                           if v is w or abs((v.coords[1][0] - v.coords[0][0]) * uy - (v.coords[1][1] - v.coords[0][1]) * ux) < .3 * v.length)
            groups = []
            for s, f in spots:
                if groups and (abs(groups[-1][1] - f) < 2 or s - groups[-1][2] < 4):
                    groups[-1][1:] = [max(groups[-1][1], f), s]
                else:
                    groups.append([s, f, s])
            cuts = [-1e3] + [(a[2] + c[0]) / 2 for a, c in zip(groups, groups[1:])] + [1e3]
            for g, lo, hi in zip(groups, cuts, cuts[1:]):
                strip = shapely.Polygon([(x1 + ux * t - uy * d, y1 + uy * t + ux * d)
                                         for t, d in ((lo, -1e3), (hi, -1e3), (hi, 1e3), (lo, 1e3))])
                for n, part in enumerate(polys(b.intersection(strip) if len(groups) > 1 else b)):
                    if part.area >= 8:
                        out.append((orient(part), {**p, "id": f"{p['id']}.{g[0]:.0f}.{n}", "survey": g[1]}))
        self.bld = out
        self.reindex()

    def trim(self):
        """Outlines drawn from aerial pictures lean or follow the eaves: cut away what
        would stand on the carriageway and on the narrowest of pavements."""
        street = unary_union([r["line"].buffer(r["w"] / 2 + 1.3) for r in self.net if r["cls"] != "service"])
        shapely.prepare(street)
        out = []
        for b, p in self.bld:
            if not street.intersects(b):
                out.append((b, p))
                continue
            rest = b.difference(street)
            self.trimmed += not p.get("syn") and b.area - rest.area > 1
            for n, part in enumerate(polys(rest.simplify(0.25).buffer(0))):
                if part.area >= 8:
                    out.append((orient(part), {**p, "id": f"{p['id']}/{n}"} if n else p))
        self.bld = out
        self.reindex()

    def reindex(self):
        self.bgeo = [b for b, _ in self.bld]
        self.btree = STRtree(self.bgeo)

    # ---------------------------------------------------------------- roads
    def measure(self, line):
        """Median distance from the centreline to the property line on each side."""
        sides = ([], [])
        for i in range(1, 8):
            d = line.length * i / 8
            a, b = line.interpolate(max(0, d - 1)), line.interpolate(min(line.length, d + 1))
            n = math.hypot(b.x - a.x, b.y - a.y)
            if n < 0.1:
                continue
            nx, ny, m = -(b.y - a.y) / n, (b.x - a.x) / n, line.interpolate(d)
            for s, sign in ((0, 1), (1, -1)):
                ray = LineString([m, (m.x + nx * sign * 28, m.y + ny * sign * 28)])
                hit = [ray.intersection(self.blocks[j]).distance(m)
                       for j in self.blocktree.query(ray, "intersects") if not self.blocks[j].contains(m)]
                if hit:
                    sides[s].append(min(hit))
        if min(map(len, sides)) < 3:
            return None
        return float(np.median(sides[0])), float(np.median(sides[1]))

    def roads(self):
        self.net, self.paths, self.rails = [], [], []
        for g, p in self.local("segment"):
            if g.geom_type != "LineString":
                continue
            if p["subtype"] == "rail":
                if p.get("class") == "subway" or any("is_disused" in r["values"] for r in p.get("rail_flags", [])):
                    continue
                hidden = in_ranges(p.get("rail_flags"), lambda r: "is_tunnel" in r["values"])
                for a, b in outside(hidden):
                    self.rails += lines(substring(g, a, b, normalized=True).intersection(self.area))
                continue
            cls = p.get("class", "unknown")
            hidden = (in_ranges(p.get("road_flags"), lambda r: {"is_tunnel", "is_indoor"} & set(r["values"]))
                      + in_ranges(p.get("level_rules"), lambda r: r["value"] < 0))
            for a, b in outside(hidden):
                part = substring(g, a, b, normalized=True)
                for ln in lines(part.intersection(self.area)):
                    if ln.length < 0.5:
                        continue
                    if cls not in DRIVABLE:
                        if cls in ("footway", "path", "pedestrian", "cycleway") and \
                                p.get("subclass") not in ("crosswalk", "sidewalk"):
                            self.paths.append((ln, cls))
                        continue
                    self.net.append({"line": ln, "cls": cls, "p": p,
                                     "name": (p.get("names") or {}).get("primary", "")})
        # Streets drawn as two one-way lines: the facades say nothing of one half.
        tree = STRtree([r["line"] for r in self.net])
        for r in self.net:
            ln, cls, p = r["line"], r["cls"], r["p"]
            denied = [x for x in p.get("access_restrictions", []) if x["access_type"] == "denied"
                      and not (x.get("when") or {}).get("mode")]
            head = {(x.get("when") or {}).get("heading") for x in denied}
            r["ow"] = 1 if "backward" in head else -1 if "forward" in head else 0
            mid = ln.interpolate(0.5, normalized=True)
            twin = any(self.net[j] is not r and self.net[j]["name"] == r["name"] != ""
                       and 3 < self.net[j]["line"].distance(mid) < 26
                       and self.beside(ln, self.net[j]["line"], mid)
                       for j in tree.query(mid.buffer(26)))
            width = (p.get("width_rules") or [{}])[0].get("value")
            r["measured"], r["cap"] = False, 99
            if not width:
                width = DEFAULT_WIDTH[cls]
                m = None if twin or cls not in WIDTH_RANGE or ln.length < 25 else self.measure(ln)
                if m:
                    full = m[0] + m[1]
                    side = self.pavement.get(r["name"], 2.8 if full < 20 else 3.6)
                    lo, hi = WIDTH_RANGE[cls]
                    r["cap"] = max(4, 2 * min(m) - 2.4)
                    width = min(max(full - 2 * side, lo), hi)
                    r["measured"] = True
                elif twin:
                    width = r["cap"] = min(width, 9)
            r["w"] = round(width, 1)
        self.smooth_widths()
        surf = unary_union([r["line"].buffer(r["w"] / 2, cap_style="round") for r in self.net])
        # Round the kerbs at the corners, as at a real "ochava".
        self.surface = surf.buffer(2.5).buffer(-2.5).simplify(0.08).intersection(self.area)
        shapely.prepare(self.surface)

    @staticmethod
    def beside(a, b, mid):
        """b runs parallel to a and next to it (not in its continuation)."""
        def heading(line):
            d = line.project(mid)
            p, q = line.interpolate(max(0, d - 4)), line.interpolate(min(line.length, d + 4))
            return math.atan2(q.y - p.y, q.x - p.x)
        h, q = heading(a), b.interpolate(b.project(mid))
        across = abs(-(q.x - mid.x) * math.sin(h) + (q.y - mid.y) * math.cos(h))
        return abs(math.sin(h - heading(b))) < 0.3 and across > 0.8 * q.distance(mid)

    def smooth_widths(self):
        """Parts too short to measure take the usual width of their street."""
        by = defaultdict(list)
        for r in self.net:
            if r["measured"] and r["name"]:
                by[(r["name"], r["cls"])].append((r["w"], r["line"].length))
        for r in self.net:
            v = by.get((r["name"], r["cls"]))
            if v and not r["measured"]:
                ws = np.repeat([w for w, _ in v], [max(1, int(n / 10)) for _, n in v])
                r["w"] = float(np.median(ws))
            r["w"] = round(min(r["w"], r["cap"]), 1)

    # ------------------------------------------- parcels without a footprint
    def infill(self):
        """Parcels surveyed by the City but missing from the footprints. Number of
        storeys and position are real, the outline is a guess: marked "syn"."""
        by_block = defaultdict(list)
        for k, o in self.parcels.items():
            by_block[id(o["block"])].append((k, o))
        added = []
        for items in by_block.values():
            if not any(k in self.unmatched for k, _ in items):
                continue
            block = items[0][1]["block"]
            taken = unary_union([self.bgeo[i] for i in self.btree.query(block, "intersects")] + [self.surface])
            for ring in (orient(q).exterior for q in polys(block.simplify(.5))):
                row = sorted((ring.project(o["at"]), k, o) for k, o in items if ring.distance(o["at"]) < 2)
                n, size = len(row), ring.length
                for i, (at, k, o) in enumerate(row):
                    if k not in self.unmatched or o["use"] & {"ESPACIOS VERDES", "LOTE", "VIA PUBLICA"}:
                        continue
                    before = (at - row[i - 1][0]) % size / 2 if n > 1 else 9
                    after = (row[(i + 1) % n][0] - at) % size / 2 if n > 1 else 9
                    before, after = (min(v, 9) if v > .5 else 4.3 for v in (before, after))
                    a, c = ring.interpolate((at - before) % size), ring.interpolate((at + after) % size)
                    width = a.distance(c)
                    if width < 3:
                        continue
                    ux, uy, d = (c.x - a.x) / width, (c.y - a.y) / width, 13 + 11 * rnd(k)
                    lot = shapely.Polygon([(a.x, a.y), (c.x, c.y), (c.x - uy * d, c.y + ux * d), (a.x - uy * d, a.y + ux * d)])
                    rest = max(polys(lot.buffer(0).intersection(block).difference(taken)), key=lambda q: q.area, default=None)
                    if rest is None or rest.area < .5 * lot.area or not self.area.contains(lot):
                        continue
                    rest = rest.simplify(.2)
                    taken = taken.union(rest)
                    added.append((orient(rest), {"id": k, "syn": 1, "survey": o["floors"]}))
        self.bld += added
        self.reindex()
        self.invented = len(added)

    # ------------------------------------------------------ building details
    def facades(self):
        """For each wall: does it face a street, or is it a blind 'medianera'?"""
        segs, owner = [], []
        for i, b in enumerate(self.bgeo):
            c = np.asarray(b.exterior.coords)
            for j in range(len(c) - 1):
                (x1, y1), (x2, y2) = c[j], c[j + 1]
                n = math.hypot(x2 - x1, y2 - y1) or 1
                # exterior rings are counter-clockwise, so the outside is on the right
                ox, oy = (y2 - y1) / n, -(x2 - x1) / n
                mx, my = (x1 + x2) / 2, (y1 + y2) / 2
                segs.append([(mx + ox * .3, my + oy * .3), (mx + ox * 7, my + oy * 7)])
                owner.append((i, j, n))
        rays = shapely.linestrings(np.array(segs))
        near = shapely.distance(shapely.get_point(rays, 0), self.surface)
        far = shapely.distance(shapely.get_point(rays, 1), self.surface)
        blocked = np.zeros(len(rays), bool)
        q, t = self.btree.query(rays, "intersects")
        own = np.array([o[0] for o in owner])
        blocked[q[t != own[q]]] = True
        street = (near < 13) & ((far == 0) | (far < near - 2)) & ~blocked
        # Deep setbacks of parks and hospitals still get windows.
        open_ = ~blocked & ~street
        self.flags = defaultdict(dict)
        self.walls = []
        for k, (i, j, n) in enumerate(owner):
            self.flags[i][j] = 2 if street[k] else 1 if open_[k] else 0
            if street[k] and n > 3:
                c = self.bgeo[i].exterior.coords
                self.walls.append((i, LineString([c[j], c[j + 1]])))

    def emit_buildings(self):
        avenue = unary_union([r["line"] for r in self.net if r["cls"] in AVENUES and r["w"] >= 9])
        self.stats = {"buildings": len(self.bld), "surveyed": 0, "invented": self.invented,
                      "trimmed": self.trimmed}
        self.heights = []
        for i, (b, p) in enumerate(self.bld):
            floors, h, est = p.get("num_floors"), p.get("height"), 0
            facing = 2 in self.flags[i].values()
            if "survey" in p:
                h, floors = None, p["survey"]
                self.stats["surveyed"] += 1
            elif h or floors:
                floors = floors or max(1, round(h / 3))
            else:
                est, floors = 1, self.guess(b, p, facing, avenue.distance(b) < 22)
            h = round(h or 3.9 + (floors - 1) * 2.8, 1)
            self.heights.append(h)
            ox, oz = (math.floor(v / TILE) * TILE for v in (b.centroid.x, b.centroid.y))
            rings = [[round((v - o) * 100) for x, z in r.coords[:-1] for v, o in ((x, ox), (z, oz))]
                     for r in (b.exterior, *b.interiors)]
            o = {"p": rings, "h": h, "n": floors, "e": "".join(
                str(self.flags[i][j]) for j in range(len(b.exterior.coords) - 1)),
                "c": int(rnd(p["id"] + "c") * 1000)}
            if est:
                o["est"] = 1
            if p.get("syn"):
                o["syn"] = 1
            if i in self.care.owned:
                o["k"] = 1
            name = (p.get("names") or {}).get("primary")
            if name:
                o["name"] = name
            self.tile(b.centroid.x, b.centroid.y)["b"].append(o)

    @staticmethod
    def guess(b, p, facing, on_avenue):
        """Plausible storeys where neither the survey nor the footprints have any."""
        r, r2 = rnd(p["id"]), rnd(p["id"] + "h")
        if b.area < 45 or not facing:
            return 1 if r < .55 else 2
        # Towers have a door, so the survey knows them: what is left is mostly low.
        return 1 + int(r2 * 2) if r < .8 or not on_avenue else 3 + int(r2 * 3)

    # ------------------------------------------------------ ground per tile
    def ground(self):
        layers = defaultdict(list)
        kinds = {"park": "park", "grass": "park", "garden": "park", "dog_park": "park",
                 "pitch": "pitch", "playground": "play", "railway": "rail"}
        for src in ("land_use", "land"):
            for g, p in self.local(src):
                if p.get("class") in kinds:
                    layers[kinds[p["class"]]] += polys(g.buffer(0))
        for g, p in self.local("water"):
            if p.get("class") in ("water", "pond", "basin", "fountain"):
                layers["water"] += polys(g.buffer(0))
        layers["rail"] += [r.buffer(2.3, cap_style="flat") for r in self.rails]
        layers["path"] = [ln.buffer(1.4) for ln, _ in self.paths]
        self.layers, taken = {}, self.surface
        for k in ("water", "play", "pitch", "rail", "path", "park"):
            g = unary_union(layers[k]).intersection(self.area)
            if k == "path":     # only inside parks: elsewhere it is the pavement
                g = g.intersection(unary_union(layers["park"]))
            self.layers[k] = g.difference(taken)
            taken = taken.union(g)
        x0, z0, x1, z1 = self.area.bounds
        for i in range(math.floor(x0 / TILE), math.floor(x1 / TILE) + 1):
            for j in range(math.floor(z0 / TILE), math.floor(z1 / TILE) + 1):
                cell = box(i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE)
                if not cell.intersects(self.area):
                    continue
                t = self.tiles[(i, j)]
                t["r"] = self.enc(self.surface.intersection(cell), i, j)
                t["g"] = self.enc(cell.difference(self.surface), i, j)
                t["l"] = {k: e for k, g in self.layers.items()
                          if (e := self.enc(g.intersection(cell), i, j))}
                for r in self.rails:
                    for ln in lines(r.intersection(cell)):
                        t["m"].append([round(v * 100) for x, z in ln.coords
                                       for v in (x - i * TILE, z - j * TILE)])

    @staticmethod
    def enc(g, i, j):
        out = []
        for p in polys(g):
            if p.area < 0.5:
                continue
            p = orient(p)
            out.append([[round((v - o) * 100) for x, z in r.coords[:-1]
                         for v, o in ((x, i * TILE), (z, j * TILE))]
                        for r in (p.exterior, *p.interiors) if len(r.coords) > 3])
        return out

    # ------------------------------------------------------ street furniture
    def furniture(self):
        rtree = STRtree([r["line"] for r in self.net])

        def road_at(pt):
            r = self.net[rtree.nearest(pt)]
            d = r["line"].project(pt)
            a = r["line"].interpolate(max(0, d - 1.5))
            b = r["line"].interpolate(min(r["line"].length, d + 1.5))
            return r, r["line"].interpolate(d), math.atan2(b.y - a.y, b.x - a.x)

        def kerbside(pt, extra=.8):
            """Move a point mapped on the carriageway to the nearest pavement."""
            r, on, ang = road_at(pt)
            side = 1 if (pt.x - on.x) * -math.sin(ang) + (pt.y - on.y) * math.cos(ang) >= 0 else -1
            for sd in (side, -side):
                for off in (0, 1.5, 3, 5):
                    d = r["w"] / 2 + extra + off
                    q = Point(on.x - math.sin(ang) * d * sd, on.y + math.cos(ang) * d * sd)
                    if not self.surface.intersects(q) and not len(self.btree.query(q, "intersects")):
                        return q, ang + (math.pi if sd > 0 else 0)
            return None

        def corner(pt, clear=.5):
            """Nearest free spot of pavement around a point in a crossroads."""
            for d in np.arange(2, 20, .75):
                for a in range(0, 360, 15):
                    q = Point(pt.x + d * math.cos(math.radians(a + 7)), pt.y + d * math.sin(math.radians(a + 7)))
                    if self.surface.distance(q) > clear and not len(self.btree.query(q, "dwithin", distance=.4)):
                        return q
            return None

        kinds = {"traffic_signals": "light", "bench": "bench",
                 "waste_basket": "bin", "bicycle_rental": "ecobici", "street_lamp": "lamp"}
        seen = defaultdict(list)
        for g, p in self.local("infrastructure"):
            if g.geom_type != "Point":
                continue
            if p["class"] == "crossing":
                r, on, ang = road_at(g)
                if g.distance(on) < 3 and r["cls"] != "service":
                    if all(on.distance(o) > 3 for o in seen["x"]):
                        seen["x"].append(on)
                        self.tile(on.x, on.y)["x"].append(
                            self.rel(on.x, on.y) + [round(math.degrees(ang)), round(r["w"] * 100)])
                continue
            kind = kinds.get(p["class"])
            if not kind:
                continue
            if kind == "light":
                q = corner(g)
                at = q and (q, road_at(g)[2])
            else:
                at = (g, 0.0) if not self.surface.intersects(g) else kerbside(g)
            if not at or any(at[0].distance(o) < 2 for o in seen[kind]):
                continue
            seen[kind].append(at[0])
            q, ang = at
            item = self.rel(q.x, q.y) + [round(math.degrees(ang)) % 360, kind]
            name = (p.get("names") or {}).get("primary")
            if name and kind == "ecobici":
                item.append(name)
            self.tile(q.x, q.y)["f"].append(item)

        # Street name plates, where two named streets meet.
        nodes = defaultdict(dict)
        for r in self.net:
            c = r["line"].coords
            for k, v in enumerate(c):
                o = c[k + 1] if k + 1 < len(c) else c[k - 1]
                if r["name"]:
                    nodes[(round(v[0], 1), round(v[1], 1))].setdefault(
                        r["name"], round(math.degrees(math.atan2(o[1] - v[1], o[0] - v[0]))) % 180)
        for (x, z), names in sorted(nodes.items()):
            if len(names) < 2 or any(Point(x, z).distance(o) < 18 for o in seen["plate"]):
                continue
            q = corner(Point(x, z), .9)
            if q:
                seen["plate"].append(Point(x, z))
                self.tile(q.x, q.y)["c"].append(
                    self.rel(q.x, q.y) + [v for n in list(names.items())[:2] for v in n])

        self.stats |= {"trees": self.trees(rtree), "crossings": len(seen["x"]),
                       "bus_stops": self.buses(), "traffic_lights": len(seen["light"]),
                       "corners": len(seen["plate"])}

    # ------------------------------------------------------------------ buses
    def buses(self):
        """Lay the official routes on the streets and put their stops at the kerb."""
        key = lambda p: (round(p[0] * 5), round(p[1] * 5))
        net = [(r, [(round(x, 1), round(z, 1)) for x, z in r["line"].coords]) for r in self.net
               if r["cls"] != "service"]
        uses = Counter()
        for _, c in net:
            for k, p in enumerate(c):
                uses[key(p)] += 2 if k in (0, len(c) - 1) else 1
        out, place, edges = defaultdict(list), {}, []
        for r, c in net:
            start = 0
            for k in range(1, len(c)):
                if uses[key(c[k])] < 2:
                    continue
                ln = c[start:k + 1]
                start = k
                a, b = key(ln[0]), key(ln[-1])
                if a == b:
                    continue
                place.setdefault(a, ln[0]), place.setdefault(b, ln[-1])
                for f, t, pts, wrong in ((a, b, ln, r["ow"] == -1), (b, a, ln[::-1], r["ow"] == 1)):
                    out[f].append(len(edges))
                    edges.append((f, t, LineString(pts), r, wrong))
        zone, half = self.hood.buffer(MARGIN - 45), defaultdict(float)
        for f, _, _, r, _ in edges:
            half[f] = max(half[f], r["w"] / 2)
        nodes = list(place)
        ntree = STRtree([Point(place[k]) for k in nodes])
        routes, poles = [], []
        for b in json.loads((self.city / "buses.json").read_text()):
            whole = self.project(LineString(b["shape"]))
            parts = [p for p in lines(whole.intersection(zone)) if p.length > 250]
            for part in parts:
                ends = [nodes[ntree.nearest(Point(part.coords[k]))] for k in (0, -1)]
                cost = {}

                def price(i):
                    if i not in cost:
                        _, _, g, _, wrong = edges[i]
                        off = np.mean([part.distance(g.interpolate(t, normalized=True)) for t in (.1, .3, .5, .7, .9)])
                        cost[i] = g.length * (.04 + (off / 6) ** 2) * (200 if wrong else 1)
                    return cost[i]
                best, back, heap = {ends[0]: 0}, {}, [(0, ends[0])]
                while heap:
                    d, n = heapq.heappop(heap)
                    if n == ends[1]:
                        break
                    if d > best[n]:
                        continue
                    for i in out[n]:
                        t, v = edges[i][1], d + price(i)
                        if v < best.get(t, 1e18):
                            best[t], back[t] = v, i
                            heapq.heappush(heap, (v, t))
                path, n = [], ends[1]
                while n != ends[0] and n in back:
                    path.insert(0, back[n])
                    n = edges[back[n]][0]
                if n != ends[0] or len(path) < 2:
                    continue
                laid = LineString([c for i in path for c in edges[i][2].coords])
                gap = np.mean([part.distance(laid.interpolate(t, normalized=True)) for t in np.linspace(0, 1, 40)])
                if gap > 20 or any(edges[i][4] for i in path):
                    print("bus route set aside:", b["line"], b["sign"], round(gap, 1), sum(edges[i][4] for i in path))
                    continue
                k = len(routes)
                routes.append([b["line"], b["way"], b["sign"], b["trips"],
                               [v for i in path for v in place[edges[i][0]]] + list(place[edges[path[-1]][1]])])
                for name, lon, lat in b["stops"]:
                    q = self.project(Point(lon, lat))
                    i = min(path, key=lambda i: edges[i][2].distance(q))
                    f, t, g, r, _ = edges[i]
                    lo, hi = half[f] + 9, g.length - half[t] - 5
                    if g.distance(q) > 28 or hi < lo:
                        continue
                    s = min(hi, max(lo, g.project(q)))
                    near = next((p for p in poles if p["i"] == i and abs(p["s"] - s) < 13), None)
                    if near:
                        near["r"] |= {k}
                    else:
                        poles.append({"i": i, "s": s, "name": name, "r": {k}})
        stops = []
        for p in poles:
            _, _, g, r, _ = edges[p["i"]]
            u, v = g.interpolate(max(0, p["s"] - 1)), g.interpolate(p["s"] + 1)
            a = math.atan2(v.y - u.y, v.x - u.x)
            o, c = r["w"] / 2 + .8, g.interpolate(p["s"])
            x, z = c.x - math.sin(a) * o, c.y + math.cos(a) * o
            stops.append([round(x, 1), round(z, 1), round(math.degrees(a)) % 360, p["name"], sorted(p["r"])])
            named = sorted({routes[k][0] for k in p["r"]}, key=int)
            self.tile(x, z)["f"].append(self.rel(x, z) + [round(math.degrees(a) + 180) % 360, "bus", " ".join(named)])
        self.lines = {"routes": routes, "stops": stops}
        self.stats |= {"bus_lines": len({r[0] for r in routes}), "bus_routes": len(routes)}
        return len(stops)

    def trees(self, rtree):
        """Every tree of the two censuses, with its height and kind of crown."""
        n, grid = 0, defaultdict(list)

        def put(q, name, height, gap):
            nonlocal n
            kind = GENUS.get(name.split(" ")[0].capitalize(), 0)
            try:
                h = float(height)
            except ValueError:
                h = 0
            if not 2 <= h <= 30:
                h = TREE_HEIGHT.get(kind, 7)
            c = (int(q.x // 4), int(q.y // 4))
            if any(q.distance(o) < gap for a in (-1, 0, 1) for b in (-1, 0, 1) for o in grid[(c[0] + a, c[1] + b)]):
                return False
            if self.surface.distance(q) < .25 or not self.area.contains(q) or len(self.btree.query(q, "dwithin", distance=.5)):
                return False
            grid[c].append(q)
            self.tile(q.x, q.y)["t"].append(self.rel(q.x, q.y) + [round(h * 10), kind])
            n += 1
            return True

        # Positions in the street census are those of the door: bring each tree to the kerb.
        for q, t in sorted(self.street_trees, key=lambda v: int(v[1]["nro_registro"])):
            r = self.net[rtree.nearest(q)]
            at = r["line"].project(q)
            for step in (0, 5, -5, 10, -10, 15, -15, 20, -20):
                d = at + step
                if not 1 < d < r["line"].length - 1:
                    continue
                a, b, on = (r["line"].interpolate(d + v) for v in (-.5, .5, 0))
                ux, uy = b.x - a.x, b.y - a.y
                side = 1 if (q.x - on.x) * -uy + (q.y - on.y) * ux >= 0 else -1
                off = (r["w"] / 2 + .8) * side
                if put(Point(on.x - uy * off, on.y + ux * off), t["nombre_cientifico"], t["altura_arbol"], 3.2):
                    break
        for t in self.read("park_trees.csv"):
            if self.around(t):
                q = self.project(Point(float(t["long"]), float(t["lat"])))
                put(q, t["nombre_cie"], t["altura_tot"], 1)
        return n

    def signs(self):
        """Real shop names, on the street wall nearest to where the shop is mapped."""
        tree = STRtree([w for _, w in self.walls])
        used, n, names, self.shopfronts = defaultdict(list), 0, set(), []
        shops = [(g, p) for g, p in self.local("place")
                 if p.get("basic_category") in SHOPS and p.get("confidence", 0) >= .6
                 and p.get("operating_status", "open") == "open"]
        for g, p in sorted(shops, key=lambda s: (-s[1]["confidence"], s[1]["id"])):
            name = " ".join(p["names"]["primary"].split())
            if len(name) > 30:
                continue
            best = None
            for k in tree.query(g, "dwithin", distance=14):
                i, w = self.walls[k]
                if i in self.care.owned:
                    continue
                width = min(5.0, w.length - .6)
                at = min(max(w.project(g), width / 2 + .2), w.length - width / 2 - .2)
                if all(abs(at - a) > (width + o) / 2 + .2 for a, o in used[k]):
                    d = g.distance(w.interpolate(at))
                    if best is None or d < best[0]:
                        best = (d, k, at, width)
            if not best:
                continue
            _, k, at, width = best
            i, w = self.walls[k]
            q, (a, b) = w.interpolate(at), w.coords
            if (name.lower(), round(q.x / 60), round(q.y / 60)) in names:
                continue
            names.add((name.lower(), round(q.x / 60), round(q.y / 60)))
            used[k].append((at, width))
            ang = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
            self.tile(q.x, q.y)["s"].append(
                self.rel(q.x, q.y) + [round(ang) % 360, round(width * 100), name])
            self.shopfronts.append((q, math.radians(ang), width, p["basic_category"], name))
            n += 1
        self.stats["signs"] = n

    # --------------------------------------------------------------- output
    def write(self, out):
        self.buildings()
        self.city_blocks()
        self.census()
        self.roads()
        self.trim()
        self.addresses()
        self.facades()
        self.care = Hospitals(self)
        self.care.storeys(street_key)
        self.match()
        self.infill()
        self.trim()
        self.facades()
        self.care.find()
        self.emit_buildings()
        self.ground()
        self.furniture()
        self.signs()
        Decor(self, rnd).run()
        if out.exists():
            shutil.rmtree(out)
        (out / "tiles").mkdir(parents=True)
        dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
        names, size = [], 0
        for (i, j), t in sorted(self.tiles.items()):
            s = dump({k: v for k, v in t.items() if v})
            size += len(s)
            names.append([i, j])
            (out / "tiles" / f"{i}_{j}.json").write_text(s)
        flat = lambda ln: [round(v, 1) for c in ln.coords for v in c]
        net = [[r["cls"], r["name"], r["w"], r["ow"], flat(r["line"])] + ([r["bike"]] if r.get("bike") else [])
               for r in self.net]
        (out / "roads.json").write_text(dump(net))
        self.stats |= {"roads": len(net), "road_km": round(sum(r["line"].length for r in self.net) / 1000, 1),
                       "widths_measured": sum(r["measured"] for r in self.net)}
        (out / "buses.json").write_text(dump(self.lines))
        parks = [flat(p.exterior) for p in polys(self.layers["park"].simplify(1)) if p.area > 150]
        (out / "index.json").write_text(dump({
            "name": self.cfg["name"], "release": self.release, "tile": TILE, "spawn": self.spawn(),
            "origin": [self.lon0, self.lat0], "tiles": names, "stats": self.stats,
            "hood": [flat(p.exterior) for p in polys(self.hood.simplify(1))],
            "limit": [flat(p.exterior) for p in polys(self.hood.buffer(MARGIN - 40).simplify(5))],
            "parks": parks, "hospitals": self.hospitals}))
        print(json.dumps(self.stats, indent=1), f"{len(names)} tiles, {size / 1e6:.1f} MB")

    def spawn(self):
        """On the pavement beside the configured corner, facing along the street."""
        q = self.project(Point(*self.cfg["spawn"]))
        r = min((r for r in self.net if r["cls"] != "service"), key=lambda r: r["line"].distance(q))
        on = r["line"].interpolate(r["line"].project(q))
        d = on.distance(q) or 1
        for off in np.arange(r["w"] / 2 + 1, r["w"] / 2 + 8, .5):
            s = Point(on.x + (q.x - on.x) / d * off, on.y + (q.y - on.y) / d * off)
            if not self.surface.intersects(s) and not len(self.btree.query(s, "dwithin", distance=.5)):
                return [round(s.x, 1), round(s.y, 1)]
        return [round(on.x, 1), round(on.y, 1)]


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--area", default="almagro", choices=AREAS)
    ap.add_argument("--raw", type=Path, required=True)
    ap.add_argument("--city", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    Builder(a.area, a.raw, a.city).write(a.out)
    fire_stations.write(a.city / "stations.csv", a.out)
    police_stations.write(a.city / "police.geojson", a.out)
    services.write(a.raw / "place.geojson", a.out)
