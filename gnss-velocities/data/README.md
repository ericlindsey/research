# Data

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

## basemap.json

Country borders, country and city names, and plate boundaries, built by
`tools/build-basemap.py` (its docstring lists the source files):

- [Natural Earth](https://www.naturalearthdata.com/) 1:50m land borders and
  country label points, 1:10m populated places (public domain).
- PB2002 plate boundaries, Bird (2003), *Geochem. Geophys. Geosyst.*,
  [doi:10.1029/2001GC000252](https://doi.org/10.1029/2001GC000252), GeoJSON by
  Hugo Ahlenius / Nordpil, [ODC-By 1.0](https://github.com/fraxen/tectonicplates).
