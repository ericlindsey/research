// Canvas overlays drawn on top of the hillshade: the basemap (borders, plate
// boundaries, place names) and the velocity arrows with error ellipses.
//
// CanvasOverlay extends Leaflet's L.Renderer (the base of L.Canvas), which
// already keeps a canvas a little larger than the view (padding), moves and
// scales it during pans and zoom animations, and calls _update() at the end of
// each move. We redraw everything there, in layer-pixel coordinates.

/* global L */
import { ellipse } from './frames.js';

export const CanvasOverlay = L.Renderer.extend({
  options: { padding: 0.25 },

  initialize(draw, options) {
    L.Renderer.prototype.initialize.call(this, options);
    this._draw = draw;
  },
  _initContainer() {
    this._container = document.createElement('canvas');
    this._ctx = this._container.getContext('2d');
  },
  _destroyContainer() {
    L.DomUtil.remove(this._container);
    delete this._container;
    delete this._ctx;
  },
  _update() {
    if (this._map._animatingZoom && this._bounds) return;
    L.Renderer.prototype._update.call(this);
    const b = this._bounds, size = b.getSize(), c = this._container;
    const dpr = window.devicePixelRatio || 1;
    L.DomUtil.setPosition(c, b.min);
    c.width = Math.round(dpr * size.x);
    c.height = Math.round(dpr * size.y);
    c.style.width = size.x + 'px';
    c.style.height = size.y + 'px';
    this.redraw();
  },
  _updatePaths() {},
  redraw() {
    if (!this._map || !this._bounds) return;
    const ctx = this._ctx, b = this._bounds, dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this._container.width, this._container.height);
    ctx.setTransform(dpr, 0, 0, dpr, -b.min.x * dpr, -b.min.y * dpr);
    this._draw(ctx, this._map, b);
  },
});

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// ---------------------------------------------------------------- basemap

/** Projected polylines, cached per zoom level (absolute pixel coordinates). */
function projector(lines) {
  let zoom = null, cache = null;
  return (map) => {
    const z = map.getZoom();
    if (z !== zoom) {
      const scale = 256 * Math.pow(2, z);
      cache = lines.map((ln) => {
        const out = new Float64Array(ln.length);
        for (let i = 0; i < ln.length; i += 2) {
          out[i] = scale * (ln[i] + 180) / 360;
          const s = Math.sin(ln[i + 1] * Math.PI / 180);
          out[i + 1] = scale * (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI));
        }
        return out;
      });
      zoom = z;
    }
    return cache;
  };
}

/** Width of the world in pixels at the map's zoom (one copy of it, 360° of longitude). */
export const worldWidth = (map) => 256 * Math.pow(2, map.getZoom());

/**
 * The copies of the world that can show something in `bounds` (layer pixels):
 * k such that features at x + k·W, for x (copy 0) from xmin to xmax, plus a
 * margin, overlap the bounds. Leaflet repeats the tiles east and west, but an
 * overlay is drawn where it is projected, so we draw it once per copy.
 */
export function worldCopies(map, bounds, xmin, xmax, margin) {
  const W = worldWidth(map), out = [];
  for (let k = Math.ceil((bounds.min.x - xmax - margin) / W); k <= Math.floor((bounds.max.x - xmin + margin) / W); k++) out.push(k);
  return out;
}

function strokeLines(ctx, proj, origin, bounds) {
  const ox = origin.x, oy = origin.y;
  const x0 = bounds.min.x, y0 = bounds.min.y, x1 = bounds.max.x, y1 = bounds.max.y;
  ctx.beginPath();
  for (const ln of proj) {
    // skip lines entirely outside the canvas (cheap bounding test)
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    for (let i = 0; i < ln.length; i += 2) {
      const x = ln[i] - ox, y = ln[i + 1] - oy;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
    if (maxx < x0 || minx > x1 || maxy < y0 || miny > y1) continue;
    ctx.moveTo(ln[0] - ox, ln[1] - oy);
    for (let i = 2; i < ln.length; i += 2) ctx.lineTo(ln[i] - ox, ln[i + 1] - oy);
  }
  ctx.stroke();
}

/** Greedy label placement: returns true and records the box if it is free. */
function placer() {
  const boxes = [];
  return (x, y, w, h) => {
    for (const b of boxes) if (x < b[2] && x + w > b[0] && y < b[3] && y + h > b[1]) return false;
    boxes.push([x, y, x + w, y + h]);
    return true;
  };
}

function haloText(ctx, text, x, y) {
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

export function basemapDrawer(basemap, opts) {
  const borders = projector(basemap.borders);
  const plates = projector(basemap.plates);
  return (ctx, map, bounds) => {
    const origin = map.getPixelOrigin();
    const z = map.getZoom();
    const W = worldWidth(map);
    const copies = worldCopies(map, bounds, -origin.x, W - origin.x, 0); // the world spans 0..W absolute
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (opts.borders) {
      ctx.strokeStyle = 'rgba(70, 70, 80, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      for (const k of copies) strokeLines(ctx, borders(map), { x: origin.x - k * W, y: origin.y }, bounds);
      ctx.setLineDash([]);
    }
    if (opts.plates) {
      ctx.strokeStyle = 'rgba(150, 45, 30, 0.6)';
      ctx.lineWidth = 1.6;
      for (const k of copies) strokeLines(ctx, plates(map), { x: origin.x - k * W, y: origin.y }, bounds);
    }
    if (!opts.labels) return;
    // labels are placed in view (container) coordinates so they avoid each other
    const place = placer();
    const size = map.getSize();
    const tl = map.containerPointToLayerPoint([0, 0]);
    const inView = (p) => p.x > tl.x - 50 && p.x < tl.x + size.x + 50 && p.y > tl.y - 20 && p.y < tl.y + size.y + 20;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = 'rgba(60, 60, 70, 0.85)';
    ctx.textAlign = 'center';
    for (const k of copies) for (const [name, lon, lat, minZ] of basemap.countries) {
      if (minZ > z + 1) continue;
      const p = map.latLngToLayerPoint([lat, lon]).add([k * W, 0]);
      if (!inView(p)) continue;
      const text = name.toUpperCase();
      ctx.letterSpacing = '1.2px';
      const w = ctx.measureText(text).width;
      if (place(p.x - w / 2, p.y - 8, w, 16)) haloText(ctx, text, p.x, p.y);
    }
    ctx.letterSpacing = '0px';
    ctx.textAlign = 'left';
    for (const k of copies) for (const [name, lon, lat, minZ, capital] of basemap.places) {
      if (minZ > z + 1.2) break; // sorted by minZoom
      const p = map.latLngToLayerPoint([lat, lon]).add([k * W, 0]);
      if (!inView(p)) continue;
      ctx.font = `${capital ? 600 : 400} ${capital ? 12 : 11}px ${FONT}`;
      const w = ctx.measureText(name).width;
      if (!place(p.x - 3, p.y - 7, w + 9, 14)) continue;
      ctx.fillStyle = 'rgba(40, 40, 48, 0.9)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, capital ? 2.6 : 2, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = 'rgba(30, 30, 38, 0.9)';
      haloText(ctx, name, p.x + 5, p.y);
    }
  };
}

// ---------------------------------------------------------------- velocities

// Ellipses as polygons: ctx.ellipse() is slow in Chromium when a path holds
// thousands of them (about 200 ms for 12 000), lineTo is not.
const RING = (n) => Array.from({ length: n + 1 }, (_, j) => [Math.cos((2 * Math.PI * j) / n), Math.sin((2 * Math.PI * j) / n)]);
const RING24 = RING(24), RING64 = RING(64);
function ellipsePath(ctx, x, y, ra, rb, phi) {
  const c = Math.cos(phi), s = Math.sin(phi), ring = ra > 40 ? RING64 : RING24;
  ctx.moveTo(x + ra * c, y + ra * s);
  for (let j = 1; j < ring.length; j++) {
    const [ct, st] = ring[j];
    ctx.lineTo(x + ra * ct * c - rb * st * s, y + ra * ct * s + rb * st * c);
  }
}

export const CONFIDENCE = { '1': 1, '95': Math.sqrt(-2 * Math.log(0.05)) }; // 2-D: 95% = 2.448 sigma

/** '#rrggbb' to an rgba() string with alpha a. */
export function rgba(hex, a) {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${a})`;
}

/**
 * state: {data, vel: {ve, vn}, scale (px per mm/yr), ellipses, conf, maxSigma,
 *         siteNames, showOutliers (draw sites with data.outlier[i] set, with a red dot), selected, fixSite, fitSet (Uint8Array or null), visible (filled here)}
 * data.ranges (optional): [{start, end, color}], consecutive blocks of sites
 * drawn in one colour (one per dataset), in drawing order.
 */
export function velocityDrawer(state) {
  return (ctx, map, bounds) => {
    const d = state.data, v = state.vel;
    if (!d || !d.n) return;
    const n = d.n, s = state.scale;
    if (!state.px || state.px.length !== 2 * n) state.px = new Float64Array(2 * n);
    if (!state.visible || state.visible.length !== n) state.visible = new Uint8Array(n);
    const P = state.px, visAll = state.visible;
    const x0 = bounds.min.x, y0 = bounds.min.y, x1 = bounds.max.x, y1 = bounds.max.y;
    let xmin = Infinity, xmax = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = map.latLngToLayerPoint([d.lat[i], d.lon[i]]);
      P[2 * i] = p.x; P[2 * i + 1] = p.y;
      if (p.x < xmin) xmin = p.x;
      if (p.x > xmax) xmax = p.x;
    }
    // the data are drawn on every copy of the world in view (k: shifted by k·360°)
    const W = worldWidth(map);
    state.worldW = W;
    state.copies = worldCopies(map, bounds, xmin, xmax, 400);
    visAll.fill(0);
    for (const k of state.copies) {
      const vis = new Uint8Array(n), ox = k * W;
      for (let i = 0; i < n; i++) {
        if (Math.max(d.se[i], d.sn[i]) > state.maxSigma) continue;
        if (!state.showOutliers && d.outlier && d.outlier[i]) continue;
        const px = P[2 * i] + ox, py = P[2 * i + 1];
        const tx = px + v.ve[i] * s, ty = py - v.vn[i] * s;
        if ((px > x0 && px < x1 && py > y0 && py < y1) || (tx > x0 && tx < x1 && ty > y0 && ty < y1)) vis[i] = visAll[i] = 1;
      }
      ctx.save();
      ctx.translate(ox, 0);
      drawCopy(ctx, vis);
      ctx.restore();
    }
  };

  /** Everything for one copy of the world; vis: the sites to draw (in view and passing the σ filter). */
  function drawCopy(ctx, vis) {
    const d = state.data, v = state.vel, P = state.px;
    const n = d.n, s = state.scale, k = CONFIDENCE[state.conf] || 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const ranges = d.ranges && d.ranges.length ? d.ranges : [{ start: 0, end: n, color: '#14161c' }];
    // 1. error ellipses at the arrow tips, in each dataset's colour
    if (state.ellipses) for (const rg of ranges) {
      ctx.beginPath();
      for (let i = rg.start; i < rg.end; i++) {
        if (!vis[i]) continue;
        const [a, b, th] = ellipse(d.se[i], d.sn[i], d.rho[i]);
        const tx = P[2 * i] + v.ve[i] * s, ty = P[2 * i + 1] - v.vn[i] * s;
        const ra = Math.max(a * k * s, 0.5), rb = Math.max(b * k * s, 0.5);
        ellipsePath(ctx, tx, ty, ra, rb, -th);
      }
      ctx.fillStyle = rgba(rg.color, 0.12);
      ctx.fill();
      ctx.strokeStyle = rgba(rg.color, 0.8);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // 2. arrows: a pale halo, then the shaft and head
    const arrows = (style, width, grow, i0 = 0, i1 = n) => {
      ctx.strokeStyle = style;
      ctx.fillStyle = style;
      ctx.lineWidth = width;
      const shafts = new Path2D(), heads = new Path2D();
      for (let i = i0; i < i1; i++) {
        if (!vis[i]) continue;
        const x = P[2 * i], y = P[2 * i + 1];
        const dx = v.ve[i] * s, dy = -v.vn[i] * s;
        const len = Math.hypot(dx, dy);
        if (len < 0.5) continue;
        const ux = dx / len, uy = dy / len;
        const hl = Math.min(9, 0.45 * len) + grow, hw = hl * 0.42;
        const bx = x + dx - ux * hl * 0.8, by = y + dy - uy * hl * 0.8;
        shafts.moveTo(x, y);
        shafts.lineTo(bx, by);
        // closed with a lineTo back to the tip, not closePath(): in Chromium
        // closePath on a long Path2D costs time growing with the path (2.5 s
        // for 12 000 arrows); fill closes the triangle either way
        const hx = x + dx + ux * grow * 0.5, hy = y + dy + uy * grow * 0.5;
        heads.moveTo(hx, hy);
        heads.lineTo(x + dx - ux * hl - uy * hw, y + dy - uy * hl + ux * hw);
        heads.lineTo(x + dx - ux * hl + uy * hw, y + dy - uy * hl - ux * hw);
        heads.lineTo(hx, hy);
      }
      ctx.stroke(shafts);
      ctx.fill(heads);
      if (grow) ctx.stroke(heads);
    };
    // each dataset over the ones before it: halo, then arrows, then stations
    for (const rg of ranges) {
      arrows('rgba(255, 255, 255, 0.75)', 3.6, 1.5, rg.start, rg.end);
      arrows(rg.color, 1.6, 0, rg.start, rg.end);
      // 3. stations
      ctx.beginPath();
      for (let i = rg.start; i < rg.end; i++) {
        if (!vis[i]) continue;
        ctx.moveTo(P[2 * i] + 2.4, P[2 * i + 1]);
        ctx.arc(P[2 * i], P[2 * i + 1], 2.4, 0, 2 * Math.PI);
      }
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.strokeStyle = rg.color;
      ctx.lineWidth = 1;
      ctx.stroke();
      // flagged outliers (drawn only when asked for): a red centre
      if (state.showOutliers && d.outlier) {
        ctx.beginPath();
        for (let i = rg.start; i < rg.end; i++) {
          if (!vis[i] || !d.outlier[i]) continue;
          ctx.moveTo(P[2 * i] + 3.2, P[2 * i + 1]);
          ctx.arc(P[2 * i], P[2 * i + 1], 3.2, 0, 2 * Math.PI);
        }
        ctx.fillStyle = '#dc2626';
        ctx.fill();
      }
    }
    // 4. fixed site and selected site
    const ring = (i, color, r) => {
      if (i == null || i >= n) return;
      ctx.beginPath();
      ctx.arc(P[2 * i], P[2 * i + 1], r, 0, 2 * Math.PI);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    };
    if (state.fitSet) {
      for (let i = 0; i < n; i++) if (state.fitSet[i] && vis[i]) ring(i, '#16a34a', 5);
    }
    ring(state.fixSite, '#1f6fe0', 6);
    ring(state.selected, '#f0a020', 8);
    // 5. site names
    if (state.siteNames) {
      ctx.font = `500 10px ${FONT}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.fillStyle = '#14161c';
      const place = placer();
      for (let i = 0; i < n; i++) {
        if (!vis[i]) continue;
        // put the name on the side away from the arrow
        const left = v.ve[i] > 0;
        const w = ctx.measureText(d.site[i]).width;
        const x = left ? P[2 * i] - 5 - w : P[2 * i] + 5, y = P[2 * i + 1] + (v.vn[i] > 0 ? 7 : -7);
        if (!place(x, y - 6, w, 12)) continue;
        ctx.strokeText(d.site[i], x, y);
        ctx.fillText(d.site[i], x, y);
      }
    }
  }
}

/**
 * The site nearest to a layer point (station or arrow tip), within r px, on
 * any copy of the world drawn: {i, k} (k: the copy, shifted by k·360°) or null.
 */
export function hitTest(state, lp, r) {
  const d = state.data, v = state.vel, P = state.px, vis = state.visible;
  if (!d || !P || !vis) return null;
  let best = null, bd = r * r;
  for (const k of state.copies || [0]) {
    const ox = k * (state.worldW || 0);
    for (let i = 0; i < d.n; i++) {
      if (!vis[i]) continue;
      const x = P[2 * i] + ox, y = P[2 * i + 1];
      const d1 = (x - lp.x) ** 2 + (y - lp.y) ** 2;
      const tx = x + v.ve[i] * state.scale, ty = y - v.vn[i] * state.scale;
      const d2 = (tx - lp.x) ** 2 + (ty - lp.y) ** 2;
      const dd = Math.min(d1, d2 * 1.5);
      if (dd < bd) { bd = dd; best = { i, k }; }
    }
  }
  return best;
}

/** Whether (x, y) is inside the polygon [[x, y], ...] (even-odd rule; the path closes itself). */
export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
