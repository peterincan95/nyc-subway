# NYC subway flows

See README.md for running, data prep and how drawing works.

- Look and behaviour settings live in `src/config.js`, UI text in `src/strings.js` (Lorem ipsum strings are Peter's to write).
- The dev editor (`../carto-dev-editor`) and `window.__viz` exist on the dev server only. Registration is in `src/devEditor.js`; builds must never import it.
- `src/symbol.js`, `effects.js` and `resolve.js` are copies from the editor's `src/shared/`. Don't edit them here.
- Don't use MSAA on the half-float target in `staticPass.js`: it was very slow on the work laptop's Intel GPU, and the page crashed while it was being tested.
- Measure GPU cost with `EXT_disjoint_timer_query_webgl2`. Timing around `readPixels` gives wrong figures.
- Symbol effects not drawn: spread (grow) and band (donut) on land, moves on columns.

## Peter's decisions (don't re-ask)

- Both directions between two stations share one arc.
- Fireflies show how busy a connection is. Arcs are deliberately all equally bright (`arcs.fullRiders: 1`), so don't scale them by riders.
- Connections under `arcs.minRiders` (1) are hidden completely, arcs and fireflies, so the fireflies undercount ridership: by 4% at 5 PM, 48% at 2 AM. One fixed cutoff, not scaled by hour.
- One firefly is 10 riders to start with; it will probably end up near 1.
- Planned for later: selecting a station to isolate its connections, colour by borough or other values, a full week, a more complex basemap.
