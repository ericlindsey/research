// Unit tests: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRESETS, PLATES, GSRM_LEFT_OUT, preset, poleToVector, vectorToPole, siteFactors, transform, ellipse, rotationVelocity, fitRotation,
  fixedLine, projectOnLine, solveOnLine, poleSigmas } from '../js/frames.js';
import { parseVelocities, unwrapLongitudes, toCSV, siteKey } from '../js/data.js';

const here = new URL('.', import.meta.url);
const fixture = JSON.parse(readFileSync(new URL('fixtures/frames.json', here)));
const csv = readFileSync(new URL('../data/panda-lindsey-2024.csv', here), 'utf8');

test('bundled CSV parses: 838 sites, no bad lines', () => {
  const d = parseVelocities(csv);
  assert.equal(d.n, 838);
  assert.equal(d.bad.length, 0);
  assert.equal(d.site[0], '901');
  assert.ok(d.site.includes('BDRI#'), 'a # inside a site name is not a comment');
  assert.equal(d.hasRho, false);
});

test('default data: Panda & Lindsey (2024) plus Lindsey et al. (2023), deduplicated', () => {
  const m = parseVelocities(readFileSync(new URL('../data/default-velocities.csv', here), 'utf8'));
  assert.equal(m.bad.length, 0);
  assert.equal(m.n, 918);
  assert.ok(m.hasSource && !m.hasRho);
  const nL = m.source.filter((x) => x === 'Lindsey et al. (2023)').length;
  assert.equal(nL, 111);
  assert.equal(m.n - nL, 838 - 31);
  // no Panda site left that duplicates a Lindsey site (same name within ~1 km)
  for (let i = 0; i < m.n; i++) {
    for (let j = i + 1; j < m.n; j++) {
      if (m.site[i] === m.site[j] && m.source[i] !== m.source[j]) {
        const far = Math.abs(m.lat[i] - m.lat[j]) + Math.abs(m.lon[i] - m.lon[j]) > 0.02;
        assert.ok(far, `duplicate ${m.site[i]}`);
      }
    }
  }
  // CHAU: two different places with one name, both kept
  assert.equal(m.site.filter((x) => x === 'CHAU').length, 2);
  // Lindsey rows: the published ITRF2014 values moved to India-fixed with the JS frames code
  const L = readFileSync(new URL('../data/lindsey-2023-itrf14.csv', here), 'utf8').trim().split('\n').slice(1)
    .map((ln) => ln.split(','));
  const india = PRESETS[0];
  const wI = poleToVector(india.lat, india.lon, india.rate);
  let worst = 0;
  for (const [lon, lat, ve, vn, , se, sn, , name] of L) {
    const i = m.site.findIndex((s, k) => s === name && m.source[k] === 'Lindsey et al. (2023)');
    assert.ok(i >= 0, name);
    const out = { ve: new Float64Array(1), vn: new Float64Array(1) };
    transform({ ve: [+ve], vn: [+vn] }, siteFactors([+lon], [+lat]), [0, 0, 0], wI, out);
    worst = Math.max(worst, Math.abs(out.ve[0] - m.ve[i]), Math.abs(out.vn[0] - m.vn[i]));
    assert.equal(m.se[i], +se); assert.equal(m.sn[i], +sn);
  }
  assert.ok(worst < 6e-5, `max difference ${worst} mm/yr (file rounds to 1e-4)`);
});

test('frame changes match the NumPy reference (every preset pair, every GSRM plate)', () => {
  const all = parseVelocities(csv);
  const idx = fixture.sites;
  const d = { ve: idx.map((i) => all.ve[i]), vn: idx.map((i) => all.vn[i]) };
  const f = siteFactors(idx.map((i) => all.lon[i]), idx.map((i) => all.lat[i]));
  let worst = 0;
  for (const c of fixture.cases) {
    const pd = preset(c.data), pf = preset(c.frame);
    const out = { ve: new Float64Array(idx.length), vn: new Float64Array(idx.length) };
    transform(d, f, poleToVector(pd.lat, pd.lon, pd.rate), poleToVector(pf.lat, pf.lon, pf.rate), out);
    for (let i = 0; i < idx.length; i++) {
      worst = Math.max(worst, Math.abs(out.ve[i] - c.ve[i]), Math.abs(out.vn[i] - c.vn[i]));
    }
  }
  assert.ok(worst < 1e-9, `max difference ${worst} mm/yr`);
  assert.equal(fixture.cases.filter((c) => c.frame.startsWith('gsrm-')).length, 49);
});

// ------------------------------------------------------------ GSRM v2.1 plates and NGL MIDAS data

test('GSRM plates are the poles of the GSRM file poles.IGS08, verbatim, but Burma', () => {
  const file = readFileSync(new URL('../data/gsrm-v2.1-poles-igs08.txt', here), 'utf8').trim().split('\n');
  assert.equal(PLATES.length, 49);
  assert.equal(file.length, 50);
  assert.deepEqual(GSRM_LEFT_OUT, ['BU']);
  assert.equal(preset('gsrm-BU'), null);
  for (const line of file) {
    const [lat, lon, rate, code] = line.trim().split(/\s+/);
    if (GSRM_LEFT_OUT.includes(code)) continue;
    const p = PLATES.find((q) => q.code === code);
    assert.ok(p, code);
    assert.deepEqual([p.lat, p.lon, p.rate], [+lat, +lon, +rate], code);
  }
  // the Sunda preset is the same pole, rounded
  const su = preset('gsrm-SU'), sunda = preset('sunda');
  assert.ok(Math.abs(su.lat - sunda.lat) < 1e-3 && Math.abs(su.lon - sunda.lon) < 1e-3 && Math.abs(su.rate - sunda.rate) < 1e-3);
});

test('plate frames reproduce NGL\'s own plate-fixed MIDAS velocities', () => {
  const ngl = JSON.parse(readFileSync(new URL('fixtures/ngl-plate-fixed.json', here)));
  const zero = poleToVector(0, 0, 0);
  let worst = 0;
  for (const c of ngl.cases) {
    const p = preset('gsrm-' + c.plate);
    const out = { ve: new Float64Array(1), vn: new Float64Array(1) };
    transform({ ve: [c.ve], vn: [c.vn] }, siteFactors([c.lon], [c.lat]), zero, poleToVector(p.lat, p.lon, p.rate), out);
    worst = Math.max(worst, Math.abs(out.ve[0] - c.ve_fixed), Math.abs(out.vn[0] - c.vn_fixed));
  }
  assert.ok(ngl.cases.length >= 90);
  // NGL rounds to 1e-6 m/yr = 0.001 mm/yr
  assert.ok(worst < 0.002, `max difference ${worst} mm/yr`);
});

const midasText = readFileSync(new URL('fixtures/midas-sample.txt', here), 'utf8');

test('MIDAS files: read like tools/update-midas.py converts them', () => {
  const m = parseVelocities(midasText);
  const c = parseVelocities(readFileSync(new URL('fixtures/midas-sample.csv', here), 'utf8'));
  assert.equal(m.format, 'midas');
  assert.equal(m.n, c.n);
  assert.equal(m.bad.length, 1);
  assert.match(m.bad[0].reason, /no uncertainty/);
  for (let i = 0; i < m.n; i++) {
    assert.equal(m.site[i], c.site[i]);
    assert.equal(m.source[i], c.source[i]);
    for (const k of ['ve', 'vn', 'se', 'sn']) assert.equal(m[k][i], c[k][i], `${k} ${m.site[i]}`);
    assert.ok(Math.abs(m.lon[i] - c.lon[i]) < 1e-5 && Math.abs(m.lat[i] - c.lat[i]) < 1e-5, m.site[i]);
    assert.ok(m.lon[i] >= -180 && m.lon[i] < 180);
  }
  // 00NA, Darwin: given at -229.156 E
  const i = m.site.indexOf('00NA');
  assert.ok(Math.abs(m.lon[i] - 130.84399) < 1e-5);
  assert.deepEqual([m.ve[i], m.vn[i], m.se[i], m.sn[i]], [36.184, 58.504, 0.234, 0.267]);
  assert.equal(m.source[i], 'NGL MIDAS 2008.2–2018.7');
});

test('global data: the bundled MIDAS copy loads, stable plates are at rest in their own frames', () => {
  const g = parseVelocities(readFileSync(new URL('../data/midas-igs20.csv', here), 'utf8'));
  assert.ok(g.n > 20000, `${g.n} sites`);
  assert.equal(g.bad.length, 0);
  assert.ok(g.hasSource);
  for (const x of g.lon) assert.ok(x >= -180 && x < 180);
  const f = siteFactors(g.lon, g.lat), zero = poleToVector(0, 0, 0);
  const out = { ve: new Float64Array(g.n), vn: new Float64Array(g.n) };
  for (const [site, plate] of [['ALGO', 'NA'], ['TIDB', 'AU'], ['WTZR', 'EU'], ['HRAO', 'AF'], ['IISC', 'IN'],
    ['KOKB', 'PA'], ['BRAZ', 'SA'], ['MCM4', 'AN']]) {
    const p = preset('gsrm-' + plate);
    transform(g, f, zero, poleToVector(p.lat, p.lon, p.rate), out);
    const i = g.site.indexOf(site);
    assert.ok(i >= 0, site);
    assert.ok(Math.hypot(out.ve[i], out.vn[i]) < 1.5, `${site} moves ${out.ve[i]}, ${out.vn[i]} mm/yr on ${plate}`);
  }
});

test('China: Wang & Shen (2020) as in the source file, tied to the global data by the ws2020 frame', () => {
  const raw = readFileSync(new URL('../data/wang-shen-2020.raw', here), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/));
  const c = parseVelocities(readFileSync(new URL('../data/china-wang-shen-2020.csv', here), 'utf8'));
  assert.equal(c.n, raw.length);
  assert.equal(c.bad.length, 0);
  for (let i = 0; i < c.n; i++) {
    const f = raw[i];
    assert.equal(c.site[i], f[12].replace(/_GPS$/, ''));
    assert.deepEqual([c.ve[i], c.vn[i], c.se[i], c.sn[i], c.rho[i]], [+f[2], +f[3], +f[6], +f[7], +f[8]], c.site[i]);
  }
  // shared stations (within 0.5 km, MIDAS series of 4+ years with sigma < 1): after the
  // frame change both datasets agree to within their scatter (RMS about 0.75 mm/yr)
  const g = parseVelocities(readFileSync(new URL('../data/midas-igs20.csv', here), 'utf8'));
  const ws = preset('ws2020');
  // the paper's Euler vector, (-0.087, -0.514, 0.741) mas/yr
  const mas = Math.PI / 180 / 3600e3;
  poleToVector(ws.lat, ws.lon, ws.rate).forEach((x, k) => assert.ok(Math.abs(x / mas - [-0.087, -0.514, 0.741][k]) < 2e-4, `ws2020 component ${k}: ${x / mas} mas/yr`));
  const cv = transform(c, siteFactors(c.lon, c.lat), poleToVector(ws.lat, ws.lon, ws.rate), [0, 0, 0],
    { ve: new Float64Array(c.n), vn: new Float64Array(c.n) });
  const longG = [];
  for (let j = 0; j < g.n; j++) {
    const [t0, t1] = g.source[j].split(' ').pop().split('–').map(Number);
    if (t1 - t0 >= 4 && Math.max(g.se[j], g.sn[j]) < 1) longG.push(j);
  }
  const de = [], dn = [];
  for (let i = 0; i < c.n; i++) {
    const cl = Math.cos(c.lat[i] * Math.PI / 180);
    for (const j of longG) {
      let dlon = g.lon[j] - c.lon[i];
      dlon -= 360 * Math.round(dlon / 360);
      if (111.2 * Math.hypot(dlon * cl, g.lat[j] - c.lat[i]) < 0.5) { de.push(g.ve[j] - cv.ve[i]); dn.push(g.vn[j] - cv.vn[i]); break; }
    }
  }
  const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  assert.ok(de.length > 120, `${de.length} shared stations`);
  assert.ok(Math.abs(median(de)) < 0.3 && Math.abs(median(dn)) < 0.3, `median difference ${median(de)}, ${median(dn)} mm/yr`);
  const absd = de.map((x, k) => Math.hypot(x, dn[k]));
  assert.ok(median(absd) < 0.8, `median |difference| ${median(absd)} mm/yr`);
});

test('IISC in ITRF2014 is about 42 E, 35 N mm/yr', () => {
  const d = parseVelocities(csv);
  const i = d.site.indexOf('IISC');
  const india = PRESETS[0];
  const [e, n] = rotationVelocity(poleToVector(india.lat, india.lon, india.rate), d.lon[i], d.lat[i]);
  assert.ok(Math.abs(d.ve[i] + e - 42.3) < 0.1 && Math.abs(d.vn[i] + n - 34.5) < 0.1, `${d.ve[i] + e}, ${d.vn[i] + n}`);
});

test('relative plate motions are as published', () => {
  const w = Object.fromEntries(PRESETS.map((p) => [p.id, poleToVector(p.lat, p.lon, p.rate)]));
  const rel = (a, b, lon, lat) => rotationVelocity(w[a].map((x, i) => x - w[b][i]), lon, lat);
  const az = ([e, n]) => (Math.atan2(e, n) * 180 / Math.PI + 360) % 360;
  // India-Sunda at the Bangladesh megathrust: ~37 mm/yr N11E (Panda et al. 2020)
  const is = rel('india', 'sunda', 90, 24);
  assert.ok(Math.abs(Math.hypot(...is) - 38) < 3 && az(is) < 15, `India-Sunda ${is}`);
  // Myanmar-Sunda across the Sagaing fault: ~20-23 mm/yr northward (Lindsey et al. 2023)
  const ms = rel('myanmar', 'sunda', 96, 19);
  assert.ok(Math.abs(ms[1] - 22) < 3 && Math.abs(ms[0]) < 5, `Myanmar-Sunda ${ms}`);
  // Sunda moves east in ITRF2014 (Singapore)
  assert.ok(rel('sunda', 'itrf14', 103.68, 1.35)[0] > 20);
});

const def = parseVelocities(readFileSync(new URL('../data/default-velocities.csv', here), 'utf8'));
const defF = siteFactors(def.lon, def.lat);
const wIndia = poleToVector(PRESETS[0].lat, PRESETS[0].lon, PRESETS[0].rate);
const velIn = (wFrame, i) => {
  const out = { ve: new Float64Array(1), vn: new Float64Array(1) };
  transform({ ve: [def.ve[i]], vn: [def.vn[i]] }, defF.subarray(6 * i, 6 * i + 6), wIndia, wFrame, out);
  return [out.ve[0], out.vn[0]];
};

test('box fit matches NumPy least squares (weighted and not)', () => {
  for (const c of fixture.fits) {
    const r = fitRotation(def, defF, c.idx, c.weighted);
    const scaleW = Math.hypot(...c.w);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(r.w[k] - c.w[k]) < 1e-9 * scaleW + 1e-20, `${c.box} w`);
    for (let k = 0; k < 9; k++) assert.ok(Math.abs(r.cov[k] - c.cov[k]) <= 1e-6 * Math.abs(c.cov[k]) + 1e-30, `${c.box} cov`);
    assert.ok(Math.abs(r.rms - c.rms) < 1e-9 && Math.abs(r.chi2 - c.chi2) < 1e-6 * c.chi2);
    const sig = poleSigmas(r.w, r.cov);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(sig[k] - c.sigmas[k]) < 1e-4 * c.sigmas[k], `${c.box} sigma ${k}`);
  }
  // peninsular India in the India frame: no rotation left to speak of
  const pi = fixture.fits.find((c) => c.box === 'peninsular-india' && c.weighted);
  assert.ok(vectorToPole(fitRotation(def, defF, pi.idx).w).rate < 0.01);
});

test('box fit recovers an exact rotation', () => {
  const idx = [10, 200, 500, 820, 900];
  const W = poleToVector(-12, 140, 0.71);
  const d = { ...def, ve: Float64Array.from(def.ve), vn: Float64Array.from(def.vn) };
  for (const i of idx) [d.ve[i], d.vn[i]] = rotationVelocity(W, def.lon[i], def.lat[i]);
  for (const weighted of [true, false]) {
    const r = fitRotation(d, defF, idx, weighted);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(r.w[k] - W[k]) < 1e-12 * Math.hypot(...W));
    assert.ok(r.rms < 1e-9);
  }
  assert.equal(fitRotation(def, defF, [3]), null);
});

test('holding a site fixed: every frame on the line keeps it at rest; sliders solve on the line', () => {
  for (const name of ['IISC', 'LHAZ', 'SATG']) {
    const i = def.site.indexOf(name);
    const line = fixedLine(def.lon[i], def.lat[i], def.ve[i], def.vn[i], wIndia);
    for (const t of [-1e-8, 0, 3e-9, 2e-8]) {
      const v = velIn(line.p.map((x, k) => x + t * line.u[k]), i);
      assert.ok(Math.hypot(...v) < 1e-9, `${name} t=${t}: ${v}`);
    }
    // project a preset onto the line, then move each slider
    const start = projectOnLine(line, poleToVector(51.079, -94.632, 0.333));
    for (const [key, value] of [['lat', 30], ['lon', -60], ['rate', 0.9], ['lat', -20], ['rate', -0.7]]) {
      const sol = solveOnLine(line, key, value, 1, start.t);
      assert.ok(sol, `${name} ${key}=${value}`);
      const pole = vectorToPole(sol.w, sol.sign);
      const got = key === 'lon' ? ((pole.lon - value + 540) % 360) - 180 : pole[key] - value;
      assert.ok(Math.abs(got) < 1e-9, `${name} ${key}: ${pole[key]} vs ${value}`);
      assert.ok(Math.hypot(...velIn(sol.w, i)) < 1e-9, `${name} still fixed after ${key}`);
    }
    // a rate smaller than the line's distance from the origin cannot hold the site
    const dmin = Math.hypot(...projectOnLine(line, [0, 0, 0]).w);
    const tiny = vectorToPole([dmin * 0.5, 0, 0]).rate;
    assert.equal(solveOnLine(line, 'rate', tiny, 1, 0), null);
  }
});

test('pole <-> vector round trip', () => {
  for (const p of PRESETS.filter((p) => p.rate > 0)) {
    const q = vectorToPole(poleToVector(p.lat, p.lon, p.rate));
    assert.ok(Math.abs(q.lat - p.lat) < 1e-9 && Math.abs(q.lon - p.lon) < 1e-9 && Math.abs(q.rate - p.rate) < 1e-12);
  }
});

test('error ellipses match the eigen-decomposition', () => {
  for (const c of fixture.ellipses) {
    const [a, b, th] = ellipse(...c.in);
    assert.ok(Math.abs(a - c.a) < 1e-12 && Math.abs(b - c.b) < 1e-9, JSON.stringify([a, b, c]));
    // axis direction is defined modulo pi
    const dth = Math.abs(Math.sin(th - c.theta));
    if (c.a - c.b > 1e-9) assert.ok(dth < 1e-9, `theta ${th} vs ${c.theta}`);
  }
});

test('uploads: whitespace, header, comments, rho, bad lines, 0-360 longitudes', () => {
  const d = parseVelocities([
    '# my network', 'name lon lat ve vn se sn rho',
    'AAA 179.5 -17 10 20 1 2 0.3',
    'BBB 181.0 -16 11 21 1 2 -0.2',
    'CCC -179.0 -15 12 22 1 2',
    'DDD 180 x 1 1 1 1', 'EEE 1 2 3',
  ].join('\n'));
  assert.equal(d.n, 3);
  assert.equal(d.header, 'name lon lat ve vn se sn rho');
  assert.equal(d.hasRho, true);
  const lo = Array.from(d.lon);
  assert.ok(Math.max(...lo) - Math.min(...lo) === 1.5, `contiguous across 180: ${lo}`);
  assert.deepEqual(d.bad.map((b) => b.line), [6, 7]);
  const c = parseVelocities('a;1;2;3;4;5;6\nb;1;2;3;4;5;6');
  assert.equal(c.n, 2);
});

test('unwrap keeps an ordinary network unchanged', () => {
  assert.deepEqual(unwrapLongitudes([70, 90, 100]), [70, 90, 100]);
  assert.deepEqual(unwrapLongitudes([-10, 350, 10]), [-10, -10, 10]);
  // a network around the globe stays in -180..180
  assert.deepEqual(unwrapLongitudes([-180, -135, -90, -45, 0, 45, 90, 135, 520]), [-180, -135, -90, -45, 0, 45, 90, 135, 160]);
});

test('site keys carry the dataset when sites are combined', () => {
  const d = { site: ['LHAS', 'LHAS'], lon: [91.104, 91.104], lat: [29.657, 29.657], tag: ['global', 'china'] };
  assert.notEqual(siteKey(d, 0), siteKey(d, 1));
  assert.equal(siteKey(d, 1), 'china:LHAS@91.1040,29.6570');
});

test('source column and site keys', () => {
  const d = parseVelocities('site,lon,lat,ve,vn,se,sn,rho,source\nA,1,2,3,4,0.5,0.5,,Paper One (2020)\nA,5,6,3,4,0.5,0.5,0.2,Two\n');
  assert.deepEqual(d.source, ['Paper One (2020)', 'Two']);
  assert.equal(d.hasRho, true);
  assert.notEqual(siteKey(d, 0), siteKey(d, 1));
  const back = parseVelocities(toCSV(d, d, 'x'));
  assert.deepEqual(back.source, d.source);
  assert.equal(parseVelocities('a 1 2 3 4 5 6').hasSource, false);
});

test('outlier column: read, and written back by the CSV export', () => {
  const d = parseVelocities('site,lon,lat,ve,vn,se,sn,rho,source,outlier\nA,1,2,3,4,0.5,0.5,,P,\nB,5,6,3,4,0.5,0.5,,P,speed 900 mm/yr\n');
  assert.deepEqual(d.outlier, ['', 'speed 900 mm/yr']);
  assert.equal(d.hasOutlier, true);
  const back = parseVelocities(toCSV(d, d, 'x'));
  assert.deepEqual(back.outlier, d.outlier);
  assert.deepEqual(back.source, d.source);
  const plain = parseVelocities('a 1 2 3 4 5 6');
  assert.equal(plain.hasOutlier, false);
  assert.deepEqual(plain.outlier, ['']);
});

test('global data: outliers flagged by tools/update-midas.py agree with an independent brute-force check', () => {
  const g = parseVelocities(readFileSync(new URL('../data/midas-igs20.csv', here), 'utf8'));
  // the rules of update-midas.py (see its docstring)
  const MAX_SPEED = 250, RADIUS = 100, NMAX = 10, NMIN = 3, FLOOR = 20, K = 4, R = 6371;
  const n = g.n, rad = Math.PI / 180;
  const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = g.lat[i] * rad, o = g.lon[i] * rad;
    X[i] = Math.cos(a) * Math.cos(o); Y[i] = Math.cos(a) * Math.sin(o); Z[i] = Math.sin(a);
  }
  const speed = (i) => Math.hypot(g.ve[i], g.vn[i]);
  const median = (xs) => { const s = [...xs].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const flagged = (i) => {
    if (speed(i) > MAX_SPEED) return true;
    const cmin = Math.cos(RADIUS / R), near = [];
    for (let j = 0; j < n; j++) {
      if (j === i || speed(j) > MAX_SPEED) continue;
      const c = X[i] * X[j] + Y[i] * Y[j] + Z[i] * Z[j];
      if (c >= cmin) near.push([c, j]);
    }
    near.sort((p, q) => q[0] - p[0] || p[1] - q[1]);
    const nb = near.slice(0, NMAX).map((x) => x[1]);
    if (nb.length < NMIN) return false;
    const me = median(nb.map((j) => g.ve[j])), mn = median(nb.map((j) => g.vn[j]));
    const s = median(nb.map((j) => Math.hypot(g.ve[j] - me, g.vn[j] - mn)));
    return Math.hypot(g.ve[i] - me, g.vn[i] - mn) > Math.max(FLOOR, K * s);
  };
  const out = [...g.outlier.keys()].filter((i) => g.outlier[i]);
  assert.ok(out.length > 50 && out.length < 0.03 * n, `${out.length} flagged`);
  for (let i = 0; i < n; i++) if (speed(i) > MAX_SPEED) assert.match(g.outlier[i], /^speed/, g.site[i]);
  // every flagged site, and every 40th site, checked against the brute-force rule
  const check = new Set(out);
  for (let i = 0; i < n; i += 40) check.add(i);
  for (const i of check) assert.equal(flagged(i), !!g.outlier[i], `${g.site[i]}: "${g.outlier[i]}"`);
  for (const s of ['ALGO', 'TIDB', 'WTZR', 'IISC', 'KOKB', 'LHAS']) assert.equal(g.outlier[g.site.indexOf(s)], '', s);
});

test('CSV export round-trips through the parser', () => {
  const d = parseVelocities(csv);
  const back = parseVelocities(toCSV(d, d, 'India'));
  assert.equal(back.n, d.n);
  assert.equal(back.site[100], d.site[100]);
  assert.ok(Math.abs(back.ve[100] - d.ve[100]) < 1e-4);
});

test('point in polygon (drawn selection shapes)', async () => {
  globalThis.L = { Renderer: { extend: (o) => o } }; // layers.js extends Leaflet at import
  const { pointInPolygon } = await import('../js/layers.js');
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.ok(pointInPolygon(5, 5, sq));
  assert.ok(!pointInPolygon(15, 5, sq));
  const c = [[0, 0], [10, 0], [10, 10], [5, 3], [0, 10]]; // concave: notch at the top
  assert.ok(pointInPolygon(2, 2, c));
  assert.ok(!pointInPolygon(5, 8, c));
  assert.ok(pointInPolygon(9, 8, c));
});

// ---------------------------------------------------------------- SVG export
import { makeProjection, buildSVG, graticuleStep } from '../js/svg.js';

const projFix = JSON.parse(readFileSync(new URL('fixtures/projections.json', here)));

test('SVG projections match PROJ (pyproj fixture): coordinates to 1 mm, grid convergence to 1e-4°', () => {
  for (const [name, v] of Object.entries(projFix)) {
    for (const [pid, f] of Object.entries(v.proj)) {
      const p = makeProjection(pid, v.view);
      assert.equal(p.proj, f.proj, `${name} ${pid}: PROJ string`);
      for (let j = 0; j < v.lon.length; j++) {
        const [x, y] = p.forward(v.lon[j], v.lat[j]);
        // Web Mercator stays continuous east of 180° (PROJ wraps it): compare modulo the world's width
        const wrap = pid === 'merc' ? 2 * Math.PI * 6378137 * Math.round((x - f.x[j]) / (2 * Math.PI * 6378137)) : 0;
        assert.ok(Math.abs(x - wrap - f.x[j]) < 1e-3 && Math.abs(y - f.y[j]) < 1e-3,
          `${name} ${pid} at ${v.lon[j]},${v.lat[j]}: ${x},${y} vs ${f.x[j]},${f.y[j]}`);
        // direction of true north on the grid, clockwise from grid north = −(PROJ's meridian convergence)
        const h = 1e-5, q = p.forward(v.lon[j], v.lat[j] + h);
        const az = (Math.atan2(q[0] - x, q[1] - y) * 180) / Math.PI;
        assert.ok(Math.abs(az + f.convergence[j]) < 1e-4, `${name} ${pid} convergence ${az} vs ${f.convergence[j]}`);
      }
    }
  }
  // Plate Carrée is lon/lat itself; a Lambert conic centred on the equator is refused
  assert.deepEqual(makeProjection('plate', { west: 0, east: 10, south: 0, north: 10 }).forward(5, 6), [5, 6]);
  assert.throws(() => makeProjection('lcc', { west: 0, east: 10, south: -10, north: 10 }), /equator/);
});

test('graticule step: at most 7 lines, round values', () => {
  assert.equal(graticuleStep(14), 2);
  assert.equal(graticuleStep(20), 5);
  assert.equal(graticuleStep(3), 0.5);
  assert.equal(graticuleStep(360), 90);
});

test('SVG export: sites in the view, at their projected place, arrows in true azimuth', () => {
  const data = { n: 4, site: ['AAA', 'BBB', 'AAA', '1CC'], lon: [95, 100, 120, -170], lat: [20, 25, 20, -15],
    se: [1, 1, 1, 1], sn: [2, 1, 1, 1], rho: [0, 0, 0, 0], outlier: null,
    ranges: [{ start: 0, end: 4, color: '#123456', set: { key: 'default', label: 'Test <set>' } }] };
  const vel = { ve: [10, 0, 5, 3], vn: [0, 20, 5, 4] };
  const visible = new Uint8Array([1, 1, 1, 1]);
  const base = { data, vel, visible, width: 600, scale: 2, conf: 1, confLabel: '1σ', ellipses: true, scaleValue: 20,
    frameLabel: 'Sunda fixed', title: 'GNSS velocities', date: '2026-12-16' };
  // the view: 88–102 E, 10–30 N, and 170–200 E for the copy across the antimeridian
  const r = buildSVG({ ...base, view: { west: 88, east: 102, south: 10, north: 30 }, projection: 'utm' });
  assert.equal(r.count, 2, 'only the two sites in view');
  assert.match(r.svg, /<g id="graticule"/);
  assert.match(r.svg, /<g id="arrows_default" data-label="Test &lt;set&gt;"/);
  assert.match(r.svg, /<g id="ellipses"/);
  assert.match(r.svg, /PROJ: \+proj=utm \+zone=46 /);
  // station of AAA where the fixture-checked projection puts it
  const pr = makeProjection('utm', { west: 88, east: 102, south: 10, north: 30 }), pg = r.page;
  const [x, y] = pr.forward(95, 20);
  const cx = pg.left + (x - pg.xmin) * pg.k, cy = pg.top + (pg.ymax - y) * pg.k;
  const m = r.svg.match(/<circle id="sta_AAA" cx="([\d.]+)" cy="([\d.]+)"/);
  assert.ok(Math.abs(+m[1] - cx) < 0.01 && Math.abs(+m[2] - cy) < 0.01, `AAA at ${m[1]},${m[2]} vs ${cx},${cy}`);
  // BBB moves 20 mm/yr north: its arrow tip is 40 pt away, along true north (grid north turned by −convergence)
  const g = r.svg.match(/<g id="BBB"><path fill="none" d="M([\d.]+) ([\d.]+)L[^"]*"\/><path stroke="none" d="M([\d.]+) ([\d.]+)L/);
  const dx = +g[3] - +g[1], dy = +g[4] - +g[2];
  assert.ok(Math.abs(Math.hypot(dx, dy) - 40) < 0.02, `arrow length ${Math.hypot(dx, dy)}`);
  const q = pr.forward(100, 25.0001), p0 = pr.forward(100, 25);
  const north = Math.atan2(q[0] - p0[0], q[1] - p0[1]);
  assert.ok(Math.abs(Math.atan2(dx, -dy) - north) < 1e-3, 'arrow along true north');
  // Plate Carrée across the antimeridian: the site at −170 is drawn at 190 E; ids are unique and valid
  const r2 = buildSVG({ ...base, view: { west: 170, east: 200, south: -30, north: 0 }, projection: 'plate' });
  assert.equal(r2.count, 1);
  assert.match(r2.svg, /<g id="_1CC">/);
  assert.match(r2.svg, />170°W</, 'labels wrap to ±180');
  const r3 = buildSVG({ ...base, view: { west: 80, east: 130, south: 0, north: 40 }, projection: 'merc' });
  assert.equal(r3.count, 3);
  assert.match(r3.svg, /<g id="AAA">.*\n<g id="BBB">.*\n<g id="AAA_2">/, 'a repeated name gets a unique id');
});
