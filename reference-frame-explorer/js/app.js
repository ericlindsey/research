// Reference frame explorer: the page controller. Map, controls, frames, data, popups.

/* global L */
import { PRESETS, PLATES, preset, poleToVector, vectorToPole, poleSigmas, siteFactors, transform, fitRotation,
  fixedLine, projectOnLine, solveOnLine } from './frames.js';
import { parseVelocities, toCSV, siteKey } from './data.js';
import { hillshadeLayer } from './hillshade.js';
import { PROJECTIONS, buildSVG } from './svg.js';
import { CanvasOverlay, basemapDrawer, velocityDrawer, hitTest, pointInPolygon, CONFIDENCE } from './layers.js';

// Bundled datasets, in the order the Data list shows them. Each can be shown
// or hidden; several are shown at once, each in its own colour.
const BUNDLED = [
  { key: 'default', label: 'India, Himalaya, Myanmar', name: 'Panda & Lindsey (2024) + Lindsey et al. (2023)',
    url: 'data/default-velocities.csv', frame: 'india', color: '#14161c', frameText: 'India fixed' },
  { key: 'china', label: 'China', name: 'Wang & Shen (2020)',
    url: 'data/china-wang-shen-2020.csv', frame: 'ws2020', color: '#c2410c', frameText: 'Eurasia fixed' },
  // NGL sends no CORS header, so the browser cannot read geodesy.unr.edu
  // directly: this is a copy made by tools/update-midas.py (IGS20, used as ITRF2014)
  { key: 'global', label: 'Global (NGL MIDAS)', name: 'NGL MIDAS, IGS20',
    url: 'data/midas-igs20.csv', frame: 'itrf14', color: '#1d4ed8', frameText: 'IGS20' },
];
const UPLOAD_COLORS = ['#7c3aed', '#047857', '#be185d', '#a16207'];
// plate frames that get their own button while the global data is shown
const QUICK_PLATES = [['gsrm-EU', 'Eurasia'], ['gsrm-NA', 'N. America'], ['gsrm-PA', 'Pacific'],
  ['gsrm-SA', 'S. America'], ['gsrm-AU', 'Australia'], ['gsrm-AF', 'Africa']];
const ZERO = [0, 0, 0];      // the combined data are held in ITRF2014
const PHONE = window.matchMedia('(max-width: 640px)').matches;
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ state

const DEFAULTS = {
  frame: 'india',            // preset or plate id, or 'custom'
  sets: {},                  // bundled datasets: {key: {on, color}}
  pole: { lat: 50.82, lon: 9.28, rate: 0.538 },
  fixSite: null,             // siteKey (name@lon,lat) of the site the frame holds at rest
  fitWeighted: true,         // weight the box fit by the sites' uncertainties
  scale: PHONE ? 0.7 : 2,    // px per mm/yr (phones see a wider area per pixel)
  ellipses: true,
  conf: '1',
  maxSigma: 10,              // >= 10 means show all
  siteNames: false,
  showOutliers: false,       // draw sites flagged in the data's "outlier" column
  labels: true,
  borders: true,
  plates: true,
  view: null,                // {lat, lon, zoom}
};
for (const b of BUNDLED) DEFAULTS.sets[b.key] = { on: b.key === 'default', color: b.color };
// The page starts from the defaults; the settings that differ are kept in the
// URL's hash (readHash / writeHash below), so a reload or a shared link shows
// the same view, and the bare address starts afresh. Uploads are not in it.
// ------------------------------------------------------------------ settings in the URL
//
// #v=lat,lon,zoom&f=frame&p=lat,lon,rate&fix=siteKey&d=default.china&c=china-c2410c
//  &s=scale&e=0&conf=95&sig=2&n=1&out=1&hide=labels.borders.plates&w=0
// Only what differs from DEFAULTS is written; anything unreadable is ignored.

const HIDE = ['labels', 'borders', 'plates'];
const num = (x, lo, hi) => { const v = Number(x); return x !== '' && Number.isFinite(v) && v >= lo && v <= hi ? v : null; };
const nums = (x, n) => { const a = (x || '').split(',').map(Number); return a.length === n && a.every(Number.isFinite) ? a : null; };
const trim = (x, n) => String(+x.toFixed(n));

function readHash(hash) {
  const st = structuredClone(DEFAULTS);
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const v = nums(q.get('v'), 3);
  if (v && Math.abs(v[0]) <= 85 && v[2] >= 2 && v[2] <= 15) st.view = { lat: v[0], lon: v[1], zoom: v[2] };
  const f = q.get('f');
  if (f === 'custom' || PRESETS.some((x) => x.id === f) || PLATES.some((x) => x.id === f)) st.frame = f;
  const p = nums(q.get('p'), 3);
  if (p) st.pole = { lat: p[0], lon: p[1], rate: p[2] };
  else if (st.frame !== 'custom') { const pr = preset(st.frame); st.pole = { lat: pr.lat, lon: pr.lon, rate: pr.rate }; }
  if (q.get('fix')) st.fixSite = q.get('fix');
  if (q.has('d')) {
    const on = q.get('d').split('.');
    for (const b of BUNDLED) st.sets[b.key].on = on.includes(b.key);
  }
  for (const kc of (q.get('c') || '').split('.')) {
    const [k, c] = kc.split('-');
    if (st.sets[k] && /^[0-9a-f]{6}$/i.test(c || '')) st.sets[k].color = '#' + c.toLowerCase();
  }
  const sc = num(q.get('s'), 0.05, 50); if (sc != null) st.scale = sc;
  if (q.get('e') === '0') st.ellipses = false;
  if (q.get('conf') === '95') st.conf = '95';
  const sg = num(q.get('sig'), 0.1, 10); if (sg != null) st.maxSigma = sg;
  if (q.get('n') === '1') st.siteNames = true;
  if (q.get('out') === '1') st.showOutliers = true;
  for (const h of (q.get('hide') || '').split('.')) if (HIDE.includes(h)) st[h] = false;
  if (q.get('w') === '0') st.fitWeighted = false;
  return st;
}

function hashOf(st) {
  const q = new URLSearchParams();
  if (st.view) q.set('v', [trim(st.view.lat, 4), trim(st.view.lon, 4), trim(st.view.zoom, 2)].join(','));
  if (st.frame !== DEFAULTS.frame) q.set('f', st.frame);
  if (st.frame === 'custom') q.set('p', [trim(st.pole.lat, 4), trim(st.pole.lon, 4), trim(st.pole.rate, 5)].join(','));
  if (st.fixSite != null) q.set('fix', st.fixSite);
  const on = BUNDLED.filter((b) => st.sets[b.key].on).map((b) => b.key);
  if (on.join() !== 'default') q.set('d', on.join('.'));
  const cols = BUNDLED.filter((b) => st.sets[b.key].color !== b.color).map((b) => `${b.key}-${st.sets[b.key].color.slice(1)}`);
  if (cols.length) q.set('c', cols.join('.'));
  if (st.scale !== DEFAULTS.scale) q.set('s', trim(st.scale, 3));
  if (!st.ellipses) q.set('e', '0');
  if (st.conf !== '1') q.set('conf', st.conf);
  if (st.maxSigma < 10) q.set('sig', trim(st.maxSigma, 2));
  if (st.siteNames) q.set('n', '1');
  if (st.showOutliers) q.set('out', '1');
  const hide = HIDE.filter((h) => !st[h]);
  if (hide.length) q.set('hide', hide.join('.'));
  if (!st.fitWeighted) q.set('w', '0');
  return q.toString().replace(/%2C/g, ',').replace(/%40/g, '@').replace(/%3A/g, ':');
}

const settings = readHash(location.hash);

const draw = {               // what the velocity layer reads
  data: null, vel: null, scale: settings.scale, ellipses: settings.ellipses, conf: settings.conf,
  maxSigma: Infinity, siteNames: settings.siteNames, showOutliers: settings.showOutliers, selected: null, fixSite: null, fitSet: null,
};
let fit = null;              // the sites chosen for a fit: {idx, res, held}, until the frame changes
// the datasets: bundled ones, then uploads. raw: the parsed table (in its own frame), once loaded.
const sets = BUNDLED.map((b) => ({ ...b, ...settings.sets[b.key], raw: null, loading: false, bundled: true }));
let uploads = 0;
let factors = null;

let saveTimer = 0;
/** Write the settings into the URL (without a new history entry). */
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeHash, 300);
}
function writeHash() {
  clearTimeout(saveTimer);
  const h = hashOf(settings);
  history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
}

async function copyLink() {
  writeHash();
  const url = location.href, msg = $('linkmsg');
  const extra = sets.some((s) => !s.bundled && s.on) ? ' Uploaded data is not in it.' : '';
  try {
    await navigator.clipboard.writeText(url);
    msg.textContent = 'Link copied.' + extra;
  } catch {
    msg.textContent = `Copy this link: ${url}${extra}`; // no clipboard access (e.g. not https)
  }
}
// a hash typed or pasted into the address bar: start again from it
window.addEventListener('hashchange', () => location.reload());
// settings were kept in localStorage until v0.6: forget them
try { localStorage.removeItem('reference-frame-explorer/settings/v1'); localStorage.removeItem('gnss-velocities/settings/v1'); } catch { /* private mode */ }

// ------------------------------------------------------------------ map

const map = L.map('map', {
  zoomControl: false,
  attributionControl: false,
  minZoom: 2,
  maxZoom: 15,
  worldCopyJump: false,
  zoomSnap: 0.25,
  zoomDelta: 0.5,
  wheelPxPerZoomLevel: 90,
});
L.control.zoom({ position: 'topright' }).addTo(map);
L.control.attribution({ position: PHONE ? 'topright' : 'bottomright', prefix:
  '<a href="https://leafletjs.com/" target="_blank" rel="noopener">Leaflet</a>' })
  .addAttribution('<a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a>')
  .addAttribution('Plates: Bird (2003)')
  .addTo(map);

hillshadeLayer().addTo(map);

const Legend = L.Control.extend({
  onAdd() {
    const div = L.DomUtil.create('div', 'legend glass');
    div.innerHTML = '<div class="lval"></div><canvas></canvas><div class="lell"></div><div class="lsets"></div><div class="lframe"></div>';
    return div;
  },
});
const legend = new Legend({ position: PHONE ? 'topleft' : 'bottomright' });
legend.addTo(map);
L.control.scale({ imperial: false, position: PHONE ? 'topleft' : 'bottomright', maxWidth: 110 }).addTo(map);

const velLayer = new CanvasOverlay(velocityDrawer(draw));
let baseLayer = null;

fetch('data/basemap.json').then((r) => r.json()).then((bm) => {
  baseLayer = new CanvasOverlay(basemapDrawer(bm, settings));
  // basemap below the velocities: remove and re-add the velocity layer on top
  map.removeLayer(velLayer);
  baseLayer.addTo(map);
  velLayer.addTo(map);
}).catch((err) => console.warn('basemap not loaded', err));
velLayer.addTo(map);

if (settings.view) map.setView([settings.view.lat, settings.view.lon], settings.view.zoom);
else map.setView([28, 86], 4);

map.on('moveend', () => {
  const c = map.getCenter();
  settings.view = { lat: +c.lat.toFixed(4), lon: +c.lng.toFixed(4), zoom: map.getZoom() };
  save();
});

/** Fit the map to a dataset (default: everything shown), leaving room for the panel. */
function fitData(d = draw.data) {
  if (!d || !d.n) return;
  let s = 90, n = -90, w = Infinity, e = -Infinity;
  for (let i = 0; i < d.n; i++) {
    s = Math.min(s, d.lat[i]); n = Math.max(n, d.lat[i]);
    w = Math.min(w, d.lon[i]); e = Math.max(e, d.lon[i]);
  }
  const panel = $('panel').getBoundingClientRect();
  const opts = PHONE
    ? { paddingTopLeft: [20, 20], paddingBottomRight: [20, panel.height + 20] }
    : { paddingTopLeft: [panel.right + 20, 20], paddingBottomRight: [20, 20] };
  map.fitBounds([[s, w], [n, e]], { ...opts, maxZoom: 9 });
}

// ------------------------------------------------------------------ frames

const poleVector = () => poleToVector(settings.pole.lat, settings.pole.lon, settings.pole.rate);
const rateSign = () => (settings.pole.rate < 0 ? -1 : 1);
const setPoleVector = (w, sign = rateSign()) => { settings.pole = vectorToPole(w, sign); };

/** The fixed site's index and the line of frames that hold it at rest, or null. */
function fixLine() {
  const d = draw.data;
  if (!d || settings.fixSite == null) return null;
  const i = findSite(d, settings.fixSite);
  if (i < 0) return null;
  return { i, line: fixedLine(d.lon[i], d.lat[i], d.ve[i], d.vn[i], ZERO) };
}

/** Recompute the velocities in the chosen frame and redraw. */
function update() {
  const d = draw.data;
  draw.fixSite = null;
  if (d && d.n) {
    if (settings.fixSite != null) {
      const f = fixLine();
      if (!f) settings.fixSite = null;
      else {
        // keep the frame on the line of frames holding the site (a no-op if it is)
        setPoleVector(projectOnLine(f.line, poleVector()).w);
        draw.fixSite = f.i;
      }
    }
    transform(d, factors, ZERO, poleVector(), draw.vel);
  }
  draw.scale = settings.scale;
  draw.ellipses = settings.ellipses;
  draw.conf = settings.conf;
  draw.maxSigma = settings.maxSigma >= 10 ? Infinity : settings.maxSigma;
  draw.siteNames = settings.siteNames;
  draw.showOutliers = settings.showOutliers;
  velLayer.redraw();
  if (baseLayer) baseLayer.redraw();
  refreshControls();
  refreshLegend();
  refreshPopup();
  save();
}

/**
 * A pole slider or box moved. With a site held fixed, the other two values
 * follow, so the frame stays on the line of frames that hold it at rest.
 */
function setPoleValue(key, v) {
  clearFit();
  settings.frame = 'custom';
  const f = fixLine();
  if (!f) { settings.pole[key] = v; return; }
  const t = projectOnLine(f.line, poleVector()).t;
  const sol = solveOnLine(f.line, key, v, rateSign(), t);
  if (sol) { setPoleVector(sol.w, sol.sign); note(''); }
  else note(`No frame holding ${fixName()} fixed has that ${key === 'rate' ? 'rate' : key === 'lat' ? 'latitude' : 'longitude'}.`, true);
}

function note(text, err) {
  $('fitnote').textContent = text;
  $('fitnote').className = 'msg' + (err ? ' err' : '');
}

function holdSite(i) {
  clearFit();
  settings.fixSite = siteKey(draw.data, i);
  settings.frame = 'custom';
  update();
}

function releaseSite() {
  clearFit();
  settings.fixSite = null;
  update();
}

// ------------------------------------------------------------------ fitting a frame to chosen sites
//
// fit = {idx: selected site indices, res: fitRotation result or null, held:
// the frame holds the one selected site fixed}. Sites are chosen with a box,
// a drawn shape or taps; while `editing`, a tap on a site adds or removes it
// and the frame follows at once (one site: hold it fixed; two or more: the
// best-fitting rotation).

let editing = false, panelWasCollapsed = false;

function clearFit() {
  if (!fit && !editing) return;
  fit = null;
  draw.fitSet = null;
  note('');
  if (editing) stopEditing();
}

/** Recompute the frame from the selected sites. */
function applyFit() {
  const d = draw.data, idx = fit.idx;
  draw.fitSet = new Uint8Array(d.n);
  for (const i of idx) draw.fitSet[i] = 1;
  fit.res = null;
  if (idx.length === 0) {
    if (fit.held) { settings.fixSite = null; fit.held = false; }
    update();
    note('No sites selected: tap sites to add them.');
    refreshEditHint();
    return;
  }
  if (idx.length === 1) {
    settings.fixSite = siteKey(d, idx[0]);
    settings.frame = 'custom';
    fit.held = true;
    update();
    note(`One site selected: the frame holds ${d.site[idx[0]]} fixed. Add another to fit a rotation.`);
    refreshEditHint();
    return;
  }
  const res = fitRotation(d, factors, idx, settings.fitWeighted);
  if (!res) { update(); note('These sites do not determine a rotation.', true); refreshEditHint(); return; }
  if (fit.held) { settings.fixSite = null; fit.held = false; }
  settings.frame = 'custom';
  setPoleVector(res.w, 1);
  fit.res = res;
  update();
  // Weighted: formal uncertainties, scaled by sqrt(chi2/dof) when the misfit
  // is larger than the data uncertainties explain (chi2/dof > 1).
  const chi2nu = res.dof > 0 ? res.chi2 / res.dof : NaN;
  const scaled = settings.fitWeighted && chi2nu > 1;
  const [sl, so, sr] = poleSigmas(res.w, scaled ? res.cov.map((x) => x * chi2nu) : res.cov);
  const p = settings.pole;
  const pm = (x, sx, n) => `${x.toFixed(n)}${Number.isFinite(sx) ? ` ± ${sx.toFixed(n)}` : ''}`;
  note(`Best fit to ${res.n} sites${settings.fitWeighted ? ' (weighted)' : ''}: ` +
    `${pm(p.lat, sl, 2)}°N, ${pm(p.lon, so, 2)}°E, ${pm(p.rate, sr, 3)}°/Myr ` +
    `(1σ${scaled ? ', scaled by √(χ²/dof)' : ''}). RMS residual ${res.rms.toFixed(2)} mm/yr` +
    (settings.fitWeighted && res.dof > 0 ? `, χ²/dof ${chi2nu.toFixed(1)}.` : '.'));
  refreshEditHint();
}

/** A new selection (from a box or a shape): fit it, then let taps adjust it. */
function fitSites(idx) {
  if (!idx.length) { note('No sites inside: try again, or tap sites to add them.', true); return; }
  if (fit && fit.held) settings.fixSite = null;
  fit = { idx, res: null, held: false };
  startEditing();
  applyFit();
}

/** Add the site to the selection, or take it out. */
function toggleSite(i) {
  if (!fit) {
    // starting from a held site: it is the first one selected
    const held = settings.fixSite != null ? findSite(draw.data, settings.fixSite) : -1;
    fit = { idx: held >= 0 && held !== i ? [held] : [], res: null, held: held >= 0 };
  }
  const k = fit.idx.indexOf(i);
  if (k >= 0) fit.idx.splice(k, 1);
  else fit.idx.push(i);
  applyFit();
}

function refit() {
  if (fit) applyFit();
}

function startEditing() {
  if (!editing) {
    editing = true;
    panelWasCollapsed = $('panel').classList.contains('collapsed');
    if (PHONE && !panelWasCollapsed) $('collapse').click();
  }
  if (!fit) {
    const held = settings.fixSite != null ? findSite(draw.data, settings.fixSite) : -1;
    fit = { idx: held >= 0 ? [held] : [], res: null, held: held >= 0 };
    draw.fitSet = new Uint8Array(draw.data.n);
    if (held >= 0) draw.fitSet[held] = 1;
    note(held >= 0 ? `${draw.data.site[held]} is selected: tap more sites to fit a rotation.` : 'Tap sites to add them to the fit.');
  }
  if (popup) map.closePopup(popup);
  refreshEditHint();
}

function stopEditing() {
  editing = false;
  if (fit && !fit.idx.length) { fit = null; draw.fitSet = null; }
  if (PHONE && !panelWasCollapsed && $('panel').classList.contains('collapsed')) $('collapse').click();
  refreshEditHint();
  velLayer.redraw();
}

function refreshEditHint() {
  $('edithint').hidden = !editing;
  $('tapfit').classList.toggle('active', editing);
  if (!editing) return;
  const n = fit ? fit.idx.length : 0;
  const what = n === 0 ? 'Tap sites to add them' : n === 1 ? '1 site (held fixed): tap to add or remove'
    : `${n} sites${fit.res ? `, RMS ${fit.res.rms.toFixed(1)} mm/yr` : ''}: tap to add or remove`;
  $('edittext').textContent = what;
}

// Drawing a selection: a transparent layer over the map takes the pointer
// while active, so the map does not pan. Box: drag a rectangle. Shape: draw
// freehand around the sites; the path is closed back to its start.
let drawMode = null, drawPts = null;
function startDraw(mode) {
  if (!draw.data) return;
  drawMode = mode;
  if (popup) map.closePopup(popup);
  $('boxtext').textContent = mode === 'box' ? 'Drag a box around the sites to fit' : 'Draw around the sites to fit';
  $('boxlayer').hidden = false;
  if (!editing) panelWasCollapsed = $('panel').classList.contains('collapsed');
  if (PHONE && !$('panel').classList.contains('collapsed')) $('collapse').click();
}
function endDraw(poly) {
  $('boxlayer').hidden = true;
  $('selbox').hidden = true;
  $('lassopath').setAttribute('points', '');
  drawPts = null;
  if (!poly) {
    if (!editing && PHONE && !panelWasCollapsed && $('panel').classList.contains('collapsed')) $('collapse').click();
    return;
  }
  const d = draw.data, idx = [];
  for (let i = 0; i < d.n; i++) {
    if (!draw.visible || !draw.visible[i]) continue; // hidden by the sigma filter or off screen
    const p = map.latLngToContainerPoint([d.lat[i], d.lon[i]]);
    // on any copy of the world drawn (the map repeats east and west)
    if ((draw.copies || [0]).some((k) => pointInPolygon(p.x + k * (draw.worldW || 0), p.y, poly))) idx.push(i);
  }
  fitSites(idx);
}
function drawEvents() {
  const layer = $('boxlayer'), box = $('selbox'), path = $('lassopath');
  const pt = (e) => { const r = map.getContainer().getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const rectPoly = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
  const showBox = (a, b) => Object.assign(box.style, { left: Math.min(a[0], b[0]) + 'px', top: Math.min(a[1], b[1]) + 'px',
    width: Math.abs(b[0] - a[0]) + 'px', height: Math.abs(b[1] - a[1]) + 'px' });
  layer.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.boxhint')) return;
    e.preventDefault();
    layer.setPointerCapture(e.pointerId);
    drawPts = [pt(e)];
    if (drawMode === 'box') { showBox(drawPts[0], drawPts[0]); box.hidden = false; }
  });
  layer.addEventListener('pointermove', (e) => {
    if (!drawPts) return;
    const q = pt(e);
    if (drawMode === 'box') { drawPts[1] = q; showBox(drawPts[0], q); return; }
    const last = drawPts[drawPts.length - 1];
    if (Math.hypot(q[0] - last[0], q[1] - last[1]) < 3) return;
    drawPts.push(q);
    path.setAttribute('points', drawPts.map((p) => p.join(',')).join(' '));
  });
  layer.addEventListener('pointerup', (e) => {
    if (!drawPts) return;
    const poly = drawMode === 'box' ? rectPoly(drawPts[0], pt(e)) : drawPts;
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    // a tap rather than a drag: keep waiting
    if (poly.length < 3 || (Math.max(...xs) - Math.min(...xs) < 6 && Math.max(...ys) - Math.min(...ys) < 6)) {
      drawPts = null; box.hidden = true; path.setAttribute('points', ''); return;
    }
    endDraw(poly);
  });
  layer.addEventListener('pointercancel', () => endDraw(null));
  $('boxcancel').addEventListener('click', () => endDraw(null));
  $('editdone').addEventListener('click', stopEditing);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!layer.hidden) endDraw(null);
    else if (editing) stopEditing();
  });
}

/** Index of the site with this key (name@lon,lat); a bare name (older settings) matches by name. */
function findSite(d, key) {
  if (!key.includes('@')) return d.site.indexOf(key);
  for (let i = 0; i < d.n; i++) if (siteKey(d, i) === key) return i;
  // a key without its dataset (saved by v0.5 and earlier): the first site that matches
  if (!/^[^@]*:/.test(key)) for (let i = 0; i < d.n; i++) if (siteKey(d, i).replace(/^[^:@]*:/, '') === key) return i;
  return -1;
}
const fixName = () => (settings.fixSite || '').split('@')[0].replace(/^[^:]*:/, '');

function frameLabel() {
  const fmt = (x, d) => (+x).toFixed(d);
  const p = settings.pole;
  let s;
  const pr = preset(settings.frame);
  if (pr && pr.id === 'itrf14') s = 'ITRF2014';
  else if (pr && pr.gsrm) s = `${pr.name} fixed (GSRM v2.1, ${pr.cite})`;
  else if (pr) s = `${pr.name} fixed (${pr.cite})`;
  else {
    s = `${fit && fit.res ? `Best fit to ${fit.res.n} sites` : 'Custom pole'}: ${fmt(p.lat, 2)}°N ${fmt(p.lon, 2)}°E ${fmt(p.rate, 3)}°/Myr`;
  }
  if (settings.fixSite != null) s += `, holding ${fixName()} fixed`;
  return s;
}

function selectFrame(id) {
  settings.frame = id;
  if (id !== 'custom') {
    const p = preset(id);
    settings.pole = { lat: p.lat, lon: p.lon, rate: p.rate };
    settings.fixSite = null;
    clearFit();
  } else {
    $('poledetails').open = true;
  }
  update();
}

// ------------------------------------------------------------------ controls

/**
 * A slider row: label, range, number box, unit. `get`/`set` read and write the
 * value; `toSlider`/`fromSlider` map it to the range input (for log scales).
 */
function sliderRow(parent, o) {
  const row = document.createElement('div');
  row.className = 'row';
  const id = 'r-' + o.key;
  row.innerHTML = `<label for="${id}">${o.label}</label>
    <input type="range" id="${id}" min="${o.smin}" max="${o.smax}" step="${o.sstep}" aria-label="${o.label}">
    <input type="number" step="${o.nstep}" min="${o.min ?? ''}" max="${o.max ?? ''}" aria-label="${o.label} value">
    <span class="unit">${o.unit}</span>`;
  parent.appendChild(row);
  const range = row.children[1], num = row.children[2];
  const toS = o.toSlider || ((v) => v), fromS = o.fromSlider || ((v) => v);
  range.addEventListener('input', () => { o.set(fromS(+range.value), 'slider'); update(); });
  num.addEventListener('change', () => {
    let v = parseFloat(num.value);
    if (!Number.isFinite(v)) { refresh(); return; }
    if (o.min != null) v = Math.max(o.min, v);
    if (o.max != null) v = Math.min(o.max, v);
    o.set(v, 'number');
    update();
  });
  function refresh() {
    const v = o.get();
    range.value = toS(v);
    if (document.activeElement !== num) num.value = o.format ? o.format(v) : v;
  }
  return refresh;
}

/** The frame buttons: presets, the big plates while the global data is shown, Custom. */
let frameButtonIds = '';
function buildFrameButtons() {
  const global = sets.some((s) => s.key === 'global' && s.on);
  const list = [...PRESETS.map((p) => [p.id, p.name]), ...(global ? QUICK_PLATES : []), ['custom', 'Custom']];
  const ids = list.map((x) => x[0]).join();
  if (ids === frameButtonIds) return;
  frameButtonIds = ids;
  const seg = $('frameseg');
  seg.textContent = '';
  for (const [id, name] of list) {
    const b = document.createElement('button');
    b.textContent = name;
    b.dataset.id = id;
    if (id.startsWith('gsrm-')) b.className = 'plate';
    b.addEventListener('click', () => selectFrame(id));
    seg.appendChild(b);
  }
}

/** The data frames an uploaded file can be in: presets and plates. */
function frameOptions(select) {
  for (const p of PRESETS) select.add(new Option(p.id === 'itrf14' ? 'ITRF2014 (or IGS14, IGS20)' : `${p.name} fixed (${p.cite})`, p.id));
  const og = document.createElement('optgroup');
  og.label = 'Plate fixed (GSRM v2.1)';
  for (const p of PLATES) og.appendChild(new Option(`${p.name} fixed (${p.code})`, p.id));
  select.appendChild(og);
}

/** One row per dataset: show/hide, colour, name and size, frame (uploads), remove (uploads). */
function buildSetList() {
  const list = $('setlist');
  list.textContent = '';
  for (const s of sets) {
    const row = document.createElement('div');
    row.className = 'setrow';
    row.dataset.key = s.key;
    row.innerHTML = `<label class="chk"><input type="checkbox" class="son"> <span class="sname"></span></label>
      <input type="color" class="scolor" aria-label="Colour">
      ${s.bundled ? '' : '<button class="btn small sdel" aria-label="Remove">✕</button>'}
      <div class="ssub"></div>
      ${s.bundled ? '' : '<select class="sframe" aria-label="Frame of the file"></select>'}`;
    row.querySelector('.sname').textContent = s.label;
    const on = row.querySelector('.son'), col = row.querySelector('.scolor');
    on.checked = s.on;
    col.value = s.color;
    on.addEventListener('change', () => showSet(s, on.checked));
    col.addEventListener('input', () => {
      s.color = col.value;
      if (s.bundled) { settings.sets[s.key].color = s.color; save(); }
      velLayer.redraw(); refreshLegend(); refreshPopup();
    });
    if (!s.bundled) {
      const fr = row.querySelector('.sframe');
      frameOptions(fr);
      fr.value = s.frame;
      fr.addEventListener('change', () => { s.frame = fr.value; rebuild(); });
      row.querySelector('.sdel').addEventListener('click', () => {
        sets.splice(sets.indexOf(s), 1);
        buildSetList();
        rebuild();
      });
    }
    list.appendChild(row);
  }
  refreshSetList();
}

function refreshSetList() {
  for (const row of $('setlist').children) {
    const s = sets.find((x) => x.key === row.dataset.key);
    if (!s) continue;
    row.classList.toggle('off', !s.on);
    row.querySelector('.ssub').textContent = s.loading ? 'Loading…'
      : s.raw ? `${s.raw.n.toLocaleString('en')} sites · ${s.frameText || frameName(s.frame)}`
        : s.error ? `Could not load (${s.error})` : (s.bundled ? `${s.name}` : '');
  }
}

const frameName = (id) => {
  const p = preset(id);
  return !p ? id : p.id === 'itrf14' ? 'ITRF2014' : `${p.name} fixed`;
};

const refreshers = [];
function buildControls() {
  buildFrameButtons();
  const ps = $('plateselect');
  ps.add(new Option('Other plate (GSRM v2.1)…', ''));
  for (const p of PLATES) ps.add(new Option(`${p.name} (${p.code})`, p.id));
  ps.addEventListener('change', () => { if (ps.value) selectFrame(ps.value); });
  const custom = (key) => (v) => setPoleValue(key, v);
  const poleRows = $('polerows');
  refreshers.push(sliderRow(poleRows, { key: 'lat', label: 'Lat', unit: '°N', smin: -90, smax: 90, sstep: 0.01,
    nstep: 0.001, min: -90, max: 90, get: () => settings.pole.lat, set: custom('lat'),
    format: (v) => +v.toFixed(3) }));
  refreshers.push(sliderRow(poleRows, { key: 'lon', label: 'Lon', unit: '°E', smin: -180, smax: 180, sstep: 0.01,
    nstep: 0.001, min: -360, max: 360, get: () => settings.pole.lon, set: custom('lon'),
    format: (v) => +v.toFixed(3) }));
  refreshers.push(sliderRow(poleRows, { key: 'rate', label: 'Rate', unit: '°/Myr', smin: -1.5, smax: 1.5, sstep: 0.001,
    nstep: 0.001, min: -30, max: 30, get: () => settings.pole.rate, set: custom('rate'),
    format: (v) => +v.toFixed(4) }));
  $('clearfix').addEventListener('click', releaseSite);
  $('boxfit').addEventListener('click', () => startDraw('box'));
  $('lassofit').addEventListener('click', () => startDraw('lasso'));
  $('tapfit').addEventListener('click', () => (editing ? stopEditing() : startEditing()));
  $('fitweighted').addEventListener('change', () => { settings.fitWeighted = $('fitweighted').checked; refit(); save(); });
  drawEvents();

  // vectors
  const vec = $('vecrows');
  refreshers.push(sliderRow(vec, { key: 'scale', label: 'Scale', unit: 'px/mm·yr', smin: -1, smax: 1.7, sstep: 0.01,
    nstep: 0.1, min: 0.05, max: 100, get: () => settings.scale, set: (v) => { settings.scale = v; },
    toSlider: Math.log10, fromSlider: (s) => +Math.pow(10, s).toPrecision(3), format: (v) => +v.toPrecision(3) }));
  refreshers.push(sliderRow(vec, { key: 'sig', label: 'Max σ', unit: 'mm/yr', smin: 0.2, smax: 10, sstep: 0.1,
    nstep: 0.1, min: 0.1, max: 10, get: () => settings.maxSigma, set: (v) => { settings.maxSigma = v; },
    format: (v) => (v >= 10 ? 'all' : +v.toFixed(1)) }));
  const vecUnits = vec.querySelectorAll('.unit');
  vecUnits[0].textContent = '×';
  // the "all" text in a number box: use a text box for Max sigma
  vec.querySelectorAll('input[type=number]')[1].type = 'text';
  vec.querySelectorAll('input[type=text]')[0].inputMode = 'decimal';

  const bind = (id, key) => {
    const el = $(id);
    el.addEventListener('change', () => { settings[key] = el.type === 'checkbox' ? el.checked : el.value; update(); });
  };
  bind('ellipses', 'ellipses'); bind('conf', 'conf'); bind('sitenames', 'siteNames');
  bind('outliers', 'showOutliers');
  bind('labels', 'labels'); bind('borders', 'borders'); bind('plates', 'plates');

  // data
  buildSetList();
  $('upload').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', onFile);
  $('download').addEventListener('click', download);
  for (const p of PROJECTIONS) $('svgproj').add(new Option(p.label, p.id));
  $('svgdl').addEventListener('click', downloadSVG);

  // panel
  const panel = $('panel');
  $('collapse').addEventListener('click', () => {
    const c = panel.classList.toggle('collapsed');
    $('collapse').textContent = c ? '+' : '–';
    $('collapse').setAttribute('aria-expanded', String(!c));
  });
  $('aboutlink').addEventListener('click', (e) => {
    e.preventDefault();
    panel.classList.remove('collapsed');
    $('collapse').textContent = '–';
    panel.classList.toggle('show-about');
    panel.scrollTop = 0;
  });
  $('copylink').addEventListener('click', copyLink);
  $('reset').addEventListener('click', () => { clearTimeout(saveTimer); location.assign(location.pathname + location.search); });
  $('aboutback').addEventListener('click', (e) => { e.preventDefault(); panel.classList.remove('show-about'); });
  $('poledetails').open = !PHONE || settings.frame === 'custom';
  // keep map gestures from starting on the panel
  L.DomEvent.disableClickPropagation(panel);
  L.DomEvent.disableScrollPropagation(panel);
}

function refreshControls() {
  buildFrameButtons();
  for (const b of $('frameseg').children) b.classList.toggle('active', b.dataset.id === settings.frame);
  const plate = PLATES.some((p) => p.id === settings.frame) && !QUICK_PLATES.some(([id]) => id === settings.frame && frameButtonIds.includes(id));
  $('plateselect').value = plate ? settings.frame : '';
  $('plateselect').classList.toggle('active', plate);
  for (const r of refreshers) r();
  $('ellipses').checked = settings.ellipses;
  $('conf').value = settings.conf;
  $('sitenames').checked = settings.siteNames;
  $('outliers').checked = settings.showOutliers;
  $('labels').checked = settings.labels;
  $('borders').checked = settings.borders;
  $('plates').checked = settings.plates;
  $('framenote').textContent = 'Shown relative to: ' + frameLabel();
  $('fixtext').textContent = settings.fixSite != null
    ? `Holding ${fixName()} fixed: moving one slider moves the other two.`
    : 'Tap a site to hold it fixed.';
  $('clearfix').hidden = settings.fixSite == null;
  $('fitweighted').checked = settings.fitWeighted;
  const d = draw.data;
  const shown = d && draw.visible ? draw.visible.reduce((a, b) => a + b, 0) : 0;
  const nsets = d && d.ranges ? d.ranges.length : 0;
  const nout = d && d.outlier ? d.outlier.reduce((a, x) => a + (x ? 1 : 0), 0) : 0;
  $('outlierrow').hidden = !nout;
  $('outliercount').textContent = nout ? `(${nout.toLocaleString('en')} flagged${settings.showOutliers ? '' : ', hidden'})` : '';
  $('datanote').textContent = !d ? 'Loading…' : !d.n ? 'No data shown: tick a dataset below or upload one.'
    : `${d.n.toLocaleString('en')} sites${nsets > 1 ? ` in ${nsets} datasets` : ''}${shown < d.n ? `, ${shown.toLocaleString('en')} in view` : ''}.`;
  refreshSetList();
}

// ------------------------------------------------------------------ legend

function niceLength(scale) {
  const options = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
  let best = options[0];
  for (const v of options) if (v * scale <= 100) best = v;
  return best;
}

function refreshLegend() {
  const div = legend.getContainer();
  if (!div) return;
  const v = niceLength(settings.scale), len = v * settings.scale;
  const canvas = div.querySelector('canvas');
  const dpr = window.devicePixelRatio || 1, w = Math.ceil(len + 12), h = 14;
  canvas.width = w * dpr; canvas.height = h * dpr;
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const y = h / 2, x0 = 3, x1 = 3 + len, hl = Math.min(9, 0.45 * len);
  ctx.strokeStyle = ctx.fillStyle = '#f0f0f2';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1 - hl * 0.8, y); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x1 - hl, y - hl * 0.42); ctx.lineTo(x1 - hl, y + hl * 0.42); ctx.fill();
  ctx.beginPath(); ctx.arc(x0, y, 2.4, 0, 2 * Math.PI); ctx.fill();
  div.querySelector('.lval').textContent = `${v} mm/yr`;
  div.querySelector('.lell').textContent = settings.ellipses
    ? `Ellipses: ${settings.conf === '1' ? '1σ' : '95% confidence'}` : '';
  div.querySelector('.lframe').textContent = frameLabel();
  const ls = div.querySelector('.lsets'), shownSets = draw.data && draw.data.ranges ? draw.data.ranges.map((r) => r.set) : [];
  ls.textContent = '';
  if (shownSets.length > 1) {
    for (const s of shownSets) {
      const row = document.createElement('div');
      row.innerHTML = '<span class="sw"></span> <span class="t"></span>';
      row.firstChild.style.background = s.color;
      row.lastChild.textContent = s.label;
      ls.appendChild(row);
    }
  }
}

// ------------------------------------------------------------------ popups

let popup = null;
map.on('click', (e) => {
  const hit = hitTest(draw, map.latLngToLayerPoint(e.latlng), PHONE ? 26 : 18);
  const i = hit ? hit.i : null;
  if (editing) { if (i != null) toggleSite(i); return; } // taps choose sites for the fit
  draw.selected = i;
  velLayer.redraw();
  if (i == null) { if (popup) map.closePopup(popup); return; }
  // keep the popup clear of the legend and scale (top left on phones; taller with several datasets)
  const lg = map.getContainer().querySelector('.leaflet-top.leaflet-left').getBoundingClientRect();
  const top = map.getContainer().getBoundingClientRect().top;
  const padTop = PHONE ? Math.max(60, lg.bottom - top + 10) : 60;
  // and above the bottom sheet on phones
  const sheet = $('panel').getBoundingClientRect(), mapBottom = map.getContainer().getBoundingClientRect().bottom;
  const padBottom = PHONE ? Math.max(20, mapBottom - sheet.top + 10) : 10;
  popup = L.popup({ autoPanPaddingTopLeft: [10, padTop], autoPanPaddingBottomRight: [10, padBottom], maxWidth: 260 })
    .setLatLng([draw.data.lat[i], draw.data.lon[i] + 360 * hit.k]) // on the copy of the world tapped
    .setContent(popupContent(i))
    .openOn(map);
  popup.on('remove', () => { if (draw.selected === i) { draw.selected = null; velLayer.redraw(); } });
});

/**
 * Indices of the sites that are the same station as site i: the same name
 * (letters and digits, any case) within 2 km, in any dataset, i first.
 */
function sameStation(i) {
  const d = draw.data, k = d.norm[i], out = [i];
  const cl = Math.cos(d.lat[i] * Math.PI / 180);
  for (let j = 0; j < d.n; j++) {
    if (j === i || d.norm[j] !== k) continue;
    const km = 111.2 * Math.hypot((d.lon[j] - d.lon[i]) * cl, d.lat[j] - d.lat[i]);
    if (km < 2) out.push(j);
  }
  return out;
}

function popupContent(i) {
  const d = draw.data, v = draw.vel;
  const f = (x, n = 2) => (x < 0 ? '−' : '') + Math.abs(x).toFixed(n);
  const fixed = settings.fixSite === siteKey(d, i) && !(fit && fit.held);
  const inFit = !!(fit && fit.idx.includes(i));
  const el = document.createElement('div');
  el.className = 'pop';
  el.innerHTML = `<b class="site"></b> <span class="coords">${d.lon[i].toFixed(3)}°E, ${d.lat[i].toFixed(3)}°N</span>
    <div class="entries"></div>
    <div class="pbtns"><button class="hold ${fixed ? 'off' : ''}">${fixed ? 'Release this site' : 'Hold this site fixed'}</button>
    <button class="fitbtn off">${inFit ? 'Remove from fit' : 'Add to fit'}</button></div>`;
  el.querySelector('.site').textContent = d.site[i];
  const box = el.querySelector('.entries');
  const twins = sameStation(i);
  for (const j of twins) {
    const set = d.ranges.find((r) => j >= r.start && j < r.end).set;
    const speed = Math.hypot(v.ve[j], v.vn[j]);
    const az = (Math.atan2(v.ve[j], v.vn[j]) * 180 / Math.PI + 360) % 360;
    const entry = document.createElement('div');
    entry.className = 'entry';
    // one velocity: a row each for east, north, speed; several: two lines each, to fit a phone
    entry.innerHTML = `<div class="src"><span class="sw"></span> <span class="t"></span></div>` + (twins.length === 1
      ? `<table>
        <tr><td>East</td><td class="n">${f(v.ve[j])}</td><td>± ${d.se[j].toFixed(2)}</td></tr>
        <tr><td>North</td><td class="n">${f(v.vn[j])}</td><td>± ${d.sn[j].toFixed(2)}</td></tr>
        <tr><td>Speed</td><td class="n">${speed.toFixed(2)}</td><td>mm/yr, toward ${az.toFixed(0)}°</td></tr>
      </table>`
      : `<table>
        <tr><td>E</td><td class="n">${f(v.ve[j])}</td><td>± ${d.se[j].toFixed(2)}</td>
          <td>N</td><td class="n">${f(v.vn[j])}</td><td>± ${d.sn[j].toFixed(2)}</td></tr>
        <tr><td colspan="6">${speed.toFixed(2)} mm/yr toward ${az.toFixed(0)}°</td></tr>
      </table>`);
    entry.querySelector('.sw').style.background = set.color;
    // the dataset, and the paper or time span when the dataset has more than one source
    const src = d.source[j];
    entry.querySelector('.t').textContent = src && src !== set.name ? `${set.label}: ${src}` : `${set.label}: ${set.name}`;
    if (j !== i && d.site[j] !== d.site[i]) entry.querySelector('.t').textContent += ` (as ${d.site[j]})`;
    if (d.outlier[j]) {
      const w = document.createElement('div');
      w.className = 'outl';
      w.textContent = `Flagged as an outlier: ${d.outlier[j]}`;
      entry.appendChild(w);
    }
    box.appendChild(entry);
  }
  if (twins.length > 1) el.classList.add('multi');
  // stopPropagation: these handlers replace the popup's content, and Leaflet
  // would then not see that the click came from the popup and pass it to the map
  el.querySelector('.hold').addEventListener('click', (e) => {
    e.stopPropagation();
    if (fixed) releaseSite();
    else holdSite(i);
  });
  el.querySelector('.fitbtn').addEventListener('click', (e) => { e.stopPropagation(); toggleSite(i); });
  return el;
}

function refreshPopup() {
  if (popup && popup.isOpen() && draw.selected != null) popup.setContent(popupContent(draw.selected));
}

// ------------------------------------------------------------------ data

/**
 * Combine the datasets that are shown into draw.data, every velocity moved
 * to ITRF2014 (v + w_D x r, w_D the dataset's frame), so frame changes, fits
 * and fixed sites work on all of them at once. Drawn in this order: global
 * first, regional sets and uploads on top.
 */
function rebuild() {
  const rank = (s) => ({ global: 0, china: 1, default: 2 })[s.key] ?? 3;
  const shown = sets.filter((s) => s.on && s.raw && s.raw.n).sort((a, b) => rank(a) - rank(b));
  const n = shown.reduce((a, s) => a + s.raw.n, 0);
  const d = {
    site: new Array(n), source: new Array(n), outlier: new Array(n), tag: new Array(n), norm: new Array(n),
    lon: new Float64Array(n), lat: new Float64Array(n), ve: new Float64Array(n), vn: new Float64Array(n),
    se: new Float64Array(n), sn: new Float64Array(n), rho: new Float64Array(n),
    hasSource: true, hasRho: shown.some((s) => s.raw.hasRho), hasOutlier: shown.some((s) => s.raw.hasOutlier),
    n, ranges: [],
  };
  let k = 0;
  for (const s of shown) {
    const r = s.raw, start = k;
    if (!s.factors) s.factors = siteFactors(r.lon, r.lat);
    const p = preset(s.frame);
    const it = transform(r, s.factors, poleToVector(p.lat, p.lon, p.rate), ZERO,
      { ve: new Float64Array(r.n), vn: new Float64Array(r.n) });
    for (let i = 0; i < r.n; i++, k++) {
      d.site[k] = r.site[i]; d.source[k] = r.source[i] || s.name; d.tag[k] = s.key;
      d.outlier[k] = (r.outlier && r.outlier[i]) || '';
      d.norm[k] = r.site[i].toUpperCase().replace(/[^A-Z0-9]/g, '');
      d.lon[k] = r.lon[i]; d.lat[k] = r.lat[i]; d.ve[k] = it.ve[i]; d.vn[k] = it.vn[i];
      d.se[k] = r.se[i]; d.sn[k] = r.sn[i]; d.rho[k] = r.rho[i];
    }
    d.ranges.push({ set: s, start, end: k, get color() { return s.color; } });
  }
  draw.data = d;
  draw.vel = { ve: new Float64Array(n), vn: new Float64Array(n) };
  draw.selected = null;
  clearFit();
  if (popup) map.closePopup(popup);
  factors = siteFactors(d.lon, d.lat);
  update();
}

/** Show or hide a dataset, loading a bundled one the first time. */
async function showSet(s, on) {
  s.on = on;
  if (s.bundled) { settings.sets[s.key].on = on; save(); }
  if (on && !s.raw && s.bundled) await loadSet(s);
  rebuild();
}

async function loadSet(s, fitAfter = false) {
  const msg = $('datamsg');
  s.loading = true; s.error = null;
  refreshSetList();
  try {
    const r = await fetch(s.url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    s.raw = parseVelocities(text);
    if (s.key === 'global') {
      const dated = (text.match(/file dated (\d{4}-\d\d-\d\d)/) || [])[1];
      msg.textContent = `NGL MIDAS velocities of ${dated || 'the bundled date'}; IGS20, used as ITRF2014. Zoom in to see arrows clearly.`;
      msg.className = 'msg';
    }
  } catch (err) {
    s.error = err.message;
    msg.textContent = `Could not load ${s.label} (${err.message}).`;
    msg.className = 'msg err';
  }
  s.loading = false;
  refreshSetList();
  if (fitAfter && s.raw) fitData(s.raw);
}

async function onFile(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const msg = $('datamsg');
  try {
    const d = parseVelocities(await file.text());
    if (!d.n) throw new Error('no rows with the columns site, lon, lat, ve, vn, se, sn');
    // uploaded solutions are most often in ITRF; the user can change it
    const s = { key: `upload${++uploads}`, label: file.name, name: file.name, frame: 'itrf14',
      color: UPLOAD_COLORS[(uploads - 1) % UPLOAD_COLORS.length], on: true, raw: d, bundled: false };
    sets.push(s);
    buildSetList();
    rebuild();
    if (d.format !== 'midas') fitData(d);
    const bad = d.bad.length ? ` Skipped ${d.bad.length} line${d.bad.length > 1 ? 's' : ''} (first: line ${d.bad[0].line}, ${d.bad[0].reason}).` : '';
    msg.textContent = d.format === 'midas'
      ? `Read ${d.n} sites from a MIDAS file.${bad} Its frame is taken as ITRF2014 (right for IGS14 and IGS20; change it below for a plate-fixed MIDAS file).`
      : `Loaded ${d.n} sites${d.hasRho ? ' with correlations' : ''}.${bad} Set its frame below to the frame the velocities are in.`;
    msg.className = 'msg';
  } catch (err) {
    msg.textContent = `Could not read ${file.name}: ${err.message}.`;
    msg.className = 'msg err';
  }
}

function download() {
  if (!draw.data) return;
  const blob = new Blob([toCSV(draw.data, draw.vel, frameLabel())], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const tag = fit ? 'fit' : settings.frame;
  const shown = draw.data.ranges.map((r) => r.set);
  const base = shown.length === 1 ? shown[0].name.replace(/\.[^.]+$/, '') : 'velocities';
  a.download = `${base.replace(/[^\w-]+/g, '_')}_${tag}${settings.fixSite ? '_fix-' + fixName().replace(/\W+/g, '') : ''}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function saveFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** The arrows in view as an SVG, in the projection chosen, with a graticule (js/svg.js). */
function downloadSVG() {
  if (!draw.data || !draw.visible) return;
  const msg = $('datamsg');
  const b = map.getBounds(), size = map.getSize();
  const view = { west: b.getWest(), east: b.getEast(), south: Math.max(b.getSouth(), -85), north: Math.min(b.getNorth(), 85) };
  const shown = draw.data.ranges.map((r) => r.set);
  let r;
  try {
    r = buildSVG({ data: draw.data, vel: draw.vel, visible: draw.visible, view, projection: $('svgproj').value,
      width: size.x, scale: settings.scale, ellipses: settings.ellipses, conf: CONFIDENCE[settings.conf] || 1,
      confLabel: settings.conf === '1' ? '1σ' : '95% confidence', siteNames: settings.siteNames,
      showOutliers: settings.showOutliers, scaleValue: niceLength(settings.scale), frameLabel: frameLabel(),
      title: `GNSS velocities: ${shown.map((s) => s.name).join('; ')}`, date: new Date().toISOString().slice(0, 10) });
  } catch (e) {
    msg.textContent = e.message;
    msg.className = 'msg err';
    return;
  }
  if (!r.count) { msg.textContent = 'No sites in view to export.'; msg.className = 'msg err'; return; }
  msg.textContent = `SVG: ${r.count} sites, ${r.proj.name.replace(/ \(.*/, '')}.`;
  msg.className = 'msg';
  const base = shown.length === 1 ? shown[0].name.replace(/\.[^.]+$/, '') : 'velocities';
  saveFile(new Blob([r.svg], { type: 'image/svg+xml' }),
    `${base.replace(/[^\w-]+/g, '_')}_${fit ? 'fit' : settings.frame}_${r.proj.id === 'utm' ? 'utm' + r.proj.zone + (r.proj.south ? 'S' : 'N') : r.proj.id}.svg`);
}

// ------------------------------------------------------------------ start

buildControls();
update();
(async () => {
  const first = sets.filter((s) => s.on);
  await Promise.all(first.map((s) => loadSet(s)));
  rebuild();
  if (!settings.view) fitData();
})();
map.on('moveend', refreshControls);

// test hook (read-only use by test/check.mjs)
window.__app = { map, settings, draw, update, selectFrame, sets, showSet, get fit() { return fit; }, CONFIDENCE };
