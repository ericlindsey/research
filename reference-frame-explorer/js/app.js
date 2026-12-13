// Reference frame explorer: the page controller. Map, controls, frames, data, popups.

/* global L */
import { PRESETS, PLATES, preset, poleToVector, vectorToPole, poleSigmas, siteFactors, transform, fitRotation,
  fixedLine, projectOnLine, solveOnLine } from './frames.js';
import { parseVelocities, toCSV, siteKey } from './data.js';
import { hillshadeLayer } from './hillshade.js';
import { CanvasOverlay, basemapDrawer, velocityDrawer, hitTest, pointInPolygon, CONFIDENCE } from './layers.js';

const DATASETS = {
  default: {
    url: 'data/default-velocities.csv',
    name: 'Panda & Lindsey (2024) + Lindsey et al. (2023)',
    frame: 'india',
  },
  // NGL sends no CORS header, so the browser cannot read geodesy.unr.edu
  // directly: this is a copy made by tools/update-midas.py (IGS20, used as ITRF2014)
  global: {
    url: 'data/midas-igs20.csv',
    name: 'NGL MIDAS, IGS20 (global)',
    frame: 'itrf14',
  },
};
const STORE = 'reference-frame-explorer/settings/v1';
const OLD_STORE = 'gnss-velocities/settings/v1'; // the app's name until v0.6
const PHONE = window.matchMedia('(max-width: 640px)').matches;
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ state

const settings = Object.assign({
  frame: 'india',            // preset or plate id, or 'custom'
  data: 'default',           // which bundled dataset: 'default' or 'global'
  pole: { lat: 50.82, lon: 9.28, rate: 0.538 },
  fixSite: null,             // siteKey (name@lon,lat) of the site the frame holds at rest
  fitWeighted: true,         // weight the box fit by the sites' uncertainties
  scale: PHONE ? 0.7 : 2,    // px per mm/yr (phones see a wider area per pixel)
  ellipses: true,
  conf: '1',
  maxSigma: 10,              // >= 10 means show all
  siteNames: false,
  labels: true,
  borders: true,
  plates: true,
  view: null,                // {lat, lon, zoom}
}, load());
if (!preset(settings.frame) && settings.frame !== 'custom') settings.frame = 'india';
if (!DATASETS[settings.data]) settings.data = 'default';
delete settings.trans;       // v0.2 had a translation; it is not a frame change

const draw = {               // what the velocity layer reads
  data: null, vel: null, scale: settings.scale, ellipses: settings.ellipses, conf: settings.conf,
  maxSigma: Infinity, siteNames: settings.siteNames, selected: null, fixSite: null, fitSet: null,
};
let fit = null;              // the sites chosen for a fit: {idx, res, held}, until the frame changes
let dataset = { name: '', frame: DATASETS[settings.data].frame, key: settings.data };
let factors = null;

function load() {
  try { return JSON.parse(localStorage.getItem(STORE) || localStorage.getItem(OLD_STORE)) || {}; } catch { return {}; }
}
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* private mode */ }
  }, 300);
}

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
    div.innerHTML = '<div class="lval"></div><canvas></canvas><div class="lell"></div><div class="lframe"></div>';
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

/** Fit the map to the data, leaving room for the panel. */
function fitData() {
  const d = draw.data;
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

function frameVector(id) {
  const p = id === 'custom' ? settings.pole : preset(id);
  return poleToVector(p.lat, p.lon, p.rate);
}

const poleVector = () => poleToVector(settings.pole.lat, settings.pole.lon, settings.pole.rate);
const rateSign = () => (settings.pole.rate < 0 ? -1 : 1);
const setPoleVector = (w, sign = rateSign()) => { settings.pole = vectorToPole(w, sign); };

/** The fixed site's index and the line of frames that hold it at rest, or null. */
function fixLine() {
  const d = draw.data;
  if (!d || settings.fixSite == null) return null;
  const i = findSite(d, settings.fixSite);
  if (i < 0) return null;
  return { i, line: fixedLine(d.lon[i], d.lat[i], d.ve[i], d.vn[i], frameVector(dataset.frame)) };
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
    transform(d, factors, frameVector(dataset.frame), poleVector(), draw.vel);
  }
  draw.scale = settings.scale;
  draw.ellipses = settings.ellipses;
  draw.conf = settings.conf;
  draw.maxSigma = settings.maxSigma >= 10 ? Infinity : settings.maxSigma;
  draw.siteNames = settings.siteNames;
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
  const wF = frameVector(dataset.frame).map((x, k) => x + res.w[k]);
  setPoleVector(wF, 1);
  fit.res = res;
  update();
  // Weighted: formal uncertainties, scaled by sqrt(chi2/dof) when the misfit
  // is larger than the data uncertainties explain (chi2/dof > 1).
  const chi2nu = res.dof > 0 ? res.chi2 / res.dof : NaN;
  const scaled = settings.fitWeighted && chi2nu > 1;
  const [sl, so, sr] = poleSigmas(wF, scaled ? res.cov.map((x) => x * chi2nu) : res.cov);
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
    if (pointInPolygon(p.x, p.y, poly)) idx.push(i);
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
  return -1;
}
const fixName = () => (settings.fixSite || '').split('@')[0];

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

const refreshers = [];
function buildControls() {
  // frame buttons
  const seg = $('frameseg');
  for (const p of [...PRESETS, { id: 'custom', name: 'Custom' }]) {
    const b = document.createElement('button');
    b.textContent = p.name;
    b.dataset.id = p.id;
    b.addEventListener('click', () => selectFrame(p.id));
    seg.appendChild(b);
  }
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
  bind('labels', 'labels'); bind('borders', 'borders'); bind('plates', 'plates');

  // data
  const df = $('dataframe');
  for (const p of PRESETS) df.add(new Option(p.id === 'itrf14' ? 'ITRF2014 (or IGS20)' : `${p.name} fixed (${p.cite})`, p.id));
  const og = document.createElement('optgroup');
  og.label = 'Plate fixed (GSRM v2.1)';
  for (const p of PLATES) og.appendChild(new Option(`${p.name} fixed (${p.code})`, p.id));
  df.appendChild(og);
  df.addEventListener('change', () => { dataset.frame = df.value; if (fit) refit(); else update(); });
  $('upload').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', onFile);
  $('defaultdata').addEventListener('click', () => loadDataset('default', true));
  $('globaldata').addEventListener('click', () => loadDataset('global', false));
  $('download').addEventListener('click', download);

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
  $('aboutback').addEventListener('click', (e) => { e.preventDefault(); panel.classList.remove('show-about'); });
  $('poledetails').open = !PHONE || settings.frame === 'custom';
  // keep map gestures from starting on the panel
  L.DomEvent.disableClickPropagation(panel);
  L.DomEvent.disableScrollPropagation(panel);
}

function refreshControls() {
  for (const b of $('frameseg').children) b.classList.toggle('active', b.dataset.id === settings.frame);
  const plate = PLATES.some((p) => p.id === settings.frame);
  $('plateselect').value = plate ? settings.frame : '';
  $('plateselect').classList.toggle('active', plate);
  for (const r of refreshers) r();
  $('ellipses').checked = settings.ellipses;
  $('conf').value = settings.conf;
  $('sitenames').checked = settings.siteNames;
  $('labels').checked = settings.labels;
  $('borders').checked = settings.borders;
  $('plates').checked = settings.plates;
  $('dataframe').value = dataset.frame;
  $('framenote').textContent = 'Shown relative to: ' + frameLabel();
  $('fixtext').textContent = settings.fixSite != null
    ? `Holding ${fixName()} fixed: moving one slider moves the other two.`
    : 'Tap a site to hold it fixed.';
  $('clearfix').hidden = settings.fixSite == null;
  $('fitweighted').checked = settings.fitWeighted;
  const d = draw.data;
  const shown = d && draw.visible ? draw.visible.reduce((a, b) => a + b, 0) : 0;
  $('datanote').textContent = d
    ? `${dataset.name}: ${d.n.toLocaleString('en')} sites${shown < d.n ? `, ${shown.toLocaleString('en')} in view` : ''}.` : 'Loading…';
  $('defaultdata').classList.toggle('active', dataset.key === 'default');
  $('globaldata').classList.toggle('active', dataset.key === 'global');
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
}

// ------------------------------------------------------------------ popups

let popup = null;
map.on('click', (e) => {
  const i = hitTest(draw, map.latLngToLayerPoint(e.latlng), PHONE ? 26 : 18);
  if (editing) { if (i != null) toggleSite(i); return; } // taps choose sites for the fit
  draw.selected = i;
  velLayer.redraw();
  if (i == null) { if (popup) map.closePopup(popup); return; }
  popup = L.popup({ autoPanPaddingTopLeft: [10, 60], autoPanPaddingBottomRight: [10, PHONE ? 20 : 10], maxWidth: 260 })
    .setLatLng([draw.data.lat[i], draw.data.lon[i]])
    .setContent(popupContent(i))
    .openOn(map);
  popup.on('remove', () => { if (draw.selected === i) { draw.selected = null; velLayer.redraw(); } });
});

function popupContent(i) {
  const d = draw.data, v = draw.vel;
  const f = (x, n = 2) => (x < 0 ? '−' : '') + Math.abs(x).toFixed(n);
  const speed = Math.hypot(v.ve[i], v.vn[i]);
  const az = (Math.atan2(v.ve[i], v.vn[i]) * 180 / Math.PI + 360) % 360;
  const fixed = settings.fixSite === siteKey(d, i) && !(fit && fit.held);
  const inFit = !!(fit && fit.idx.includes(i));
  const el = document.createElement('div');
  el.className = 'pop';
  el.innerHTML = `<b class="site"></b> <span class="coords">${d.lon[i].toFixed(3)}°E, ${d.lat[i].toFixed(3)}°N</span>
    <table>
      <tr><td>East</td><td class="n">${f(v.ve[i])}</td><td>± ${d.se[i].toFixed(2)}</td></tr>
      <tr><td>North</td><td class="n">${f(v.vn[i])}</td><td>± ${d.sn[i].toFixed(2)}</td></tr>
      <tr><td>Speed</td><td class="n">${speed.toFixed(2)}</td><td>mm/yr, toward ${az.toFixed(0)}°</td></tr>
    </table>
    <div class="src"></div>
    <button class="hold ${fixed ? 'off' : ''}">${fixed ? 'Release this site' : 'Hold this site fixed'}</button>
    <button class="fitbtn off">${inFit ? 'Remove from fit' : 'Add to fit'}</button>`;
  el.querySelector('.site').textContent = d.site[i];
  el.querySelector('.src').textContent = d.source[i] ? `Source: ${d.source[i]}` : '';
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

function setData(d, name, frame, key) {
  draw.data = d;
  draw.vel = { ve: new Float64Array(d.n), vn: new Float64Array(d.n) };
  draw.selected = null;
  clearFit();
  if (popup) map.closePopup(popup);
  factors = siteFactors(d.lon, d.lat);
  dataset = { name, frame, key };
  update();
}

/** Load a bundled dataset ('default' or 'global'); `fit` zooms the map to it. */
async function loadDataset(key, fit) {
  const msg = $('datamsg'), ds = DATASETS[key];
  msg.textContent = key === 'global' ? 'Loading the global velocities (0.6 MB)…' : '';
  msg.className = 'msg';
  try {
    const r = await fetch(ds.url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    const d = parseVelocities(text);
    setData(d, ds.name, ds.frame, key);
    settings.data = key;
    save();
    const dated = (text.match(/file dated (\d{4}-\d\d-\d\d)/) || [])[1];
    msg.textContent = key === 'global'
      ? `NGL MIDAS velocities of ${dated || 'the bundled date'}; IGS20, used as ITRF2014. Zoom in to see arrows clearly.`
      : '';
    if (fit) fitData();
  } catch (err) {
    msg.textContent = `Could not load the ${key === 'global' ? 'global' : 'default'} data (${err.message}).`;
    msg.className = 'msg err';
  }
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
    setData(d, file.name, 'itrf14', 'upload');
    if (d.format !== 'midas') fitData();
    const bad = d.bad.length ? ` Skipped ${d.bad.length} line${d.bad.length > 1 ? 's' : ''} (first: line ${d.bad[0].line}, ${d.bad[0].reason}).` : '';
    msg.textContent = d.format === 'midas'
      ? `Read ${d.n} sites from a MIDAS file.${bad} Its frame is taken as ITRF2014 (right for IGS14 and IGS20; change “Frame of file” for a plate-fixed MIDAS file).`
      : `Loaded ${d.n} sites${d.hasRho ? ' with correlations' : ''}.${bad} Set “Frame of file” to the frame the velocities are in.`;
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
  a.download = `${dataset.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_')}_${tag}${settings.fixSite ? '_fix-' + fixName().replace(/\W+/g, '') : ''}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------------ start

buildControls();
update();
loadDataset(settings.data, !settings.view);
map.on('moveend', refreshControls);

// test hook (read-only use by test/check.mjs)
window.__app = { map, settings, draw, update, selectFrame, get dataset() { return dataset; }, get fit() { return fit; }, CONFIDENCE };
