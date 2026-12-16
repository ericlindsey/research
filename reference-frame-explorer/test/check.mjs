// Browser check: node test/check.mjs [outdir]
// Serves this folder, opens it in headless Chromium at desktop and phone
// sizes, fails on console errors, exercises frames, fixing a site, upload and
// download, and saves screenshots to outdir (default: test/out, git-ignored).
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const root = new URL('..', import.meta.url).pathname;
const out = process.argv[2] || join(root, 'test', 'out');
await mkdir(out, { recursive: true });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.csv': 'text/csv', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '');
  try {
    const body = await readFile(join(root, p.endsWith('/') || p === '' ? p + 'index.html' : p));
    res.writeHead(200, { 'content-type': types[extname(p) || '.html'] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const url = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch();
const errors = [];
async function open(contextOpts) {
  const ctx = await browser.newContext(contextOpts);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => window.__app?.draw.data?.n > 0);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(800);
  return { ctx, page };
}
const vel = (page, site) => page.evaluate((s) => {
  const g = window.__app, i = g.draw.data.site.indexOf(s);
  return [g.draw.vel.ve[i], g.draw.vel.vn[i]];
}, site);

// ---- desktop
{
  const { ctx, page } = await open({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  assert.equal(await page.evaluate(() => window.__app.draw.data.n), 918);
  const tiles = await page.locator('.hillshade canvas').count();
  assert.ok(tiles > 0, 'hillshade tiles drawn');
  // India frame: the data as given
  let [e, n] = await vel(page, 'IISC');
  assert.ok(Math.abs(e - 0.290114) < 1e-9 && Math.abs(n + 0.574801) < 1e-9, `IISC India ${e},${n}`);
  await page.screenshot({ path: join(out, 'desktop-india.png') });
  await page.getByRole('button', { name: 'ITRF2014' }).click();
  [e, n] = await vel(page, 'IISC');
  assert.ok(Math.abs(e - 42.32) < 0.01 && Math.abs(n - 34.54) < 0.01, `IISC ITRF ${e},${n}`);
  await page.getByRole('button', { name: 'Sunda' }).click();
  await page.screenshot({ path: join(out, 'desktop-sunda.png') });
  // tap a site, fix the frame on it
  await page.getByRole('button', { name: 'Myanmar' }).click();
  const pt = await page.evaluate(() => {
    const g = window.__app, i = g.draw.data.site.indexOf('HYDE');
    g.map.setView([g.draw.data.lat[i], g.draw.data.lon[i]], 6, { animate: false });
    const p = g.map.latLngToContainerPoint([g.draw.data.lat[i], g.draw.data.lon[i]]);
    return [p.x, p.y];
  });
  await page.waitForTimeout(400);
  await page.mouse.click(pt[0], pt[1]);
  await page.locator('.pop').waitFor();
  assert.equal(await page.locator('.pop .site').textContent(), 'HYDE');
  assert.equal((await page.locator('.pop .src').textContent()).trim(), 'India, Himalaya, Myanmar: Panda & Lindsey (2024)');
  await page.locator('.pop .hold').click();
  const atRest = async (msg) => {
    const [x, y] = await vel(page, 'HYDE');
    assert.ok(Math.hypot(x, y) < 1e-9, `${msg}: HYDE moves ${x}, ${y}`);
  };
  await atRest('held fixed');
  assert.match(await page.locator('#framenote').textContent(), /holding HYDE fixed/);
  // each pole slider: it takes the value, the other two follow, the site stays at rest
  const pole = () => page.evaluate(() => ({ ...window.__app.settings.pole }));
  for (const [key, value] of [['lat', '20'], ['lon', '100'], ['rate', '0.6']]) {
    const before = await pole();
    await page.locator(`#r-${key}`).fill(value);
    const after = await pole();
    assert.ok(Math.abs(after[key] - +value) < 1e-6, `${key} = ${after[key]}`);
    const others = ['lat', 'lon', 'rate'].filter((k) => k !== key);
    assert.ok(others.some((k) => Math.abs(after[k] - before[k]) > 1e-6), `${key}: others follow`);
    await atRest(`after ${key}`);
  }
  assert.equal(await page.evaluate(() => window.__app.settings.frame), 'custom');
  await page.screenshot({ path: join(out, 'desktop-fixed.png') });
  // two sites named CHAU: fixing the Myanmar one must not fix the other
  const chau = await page.evaluate(() => {
    const g = window.__app, d = g.draw.data;
    const idx = d.site.map((s, i) => (s === 'CHAU' ? i : -1)).filter((i) => i >= 0);
    const my = idx.find((i) => d.source[i].startsWith('Lindsey'));
    g.settings.fixSite = `CHAU@${d.lon[my].toFixed(4)},${d.lat[my].toFixed(4)}`;
    g.update();
    return idx.map((i) => Math.hypot(g.draw.vel.ve[i], g.draw.vel.vn[i]) < 1e-9);
  });
  assert.deepEqual(chau.sort(), [false, true]);
  await page.locator('#clearfix').click();
  await page.getByRole('button', { name: 'Sunda' }).click();
  await page.evaluate(() => window.__app.map.setView([20.5, 95.5], 6, { animate: false }));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, 'desktop-myanmar-sunda.png') });
  // fit a frame to the sites in a box (east of the Sagaing fault, on Sunda)
  const corners = await page.evaluate(() => {
    const m = window.__app.map;
    return [m.latLngToContainerPoint([21.5, 96.2]), m.latLngToContainerPoint([16.0, 98.0])].map((p) => [p.x, p.y]);
  });
  const boxRms = () => page.evaluate(() => {
    const g = window.__app, d = g.draw.data;
    const idx = [];
    for (let i = 0; i < d.n; i++) if (d.lon[i] >= 96.2 && d.lon[i] <= 98 && d.lat[i] >= 16 && d.lat[i] <= 21.5 && g.draw.visible[i]) idx.push(i);
    return [idx.length, Math.sqrt(idx.reduce((a, i) => a + g.draw.vel.ve[i] ** 2 + g.draw.vel.vn[i] ** 2, 0) / idx.length)];
  });
  const fitCount = () => page.evaluate(() => (window.__app.fit ? window.__app.fit.idx.length : 0));
  const sitePt = (name) => page.evaluate((nm) => {
    const g = window.__app, d = g.draw.data, i = d.site.indexOf(nm);
    const p = g.map.latLngToContainerPoint([d.lat[i], d.lon[i]]);
    return [p.x, p.y];
  }, name);
  const [nBox, rmsSunda] = await boxRms();
  await page.locator('#fitweighted').uncheck();
  await page.locator('#boxfit').click();
  assert.ok(await page.locator('#boxlayer').isVisible());
  await page.mouse.move(...corners[0]);
  await page.mouse.down();
  await page.mouse.move(corners[1][0] - 50, corners[1][1] - 50, { steps: 4 });
  await page.screenshot({ path: join(out, 'desktop-boxdrag.png') });
  await page.mouse.move(...corners[1], { steps: 2 });
  await page.mouse.up();
  assert.ok(!(await page.locator('#boxlayer').isVisible()));
  const fitText = await page.locator('#fitnote').textContent();
  assert.match(fitText, new RegExp(`^Best fit to ${nBox} sites: .*°/Myr \\(1σ\\)\\. RMS residual`));
  const [, rmsFit] = await boxRms();
  assert.ok(rmsFit <= rmsSunda + 1e-9, `fit rms ${rmsFit} vs Sunda ${rmsSunda}`);
  assert.match(await page.locator('#framenote').textContent(), new RegExp(`Best fit to ${nBox} sites`));
  // after drawing, taps add and remove sites (no popup), and the fit follows
  assert.ok(await page.locator('#edithint').isVisible());
  assert.match(await page.locator('#edittext').textContent(), new RegExp(`^${nBox} sites, RMS [0-9.]+ mm/yr: tap to add or remove`));
  await page.mouse.click(...(await sitePt('KANI')));
  assert.equal(await fitCount(), nBox + 1);
  await page.waitForTimeout(300); // let a closing popup fade out
  assert.equal(await page.locator('.pop').count(), 0, 'no popup while choosing sites');
  assert.match(await page.locator('#fitnote').textContent(), new RegExp(`^Best fit to ${nBox + 1} sites`));
  await page.screenshot({ path: join(out, 'desktop-fit-editing.png') });
  await page.mouse.click(...(await sitePt('KANI')));
  assert.equal(await fitCount(), nBox);
  await page.locator('#editdone').click();
  assert.ok(!(await page.locator('#edithint').isVisible()));
  // the popup can still add a site to the fit
  await page.mouse.click(...(await sitePt('KANI')));
  await page.locator('.pop .fitbtn').click();
  assert.equal(await fitCount(), nBox + 1);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.pop').count(), 1, 'the popup button does not reopen the popup');
  assert.equal(await page.locator('.pop .fitbtn').textContent(), 'Remove from fit');
  await page.keyboard.press('Escape');
  // weighting on: refits the same sites
  await page.locator('#fitweighted').check();
  assert.match(await page.locator('#fitnote').textContent(), /\(weighted\).*scaled by √\(χ²\/dof\).*χ²\/dof/);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, 'desktop-boxfit.png') });
  // moving a slider ends the fit
  await page.locator('#r-rate').fill('0.4');
  assert.equal(await page.locator('#fitnote').textContent(), '');
  assert.equal(await fitCount(), 0);
  // draw a shape (a triangle over the western Myanmar sites)
  const tri = await page.evaluate(() => {
    const m = window.__app.map;
    return [[22.5, 93.8], [22.5, 95.8], [17.0, 95.0]].map(([la, lo]) => { const p = m.latLngToContainerPoint([la, lo]); return [p.x, p.y]; });
  });
  const nTri = await page.evaluate((poly) => {
    const g = window.__app, d = g.draw.data;
    const inside = (x, y) => { // independent even-odd test
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    let n = 0;
    for (let i = 0; i < d.n; i++) {
      if (!g.draw.visible[i]) continue;
      const p = g.map.latLngToContainerPoint([d.lat[i], d.lon[i]]);
      if (inside(p.x, p.y)) n++;
    }
    return n;
  }, tri);
  assert.ok(nTri > 5);
  await page.locator('#lassofit').click();
  await page.mouse.move(...tri[0]);
  await page.mouse.down();
  for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
    for (let k = 1; k <= 10; k++) {
      await page.mouse.move(tri[a][0] + (tri[b][0] - tri[a][0]) * k / 10, tri[a][1] + (tri[b][1] - tri[a][1]) * k / 10);
    }
  }
  await page.screenshot({ path: join(out, 'desktop-lasso.png') });
  await page.mouse.up();
  assert.equal(await fitCount(), nTri);
  assert.match(await page.locator('#fitnote').textContent(), new RegExp(`^Best fit to ${nTri} sites`));
  await page.locator('#editdone').click();
  // build a fit from taps alone: one site holds it fixed, two fit a rotation
  await page.getByRole('button', { name: 'Sunda' }).click();
  await page.locator('#tapfit').click();
  const satg = await sitePt('SATG');
  await page.mouse.click(...satg);
  assert.match(await page.locator('#fitnote').textContent(), /^One site selected: the frame holds SATG fixed/);
  let [se, sn] = await vel(page, 'SATG');
  assert.ok(Math.hypot(se, sn) < 1e-9, 'one tapped site is held fixed');
  await page.mouse.click(...(await sitePt('KYAI')));
  assert.match(await page.locator('#fitnote').textContent(), /^Best fit to 2 sites/);
  assert.equal(await page.evaluate(() => window.__app.settings.fixSite), null);
  await page.mouse.click(...(await sitePt('KYAI')));
  [se, sn] = await vel(page, 'SATG');
  assert.ok(Math.hypot(se, sn) < 1e-9, 'back to one site: held fixed again');
  await page.locator('#editdone').click();
  // download
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]);
  const text = await (await dl.createReadStream()).toArray().then((b) => Buffer.concat(b).toString());
  assert.match(text.split('\n')[1], /^site,lon,lat/);
  assert.equal(text.trim().split('\n').length, 920);
  assert.match(text, /\nSATG,.*,Lindsey et al\. \(2023\)\n/);
  // SVG export: the arrows in view, in each projection, with a graticule
  await page.evaluate(() => window.__app.map.setView([21, 95.5], 6, { animate: false }));
  await page.waitForTimeout(500);
  const expect = await page.evaluate(() => {
    const g = window.__app, d = g.draw.data, b = g.map.getBounds();
    let c = 0;
    for (let i = 0; i < d.n; i++) if (g.draw.visible[i] && b.contains([d.lat[i], d.lon[i]])) c++;
    return c;
  });
  for (const pid of ['plate', 'merc', 'utm', 'lcc']) {
    await page.locator('#svgproj').selectOption(pid);
    const [sd] = await Promise.all([page.waitForEvent('download'), page.locator('#svgdl').click()]);
    const svg = await (await sd.createReadStream()).toArray().then((b) => Buffer.concat(b).toString());
    assert.match(sd.suggestedFilename(), pid === 'utm' ? /_utm46N\.svg$/ : new RegExp(`_${pid}\\.svg$`));
    await writeFile(join(out, `export-${pid}.svg`), svg);
    const nArrows = (svg.match(/<g id="(?!scale")[^"]+"><path fill="none"/g) || []).length;
    const nSta = (svg.match(/<circle /g) || []).length;
    assert.ok(expect > 50 && nSta === expect && nArrows > expect - 5, `SVG ${pid}: ${nSta} stations, ${nArrows} arrows, ${expect} in view`);
    for (const gid of ['graticule', 'graticule_labels', 'arrows', 'stations', 'arrows_default']) assert.match(svg, new RegExp(`<g id="${gid}"`));
    assert.match(svg, />95°E</);
    assert.match(svg, /holding SATG fixed/); // the frame as shown
    // render it as an image would be: no parse errors, and a screenshot to look at
    const sp = await ctx.newPage();
    const parsed = await sp.evaluate((text) => {
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      if (doc.querySelector('parsererror')) return -1;
      document.body.style.cssText = 'margin:0;background:#fff';
      document.body.appendChild(document.importNode(doc.documentElement, true));
      return doc.querySelectorAll('#arrows_default > g').length;
    }, svg);
    assert.equal(parsed, nArrows, `SVG ${pid} parses as XML with every arrow`);
    if (pid === 'plate' || pid === 'utm') await sp.screenshot({ path: join(out, `desktop-svg-${pid}.png`), fullPage: true });
    await sp.close();
  }
  // upload (with correlations): a dataset of its own, shown with the default data
  const csv = 'site lon lat ve vn se sn rho\nAAA 100 10 10 20 2 1 0.8\nBBB 102 12 -5 3 1 1 0\nbad line\n';
  await writeFile(join(out, 'upload.txt'), csv);
  await page.locator('#file').setInputFiles(join(out, 'upload.txt'));
  await page.waitForFunction(() => window.__app.draw.data.n === 920);
  assert.match(await page.locator('#datamsg').textContent(), /Loaded 2 sites with correlations\. Skipped 1 line/);
  assert.equal(await page.locator('.setrow').count(), 4);
  // its frame can be changed: in India-fixed, AAA's velocity moves by India's motion
  [e, n] = await vel(page, 'AAA');
  await page.locator('.setrow[data-key="upload1"] .sframe').selectOption('india');
  const [e2, n2] = await vel(page, 'AAA');
  assert.ok(Math.hypot(e2 - e, n2 - n) > 20, `AAA did not move with its frame: ${e},${n} -> ${e2},${n2}`);
  // a raw NGL MIDAS file uploads too (27 columns, m/yr)
  await page.locator('#file').setInputFiles(join(root, 'test', 'fixtures', 'midas-sample.txt'));
  await page.waitForFunction(() => window.__app.draw.data.n === 953);
  assert.match(await page.locator('#datamsg').textContent(), /^Read 33 sites from a MIDAS file\. Skipped 1 line .*no uncertainty/);
  assert.equal(await page.locator('.setrow[data-key="upload2"] .sframe').inputValue(), 'itrf14');
  await page.screenshot({ path: join(out, 'desktop-uploads.png') });
  // remove both uploads
  await page.locator('.setrow[data-key="upload2"] .sdel').click();
  await page.locator('.setrow[data-key="upload1"] .sdel').click();
  await page.waitForFunction(() => window.__app.draw.data.n === 918);

  // global data (bundled NGL MIDAS copy) and China, shown with the default data
  await page.locator('.setrow[data-key="global"] .son').check();
  await page.waitForFunction(() => window.__app.draw.data.n > 20000);
  assert.match(await page.locator('#datanote').textContent(), /^[\d,]+ sites in 2 datasets/);
  assert.match(await page.locator('#datamsg').textContent(), /^NGL MIDAS velocities of \d{4}-\d\d-\d\d/);
  assert.match(await page.locator('.setrow[data-key="global"] .ssub').textContent(), /^[\d,]+ sites · IGS20$/);
  // the big plates get buttons while the global data is shown
  assert.equal(await page.locator('#frameseg button.plate').count(), 6);
  assert.equal(await page.locator('#plateselect option').count(), 50); // 49 plates (Burma left out) + prompt
  assert.equal(await page.locator('#plateselect option[value="gsrm-BU"]').count(), 0);
  await page.getByRole('button', { name: 'Australia' }).click();
  assert.match(await page.locator('#framenote').textContent(), /Australia fixed \(GSRM v2\.1, Kreemer et al\. \(2014\)\)/);
  [e, n] = await vel(page, 'TIDB');
  assert.ok(Math.hypot(e, n) < 1.5, `TIDB on Australia ${e},${n}`);
  [e, n] = await vel(page, 'IISC');
  assert.ok(Math.hypot(e, n) > 10, `IISC on Australia ${e},${n}`);
  // 20 000 sites stay quick to draw (closePath and ellipse() made this take a second)
  await page.evaluate(() => window.__app.map.setView([20, 100], 3, { animate: false }));
  const ms = await page.evaluate(() => { const g = window.__app, t = performance.now(); for (let k = 0; k < 3; k++) g.update(); return (performance.now() - t) / 3; });
  assert.ok(ms < 300, `redraw of the global data at zoom 3 took ${ms} ms`);
  await page.evaluate(() => window.__app.map.setView([-26, 134], 4, { animate: false }));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, 'desktop-global-australia.png') });
  // outliers: flagged in the data, hidden until "Show outliers" is ticked, then a red dot and a note in the popup
  assert.equal(await page.locator('#outlierrow').isVisible(), true);
  assert.equal(await page.locator('#outliers').isChecked(), false);
  assert.match(await page.locator('#outliercount').textContent(), /^\(\d+ flagged, hidden\)$/);
  const ob = () => page.evaluate(() => {
    const g = window.__app, d = g.draw.data, i = d.site.indexOf('A561');
    return { flag: d.outlier[i], vis: g.draw.visible[i], fast: d.outlier.findIndex((x) => x.startsWith('speed')) };
  });
  await page.evaluate(() => window.__app.map.setView([46.34, 3.43], 9, { animate: false }));
  await page.waitForTimeout(300);
  let o = await ob();
  assert.match(o.flag, /from the median of/);
  assert.equal(o.vis, 0, 'A561 hidden');
  await page.locator('#outliers').check();
  await page.waitForTimeout(400);
  o = await ob();
  assert.equal(o.vis, 1, 'A561 shown');
  assert.match(await page.locator('#outliercount').textContent(), /^\(\d+ flagged\)$/);
  await page.waitForFunction(() => /(^|&)out=1(&|$)/.test(location.hash.slice(1)));
  const hp = await page.evaluate(() => {
    const g = window.__app, d = g.draw.data, i = d.site.indexOf('A561');
    const p = g.map.latLngToContainerPoint([d.lat[i], d.lon[i]]);
    return [p.x, p.y];
  });
  await page.mouse.click(hp[0], hp[1]);
  await page.locator('.pop').waitFor();
  assert.match(await page.locator('.pop .site').textContent(), /^A561$/);
  assert.match(await page.locator('.pop .outl').textContent(), /^Flagged as an outlier: \d+ mm\/yr from the median of/);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, 'desktop-global-outlier.png') });
  await page.evaluate(() => window.__app.map.closePopup());
  await page.locator('#outliers').uncheck();
  await page.waitForTimeout(400);
  assert.equal((await ob()).vis, 0, 'A561 hidden again');
  await page.evaluate(() => window.__app.map.setView([-26, 134], 4, { animate: false }));
  // a plate from the list, then a preset button takes over from it
  await page.selectOption('#plateselect', 'gsrm-SU');
  assert.match(await page.locator('#framenote').textContent(), /Sunda fixed \(GSRM/);
  await page.getByRole('button', { name: 'ITRF2014' }).click();
  assert.equal(await page.locator('#plateselect').inputValue(), '');
  // China: in the same frame as the global data where they share a station
  await page.locator('.setrow[data-key="china"] .son').check();
  await page.waitForFunction(() => window.__app.sets.find((s) => s.key === 'china').raw && window.__app.draw.data.ranges.length === 3);
  const tie = await page.evaluate(() => {
    const d = window.__app.draw.data, v = window.__app.draw.vel;
    const at = (tag, name) => { for (let i = 0; i < d.n; i++) if (d.tag[i] === tag && d.site[i] === name) return i; return -1; };
    return ['LHAS', 'BJFS', 'WUHN', 'KUNM', 'URUM'].map((s) => {
      const a = at('global', s), b = at('china', s);
      return a < 0 || b < 0 ? [s, null] : [s, Math.hypot(v.ve[a] - v.ve[b], v.vn[a] - v.vn[b])];
    });
  });
  const shared = tie.filter(([, x]) => x != null);
  assert.ok(shared.length >= 3, `shared stations: ${JSON.stringify(tie)}`);
  // at 141 shared stations the RMS difference is 0.74 mm/yr; single stations differ by up to ~2 (BJFS)
  for (const [s, x] of shared) assert.ok(x < 3, `${s}: global and China differ by ${x} mm/yr`);
  const sorted = shared.map(([, x]) => x).sort((a, b) => a - b);
  assert.ok(sorted[sorted.length >> 1] < 1, `median difference ${JSON.stringify(tie)}`);
  // the popup of a shared station lists both, each with its colour
  const lh = await page.evaluate(() => {
    const g = window.__app, d = g.draw.data;
    let i = 0; while (!(d.site[i] === 'LHAS' && d.tag[i] === 'china')) i++;
    g.map.setView([d.lat[i], d.lon[i]], 8, { animate: false });
    const p = g.map.latLngToContainerPoint([d.lat[i], d.lon[i]]);
    return [p.x, p.y];
  });
  await page.waitForTimeout(400);
  await page.mouse.click(lh[0], lh[1]);
  await page.locator('.pop').waitFor();
  assert.equal(await page.locator('.pop .entry').count(), 2);
  assert.match(await page.locator('.pop .entries').textContent(), /Global \(NGL MIDAS\).*China: Wang & Shen \(2020\)|China: Wang & Shen \(2020\).*Global \(NGL MIDAS\)/s);
  await page.waitForTimeout(1200); // tiles and the popup's fade-in
  await page.screenshot({ path: join(out, 'desktop-popup-shared.png') });
  // colours: change China's, the layer and the legend follow
  await page.locator('.setrow[data-key="china"] .scolor').evaluate((el) => { el.value = '#00aa88'; el.dispatchEvent(new Event('input')); });
  assert.equal(await page.evaluate(() => window.__app.draw.data.ranges.find((r) => r.set.key === 'china').color), '#00aa88');
  assert.equal(await page.locator('.legend .lsets div').count(), 3);
  await page.evaluate(() => window.__app.map.setView([33, 100], 4.5, { animate: false }));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, 'desktop-three-datasets.png') });
  // the map repeats east and west, and so do the data, taps and popups
  await page.evaluate(() => { window.__app.map.closePopup(); window.__app.map.setView([20, 180], 2, { animate: false }); });
  await page.waitForTimeout(1500);
  const copies = await page.evaluate(() => window.__app.draw.copies);
  assert.ok(copies.includes(0) && copies.includes(1), `copies of the world drawn: ${copies}`);
  await page.screenshot({ path: join(out, 'desktop-world-copies.png') });
  const ip = await page.evaluate(() => {
    const g = window.__app, d = g.draw.data;
    let i = 0; while (!(d.site[i] === 'IISC' && d.tag[i] === 'default')) i++;
    g.map.setView([d.lat[i], d.lon[i] + 360], 7, { animate: false });
    const p = g.map.latLngToContainerPoint([d.lat[i], d.lon[i] + 360]);
    return [p.x, p.y];
  });
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => window.__app.draw.visible.reduce((a, b) => a + b, 0)) > 10, 'sites drawn one world east');
  await page.mouse.click(ip[0], ip[1]);
  await page.locator('.pop').waitFor();
  assert.match(await page.locator('.pop').textContent(), /IISC/);
  await page.waitForTimeout(400);
  assert.ok(await page.evaluate(() => window.__app.map.getCenter().lng) > 300, 'the popup opens on the copy tapped');
  await page.keyboard.press('Escape');
  // the settings are in the address: a reload keeps the datasets and colours
  await page.reload();
  await page.waitForFunction(() => window.__app?.draw.data?.ranges?.length === 3);
  assert.equal(await page.locator('.setrow[data-key="china"] .scolor').inputValue(), '#00aa88');
  await page.locator('.setrow[data-key="global"] .son').uncheck();
  await page.locator('.setrow[data-key="china"] .son').uncheck();
  await page.waitForFunction(() => window.__app.draw.data.n === 918);
  assert.equal(await page.locator('#frameseg button.plate').count(), 0);
  // a link holds the settings, and the bare address starts afresh
  await page.getByRole('button', { name: 'Myanmar' }).click();
  await page.locator('#ellipses').uncheck();
  await page.locator('.setrow[data-key="china"] .son').check();
  await page.waitForFunction(() => window.__app.draw.data.ranges.length === 2);
  await page.locator('#copylink').click();
  await page.waitForTimeout(400);
  const link = await page.evaluate(() => location.href);
  assert.match(link, /#v=[-0-9.]+,[-0-9.]+,[0-9.]+&f=myanmar&d=default\.china&c=china-00aa88&e=0$/);
  assert.match(await page.locator('#linkmsg').textContent(), /^(Link copied\.|Copy this link: .*#v=)/);
  await page.locator('#reset').click();
  await page.waitForFunction(() => window.__app?.draw.data?.n === 918 && window.__app.draw.data.ranges.length === 1);
  assert.equal(await page.evaluate(() => location.hash), '');
  assert.deepEqual(await page.evaluate(() => [window.__app.settings.frame, window.__app.settings.ellipses]), ['india', true]);
  assert.equal(await page.evaluate(() => localStorage.length), 0, 'nothing kept in localStorage');
  await page.goto(link); // only the hash changes: the page starts again from it
  await page.waitForFunction(() => window.__app?.draw.data?.ranges?.length === 2);
  assert.deepEqual(await page.evaluate(() => [window.__app.settings.frame, window.__app.settings.ellipses, window.__app.sets.find((x) => x.key === 'china').color]),
    ['myanmar', false, '#00aa88']);
  // a held site and a custom pole survive the link too
  const held = await page.evaluate(() => {
    const g = window.__app, d = g.draw.data;
    let i = 0; while (!(d.site[i] === 'KANI' && d.tag[i] === 'default')) i++;
    g.settings.fixSite = `default:KANI@${d.lon[i].toFixed(4)},${d.lat[i].toFixed(4)}`; g.settings.frame = 'custom'; g.update();
    return g.settings.fixSite;
  });
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForFunction(() => window.__app?.draw.data?.ranges?.length === 2);
  assert.equal(await page.evaluate(() => window.__app.settings.fixSite), held);
  const kani = await page.evaluate(() => {
    const g = window.__app, d = g.draw.data;
    let i = 0; while (!(d.site[i] === 'KANI' && d.tag[i] === 'default')) i++;
    return Math.hypot(g.draw.vel.ve[i], g.draw.vel.vn[i]);
  });
  assert.ok(kani < 1e-6, `KANI moves ${kani} mm/yr after a reload`);
  // nonsense in the hash is ignored
  await page.goto(url + '#f=nope&s=abc&v=1,2&c=china-red&sig=-3');
  await page.waitForFunction(() => window.__app?.draw.data?.n === 918);
  assert.deepEqual(await page.evaluate(() => [window.__app.settings.frame, window.__app.settings.scale, window.__app.settings.maxSigma]), ['india', 2, 10]);
  await ctx.close();
}

// ---- phone
{
  const { ctx, page } = await open({ ...devices['iPhone 13'] });
  await page.screenshot({ path: join(out, 'phone.png') });
  await page.locator('#collapse').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, 'phone-collapsed.png') });
  await page.locator('#collapse').click();
  await page.locator('#boxfit').click();
  assert.ok(await page.locator('#panel.collapsed').isVisible(), 'panel tucks away while boxing');
  await page.screenshot({ path: join(out, 'phone-boxmode.png') });
  await page.locator('#boxcancel').click();
  assert.ok(!(await page.locator('#panel.collapsed').count()), 'panel back after cancel');
  // tap sites on a phone: the panel tucks away, the banner sits clear of the legend
  await page.evaluate(() => window.__app.map.setView([20.5, 95.5], 6, { animate: false }));
  await page.locator('#tapfit').click();
  assert.ok(await page.locator('#panel.collapsed').isVisible(), 'panel tucks away while tapping sites');
  assert.ok(await page.locator('#edithint').isVisible());
  // three well-separated sites in the clear middle of the screen
  const pts = await page.evaluate(() => {
    const g = window.__app, d = g.draw.data, out = [];
    for (let i = 0; i < d.n && out.length < 3; i++) {
      if (!g.draw.visible[i]) continue;
      const p = g.map.latLngToContainerPoint([d.lat[i], d.lon[i]]);
      if (p.x < 60 || p.x > 330 || p.y < 180 || p.y > 420) continue;
      if (out.every(([x, y]) => Math.hypot(x - p.x, y - p.y) > 60)) out.push([p.x, p.y]);
    }
    return out;
  });
  assert.equal(pts.length, 3);
  for (const [x, y] of pts) await page.touchscreen.tap(x, y);
  assert.equal(await page.evaluate(() => window.__app.fit.idx.length), 3);
  assert.match(await page.locator('#edittext').textContent(), /^3 sites, RMS/);
  const boxes = await page.evaluate(() => ['#edithint', '#panel', '.legend'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  const overlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  assert.ok(!overlap(boxes[0], boxes[1]) && !overlap(boxes[0], boxes[2]), `edit banner overlaps: ${JSON.stringify(boxes)}`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, 'phone-tapfit.png') });
  await page.locator('#editdone').click();
  assert.ok(!(await page.locator('#panel.collapsed').count()), 'panel back after done');
  assert.match(await page.locator('#fitnote').textContent(), /^Best fit to 3 sites/);
  // global data on the phone, Eurasia fixed with its own button
  await page.locator('.setrow[data-key="global"] .son').check();
  await page.waitForFunction(() => window.__app.draw.data.n > 20000);
  await page.getByRole('button', { name: 'Eurasia' }).click();
  const [ze, zn] = await vel(page, 'WTZR');
  assert.ok(Math.hypot(ze, zn) < 1.5, `WTZR on Eurasia ${ze},${zn}`);
  await page.evaluate(() => window.__app.map.setView([38, 22], 5, { animate: false }));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, 'phone-global-eurasia.png') });
  // a station in two datasets: the popup fits between the legend and the sheet
  await page.locator('.setrow[data-key="china"] .son').check();
  await page.waitForFunction(() => window.__app.draw.data.ranges.length === 3);
  const lp = await page.evaluate(() => {
    const g = window.__app, d = g.draw.data;
    let i = 0; while (!(d.site[i] === 'LHAS' && d.tag[i] === 'china')) i++;
    g.map.setView([d.lat[i], d.lon[i]], 8, { animate: false });
    const p = g.map.latLngToContainerPoint([d.lat[i], d.lon[i]]);
    return [p.x, p.y];
  });
  await page.waitForTimeout(500);
  await page.touchscreen.tap(lp[0], lp[1]);
  await page.locator('.pop').waitFor();
  await page.waitForTimeout(500);
  const pb = await page.evaluate(() => ['.leaflet-popup-content-wrapper', '#panel', '.legend'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  assert.ok(!overlap(pb[0], pb[1]) && !overlap(pb[0], pb[2]), `popup overlaps the sheet or legend: ${JSON.stringify(pb)}`);
  await page.screenshot({ path: join(out, 'phone-popup-shared.png') });
  await page.locator('#aboutlink').click();
  await page.screenshot({ path: join(out, 'phone-about.png') });
  await ctx.close();
}

await browser.close();
server.close();
if (errors.length) { console.error('console errors:\n' + errors.join('\n')); process.exit(1); }
console.log(`ok: all checks passed; screenshots in ${out}`);
