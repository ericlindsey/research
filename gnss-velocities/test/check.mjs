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
  await page.waitForFunction(() => window.__gnss?.draw.data?.n > 0);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(800);
  return { ctx, page };
}
const vel = (page, site) => page.evaluate((s) => {
  const g = window.__gnss, i = g.draw.data.site.indexOf(s);
  return [g.draw.vel.ve[i], g.draw.vel.vn[i]];
}, site);

// ---- desktop
{
  const { ctx, page } = await open({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  assert.equal(await page.evaluate(() => window.__gnss.draw.data.n), 918);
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
    const g = window.__gnss, i = g.draw.data.site.indexOf('HYDE');
    g.map.setView([g.draw.data.lat[i], g.draw.data.lon[i]], 6, { animate: false });
    const p = g.map.latLngToContainerPoint([g.draw.data.lat[i], g.draw.data.lon[i]]);
    return [p.x, p.y];
  });
  await page.waitForTimeout(400);
  await page.mouse.click(pt[0], pt[1]);
  await page.locator('.pop').waitFor();
  assert.equal(await page.locator('.pop .site').textContent(), 'HYDE');
  assert.equal(await page.locator('.pop .src').textContent(), 'Source: Panda & Lindsey (2024)');
  await page.locator('.pop button').click();
  const atRest = async (msg) => {
    const [x, y] = await vel(page, 'HYDE');
    assert.ok(Math.hypot(x, y) < 1e-9, `${msg}: HYDE moves ${x}, ${y}`);
  };
  await atRest('held fixed');
  assert.match(await page.locator('#framenote').textContent(), /holding HYDE fixed/);
  // each pole slider: it takes the value, the other two follow, the site stays at rest
  const pole = () => page.evaluate(() => ({ ...window.__gnss.settings.pole }));
  for (const [key, value] of [['lat', '20'], ['lon', '100'], ['rate', '0.6']]) {
    const before = await pole();
    await page.locator(`#r-${key}`).fill(value);
    const after = await pole();
    assert.ok(Math.abs(after[key] - +value) < 1e-6, `${key} = ${after[key]}`);
    const others = ['lat', 'lon', 'rate'].filter((k) => k !== key);
    assert.ok(others.some((k) => Math.abs(after[k] - before[k]) > 1e-6), `${key}: others follow`);
    await atRest(`after ${key}`);
  }
  assert.equal(await page.evaluate(() => window.__gnss.settings.frame), 'custom');
  await page.screenshot({ path: join(out, 'desktop-fixed.png') });
  // two sites named CHAU: fixing the Myanmar one must not fix the other
  const chau = await page.evaluate(() => {
    const g = window.__gnss, d = g.draw.data;
    const idx = d.site.map((s, i) => (s === 'CHAU' ? i : -1)).filter((i) => i >= 0);
    const my = idx.find((i) => d.source[i].startsWith('Lindsey'));
    g.settings.fixSite = `CHAU@${d.lon[my].toFixed(4)},${d.lat[my].toFixed(4)}`;
    g.update();
    return idx.map((i) => Math.hypot(g.draw.vel.ve[i], g.draw.vel.vn[i]) < 1e-9);
  });
  assert.deepEqual(chau.sort(), [false, true]);
  await page.locator('#clearfix').click();
  await page.getByRole('button', { name: 'Sunda' }).click();
  await page.evaluate(() => window.__gnss.map.setView([20.5, 95.5], 6, { animate: false }));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, 'desktop-myanmar-sunda.png') });
  // fit a frame to the sites in a box (east of the Sagaing fault, on Sunda)
  const corners = await page.evaluate(() => {
    const m = window.__gnss.map;
    return [m.latLngToContainerPoint([21.5, 96.2]), m.latLngToContainerPoint([16.0, 98.0])].map((p) => [p.x, p.y]);
  });
  const boxRms = () => page.evaluate(() => {
    const g = window.__gnss, d = g.draw.data;
    const idx = [];
    for (let i = 0; i < d.n; i++) if (d.lon[i] >= 96.2 && d.lon[i] <= 98 && d.lat[i] >= 16 && d.lat[i] <= 21.5 && g.draw.visible[i]) idx.push(i);
    return [idx.length, Math.sqrt(idx.reduce((a, i) => a + g.draw.vel.ve[i] ** 2 + g.draw.vel.vn[i] ** 2, 0) / idx.length)];
  });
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
  // weighting on: refits the same sites
  await page.locator('#fitweighted').check();
  assert.match(await page.locator('#fitnote').textContent(), /\(weighted\).*scaled by √\(χ²\/dof\).*χ²\/dof/);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, 'desktop-boxfit.png') });
  // moving a slider ends the fit
  await page.locator('#r-rate').fill('0.4');
  assert.equal(await page.locator('#fitnote').textContent(), '');
  // download
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]);
  const text = await (await dl.createReadStream()).toArray().then((b) => Buffer.concat(b).toString());
  assert.match(text.split('\n')[1], /^site,lon,lat/);
  assert.equal(text.trim().split('\n').length, 920);
  assert.match(text, /\nSATG,.*,Lindsey et al\. \(2023\)\n/);
  // upload (with correlations)
  const csv = 'site lon lat ve vn se sn rho\nAAA 100 10 10 20 2 1 0.8\nBBB 102 12 -5 3 1 1 0\nbad line\n';
  await writeFile(join(out, 'upload.txt'), csv);
  await page.locator('#file').setInputFiles(join(out, 'upload.txt'));
  await page.waitForFunction(() => window.__gnss.draw.data.n === 2);
  assert.match(await page.locator('#datamsg').textContent(), /Loaded 2 sites with correlations\. Skipped 1 line/);
  await page.locator('#defaultdata').click();
  await page.waitForFunction(() => window.__gnss.draw.data.n === 918);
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
  await page.locator('#aboutlink').click();
  await page.screenshot({ path: join(out, 'phone-about.png') });
  await ctx.close();
}

await browser.close();
server.close();
if (errors.length) { console.error('console errors:\n' + errors.join('\n')); process.exit(1); }
console.log(`ok: all checks passed; screenshots in ${out}`);
