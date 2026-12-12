// Unit tests: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRESETS, poleToVector, vectorToPole, siteFactors, transform, ellipse, rotationVelocity } from '../js/frames.js';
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
    transform({ ve: [+ve], vn: [+vn] }, siteFactors([+lon], [+lat]), [0, 0, 0], wI, [0, 0], out);
    worst = Math.max(worst, Math.abs(out.ve[0] - m.ve[i]), Math.abs(out.vn[0] - m.vn[i]));
    assert.equal(m.se[i], +se); assert.equal(m.sn[i], +sn);
  }
  assert.ok(worst < 6e-5, `max difference ${worst} mm/yr (file rounds to 1e-4)`);
});

test('frame changes match the NumPy reference (every preset pair)', () => {
  const all = parseVelocities(csv);
  const idx = fixture.sites;
  const d = { ve: idx.map((i) => all.ve[i]), vn: idx.map((i) => all.vn[i]) };
  const f = siteFactors(idx.map((i) => all.lon[i]), idx.map((i) => all.lat[i]));
  let worst = 0;
  for (const c of fixture.cases) {
    const pd = PRESETS.find((p) => p.id === c.data), pf = PRESETS.find((p) => p.id === c.frame);
    const out = { ve: new Float64Array(idx.length), vn: new Float64Array(idx.length) };
    transform(d, f, poleToVector(pd.lat, pd.lon, pd.rate), poleToVector(pf.lat, pf.lon, pf.rate), [0, 0], out);
    for (let i = 0; i < idx.length; i++) {
      worst = Math.max(worst, Math.abs(out.ve[i] - c.ve[i]), Math.abs(out.vn[i] - c.vn[i]));
    }
  }
  assert.ok(worst < 1e-9, `max difference ${worst} mm/yr`);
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

test('translation is subtracted', () => {
  const out = { ve: new Float64Array(1), vn: new Float64Array(1) };
  transform({ ve: [3], vn: [4] }, siteFactors([80], [20]), [0, 0, 0], [0, 0, 0], [1, 2], out);
  assert.deepEqual([out.ve[0], out.vn[0]], [2, 2]);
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

test('CSV export round-trips through the parser', () => {
  const d = parseVelocities(csv);
  const back = parseVelocities(toCSV(d, d, 'India'));
  assert.equal(back.n, d.n);
  assert.equal(back.site[100], d.site[100]);
  assert.ok(Math.abs(back.ve[100] - d.ve[100]) < 1e-4);
});
