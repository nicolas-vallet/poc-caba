"""The hospitals of the area: which buildings are theirs, their doors, and where ambulances wait.

Names, addresses and buildings are real. The signs, the canopy over the emergency door and the
bays painted on the street are invented, and so marked (see README).
"""
import math
import unicodedata

import shapely
from shapely.geometry import LineString, Point
from shapely.ops import unary_union

# name, short name on the plan, street, door, emergency door (street, number), its source, run by, fallback point, outline by name
# Emergency ward: 1 when a source says so (OpenStreetMap or the lists of the City and of the
# health insurers), 0 when none was found. Ambulances only wait where there is one, or at a
# general hospital, which is then marked as assumed (2).
HOSPITALS = [
    ("Hospital Italiano de Buenos Aires", "Hospital Italiano", "Tte. Gral. Juan D. Perón", "PERON JUAN DOMINGO TTE GENERAL", 4190, ("GASCON", 450), 1, "private", (-355, -293), "Hospital Italiano de Buenos Aires"),
    ("Sanatorio Güemes", "Sanatorio Güemes", "Av. Córdoba", "CORDOBA AV", 3933, ("ACUÑA DE FIGUEROA FRANCISCO", 1240), 1, "private", (-41, -1323), "Sanatorio Guemes"),
    ("Sanatorio Franchin", "Sanatorio Franchin", "Bartolomé Mitre", "MITRE BARTOLOME", 3545, None, 2, "private", (465, 26), None),
    ("Hospital Naval Dr. Pedro Mallo", "Hospital Naval", "Av. Patricias Argentinas", "PATRICIAS ARGENTINAS AV", 351, None, 2, "navy", (-1055, -471), "Hospital Naval"),
    ("Hospital de Odontología Dr. José Dueñas", "Hosp. Odontológico Dueñas", "Muñiz", "MUÑIZ", 15, None, 0, "city", (-541, 603), None),
    ("Policlínico Central de la UOM", "Policlínico UOM", "Av. Hipólito Yrigoyen", "YRIGOYEN HIPOLITO AV", 3352, None, 0, "private", (712, 446), None),
    ("Clínica de la Ciudad", "Clínica de la Ciudad", "Antonio Machado", "MACHADO ANTONIO", 66, None, 0, "private", (-1004, -542), None),
    ("Sanatorio Dupuytren", "Sanatorio Dupuytren", "Av. Belgrano", "BELGRANO AV", 3402, None, 0, "private", (661, 735), None),
    ("Clínica San Jerónimo", "Clínica San Jerónimo", "Gallo", "GALLO", 540, None, 0, "private", (784, -705), None),
    ("Hospital de Asma y Alergia", "Asma y Alergia", "Potosí", "POTOSI", 3880, None, 0, "private", (60, -192), None),
]
SLOT = 7.6


def plain(t):
    return unicodedata.normalize("NFD", t.upper()).encode("ascii", "ignore").decode()


class Hospitals:
    def __init__(self, b):
        self.b, self.list, self.owned = b, [], set()
        self.shapes = [(g, (p.get("names") or {}).get("primary") or "") for kind in ("land_use", "building", "infrastructure")
                  for g, p in b.local(kind) if p.get("class") in ("hospital", "clinic") or kind == "building" and p.get("names")]
        self.pads = [g for g, p in b.local("infrastructure") if p.get("class") in ("helipad", "heliport") and g.area > 20]

    def land(self, outline):
        return unary_union([g for g, n in self.shapes if outline and plain(outline) in plain(n) and g.area > 50])

    def within(self, land):
        b = self.b
        return {int(i) for i in b.btree.query(land, "intersects") if b.bgeo[i].intersection(land).area > .5 * b.bgeo[i].area}

    def storeys(self, key_of):
        """A hospital behind a row of houses: give it the storeys surveyed at its door,
        which would otherwise go to the house that stands in front."""
        b = self.b
        for name, _, _, key, door, er, *_, outline in HOSPITALS:
            land = self.land(outline)
            smp = er and b.lot.get((key_of(er[0]), er[1]))
            lot = smp and b.parcels.get(smp)
            mine = set() if land.is_empty else self.within(land)
            if not lot or not lot["floors"] or len(mine) != 1:
                continue
            (i,) = mine
            g, p = b.bld[i]
            if p.get("num_floors") or p.get("height"):
                continue
            print(name, "takes the", lot["floors"], "storeys of its door")
            b.bld[i] = (g, {**p, "survey": lot["floors"]})
            lot["floors"] = 0

    def find(self):
        b = self.b
        for name, short, street, key, door, er, ward, run, near, outline in HOSPITALS:
            at = b.door(key, door)
            if at is None or at.distance(Point(near)) > 260:
                print("hospital placed by its point, not its door:", name, at and round(at.distance(Point(near))))
                at = Point(near)
            land = self.land(outline)
            if land.is_empty:
                near_by = min(b.walls, key=lambda w: w[1].distance(at))
                mine = {near_by[0]} if near_by[1].distance(at) < 25 else set()
            else:
                mine = self.within(land)
            if not mine:
                print("no building for", name)
                continue
            gate = er and b.door(*er)
            self.owned |= mine
            self.list.append({"name": name, "short": short, "address": f"{street} {door}", "run": run, "ward": ward,
                              "at": at, "gate": gate or at, "own": mine})

    def wall(self, own, at, width, avoid=None):
        """Street wall of a hospital closest to a door, and the spot on it."""
        best = None
        for i, w in self.b.walls:
            if i not in own or w.length < min(width, 3.2):
                continue
            half = min(width, w.length) / 2
            for s in [w.project(at)] + [half + k * 2 for k in range(int((w.length - 2 * half) / 2) + 1)]:
                s = min(w.length - half, max(half, s))
                q = w.interpolate(s)
                if avoid and q.distance(avoid[0]) < avoid[1]:
                    continue
                if best is None or q.distance(at) < best[0]:
                    (x1, y1), (x2, y2) = w.coords
                    best = (q.distance(at), q, math.atan2(y2 - y1, x2 - x1), 2 * half)
        return best and best[1:]

    def furnish(self, decor):
        """Signs, doors and ambulance bays. Runs first, so that nothing else takes the room."""
        b, out = self.b, []
        for h in self.list:
            front = self.wall(h["own"], h["at"], 9)
            if not front:
                print("no street front for", h["name"])
                continue
            q, a, wide = front
            # A wall runs clockwise around its building: +z of the model has to look at the street.
            decor.add(q.x, q.y, a + math.pi, "hospital", 0, f"{h['name']}|{wide - .6:.1f}", 1)
            o = {"name": h["name"], "short": h["short"], "address": h["address"], "run": h["run"], "ward": h["ward"],
                 "x": round(q.x + math.sin(a) * 1.6, 1), "z": round(q.y - math.cos(a) * 1.6, 1)}
            decor.kerb(q, "hpost", .3, .3, 0, 1, slide=14)
            if h["ward"]:
                gate = self.wall(h["own"], h["gate"], 7, (q, wide / 2 + 4)) or self.wall(h["own"], h["gate"], 4)
                g, ga, gw = gate
                decor.add(g.x, g.y, ga + math.pi, "ward", 0, f"{min(gw, 7):.1f}", 1)
                o["gate"] = [round(g.x + math.sin(ga) * 1.6, 1), round(g.y - math.cos(ga) * 1.6, 1)]
                bay = self.bay(decor, h, g)
                if bay:
                    o["bay"] = bay
            out.append(o)
        for g in self.pads:
            c = g.centroid
            i = next((k for k in b.btree.query(c, "intersects")), None)
            if i is not None:
                decor.add(c.x, c.y, 0, "helipad", 0, f"{b.heights[i] + .15:.1f}|{min(9, math.sqrt(g.area / math.pi)):.1f}")
        b.hospitals = out

    def bay(self, decor, h, gate):
        """Room at the kerb for two or three ambulances, on a quiet street where cars may park."""
        best = None
        for r in decor.streets:
            ln, w = r["line"], r["w"]
            if r["cls"] != "residential" or w < 9 and (w < 7 or r["ow"] == -1) or r["ow"] == 0 and w < 11 or ln.distance(gate) > 130:
                continue
            right = -1 if r["ow"] == -1 else 1
            for slots in (3, 2):
                half = slots * SLOT / 2
                for s in range(int(half + 9), int(ln.length - half - 9)):
                    x, z, a = decor.on_street(r, s, right * (w / 2 - 1.15))
                    c = Point(x, z)
                    far = c.distance(gate) + (0 if slots == 3 else 15)
                    if best and far >= best[0]:
                        continue
                    # In front of one of its own walls
                    if min(b.distance(c) for b in (self.b.bgeo[i] for i in h["own"])) > w / 2 + 9:
                        continue
                    line = LineString([(x - math.cos(a) * half, z - math.sin(a) * half), (x + math.cos(a) * half, z + math.sin(a) * half)])
                    if any(n.distance(line) < max(v["w"] for v in rs) / 2 + 7 for n, rs in (decor.nodes[k] for k in decor.ntree.query(line, "dwithin", distance=25))):
                        continue
                    if any(line.distance(p) < 15 for p in decor.stops):
                        continue
                    best = (far, x, z, a + (math.pi if right < 0 else 0), slots, line)
        if not best:
            print("no room for ambulances at", h["name"])
            return None
        _, x, z, a, slots, line = best
        for s in range(0, int(line.length) + 2, 2):
            q = line.interpolate(s)
            decor.take(q.x, q.y, 1.6)
        decor.add(x, z, a, "bay", 0, slots, 1)
        return [round(x, 1), round(z, 1), round(math.degrees(a)) % 360, slots]
