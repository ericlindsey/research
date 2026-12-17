# tools

Interactive web apps for geodesy, co-created with AI, served at
<https://ericlindsey.github.io/tools/>. (This repo was called `research` until
December 2026.)

- **[Reference frame explorer](reference-frame-explorer/)**: GNSS velocity
  arrows with error ellipses on a hillshade map, in a reference frame you
  choose (ITRF2014, any of the 50 GSRM v2.1 plates, regional poles, a custom
  Euler pole, a frame fitted to sites you pick, or fixed on any site). Bundled
  data: the compilation of Panda & Lindsey (2024),
  [doi:10.1029/2024JB029819](https://doi.org/10.1029/2024JB029819), with the
  Myanmar velocities of Lindsey et al. (2023),
  [doi:10.1016/j.epsl.2023.118384](https://doi.org/10.1016/j.epsl.2023.118384);
  China, Wang & Shen (2020); and the global MIDAS velocities of the Nevada
  Geodetic Laboratory. You can upload your own and show several at once.

Each app is a static folder with no build step. To run one locally:

```
cd reference-frame-explorer
python3 -m http.server 8000   # then open http://localhost:8000
```
