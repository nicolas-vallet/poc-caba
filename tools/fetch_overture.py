#!/usr/bin/env python3
"""Download the Overture Maps (OSM-derived) features of a bounding box as GeoJSON.

Reads the public GeoParquet files over plain HTTPS range requests: only the
footers, then only the row groups that touch the bounding box.

  python tools/fetch_overture.py --area almagro --out data/raw/almagro
"""
import argparse
import io
import json
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import mapping

BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com"
AREAS = json.loads((Path(__file__).parent / "areas.json").read_text())
LAYERS = {
    "building": "buildings", "building_part": "buildings",
    "segment": "transportation", "connector": "transportation",
    "infrastructure": "base", "land_use": "base", "land": "base", "water": "base",
    "place": "places", "division_area": "divisions",
}


def get(url, rng=None):
    req = urllib.request.Request(url, headers={"Range": f"bytes={rng}"} if rng else {})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except OSError:
            if attempt == 3:
                raise


def latest_release():
    xml = get(f"{BUCKET}/?list-type=2&prefix=release/&delimiter=/").decode()
    return sorted(re.findall(r"<Prefix>release/([^<]+)/</Prefix>", xml))[-1]


def list_files(release, kind):
    prefix = f"release/{release}/theme={LAYERS[kind]}/type={kind}/"
    token, files = "", []
    while True:
        url = f"{BUCKET}/?list-type=2&prefix={urllib.parse.quote(prefix)}"
        if token:
            url += f"&continuation-token={urllib.parse.quote(token, safe='')}"
        xml = get(url).decode()
        files += [(k, int(s)) for k, s in re.findall(
            r"<Key>([^<]+\.parquet)</Key>.*?<Size>(\d+)</Size>", xml)]
        m = re.search(r"<NextContinuationToken>([^<]+)<", xml)
        if not m:
            return files
        token = m.group(1)


class HttpFile(io.RawIOBase):
    """Seekable read-only file over HTTP ranges, with the tail prefetched."""

    def __init__(self, key, size):
        self.url, self.size, self.pos = f"{BUCKET}/{urllib.parse.quote(key)}", size, 0
        self.tail_at = max(0, size - 262144)
        self.tail = get(self.url, f"{self.tail_at}-{size - 1}")

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos

    def seek(self, off, whence=0):
        self.pos = off + (0, self.pos, self.size)[whence]
        return self.pos

    def read(self, n=-1):
        end = self.size if n is None or n < 0 else min(self.size, self.pos + n)
        if end <= self.pos:
            return b""
        if self.pos >= self.tail_at:
            data = self.tail[self.pos - self.tail_at:end - self.tail_at]
        else:
            data = get(self.url, f"{self.pos}-{end - 1}")
        self.pos = end
        return data


def read_file(item, bbox):
    w, s, e, n = bbox
    f = pq.ParquetFile(pa.PythonFile(HttpFile(*item), mode="r"), pre_buffer=True)
    md = f.metadata
    cols = {md.schema.column(i).path: i for i in range(md.num_columns)}
    groups = []
    for g in range(md.num_row_groups):
        st = {k: md.row_group(g).column(cols[f"bbox.{k}"]).statistics
              for k in ("xmin", "xmax", "ymin", "ymax")}
        if any(v is None for v in st.values()) or (
                st["xmin"].min <= e and st["xmax"].max >= w
                and st["ymin"].min <= n and st["ymax"].max >= s):
            groups.append(g)
    if not groups:
        return None
    t = f.read_row_groups(groups)
    b = t["bbox"]
    fld = lambda k: pc.struct_field(b, k)
    mask = pc.and_(pc.and_(pc.less_equal(fld("xmin"), e), pc.greater_equal(fld("xmax"), w)),
                   pc.and_(pc.less_equal(fld("ymin"), n), pc.greater_equal(fld("ymax"), s)))
    return t.filter(mask)


def fetch(release, kind, bbox, out, pool):
    feats = []
    for t in pool.map(lambda i: read_file(i, bbox), list_files(release, kind)):
        for row in t.to_pylist() if t is not None else []:
            geom = wkb.loads(row.pop("geometry"))
            row.pop("bbox")
            props = {k: v for k, v in row.items() if v is not None}
            feats.append({"type": "Feature", "geometry": mapping(geom), "properties": props})
    (out / f"{kind}.geojson").write_text(json.dumps(
        {"type": "FeatureCollection", "release": release, "features": feats},
        ensure_ascii=False, default=str))
    print(f"{kind}: {len(feats)}", flush=True)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--area", default="almagro", choices=AREAS)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--release")
    p.add_argument("--types", nargs="*", default=list(LAYERS), choices=LAYERS)
    a = p.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    release = a.release or latest_release()
    print("release", release, flush=True)
    with ThreadPoolExecutor(24) as pool, ThreadPoolExecutor(4) as kinds:
        list(kinds.map(lambda k: fetch(release, k, AREAS[a.area]["bbox"], a.out, pool), a.types))


if __name__ == "__main__":
    main()
