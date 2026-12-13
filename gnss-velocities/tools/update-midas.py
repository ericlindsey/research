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
"""

import sys
import urllib.request
from datetime import datetime, timezone
from decimal import ROUND_HALF_EVEN, Decimal
from email.utils import parsedate_to_datetime
from pathlib import Path

URL = "https://geodesy.unr.edu/gps_timeseries/IGS20/midas/midas.IGS.txt"
OUT = Path(__file__).resolve().parent.parent / "data" / "midas-igs20.csv"
HEADER = "site,lon,lat,ve_mm_yr,vn_mm_yr,se_mm_yr,sn_mm_yr,rho,source"
MAX_SIGMA_MM = Decimal(999)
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


def convert(text: str) -> tuple[list[str], int]:
    rows, dropped = [], 0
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
        lat = Decimal(f[24]).quantize(Q5, ROUND_HALF_EVEN)
        lon = wrap_lon(f[25]).quantize(Q5, ROUND_HALF_EVEN)
        if lon == 180:
            lon = Decimal(-180)
        span = f"{float(f[2]):.1f}–{float(f[3]):.1f}"
        rows.append(",".join([f[0], fmt(lon), fmt(lat), fmt(mm(f[8])), fmt(mm(f[9])),
                              fmt(se), fmt(sn), "", f"NGL MIDAS {span}"]))
    return rows, dropped


def main() -> None:
    if len(sys.argv) > 1:
        src = Path(sys.argv[1])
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
    head = (f"# NGL MIDAS velocities, IGS20, from {origin}\n"
            f"# file dated {stamp:%Y-%m-%d}; {len(rows)} sites, {dropped} without an uncertainty dropped;"
            " mm/yr, 1 sigma; see data/README.md\n")
    OUT.write_text(head + HEADER + "\n" + "\n".join(rows) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {OUT} ({len(rows)} sites, dropped {dropped}, file dated {stamp:%Y-%m-%d})")


if __name__ == "__main__":
    main()
