#!/usr/bin/env python3
"""Turn the raw GeoJSON layers into the streamed map the game loads.

World frame: metres around the area's origin, x to the east, z to the SOUTH
(so north is -z, as in Three.js). Everything in a tile is stored in integer
centimetres, relative to the tile's north-west corner.

  python tools/build_map.py --area almagro --raw data/raw/almagro --out public/map/almagro
"""
import argparse
import hashlib
import json
import math
import shutil
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import LineString, Point, box, shape
from shapely.geometry.polygon import orient
from shapely.ops import substring, unary_union

AREAS = json.loads((Path(__file__).parent / "areas.json").read_text())
TILE = 250
MARGIN = 220          # streets kept around the neighbourhood boundary
EARTH = 6378137.0
DRIVABLE = {"primary", "secondary", "tertiary", "residential", "living_street",
            "service", "unclassified", "unknown"}
AVENUES = {"primary", "secondary", "tertiary"}
DEFAULT_WIDTH = {"primary": 13, "secondary": 12, "tertiary": 9.5, "residential": 7.5,
                 "living_street": 6, "service": 4, "unclassified": 7, "unknown": 5}
WIDTH_RANGE = {"primary": (9, 20), "secondary": (8, 20), "tertiary": (7.5, 14),
               "residential": (5.5, 10), "living_street": (4, 8)}
SHOPS = {"restaurant", "casual_eatery", "bar", "coffee_shop", "cafe", "fast_food_restaurant",
         "food_and_beverage_store", "convenience_store", "pharmacy_and_drug_store",
         "bank_or_credit_union", "hardware_home_and_garden_store", "fashion_and_apparel_store",
         "books_music_and_video_store", "electronics_store", "toys_and_games_store",
         "animal_and_pet_store", "flowers_and_gifts_store", "sporting_goods_store",
         "gas_station", "movie_theater", "theatre_venue", "laundry_service", "hotel",
         "warehouse_club_store", "personal_care_and_beauty_store", "specialty_store",
         "music_venue", "vehicle_parts_store", "gym"}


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
    def __init__(self, area, raw):
        self.cfg, self.raw = AREAS[area], raw
        div = next(f for f in self.load("division_area")
                   if f["properties"]["names"]["primary"] == self.cfg["name"]
                   and f["properties"]["subtype"] == "macrohood")
        g = shape(div["geometry"])
        c = g.centroid
        self.lon0, self.lat0 = round(c.x, 5), round(c.y, 5)
        self.hood = self.project(g)
        self.area = self.hood.buffer(MARGIN).simplify(5)
        self.tiles = defaultdict(lambda: {"b": [], "r": [], "g": [], "t": [], "x": [], "s": [], "f": [], "m": [], "c": []})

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
        self.bld = []
        for g, p in self.local("building"):
            if p.get("is_underground") or not self.area.contains(g.centroid):
                continue
            for poly in polys(g.buffer(0).simplify(0.35)):
                if poly.area >= 8:
                    self.bld.append((orient(poly), p))
        self.bgeo = [b for b, _ in self.bld]
        self.btree = STRtree(self.bgeo)

    # ---------------------------------------------------------------- roads
    def measure(self, line):
        """Median distance from the centreline to the facades on each side."""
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
                hit = [self.bgeo[j].distance(m) if self.bgeo[j].contains(m)
                       else ray.intersection(self.bgeo[j]).distance(m)
                       for j in self.btree.query(ray, "intersects")]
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
                    side = 2.2 if full < 13 else 3.6 if full < 20 else 4.5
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
        """One measured width per street and class, so that kerbs do not jump at each corner."""
        by = defaultdict(list)
        for r in self.net:
            if r["measured"] and r["name"]:
                by[(r["name"], r["cls"])].append((r["w"], r["line"].length))
        for r in self.net:
            v = by.get((r["name"], r["cls"]))
            if v:
                ws = np.repeat([w for w, _ in v], [max(1, int(n / 10)) for _, n in v])
                r["w"] = float(np.median(ws))
            r["w"] = round(min(r["w"], r["cap"]), 1)

    # --------------------------------------------- blocks missing in the data
    def infill(self):
        """The sources have next to no footprint in some blocks. Line those with
        invented houses on typical 8.66 m lots, marked "syn" in the output."""
        keep = {"park", "dog_park", "garden", "pitch", "playground", "railway", "pedestrian", "grass"}
        open_ = unary_union([g for g, p in self.local("land_use") if p.get("class") in keep]
                            + [r.buffer(9) for r in self.rails])
        added = []
        for n, block in enumerate(polys(self.area.difference(self.surface))):
            if block.area < 1500:
                continue
            near = [self.bgeo[i] for i in self.btree.query(block, "intersects")]
            if sum(g.intersection(block).area for g in near) / block.area > .3:
                continue
            inner = max(polys(block.buffer(-3.6, join_style="mitre").simplify(1)), key=lambda q: q.area, default=None)
            if inner is None:
                continue
            inner, taken = orient(inner), unary_union([*near, open_])
            c = list(inner.exterior.coords)
            for e in range(len(c) - 1):
                (x1, y1), (x2, y2) = c[e], c[e + 1]
                length = math.hypot(x2 - x1, y2 - y1)
                if length < 6:
                    continue
                ux, uy = (x2 - x1) / length, (y2 - y1) / length
                lots = max(1, round(length / 8.66))
                w, k = length / lots, 0
                while k < lots:
                    key = f"syn{n}.{e}.{k}"
                    wide = 2 if rnd(key + "w") < .25 and k + 2 <= lots else 1
                    a, b, d = k * w, (k + wide) * w, 13 + 11 * rnd(key + "d")
                    k += wide
                    lot = shapely.Polygon([(x1 + ux * t - uy * v, y1 + uy * t + ux * v)
                                           for t, v in ((a, 0), (b, 0), (b, d), (a, d))])
                    rest = max(polys(lot.intersection(inner).difference(taken)), key=lambda q: q.area, default=None)
                    if rest is None or rest.area < .6 * lot.area or not self.area.contains(lot):
                        continue
                    rest = rest.simplify(.2)
                    taken = taken.union(rest)
                    added.append((orient(rest), {"id": key, "syn": 1}))
        self.bld += added
        self.bgeo = [b for b, _ in self.bld]
        self.btree = STRtree(self.bgeo)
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
        self.stats = {"buildings": len(self.bld), "height_known": 0, "invented": self.invented}
        self.heights = []
        for i, (b, p) in enumerate(self.bld):
            floors, h, est = p.get("num_floors"), p.get("height"), 0
            facing = 2 in self.flags[i].values()
            if h or floors:
                self.stats["height_known"] += 1
                floors = floors or max(1, round(h / 3))
            else:
                est, floors = 1, self.guess(b, p, facing, avenue.distance(b) < 22)
            h = round(h or 3.9 + (floors - 1) * 2.9, 1)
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
            name = (p.get("names") or {}).get("primary")
            if name:
                o["name"] = name
            self.tile(b.centroid.x, b.centroid.y)["b"].append(o)

    @staticmethod
    def guess(b, p, facing, on_avenue):
        """Plausible storeys where the sources have none (most of Almagro)."""
        r, r2 = rnd(p["id"]), rnd(p["id"] + "h")
        if b.area < 45 or not facing:
            return 1 if r < .55 else 2
        if b.area > 1500:
            return 2 + int(r * 3)
        if on_avenue and b.area > 110:
            return 2 + int(r2 * 2) if r < .38 else 6 + int(r2 * 8)
        if b.area > 130:
            return 1 + int(r2 * 2) if r < .55 else 3 + int(r2 * 2) if r < .72 else 6 + int(r2 * 5)
        return 1 + int(r2 * 2) if r < .8 else 3 + int(r2 * 2)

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

        kinds = {"bus_stop": "bus", "traffic_signals": "light", "bench": "bench",
                 "waste_basket": "bin", "bicycle_rental": "ecobici", "subway_station": "subte",
                 "street_lamp": "lamp"}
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
                at = (g, 0.0) if not self.surface.intersects(g) and kind != "bus" else kerbside(g)
            if not at or any(at[0].distance(o) < 2 for o in seen[kind]):
                continue
            seen[kind].append(at[0])
            q, ang = at
            item = self.rel(q.x, q.y) + [round(math.degrees(ang)) % 360, kind]
            name = (p.get("names") or {}).get("primary")
            if name and kind in ("subte", "bus", "ecobici"):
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

        real = [g for g, p in self.local("land") if p.get("class") == "tree" and g.geom_type == "Point"]
        for g, p in self.local("land"):
            if p.get("class") == "tree_row":
                real += [g.interpolate(d) for d in np.arange(0, g.length, 7)]
        real = [g for g in real if not self.surface.intersects(g)]
        fill = []
        for k, r in enumerate(self.net):
            if r["cls"] == "service":
                continue
            for sd in (1, -1):
                d = 12 + 4 * rnd(f"{r['p']['id']}{sd}")
                while d < r["line"].length - 11:
                    a, b = r["line"].interpolate(d - .5), r["line"].interpolate(d + .5)
                    n, off = a.distance(b) or 1, r["w"] / 2 + .9
                    q = Point(a.x - (b.y - a.y) / n * off * sd, a.y + (b.x - a.x) / n * off * sd)
                    if rnd(f"{k},{sd},{d:.1f}") < .72 and not self.surface.intersects(q):
                        fill.append(q)
                    d += 8.5
        # Trees inside the parks, on a jittered grid, clear of the paths.
        park = self.layers["park"]
        px0, pz0, px1, pz1 = park.bounds
        for x in np.arange(px0, px1, 9):
            for z in np.arange(pz0, pz1, 9):
                k = f"{x:.0f},{z:.0f}"
                q = Point(x + 7 * rnd(k), z + 7 * rnd(k + "z"))
                if rnd(k + "p") < .6 and park.contains(q):
                    fill.append(q)
        kept, grid = 0, defaultdict(list)
        for src, pts in ((1, real), (0, fill)):
            for q in pts:
                c = (int(q.x // 5), int(q.y // 5))
                if any(q.distance(o) < (1.5 if src else 4) for a in (-1, 0, 1) for b in (-1, 0, 1)
                       for o in grid[(c[0] + a, c[1] + b)]):
                    continue
                if not self.area.contains(q) or len(self.btree.query(q, "dwithin", distance=.7)):
                    continue
                grid[c].append(q)
                kept += 1
                self.tile(q.x, q.y)["t"].append(
                    self.rel(q.x, q.y) + [round(55 + 45 * rnd(f"{q.x:.1f}{q.y:.1f}")), src])
        self.stats |= {"trees": kept, "trees_mapped": len(real), "crossings": len(seen["x"]),
                       "bus_stops": len(seen["bus"]), "traffic_lights": len(seen["light"]),
                       "corners": len(seen["plate"])}

    def signs(self):
        """Real shop names, on the street wall nearest to where the shop is mapped."""
        tree = STRtree([w for _, w in self.walls])
        used, n, names = defaultdict(list), 0, set()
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
            n += 1
        self.stats["signs"] = n

    # --------------------------------------------------------------- output
    def write(self, out):
        self.buildings()
        self.roads()
        self.infill()
        self.facades()
        self.emit_buildings()
        self.ground()
        self.furniture()
        self.signs()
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
        net = [[r["cls"], r["name"], r["w"], r["ow"], flat(r["line"])] for r in self.net]
        (out / "roads.json").write_text(dump(net))
        self.stats |= {"roads": len(net), "road_km": round(sum(r["line"].length for r in self.net) / 1000, 1),
                       "widths_measured": sum(r["measured"] for r in self.net)}
        parks = [flat(p.exterior) for p in polys(self.layers["park"].simplify(1)) if p.area > 150]
        (out / "index.json").write_text(dump({
            "name": self.cfg["name"], "release": self.release, "tile": TILE, "spawn": self.spawn(),
            "origin": [self.lon0, self.lat0], "tiles": names, "stats": self.stats,
            "hood": [flat(p.exterior) for p in polys(self.hood.simplify(1))],
            "limit": [flat(p.exterior) for p in polys(self.hood.buffer(MARGIN - 40).simplify(5))],
            "parks": parks}))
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
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    Builder(a.area, a.raw).write(a.out)
