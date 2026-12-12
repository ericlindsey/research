"""Convert a whitespace-separated GNSS velocity table to the app's CSV.

Usage:
    python3 tools/convert-velocities.py SOURCE.txt data/OUT.csv

The source has a header line and then one site per line with 7 columns:
site, longitude, latitude, east and north velocity (mm/yr), and their 1-sigma
uncertainties (mm/yr). Values are copied verbatim (no reformatting, so no
precision is lost); only the separator and the header change.
"""

import sys

HEADER = "site,lon,lat,ve_mm_yr,vn_mm_yr,se_mm_yr,sn_mm_yr"


def main(src: str, dst: str) -> None:
    rows = []
    with open(src, encoding="utf-8") as f:
        lines = [ln.split() for ln in f if ln.strip()]
    for i, parts in enumerate(lines[1:], start=2):
        if len(parts) != 7:
            raise SystemExit(f"line {i}: expected 7 columns, got {len(parts)}")
        for v in parts[1:]:
            float(v)  # raises on anything that is not a number
        if "," in parts[0]:
            raise SystemExit(f"line {i}: comma in site name")
        rows.append(",".join(parts))
    with open(dst, "w", encoding="utf-8", newline="\n") as f:
        f.write(HEADER + "\n" + "\n".join(rows) + "\n")
    print(f"{len(rows)} sites -> {dst}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
