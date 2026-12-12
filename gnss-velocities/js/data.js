// Reading velocity tables: the bundled CSV and files the user uploads.
//
// Columns, in this order: site, lon, lat, ve, vn, se, sn [, rho]
// (velocities and 1-sigma uncertainties in mm/yr; rho optional east-north
// correlation). Separators: comma, semicolon, tab or spaces. Lines starting
// with # or % are comments; a first line that is not numeric is a header.
// If the header names a column "source" (any position after the 7th), its
// text is kept per site (the bundled default data says which paper each
// site comes from).

export function parseVelocities(text) {
  const site = [], lon = [], lat = [], ve = [], vn = [], se = [], sn = [], rho = [], source = [];
  const bad = []; // {line, reason}
  let hasRho = false, sawData = false, header = null, srcCol = -1;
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
        srcCol = splitLine(raw).findIndex((h, k) => k >= 7 && /^source$/i.test(h));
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
    site.push(parts[0]); lon.push(x); lat.push(y); ve.push(e); vn.push(n); se.push(s1); sn.push(s2); rho.push(r);
  }
  unwrapLongitudes(lon);
  return {
    site, lon: Float64Array.from(lon), lat: Float64Array.from(lat),
    ve: Float64Array.from(ve), vn: Float64Array.from(vn),
    se: Float64Array.from(se), sn: Float64Array.from(sn), rho: Float64Array.from(rho),
    source, hasSource: source.some((x) => x), hasRho, header, bad, n: site.length,
  };
}

function splitLine(raw) {
  const f = raw.includes(',') ? raw.split(',') : raw.includes(';') ? raw.split(';') : raw.split(/\s+/);
  return f.map((s) => s.trim().replace(/^"(.*)"$/, '$1'));
}

/** A key for a site that stays unique when two sites share a name. */
export function siteKey(d, i) {
  return `${d.site[i]}@${d.lon[i].toFixed(4)},${d.lat[i].toFixed(4)}`;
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
  for (let i = 0; i < lon.length; i++) {
    let x = lon[i];
    while (x - mean > 180) x -= 360;
    while (x - mean < -180) x += 360;
    lon[i] = x;
  }
  return lon;
}

/** CSV text of the velocities as shown (current frame). */
export function toCSV(d, v, frameNote) {
  const fmt = (x) => (Math.round(x * 1e4) / 1e4).toString();
  const head = `# velocities in mm/yr relative to: ${frameNote}\n` +
    'site,lon,lat,ve_mm_yr,vn_mm_yr,se_mm_yr,sn_mm_yr' + (d.hasRho || d.hasSource ? ',rho' : '') +
    (d.hasSource ? ',source' : '');
  const rows = [];
  for (let i = 0; i < d.n; i++) {
    rows.push([d.site[i], d.lon[i], d.lat[i], fmt(v.ve[i]), fmt(v.vn[i]), d.se[i], d.sn[i]]
      .concat(d.hasRho ? [d.rho[i]] : d.hasSource ? [''] : [])
      .concat(d.hasSource ? [d.source[i]] : []).join(','));
  }
  return head + '\n' + rows.join('\n') + '\n';
}
