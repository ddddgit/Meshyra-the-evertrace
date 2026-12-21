# pixelfx (vendored subset)

Pixel art effects as code, from https://github.com/patch-gg/pixelfx (MIT, see LICENSE and NOTICE.md),
commit `5294518ce7c72e48b6100a744596e0acf57f2826`. Unmodified copies of `src/core/` and the effects Wildbond Survivor plays, at their
original relative paths. The game drives them from `src/game/PixelFx.ts`.

To add another effect: copy `src/fx/<category>/<name>.js` (and that category's `_lib.js`) from a pixelfx
checkout into `fx/<category>/` here, then register it in `src/game/PixelFx.ts`.
