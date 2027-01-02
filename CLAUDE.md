# NYC subway flows

See README.md for running, data prep, publishing and how drawing works.

- "Commit and publish" means the full release in `../nyc-311-calls/docs/building-a-311-app.md` (section 1). Changed data goes in a new R2 version folder first.

- Look and behaviour settings live in `src/config.js`, UI text in `src/strings.js` (Lorem ipsum strings are Peter's to write).
- The dev editor (`../carto-dev-editor`) and `window.__viz` exist on the dev server only. Registration is in `src/devEditor.js`; builds must never import it.
- `src/symbol.js`, `effects.js`, `resolve.js` and `labels.js` are copies from the editor's `src/shared/`. Don't edit them here.
- Don't use MSAA on the half-float target in `staticPass.js`: it was very slow on the work laptop's Intel GPU, and the page crashed while it was being tested.
- Measure GPU cost with `EXT_disjoint_timer_query_webgl2`. Timing around `readPixels` gives wrong figures.
- Symbol effects not drawn: spread (grow) and band (donut) on land, moves on columns, outlines and moves on buildings.
- DEM tiles must be read with GDAL: Pillow returns made-up heights for their empty ocean blocks.

## Peter's decisions (don't re-ask)

- Both directions between two stations share one arc.
- Fireflies show how busy a connection is. Arcs are deliberately all equally bright (`arcs.fullRiders: 1`), so don't scale them by riders.
- Arcs under `arcs.minRiders` (3) are hidden, but their fireflies still show, so the fireflies add up to the real ridership. With a station selected there is no cutoff: all its arcs show.
- Colour is by borough of destination. Arcs mix both directions' colours, weighted by riders. The colours live in `fireflies.classes`; arcs and legend read them from there. The panel's lists have no borough swatches for now (Peter's choice).
- A station's "riders" are its departures plus arrivals in the hour. Panel figures count everyone, including connections whose arc is hidden.
- Switching a borough off in the legend hides trips to it (fireflies, and that direction of each arc). An arc goes only when neither direction is left. Panel figures don't change.
- The overview's riders are trips (each counted once), so its stations' riders, departures plus arrivals, add up to twice that.
- One firefly is 10 riders to start with; it will probably end up near 1.
- The selected station's marker faces the camera; lying flat on the ground was tried (`stops.flatSelected`).
- Planned for later: colour by other values, light that follows the time of day.
