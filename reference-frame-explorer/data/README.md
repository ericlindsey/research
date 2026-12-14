# Data

## default-velocities.csv (what the app loads)

918 sites, India-fixed, built by `tools/merge-default.py` from the two
published tables below (kept verbatim). Columns: `site, lon, lat, ve_mm_yr,
vn_mm_yr, se_mm_yr, sn_mm_yr, rho, source`; `rho` is empty (not published)
and `source` names the paper.

- The 111 Lindsey et al. (2023) sites are moved from ITRF2014 to India-fixed
  by subtracting the rotation of the Panda et al. (2020) India pole
  (50.82°N, 9.28°E, 0.538°/Myr; sphere of 6371 km, as in `js/frames.js`),
  rounded to 0.0001 mm/yr. Uncertainties are as published; the vertical
  velocities are dropped (they stay in the source file).
- **Duplicates**: 31 sites are in both tables (same name, within 0.4 km):
  BHAM CHIT HAKA HGAT HTIS INND KANI KATH KLNA KWEH LEGY MIND MOGA MYIT MYOT
  NAMT NAMY PEIN PHAK PUTA SAYE SLET SRIM SUST SWBO TANA THIT TNYO VLKA WETL
  WUNT. The Lindsey et al. (2023) solution is kept, so Myanmar comes from one
  solution (`--prefer panda` keeps the other). At the Bangladesh and NE India
  continuous sites (CHIT HGAT KLNA SLET SRIM SUST VLKA) the two agree within
  0.6 mm/yr after the rotation, so the frames are consistent; at some Myanmar
  sites the solutions differ by several mm/yr (HTIS 7, WETL 6.5, SWBO 5).
- `CHAU` is a name in both tables for two places 1830 km apart; both are kept.
  Lindsey's HAK2 and HAK3 sit on HAKA (within 30 m) and are kept, as published.
- Lindsey et al. (2023) uncertainties of the continuous sites are small
  (0.01–0.03 mm/yr) next to the Panda compilation's (about 0.4–0.6), so
  their ellipses look tiny.


## midas-igs20.csv (the "Global (NGL)" data)

GNSS velocities of about 22 000 stations worldwide, **IGS20** (used as
ITRF2014 in the app: the frames share their rotation rate), from the Nevada
Geodetic Laboratory (NGL), estimated with MIDAS.

- **Source**: `https://geodesy.unr.edu/gps_timeseries/IGS20/midas/midas.IGS.txt`,
  converted by `tools/update-midas.py`; the file's date is in the first
  comment line (2026-12-13 for the first copy, 2026-12-14 now: 21 887 sites).
- **Citations**: Blewitt, G., Hammond, W. C. & Kreemer, C. (2018), Harnessing
  the GPS data explosion for interdisciplinary science, *Eos* 99,
  [doi:10.1029/2018EO104623](https://doi.org/10.1029/2018EO104623); Blewitt,
  G., Kreemer, C., Hammond, W. C. & Gazeaux, J. (2016), MIDAS robust trend
  estimator for accurate GPS station velocities without step detection,
  *J. Geophys. Res. Solid Earth* 121, 2054–2068,
  [doi:10.1002/2015JB012552](https://doi.org/10.1002/2015JB012552).
- **Columns**: `site, lon, lat` (degrees; longitude wrapped into −180…180
  from NGL's −360…0, both rounded to 1e-5°), `ve_mm_yr, vn_mm_yr`,
  `se_mm_yr, sn_mm_yr` (1σ), `rho` (empty: MIDAS gives no correlation),
  `source` (`NGL MIDAS <first>–<last epoch>`, decimal years), `outlier`
  (empty, or why the site is flagged; see below).
- Velocities and uncertainties are NGL's m/yr values × 1000, exactly (3
  decimals in mm/yr). The 17 stations that MIDAS gives an uncertainty of
  9999.999 m/yr (none estimated) are left out. Vertical velocities and the
  other MIDAS columns are not kept.
- **Outliers** are flagged by `tools/update-midas.py`, not removed (the app
  hides them unless "Show outliers" is ticked): horizontal speed over
  250 mm/yr, or more than max(20 mm/yr, 4 × the neighbours' median scatter)
  from the component-wise median of the up to 10 nearest sites within
  100 km (at least 3; sites flagged for speed are not used as neighbours).
  The 2026-12-14 copy has 218 flagged: 58 for speed (moving ice in
  Antarctica and Greenland, volcanoes, landslides, and MIDAS's 100 m/yr
  failures), 160 against their neighbours. The count is in the third
  comment line; `update-midas.py --list` prints them.
- Not kept verbatim (5.4 MB, and it changes every week); the app can read
  a raw `midas.IGS.txt` if you upload one.

## china-wang-shen-2020.csv, wang-shen-2020.raw (the "China" data)

GNSS velocities of continental China and its surroundings, 3273 sites,
**relative to stable Eurasia** as published.

- **Citation**: Wang, M. & Shen, Z.-K. (2020), Present-day crustal
  deformation of continental China derived from GPS and its tectonic
  implications, *J. Geophys. Res. Solid Earth* 125, e2019JB018774,
  [doi:10.1029/2019JB018774](https://doi.org/10.1029/2019JB018774).
- **Source**: `wang-shen-2020.raw` is a byte-for-byte copy of
  `raw_input/wang_shen_2020.raw` in FICORO_GNSS (Castro-Perdomo, N. 2024,
  [github.com/ncperdomo/FICORO_GNSS](https://github.com/ncperdomo/FICORO_GNSS),
  MIT licence, [doi:10.5281/zenodo.13921189](https://doi.org/10.5281/zenodo.13921189)),
  a compilation that holds the paper's table. Columns (GAMIT/GLOBK `.vel`
  order, whitespace separated): lon, lat (degrees), ve, vn, e_adj, n_adj,
  se, sn (mm/yr, 1σ), rho, vu, u_adj, su, site.
- **Converted** by `tools/convert-wang-shen.py` to the app's columns
  (`site, lon, lat, ve_mm_yr, vn_mm_yr, se_mm_yr, sn_mm_yr, rho, source`);
  values are copied verbatim (a unit test checks every row). The `_GPS`
  suffix FICORO adds to names is removed; names it marked `_GP1` are kept.
  Vertical columns are dropped. Six names occur twice for different places
  (JIRI, KAZA, MALI, POKH, TALA, TENG); both are kept.
- **Frame**: stable Eurasia, defined in the paper by their Euler vector
  of Eurasia relative to ITRF2008, (−0.087, −0.514, 0.741) mas/yr,
  estimated from 10 sites in northern Europe and Siberia. The app uses it
  as the data frame `ws2020` (`js/frames.js`: 54.8727°N, −99.6069°E,
  0.25167°/Myr; ITRF2008 shares its rotation rate with ITRF2014 and IGS20).
  Checked against `midas-igs20.csv` at the stations both have (within
  0.5 km; MIDAS series of at least 4 years with σ under 1 mm/yr; 152
  shared, 141 after dropping residuals over 3 RMS): RMS 0.74 mm/yr, mean
  offset −0.16 E, −0.14 N mm/yr. The best-fitting rotation is within 0.24
  mm/yr of it at every site (`convert-wang-shen.py --fit`). It is within
  0.4 mm/yr of the GSRM v2.1 Eurasia pole.

## gsrm-v2.1-poles-igs08.txt, gsrm-v2.1-poles-pa.txt

Plate rotation poles of the Global Strain Rate Model v2.1, Kreemer, C.,
Blewitt, G. & Klein, E. C. (2014), A geodetic plate motion and Global Strain
Rate Model, *Geochem. Geophys. Geosyst.* 15, 3849–3889,
[doi:10.1002/2014GC005407](https://doi.org/10.1002/2014GC005407).

- **Source**: `poles.IGS08` and `poles.PA` from
  [geodesy.unr.edu/GSRM/](https://geodesy.unr.edu/GSRM/) (dated 2020-04-30),
  byte-for-byte copies. Columns: latitude (°N), longitude (°E), rate (°/Myr,
  counter-clockwise positive), plate code.
- `poles.IGS08`: relative to IGS08; these are the app's plate frames
  (`PLATES` in `js/frames.js`). `poles.PA`: relative to the Pacific plate,
  ending with the poles of the ITRF08 (IGS08), APM and NNR frames relative
  to Pacific; `poles.IGS08` = `poles.PA` + the IGS08 line, to 0.001 mm/yr.
- Codes marked in the paper: BU, EA, GP, JZ, NI, SS are from Bird (2003) and
  CL, CO, CP, JF, LW, RI, SC, SW from DeMets et al. (2010), tied to IGS08
  through the Pacific plate.
- The app leaves out Burma (BU): Bird's pole is about twice too fast in
  Myanmar (see `PLAN.md`). The files are kept verbatim, BU included.
- Why the file and not the paper's table: see `PLAN.md` (Decisions).

## panda-lindsey-2024.csv

GNSS velocity compilation for the India–Eurasia collision zone (Himalaya,
Tibet, Indo-Burman ranges and peninsular India), 838 sites.

- **Source**: Data Set S1 (`2024jb029819-sup-0002-data_set_si-s01.txt`) of
  Panda, D., & Lindsey, E. O. (2024), *Journal of Geophysical Research: Solid
  Earth*, [doi:10.1029/2024JB029819](https://doi.org/10.1029/2024JB029819).
- **Columns**: `site, lon, lat` (degrees), `ve_mm_yr, vn_mm_yr` (east and north
  velocity, mm/yr), `se_mm_yr, sn_mm_yr` (1-sigma uncertainties, mm/yr). No
  east–north correlation is given, so error ellipses are axis-aligned.
- **Frame**: India-fixed, using the India–ITRF2014 pole of Panda et al. (2020)
  (50.82°N, 9.28°E, 0.538°/Myr). Checked: interior India sites are near zero
  (IISC 0.29 E, −0.57 N), and adding that pole gives IISC 42.3 E, 34.5 N mm/yr
  in ITRF2014, its known velocity.
- **Converted** with `tools/convert-velocities.py`; values are copied verbatim
  (only the separator and header changed).
- Site names are as published, including the `*` (18 sites) and `#` (2 sites)
  suffixes, whose meaning is given in the paper. Two names occur twice:
  `HNLE` (two nearby solutions) and `RANG` (two different places).

## lindsey-2023-itrf14.csv

Myanmar GNSS velocities, 111 sites, **ITRF2014**.

- **Source**: supplementary table (`1-s2.0-S0012821X23003977-mmc1.csv`) of
  Lindsey, E. O., et al. (2023), Active subduction and strain partitioning in
  western Myanmar revealed by a dense survey GNSS network, *Earth and
  Planetary Science Letters* 622, 118384,
  [doi:10.1016/j.epsl.2023.118384](https://doi.org/10.1016/j.epsl.2023.118384).
- Byte-for-byte copy. Columns: `Lon, Lat` (degrees), `Ve, Vn, Vu` (mm/yr),
  `Se, Sn, Su` (1 sigma, mm/yr), `Name`. Note the column order differs from
  the app's upload format.

## basemap.json

Country borders, country and city names, and plate boundaries, built by
`tools/build-basemap.py` (its docstring lists the source files):

- [Natural Earth](https://www.naturalearthdata.com/) 1:50m land borders and
  country label points, 1:10m populated places (public domain).
- PB2002 plate boundaries, Bird (2003), *Geochem. Geophys. Geosyst.*,
  [doi:10.1029/2001GC000252](https://doi.org/10.1029/2001GC000252), GeoJSON by
  Hugo Ahlenius / Nordpil, [ODC-By 1.0](https://github.com/fraxen/tectonicplates).
