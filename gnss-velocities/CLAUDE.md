# GNSS velocities

An interactive map of horizontal GNSS velocities (arrows with error
ellipses) whose reference frame can be changed live: presets (India, ITRF2014,
Myanmar, Sunda), a custom Euler pole, a translation, or "fix this site". The
default data is the Panda & Lindsey (2024) compilation merged with the
Myanmar velocities of Lindsey et al. (2023) (918 sites); users can upload
their own table in the same column order. Phone first; the map fills the screen and
the controls are a translucent panel (bottom sheet on phones), in the style of
`ericlindsey/visualquakes`.

**Read `PLAN.md` first** for what exists and the open questions.

## How it works

1. **Data** (`js/data.js`). `parseVelocities` reads `site, lon, lat, ve, vn,
   se, sn [, rho]` separated by commas, semicolons, tabs or spaces; `#`/`%`
   lines are comments (a `#` inside a site name is kept); a non-numeric first
   line is a header; a header column named `source` (8th or later) is kept
   per site and shown in the popup; bad lines are skipped and reported. Longitudes are put
   within 180° of the network's circular mean, so 0–360 data and networks
   across the antimeridian stay in one piece.
2. **Frames** (`js/frames.js`). Each frame is an Euler pole relative to
   ITRF2014 (`PRESETS`, each with its citation and DOI). Shown velocity:
   `v_F = v_D + (ω_D − ω_F) × r − T`, with `D` the frame of the data (the
   "Frame of file" select; India for the default data, ITRF2014 assumed for
   uploads), `F` the chosen frame and `T` the translation. A spherical Earth
   (R = 6371 km); per-site factors `r × east` and `r × north` are computed
   once per dataset (`siteFactors`), so a slider move is 6 multiply-adds per
   site. **Fix this site** recomputes `T` on every change so that site stays
   at zero while the pole changes; moving a translation slider ends it. The
   fixed site is stored as `siteKey` (`name@lon,lat`), since names repeat
   (CHAU, RANG, HNLE).
   Selecting a preset clears the translation. Pole uncertainties are not
   propagated: ellipses are the data's own (1σ, or 95% = 2.448σ for 2-D).
3. **Map** (`js/app.js`, Leaflet 1.9.4 in `vendor/leaflet`, a global `L`).
   - Hillshade (`js/hillshade.js`): a `GridLayer` that fetches Terrarium
     elevation tiles and shades them on a canvas (elevation tint × Lambert
     shade from the NW; vertical exaggeration `2^((10−z)·0.35)` below zoom 10).
     Decoded tiles are cached (LRU, 400) and each tile is shaded with its four
     neighbours' edge rows, so there are no seams. `maxNativeZoom` 13.
   - Overlays (`js/layers.js`): `CanvasOverlay` extends `L.Renderer` (the
     base of `L.Canvas`), which keeps a padded canvas in place through pans
     and zoom animations; we redraw it all in `_update` / `redraw()`. The
     basemap layer draws borders, plate boundaries and labels (greedy
     collision boxes; Natural Earth min-zoom fields decide what may show).
     The velocity layer draws ellipses at the tips, haloed arrows, stations,
     the fixed (blue ring) and selected (orange ring) sites, and site names.
     Arrow length is in screen pixels (`scale` px per mm/yr), not map units.
   - Tapping finds the nearest station or arrow tip (`hitTest`, 18 px, 26 on
     phones) and opens a popup with the velocity in the current frame, its
     source paper and a **Fix the frame on this site** button.
   - Legend (a Leaflet control): a round-valued arrow, ellipse confidence and
     the frame. Phones: legend and scale top-left, attribution top-right,
     no zoom buttons (pinch).
4. **Settings** are saved in localStorage (`gnss-velocities/settings/v1`),
   including the map view. Uploaded data is not saved.

## Services

- **AWS Open Data Terrain Tiles** (Mapzen/Tilezen Joerd), Terrarium PNGs from
  `s3.amazonaws.com/elevation-tiles-prod`, keyless, CORS `*`. Attribution
  (in the map and About) links to the Joerd sources list as its terms ask.
- Everything else ships with the app: Leaflet, `data/basemap.json`
  (Natural Earth, PB2002), the velocities. No CDN.

## Files

```
index.html               the page: map, panel (frame, vectors, map, data), About text
style.css                dark glass panel over a light map; bottom sheet under 640 px
js/app.js                state, controls, popups, upload/download, legend
js/frames.js             Euler poles, frame transform, error ellipses (presets live here)
js/data.js               parse uploads / bundled CSV, CSV export
js/hillshade.js          terrain tiles -> shaded canvas tiles
js/layers.js             canvas overlays: basemap and velocities, hit testing
data/                    default-velocities.csv (loaded; built), the two source tables
                         verbatim, basemap.json, README.md (sources, frames, duplicates)
vendor/leaflet/          Leaflet 1.9.4 (BSD-2-Clause, LICENSE included)
tools/                   convert-velocities.py, merge-default.py, build-basemap.py
test/unit.test.mjs       node tests (frames vs NumPy fixture, plate motions, parser)
test/frames_reference.py writes test/fixtures/frames.json with NumPy
test/check.mjs           browser check (Playwright), screenshots to test/out/
```

## Verifying

```
node --test test/unit.test.mjs        # 12 tests
python3 tools/merge-default.py        # only if a source table or the India pole changes
python3 test/frames_reference.py      # only if frames or presets change (needs numpy)
node test/check.mjs                   # headless Chromium, desktop + iPhone 13
```

`check.mjs` serves the folder itself and fails on any console error. It checks
918 sites load, hillshade tiles render, IISC is unchanged in the India frame
and 42.3 E / 34.5 N in ITRF2014, tapping a site opens its popup, fixing it
brings it to rest and keeps it there when the pole changes, a site named twice
(CHAU) can be fixed without fixing its namesake, the CSV download has every
site with its source, and an upload with a header, correlations and a bad line is
read. Then look at the screenshots in `test/out/` (desktop India, Sunda,
Myanmar-in-Sunda and fixed-site views; phone sheet, collapsed and About). For map changes, also
look at a zoomed-in phone view (seams, label density).

When adding a dataset to the default: keep the published table verbatim in
`data/`, extend `tools/merge-default.py` (frame rotation, duplicates rule),
document it in `data/README.md`, and add a unit test that checks its rows in
`default-velocities.csv` against the JS frame code.

When adding a frame preset: put the pole relative to ITRF2014 with its
citation and DOI in `PRESETS`, add it to `test/frames_reference.py`, regenerate
the fixture, and sanity-check a known site or relative motion in
`unit.test.mjs` (the Sunda sign was caught this way).
