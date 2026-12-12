// Reference-frame changes for horizontal GNSS velocities, by Euler poles.
//
// Every frame is described by its Euler pole (rotation) relative to ITRF2014:
// latitude and longitude in degrees, rate in degrees per million years
// (positive counter-clockwise seen from above the pole). A velocity given in
// frame D is shown in frame F by adding the rotation of D relative to F:
//
//   v_F(site) = v_D(site) + (omega_D - omega_F) x r(site)  -  T
//
// where r is the site position on a sphere of radius R_EARTH and T an optional
// local translation (east, north in mm/yr), which is not a rigid rotation but
// is handy to fix one site or a small area.

export const R_EARTH = 6371e3; // m, mean Earth radius (spherical Earth)
const D2R = Math.PI / 180;

/** Frame presets: Euler poles relative to ITRF2014. */
export const PRESETS = [
  { id: 'india', name: 'India', lat: 50.82, lon: 9.28, rate: 0.538,
    cite: 'Panda et al. (2020)', doi: '10.1029/2019TC006034' },
  { id: 'itrf14', name: 'ITRF2014', lat: 0, lon: 0, rate: 0,
    cite: 'Altamimi et al. (2016)', doi: '10.1002/2016JB013098' },
  { id: 'myanmar', name: 'Myanmar', lat: 39.138, lon: 81.762, rate: 0.926,
    cite: 'Lindsey et al. (2023)', doi: '10.1016/j.epsl.2023.118384' },
  // Given to us as -0.333 deg/Myr; with that sign Sunda would move west in
  // ITRF2014. +0.333 gives Singapore ~29 mm/yr E, India-Sunda ~39 mm/yr N6E
  // at Bangladesh (Panda et al. 2020: ~37, N11E) and Myanmar-Sunda ~23 mm/yr N
  // on the Sagaing fault (Lindsey et al. 2023: 20-23). Confirmed; see PLAN.md.
  { id: 'sunda', name: 'Sunda', lat: 51.079, lon: -94.632, rate: 0.333,
    cite: 'Kreemer et al. (2014)', doi: '10.1002/2014GC005407' },
];

export function preset(id) {
  return PRESETS.find((p) => p.id === id) || null;
}

/** Euler pole (deg, deg, deg/Myr) to a rotation vector in rad/yr (Earth-centred, Earth-fixed). */
export function poleToVector(lat, lon, rate) {
  const w = rate * D2R * 1e-6;
  const cl = Math.cos(lat * D2R);
  return [w * cl * Math.cos(lon * D2R), w * cl * Math.sin(lon * D2R), w * Math.sin(lat * D2R)];
}

/** Rotation vector (rad/yr) back to an Euler pole {lat, lon, rate}. rate >= 0. */
export function vectorToPole(w) {
  const m = Math.hypot(w[0], w[1], w[2]);
  if (m === 0) return { lat: 0, lon: 0, rate: 0 };
  return {
    lat: Math.asin(w[2] / m) / D2R,
    lon: Math.atan2(w[1], w[0]) / D2R,
    rate: m / D2R / 1e-6,
  };
}

/**
 * Per-site factors so that ve = w . a and vn = w . b (mm/yr for w in rad/yr).
 * a = (r x east) and b = (r x north), since (w x r) . e = w . (r x e).
 * Returns a Float64Array of length 6*n: ax, ay, az, bx, by, bz per site.
 */
export function siteFactors(lon, lat) {
  const n = lon.length;
  const f = new Float64Array(6 * n);
  const k = R_EARTH * 1000; // m -> mm
  for (let i = 0; i < n; i++) {
    const la = lat[i] * D2R, lo = lon[i] * D2R;
    const cla = Math.cos(la), sla = Math.sin(la), clo = Math.cos(lo), slo = Math.sin(lo);
    // r = R (cla clo, cla slo, sla); e = (-slo, clo, 0); n = (-sla clo, -sla slo, cla)
    // r x e = R (-sla clo, -sla slo, cla)  (= R * north)
    // r x n = R (sla slo... ) computed below  (= -R * east)
    f[6 * i] = -k * sla * clo;
    f[6 * i + 1] = -k * sla * slo;
    f[6 * i + 2] = k * cla;
    f[6 * i + 3] = k * slo;
    f[6 * i + 4] = -k * clo;
    f[6 * i + 5] = 0;
  }
  return f;
}

/**
 * Velocities in the target frame.
 * data: {ve, vn} arrays (mm/yr) in the data frame; factors from siteFactors.
 * wData, wFrame: rotation vectors (rad/yr) of data and target frames wrt ITRF2014.
 * t: [te, tn] translation (mm/yr) subtracted from every site.
 * out: {ve, vn} Float64Arrays to fill.
 */
export function transform(data, factors, wData, wFrame, t, out) {
  const dx = wData[0] - wFrame[0], dy = wData[1] - wFrame[1], dz = wData[2] - wFrame[2];
  const n = data.ve.length;
  for (let i = 0; i < n; i++) {
    const j = 6 * i;
    out.ve[i] = data.ve[i] + dx * factors[j] + dy * factors[j + 1] + dz * factors[j + 2] - t[0];
    out.vn[i] = data.vn[i] + dx * factors[j + 3] + dy * factors[j + 4] + dz * factors[j + 5] - t[1];
  }
  return out;
}

/** Velocity (ve, vn mm/yr) of rotation w (rad/yr) at one site, without translation. */
export function rotationVelocity(w, lon, lat) {
  const f = siteFactors([lon], [lat]);
  return [w[0] * f[0] + w[1] * f[1] + w[2] * f[2], w[0] * f[3] + w[1] * f[4] + w[2] * f[5]];
}

/**
 * Semi-axes and orientation of an error ellipse from east/north sigmas and their
 * correlation. Returns [a, b, theta]: semi-major, semi-minor (same units as the
 * sigmas) and the angle of the major axis counter-clockwise from east (radians).
 */
export function ellipse(se, sn, rho = 0) {
  const cee = se * se, cnn = sn * sn, cen = rho * se * sn;
  const mean = (cee + cnn) / 2;
  const d = Math.sqrt(((cee - cnn) / 2) ** 2 + cen * cen);
  const l1 = mean + d, l2 = Math.max(mean - d, 0);
  const theta = 0.5 * Math.atan2(2 * cen, cee - cnn);
  return [Math.sqrt(l1), Math.sqrt(l2), theta];
}
