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
