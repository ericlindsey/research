"""Build data/basemap.json: country borders, country and city names, and plate
boundaries, small enough to ship with the app.

Usage:
    python3 tools/build-basemap.py DOWNLOAD_DIR data/basemap.json

DOWNLOAD_DIR must hold these files (all public):

  Natural Earth (public domain), from
  https://github.com/nvkelso/natural-earth-vector/tree/master/geojson
    ne_50m_admin_0_boundary_lines_land.geojson
    ne_50m_admin_0_countries.geojson
    ne_10m_populated_places_simple.geojson

  PB2002 plate boundaries, Bird (2003) doi:10.1029/2001GC000252, GeoJSON by
  Hugo Ahlenius / Nordpil (ODC-By 1.0), from
  https://github.com/fraxen/tectonicplates/tree/master/GeoJSON
    PB2002_boundaries.json

Output (coordinates as [lon, lat] rounded to 0.01 degree, lines simplified):
  borders:   [[lon, lat, lon, lat, ...], ...]       flat polylines
  plates:    [[lon, lat, lon, lat, ...], ...]
  countries: [[name, lon, lat, minZoom], ...]        minZoom = Natural Earth MIN_LABEL
  places:    [[name, lon, lat, minZoom, capital], ...]  capital 1 for national capitals
"""

import json
import os
import sys

PLACE_MAX_ZOOM = 6.1   # Natural Earth min_zoom cut-off for city names
TOL = 0.02             # Douglas-Peucker tolerance, degrees


def simplify(pts, tol):
    """Douglas-Peucker on a list of (x, y) tuples."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        norm = (dx * dx + dy * dy) ** 0.5
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if norm == 0:
                d = ((px - ax) ** 2 + (py - ay) ** 2) ** 0.5
            else:
                d = abs(dy * px - dx * py + bx * ay - by * ax) / norm
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def lines_of(geom):
    if geom["type"] == "LineString":
        return [geom["coordinates"]]
    if geom["type"] == "MultiLineString":
        return geom["coordinates"]
    return []


def flat(line):
    out = []
    prev = None
    for x, y in simplify([(c[0], c[1]) for c in line], TOL):
        p = (round(x, 2), round(y, 2))
        if p != prev:
            out += list(p)
            prev = p
    return out if len(out) >= 4 else None


def load(d, name):
    with open(os.path.join(d, name), encoding="utf-8") as f:
        return json.load(f)["features"]


def main(d, dst):
    borders = [f for ft in load(d, "ne_50m_admin_0_boundary_lines_land.geojson")
               for ln in lines_of(ft["geometry"]) if (f := flat(ln))]
    plates = [f for ft in load(d, "PB2002_boundaries.json")
              for ln in lines_of(ft["geometry"]) if (f := flat(ln))]
    countries = []
    for ft in load(d, "ne_50m_admin_0_countries.geojson"):
        p = ft["properties"]
        countries.append([p["NAME"], round(p["LABEL_X"], 2), round(p["LABEL_Y"], 2),
                          p["MIN_LABEL"]])
    places = []
    for ft in load(d, "ne_10m_populated_places_simple.geojson"):
        p = ft["properties"]
        if p["min_zoom"] <= PLACE_MAX_ZOOM:
            places.append([p["name"], round(p["longitude"], 3), round(p["latitude"], 3),
                           p["min_zoom"], 1 if p["adm0cap"] else 0, p["pop_max"]])
    # most important first: lower min zoom, then larger population
    places.sort(key=lambda r: (r[3], -r[5]))
    places = [r[:5] for r in places]
    countries.sort(key=lambda r: r[3])
    out = {"borders": borders, "plates": plates, "countries": countries, "places": places}
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
    print(f"{len(borders)} borders, {len(plates)} plate lines, {len(countries)} countries, "
          f"{len(places)} places -> {dst} ({os.path.getsize(dst) // 1024} KB)")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
