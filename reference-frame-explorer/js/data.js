// Reading velocity tables: the bundled CSV and files the user uploads.
//
// Columns, in this order: site, lon, lat, ve, vn, se, sn [, rho]
// (velocities and 1-sigma uncertainties in mm/yr; rho optional east-north
// correlation). Separators: comma, semicolon, tab or spaces. Lines starting
// with # or % are comments; a first line that is not numeric is a header.
// If the header names a column "source" (any position after the 7th), its
// text is kept per site (the bundled default data says which paper each
// site comes from). A column "outlier" is kept the same way: empty for a
// good site, else why it is doubtful (tools/update-midas.py flags the global
// data); the app hides such sites unless asked to show them.
//
// A MIDAS velocity file of the Nevada Geodetic Laboratory (midas.IGS.txt and
// the like: 27 columns, the second a "MIDAS..." version label) is recognised
// and read by its own column layout, with the rules of tools/update-midas.py.

export function parseVelocities(text) {
  if (isMidas(text)) return parseMidas(text);
  const site = [], lon = [], lat = [], ve = [], vn = [], se = [], sn = [], rho = [], source = [], outlier = [];
  const bad = []; // {line, reason}
  let hasRho = false, sawData = false, header = null, srcCol = -1, outCol = -1;
  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw[0] === '#' || raw[0] === '%') continue;
    const parts = splitLine(raw);
    const nums = parts.slice(1, 8).map(Number);
    const numericCols = parts.length >= 7 && nums.slice(0, 6).every((x) => Number.isFinite(x)) &&
      parts.slice(1, 7).every((s) => s !== '');
    if (!numericCols) {
      if (!sawData && header === null) {
        header = raw;
        const cols = splitLine(raw);
        srcCol = cols.findIndex((h, k) => k >= 7 && /^source$/i.test(h));
        outCol = cols.findIndex((h, k) => k >= 7 && /^outlier$/i.test(h));
        continue;
      }
      bad.push({ line: i + 1, reason: parts.length < 7 ? `${parts.length} columns, need 7` : 'not a number' });
      continue;
    }
    const [x, y, e, n, s1, s2] = nums;
    if (y < -90 || y > 90) { bad.push({ line: i + 1, reason: 'latitude out of range' }); continue; }
    if (s1 < 0 || s2 < 0) { bad.push({ line: i + 1, reason: 'negative uncertainty' }); continue; }
    sawData = true;
    let r = 0;
    if (parts.length >= 8 && parts[7] !== '') {
      const v = Number(parts[7]);
      if (Number.isFinite(v) && v >= -1 && v <= 1) { r = v; hasRho = true; }
    }
    source.push(srcCol >= 0 ? parts[srcCol] || '' : '');
    outlier.push(outCol >= 0 ? parts[outCol] || '' : '');
    site.push(parts[0]); lon.push(x); lat.push(y); ve.push(e); vn.push(n); se.push(s1); sn.push(s2); rho.push(r);
  }
  unwrapLongitudes(lon);
  return {
    site, lon: Float64Array.from(lon), lat: Float64Array.from(lat),
    ve: Float64Array.from(ve), vn: Float64Array.from(vn),
    se: Float64Array.from(se), sn: Float64Array.from(sn), rho: Float64Array.from(rho),
    source, hasSource: source.some((x) => x), outlier, hasOutlier: outlier.some((x) => x),
    hasRho, header, bad, n: site.length,
  };
}

function splitLine(raw) {
  const f = raw.includes(',') ? raw.split(',') : raw.includes(';') ? raw.split(';') : raw.split(/\s+/);
  return f.map((s) => s.trim().replace(/^"(.*)"$/, '$1'));
}

/**
 * A key for a site that stays unique when two sites share a name, and when
 * two datasets have the same station (d.tag: the dataset of each site).
 */
export function siteKey(d, i) {
  return `${d.tag ? d.tag[i] + ':' : ''}${d.site[i]}@${d.lon[i].toFixed(4)},${d.lat[i].toFixed(4)}`;
}

/**
 * Put longitudes within 180 degrees of the circular mean of the dataset, so a
 * network that crosses the antimeridian (or uses 0-360) stays in one piece.
 */
export function unwrapLongitudes(lon) {
  if (!lon.length) return lon;
  let sx = 0, sy = 0;
  for (const x of lon) { sx += Math.cos(x * Math.PI / 180); sy += Math.sin(x * Math.PI / 180); }
  const mean = Math.atan2(sy, sx) * 180 / Math.PI;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < lon.length; i++) {
    let x = lon[i];
    while (x - mean > 180) x -= 360;
    while (x - mean < -180) x += 360;
    lon[i] = x;
    lo = Math.min(lo, x); hi = Math.max(hi, x);
  }
  // a network around the globe has no "one piece": keep the usual -180..180
  if (hi - lo > 300) for (let i = 0; i < lon.length; i++) lon[i] = wrap180(lon[i]);
  return lon;
}

const wrap180 = (x) => ((((x + 180) % 360) + 360) % 360) - 180;

// ------------------------------------------------------------ NGL MIDAS files

const MIDAS_MAX_SIGMA = 999; // mm/yr; MIDAS writes 9999.999 m/yr when it has no uncertainty

function isMidas(text) {
  const first = text.slice(0, 2000).split(/\r\n|\r|\n/).find((l) => l.trim() && !/^[#%]/.test(l.trim()));
  if (!first) return false;
  const f = first.trim().split(/\s+/);
  return f.length === 27 && /^MIDAS/i.test(f[1]);
}

/**
 * MIDAS columns (1-based): 1 site, 3-4 first and last epoch (decimal year),
 * 9-10 east and north velocity (m/yr), 12-13 their 1-sigma uncertainties
 * (m/yr), 25-26 latitude and longitude (deg; NGL gives longitudes in -360..0).
 */
function parseMidas(text) {
  const site = [], lon = [], lat = [], ve = [], vn = [], se = [], sn = [], source = [];
  const bad = [];
  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw[0] === '#' || raw[0] === '%') continue;
    const f = raw.split(/\s+/);
    if (f.length !== 27) { bad.push({ line: i + 1, reason: `${f.length} columns, need 27 (MIDAS)` }); continue; }
    const t0 = +f[2], t1 = +f[3], e = +f[8] * 1000, n = +f[9] * 1000, s1 = +f[11] * 1000, s2 = +f[12] * 1000;
    const y = +f[24], x = +f[25];
    if (![t0, t1, e, n, s1, s2, x, y].every(Number.isFinite)) { bad.push({ line: i + 1, reason: 'not a number' }); continue; }
    if (y < -90 || y > 90) { bad.push({ line: i + 1, reason: 'latitude out of range' }); continue; }
    if (s1 < 0 || s2 < 0) { bad.push({ line: i + 1, reason: 'negative uncertainty' }); continue; }
    if (s1 >= MIDAS_MAX_SIGMA || s2 >= MIDAS_MAX_SIGMA) { bad.push({ line: i + 1, reason: 'no uncertainty (9999.999)' }); continue; }
    site.push(f[0]); lon.push(wrap180(x)); lat.push(y);
    // x1000 in floating point leaves noise in the last bits: round to the published 0.001 mm/yr
    ve.push(Math.round(e * 1000) / 1000); vn.push(Math.round(n * 1000) / 1000);
    se.push(Math.round(s1 * 1000) / 1000); sn.push(Math.round(s2 * 1000) / 1000);
    source.push(`NGL MIDAS ${t0.toFixed(1)}–${t1.toFixed(1)}`);
  }
  unwrapLongitudes(lon);
  const N = site.length;
  return {
    site, lon: Float64Array.from(lon), lat: Float64Array.from(lat),
    ve: Float64Array.from(ve), vn: Float64Array.from(vn),
    se: Float64Array.from(se), sn: Float64Array.from(sn), rho: new Float64Array(N),
    source, hasSource: N > 0, outlier: new Array(N).fill(''), hasOutlier: false, hasRho: false, header: null, bad, n: N, format: 'midas',
  };
}

/** CSV text of the velocities as shown (current frame). */
export function toCSV(d, v, frameNote) {
  const fmt = (x) => (Math.round(x * 1e4) / 1e4).toString();
  const head = `# velocities in mm/yr relative to: ${frameNote}\n` +
    'site,lon,lat,ve_mm_yr,vn_mm_yr,se_mm_yr,sn_mm_yr' + (d.hasRho || d.hasSource || d.hasOutlier ? ',rho' : '') +
    (d.hasSource || d.hasOutlier ? ',source' : '') + (d.hasOutlier ? ',outlier' : '');
  const rows = [];
  for (let i = 0; i < d.n; i++) {
    rows.push([d.site[i], d.lon[i], d.lat[i], fmt(v.ve[i]), fmt(v.vn[i]), d.se[i], d.sn[i]]
      .concat(d.hasRho ? [d.rho[i]] : d.hasSource || d.hasOutlier ? [''] : [])
      .concat(d.hasSource || d.hasOutlier ? [d.hasSource ? d.source[i] : ''] : [])
      .concat(d.hasOutlier ? [d.outlier[i]] : []).join(','));
  }
  return head + '\n' + rows.join('\n') + '\n';
}
