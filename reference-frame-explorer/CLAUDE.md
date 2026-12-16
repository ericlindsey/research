# Reference frame explorer

An interactive map of horizontal GNSS velocities (arrows with error
ellipses) whose reference frame can be changed live: presets (India, ITRF2014,
Myanmar, Sunda), any of 49 of the 50 plates of GSRM v2.1 (Kreemer et al. 2014; Burma is left out), a
custom Euler pole, the best-fitting frame for sites you choose (box, drawn
shape or taps), or a frame that holds one site at rest. Several datasets
can be shown at once, each in its own colour (the user can change it):
**India, Himalaya, Myanmar** (the Panda & Lindsey 2024 compilation merged
with the Myanmar velocities of Lindsey et al. 2023, 918 sites, on at first),
**China** (Wang & Shen 2020, 3273 sites), **Global (NGL MIDAS)** (a bundled
copy of the Nevada Geodetic Laboratory's MIDAS IGS20 velocities, about
22 000 sites), and any number of uploads (a table in the same column order,
or a raw MIDAS file). Phone first; the map fills the screen and the controls are a
translucent panel (bottom sheet on phones), in the style of
`ericlindsey/visualquakes`.

**Read `PLAN.md` first** for what exists and the open questions.

## How it works

1. **Data** (`js/data.js`). `parseVelocities` reads `site, lon, lat, ve, vn,
   se, sn [, rho]` separated by commas, semicolons, tabs or spaces; `#`/`%`
   lines are comments (a `#` inside a site name is kept); a non-numeric first
   line is a header; a header column named `source` (8th or later) is kept
   per site and shown in the popup, and so is a column named `outlier`
   (empty, or why the site is doubtful; the bundled global data has it);
   bad lines are skipped and reported. Longitudes are put
   within 180° of the network's circular mean, so 0–360 data and networks
   across the antimeridian stay in one piece; a network spanning more than
   300° (global) is put in −180…180 instead. A **MIDAS file** (27 columns,
   the 2nd a `MIDAS…` label) is recognised and read by its own layout
   (`parseMidas`): m/yr → mm/yr, longitude wrapped from NGL's −360…0, rows
   with σ ≥ 999 mm/yr (MIDAS's 9999.999 "no uncertainty") skipped, source
   `NGL MIDAS <first>–<last epoch>`; the same rules as
   `tools/update-midas.py`, which makes `data/midas-igs20.csv`.
   - **Outliers** (`outlier` per site): `update-midas.py` flags sites
     faster than 250 mm/yr, or more than max(20 mm/yr, 4 × their
     neighbours' median scatter) from the median velocity of the up to 10
     nearest sites within 100 km (its docstring has the details); about 1%
     of the global data. They are kept, and hidden unless **Show outliers**
     is ticked (`showOutliers`, hash `out=1`): the velocity layer skips them
     when it fills `visible`, so they cannot be tapped, selected for a fit
     or counted in view either; shown, they get a red dot and the popup
     gives the reason. The checkbox (with the count) appears only when the
     shown data has flags. Raw MIDAS uploads are not flagged.
   - **Datasets** (`sets` in `app.js`): the bundled ones (`BUNDLED`: key,
     label, file, data frame, colour) and uploads (`upload1`, `upload2`, …,
     ITRF2014 unless the user picks another frame in their row). Each keeps
     its parsed table (`raw`) and its own frame. `rebuild()` joins the shown
     sets into one table `draw.data` with every velocity rotated to ITRF2014
     (so the app's data frame is always ITRF2014, `ZERO`), and adds per site
     `tag` (the set's key) and `norm` (the name in capitals without
     punctuation), and `ranges` ([{set, start, end, color}], drawn global
     first, then China, the default set and uploads, so the denser sets sit
     underneath). Rebuilding clears the fit and the selection. `siteKey` is
     `tag:name@lon,lat`.
   - **China** (`data/china-wang-shen-2020.csv`, from the verbatim
     `wang-shen-2020.raw` by `tools/convert-wang-shen.py`) is relative to
     stable Eurasia. Its data frame `ws2020` (`DATA_FRAMES` in `frames.js`)
     is the paper's Eurasia Euler vector relative to ITRF2008, (−0.087,
     −0.514, 0.741) mas/yr. With it the data agree with MIDAS at 141 shared
     stations to an RMS of 0.74 mm/yr; the best-fitting rotation
     (`convert-wang-shen.py --fit`) is within 0.24 mm/yr of it. A unit test
     checks the vector and the tie.
   - **Same station in several sets** (`sameStation`): the same normalized
     name within 2 km. The popup then lists each set's velocity under its
     colour swatch and label (compact, two lines each, when there are two or
     more), with "(as NAME)" when a set spells the name differently.
2. **Frames** (`js/frames.js`). Every frame is a rotation vector ω (rad/yr,
   Earth-centred Cartesian) relative to ITRF2014; the Euler pole (lat, lon,
   rate) is only its display form (`poleToVector`, `vectorToPole`, which can
   keep a negative rate). Shown velocity: `v_F = v_D − (ω_F − ω_D) × r`, with
   `D` the frame of the data (each set's own; all are rotated to ITRF2014
   when the sets are joined, so in the app `D` = ITRF2014) and `F` the
   chosen frame. It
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
     so the site stays at rest if the datasets change. The fixed site is
     stored as `siteKey` (`tag:name@lon,lat`), since names repeat (CHAU, RANG,
     HNLE, and across sets); a key without the tag (older settings) matches
     the first such site. Selecting a preset releases it and clears a fit.
   - **Plates** (`PLATES`): the GSRM v2.1 poles relative to IGS08, copied from
     Kreemer's file `poles.IGS08` (`data/gsrm-v2.1-poles-igs08.txt`, a unit
     test checks every value), ids `gsrm-XX`, all but Burma (`GSRM_LEFT_OUT`:
     Bird's 2003 pole, carried over correctly but 2× too fast in Myanmar;
     see PLAN.md); `preset(id)` finds presets, plates and data
     frames. While the global data is shown, six large plates get their own
     buttons under the presets (`QUICK_PLATES`: Eurasia, N. America, Pacific,
     S. America, Australia, Africa); the list then offers the rest. IGS08 is used as ITRF2014 (and IGS20 data as ITRF2014): the
     ITRF2014 rotation rate is aligned to ITRF2008's and ITRF2020's to
     ITRF2014's, so they share their rotation; only translation rates differ,
     by a few tenths of a mm/yr. These are the poles NGL applies to its own
     plate-fixed MIDAS files, and the app reproduces those to 0.001 mm/yr
     (`test/ngl_reference.py` fixture). 5 poles come from Bird (2003) and 8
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
     The velocity layer draws, set by set in its colour, ellipses at the
     tips, haloed arrows and stations (white with a coloured ring), then
     the fixed (blue ring), fitted (green rings) and selected (orange ring)
     sites, and site names.
     Leaflet repeats the tiles east and west, but an overlay is drawn where
     it projects, so both layers draw once per copy of the world in view
     (`worldCopies`: shifted by k·W pixels, W the width of the world at the
     zoom, i.e. k·360°); `draw.copies` and `draw.worldW` record them for
     `hitTest` (which returns `{i, k}`; the popup opens on copy k) and the
     box/shape selection. `draw.visible` is any copy.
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
   - Legend (a Leaflet control): a round-valued arrow, ellipse confidence,
     the colours of the shown sets (when there are two or more) and the frame. Phones: legend and scale top-left, attribution top-right,
     no zoom buttons (pinch).
4. **Settings live in the URL's hash** (`readHash`, `hashOf`, `save` in
   `app.js`), not in localStorage (used until v0.6; the old keys are removed
   on load). The page starts from `DEFAULTS` plus what the hash says; every
   change rewrites the hash with `history.replaceState` (300 ms debounce, no
   history entries), holding only what differs from the defaults:
   `v=lat,lon,zoom`, `f` frame id, `p=lat,lon,rate` (custom frames, which
   include fits and held sites), `fix` site key, `d` bundled sets shown,
   `c` their colours (`china-00aa88`), `s` scale, `e=0`, `conf=95`, `sig`,
   `n=1` (names), `out=1` (show outliers), `hide=labels.borders.plates`, `w=0` (unweighted fits).
   Unreadable values are ignored. So a reload or a shared link shows the
   same view and the bare address starts afresh; a hash pasted into the
   address bar reloads the page from it (`hashchange`). **Copy link** and
   **Reset** are in the panel. Uploads and the fit's site selection are not
   in the link (a fit is kept as its pole). The scale is written only when it
   differs from the device's default, so a phone opening a desktop link gets
   the phone scale.

5. **SVG export** (`js/svg.js`, no DOM, so node tests call it; **Download
   SVG** with a projection select under the Data buttons). `buildSVG` writes
   the sites drawn on screen (`draw.visible`, the frame, σ filter and outlier
   setting as shown) whose station is inside the view (`map.getBounds()`,
   each site on the copy of the world nearest the view centre) and a
   graticule (`graticuleStep`: 1/2/5… degrees, at most 7 lines a side,
   labels wrapped to ±180°), for overlay on a map in Illustrator or
   Inkscape. Projections (`makeProjection`, WGS84): **Plate Carrée** (x =
   lon, y = lat, EPSG:4326), **Web Mercator** (EPSG:3857, continuous east of
   180°, where PROJ would wrap), **UTM** (Krüger series to n⁴; zone and
   hemisphere of the view centre), **Lambert conformal conic** (Snyder;
   standard parallels at 1/6 and 5/6 of the view's latitudes, rounded to
   0.1°; refused for a view centred on the equator). The page is as wide in
   pt as the map in px, so arrows keep their screen length (`scale` pt per
   mm/yr); each arrow and ellipse is turned to the true east and north at
   its site (a finite difference of the projection), i.e. drawn in its true
   azimuth, as GMT's `psvelo` does. Top-level groups with ids, which
   Illustrator lists by name: `graticule` (meridians, parallels,
   `neatline`), `graticule_labels`, `ellipses` (if shown), `arrows`,
   `stations`, `site_names` (if shown), `scale`; each with a sub-group per
   dataset in its colour, and each arrow a group named after its site
   (unique, valid XML ids). `<desc>` holds the frame, the projection with its
   PROJ string (and EPSG code), the view's bounds and the page mapping
   (projected point → pt), so a basemap can be made to match.

## Services

- **AWS Open Data Terrain Tiles** (Mapzen/Tilezen Joerd), Terrarium PNGs from
  `s3.amazonaws.com/elevation-tiles-prod`, keyless, CORS `*`. Attribution
  (in the map and About) links to the Joerd sources list as its terms ask.
- Everything else ships with the app: Leaflet, `data/basemap.json`
  (Natural Earth, PB2002), the velocities. No CDN. (The China data came from
  FICORO_GNSS on GitHub once, by hand; the app does not call it.)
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
js/app.js                state, datasets, controls, popups, upload/download, legend
js/frames.js             rotation vectors, frame transform, rotation fit, fixed-site line, ellipses (presets, GSRM plates
                         and data frames here)
js/data.js               parse uploads / bundled CSV / MIDAS files, CSV export
js/hillshade.js          terrain tiles -> shaded canvas tiles
js/layers.js             canvas overlays: basemap and velocities, hit testing, point in polygon
js/svg.js                SVG export: projections (Plate Carrée, Web Mercator, UTM, Lambert conic), graticule
data/                    default-velocities.csv (built), the two source tables verbatim,
                         china-wang-shen-2020.csv (built) and wang-shen-2020.raw (verbatim),
                         midas-igs20.csv (global; built), the GSRM pole files verbatim,
                         basemap.json, README.md (sources, frames, duplicates)
vendor/leaflet/          Leaflet 1.9.4 (BSD-2-Clause, LICENSE included)
tools/                   convert-velocities.py, merge-default.py, build-basemap.py, update-midas.py,
                         convert-wang-shen.py
test/unit.test.mjs       node tests (frames and fits vs NumPy fixture, GSRM plates vs the GSRM file and
                         NGL's plate-fixed files, China data and tie, MIDAS outlier flags vs a brute-force
                         check, fixed-site line, plate motions, parsers,
                         point in polygon, SVG projections vs PROJ and the export itself)
test/frames_reference.py writes test/fixtures/frames.json with NumPy (frame changes, box fits)
test/ngl_reference.py    writes test/fixtures/ngl-plate-fixed.json from NGL's IGS20 and plate-fixed MIDAS files
test/svg_reference.py    writes test/fixtures/projections.json with pyproj (projected points, meridian convergence)
test/fixtures/           frames.json, projections.json, ngl-plate-fixed.json, midas-sample.txt (raw) and .csv (converted)
test/check.mjs           browser check (Playwright), screenshots to test/out/
```

## Verifying

```
node --test test/unit.test.mjs        # 26 tests
python3 tools/merge-default.py        # only if a source table or the India pole changes
python3 tools/update-midas.py         # refresh the global data from NGL (or give it a local midas.IGS.txt), by hand
python3 tools/convert-wang-shen.py --fit  # rebuild the China CSV; re-check the tie after a MIDAS refresh (needs numpy)
python3 test/frames_reference.py      # if frames, presets or the default data change (needs numpy)
python3 test/ngl_reference.py [DIR]   # if the plates change (downloads from NGL without DIR)
python3 test/svg_reference.py         # if the projections or their parameter rules change (needs pyproj)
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
(CHAU) can be fixed without fixing its namesake (and an untagged key still
works), the CSV download has every site with its source, the SVG download in each
projection has one station for each site drawn in view, the named groups and
graticule labels, the frame as shown, and parses as XML with every arrow, an upload with a
header, correlations and a bad line is added beside the default data and
changing its frame moves it, a raw MIDAS file is added too, and both can be
removed; turning on the global data shows its date and six plate buttons,
Australia fixed leaves TIDB at rest (and IISC not), a redraw of the default
and global data at zoom 3 takes under 300 ms, a plate from the list then a
preset button clears the list; A561 (flagged) is hidden, appears with
Show outliers ticked (`out=1` in the hash) and its popup gives the reason,
and hides again; with China on too, five shared stations agree
with MIDAS (median under 1 mm/yr, each under 3), the LHAS popup lists both
sets, a colour change reaches the layer and the legend lists three sets, the
map one world east draws the data and copies 0 and 1 are drawn at zoom 2,
tapping IISC there opens its popup on that copy, the sets and colours survive
a reload, turning global off removes the plate buttons; Copy link gives a hash
with only the changed settings, Reset starts from the defaults with nothing in
localStorage, the link restores frame, ellipses, sets and colour, a held site
stays held (and at rest) through a reload, and nonsense in the hash is
ignored; on a phone Eurasia fixed leaves WTZR at rest and the two-entry LHAS
popup is clear of the legend and the sheet. Then look at the screenshots in
`test/out/` (desktop India, Sunda, Myanmar-in-Sunda, fixed-site, box drag,
fit editing, shape drawing, box fit, the SVG in Plate Carrée and UTM, uploads, global Australia-fixed, outlier popup, three
datasets, shared-station popup and world copies; phone sheet, collapsed, box mode, tap fit,
global Eurasia-fixed, shared-station popup and About). For map changes, also
look at a zoomed-in phone view (seams, label density).

When adding a bundled dataset: keep the published table verbatim in `data/`
with a script in `tools/` that converts it, document it in `data/README.md`,
add it to `BUNDLED` with its data frame (a `PRESETS`/`PLATES` id, or a
`DATA_FRAMES` entry with its source) and a colour, cite it in the About text,
and add a unit test that checks the CSV against the verbatim table.

When adding a dataset to the default set: keep the published table verbatim in
`data/`, extend `tools/merge-default.py` (frame rotation, duplicates rule),
document it in `data/README.md`, and add a unit test that checks its rows in
`default-velocities.csv` against the JS frame code.

When adding a frame preset: put the pole relative to ITRF2014 with its
citation and DOI in `PRESETS`, add it to `test/frames_reference.py`, regenerate
the fixture, and sanity-check a known site or relative motion in
`unit.test.mjs` (the Sunda sign was caught this way).
