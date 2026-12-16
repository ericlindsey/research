# Reference frame explorer: plan

## Status (v0.9)

Checked in headless Chromium at desktop and iPhone 13 sizes (see CLAUDE.md,
Verifying). v0.7 not yet tried on a real phone. Renamed from
"GNSS velocities" (`gnss-velocities/`) in v0.6; the old folder now only
redirects here.

- Default data: Panda & Lindsey (2024) plus the Myanmar velocities of
  Lindsey et al. (2023), 918 sites, India-fixed; the popup names the source.
- Frames: India (Panda et al. 2020), ITRF2014, Myanmar (Lindsey et al. 2023),
  Sunda (Kreemer et al. 2014), Custom (pole lat/lon/rate sliders and boxes),
  and any of the GSRM v2.1 plates (Kreemer et al. 2014) but Burma from a list.
- Datasets, shown together, each in its own colour (changeable): India,
  Himalaya, Myanmar (the default data); China, Wang & Shen (2020), 3273
  sites; Global (NGL MIDAS), a bundled copy of NGL's MIDAS IGS20
  velocities (21 887 sites, file of 2026-12-14, 218 flagged as outliers and
  hidden unless "Show outliers" is ticked); and uploads (a raw MIDAS
  file too), each with its own frame and a remove button. A station in
  several sets lists every velocity in its popup.
- Settings are in the page address (v0.7): Copy link and Reset; the bare
  address starts with the defaults.
- The data and basemap repeat on every copy of the world, as the tiles do
  (v0.7).
- With the global data on, buttons for Eurasia, N. America, Pacific,
  S. America, Australia and Africa (GSRM v2.1) join the presets.
- Fit a frame to sites you choose (weighted or not), with the pole's 1σ,
  RMS residual and χ²/dof; the chosen sites get green rings. Choose them by
  dragging a box, drawing a shape around them, or tapping them one by one;
  after a box or shape, taps add or remove sites and the fit follows at once
  (one site: the frame holds it fixed). The popup also has Add to / Remove
  from fit.
- Hold a site fixed: the frame moves to the nearest one that keeps it at
  rest, and moving one pole slider sets the other two so it stays at rest.
- Vector scale slider (log), 1σ / 95% error ellipses, hide sites with σ above
  a threshold, site names.
- Hillshade computed in the browser from AWS Terrain Tiles; Natural Earth
  borders and place names; PB2002 plate boundaries; each can be turned off.
- Upload a CSV/text file (same columns, optional correlation), choose its
  frame; download the shown velocities in the current frame as CSV.
- Download the arrows in view as an SVG with a labelled graticule, in Plate
  Carrée, Web Mercator, UTM or a Lambert conformal conic (v0.9).

## Decisions

- **SVG export for overlay in Illustrator (v0.9).** Asked for (a geologist's
  request): the arrows on screen and a graticule only, "in WGS84" so the file
  can be scaled onto a map; then a choice of common projections. Plan agreed
  with the owner: what is drawn now (frame, filter, view, colours), named
  groups per layer and dataset, arrows at their screen length in true
  azimuth (as GMT `psvelo`), a scale arrow, and the PROJ string and page
  mapping in the file's description. Projections: Plate Carrée, Web
  Mercator, UTM (zone of the view centre), Lambert conformal conic
  (parallels from the view). Checked against PROJ (pyproj fixture) to 1 mm
  and 1e-4° of convergence. Open: whether to clip arrows at the neatline,
  add other projections (Albers, polar stereographic), or let the user set
  the UTM zone or conic parallels.

- **Global data is a bundled copy, not fetched live (v0.5).** Asked for: load
  `midas.IGS.txt` from geodesy.unr.edu dynamically. NGL's server sends no
  `Access-Control-Allow-Origin` header (checked December 2026), so a browser
  on github.io may not read it. Instead `tools/update-midas.py` converts it
  to `data/midas-igs20.csv` (1.7 MB, 0.6 MB gzipped), the app loads that and
  shows its date, and the upload reads a raw MIDAS file for the latest.
  The copy is refreshed **by hand** (run the script and commit), as the
  owner chose (December 2026); no scheduled Action. After a refresh,
  re-run `tools/convert-wang-shen.py --fit` to see that the China tie
  still holds. If NGL ever adds CORS, the app could fetch the URL directly.
- **MIDAS outliers are flagged, not dropped (v0.8).** Asked for: find the
  sites with velocities of hundreds to thousands of mm/yr, or unlike their
  neighbours, and add "Show outliers" (off by default). `update-midas.py`
  writes an `outlier` column (empty, or the reason): faster than 250 mm/yr,
  or more than max(20 mm/yr, 4 × the neighbours' median scatter) from the
  component-wise median of the up to 10 nearest sites within 100 km (3 at
  least). On the 2026-12-14 file: 218 of 21 887 (58 too fast: Antarctic and
  Greenland ice, volcanoes, failed estimates of 100 m/yr; 160 unlike their
  neighbours). The thresholds are a first guess for the owner to judge;
  Tohoku post-seismic sites in Japan with short spans are among the
  neighbour flags. Uploaded raw MIDAS files are not flagged (the check is
  only in the Python tool); a JS port would do it.
- **GSRM v2.1 poles from Kreemer's file, not the pasted table (v0.5).** The
  table given to us (Kreemer et al. 2014) is the Pacific-fixed one (PA =
  0, 0, 0). The poles relative to IGS08 are in GSRM's `poles.IGS08`
  (geodesy.unr.edu/GSRM/), kept verbatim in `data/`; it equals `poles.PA`
  plus the IGS08–Pacific pole given at the end of that file (to 0.001
  mm/yr). The pasted table matches `poles.PA` except Arabia (longitude
  −45.94 vs −44.94) and Yangtze (64.56, −82.47 vs 64.79, −82.64); MintPy's
  copy of the paper's no-net-rotation table agrees with the file for both,
  so those two pasted rows look like typos. (MintPy labels that NNR table
  "IGS08".) The Sunda preset is the GSRM IGS08 Sunda pole rounded.
- **Burma plate left out (December 2026).** The GSRM Burma pole (BU, from
  Bird 2003) made Myanmar spin about a pole near Cambodia. Checked: it is no
  mistranslation. `poles.PA`'s Burma (8.894, −75.511, 2.667) is Bird's
  PB2002 Burma–Pacific pole, `poles.IGS08`'s is that minus the IGS08 line
  as for every plate, and the app reproduces NGL's `midas.BU.txt` (21 sites)
  to 0.001 mm/yr. The pole itself is wrong for Myanmar: Burma–Sunda is
  2.17°/Myr about 12°N 105°E, which gives 60–90 mm/yr in ITRF2014 at Kalay,
  Monywa and Pyay against 35–45 observed (Lindsey et al. 2023; misfits
  32–55 mm/yr, and 30–45 mm/yr left in NGL's own Burma-fixed file at the
  Andaman and Sumatra sites). Using the Pacific-relative pole untranslated
  is worse (100–130 mm/yr misfit). The owner chose to remove it rather than
  keep it with a warning; the Myanmar preset is the frame for Myanmar.
- **IGS08 poles with IGS20 data.** ITRF2014's rotation rate is aligned to
  ITRF2008's and ITRF2020's to ITRF2014's, so the frames share their
  rotation and the poles apply as they are; translation rates differ by a
  few tenths of a mm/yr. That is less than the spread between plate models:
  GSRM v2.1 and ITRF2014-PMM differ by 0.5 mm/yr (Pacific) to 2–4 mm/yr
  (North America, India) at most. NGL applies exactly these poles to its
  IGS20 MIDAS velocities: the app reproduces its plate-fixed files to 0.001
  mm/yr (23 354 site–plate pairs over 8 plates checked; only LSJ1, in the
  NA and PA files, disagrees, by 33 and 53 mm/yr, apparently a different
  solution for that site in NGL's files).
- **Several datasets at once (v0.6).** Asked for: show MIDAS with the
  default data and uploads (they barely overlap), colours per set and
  changeable, every velocity of a shared site in the popup. All shown sets
  are rotated to ITRF2014 and joined into one table, so the frame, fit and
  fixed-site code is unchanged; each site carries its set. A fit or a
  held site uses whichever sets are shown (twins count twice in a fit).
  The "Frame of file" select is gone: each upload has its own frame in its
  row. Shared stations: same name (ignoring case and punctuation) within
  2 km; different solutions of the same site keep their own arrows.
- **China: Wang & Shen (2020) (v0.6).** Asked for: a recent compilation
  for China, which MIDAS mostly lacks. Wang & Shen (2020), 3273 sites, is
  the most complete recent field; we took the copy of their table in
  FICORO_GNSS (Castro-Perdomo 2024, MIT licence), in plain text. It is
  relative to stable Eurasia, through their own Euler vector for Eurasia
  relative to ITRF2008, (−0.087, −0.514, 0.741) mas/yr from 10 sites in
  northern Europe and Siberia (found by the owner in the paper), which the
  app uses as is. At 141 stations shared with MIDAS the two agree to an RMS
  of 0.74 mm/yr (single stations up to ~2, e.g. BJFS; mean offset under
  0.2 mm/yr). A rotation fitted to MIDAS instead (the first version of
  v0.6) is within 0.24 mm/yr of it, so the published pole is kept.
- **Plate buttons with the global data (v0.6)**: Eurasia, N. America,
  Pacific, S. America, Australia, Africa; shown only while the global data
  is on, as asked, so the default India-centred view keeps its short row.
- **Settings in the URL, not localStorage (v0.7).** Asked for: the page
  should open fresh instead of with whatever was changed last (a forgotten
  σ limit had hidden sites), and a long URL should carry the settings. The
  hash holds only what differs from the defaults, rewritten in place as
  things change, so a reload keeps the view and the bare address resets.
  Not in it: uploads (too big) and the fit's site list (the fit's pole is).
  The hash is never sent to a server, so the privacy rule still holds.
- **World copies (v0.7).** Panning more than 180° east or west showed the
  repeated tiles without data. The overlays now draw once per copy in view
  rather than using Leaflet's `worldCopyJump` (which snaps the view back to
  −180…180), as that would still leave one side empty at zoom 2 on a wide
  screen and break networks parsed east of 180°.
- MIDAS lines with σ = 9999.999 m/yr (no uncertainty; 17 of 21 904) are
  left out, as their ellipses would cover the map.

- **Sunda pole sign.** The pole was given as (51.079°N, −94.632°E,
  −0.333°/Myr) wrt ITRF14. With the minus sign Sunda would move ~29 mm/yr
  *west* in ITRF2014 and India–Sunda would be 84 mm/yr toward N65°E at
  Bangladesh. With +0.333 Singapore moves 29 E / 7 S, India–Sunda is
  39 mm/yr toward N6°E (Panda et al. 2020: ~37, N11°E) and Myanmar–Sunda is
  ~23 mm/yr northward on the Sagaing fault (Lindsey et al. 2023: 20–23). So
  the app uses **+0.333**. Confirmed by the owner (December 2026).
- **Merging Lindsey et al. (2023) into the default data**: the published
  tables stay verbatim; `tools/merge-default.py` rotates Lindsey's ITRF2014
  velocities to India-fixed and writes `data/default-velocities.csv`. For the
  31 sites in both, the Lindsey et al. (2023) solution is kept, so Myanmar is
  one consistent solution; at some Myanmar sites the two differ by 5–7 mm/yr
  (HTIS, WETL, SWBO), see `data/README.md`. **Owner: is that the right
  choice?** `--prefer panda` flips it.
- **Frames as rotation vectors (v0.3).** All frame maths is linear in the
  Cartesian rotation vector; the Euler pole is only the display. The
  east/north translation was removed (not a frame change); "fix this site"
  now picks a rotation instead.
- **Choosing sites (v0.4).** Box, shape and taps all edit one selection.
  Drawing a box or shape replaces it; taps toggle single sites while the
  "Done" banner shows (map taps then choose sites instead of opening the
  popup). Moving a pole slider or picking a preset ends the fit. Starting
  taps with a site held fixed makes it the first selected site.
- **Fit uncertainties**: formal when weighted, but scaled by √(χ²/dof) when
  that is above 1. The Lindsey et al. (2023) continuous sites have formal
  sigmas of 0.01–0.03 mm/yr, so a weighted fit that includes them has
  χ²/dof in the thousands and unscaled pole sigmas would be meaninglessly
  small. Unweighted fits scale by the residual variance.
- Uploaded files are assumed to be in ITRF2014 until the user changes the
  frame in their row; the message after an upload says so.
- Arrow length is in screen pixels per mm/yr, constant through zooms (the
  usual for interactive velocity maps); default 2 (0.7 on phones).
- Spherical Earth, R = 6371 km. Differences from an ellipsoidal treatment are
  ~0.3% of the rotation velocity, far below the data uncertainties.
- Hillshade computed client-side rather than a hosted hillshade tile service:
  keyless, works with CORS, lets us tint land and sea floor to keep arrows
  legible. Labels are bundled (Natural Earth) rather than a label tile
  service, so they work everywhere and stay simple.

## Try on the phone

- [ ] Do the panel, the frame buttons and the sliders feel right one-handed?
      Is 42% of the screen for the sheet too much or too little?
- [ ] Is the default vector scale sensible at the first view? (0.7 on phones)
- [ ] Is tapping a site easy enough (26 px), and is the popup readable?
- [ ] Box fit on the phone: tap the button, drag with one finger. Is the
      hint in a good place, and is it clear you must zoom first?
- [ ] Draw shape with a finger, then tap sites to add or remove them: is the
      banner (above the collapsed panel) in the way of sites you want? It
      can hide a few at the bottom of the screen; pan the map first.
- [ ] Holding a site and dragging the pole sliders: does it feel natural?
- [ ] Is the hillshade too strong or too faint at the zooms you use?
- [ ] Upload a file from the phone (Files app): does it work?
- [ ] Three datasets on: are the colours easy to tell apart on the map, and
      is the colour picker usable on the phone?
- [ ] A shared station's popup (e.g. LHAS with China and Global on): readable?

## Ideas / open questions

- Uncertainty of the frame pole (pole covariance) propagated into the ellipses.
- A custom pole for the *data* frame of uploads (now presets only).
- Read uploads by header names (e.g. Lindsey's `Lon,Lat,Ve,Vn,Vu,Se,Sn,Su,Name`),
  not only by column order.
- Show the Euler pole (and its error ellipse after a fit) on the map.
- Fitting: fit with a site held fixed (constrained least squares); let
  pinch-zoom work while drawing a box or shape on phones; per-site residuals
  in the popup after a fit.
- An uncertainty floor or per-source scaling for weights (the tiny formal
  sigmas of continuous sites dominate weighted fits).
- Velocity profiles along a drawn line (parallel/perpendicular components).
- Colour arrows by speed or by uncertainty; vertical velocities if a dataset has them.
- Service worker for offline use of the app shell and data (tiles stay online).
- Other datasets; the MIDAS vertical velocities (they are in the file).
- Global data at world zoom is a mass of arrows: thin them by screen cell
  (keep the smallest σ) when zoomed out, or show speed as colour?
- Outlier thresholds (v0.8): tune after a look on the phone; flag uploaded
  MIDAS files too (port the check to JS); a minimum series duration?
