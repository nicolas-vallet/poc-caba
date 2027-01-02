"""Street scenery: what stands on the pavements, in the squares and along the kerbs.

Runs at the end of build_map.py. Every item goes to the `d` list of a tile:
  [x, z, angle, kind, info, 1 if invented]
The item's own +z axis looks towards the street (or away from the wall it stands against).
Real items come from the open data of the City and from OpenStreetMap. Most were mapped
by GPS or by address, so each one is brought to the kerb or to the lawn next to it.
"""
import csv
import json
import math
import unicodedata
from collections import defaultdict

import numpy as np
import shapely
import shapely.affinity
from shapely import STRtree
from shapely.geometry import LineString, Point, shape
from shapely.ops import unary_union

QUIET = {"residential", "living_street", "unclassified"}
TERRACE = {"restaurant", "casual_eatery", "bar", "coffee_shop", "cafe", "fast_food_restaurant"}
# What other shops put in front of their window
GOODS = {"hardware_home_and_garden_store": "tools", "fashion_and_apparel_store": "rail", "books_music_and_video_store": "books",
         "toys_and_games_store": "balloons", "vehicle_parts_store": "tyres", "animal_and_pet_store": "sacks"}
ON_WALL = {"barber", "neon", "bulbs", "scaffold", "shrine"}
# Campo Inchauspe / Gauss-Krüger Buenos Aires, used by the cycle lane file
GKBA = dict(lon=-58.4627, lat=-34.6297166, a=6378388.0, e2=0.00672267)


def plain(t):
    return unicodedata.normalize("NFD", t.upper()).encode("ascii", "ignore").decode()


def title(t):
    """'HJE. A LA BANDERA' → 'Hje. a la Bandera'."""
    small = {"a", "al", "de", "del", "la", "las", "los", "el", "y", "e", "en"}
    w = [v.lower() if v.lower() in small else v.capitalize() for v in t.split()]
    return " ".join(w)[:1].upper() + " ".join(w)[1:]


class Decor:
    def __init__(self, b, rnd):
        self.b, self.rnd = b, rnd
        self.count = defaultdict(int)
        self.streets = [r for r in b.net if r["cls"] != "service"]
        self.stree = STRtree([r["line"] for r in self.streets])
        self.grid = defaultdict(list)
        size = {"bus": 2.4, "ecobici": 3.9, "subte": 2, "light": .5, "bench": 1, "bin": .5, "lamp": .3}
        self.stops = []
        for (i, j), t in b.tiles.items():
            at = lambda v: (i * 250 + v[0] / 100, j * 250 + v[1] / 100)
            for v in t["f"]:
                self.take(*at(v), size[v[3]])
                if v[3] == "bus":
                    self.stops.append(Point(at(v)))
            for v in t["t"]:
                self.take(*at(v), .55)
            for v in t["c"]:
                self.take(*at(v), .3)
        self.stoptree = STRtree(self.stops)
        ends = defaultdict(list)
        for r in self.streets:
            c = r["line"].coords
            for k, v in enumerate(c):
                ends[(round(v[0], 1), round(v[1], 1))] += [r] * (1 if k in (0, len(c) - 1) else 2)
        self.nodes = [(Point(p), rs) for p, rs in sorted(ends.items()) if len(rs) > 2]
        self.ntree = STRtree([p for p, _ in self.nodes])
        self.ramps = STRtree([Point(1e6, 1e6)])

    # ------------------------------------------------------------- free room
    def take(self, x, z, r):
        self.grid[(int(x // 6), int(z // 6))].append((x, z, r))

    def free(self, x, z, r):
        cx, cz = int(x // 6), int(z // 6)
        return all(math.hypot(x - a, z - c) >= r + o for i in (-1, 0, 1) for j in (-1, 0, 1)
                   for a, c, o in self.grid[(cx + i, cz + j)])

    def add(self, x, z, ang, kind, r=0, info=0, syn=0):
        if r:
            self.take(x, z, r)
        item = self.b.rel(x, z) + [round(math.degrees(ang)) % 360, kind]
        if info or syn:
            item.append(info)
        if syn:
            item.append(1)
        self.b.tile(x, z)["d"].append(item)
        self.count[("invented " if syn else "real ") + kind] += 1

    def on_street(self, r, s, off):
        """Point of the street at distance s, `off` metres to the side, and heading."""
        ln = r["line"]
        a, b, c = (ln.interpolate(min(ln.length, max(0, s + d))) for d in (-.6, .6, 0))
        ang = math.atan2(b.y - a.y, b.x - a.x)
        return c.x - math.sin(ang) * off, c.y + math.cos(ang) * off, ang

    def locate(self, pt):
        r = self.streets[self.stree.nearest(pt)]
        s = r["line"].project(pt)
        x, z, ang = self.on_street(r, s, 0)
        return r, s, 1 if (pt.x - x) * -math.sin(ang) + (pt.y - z) * math.cos(ang) >= 0 else -1

    def clear(self, x, z, ang, half, deep, r, road=False):
        """Room for something 2·half long and 2·deep wide, turned along the street?"""
        b = self.b
        for u in (-half, 0, half):
            q = Point(x + math.cos(ang) * u, z + math.sin(ang) * u)
            d = b.surface.distance(q)
            if not road and d < deep - .02 or road and d > 0:
                return False
            if len(b.btree.query(q, "dwithin", distance=deep + .1)):
                return False
        n = self.nodes[self.ntree.nearest(Point(x, z))]
        if n[0].distance(Point(x, z)) < max(v["w"] for v in n[1]) / 2 + 3 + half:
            return False
        return self.free(x, z, r) and not len(self.ramps.query(Point(x, z), "dwithin", distance=half + .9))

    def kerb(self, pt, kind, half, deep, info=0, syn=0, off=None, slide=9, side=None, r=None, at=None):
        """Place along the kerb beside a mapped point, sliding along the street if need be."""
        street, s0, sd = at or self.locate(pt)
        sides = [side] if side else [sd, -sd]
        # Containers stand on the carriageway where cars park, otherwise on the pavement.
        on_road = kind in ("dump", "bell", "skip") and street["cls"] in QUIET and street["w"] >= 7 \
            and (street["ow"] or street["w"] >= 11)
        for side in sides:
            if on_road and street.get("bike") and side == self.bike_side(street):
                continue
            o = side * (street["w"] / 2 + (-deep - .08 if on_road else deep + .18 if off is None else off))
            for d in sorted(np.arange(-slide, slide + .1, 1.5), key=abs):
                if not 2 < s0 + d < street["line"].length - 2:
                    continue
                x, z, a = self.on_street(street, s0 + d, o)
                # A long one does not fit in a bend.
                if kind == "skip" and max(abs(math.sin(self.on_street(street, s0 + d + u, 0)[2] - a)) for u in (-4, -2, 2, 4)) > .012:
                    continue
                if kind in ("dump", "bell") and len(self.stoptree.query(Point(x, z), "dwithin", distance=16)):
                    continue
                if self.clear(x, z, a, half, deep, r or half, on_road):
                    self.add(x, z, a + (math.pi if side > 0 else 0), kind, r or half, info, syn)
                    return True
        return False

    # ------------------------------------------------------------- open data
    def rows(self, name, x="long", y="lat", sep=","):
        path = self.b.city / name
        try:
            text = path.read_text("utf-8-sig")
        except UnicodeDecodeError:
            text = path.read_text("latin-1")
        for q in csv.DictReader(text.splitlines(), delimiter=sep):
            try:
                p = self.b.project(Point(float(q[x]), float(q[y])))
            except (ValueError, TypeError):
                continue
            if self.b.area.contains(p):
                yield p, q

    def osm(self, *kinds):
        for g, p in self.b.local("infrastructure"):
            if p["class"] in kinds and g.geom_type == "Point" and self.b.area.contains(g):
                yield g, p

    @staticmethod
    def bike_side(r):
        """Cycle lanes run on the left of traffic."""
        return 1 if r["ow"] == -1 else -1

    def cycle_lanes(self):
        """Marks the streets that have a protected lane, when it fits beside the cars.

        1: two-way lane. 2: one-way lane, which takes the whole left lane of an avenue.
        """
        g, m, avenues, links = GKBA, [], defaultdict(list), []
        s = math.sin(math.radians(g["lat"])) ** 2
        merid = g["a"] * (1 - g["e2"]) / (1 - g["e2"] * s) ** 1.5
        normal = g["a"] / math.sqrt(1 - g["e2"] * s) * math.cos(math.radians(g["lat"]))
        for f in json.loads((self.b.city / "cycle_lanes.geojson").read_text())["features"]:
            about = f["attributes"]
            single = about["TIPO_C"] == "AVENIDA" and about["TIPOLOGIA"] == "UNIDIRECCIONAL" and about["CATEGORIA"] == "CICLOVIA"
            if not single and ("BIDI" not in about["TIPOLOGIA"] or about["CATEGORIA"] != "CICLOVIA"):
                continue
            into = avenues[plain(about["NOMBRE"])] if single else m if about["TIPO_C"] == "CALLE" else links
            for p in f["geometry"]["paths"]:
                q = np.array(p)
                lon = g["lon"] + np.degrees((q[:, 0] - 1e5) / normal)
                lat = g["lat"] + np.degrees((q[:, 1] - 1e5) / merid)
                ln = self.b.project(LineString(np.column_stack([lon, lat])))
                if ln.intersects(self.b.area.buffer(200)):
                    into.append(ln)
        pts = np.array([ln.interpolate(d).coords[0] for ln in m for d in np.arange(5, ln.length, 25)])
        pts = pts[shapely.contains_xy(self.b.area.buffer(-80), pts[:, 0], pts[:, 1])]

        def miss(dx, dz):
            _, d = self.stree.query_nearest(shapely.points(pts + [dx, dz]), return_distance=True, all_matches=False)
            return np.minimum(d, 12).mean()
        best = (miss(0, 0), 0, 0)
        for span, step in ((120, 8), (8, 2), (2, .5)):
            _, x, z = best
            best = min((miss(x + i, z + j), x + i, z + j)
                       for i in np.arange(-span, span + .1, step) for j in np.arange(-span, span + .1, step))
        print("cycle lanes moved by", best[1:], "mean gap", round(best[0], 2))
        moved = lambda lines: unary_union([shapely.transform(ln, lambda p: p + [best[1], best[2]]) for ln in lines])
        lanes, links, avenues = moved(m), moved(links), {k: moved(v) for k, v in avenues.items()}
        near = lambda ln, to: max(to.distance(ln.interpolate(t, normalized=True)) for t in (.1, .3, .5, .7, .9))
        km = wide = 0
        for r in self.streets:
            ln = r["line"]
            if not r["ow"]:
                # A few metres along an avenue, from a lane to the next one across it
                if r["cls"] not in QUIET and ln.length < 40 and not links.is_empty and near(ln, links) < r["w"] / 2:
                    r["bike"] = 1
                continue
            if r["cls"] not in QUIET:
                # The file follows the lane itself, or the axis: up to half a street away.
                own = [v for k, v in avenues.items() if plain(r["name"] or "-").split()[-1] in k.replace(",", " ").split()]
                if own and r["w"] >= 9 and near(ln, own[0]) < r["w"] / 2 + 6:
                    r["bike"] = 2
                    wide += ln.length / 1000
            elif r["w"] >= 7 and ln.length >= 8 and near(ln, lanes) < 9:
                r["bike"] = 1
                km += ln.length / 1000
        self.b.stats["cycle_lane_km"] = round(km + wide, 1)
        self.b.stats["avenue_cycle_lane_km"] = round(wide, 1)

    def official(self):
        b = self.b
        # Kerb ramps, from aerial photogrammetry
        seen = []
        for p, _ in self.rows("ramps.csv"):
            r = self.locate(p)[0]
            if r["line"].distance(p) > r["w"] / 2 + 4:
                continue
            edge = b.surface.boundary
            e = edge.interpolate(edge.project(p))
            # Direction of the kerb at that place
            u, v = (edge.interpolate(edge.project(e) + k) for k in (-.5, .5))
            a = math.atan2(v.y - u.y, v.x - u.x)
            if not b.surface.contains(Point(e.x - math.sin(a) * .5, e.y + math.cos(a) * .5)):
                a += math.pi
            if any(math.hypot(e.x - x, e.y - z) < 2.4 for x, z in seen[-60:]) or not self.free(e.x, e.y, .2):
                continue
            seen.append((e.x, e.y))
            self.add(e.x, e.y, a, "ramp")
        self.ramps = STRtree([Point(p) for p in seen])
        # Storm drains of OpenStreetMap
        put = []
        for p, _ in self.osm("drain"):
            r, s, side = self.locate(p)
            x, z, a = self.on_street(r, s, side * (r["w"] / 2))
            if abs(r["line"].distance(p) - r["w"] / 2) > 3.5 or any(math.hypot(x - u, z - v) < 1.5 for u, v in put):
                continue
            if b.surface.boundary.distance(Point(x, z)) < .5 and not len(self.ramps.query(Point(x, z), "dwithin", distance=1.3)):
                put.append((x, z))
                self.add(x, z, a + (math.pi if side > 0 else 0), "drain")
        # Underground entrances, one by one
        for p, q in self.rows("subte.csv"):
            lift = q["ascensor"] == "True" and q["escalera_p"] != "True"
            name = title(q["estacion"].replace("LORIA", "Loria"))
            self.kerb(p, "lift" if lift else "subte", 1.9 if not lift else .9, .95, f"{q['linea']}|{name}", slide=18, r=1.9)
        for p, q in self.rows("taxi_ranks.csv"):
            self.kerb(p, "taxi", .3, .3, q["capacidad"] or 0, slide=14)
        for p, _ in self.rows("recycling.csv"):
            self.kerb(p, "bell", .95, .62, slide=18)
        for p, q in self.osm("recycling", "waste_disposal"):
            if (q.get("source_tags") or {}) and "centre" in str(q["source_tags"]):
                continue
            self.kerb(p, "bell" if q["class"] == "recycling" else "dump", .95, .62, slide=18)
        # Merry-go-rounds: the place is real, the ride itself is a typical one
        for g, q in self.b.local("place"):
            if "calesita" in q["names"]["primary"].lower() and q.get("basic_category") in ("playground", "amusement_park", "restaurant"):
                self.in_park(g, "calesita", 3.6, q["names"]["primary"], reach=60)
        for p, q in self.rows("green_points.csv"):
            if "Atenci" in q["tipo"]:
                self.in_park(p, "green", 3.2, 0)
        boards = {"CPM": ("poster", .85, .16), "PPL": ("screen", .7, .16)}
        poles, shelters = [], []
        for p, q in self.rows("furniture.csv"):
            e = q["elemento"].strip()
            if e in boards:
                kind, half, deep = boards[e]
                self.kerb(p, kind, half, deep, off=.55)
            elif e in ("POSTE", "REFUGIO"):
                (poles if e == "POSTE" else shelters).append(p)
        self.plain_stops(poles, shelters)
        self.monuments()

    def plain_stops(self, poles, shelters):
        """A stop is a shelter or a plain pole, whichever the City installed nearby."""
        pt, st, n = STRtree(poles), STRtree(shelters), 0
        for (i, j), t in self.b.tiles.items():
            for v in t["f"]:
                if v[3] != "bus":
                    continue
                q = Point(i * 250 + v[0] / 100, j * 250 + v[1] / 100)
                a, c = poles[pt.nearest(q)].distance(q), shelters[st.nearest(q)].distance(q)
                if a < 40 and a < c:
                    v[3] = "stop"
                    n += 1
        self.b.stats["plain_stops"] = n

    # --------------------------------------------------------------- squares
    def in_park(self, p, kind, r, info, syn=0, reach=45):
        park = self.b.layers["park"]
        if park.distance(p) > reach:
            return False
        # Addresses are those of the pavement: start from the lawn itself.
        lawn = park.buffer(-min(5, r + 2))
        if not lawn.is_empty and lawn.distance(p) < reach:
            p = shapely.ops.nearest_points(lawn, p)[0]
        for n in range(700):
            a, d = n * 2.39996, .7 * math.sqrt(n) * 1.6
            q = Point(p.x + d * math.cos(a), p.y + d * math.sin(a))
            if park.contains(q) and park.boundary.distance(q) > min(r, 1.2) and self.free(q.x, q.y, r) \
                    and not len(self.b.btree.query(q, "dwithin", distance=r + .5)):
                road = self.streets[self.stree.nearest(q)]["line"]
                on = road.interpolate(road.project(q))
                self.add(q.x, q.y, math.atan2(on.y - q.y, on.x - q.x) - math.pi / 2, kind, r, info, syn)
                return True
        return False

    def monuments(self):
        kinds = {"ESTATUA": ("statue", 1.3), "GRUPO ESCULTORICO": ("statue", 1.6), "BUSTO": ("bust", .9), "BUSTO Y BASE": ("bust", .9),
                 "MASTIL": ("mast", 1.4), "MASTIL Y BASE": ("mast", 1.4), "JARRON": ("vase", .8), "FUENTE": ("fountain", 3),
                 "FUENTE CIRCULAR": ("fountain", 3), "RELIEVE Y FUENTE": ("fountain", 3), "SURTIDOR (SIRENA)": ("fountain", 3),
                 "PLACA Y MONOLITO": ("plaque", .7), "MONOLITO": ("plaque", .7), "MONUMENTO": ("monument", 2.4),
                 "MONUMENTO CON RELIE": ("monument", 2.4), "MONOLITO MONUMENTAL": ("monument", 2.4), "TEMPLETE": ("monument", 2.4)}
        art, modern = {}, set()
        for g, p in self.osm("artwork", "fountain"):
            if p.get("names"):
                name = p["names"]["primary"]
                art[plain(name)] = (g, name)
                if dict(p.get("source_tags") or {}).get("artwork_type") == "sculpture":
                    modern.add(plain(name))
        seen = set()
        for p, q in self.rows("monuments.csv", "LONGITUD", "LATITUD", ";"):
            kind = kinds.get(q["OBJETO_OBRA"].strip())
            name = q["DENOMINACION_SIMBOLIZA"].strip()
            key = (plain(name), round(p.x / 30), round(p.y / 30))
            if not kind or (key in seen and kind[0] != "vase"):
                continue
            seen.add(key)
            where = art.pop(plain(name), (p,))[0]
            if plain(name) in modern and kind[0] == "statue":
                kind = ("sculpture", 1.3)
            stone = "|m" if any(w in q["MATERIAL"] for w in ("MARMOL", "CEMENTO", "PIEDRA", "GRANITO", "MAMPO")) else "|b"
            name = title(name.replace("SAN MARTINN", "SAN MARTIN"))
            name = ("" if name.startswith("Motivo Dec") else name.replace("Hje.", "Homenaje")) + stone
            if not self.in_park(where, kind[0], kind[1], name) and kind[0] in ("statue", "sculpture", "bust", "plaque", "mast"):
                self.kerb(where, kind[0], .6, .5, name, slide=12)
        for key, (g, name) in art.items():
            if "MURAL" not in key:
                kind = "sculpture" if key in modern else "statue"
                self.in_park(g, kind, 1.3, name + "|m") or self.kerb(g, kind, .6, .5, name + "|m")

    def fences(self):
        """Railings of the squares, open at their gates and across the paths."""
        b = self.b
        gates = [g for g, _ in self.osm("gate", "lift_gate", "entrance")]
        gaps = unary_union([g.buffer(1.8) for g in gates] + [ln.buffer(1.5) for ln, _ in b.paths])
        n = 0
        for g, p in b.local("infrastructure"):
            if p["class"] != "fence" or g.geom_type not in ("Polygon", "LineString") or not b.area.contains(g):
                continue
            ring = g.exterior if g.geom_type == "Polygon" else g
            left = ring.difference(gaps)
            if g.geom_type == "Polygon" and left.length > ring.length - 1:
                r = self.streets[self.stree.nearest(ring)]["line"]
                left = ring.difference(shapely.ops.nearest_points(ring, r)[0].buffer(1.8))
            left = left.difference(b.surface.buffer(.4))
            for k in b.btree.query(left, "dwithin", distance=.4):
                left = left.difference(b.bgeo[k].buffer(.4))
            n += left.length
            for (i, j), t in list(b.tiles.items()):
                cell = shapely.box(i * 250, j * 250, i * 250 + 250, j * 250 + 250)
                if not cell.intersects(left):
                    continue
                cut = left.intersection(cell)
                for ln in getattr(cut, "geoms", [cut]):
                    if ln.geom_type == "LineString" and ln.length > .4:
                        t["v"].append([round(v * 100) for x, z in ln.coords for v in (x - i * 250, z - j * 250)])
        b.stats["railings_m"] = round(n)

    def squares(self):
        """Playgrounds, sports grounds and the furniture of the squares."""
        b = self.b
        for g in getattr(b.layers["play"], "geoms", [b.layers["play"]]):
            if g.area < 30:
                continue
            x0, z0, x1, z1 = g.bounds
            kinds, n = ["swing", "slide", "seesaw", "spin"], 0
            for x in np.arange(x0 + 2, x1, 4.6):
                for z in np.arange(z0 + 2, z1, 4.6):
                    q = Point(x, z)
                    if n < 9 and g.contains(q) and g.boundary.distance(q) > 1.5 and self.free(x, z, 1.9):
                        self.add(x, z, self.rnd(f"{x}{z}") * 6, kinds[n % 4], 1.9, 0, 1)
                        n += 1
        for g in getattr(b.layers["pitch"], "geoms", [b.layers["pitch"]]):
            box = np.array(g.minimum_rotated_rectangle.exterior.coords) if g.area > 120 else None
            if box is None:
                continue
            e = sorted(((math.dist(box[k], box[k + 1]), k) for k in range(2)), reverse=True)
            (long, k), (wide, _) = e
            a, c = math.atan2(box[k + 1][1] - box[k][1], box[k + 1][0] - box[k][0]), g.minimum_rotated_rectangle.centroid
            if g.area < .7 * long * wide or len(b.btree.query(g.buffer(-1), "intersects")):
                continue
            # The lines stay on the ground that is mapped
            whole = g.minimum_rotated_rectangle
            for k in (.96, .9, .84, .78):
                if shapely.affinity.scale(whole, k, k).difference(g).area < .02 * g.area:
                    self.add(c.x, c.y, a, "pitch", 0, f"{long * k:.1f}|{wide * k:.1f}|{'goal' if long > 24 else 'hoop'}", 1)
                    break
        # Tables to play chess, and someone who sells sweets
        for k, g in enumerate(getattr(b.layers["park"], "geoms", [b.layers["park"]])):
            if g.area < 1500 or not b.area.contains(g.centroid):
                continue
            q = g.representative_point()
            for n in range(min(5, 1 + int(g.area / 2500))):
                self.in_park(Point(q.x + 3 * n, q.y), "chess", 1.5, 0, 1)
            r = self.streets[self.stree.nearest(q)]
            self.kerb(None, "cart", 1, .45, 0, 1, slide=12, off=.8, at=(r, r["line"].project(q), 1)) or self.in_park(g.boundary.interpolate(20), "cart", 1.1, 0, 1)
        lanes = unary_union([ln for ln, _ in b.paths]).intersection(b.layers["park"].buffer(2))
        for ln in [q for q in getattr(lanes, "geoms", [lanes]) if q.geom_type == "LineString" and q.length > 9]:
            for n, s in enumerate(np.arange(5, ln.length - 3, 7.5)):
                side = 1 if n % 2 else -1
                x, z, a = self.on_street({"line": ln}, s, side * 2.1)
                q = Point(x, z)
                kind, r = [("seat", 1), ("globe", .3), ("seat", 1), ("basket", .3)][n % 4]
                if b.layers["park"].contains(q) and self.free(x, z, r) and not len(b.btree.query(q, "dwithin", distance=1)):
                    self.add(x, z, a + (math.pi if side > 0 else 0), kind, r, 0, 1)

    # -------------------------------------------------------------- invented
    def invented(self):
        """What every street of the city has, but no one mapped here. Marked as such."""
        b, rnd = self.b, self.rnd
        corners = [(p, rs) for p, rs in self.nodes if b.area.contains(p) and len({r["name"] for r in rs}) > 1]
        # Newspaper and flower stalls near the crossings of the avenues; the first come from real names.
        for g, p in b.local("place"):
            if "diario" in p["names"]["primary"].lower() and "clarin" not in p["names"]["primary"].lower() \
                    and "Mash" not in p["names"]["primary"]:
                self.kerb(g, "news", 1.5, .75, slide=14, off=.95)
        for p, rs in corners:
            big = sorted((r for r in rs if r["cls"] in ("primary", "secondary")), key=lambda r: -r["w"])
            key = f"{p.x:.0f},{p.y:.0f}"
            if big and big[0]["line"].length > 40:
                r, s = big[0], big[0]["line"].project(p)
                s += 21 if s < big[0]["line"].length / 2 else -21
                q = rnd(key + "n")
                if q < .5:
                    self.kerb(None, "news" if q < .36 else "flowers", 1.5, .75, 0, 1, slide=8, off=.95, at=(r, s, 1 if rnd(key) < .5 else -1))
                elif q < .68:
                    self.kerb(None, "cart", 1, .45, 0, 1, slide=8, off=.8, at=(r, s, 1 if rnd(key) < .5 else -1))
            if rnd(key + "mail") < .11:
                r = rs[0]
                s = r["line"].project(p)
                self.kerb(None, "mailbox", .27, .27, 0, 1, slide=6, off=.55, at=(r, s + (r["w"] / 2 + 12) * (1 if s < r["line"].length / 2 else -1), 1))
            # Litter baskets at two corners, bollards where an avenue passes
            for n in range(2):
                r = rs[n % len(rs)]
                s = r["line"].project(p)
                s += (r["w"] / 2 + 9) * (1 if s < r["line"].length / 2 else -1)
                self.kerb(None, "basket", .25, .22, 0, 1, slide=6, off=.5, at=(r, s, 1 if (n + len(key)) % 2 else -1))
            if big and rnd(key + "b") < .6:
                half = max(r["w"] for r in rs) / 2
                near = b.surface.boundary.intersection(p.buffer(half + 11)).difference(p.buffer(half * .9))
                for ln in getattr(near, "geoms", [near]):
                    if ln.geom_type != "LineString":
                        continue
                    ln = ln.offset_curve(.35) if b.surface.distance(ln.offset_curve(.35)) > .1 else ln.offset_curve(-.35)
                    for s in np.arange(.8, ln.length, 1.7):
                        q = ln.interpolate(s)
                        if b.surface.distance(q) > .2 and self.free(q.x, q.y, .5) and p.distance(q) < half + 8 \
                                and not len(self.ramps.query(q, "dwithin", distance=1.1)) and not len(b.btree.query(q, "dwithin", distance=.5)):
                            self.add(q.x, q.y, 0, "bollard", .12, 0, 1)
        dumps = [Point(i * 250 + v[0] / 100, j * 250 + v[1] / 100) for (i, j), t in b.tiles.items() for v in t["d"] if v[3] == "dump"]
        for k, r in enumerate(self.streets):
            ln, key = r["line"], f"{r['name']}{k}"
            if ln.length < 30 or not r["name"]:
                continue
            quiet = r["cls"] in QUIET
            for s in np.arange(ln.length * .3, ln.length - 15, 85):
                q = ln.interpolate(s)
                if all(q.distance(d) > 50 for d in dumps) and self.kerb(None, "dump", .95, .62, 0, 1, at=(r, s, 1 if rnd(key + "d") < .7 else -1)):
                    dumps.append(q)
            for n, s in enumerate(np.arange(16 + 20 * rnd(key), ln.length - 14, 34)):
                v, side = rnd(f"{key}{n}x"), 1 if rnd(f"{key}{n}") < .5 else -1
                if v < .3:
                    self.kerb(None, "cabinet", .45, .25, 0, 1, slide=4, at=(r, s, side))
                elif v < .55 and not quiet:
                    self.kerb(None, "planter", .6, .4, 0, 1, slide=4, at=(r, s, side))
                elif v < .5:
                    self.kerb(None, "rack", .9, .35, 0, 1, slide=4, at=(r, s, side))
                elif v < .68:
                    self.kerb(None, "psign", .1, .1, 0, 1, slide=4, off=.4, at=(r, s, side))
                elif v < .84:
                    self.kerb(None, "bags", .6, .3, 0, 1, slide=6, off=.45, at=(r, s, side))
                elif v < .88:
                    self.kerb(None, "barrow", 1.05, .5, 0, 1, slide=6, off=.65, at=(r, s, side))
                elif v < .93:
                    self.kerb(None, "works", 1.25, .6, 0, 1, slide=6, off=.8, at=(r, s, side))
            # Skips for rubble, where cars park: another trade that fills the side streets
            if quiet and not r.get("bike") and r["w"] >= 7 and (r["ow"] or r["w"] >= 11) and ln.length > 60 and rnd(key + "skip") < .3:
                # Under 9 m, cars park on the right of traffic only.
                side = (-1 if r["ow"] == -1 else 1) if r["w"] < 9 else 1 if rnd(key + "side") < .5 else -1
                self.kerb(None, "skip", 1.9, .88, 0, 1, side=side, at=(r, ln.length * (.3 + .4 * rnd(key + "at")), side))
            # Telephone poles and their cables, along two quiet streets out of three
            if quiet and ln.length > 50 and rnd(r["name"] + "pole") < .66:
                side, last = 1 if rnd(r["name"]) < .5 else -1, None
                for s in np.arange(13, ln.length - 10, 27):
                    for d in (0, 2, -2, 4, -4):
                        x, z, a = self.on_street(r, s + d, side * (r["w"] / 2 + .42))
                        if self.clear(x, z, a, .15, .15, .2):
                            break
                    else:
                        last = None
                        continue
                    span = 0 if last is None else f"{round((last[0] - x) * 100)}|{round((last[1] - z) * 100)}"
                    self.add(x, z, a + (math.pi if side > 0 else 0), "post", .2, span, 1)
                    last = (x, z)

    def shops(self):
        """What the real shops put outside. The shop is real, its tables are not."""
        b = self.b
        for q, ang, width, cat, name in b.shopfronts:
            out = (math.sin(ang), -math.cos(ang))
            room, key, a = b.surface.distance(q), f"{name}{q.x:.0f}", ang + math.pi
            at = lambda u, d: (q.x + math.cos(ang) * u + out[0] * d, q.y + math.sin(ang) * u + out[1] * d)

            def stand(kind, u, d, r, info=0):
                x, z = at(u, d)
                if self.free(x, z, r) and b.surface.distance(Point(x, z)) > r:
                    self.add(x, z, a, kind, r, info, 1)
            if cat == "pharmacy_and_drug_store":
                x, z = at(width / 2 - .1, 0)
                self.add(x, z, a, "cross", 0, 0, 1)
            elif self.rnd(key + "b") < .42:
                x, z = at(width / 2 - .1, 0)
                self.add(x, z, a, "blade", 0, name, 1)
            goods = {"personal_care_and_beauty_store": "barber"}.get(cat)
            if goods and self.rnd(key + "g") < .7:
                x, z = at(-width / 2 + .15, 0)
                self.add(x, z, a, goods, 0, 0, 1)
            elif self.rnd(key + "neon") < .22 and width > 2:
                x, z = at(0, 0)
                self.add(x, z, a, "neon", 0, 1 if cat in TERRACE else {"fashion_and_apparel_store": 2, "convenience_store": 3}.get(cat, 0), 1)
            if room < 2.3:
                continue
            if cat in TERRACE and room > 2.6 and width > 3 and self.rnd(key + "l") < .6:
                x, z = at(0, 0)
                self.add(x, z, a, "bulbs", 0, f"{min(width, 9) - .4:.1f}", 1)
            if cat in TERRACE:
                if room > 3.3:
                    for u in np.arange(-width / 2 + .7, width / 2 - .5, 1.75):
                        stand("table", u, .72, .68)
                else:
                    stand("board", width / 2 - .5, .45, .35)
            elif cat in ("food_and_beverage_store", "convenience_store") and room > 2.6:
                for u in (-width / 2 + .8, width / 2 - .8):
                    stand("crates", u, .42, .5)
                if cat == "convenience_store":
                    stand("icebox", 0, .42, .5)
            elif cat in GOODS and self.rnd(key + "g") < .75:
                stand(GOODS[cat], -width / 2 + .9, .42, .6)
            elif cat == "flowers_and_gifts_store":
                stand("pots", -width / 2 + .8, .42, .5)
            elif self.rnd(key) < .25:
                stand("board", width / 2 - .5, .45, .35)

    def walls(self):
        """Blind side walls that rise above the next house carry a mural or a giant poster."""
        b, n = self.b, 0
        for i, g in enumerate(b.bgeo):
            h = b.heights[i]
            if h < 14:
                continue
            c = g.exterior.coords
            best = None
            for j in range(len(c) - 1):
                (x1, y1), (x2, y2) = c[j], c[j + 1]
                w = math.hypot(x2 - x1, y2 - y1)
                if b.flags[i][j] or w < 6.5:
                    continue
                ox, oz, mx, mz = (y2 - y1) / w, -(x2 - x1) / w, (x1 + x2) / 2, (y1 + y2) / 2
                ray = LineString([(mx + ox * .2, mz + oz * .2), (mx + ox * 22, mz + oz * 22)])
                low = max((b.heights[k] for k in b.btree.query(ray, "intersects") if k != i), default=0)
                if h - low > 6 and (best is None or w > best[0]) and self.streets[self.stree.nearest(Point(mx, mz))]["line"].distance(Point(mx, mz)) < 32:
                    best = (w, mx, mz, math.atan2(y2 - y1, x2 - x1), low)
            if best and self.rnd(f"{best[1]:.0f}m{best[2]:.0f}") < .22:
                w, x, z, a, low = best
                y0 = max(low + 1.2, h - 12)
                tall = min(h - .6 - y0, 11)
                self.add(x, z, a + math.pi, "mural", 0, f"{min(w - 1, tall * 1.3):.1f}|{y0:.1f}|{tall:.1f}|{n}", 1)
                n += 1

    def fronts(self):
        """Scaffoldings on a few fronts, and small altars in the walls. Which ones is invented."""
        b = self.b
        for i, g in enumerate(b.bgeo):
            c, h, r = g.exterior.coords, b.heights[i], self.rnd(f"{g.centroid.x:.0f}f{g.centroid.y:.0f}")
            if r > .062 or h < 6:
                continue
            for j in range(len(c) - 1):
                (x1, y1), (x2, y2) = c[j], c[j + 1]
                w, x, z = math.hypot(x2 - x1, y2 - y1), (x1 + x2) / 2, (y1 + y2) / 2
                if b.flags[i][j] != 2 or w < 5:
                    continue
                ox, oz, a = (y2 - y1) / w, -(x2 - x1) / w, math.atan2(y2 - y1, x2 - x1)
                if r < .05 and w < 18 and b.surface.distance(Point(x + ox * 1.3, z + oz * 1.3)) > .5 and h > 7 \
                        and all(self.free(x + ox * .8 + math.cos(a) * u, z + oz * .8 + math.sin(a) * u, .7) for u in np.arange(-w / 2 + .5, w / 2, 1)):
                    for u in np.arange(-w / 2 + .5, w / 2, 1):
                        self.take(x + ox * .8 + math.cos(a) * u, z + oz * .8 + math.sin(a) * u, .7)
                    self.add(x, z, a + math.pi, "scaffold", 0, f"{w - .3:.1f}|{h:.1f}", 1)
                elif r >= .05 and w >= 6.3:
                    # Between two windows: the front is cut in bays of 3.1 m, as in the facade shader.
                    u = w / int(w / 3.1) - w / 2
                    self.add(x + math.cos(a) * u, z + math.sin(a) * u, a + math.pi, "shrine", 0, 0, 1)
                break

    def sweep(self):
        """Take away what would stand in a traffic lane, mostly where two streets overlap."""
        lying = {"ramp", "drain", "pitch", "bay", "mural", "blade", "cross", "hospital", "ward", "helipad"} | ON_WALL
        for (i, j), t in self.b.tiles.items():
            keep = []
            for v in t["d"]:
                p = Point(i * 250 + v[0] / 100, j * 250 + v[1] / 100)
                box_ = v[3] in ("dump", "bell", "skip") and self.b.surface.intersects(p)
                near = () if v[3] in lying else (self.streets[k] for k in self.stree.query(p, "dwithin", distance=13))
                inside = v[3] not in {"mural", "blade", "cross", "hospital", "ward", "helipad"} | ON_WALL and len(self.b.btree.query(p, "intersects"))
                if inside or any(r["line"].distance(p) < r["w"] / 2 + (1.2 if box_ else 0) for r in near if not box_ or r["cls"] not in QUIET):
                    self.count[("invented " if len(v) > 5 else "real ") + v[3]] -= 1
                else:
                    keep.append(v)
            t["d"] = keep

    def run(self):
        self.cycle_lanes()
        self.b.care.furnish(self)
        self.official()
        self.fences()
        self.squares()
        self.fronts()
        self.shops()
        self.invented()
        self.walls()
        self.sweep()
        self.b.stats["decor"] = dict(sorted(self.count.items()))
