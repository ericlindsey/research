# GNSS velocities: plan

## Status (v0.3)

Checked in headless Chromium at desktop and iPhone 13 sizes (see CLAUDE.md,
Verifying). Not yet tried on a real phone.

- Default data: Panda & Lindsey (2024) plus the Myanmar velocities of
  Lindsey et al. (2023), 918 sites, India-fixed; the popup names the source.
- Frames: India (Panda et al. 2020), ITRF2014, Myanmar (Lindsey et al. 2023),
  Sunda (Kreemer et al. 2014), Custom (pole lat/lon/rate sliders and boxes).
- Fit a frame to the sites in a box you drag (weighted or not), with the
  pole's 1σ, RMS residual and χ²/dof; the fitted sites get green rings.
- Hold a site fixed: the frame moves to the nearest one that keeps it at
  rest, and moving one pole slider sets the other two so it stays at rest.
- Vector scale slider (log), 1σ / 95% error ellipses, hide sites with σ above
  a threshold, site names.
- Hillshade computed in the browser from AWS Terrain Tiles; Natural Earth
  borders and place names; PB2002 plate boundaries; each can be turned off.
- Upload a CSV/text file (same columns, optional correlation), choose its
  frame; download the velocities in the current frame as CSV.

## Decisions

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
- **Fit uncertainties**: formal when weighted, but scaled by √(χ²/dof) when
  that is above 1. The Lindsey et al. (2023) continuous sites have formal
  sigmas of 0.01–0.03 mm/yr, so a weighted fit that includes them has
  χ²/dof in the thousands and unscaled pole sigmas would be meaninglessly
  small. Unweighted fits scale by the residual variance.
- Uploaded files are assumed to be in ITRF2014 until the user changes "Frame
  of file"; the message after an upload says so.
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
- [ ] Holding a site and dragging the pole sliders: does it feel natural?
- [ ] Is the hillshade too strong or too faint at the zooms you use?
- [ ] Upload a file from the phone (Files app): does it work?

## Ideas / open questions

- Uncertainty of the frame pole (pole covariance) propagated into the ellipses.
- A custom pole for the *data* frame of uploads (now presets only).
- Read uploads by header names (e.g. Lindsey's `Lon,Lat,Ve,Vn,Vu,Se,Sn,Su,Name`),
  not only by column order.
- Choose which source datasets to show (checkboxes per paper).
- Share a view by URL (frame, pole, fixed site, map view in the hash).
- Show the Euler pole (and its error ellipse after a fit) on the map.
- Box fit: lasso/polygon selection; add or remove single sites by tapping;
  fit with a site held fixed (constrained least squares); let pinch-zoom
  work while in box mode on phones.
- An uncertainty floor or per-source scaling for weights (the tiny formal
  sigmas of continuous sites dominate weighted fits).
- Velocity profiles along a drawn line (parallel/perpendicular components).
- Colour arrows by speed or by uncertainty; vertical velocities if a dataset has them.
- Service worker for offline use of the app shell and data (tiles stay online).
- More presets (Eurasia, Australia, Arabia...) and other datasets.
