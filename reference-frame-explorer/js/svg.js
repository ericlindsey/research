// Reference frame explorer: export the arrows on screen as an SVG drawn in a
// chosen map projection, with a graticule, for overlay on a map in a drawing
// program (Illustrator, Inkscape). No DOM here: buildSVG returns a string, so
// node tests can call it.

import { ellipse } from './frames.js';

// WGS84 ellipsoid
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), E = Math.sqrt(E2);
const RAD = Math.PI / 180;

export const PROJECTIONS = [
  { id: 'plate', label: 'Plate Carrée (lon/lat)' },
  { id: 'merc', label: 'Web Mercator' },
  { id: 'utm', label: 'UTM (zone of the view centre)' },
  { id: 'lcc', label: 'Lambert conformal conic' },
];

/** Longitude difference lon − lon0 put within ±180°. */
const dlon = (lon, lon0) => ((((lon - lon0) % 360) + 540) % 360) - 180;

/**
 * A projection for a view {west, east, south, north} (degrees; west may be
 * below −180 or east above 180 when the map is panned across the antimeridian).
 * Returns {id, name, proj (a PROJ string), epsg (or null), units, forward(lon, lat) -> [x, y]}
 * with y to the north. Plate Carrée's x, y are degrees; the others' metres.
 * Throws an Error with a message for the user when the projection does not suit the view.
 */
export function makeProjection(id, view) {
  const lon0 = (view.west + view.east) / 2, lat0 = (view.south + view.north) / 2;
  if (id === 'plate') {
    return { id, name: 'Plate Carrée (geographic WGS84, x = longitude, y = latitude)', epsg: 'EPSG:4326',
      proj: '+proj=longlat +datum=WGS84 +no_defs', units: 'degrees',
      forward: (lon, lat) => [lon, lat] };
  }
  if (id === 'merc') {
    // EPSG:3857, the projection of the web map itself (spherical Mercator on the WGS84 semi-major axis)
    return { id, name: 'Web Mercator (EPSG:3857)', epsg: 'EPSG:3857',
      proj: '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs',
      units: 'metres',
      forward: (lon, lat) => {
        const p = Math.max(-85.06, Math.min(85.06, lat)) * RAD;
        return [A * lon * RAD, A * Math.log(Math.tan(Math.PI / 4 + p / 2))];
      } };
  }
  if (id === 'utm') {
    const lonc = dlon(lon0, 0);
    const zone = Math.min(60, Math.floor((lonc + 180) / 6) + 1), south = lat0 < 0;
    const cm = zone * 6 - 183;
    const tm = transverseMercator(cm, 0.9996, 500000, south ? 10000000 : 0);
    return { id, name: `UTM zone ${zone}${south ? 'S' : 'N'} (WGS84)`, epsg: `EPSG:${south ? 327 : 326}${String(zone).padStart(2, '0')}`,
      proj: `+proj=utm +zone=${zone}${south ? ' +south' : ''} +datum=WGS84 +units=m +no_defs`, units: 'metres',
      forward: (lon, lat) => tm(dlon(lon, cm), lat), zone, south };
  }
  if (id === 'lcc') {
    // standard parallels at 1/6 and 5/6 of the view's latitude range
    const span = view.north - view.south;
    const r1 = (x) => Math.round(x * 10) / 10;
    let lat1 = r1(view.south + span / 6), lat2 = r1(view.north - span / 6);
    const c = r1(lat0), lonc = r1(dlon(lon0, 0));
    if (lat2 - lat1 < 0.2) lat1 = lat2 = c;
    const lc = lambertConic(lonc, c, lat1, lat2);
    if (!lc) throw new Error('A Lambert conic needs a view away from the equator: use Mercator here.');
    return { id, name: `Lambert conformal conic (WGS84; standard parallels ${lat1}° and ${lat2}°, origin ${c}°N ${lonc}°E)`,
      epsg: null, proj: `+proj=lcc +lat_1=${lat1} +lat_2=${lat2} +lat_0=${c} +lon_0=${lonc} +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs`,
      units: 'metres', forward: lc };
  }
  throw new Error(`unknown projection ${id}`);
}

/**
 * Ellipsoidal transverse Mercator by Krüger's series to n⁴ (Karney 2011, eq. 35),
 * accurate to well under a millimetre within a few degrees of the central meridian
 * and to centimetres 30° from it. Takes λ − λ0 (degrees) and latitude.
 */
function transverseMercator(cm, k0, x0, y0) {
  const n = F / (2 - F), n2 = n * n, n3 = n2 * n, n4 = n3 * n;
  const AA = (A / (1 + n)) * (1 + n2 / 4 + n4 / 64);
  const al = [n / 2 - (2 * n2) / 3 + (5 * n3) / 16 + (41 * n4) / 180,
    (13 * n2) / 48 - (3 * n3) / 5 + (557 * n4) / 1440,
    (61 * n3) / 240 - (103 * n4) / 140,
    (49561 * n4) / 161280];
  const c = (2 * Math.sqrt(n)) / (1 + n);
  return (dl, lat) => {
    const phi = lat * RAD, lam = dl * RAD, s = Math.sin(phi);
    const t = Math.sinh(Math.atanh(s) - c * Math.atanh(c * s));
    const xi = Math.atan2(t, Math.cos(lam)), eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
    let x = eta, y = xi;
    for (let j = 1; j <= 4; j++) {
      x += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
      y += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    }
    return [x0 + k0 * AA * x, y0 + k0 * AA * y];
  };
}

/** Ellipsoidal Lambert conformal conic, two standard parallels (Snyder 1987, eqs. 15-1 to 15-10); null if the cone is flat. */
function lambertConic(lon0, lat0, lat1, lat2) {
  const m = (p) => Math.cos(p) / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const t = (p) => Math.tan(Math.PI / 4 - p / 2) / Math.pow((1 - E * Math.sin(p)) / (1 + E * Math.sin(p)), E / 2);
  const p1 = lat1 * RAD, p2 = lat2 * RAD;
  const n = lat1 === lat2 ? Math.sin(p1) : (Math.log(m(p1)) - Math.log(m(p2))) / (Math.log(t(p1)) - Math.log(t(p2)));
  if (!(Math.abs(n) > 0.02)) return null;
  const FF = m(p1) / (n * Math.pow(t(p1), n)), rho0 = A * FF * Math.pow(t(lat0 * RAD), n);
  return (lon, lat) => {
    const p = Math.max(-89.9, Math.min(89.9, lat)) * RAD;
    const rho = A * FF * Math.pow(t(p), n), th = n * dlon(lon, lon0) * RAD;
    return [rho * Math.sin(th), rho0 - rho * Math.cos(th)];
  };
}

/** The graticule interval for a span of degrees: at most 7 lines. */
export function graticuleStep(span) {
  const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 45, 90];
  for (const s of steps) if (span / s <= 7) return s;
  return 90;
}

function degLabel(v, step, pos, neg) {
  const dec = step >= 1 ? 0 : step >= 0.1 ? (Number.isInteger(step * 10) ? 1 : 2) : 2;
  const r = +v.toFixed(dec);
  if (r === 0) return `0°`;
  return `${Math.abs(r).toFixed(dec)}°${r > 0 ? pos : neg}`;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f2 = (x) => (Math.round(x * 100) / 100).toString();

/** Unique XML ids made from names. */
function idMaker() {
  const used = new Set();
  return (name) => {
    let b = String(name).replace(/[^A-Za-z0-9_.-]+/g, '_');
    if (!/^[A-Za-z_]/.test(b)) b = '_' + b;
    let id = b, j = 2;
    while (used.has(id)) id = `${b}_${j++}`;
    used.add(id);
    return id;
  };
}

/**
 * Build the SVG.
 * o: {data, vel: {ve, vn}, visible (Uint8Array: sites drawn on screen),
 *     view: {west, east, south, north}, projection (an id of PROJECTIONS),
 *     width (pt, the map area's width), scale (pt per mm/yr), ellipses (bool), conf (σ multiplier),
 *     confLabel, siteNames, showOutliers, scaleValue (mm/yr of the scale arrow),
 *     frameLabel, title, date}
 * Sites drawn: visible and with the station inside the view (lon taken on the copy of the world nearest the view).
 * Returns {svg, count, proj, page: {width, height, left, top, k, xmin, ymax}} where a projected
 * point (x, y) lies at (left + (x − xmin)·k, top + (ymax − y)·k) on the page.
 */
export function buildSVG(o) {
  const d = o.data, v = o.vel, view = o.view;
  const proj = makeProjection(o.projection, view);
  const fwd = proj.forward;
  // the outline of the view, projected, gives the page's extent
  const N = 64, outline = [];
  for (let j = 0; j <= N; j++) outline.push([view.west + ((view.east - view.west) * j) / N, view.south]);
  for (let j = 0; j <= N; j++) outline.push([view.east, view.south + ((view.north - view.south) * j) / N]);
  for (let j = 0; j <= N; j++) outline.push([view.east - ((view.east - view.west) * j) / N, view.north]);
  for (let j = 0; j <= N; j++) outline.push([view.west, view.north - ((view.north - view.south) * j) / N]);
  const po = outline.map(([lo, la]) => fwd(lo, la));
  const xmin = Math.min(...po.map((p) => p[0])), xmax = Math.max(...po.map((p) => p[0]));
  const ymin = Math.min(...po.map((p) => p[1])), ymax = Math.max(...po.map((p) => p[1]));
  const k = o.width / (xmax - xmin);
  const left = 44, top = 16, right = 20, bottom = 52;
  const mapH = (ymax - ymin) * k;
  const W = left + o.width + right, H = top + mapH + bottom;
  const P = (lon, lat) => { const [x, y] = fwd(lon, lat); return [left + (x - xmin) * k, top + (ymax - y) * k]; };
  const line = (pts) => 'M' + pts.map(([x, y]) => `${f2(x)} ${f2(y)}`).join('L');
  const mkid = idMaker();

  // --- graticule
  const sx = graticuleStep(view.east - view.west), sy = graticuleStep(view.north - view.south);
  const grat = [], labels = [];
  const M = 48;
  for (let lo = Math.ceil(view.west / sx - 1e-9) * sx; lo <= view.east + 1e-9; lo += sx) {
    const pts = [];
    for (let j = 0; j <= M; j++) pts.push(P(lo, view.south + ((view.north - view.south) * j) / M));
    const lab = degLabel(dlon(lo, 0), sx, 'E', 'W');
    grat.push(`<path id="${mkid('meridian_' + lab)}" d="${line(pts)}"/>`);
    const [x, y] = pts[0];
    labels.push(`<text x="${f2(x)}" y="${f2(y + 13)}" text-anchor="middle">${lab}</text>`);
  }
  for (let la = Math.ceil(view.south / sy - 1e-9) * sy; la <= view.north + 1e-9; la += sy) {
    const pts = [];
    for (let j = 0; j <= M; j++) pts.push(P(view.west + ((view.east - view.west) * j) / M, la));
    const lab = degLabel(la, sy, 'N', 'S');
    grat.push(`<path id="${mkid('parallel_' + lab)}" d="${line(pts)}"/>`);
    const [x, y] = pts[0];
    labels.push(`<text x="${f2(x - 4)}" y="${f2(y + 3)}" text-anchor="end">${lab}</text>`);
  }
  const frame = `<path id="neatline" stroke="#333" stroke-width="0.8" d="${line(outline.map(([lo, la]) => P(lo, la)))}Z"/>`;

  // --- sites
  const lonc = (view.west + view.east) / 2;
  const ranges = d.ranges && d.ranges.length ? d.ranges : [{ start: 0, end: d.n, color: '#14161c', set: { key: 'data', label: 'data' } }];
  const s = o.scale, cf = o.conf || 1;
  const ellG = [], arrG = [], staG = [], nameG = [];
  let count = 0;
  for (const rg of ranges) {
    const key = mkid(rg.set ? rg.set.key : 'data');
    const ell = [], arr = [], sta = [], nam = [];
    for (let i = rg.start; i < rg.end; i++) {
      if (!o.visible[i]) continue;
      const lat = d.lat[i], lon = lonc + dlon(d.lon[i], lonc);
      if (lon < view.west || lon > view.east || lat < view.south || lat > view.north) continue;
      count++;
      const [x, y] = P(lon, lat);
      // unit vectors of east and north on the page (y down), by a finite difference
      const h = 1e-4, pe = P(lon + h, lat), pn = P(lon, Math.min(lat + h, 89.9999));
      let ex = pe[0] - x, ey = pe[1] - y, nx = pn[0] - x, ny = pn[1] - y;
      const le = Math.hypot(ex, ey), ln = Math.hypot(nx, ny);
      ex /= le; ey /= le; nx /= ln; ny /= ln;
      const dx = (v.ve[i] * ex + v.vn[i] * nx) * s, dy = (v.ve[i] * ey + v.vn[i] * ny) * s;
      const tx = x + dx, ty = y + dy, len = Math.hypot(dx, dy);
      const name = d.site[i], id = mkid(name);
      if (len >= 0.5) {
        const ux = dx / len, uy = dy / len, hl = Math.min(9, 0.45 * len), hw = hl * 0.42;
        const bx = tx - ux * hl * 0.8, by = ty - uy * hl * 0.8;
        arr.push(`<g id="${id}"><path fill="none" d="M${f2(x)} ${f2(y)}L${f2(bx)} ${f2(by)}"/>` +
          `<path stroke="none" d="M${f2(tx)} ${f2(ty)}L${f2(tx - ux * hl - uy * hw)} ${f2(ty - uy * hl + ux * hw)}` +
          `L${f2(tx - ux * hl + uy * hw)} ${f2(ty - uy * hl - ux * hw)}Z"/></g>`);
      }
      if (o.ellipses) {
        const [a, b, th] = ellipse(d.se[i], d.sn[i], d.rho ? d.rho[i] : 0);
        const ra = a * cf * s, rb = b * cf * s, c = Math.cos(th), sn = Math.sin(th), pts = [];
        for (let j = 0; j < 32; j++) {
          const t = (2 * Math.PI * j) / 32;
          const ee = ra * Math.cos(t) * c - rb * Math.sin(t) * sn, nn = ra * Math.cos(t) * sn + rb * Math.sin(t) * c;
          pts.push([tx + ee * ex + nn * nx, ty + ee * ey + nn * ny]);
        }
        ell.push(`<path id="${mkid('ell_' + name)}" d="${line(pts)}Z"/>`);
      }
      const out = o.showOutliers && d.outlier && d.outlier[i];
      sta.push(`<circle id="${mkid('sta_' + name)}" cx="${f2(x)}" cy="${f2(y)}" r="2.4"${out ? ' fill="#dc2626"' : ''}/>`);
      if (o.siteNames) {
        const l = v.ve[i] > 0;
        nam.push(`<text x="${f2(l ? x - 5 : x + 5)}" y="${f2(y + (v.vn[i] > 0 ? 10 : -4))}"${l ? ' text-anchor="end"' : ''}>${esc(name)}</text>`);
      }
    }
    const lab = esc(rg.set ? rg.set.label : 'data');
    if (ell.length) ellG.push(`<g id="ellipses_${key}" data-label="${lab}" fill="${rg.color}" fill-opacity="0.12" stroke="${rg.color}" stroke-opacity="0.8" stroke-width="0.6">\n${ell.join('\n')}\n</g>`);
    if (arr.length) arrG.push(`<g id="arrows_${key}" data-label="${lab}" stroke="${rg.color}" fill="${rg.color}" stroke-width="1.2" stroke-linecap="round">\n${arr.join('\n')}\n</g>`);
    if (sta.length) staG.push(`<g id="stations_${key}" data-label="${lab}" fill="#fff" stroke="${rg.color}" stroke-width="0.8">\n${sta.join('\n')}\n</g>`);
    if (nam.length) nameG.push(`<g id="names_${key}">\n${nam.join('\n')}\n</g>`);
  }

  // --- scale arrow and caption, below the map
  const sv = o.scaleValue, sl = sv * s, by0 = top + mapH + 30, bx0 = left + o.width - sl - 70;
  const hl = Math.min(9, 0.45 * sl);
  const scale = `<g id="scale"><path fill="none" stroke="#14161c" stroke-width="1.2" d="M${f2(bx0)} ${f2(by0)}L${f2(bx0 + sl - hl * 0.8)} ${f2(by0)}"/>` +
    `<path fill="#14161c" d="M${f2(bx0 + sl)} ${f2(by0)}L${f2(bx0 + sl - hl)} ${f2(by0 - hl * 0.42)}L${f2(bx0 + sl - hl)} ${f2(by0 + hl * 0.42)}Z"/>` +
    `<text x="${f2(bx0 + sl + 6)}" y="${f2(by0 + 3.5)}">${sv} mm/yr</text>` +
    `<text x="${f2(left)}" y="${f2(by0 + 3.5)}">${esc(o.frameLabel || '')}${o.ellipses ? ` · ellipses ${esc(o.confLabel || '')}` : ''} · ${esc(proj.name.replace(/ \(.*/, ''))}</text></g>`;

  const desc = [
    o.title || 'GNSS velocities',
    `Reference frame: ${o.frameLabel || ''}`,
    `Projection: ${proj.name}${proj.epsg ? ` = ${proj.epsg}` : ''}`,
    `PROJ: ${proj.proj}`,
    `View: ${view.west.toFixed(4)} to ${view.east.toFixed(4)} °E, ${view.south.toFixed(4)} to ${view.north.toFixed(4)} °N (the neatline)`,
    `Page: 1 pt = ${(1 / k).toPrecision(6)} ${proj.units}; projected (${xmin.toFixed(3)}, ${ymax.toFixed(3)}) is at (${left}, ${top}) pt, y down`,
    `Arrows: ${s.toPrecision(4)} pt per mm/yr, drawn in their true azimuth at each site (not to the map's distance scale)`,
    o.ellipses ? `Ellipses: ${o.confLabel}` : 'No error ellipses',
    `${count} sites. Made ${o.date || ''} with the Reference frame explorer.`,
  ];
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${f2(W)}pt" height="${f2(H)}pt" viewBox="0 0 ${f2(W)} ${f2(H)}">
<title>${esc(o.title || 'GNSS velocities')}</title>
<desc>${esc(desc.join('\n'))}</desc>
<g id="graticule" fill="none" stroke="#8a8f98" stroke-width="0.5">
${grat.join('\n')}
${frame}
</g>
<g id="graticule_labels" font-family="Helvetica, Arial, sans-serif" font-size="9" fill="#333">
${labels.join('\n')}
</g>
${ellG.length ? `<g id="ellipses">\n${ellG.join('\n')}\n</g>\n` : ''}<g id="arrows">
${arrG.join('\n')}
</g>
<g id="stations">
${staG.join('\n')}
</g>
${nameG.length ? `<g id="site_names" font-family="Helvetica, Arial, sans-serif" font-size="7" fill="#14161c">\n${nameG.join('\n')}\n</g>\n` : ''}<g font-family="Helvetica, Arial, sans-serif" font-size="9" fill="#14161c">
${scale}
</g>
</svg>
`;
  return { svg, count, proj, page: { width: W, height: H, left, top, k, xmin, ymax } };
}
