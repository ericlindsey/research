"""Independent NumPy reference for js/frames.js; writes test/fixtures/frames.json.

Usage: python3 test/frames_reference.py

Computes v = w x r in 3-D Cartesian coordinates and projects it on the local
east and north unit vectors (a different route from the JS, which uses
precomputed r x e and r x n factors), for every site of the default dataset
(every 14th site) and every pair of frame presets and India into each GSRM plate, plus error-ellipse axes from a covariance
eigen-decomposition, plus best-fit rotations for two boxes of sites of the
default data (weighted and unweighted least squares with numpy.linalg.lstsq,
pole sigmas by a numerical Jacobian).
"""

import csv
import json
import os

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
LEFT_OUT = {"BU"}  # GSRM plates the app leaves out (js/frames.js GSRM_LEFT_OUT)
R = 6371e3
PRESETS = {  # Euler poles wrt ITRF2014: lat, lon (deg), rate (deg/Myr)
    "india": (50.82, 9.28, 0.538),
    "itrf14": (0.0, 0.0, 0.0),
    "myanmar": (39.138, 81.762, 0.926),
    "sunda": (51.079, -94.632, 0.333),  # sign: see js/frames.js
}


def omega(lat, lon, rate):
    lat, lon = np.radians(lat), np.radians(lon)
    return np.radians(rate) * 1e-6 * np.array(
        [np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])


def enu_velocity(w, lon, lat):
    """Velocity (mm/yr) east and north of rotation w (rad/yr) at sites."""
    lo, la = np.radians(lon), np.radians(lat)
    r = R * np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], axis=-1)
    v = np.cross(np.broadcast_to(w, r.shape), r) * 1000.0
    east = np.stack([-np.sin(lo), np.cos(lo), np.zeros_like(lo)], axis=-1)
    north = np.stack([-np.sin(la) * np.cos(lo), -np.sin(la) * np.sin(lo), np.cos(la)], axis=-1)
    return (v * east).sum(-1), (v * north).sum(-1)


def gsrm_plates():
    """GSRM v2.1 poles wrt IGS08 (used as ITRF2014), read from the verbatim GSRM file."""
    out = {}
    with open(os.path.join(HERE, "..", "data", "gsrm-v2.1-poles-igs08.txt")) as f:
        for line in f:
            lat, lon, rate, code = line.split()
            if code in LEFT_OUT:
                continue
            out["gsrm-" + code] = (float(lat), float(lon), float(rate))
    return out


BOXES = {  # lon0, lon1, lat0, lat1 on the default data (India-fixed)
    "peninsular-india": (72.0, 88.0, 8.0, 22.0),
    "myanmar-block": (93.5, 95.9, 16.5, 23.0),
}


def to_pole(w):
    m = np.linalg.norm(w)
    return np.array([np.degrees(np.arcsin(w[2] / m)), np.degrees(np.arctan2(w[1], w[0])),
                     np.degrees(m) * 1e6])


def fit_cases():
    with open(os.path.join(HERE, "..", "data", "default-velocities.csv")) as f:
        rows = list(csv.DictReader(f))
    lon = np.array([float(r["lon"]) for r in rows])
    lat = np.array([float(r["lat"]) for r in rows])
    ve = np.array([float(r["ve_mm_yr"]) for r in rows])
    vn = np.array([float(r["vn_mm_yr"]) for r in rows])
    se = np.maximum(np.array([float(r["se_mm_yr"]) for r in rows]), 1e-3)
    sn = np.maximum(np.array([float(r["sn_mm_yr"]) for r in rows]), 1e-3)
    out = []
    for name, (x0, x1, y0, y1) in BOXES.items():
        idx = np.where((lon >= x0) & (lon <= x1) & (lat >= y0) & (lat <= y1))[0]
        # design matrix: velocity of each unit rotation component (columns) at each site
        G = np.zeros((2 * len(idx), 3))
        for k in range(3):
            unit = np.zeros(3)
            unit[k] = 1.0
            de, dn = enu_velocity(unit, lon[idx], lat[idx])
            G[0::2, k], G[1::2, k] = de, dn
        d = np.empty(2 * len(idx))
        d[0::2], d[1::2] = ve[idx], vn[idx]
        sig = np.empty(2 * len(idx))
        sig[0::2], sig[1::2] = se[idx], sn[idx]
        for weighted in (True, False):
            wts = 1 / sig if weighted else np.ones_like(sig)
            w, *_ = np.linalg.lstsq(G * wts[:, None], d * wts, rcond=None)
            res = d - G @ w
            dof = len(d) - 3
            cov = np.linalg.inv((G * wts[:, None] ** 2).T @ G)
            if not weighted:
                cov *= (res @ res) / dof
            # pole sigmas by a numerical Jacobian of (lat, lon, rate) w.r.t. w
            J = np.zeros((3, 3))
            for k in range(3):
                h = 1e-6 * np.linalg.norm(w)
                dw = np.zeros(3)
                dw[k] = h
                J[:, k] = (to_pole(w + dw) - to_pole(w - dw)) / (2 * h)
            out.append({"box": name, "weighted": weighted, "idx": idx.tolist(), "w": w.tolist(),
                        "cov": cov.ravel().tolist(), "sigmas": np.sqrt(np.diag(J @ cov @ J.T)).tolist(),
                        "rms": float(np.sqrt((res @ res) / len(idx))),
                        "chi2": float(((res * wts) ** 2).sum())})
            print(f"fit {name} weighted={weighted}: {len(idx)} sites, pole (wrt India) "
                  f"{np.round(to_pole(w), 3)}, rms {out[-1]['rms']:.2f}")
    return out


def main():
    with open(os.path.join(HERE, "..", "data", "panda-lindsey-2024.csv")) as f:
        rows = list(csv.DictReader(f))
    lon = np.array([float(r["lon"]) for r in rows])
    lat = np.array([float(r["lat"]) for r in rows])
    ve = np.array([float(r["ve_mm_yr"]) for r in rows])
    vn = np.array([float(r["vn_mm_yr"]) for r in rows])
    idx = list(range(0, len(rows), 14))  # a spread of sites keeps the fixture small
    lon, lat, ve, vn = lon[idx], lat[idx], ve[idx], vn[idx]
    cases = []
    for d, pd in PRESETS.items():
        for t, pt in PRESETS.items():
            de, dn = enu_velocity(omega(*pd) - omega(*pt), lon, lat)
            cases.append({"data": d, "frame": t, "ve": (ve + de).tolist(), "vn": (vn + dn).tolist()})
    for t, pt in gsrm_plates().items():  # India-fixed data into each plate frame
        de, dn = enu_velocity(omega(*PRESETS["india"]) - omega(*pt), lon, lat)
        cases.append({"data": "india", "frame": t, "ve": (ve + de).tolist(), "vn": (vn + dn).tolist()})
    ells = []
    for se, sn, rho in [(1.0, 1.0, 0.0), (2.0, 0.5, 0.0), (0.5, 2.0, 0.0), (1.0, 2.0, 0.6),
                        (3.0, 1.0, -0.8), (0.4, 0.4, 0.99)]:
        c = np.array([[se * se, rho * se * sn], [rho * se * sn, sn * sn]])
        vals, vecs = np.linalg.eigh(c)
        major = vecs[:, 1]
        theta = np.arctan2(major[1], major[0])
        ells.append({"in": [se, sn, rho], "a": float(np.sqrt(vals[1])),
                     "b": float(np.sqrt(max(vals[0], 0))), "theta": float(theta)})
    fits = fit_cases()
    os.makedirs(os.path.join(HERE, "fixtures"), exist_ok=True)
    out = os.path.join(HERE, "fixtures", "frames.json")
    with open(out, "w") as f:
        json.dump({"sites": idx, "cases": cases, "ellipses": ells, "fits": fits}, f)
    i = [r["site"] for r in rows].index("IISC")
    de, dn = enu_velocity(omega(*PRESETS["india"]), np.array([float(rows[i]["lon"])]),
                          np.array([float(rows[i]["lat"])]))
    print(f"wrote {out} ({len(idx)} sites x {len(cases)} frame pairs); IISC in ITRF2014: "
          f"ve={float(rows[i]['ve_mm_yr']) + de[0]:.2f} vn={float(rows[i]['vn_mm_yr']) + dn[0]:.2f} mm/yr")


if __name__ == "__main__":
    main()
