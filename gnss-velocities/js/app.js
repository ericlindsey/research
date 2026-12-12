// GNSS velocities: the page controller. Map, controls, frames, data, popups.

/* global L */
import { PRESETS, preset, poleToVector, siteFactors, transform } from './frames.js';
import { parseVelocities, toCSV, siteKey } from './data.js';
import { hillshadeLayer } from './hillshade.js';
import { CanvasOverlay, basemapDrawer, velocityDrawer, hitTest, CONFIDENCE } from './layers.js';

const DEFAULT_DATA = {
  url: 'data/default-velocities.csv',
  name: 'Panda & Lindsey (2024) + Lindsey et al. (2023)',
  frame: 'india',
};
const STORE = 'gnss-velocities/settings/v1';
const PHONE = window.matchMedia('(max-width: 640px)').matches;
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ state

const settings = Object.assign({
  frame: 'india',            // preset id or 'custom'
  pole: { lat: 50.82, lon: 9.28, rate: 0.538 },
  trans: [0, 0],             // mm/yr east, north
  fixSite: null,             // siteKey (name@lon,lat) the frame is fixed on (translation follows it)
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

const draw = {               // what the velocity layer reads
  data: null, vel: null, scale: settings.scale, ellipses: settings.ellipses, conf: settings.conf,
  maxSigma: Infinity, siteNames: settings.siteNames, selected: null, fixSite: null,
};
let dataset = { name: '', frame: DEFAULT_DATA.frame, isDefault: true };
let factors = null;

function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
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

/** Recompute the velocities in the chosen frame and redraw. */
function update() {
  const d = draw.data;
  if (d && d.n) {
    const wData = frameVector(dataset.frame);
    const wFrame = poleToVector(settings.pole.lat, settings.pole.lon, settings.pole.rate);
    let fix = settings.fixSite == null ? -1 : findSite(d, settings.fixSite);
    if (settings.fixSite != null && fix < 0) settings.fixSite = null;
    if (fix >= 0) {
      // translation that brings the fixed site to rest after the rotation
      const one = { ve: new Float64Array(1), vn: new Float64Array(1) };
      transform({ ve: [d.ve[fix]], vn: [d.vn[fix]] }, factors.subarray(6 * fix, 6 * fix + 6), wData, wFrame, [0, 0], one);
      settings.trans = [one.ve[0], one.vn[0]];
    }
    transform(d, factors, wData, wFrame, settings.trans, draw.vel);
    draw.fixSite = fix >= 0 ? fix : null;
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
  else if (pr) s = `${pr.name} fixed (${pr.cite})`;
  else s = `Custom pole ${fmt(p.lat, 2)}°N ${fmt(p.lon, 2)}°E ${fmt(p.rate, 3)}°/Myr`;
  if (settings.fixSite != null) s += `, translated to fix ${fixName()}`;
  else if (settings.trans[0] || settings.trans[1]) {
    s += `, minus ${fmt(settings.trans[0], 1)} E ${fmt(settings.trans[1], 1)} N mm/yr`;
  }
  return s;
}

function selectFrame(id) {
  settings.frame = id;
  if (id !== 'custom') {
    const p = preset(id);
    settings.pole = { lat: p.lat, lon: p.lon, rate: p.rate };
    settings.trans = [0, 0];
    settings.fixSite = null;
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
  const custom = (fn) => (v) => { fn(v); settings.frame = 'custom'; };
  const poleRows = $('polerows');
  refreshers.push(sliderRow(poleRows, { key: 'lat', label: 'Lat', unit: '°N', smin: -90, smax: 90, sstep: 0.01,
    nstep: 0.001, min: -90, max: 90, get: () => settings.pole.lat, set: custom((v) => { settings.pole.lat = v; }),
    format: (v) => +v.toFixed(3) }));
  refreshers.push(sliderRow(poleRows, { key: 'lon', label: 'Lon', unit: '°E', smin: -180, smax: 180, sstep: 0.01,
    nstep: 0.001, min: -360, max: 360, get: () => settings.pole.lon, set: custom((v) => { settings.pole.lon = v; }),
    format: (v) => +v.toFixed(3) }));
  refreshers.push(sliderRow(poleRows, { key: 'rate', label: 'Rate', unit: '°/Myr', smin: -1.5, smax: 1.5, sstep: 0.001,
    nstep: 0.001, min: -10, max: 10, get: () => settings.pole.rate, set: custom((v) => { settings.pole.rate = v; }),
    format: (v) => +v.toFixed(4) }));
  const transRows = $('transrows');
  const trans = (k) => (v) => { settings.trans[k] = v; settings.fixSite = null; };
  refreshers.push(sliderRow(transRows, { key: 'te', label: 'East', unit: 'mm/yr', smin: -60, smax: 60, sstep: 0.1,
    nstep: 0.1, min: -500, max: 500, get: () => settings.trans[0], set: trans(0), format: (v) => +v.toFixed(2) }));
  refreshers.push(sliderRow(transRows, { key: 'tn', label: 'North', unit: 'mm/yr', smin: -60, smax: 60, sstep: 0.1,
    nstep: 0.1, min: -500, max: 500, get: () => settings.trans[1], set: trans(1), format: (v) => +v.toFixed(2) }));
  $('clearfix').addEventListener('click', () => { settings.fixSite = null; settings.trans = [0, 0]; update(); });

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
  for (const p of PRESETS) df.add(new Option(p.id === 'itrf14' ? 'ITRF2014' : `${p.name} fixed (${p.cite})`, p.id));
  df.addEventListener('change', () => { dataset.frame = df.value; update(); });
  $('upload').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', onFile);
  $('defaultdata').addEventListener('click', () => loadDefault(true));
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
    ? `Fixed on ${fixName()}.` : 'Tap a site to fix the frame on it.';
  $('clearfix').hidden = settings.fixSite == null && !settings.trans[0] && !settings.trans[1];
  const d = draw.data;
  const shown = d && draw.visible ? draw.visible.reduce((a, b) => a + b, 0) : 0;
  $('datanote').textContent = d
    ? `${dataset.name}: ${d.n} sites${shown < d.n ? `, ${shown} in view` : ''}.` : 'Loading…';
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
  const fixed = settings.fixSite === siteKey(d, i);
  const el = document.createElement('div');
  el.className = 'pop';
  el.innerHTML = `<b class="site"></b> <span class="coords">${d.lon[i].toFixed(3)}°E, ${d.lat[i].toFixed(3)}°N</span>
    <table>
      <tr><td>East</td><td class="n">${f(v.ve[i])}</td><td>± ${d.se[i].toFixed(2)}</td></tr>
      <tr><td>North</td><td class="n">${f(v.vn[i])}</td><td>± ${d.sn[i].toFixed(2)}</td></tr>
      <tr><td>Speed</td><td class="n">${speed.toFixed(2)}</td><td>mm/yr, toward ${az.toFixed(0)}°</td></tr>
    </table>
    <div class="src"></div>
    <button class="${fixed ? 'off' : ''}">${fixed ? 'Unfix this site' : 'Fix the frame on this site'}</button>`;
  el.querySelector('.site').textContent = d.site[i];
  el.querySelector('.src').textContent = d.source[i] ? `Source: ${d.source[i]}` : '';
  el.querySelector('button').addEventListener('click', () => {
    settings.fixSite = fixed ? null : siteKey(d, i);
    if (fixed) settings.trans = [0, 0];
    update();
  });
  return el;
}

function refreshPopup() {
  if (popup && popup.isOpen() && draw.selected != null) popup.setContent(popupContent(draw.selected));
}

// ------------------------------------------------------------------ data

function setData(d, name, frame, isDefault) {
  draw.data = d;
  draw.vel = { ve: new Float64Array(d.n), vn: new Float64Array(d.n) };
  draw.selected = null;
  if (popup) map.closePopup(popup);
  factors = siteFactors(d.lon, d.lat);
  dataset = { name, frame, isDefault };
  update();
}

async function loadDefault(fit) {
  const msg = $('datamsg');
  try {
    const r = await fetch(DEFAULT_DATA.url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = parseVelocities(await r.text());
    setData(d, DEFAULT_DATA.name, DEFAULT_DATA.frame, true);
    msg.textContent = '';
    msg.className = 'msg';
    if (fit) fitData();
  } catch (err) {
    msg.textContent = `Could not load the default data (${err.message}).`;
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
    setData(d, file.name, 'itrf14', false);
    fitData();
    const bad = d.bad.length ? ` Skipped ${d.bad.length} line${d.bad.length > 1 ? 's' : ''} (first: line ${d.bad[0].line}, ${d.bad[0].reason}).` : '';
    msg.textContent = `Loaded ${d.n} sites${d.hasRho ? ' with correlations' : ''}.${bad} Set “Frame of file” to the frame the velocities are in.`;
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
  const tag = settings.frame === 'custom' ? 'custom' : settings.frame;
  a.download = `${dataset.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_')}_${tag}${settings.fixSite ? '_fix-' + fixName().replace(/\W+/g, '') : ''}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------------ start

buildControls();
update();
loadDefault(!settings.view);
map.on('moveend', refreshControls);

// test hook (read-only use by test/check.mjs)
window.__gnss = { map, settings, draw, update, selectFrame, get dataset() { return dataset; }, CONFIDENCE };
