"""Write test/fixtures/ngl-plate-fixed.json from NGL's own plate-fixed MIDAS files.

Usage: python3 test/ngl_reference.py [DIR]

NGL publishes MIDAS velocities in IGS20 (midas.IGS.txt) and rotated into
GSRM v2.1 plate-fixed frames (midas.AF.txt, midas.NA.txt, ...). Those are an
independent calculation of exactly what the app does with a plate preset: a
JS test (test/unit.test.mjs) rotates the IGS20 velocities of the sites here
with the PLATES of js/frames.js and must reproduce NGL's numbers.

DIR holds midas.IGS.txt and midas.<plate>.txt; without it they are
downloaded from geodesy.unr.edu. Twelve sites, evenly spread through each
plate file, are kept (sites whose IGS and plate-fixed lines disagree beyond
a rotation are left out: LSJ1 in December 2026).
"""

import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = "https://geodesy.unr.edu/gps_timeseries/IGS20/midas/"
PLATES = ["AF", "NA", "EU", "PA", "AU", "IN", "SU", "AR"]
SKIP = {"LSJ1"}


def read(name: str, folder: str | None) -> str:
    if folder:
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            return f.read()
    with urllib.request.urlopen(BASE + name, timeout=120) as r:
        return r.read().decode("utf-8")


def rows(text: str) -> dict:
    out = {}
    for line in text.splitlines():
        f = line.split()
        if len(f) == 27:
            out[f[0]] = (float(f[25]), float(f[24]), float(f[8]) * 1e3, float(f[9]) * 1e3)
    return out


def main() -> None:
    folder = sys.argv[1] if len(sys.argv) > 1 else None
    igs = rows(read("midas.IGS.txt", folder))
    cases = []
    for p in PLATES:
        fixed = rows(read(f"midas.{p}.txt", folder))
        names = [s for s in fixed if s in igs and s not in SKIP]
        step = max(1, len(names) // 12)
        for s in names[::step][:12]:
            lon, lat, ve, vn = igs[s]
            cases.append({"plate": p, "site": s, "lon": lon, "lat": lat, "ve": ve, "vn": vn,
                          "ve_fixed": fixed[s][2], "vn_fixed": fixed[s][3]})
    out = os.path.join(HERE, "fixtures", "ngl-plate-fixed.json")
    with open(out, "w") as f:
        json.dump({"source": BASE, "cases": cases}, f, indent=0)
    print(f"wrote {out} ({len(cases)} sites, plates {' '.join(PLATES)})")


if __name__ == "__main__":
    main()
