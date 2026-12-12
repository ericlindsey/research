# research

Research website and interactive web apps for geodesy, co-created with AI.

- **[GNSS velocities](gnss-velocities/)**: GNSS velocity arrows with error
  ellipses on a hillshade map, in a reference frame you choose (India,
  ITRF2014, Myanmar, Sunda, a custom Euler pole, or fixed on any site). The
  default data is the compilation of Panda & Lindsey (2024),
  [doi:10.1029/2024JB029819](https://doi.org/10.1029/2024JB029819), with the
  Myanmar velocities of Lindsey et al. (2023),
  [doi:10.1016/j.epsl.2023.118384](https://doi.org/10.1016/j.epsl.2023.118384);
  you can upload your own.

Each app is a static folder with no build step. To run one locally:

```
cd gnss-velocities
python3 -m http.server 8000   # then open http://localhost:8000
```
