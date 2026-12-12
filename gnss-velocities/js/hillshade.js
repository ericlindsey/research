// Hillshade background computed in the browser from elevation tiles.
//
// Tiles: AWS Open Data "Terrain Tiles" (Mapzen/Tilezen Joerd), Terrarium PNG
// encoding, elevation = R*256 + G + B/256 - 32768 metres, land and sea floor.
// Keyless, CORS-enabled. Each tile is shaded on a canvas: a muted elevation
// tint (pale blue sea, grey-green to tan to near-white land) times a
// Lambertian shade from the north-west, with vertical exaggeration growing at
// small zooms, where the relief would otherwise look flat.

/* global L */

export const TERRAIN_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const TERRAIN_ATTRIBUTION =
  'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">AWS Terrain Tiles</a> ' +
  '(<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">sources</a>)';

// [elevation m, r, g, b]
const LAND = [[0, 226, 228, 214], [400, 221, 223, 203], [1500, 228, 219, 196], [3000, 224, 212, 194],
  [4500, 222, 218, 212], [6500, 246, 245, 242]];
const SEA = [[0, 207, 225, 236], [-200, 196, 218, 233], [-2000, 178, 204, 225], [-6000, 160, 189, 214]];

function ramp(stops, n, step) {
  // lookup table for elevations 0, step, 2*step, ... (step may be negative)
  const lut = new Uint8ClampedArray(3 * n);
  for (let i = 0; i < n; i++) {
    const z = i * step;
    let k = 0;
    while (k < stops.length - 2 && (step > 0 ? z > stops[k + 1][0] : z < stops[k + 1][0])) k++;
    const a = stops[k], b = stops[k + 1];
    const t = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0])));
    for (let c = 0; c < 3; c++) lut[3 * i + c] = a[c + 1] + t * (b[c + 1] - a[c + 1]);
  }
  return lut;
}
const LAND_LUT = ramp(LAND, 700, 10);   // 0..7000 m
const SEA_LUT = ramp(SEA, 700, -10);    // 0..-7000 m

const AZ = 315 * Math.PI / 180, ALT = 45 * Math.PI / 180;
const LX = Math.sin(AZ) * Math.cos(ALT), LY = Math.cos(AZ) * Math.cos(ALT), LZ = Math.sin(ALT);

function exaggeration(z) {
  return Math.max(1, Math.pow(2, (10 - z) * 0.35));
}

/** Elevations (metres) from Terrarium RGBA pixels. */
export function decodeTerrarium(px) {
  const elev = new Float32Array(px.length / 4);
  for (let i = 0, j = 0; i < elev.length; i++, j += 4) elev[i] = px[j] * 256 + px[j + 1] + px[j + 2] / 256 - 32768;
  return elev;
}

/**
 * Shade one 256x256 tile into RGBA pixels `px`. `elev` is its elevation grid;
 * `nb` = {n, s, w, e} the neighbouring tiles' grids (or null), so gradients at
 * the edges use real neighbours and tiles join without seams.
 */
export function shadeTile(px, elev, z, y, nb = {}) {
  const N = 256;
  const ex = exaggeration(z);
  const worldPx = N * Math.pow(2, z);
  // elevation at (row, col), reaching one pixel into neighbours (clamped otherwise)
  const at = (r, c) => {
    if (r < 0) { if (nb.n) return nb.n[(N - 1) * N + Math.min(N - 1, Math.max(0, c))]; r = 0; }
    if (r > N - 1) { if (nb.s) return nb.s[Math.min(N - 1, Math.max(0, c))]; r = N - 1; }
    if (c < 0) { if (nb.w) return nb.w[r * N + N - 1]; c = 0; }
    if (c > N - 1) { if (nb.e) return nb.e[r * N]; c = N - 1; }
    return elev[r * N + c];
  };
  for (let r = 0; r < N; r++) {
    // latitude of this row (Web Mercator) and ground size of a pixel
    const my = Math.PI * (1 - 2 * (y * N + r + 0.5) / worldPx);
    const lat = Math.atan(Math.sinh(my));
    const res = (2 * Math.PI * 6378137 * Math.cos(lat)) / worldPx;
    const k = ex / (2 * res);
    const edgeRow = r === 0 || r === N - 1;
    for (let c = 0; c < N; c++) {
      const i = r * N + c;
      const h = elev[i];
      let dzdx, dzdy;
      if (edgeRow || c === 0 || c === N - 1) {
        dzdx = (at(r, c + 1) - at(r, c - 1)) * k;
        dzdy = (at(r - 1, c) - at(r + 1, c)) * k;
      } else {
        dzdx = (elev[i + 1] - elev[i - 1]) * k;
        dzdy = (elev[i - N] - elev[i + N]) * k; // rows run south
      }
      const shade = (-dzdx * LX - dzdy * LY + LZ) / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
      let f, li;
      const o = 4 * i;
      if (h >= 0) {
        f = 1 + 1.05 * (shade - LZ);
        li = 3 * Math.min(699, (h / 10) | 0);
        px[o] = LAND_LUT[li] * f; px[o + 1] = LAND_LUT[li + 1] * f; px[o + 2] = LAND_LUT[li + 2] * f;
      } else {
        f = 1 + 0.5 * (shade - LZ);
        li = 3 * Math.min(699, (-h / 10) | 0);
        px[o] = SEA_LUT[li] * f; px[o + 1] = SEA_LUT[li + 1] * f; px[o + 2] = SEA_LUT[li + 2] * f;
      }
      px[o + 3] = 255;
    }
  }
  return px;
}

// Decoded elevation tiles, shared between a tile and its neighbours, so each
// PNG is fetched and decoded once. Oldest entries are dropped past CACHE_MAX.
const CACHE_MAX = 400;
const cache = new Map();
let scratch = null;

function elevation(z, x, y) {
  const n = 1 << z;
  if (y < 0 || y >= n) return Promise.resolve(null);
  x = ((x % n) + n) % n;
  const key = `${z}/${x}/${y}`;
  let p = cache.get(key);
  if (p) { cache.delete(key); cache.set(key, p); return p; } // mark as recently used
  p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        if (!scratch) scratch = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        scratch.canvas.width = scratch.canvas.height = 256;
        scratch.drawImage(img, 0, 0);
        resolve(decodeTerrarium(scratch.getImageData(0, 0, 256, 256).data));
      } catch { resolve(null); }
    };
    img.onerror = () => { cache.delete(key); resolve(null); };
    img.src = L.Util.template(TERRAIN_URL, { z, x, y });
  });
  cache.set(key, p);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return p;
}

export function hillshadeLayer(options = {}) {
  const Layer = L.GridLayer.extend({
    createTile(coords, done) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 256;
      const { x, y, z } = coords;
      Promise.all([elevation(z, x, y), elevation(z, x, y - 1), elevation(z, x, y + 1),
        elevation(z, x - 1, y), elevation(z, x + 1, y)]).then(([c, n, s, w, e]) => {
        if (!c) { done(new Error('terrain tile failed'), tile); return; }
        const ctx = tile.getContext('2d');
        const img = ctx.createImageData(256, 256);
        shadeTile(img.data, c, z, y, { n, s, w, e });
        ctx.putImageData(img, 0, 0);
        done(null, tile);
      });
      return tile;
    },
  });
  return new Layer({ maxNativeZoom: 13, attribution: TERRAIN_ATTRIBUTION, className: 'hillshade', ...options });
}
