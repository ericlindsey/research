"""Convert the Wang & Shen (2020) China velocities and tie their frame to the global data.

Usage:
    python3 tools/convert-wang-shen.py          # write data/china-wang-shen-2020.csv
    python3 tools/convert-wang-shen.py --fit    # also fit the frame tie to data/midas-igs20.csv (needs numpy)

Source: data/wang-shen-2020.raw, a verbatim copy of raw_input/wang_shen_2020.raw
in FICORO_GNSS (Castro-Perdomo 2024, github.com/ncperdomo/FICORO_GNSS, MIT
licence), which holds the velocities of Wang, M. & Shen, Z.-K. (2020), JGR Solid
Earth 125, e2019JB018774, doi:10.1029/2019JB018774, in GAMIT/GLOBK .vel order:
lon lat ve vn e_adj n_adj se sn rho vu u_adj su site (mm/yr, 1 sigma).

The velocities are as published, relative to stable Eurasia: the paper's Euler
vector of Eurasia relative to ITRF2008 is (-0.087, -0.514, 0.741) mas/yr, which
js/frames.js holds as the data frame "ws2020". --fit checks it against the NGL
MIDAS IGS20 velocities at the stations both have (within 0.5 km; MIDAS series of
4 years or more with sigma under 1 mm/yr): it estimates the rotation that best
maps one onto the other (unweighted least squares, refitted twice after dropping
stations with a residual over 3 RMS) and compares it with the paper's vector.
test/unit.test.mjs checks the tie.

Conversion: the "_GPS" suffix FICORO adds is removed from site names (names it
marked "_GP1" are kept as they are); the vertical columns are dropped; source is
"Wang & Shen (2020)".
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "wang-shen-2020.raw"
OUT = ROOT / "data" / "china-wang-shen-2020.csv"
MIDAS = ROOT / "data" / "midas-igs20.csv"
PAPER_POLE = (-0.087, -0.514, 0.741)  # Eurasia relative to ITRF2008, mas/yr (Wang & Shen 2020)
HEADER = "site,lon,lat,ve_mm_yr,vn_mm_yr,se_mm_yr,sn_mm_yr,rho,source"


def read_raw():
    rows = []
    for i, line in enumerate(SRC.read_text(encoding="utf-8").splitlines(), start=1):
        f = line.split()
        if not f:
            continue
        if len(f) != 13:
            raise SystemExit(f"line {i}: {len(f)} fields, expected 13")
        name = f[12][:-4] if f[12].endswith("_GPS") else f[12]
        rows.append((name, f[0], f[1], f[2], f[3], f[6], f[7], f[8]))
    return rows


def convert(rows) -> None:
    lines = [",".join(list(r) + ["Wang & Shen (2020)"]) for r in rows]
    OUT.write_text(
        "# Wang & Shen (2020), doi:10.1029/2019JB018774, via FICORO_GNSS; mm/yr, 1 sigma;"
        " relative to stable Eurasia as published; see data/README.md\n"
        + HEADER + "\n" + "\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {OUT} ({len(lines)} sites)")


def fit(rows) -> None:
    import csv
    import numpy as np

    D, R = np.pi / 180, 6371e3

    def xyz(lon, lat):
        lon, lat = np.asarray(lon) * D, np.asarray(lat) * D
        return np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)], -1)

    def design(lon, lat):  # east and north velocity (mm/yr) of unit rotation components (rad/yr)
        r = xyz(lon, lat)
        e = np.array([-np.sin(lon * D), np.cos(lon * D), 0.0])
        n = np.array([-np.sin(lat * D) * np.cos(lon * D), -np.sin(lat * D) * np.sin(lon * D), np.cos(lat * D)])
        return np.vstack([np.cross(r, e), np.cross(r, n)]) * R * 1e3

    with MIDAS.open() as f:
        m = [r for r in csv.DictReader(line for line in f if not line.startswith("#"))]
    span = [r["source"].split()[-1].split("–") for r in m]
    keep = [i for i, r in enumerate(m) if float(span[i][1]) - float(span[i][0]) >= 4
            and max(float(r["se_mm_yr"]), float(r["sn_mm_yr"])) < 1]
    mx = xyz([float(m[i]["lon"]) for i in keep], [float(m[i]["lat"]) for i in keep])
    A, b, names = [], [], []
    for name, lon, lat, ve, vn, *_ in rows:
        lon, lat = float(lon), float(lat)
        d = np.linalg.norm(mx - xyz(lon, lat), axis=1) * R / 1e3
        j = int(np.argmin(d))
        if d[j] < 0.5:
            mm = m[keep[j]]
            A.append(design(lon, lat))
            b += [float(mm["ve_mm_yr"]) - float(ve), float(mm["vn_mm_yr"]) - float(vn)]
            names.append(name)
    A, b = np.vstack(A), np.array(b)
    use = np.ones(len(names), bool)
    for k in range(3):  # fit; drop stations with a residual over 3 RMS and refit, twice
        rows_used = np.repeat(use, 2)
        w, *_ = np.linalg.lstsq(A[rows_used], b[rows_used], rcond=None)
        res = (b - A @ w).reshape(-1, 2)
        rms = np.sqrt(np.mean(res[use] ** 2))
        if k < 2:
            use = np.all(np.abs(res) < 3 * rms, axis=1)
    lat_p = np.degrees(np.arcsin(w[2] / np.linalg.norm(w)))
    lon_p = np.degrees(np.arctan2(w[1], w[0]))
    rate = np.degrees(np.linalg.norm(w)) * 1e6
    mas = np.radians(1 / 3.6e6)
    paper = np.array(PAPER_POLE) * mas
    res_p = (b - A @ paper).reshape(-1, 2)[use]
    diff = np.hypot(*(np.vstack([design(float(r[1]), float(r[2])) for r in rows]) @ (w - paper)).reshape(-1, 2).T)
    print(f"{len(names)} shared stations, {use.sum()} used")
    print(f"best-fitting frame relative to IGS20: {lat_p:.3f} N, {lon_p:.3f} E, {rate:.4f} deg/Myr; RMS {rms:.2f} mm/yr")
    print(f"the paper's Euler vector {PAPER_POLE} mas/yr: RMS {np.sqrt(np.mean(res_p ** 2)):.2f} mm/yr, "
          f"mean residual E {res_p[:, 0].mean():.2f} N {res_p[:, 1].mean():.2f} mm/yr")
    print(f"the two frames differ by at most {diff.max():.2f} mm/yr at the Wang & Shen sites")


if __name__ == "__main__":
    rows = read_raw()
    convert(rows)
    if "--fit" in sys.argv:
        fit(rows)
