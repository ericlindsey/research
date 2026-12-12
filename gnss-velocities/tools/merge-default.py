"""Build data/default-velocities.csv, the app's default dataset, from the
published tables (kept verbatim in data/):

  panda-lindsey-2024.csv   Panda & Lindsey (2024), India-fixed, 838 sites
  lindsey-2023-itrf14.csv  Lindsey et al. (2023) Myanmar, ITRF2014, 111 sites

Usage:
    python3 tools/merge-default.py [--prefer panda|lindsey]

Lindsey et al. (2023) velocities are moved from ITRF2014 to the India-fixed
frame of the Panda table by subtracting the rotation of the India-ITRF2014
pole of Panda et al. (2020), 50.82N 9.28E 0.538 deg/Myr, on a sphere of radius
6371 km (the same model as js/frames.js). Uncertainties are copied as
published (pole uncertainty not propagated); vertical velocities are dropped.

Duplicates: a Panda site is the same as a Lindsey site when both have the same
name and lie within 1 km. By default the Lindsey et al. (2023) solution is kept
for those (so Myanmar comes from one consistent solution); --prefer panda keeps
the Panda one instead. Same-name sites farther apart (CHAU) are different
places and both are kept.

Output columns: site, lon, lat, ve, vn, se, sn (mm/yr, 1 sigma), rho (empty:
not published), source.
"""

import csv
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")
R = 6371e3
INDIA = (50.82, 9.28, 0.538)  # Panda et al. (2020), wrt ITRF2014
SAME_KM = 1.0
SRC_P = "Panda & Lindsey (2024)"
SRC_L = "Lindsey et al. (2023)"


def rotation_enu(pole, lon, lat):
    """East, north velocity (mm/yr) of an Euler pole's rotation at a site."""
    plat, plon, rate = (math.radians(pole[0]), math.radians(pole[1]),
                        math.radians(pole[2]) * 1e-6)
    w = (rate * math.cos(plat) * math.cos(plon), rate * math.cos(plat) * math.sin(plon),
         rate * math.sin(plat))
    lo, la = math.radians(lon), math.radians(lat)
    r = (R * math.cos(la) * math.cos(lo), R * math.cos(la) * math.sin(lo), R * math.sin(la))
    v = (w[1] * r[2] - w[2] * r[1], w[2] * r[0] - w[0] * r[2], w[0] * r[1] - w[1] * r[0])
    e = (-math.sin(lo), math.cos(lo), 0.0)
    n = (-math.sin(la) * math.cos(lo), -math.sin(la) * math.sin(lo), math.cos(la))
    return (1000 * sum(a * b for a, b in zip(v, e)), 1000 * sum(a * b for a, b in zip(v, n)))


def km(lon1, lat1, lon2, lat2):
    a, b, c, d = map(math.radians, (lat1, lat2, lon1, lon2))
    x = math.sin(a) * math.sin(b) + math.cos(a) * math.cos(b) * math.cos(c - d)
    return 6371 * math.acos(max(-1.0, min(1.0, x)))


def main(prefer):
    with open(os.path.join(DATA, "panda-lindsey-2024.csv"), encoding="utf-8") as f:
        panda = list(csv.DictReader(f))
    with open(os.path.join(DATA, "lindsey-2023-itrf14.csv"), encoding="utf-8-sig") as f:
        lindsey = list(csv.DictReader(f))

    lrows = []
    for r in lindsey:
        lon, lat = float(r["Lon"]), float(r["Lat"])
        de, dn = rotation_enu(INDIA, lon, lat)
        lrows.append([r["Name"], r["Lon"], r["Lat"], f"{float(r['Ve']) - de:.4f}",
                      f"{float(r['Vn']) - dn:.4f}", r["Se"], r["Sn"], "", SRC_L])
    prows = [[r["site"], r["lon"], r["lat"], r["ve_mm_yr"], r["vn_mm_yr"], r["se_mm_yr"],
              r["sn_mm_yr"], "", SRC_P] for r in panda]

    pairs = []  # (panda index, lindsey index)
    for i, p in enumerate(prows):
        for j, q in enumerate(lrows):
            if p[0] == q[0] and km(float(p[1]), float(p[2]), float(q[1]), float(q[2])) < SAME_KM:
                pairs.append((i, j))
    drop_p = {i for i, _ in pairs} if prefer == "lindsey" else set()
    drop_l = {j for _, j in pairs} if prefer == "panda" else set()
    out = [r for i, r in enumerate(prows) if i not in drop_p] + \
          [r for j, r in enumerate(lrows) if j not in drop_l]

    dst = os.path.join(DATA, "default-velocities.csv")
    with open(dst, "w", encoding="utf-8", newline="\n") as f:
        f.write("site,lon,lat,ve_mm_yr,vn_mm_yr,se_mm_yr,sn_mm_yr,rho,source\n")
        f.write("\n".join(",".join(r) for r in out) + "\n")
    print(f"{len(pairs)} duplicate sites (kept {prefer}): "
          + " ".join(sorted(prows[i][0] for i, _ in pairs)))
    print(f"{len(out)} sites -> {dst}")


if __name__ == "__main__":
    args = sys.argv[1:]
    prefer = args[args.index("--prefer") + 1] if "--prefer" in args else "lindsey"
    if prefer not in ("panda", "lindsey"):
        raise SystemExit("--prefer panda|lindsey")
    main(prefer)
