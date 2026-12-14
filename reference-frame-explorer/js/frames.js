// Reference frames for horizontal GNSS velocities, as rotation vectors.
//
// Every frame is a rigid rotation of the Earth's surface, described by its
// rotation vector omega (rad/yr, Earth-centred Earth-fixed Cartesian)
// relative to ITRF2014; an Euler pole (lat, lon, rate in deg/Myr, positive
// counter-clockwise) is only how it is shown. A velocity given in frame D is
// shown in frame F as
//
//   v_F(site) = v_D(site) - (omega_F - omega_D) x r(site)
//
// which is linear in omega. So the best-fitting frame for a set of sites is
// a linear least-squares problem, and the frames that hold one site at rest
// form a straight line in omega space: omega_F = p + t * rhat(site), since a
// spin about the site's own axis moves the site nowhere.

export const R_EARTH = 6371e3; // m, mean Earth radius (spherical Earth)
const D2R = Math.PI / 180;
const MYR = 1e-6;              // deg/Myr -> deg/yr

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

// Plate-fixed frames of the Global Strain Rate Model v2.1: Kreemer, C.,
// Blewitt, G. & Klein, E. C. (2014), Geochem. Geophys. Geosyst. 15, 3849-3889,
// doi:10.1002/2014GC005407. Poles relative to IGS08, copied from the GSRM file
// poles.IGS08 (data/gsrm-v2.1-poles-igs08.txt; test/unit.test.mjs checks they
// match). IGS08 is used as ITRF2014 here: ITRF2014's rotation rate is aligned
// to ITRF2008's, and ITRF2020/IGS20's to ITRF2014's, so the frames differ by
// no rotation (only by translation rates of a few tenths of a mm/yr). NGL
// applies these same poles to its IGS20 MIDAS velocities (checked against its
// plate-fixed files, test/fixtures/ngl-plate-fixed.json). Poles marked '*' are
// from Bird (2003) and '#' from DeMets et al. (2010), tied to IGS08 by GSRM
// through the Pacific plate. Names as in Kreemer et al. (2014); "Africa" is
// Nubia (Somalia, Rovuma and Lwandle are separate plates).
//
// Left out: Burma (BU; GSRM -4.73124, -76.34899, 2.33094, from Bird 2003).
// GSRM and NGL carry Bird's pole over correctly (poles.PA's 8.894, -75.511,
// 2.667 is Bird's Burma-Pacific pole; the IGS08 one is it minus the IGS08
// line), but the pole itself is not fitted to GPS: Burma-Sunda is
// 2.17 deg/Myr about a point near 12N 105E, which moves western Myanmar at
// 60-90 mm/yr in ITRF2014 against 35-45 observed (Lindsey et al. 2023), and
// leaves 30-45 mm/yr in NGL's own midas.BU.txt. The Myanmar preset is the
// frame to use there. See PLAN.md.
export const GSRM_LEFT_OUT = ['BU'];
export const PLATE_SOURCES = {
  '': { cite: 'Kreemer et al. (2014)', doi: '10.1002/2014GC005407' },
  '*': { cite: 'Bird (2003) via Kreemer et al. (2014)', doi: '10.1029/2001GC000252' },
  '#': { cite: 'DeMets et al. (2010) via Kreemer et al. (2014)', doi: '10.1111/j.1365-246X.2009.04491.x' },
};
const GSRM = [ // code, name, lat (deg N), lon (deg E), rate (deg/Myr) wrt IGS08, source mark
  ['AF', 'Africa', 49.90585, -80.63779, 0.26687],
  ['AM', 'Amur', 61.85187, -106.77113, 0.27092],
  ['AN', 'Antarctica', 59.15598, -127.49231, 0.22009],
  ['AR', 'Arabia', 51.35912, -18.47344, 0.46535],
  ['AS', 'Aegean Sea', 44.79854, 64.57841, 0.24729],
  ['AU', 'Australia', 32.35934, 38.00460, 0.63025],
  ['BC', 'Baja California', -62.53280, 105.37645, 0.65852],
  ['BG', 'Bering', -44.08003, -54.23429, 0.33133],
  ['CA', 'Caribbean', 36.86449, -99.47775, 0.27394],
  ['CL', 'Caroline', -76.95682, 36.89800, 0.56482, '#'],
  ['CO', 'Cocos', 26.69361, -124.83619, 1.16025, '#'],
  ['CP', 'Capricorn', 41.48043, 26.09140, 0.60973, '#'],
  ['DA', 'Danakil', 21.52657, 36.42455, 2.49057],
  ['EA', 'Easter', 25.06223, 67.62431, 11.33140, '*'],
  ['EU', 'Eurasia', 55.46613, -99.87818, 0.25401],
  ['GP', 'Galapagos', 2.68568, 81.38306, 5.48174, '*'],
  ['GV', 'Gônave', 22.96568, -86.09625, 0.45957],
  ['IN', 'India', 51.00872, -6.26458, 0.50603],
  ['JF', 'Juan de Fuca', -38.16626, 60.50600, 0.98899, '#'],
  ['JZ', 'Juan Fernandez', 34.29523, 70.79877, 22.36850, '*'],
  ['LW', 'Lwandle', 52.96495, -61.96348, 0.25372, '#'],
  ['MA', 'Mariana', 10.77607, 142.74524, 2.17682],
  ['NA', 'North America', -1.39575, -86.22086, 0.20716],
  ['NB', 'North Bismarck', -30.38391, 135.25606, 1.22057],
  ['NI', 'Niuafo\'ou', -3.73560, -174.25488, 3.30543, '*'],
  ['NZ', 'Nazca', 48.82662, -103.92873, 0.59553],
  ['OK', 'Okhotsk', 26.84046, -94.36179, 0.19350],
  ['ON', 'Okinawa', 38.28545, 145.74663, 1.36452],
  ['PA', 'Pacific', -62.55280, 110.70031, 0.68129],
  ['PM', 'Panama', 16.16143, -84.69278, 1.37670],
  ['PR', 'Puerto Rico', 27.09674, -82.63611, 0.48440],
  ['PS', 'Philippine Sea', -47.86983, -27.91613, 0.89546],
  ['RI', 'Rivera', 20.14238, -107.27486, 4.49814, '#'],
  ['RO', 'Rovuma', 52.31187, -72.02418, 0.25065],
  ['SA', 'South America', -20.65750, -124.96844, 0.12308],
  ['SB', 'South Bismarck', 6.81396, -32.37181, 6.64864],
  ['SC', 'Scotia', 18.33135, -105.32989, 0.10899, '#'],
  ['SI', 'Sinai', 53.47689, -5.20934, 0.45812],
  ['SK', 'Sakishima', 27.15610, 128.68604, 7.15197],
  ['SL', 'Shetland', 65.39621, 133.99413, 1.70349],
  ['SO', 'Somalia', 47.31176, -97.19883, 0.32885],
  ['SS', 'Solomon Sea', -3.75485, 130.61333, 1.68773, '*'],
  ['ST', 'Satunam', 36.27953, 135.28316, 2.85065],
  ['SU', 'Sunda', 51.07929, -94.63186, 0.33318],
  ['SW', 'Sandwich', -30.91444, -35.42188, 1.36309, '#'],
  ['TO', 'Tonga', 26.32677, 4.35588, 8.83896],
  ['VI', 'Victoria', 44.31649, -105.33076, 0.31461],
  ['WL', 'Woodlark', -1.99894, 130.64130, 1.97304],
  ['YA', 'Yangtze', 64.79375, -114.81006, 0.31963],
];
export const PLATES = GSRM.map(([code, name, lat, lon, rate, mark = '']) => ({
  id: 'gsrm-' + code, code, name, lat, lon, rate, gsrm: true, ...PLATE_SOURCES[mark],
})).sort((a, b) => a.name.localeCompare(b.name));

// Frames that bundled data are given in, but not offered as display frames.
// "ws2020": the stable-Eurasia frame of Wang & Shen (2020): their Euler vector
// of Eurasia relative to ITRF2008, (-0.087, -0.514, 0.741) mas/yr, estimated
// from 10 sites in northern Europe and Siberia, as a
// pole (converted with NumPy; a unit test converts it back). ITRF2008 shares
// its rotation rate with ITRF2014. Fitting a rotation to the NGL MIDAS IGS20
// velocities at the stations both have gives nearly the same pole
// (tools/convert-wang-shen.py --fit).
export const DATA_FRAMES = [
  { id: 'ws2020', name: 'Eurasia (Wang & Shen 2020)', lat: 54.8727, lon: -99.6069, rate: 0.25167,
    cite: 'Wang & Shen (2020)', doi: '10.1029/2019JB018774' },
];

export function preset(id) {
  return PRESETS.find((p) => p.id === id) || PLATES.find((p) => p.id === id) ||
    DATA_FRAMES.find((p) => p.id === id) || null;
}

// ------------------------------------------------------------ small vector algebra

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.sqrt(dot(a, a));

/** Inverse of a symmetric 3x3 matrix (array of 9, row-major), or null if singular. */
export function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const scaleM = Math.max(...m.map(Math.abs));
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12 * scaleM ** 3) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

/** Unit position vector and local east, north unit vectors at a site. */
export function localFrame(lon, lat) {
  const lo = lon * D2R, la = lat * D2R;
  const cla = Math.cos(la), sla = Math.sin(la), clo = Math.cos(lo), slo = Math.sin(lo);
  return {
    r: [cla * clo, cla * slo, sla],
    e: [-slo, clo, 0],
    n: [-sla * clo, -sla * slo, cla],
  };
}

// ------------------------------------------------------------ poles and vectors

/** Euler pole (deg, deg, deg/Myr) to a rotation vector in rad/yr. */
export function poleToVector(lat, lon, rate) {
  const w = rate * D2R * MYR;
  const cl = Math.cos(lat * D2R);
  return [w * cl * Math.cos(lon * D2R), w * cl * Math.sin(lon * D2R), w * Math.sin(lat * D2R)];
}

/**
 * Rotation vector (rad/yr) to an Euler pole {lat, lon, rate}. With sign = -1
 * the pole is given as its antipode with a negative rate (the same rotation),
 * so a pole shown with a negative rate keeps that form as it changes.
 */
export function vectorToPole(w, sign = 1) {
  const m = norm(w);
  if (m === 0) return { lat: 0, lon: 0, rate: 0 };
  const d = sign < 0 ? scale(w, -1) : w;
  return {
    lat: Math.asin(Math.max(-1, Math.min(1, d[2] / m))) / D2R,
    lon: Math.atan2(d[1], d[0]) / D2R,
    rate: (sign < 0 ? -m : m) / D2R / MYR,
  };
}

/**
 * 1-sigma uncertainties of the Euler pole of w (rad/yr) given the covariance
 * of w (3x3, (rad/yr)^2): [sigma lat (deg), sigma lon (deg), sigma rate (deg/Myr)].
 */
export function poleSigmas(w, cov) {
  const [x, y, z] = w;
  const h2 = x * x + y * y, h = Math.sqrt(h2), m2 = h2 + z * z, m = Math.sqrt(m2);
  if (m === 0 || h === 0) return [NaN, NaN, NaN];
  const J = [
    [-x * z / (m2 * h), -y * z / (m2 * h), h / m2], // d lat / d w
    [-y / h2, x / h2, 0],                           // d lon / d w
    [x / m, y / m, z / m],                          // d rate / d w
  ];
  const s = J.map((j) => {
    let v = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) v += j[a] * cov[3 * a + b] * j[b];
    return Math.sqrt(Math.max(v, 0));
  });
  return [s[0] / D2R, s[1] / D2R, s[2] / D2R / MYR];
}

// ------------------------------------------------------------ velocities

/**
 * Per-site factors so that the (east, north) velocity of a rotation w
 * (rad/yr) is (w . a, w . b) in mm/yr: a = r x east, b = r x north, since
 * (w x r) . e = w . (r x e). Float64Array of 6*n: ax, ay, az, bx, by, bz per site.
 */
export function siteFactors(lon, lat) {
  const n = lon.length;
  const f = new Float64Array(6 * n);
  const k = R_EARTH * 1000; // m -> mm
  for (let i = 0; i < n; i++) {
    const { r, e, n: no } = localFrame(lon[i], lat[i]);
    const a = cross(r, e), b = cross(r, no);
    f.set([k * a[0], k * a[1], k * a[2], k * b[0], k * b[1], k * b[2]], 6 * i);
  }
  return f;
}

/**
 * Velocities in frame F: v_D - (wFrame - wData) x r.
 * data: {ve, vn} (mm/yr) in frame D; factors from siteFactors; out: {ve, vn} to fill.
 */
export function transform(data, factors, wData, wFrame, out) {
  const dx = wData[0] - wFrame[0], dy = wData[1] - wFrame[1], dz = wData[2] - wFrame[2];
  const n = data.ve.length;
  for (let i = 0; i < n; i++) {
    const j = 6 * i;
    out.ve[i] = data.ve[i] + dx * factors[j] + dy * factors[j + 1] + dz * factors[j + 2];
    out.vn[i] = data.vn[i] + dx * factors[j + 3] + dy * factors[j + 4] + dz * factors[j + 5];
  }
  return out;
}

/** Velocity (ve, vn mm/yr) of rotation w (rad/yr) at one site. */
export function rotationVelocity(w, lon, lat) {
  const f = siteFactors([lon], [lat]);
  return [w[0] * f[0] + w[1] * f[1] + w[2] * f[2], w[0] * f[3] + w[1] * f[4] + w[2] * f[5]];
}

// ------------------------------------------------------------ best-fitting frame

export const MIN_SIGMA = 1e-3; // mm/yr, floor on uncertainties used as weights

/**
 * The frame in which the chosen sites move least: the rotation W (rad/yr,
 * relative to the data frame) minimising sum |v_D - W x r|^2, weighted by the
 * inverse 2x2 covariance of each site (weighted = true) or not.
 *
 * d: {ve, vn, se, sn, rho}; factors from siteFactors; idx: site indices (>= 2).
 * Returns null if the sites do not determine a rotation (fewer than 2, or
 * degenerate), else {w, cov, chi2, dof, rms, n}: cov is the covariance of w
 * ((rad/yr)^2): formal (inverse normal matrix) when weighted, scaled by the
 * residual variance when not. rms: root mean square residual speed (mm/yr).
 * The frame's own vector relative to ITRF2014 is wData + w.
 */
export function fitRotation(d, factors, idx, weighted = true) {
  if (idx.length < 2) return null;
  const N = new Array(9).fill(0), h = [0, 0, 0];
  const weights = [];
  for (const i of idx) {
    const a = factors.subarray(6 * i, 6 * i + 3), b = factors.subarray(6 * i + 3, 6 * i + 6);
    let w11 = 1, w12 = 0, w22 = 1;
    if (weighted) {
      const se = Math.max(d.se[i], MIN_SIGMA), sn = Math.max(d.sn[i], MIN_SIGMA);
      const rho = Math.max(-0.999, Math.min(0.999, d.rho ? d.rho[i] : 0));
      const c11 = se * se, c22 = sn * sn, c12 = rho * se * sn, det = c11 * c22 - c12 * c12;
      w11 = c22 / det; w22 = c11 / det; w12 = -c12 / det;
    }
    weights.push([w11, w12, w22]);
    const ve = d.ve[i], vn = d.vn[i];
    for (let p = 0; p < 3; p++) {
      h[p] += a[p] * (w11 * ve + w12 * vn) + b[p] * (w12 * ve + w22 * vn);
      for (let q = 0; q < 3; q++) {
        N[3 * p + q] += w11 * a[p] * a[q] + w12 * (a[p] * b[q] + b[p] * a[q]) + w22 * b[p] * b[q];
      }
    }
  }
  const Ni = inv3(N);
  if (!Ni) return null;
  const w = [0, 1, 2].map((p) => Ni[3 * p] * h[0] + Ni[3 * p + 1] * h[1] + Ni[3 * p + 2] * h[2]);
  let chi2 = 0, ss = 0;
  idx.forEach((i, k) => {
    const j = 6 * i;
    const re = d.ve[i] - (w[0] * factors[j] + w[1] * factors[j + 1] + w[2] * factors[j + 2]);
    const rn = d.vn[i] - (w[0] * factors[j + 3] + w[1] * factors[j + 4] + w[2] * factors[j + 5]);
    const [w11, w12, w22] = weights[k];
    chi2 += w11 * re * re + 2 * w12 * re * rn + w22 * rn * rn;
    ss += re * re + rn * rn;
  });
  const dof = 2 * idx.length - 3;
  const cov = weighted ? Ni : Ni.map((x) => x * (dof > 0 ? ss / dof : NaN));
  return { w, cov, chi2, dof, rms: Math.sqrt(ss / idx.length), n: idx.length };
}

// ------------------------------------------------------------ holding one site fixed

/**
 * The line of frames that hold a site at rest: omega_F = p + t u (rad/yr, wrt
 * ITRF2014), u the site's unit position vector. ve, vn: the site's velocity
 * in the data frame (mm/yr); wData: the data frame's vector. The site moves
 * with W x r = v for W = (rhat x v) / R, plus any spin t about rhat.
 */
export function fixedLine(lon, lat, ve, vn, wData) {
  const { r, e, n } = localFrame(lon, lat);
  const v = add(scale(e, ve), scale(n, vn)); // mm/yr, horizontal
  const W = scale(cross(r, v), 1 / (R_EARTH * 1000));
  return { p: add(wData, W), u: r };
}

/** The point of the line nearest to w: {w, t}. */
export function projectOnLine(line, w) {
  const t = dot(sub(w, line.p), line.u);
  return { w: add(line.p, scale(line.u, t)), t };
}

/**
 * The frame on the line whose pole has lat, lon or rate (key) equal to value,
 * nearest to parameter tRef; sign is the sign the pole's rate is shown with
 * (it flips when the value can only be reached that way). Returns
 * {w, sign, t} or null if no frame on the line has that value.
 */
export function solveOnLine(line, key, value, sign, tRef) {
  const { p, u } = line;
  const at = (t) => add(p, scale(u, t));
  const nearest = (ts) => ts.reduce((best, t) => (best == null || Math.abs(t - tRef) < Math.abs(best - tRef) ? t : best), null);
  const roots = (A, B, C) => { // A t^2 + 2 B t + C = 0
    if (Math.abs(A) < 1e-12 * (Math.abs(B) + Math.abs(C) + 1e-300)) return Math.abs(B) > 0 ? [-C / (2 * B)] : [];
    const disc = B * B - A * C;
    if (disc < 0) return [];
    const s = Math.sqrt(disc);
    return [(-B + s) / A, (-B - s) / A];
  };
  if (key === 'rate') {
    const s = value < 0 ? -1 : value > 0 ? 1 : sign;
    const t = nearest(roots(1, dot(p, u), dot(p, p) - (value * D2R * MYR) ** 2));
    return t == null ? null : { w: at(t), sign: s, t };
  }
  if (key === 'lat') {
    const sl = Math.sin(value * D2R), S = sl * sl;
    const ts = roots(u[2] * u[2] - S, p[2] * u[2] - S * dot(p, u), p[2] * p[2] - S * dot(p, p));
    // the root must put the pole (sign * w) in the right hemisphere
    for (const s of [sign, -sign]) {
      const ok = ts.filter((t) => { const z = s * at(t)[2]; return Math.abs(sl) < 1e-12 || z * sl > 0; });
      const t = nearest(ok);
      if (t != null) return { w: at(t), sign: s, t };
    }
    return null;
  }
  if (key === 'lon') {
    const lo = value * D2R;
    const nrm = [-Math.sin(lo), Math.cos(lo), 0], mer = [Math.cos(lo), Math.sin(lo), 0];
    const un = dot(u, nrm);
    if (Math.abs(un) < 1e-12) return null;
    const t = -dot(p, nrm) / un;
    const w = at(t);
    return { w, sign: dot(w, mer) * sign < 0 ? -sign : sign, t };
  }
  return null;
}

// ------------------------------------------------------------ error ellipses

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
