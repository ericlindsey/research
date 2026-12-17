# tools

Interactive web apps for geodetic research (GNSS, InSAR, crustal deformation),
co-created with AI. The repo was called `research` until December 2026; it was
renamed so that the personal website (repo `ericlindsey/ericlindsey.github.io`,
planetmechanic.net) keeps its `/research/` page. GitHub Pages serves this repo
at `ericlindsey.github.io/tools/` (and `planetmechanic.net/tools/` once that
domain points at the website). The root is a landing page and each app lives
in its own top-level folder and is fully self-contained, as in the `webtools`
repo this file was copied from.

## Repo layout

```
/                  repo root: README, LICENSE, this file
/index.html        landing page for GitHub Pages, linking each app (and VisualQuakes, a separate repo)
/img/              images for the landing page (icons for apps hosted elsewhere)
/reference-frame-explorer/  GNSS velocity map with switchable reference frames (see its CLAUDE.md and PLAN.md)
/gnss-velocities/  a redirect to reference-frame-explorer/ (the app's old name), for old links
```

## Conventions for every app

- **One folder per app.** Nothing in one app's folder may import from another's.
  If code is ever worth sharing, we will create a `/shared` folder deliberately.
- **Static and build-free by default.** An app must run by serving its folder with
  any static file server and opening `index.html`. No bundler, no transpiler, no
  `npm install` needed to use it. Third-party libraries are vendored into the app's
  `vendor/` folder at a pinned version, with their licence (no CDN at runtime for
  code). Map tiles and other remote data may come from a service, listed below.
- **Phones first.** Most of these are first tried on a phone: large tap targets,
  readable at arm's length, and no hover-only controls. Maps and plots take the
  whole screen, with translucent, collapsible controls on top (the style of
  `ericlindsey/visualquakes`).
- **Free, keyless services only** unless we decide otherwise for an app. Say which
  services an app calls in its CLAUDE.md, and credit them in the app where their
  terms ask for it.
- **Data and citations.** Research datasets kept in the repo are plain text (CSV)
  in the app's `data/` folder, with a README there giving the source, the
  citation (with DOI), the units and the reference frame. The app cites the
  same papers in its About text. Reference values (Euler poles and the like)
  name the paper they come from, in the code and in the app.
- **Correctness.** Geodetic computations (frame rotations, projections, error
  propagation) are checked by tests against an independent calculation (e.g. a
  short NumPy script whose output is a test fixture), not only by eye.
- **Each app folder has its own `CLAUDE.md`** (architecture, conventions, how to
  verify) and, while in active development, a `PLAN.md` (roadmap and open questions).
  Read both before changing an app. Keep them current: when a decision in PLAN.md is
  made or changed, update the file in the same commit as the code.
- **No copyrighted assets.** Icons, images and text are made by us or generated in
  code; map data is open data with its attribution shown.
- **Privacy.** Uploaded files and settings stay on the device (memory,
  localStorage, or the URL's `#hash`, which browsers do not send to the
  server); send to a service only what it needs to answer (e.g. a map tile).

## Running an app locally

```
cd <app-folder>
python3 -m http.server 8000     # then open http://localhost:8000
```

ES modules do not load from `file://`, so always use a server. Geolocation, the
service worker and the wake lock need a secure origin: `localhost` or HTTPS (GitHub
Pages is HTTPS).

## Verifying changes

Never report a change as working on the strength of reading the code. Run the app
in a real browser (headless Chromium via Playwright is fine), check the console for
errors, and look at a screenshot, at a phone size as well as a desktop size. Each
app's CLAUDE.md lists its own checks.

## Git

- Small, focused commits with a message that says what changed and why.
- When a substantial change is ready to test (it runs, the checks in the app's
  CLAUDE.md have been done, and its docs are current), push it and open a pull
  request without waiting to be asked. Put what changed, how it was checked, and
  how to try it in the description. If a pull request for the branch is already
  open, push to it and update its description instead of opening another.
- **The owner merges a pull request as soon as it is opened**, to test it on the
  phone from GitHub Pages, unless they say otherwise. So treat each pull request as
  done once opened: before pushing follow-up work, check whether it was merged
  (`gh api repos/ericlindsey/tools/pulls/<n> --jq .merged`). If it was, start
  the branch again from the latest `main`, bring over any commits that did not make
  it in, and open a new pull request for them. Never assume a push to a merged
  branch reached `main`.
- Do not watch CI or pull request comments: this repo does not use them. The
  owner tests the pull request and reports problems in the conversation.
