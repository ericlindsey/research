"""Independent pyproj reference for the projections of js/svg.js; writes test/fixtures/projections.json.

Usage: python3 test/svg_reference.py   (needs pyproj, which wraps the PROJ library)

For three views (Myanmar; Chile, southern hemisphere; Fiji, across the
antimeridian) it records, for UTM, Lambert conformal conic and Web Mercator,
the PROJ string the app should choose for that view (written out here by hand
from the rules in svg.js, not by calling it), the projected coordinates of a
grid of points, and the meridian convergence there (the angle of grid north
from true north), which the arrows' directions must follow.
"""

import json
import os

import numpy as np
from pyproj import CRS, Proj, Transformer

HERE = os.path.dirname(os.path.abspath(__file__))

VIEWS = {
    # name: (west, east, south, north), {projection id: PROJ string}
    "myanmar": ((88, 102, 10, 30), {
        "utm": "+proj=utm +zone=46 +datum=WGS84 +units=m +no_defs",
        "lcc": "+proj=lcc +lat_1=13.3 +lat_2=26.7 +lat_0=20 +lon_0=95 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs",
    }),
    "chile": ((-76, -66, -40, -20), {
        "utm": "+proj=utm +zone=19 +south +datum=WGS84 +units=m +no_defs",
        "lcc": "+proj=lcc +lat_1=-36.7 +lat_2=-23.3 +lat_0=-30 +lon_0=-71 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs",
    }),
    "fiji": ((170, 190, -30, -10), {
        "utm": "+proj=utm +zone=1 +south +datum=WGS84 +units=m +no_defs",
        "lcc": "+proj=lcc +lat_1=-26.7 +lat_2=-13.3 +lat_0=-20 +lon_0=-180 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs",
    }),
}
MERC = "+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs"


def main():
    out = {}
    for name, (view, projs) in VIEWS.items():
        w, e, s, n = view
        lons, lats = np.meshgrid(np.linspace(w, e, 5), np.linspace(s, n, 4))
        lons, lats = lons.ravel(), lats.ravel()
        entry = {"view": dict(west=w, east=e, south=s, north=n), "lon": lons.tolist(), "lat": lats.tolist(), "proj": {}}
        for pid, pstr in list(projs.items()) + [("merc", MERC)]:
            crs = CRS.from_proj4(pstr)
            t = Transformer.from_crs("EPSG:4326", crs, always_xy=True)
            x, y = t.transform(lons, lats)
            conv = Proj(crs).get_factors(lons, lats).meridian_convergence
            entry["proj"][pid] = {"proj": pstr, "x": np.round(x, 4).tolist(), "y": np.round(y, 4).tolist(),
                                  "convergence": np.round(conv, 6).tolist()}
        out[name] = entry
    path = os.path.join(HERE, "fixtures", "projections.json")
    with open(path, "w") as f:
        json.dump(out, f, indent=1)
    print("wrote", path)


if __name__ == "__main__":
    main()
