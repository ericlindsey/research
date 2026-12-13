# Reference frame explorer

An interactive map of horizontal GNSS velocities (arrows with error
ellipses) whose reference frame can be changed live: presets (India, ITRF2014,
Myanmar, Sunda), any of the 50 plates of GSRM v2.1 (Kreemer et al. 2014), a
custom Euler pole, the best-fitting frame for sites you choose (box, drawn
shape or taps), or a frame that holds one site at rest. The default data is
the Panda & Lindsey (2024) compilation merged with the Myanmar velocities of
Lindsey et al. (2023) (918 sites); **Global (NGL)** loads a bundled copy of
the Nevada Geodetic Laboratory's MIDAS IGS20 velocities (about 22 000 sites);
users can upload their own table in the same column order, or a raw MIDAS
file. Phone first; the map fills the screen and the controls are a
translucent panel (bottom sheet on phones), in the style of
`ericlindsey/visualquakes`.

**Read `PLAN.md` first** for what exists and the open questions.

## How it works

1. **Data** (`js/data.js`). `parseVelocities` reads `site, lon, lat, ve, vn,
   se, sn [, rho]` separated by commas, semicolons, tabs or spaces; `#`/`%`
   lines are comments (a `#` inside a site name is kept); a non-numeric first
   line is a header; a header column named `source` (8th or later) is kept
   per site and shown in the popup; bad lines are skipped and reported. Longitudes are put
   within 180° of the network's circular mean, so 0–360 data and networks
   across the antimeridian stay in one piece; a network spanning more than
   300° (global) is put in −180…180 instead. A **MIDAS file** (27 columns,
   the 2nd a `MIDAS…` label) is recognised and read by its own layout
   (`parseMidas`): m/yr → mm/yr, longitude wrapped from NGL's −360…0, rows
   with σ ≥ 999 mm/yr (MIDAS's 9999.999 "no uncertainty") skipped, source
   `NGL MIDAS <first>–<last epoch>`; the same rules as
   `tools/update-midas.py`, which makes `data/midas-igs20.csv`.
2. **Frames** (`js/frames.js`). Every frame is a rotation vector ω (rad/yr,
   Earth-centred Cartesian) relative to ITRF2014; the Euler pole (lat, lon,
   rate) is only its display form (`poleToVector`, `vectorToPole`, which can
   keep a negative rate). Shown velocity: `v_F = v_D − (ω_F − ω_D) × r`, with
   `D` the frame of the data (the "Frame of file" select; India for the
   default data, ITRF2014 assumed for uploads) and `F` the chosen frame. It
   is linear in ω, and everything below uses that. A spherical Earth
   (R = 6371 km); per-site factors `a = r × east`, `b = r × north` are
   computed once per dataset (`siteFactors`), so the east and north velocity
   of a rotation W are `W·a`, `W·b`. There is no translation: it is not a
   frame change (removed in v0.3).
   - **Fit** (`fitRotation`): the W minimising `Σ |v_D − W × r|²`, each
     site weighted by its inverse 2×2 covariance (σ floored at 0.001 mm/yr)
     or unweighted, by the 3×3 normal equations; ω_F = ω_D + W. Covariance:
     formal when weighted, scaled by the residual variance when not. The app
     shows pole 1σ via the Jacobian (`poleSigmas`), scaled by √(χ²/dof) when
     that exceeds 1 (formal sigmas of continuous sites are tiny), the RMS
     residual and χ²/dof. A selection of one site holds it fixed instead.
   - **Holding a site fixed** (`fixedLine`): the frames with the site at rest
     are the line ω_F = p + t·r̂, p = ω_D + (r̂ × v)/R (a spin about the site
     moves it nowhere). Holding a site projects the current frame onto that
     line (the nearest such frame); moving one pole slider solves along the
     line for that value (`solveOnLine`: quadratic for lat and rate, linear
     for lon, root nearest the current t), which sets the other two; values
     no frame on the line has (e.g. a rate below the line's distance from
     the origin) are refused with a note. `update()` re-projects every time,
     so the site stays at rest if the data frame changes. The fixed site is
     stored as `siteKey` (`name@lon,lat`), since names repeat (CHAU, RANG,
     HNLE). Selecting a preset releases it and clears a fit.
   - **Plates** (`PLATES`): the GSRM v2.1 poles relative to IGS08, copied from
     Kreemer's file `poles.IGS08` (`data/gsrm-v2.1-poles-igs08.txt`, a unit
     test checks every value), ids `gsrm-XX`; `preset(id)` finds presets and
     plates. IGS08 is used as ITRF2014 (and IGS20 data as ITRF2014): the
     ITRF2014 rotation rate is aligned to ITRF2008's and ITRF2020's to
     ITRF2014's, so they share their rotation; only translation rates differ,
     by a few tenths of a mm/yr. These are the poles NGL applies to its own
     plate-fixed MIDAS files, and the app reproduces those to 0.001 mm/yr
     (`test/ngl_reference.py` fixture). 6 poles come from Bird (2003) and 8
     from DeMets et al. (2010), as in GSRM (`cite` says which).
   - Pole uncertainties are not propagated into the arrows: ellipses are the
     data's own (1σ, or 95% = 2.448σ for 2-D).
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
     the fixed (blue ring), fitted (green rings) and selected (orange ring)
     sites, and site names.
     Arrow length is in screen pixels (`scale` px per mm/yr), not map units.
     Only sites in view are drawn. Two Chromium slow paths are avoided, which
     made 12 000 arrows take a second: arrowheads end with a `lineTo` back to
     the tip, not `closePath()`, and ellipses are 24- or 64-sided polygons
     (`ellipsePath`), not `ctx.ellipse()`. A redraw of the global data at
     zoom 3 now takes about 25 ms (headless desktop).
   - Tapping finds the nearest station or arrow tip (`hitTest`, 18 px, 26 on
     phones) and opens a popup with the velocity in the current frame, its
     source paper, a **Hold this site fixed** / **Release** button and **Add
     to fit** / **Remove from fit**. The buttons stop the click's propagation:
     they replace the popup content, after which Leaflet can no longer tell
     the click came from the popup and would pass it to the map.
   - **Choosing sites for a fit** (the fit section of `app.js`): one
     selection, `fit = {idx, res, held}`. `startDraw('box' | 'lasso')` shows a
     transparent `#boxlayer` over the map that takes the pointer (so Leaflet
     does not pan) and draws `#selbox` or the `#lassopath` polygon (points at
     least 3 px apart, closed back to the start); on release the visible
     sites (passing the σ filter) inside it (`pointInPolygon` in `layers.js`,
     even-odd rule, screen pixels) become the selection. Then, and after
     **Tap sites**, `editing` is on: the `#edithint` banner (top centre;
     above the collapsed sheet on phones) shows the count and RMS with a
     Done button, and a map tap toggles the nearest site (`toggleSite`)
     instead of opening the popup. `applyFit` refits on every change: no
     sites, one (held fixed through `fixSite`), or a rotation fit. On phones
     the panel tucks away while drawing or editing and comes back on Done.
     Zoom to the area first: the map does not move while drawing.
   - Legend (a Leaflet control): a round-valued arrow, ellipse confidence and
     the frame. Phones: legend and scale top-left, attribution top-right,
     no zoom buttons (pinch).
4. **Settings** are saved in localStorage (`reference-frame-explorer/settings/v1`;
   read from the old `gnss-velocities/settings/v1` if missing),
   including the map view and which bundled dataset is shown (`data`:
   `default` or `global`). Uploaded data is not saved.

## Services

- **AWS Open Data Terrain Tiles** (Mapzen/Tilezen Joerd), Terrarium PNGs from
  `s3.amazonaws.com/elevation-tiles-prod`, keyless, CORS `*`. Attribution
  (in the map and About) links to the Joerd sources list as its terms ask.
- Everything else ships with the app: Leaflet, `data/basemap.json`
  (Natural Earth, PB2002), the velocities. No CDN.
- **Nevada Geodetic Laboratory** (`geodesy.unr.edu`) is *not* called by the
  app: its server sends no CORS header, so a page on another origin cannot
  read `midas.IGS.txt`. `tools/update-midas.py` downloads it and writes
  `data/midas-igs20.csv`; the About text cites Blewitt et al. (2018) and the
  MIDAS paper (Blewitt et al. 2016), and tells users they can download the
  latest file and upload it.

## Files

```
index.html               the page: map, panel (frame, vectors, map, data), About text
style.css                dark glass panel over a light map; bottom sheet under 640 px
js/app.js                state, controls, popups, upload/download, legend
js/frames.js             rotation vectors, frame transform, rotation fit, fixed-site line, ellipses (presets and GSRM plates here)
js/data.js               parse uploads / bundled CSV / MIDAS files, CSV export
js/hillshade.js          terrain tiles -> shaded canvas tiles
js/layers.js             canvas overlays: basemap and velocities, hit testing, point in polygon
data/                    default-velocities.csv (loaded; built), the two source tables
                         verbatim, midas-igs20.csv (global; built), the GSRM pole files
                         verbatim, basemap.json, README.md (sources, frames, duplicates)
vendor/leaflet/          Leaflet 1.9.4 (BSD-2-Clause, LICENSE included)
tools/                   convert-velocities.py, merge-default.py, build-basemap.py, update-midas.py
test/unit.test.mjs       node tests (frames and fits vs NumPy fixture, GSRM plates vs the GSRM file and
                         NGL's plate-fixed files, fixed-site line, plate motions, parsers, point in polygon)
test/frames_reference.py writes test/fixtures/frames.json with NumPy (frame changes, box fits)
test/ngl_reference.py    writes test/fixtures/ngl-plate-fixed.json from NGL's IGS20 and plate-fixed MIDAS files
test/fixtures/           frames.json, ngl-plate-fixed.json, midas-sample.txt (raw) and .csv (converted)
test/check.mjs           browser check (Playwright), screenshots to test/out/
```

## Verifying

```
node --test test/unit.test.mjs        # 19 tests
python3 tools/merge-default.py        # only if a source table or the India pole changes
python3 tools/update-midas.py         # refresh the global data from NGL (or give it a local midas.IGS.txt)
python3 test/frames_reference.py      # if frames, presets or the default data change (needs numpy)
python3 test/ngl_reference.py [DIR]   # if the plates change (downloads from NGL without DIR)
node test/check.mjs                   # headless Chromium, desktop + iPhone 13
```

`check.mjs` serves the folder itself and fails on any console error. It checks
918 sites load, hillshade tiles render, IISC is unchanged in the India frame
and 42.3 E / 34.5 N in ITRF2014, tapping a site opens its popup, holding it
brings it to rest, each pole slider takes its value while the other two follow
and the site stays at rest, dragging a box fits a frame (the fitted sites move
less than in Sunda, the note gives the pole with 1σ), taps then add and remove
sites without a popup, the popup's Add to fit works (and does not reopen the
popup), weighting refits, a drawn triangle selects the sites an independent
point-in-polygon test finds, tapping one site holds it fixed and a second
fits a rotation, on a phone tapping three sites fits them with the banner
clear of the legend and panel, a site named twice
(CHAU) can be fixed without fixing its namesake, the CSV download has every
site with its source, an upload with a header, correlations and a bad line is
read, and so is a raw MIDAS file; the global data loads with its date, the
plate list has 50 plates, Australia fixed leaves TIDB at rest (and IISC not),
a redraw of the global data at zoom 3 takes under 300 ms, a preset button
clears the plate list, the dataset choice survives a reload, and on a phone
Eurasia fixed leaves WTZR at rest. Then look at the screenshots in `test/out/` (desktop India, Sunda,
Myanmar-in-Sunda, fixed-site, box drag, fit editing, shape drawing, box fit
and global Australia-fixed views; phone sheet, collapsed, box mode, tap fit,
global Eurasia-fixed and About). For map changes, also
look at a zoomed-in phone view (seams, label density).

When adding a dataset to the default: keep the published table verbatim in
`data/`, extend `tools/merge-default.py` (frame rotation, duplicates rule),
document it in `data/README.md`, and add a unit test that checks its rows in
`default-velocities.csv` against the JS frame code.

When adding a frame preset: put the pole relative to ITRF2014 with its
citation and DOI in `PRESETS`, add it to `test/frames_reference.py`, regenerate
the fixture, and sanity-check a known site or relative motion in
`unit.test.mjs` (the Sunda sign was caught this way).
