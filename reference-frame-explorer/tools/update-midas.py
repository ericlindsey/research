"""Refresh data/midas-igs20.csv from the Nevada Geodetic Laboratory MIDAS file.

Usage:
    python3 tools/update-midas.py              # download the current file from NGL
    python3 tools/update-midas.py midas.IGS.txt  # convert a copy you already have

The app cannot fetch the file itself: geodesy.unr.edu sends no CORS header, so
a browser refuses a cross-origin read. This script makes the copy the app
loads (the "Global (NGL)" button). A raw midas.IGS.txt can also be uploaded in
the app; js/data.js reads it with the same rules as here.

MIDAS columns used (1-based, whitespace separated, 27 per line): 1 site,
3-4 first and last epoch (decimal year), 9-10 east and north velocity (m/yr),
12-13 their 1-sigma uncertainties (m/yr), 25-26 latitude, longitude (deg).

Rules:
- velocities and uncertainties x1000 to mm/yr, as exact decimals (the
  published 6 decimals in m/yr become 3 decimals in mm/yr, nothing lost);
- longitude wrapped into [-180, 180) (NGL gives -360..0), latitude and
  longitude rounded to 5 decimals (about 1 m);
- lines whose east or north uncertainty is 999 mm/yr or more are dropped
  (MIDAS writes 9999.999 when it has no uncertainty);
- source: "NGL MIDAS <first>–<last>" (epochs to 0.1 yr), shown in the popup.

Outliers are flagged, not dropped: the last column, "outlier", is empty for a
site that passes and says why for one that does not. The app hides flagged
sites unless "Show outliers" is ticked. Two tests, on the horizontal velocity:
- speed: faster than MAX_SPEED_MM (250 mm/yr) in IGS20. No plate moves that
  fast (Tonga, the fastest, is under 200 mm/yr); these are moving ice, sites
  on landslides or volcanoes, and failed estimates (MIDAS writes 100 m/yr).
- neighbours: the other sites within NEIGHBOUR_KM (100 km), up to the
  NEIGHBOURS (10) nearest, not counting sites flagged for speed. With at
  least MIN_NEIGHBOURS (3), the site's distance d from their component-wise
  median velocity is compared with their own scatter s (the median of their
  distances from that median): flagged when d > max(FLOOR_MM, K_SCATTER * s),
  i.e. more than 20 mm/yr off, and more than 4 times as far as the
  neighbours typically are. The scatter term keeps plate boundaries, where
  neighbours differ by tens of mm/yr (Japan, Taiwan, Iceland), from being
  flagged wholesale. Sites with fewer neighbours are not tested.
Distances are great circles on a sphere of 6371 km. Run with --list to print
every flagged site.
"""

import math
import statistics
import sys
from collections import defaultdict
import urllib.request
from datetime import datetime, timezone
from decimal import ROUND_HALF_EVEN, Decimal
from email.utils import parsedate_to_datetime
from pathlib import Path

URL = "https://geodesy.unr.edu/gps_timeseries/IGS20/midas/midas.IGS.txt"
OUT = Path(__file__).resolve().parent.parent / "data" / "midas-igs20.csv"
HEADER = "site,lon,lat,ve_mm_yr,vn_mm_yr,se_mm_yr,sn_mm_yr,rho,source,outlier"
MAX_SIGMA_MM = Decimal(999)
# outlier tests (see the docstring)
MAX_SPEED_MM = 250.0
NEIGHBOUR_KM = 100.0
NEIGHBOURS = 10
MIN_NEIGHBOURS = 3
FLOOR_MM = 20.0
K_SCATTER = 4.0
EARTH_KM = 6371.0
Q5 = Decimal("0.00001")


def mm(s: str) -> Decimal:
    """m/yr text to mm/yr, exactly."""
    return (Decimal(s) * 1000).normalize()


def fmt(d: Decimal) -> str:
    s = format(d, "f")
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def wrap_lon(s: str) -> Decimal:
    x = Decimal(s)
    while x >= 180:
        x -= 360
    while x < -180:
        x += 360
    return x


def flag_outliers(lat: list[float], lon: list[float], ve: list[float], vn: list[float]) -> list[str]:
    """Per site, "" or the reason it is flagged (no commas: it is a CSV field)."""
    n = len(lat)
    xyz = []
    for a, o in zip(lat, lon):
        ca = math.cos(math.radians(a))
        xyz.append((ca * math.cos(math.radians(o)), ca * math.sin(math.radians(o)), math.sin(math.radians(a))))
    speed = [math.hypot(e, v) for e, v in zip(ve, vn)]
    fast = [s > MAX_SPEED_MM for s in speed]
    # 1-degree cells; a search reaches as many cells east and west as 100 km spans at the latitude
    cells = defaultdict(list)
    for i in range(n):
        cells[(math.floor(lat[i]), math.floor(lon[i]) % 360)].append(i)
    dlat = math.ceil(math.degrees(NEIGHBOUR_KM / EARTH_KM))
    cosmax = math.cos(NEIGHBOUR_KM / EARTH_KM)

    def neighbours(i: int) -> list[int]:
        ci, cj = math.floor(lat[i]), math.floor(lon[i])
        top = min(90.0, abs(lat[i]) + dlat + 1)
        span = 360 if top >= 89 else min(180, math.ceil(dlat / math.cos(math.radians(top))) + 1)
        found = []
        for a in range(ci - dlat, ci + dlat + 1):
            for b in range(cj - span, cj + span + 1) if span < 180 else range(360):
                for j in cells.get((a, b % 360), ()):
                    if j == i or fast[j]:
                        continue
                    c = sum(p * q for p, q in zip(xyz[i], xyz[j]))
                    if c >= cosmax:
                        found.append((-c, j))
        found.sort()
        return [j for _, j in found[:NEIGHBOURS]]

    flags = []
    for i in range(n):
        if fast[i]:
            flags.append(f"speed {speed[i]:.0f} mm/yr (over {MAX_SPEED_MM:.0f})")
            continue
        nb = neighbours(i)
        if len(nb) < MIN_NEIGHBOURS:
            flags.append("")
            continue
        me = statistics.median(ve[j] for j in nb)
        mn = statistics.median(vn[j] for j in nb)
        scatter = statistics.median(math.hypot(ve[j] - me, vn[j] - mn) for j in nb)
        d = math.hypot(ve[i] - me, vn[i] - mn)
        limit = max(FLOOR_MM, K_SCATTER * scatter)
        flags.append(f"{d:.0f} mm/yr from the median of {len(nb)} sites within {NEIGHBOUR_KM:.0f} km"
                     f" (limit {limit:.0f})" if d > limit else "")
    return flags


def convert(text: str) -> tuple[list[str], int]:
    rows, dropped = [], 0
    lat, lon, ve, vn = [], [], [], []
    for i, line in enumerate(text.splitlines(), start=1):
        f = line.split()
        if not f:
            continue
        if len(f) != 27 or not f[1].upper().startswith("MIDAS"):
            raise SystemExit(f"line {i}: not a MIDAS line ({len(f)} fields)")
        se, sn = mm(f[11]), mm(f[12])
        if se >= MAX_SIGMA_MM or sn >= MAX_SIGMA_MM:
            dropped += 1
            continue
        la = Decimal(f[24]).quantize(Q5, ROUND_HALF_EVEN)
        lo = wrap_lon(f[25]).quantize(Q5, ROUND_HALF_EVEN)
        if lo == 180:
            lo = Decimal(-180)
        span = f"{float(f[2]):.1f}–{float(f[3]):.1f}"
        e, nv = mm(f[8]), mm(f[9])
        rows.append([f[0], fmt(lo), fmt(la), fmt(e), fmt(nv), fmt(se), fmt(sn), "", f"NGL MIDAS {span}"])
        lat.append(float(la)); lon.append(float(lo)); ve.append(float(e)); vn.append(float(nv))
    flags = flag_outliers(lat, lon, ve, vn)
    return [",".join(r + [fl]) for r, fl in zip(rows, flags)], dropped


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--list"]
    if args:
        src = Path(args[0])
        text = src.read_text(encoding="utf-8")
        stamp = datetime.fromtimestamp(src.stat().st_mtime, timezone.utc)
        origin = f"{URL} (local copy {src.name})"
    else:
        with urllib.request.urlopen(URL, timeout=120) as r:
            text = r.read().decode("utf-8")
            lm = r.headers.get("Last-Modified")
        stamp = parsedate_to_datetime(lm) if lm else datetime.now(timezone.utc)
        origin = URL
    rows, dropped = convert(text)
    flagged = [r for r in rows if not r.endswith(",")]
    nfast = sum(1 for r in flagged if r.rsplit(",", 1)[1].startswith("speed"))
    head = (f"# NGL MIDAS velocities, IGS20, from {origin}\n"
            f"# file dated {stamp:%Y-%m-%d}; {len(rows)} sites, {dropped} without an uncertainty dropped;"
            " mm/yr, 1 sigma; see data/README.md\n"
            f"# {len(flagged)} sites flagged as outliers ({nfast} too fast, {len(flagged) - nfast} unlike their"
            " neighbours) by tools/update-midas.py; kept, with the reason in the last column\n")
    OUT.write_text(head + HEADER + "\n" + "\n".join(rows) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {OUT} ({len(rows)} sites, dropped {dropped}, file dated {stamp:%Y-%m-%d};"
          f" flagged {len(flagged)}: {nfast} for speed, {len(flagged) - nfast} against their neighbours)")
    if "--list" in sys.argv:
        for r in flagged:
            f = r.split(",")
            print(f"{f[0]:6s} {f[2]:>10s} {f[1]:>11s} {f[3]:>10s} {f[4]:>10s}  {f[9]}")


if __name__ == "__main__":
    main()
