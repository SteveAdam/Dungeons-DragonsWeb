# P5-11: optional 3D dice

Rolls can be shown as 3D dice that land on the server's result. This is a visual layer only: the server rolls, the dice
are told where to land, and every number in text comes from the server's data, never from the animation. The setting is
off by default.

## The library

[`@3d-dice/dice-box-threejs`](https://github.com/3d-dice/dice-box-threejs) 0.0.12, MIT licence (© Frank Ali).

- **Forced results:** `roll("2d20@17,4")` makes two d20 land on 17 and 4. The library simulates the throw first, puts
  the asked-for numbers on the faces the dice will land on, then plays the throw.
- **Size:** 545 kB minified, 142 kB gzipped, in its own chunk (`dice-box-threejs.es-*.js`). It carries its own copy of
  three.js r143 and cannon-es, so nothing else is installed. It is loaded only on the first roll with 3D dice on.
- **Why this one:** `@3d-dice/dice-box` (Babylon.js) takes only plain notation, without forced results, and
  `threejs-dice` is built on three.js r90 from 2018.
- **Known limits:**
  - No release since 2022.
  - It finds its container by a CSS selector and fires page-wide `rollComplete` events.
  - It adds a window resize listener that it never removes, so the app makes one dice box and keeps it.

## How it works

| Piece            | File                                                                 | What                                                                                                                                                                                              |
| ---------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The setting      | `state/displaySettings.ts`, `components/DisplaySettingsControls.tsx` | "3D dice" in the Display menu, saved in localStorage, off by default.                                                                                                                             |
| The device check | `lib/dice3d/capability.ts`                                           | WebGL, and a median frame time of 40 ms or less over 12 frames. A yes, and a missing WebGL, are kept for the page load; a slow frame is checked again the next time.                              |
| The hook         | `hooks/useDice3d.ts`                                                 | `on` is true only with the setting on, no reduced motion asked for, and a capable device. A failed load turns it off. `play(values)` imports the tray, and so the library, only when called.      |
| The notation     | `lib/dice3d/notation.ts`                                             | `2d20@17,4`. At most 4 dice; any value that is not a face refuses to play.                                                                                                                        |
| The engine       | `lib/dice3d/engine.ts`                                               | The dice box in the parchment colours, read from the CSS tokens (`--desk`, `--paper`, `--gold`). No textures and no sounds, so nothing is fetched.                                                |
| The tray         | `lib/dice3d/tray.ts`                                                 | A layer over the page, hidden from assistive technology. It plays the throw for at most 1.5 s, and a tap skips it. It always resolves, so the caller always goes on to show the server's numbers. |

## Where it is used

- **The odds popup:** with 3D dice on, the 2D faces show "?" and the result text waits until the dice land or the throw
  ends. Then the server's faces and total appear as before. With 3D dice off, nothing changes.
- **Combat attacks:** the attack result now carries `dice`, every d20 thrown (two with advantage or disadvantage). The
  result's words appear once the dice are done. Damage dice may use 3D dice later.

## Tuning (measured in a browser)

- **Physics:** gravity ×4000 and strength 0.4. The dice come to rest well inside a second; the library calls them settled
  after 1.1 to 1.8 s, because the physics engine waits a second of stillness first. The tray stops at 1.5 s.
- **Iteration limit:** this stays at the library's default (1000). With a limit of 70, a die once showed 16 when told
  17, because the simulation was cut off before it came to rest.
- **Checked in the app:** each forced throw (1, 2 and 4 dice) landed on the values it was given.

## Bundle size check

`pnpm check:bundle` (in CI after the build) gzips the entry script and every chunk `index.html` preloads.

- **Limit:** it fails above `apps/web/bundle-budget.json` (306,282 bytes, the size before P5-11) plus 4,096 bytes. It
  also fails if any of those chunks contains the dice library.
- **After P5-11:** with the feature off the main bundle is about 307.5 kB (+1.3 kB, the setting and the hook).
- **Updating the budget:** `node scripts/check-bundle.mjs --update` records the current size. Do that only when a change
  is meant to make the main bundle bigger.

## Tests

- `lib/dice3d/notation.test.ts`, `capability.test.ts`, `tray.test.ts` (the library mocked: every case lands on the
  server's values; the time limit, a tap, a failed load, a failed throw), `engine.test.ts`.
- `hooks/useDice3d.test.tsx`: off by default; no WebGL; a weak device; reduced motion; a failed load.
- `components/odds/OddsPopup.test.tsx`: with 3D dice on, the faces and total shown are the server's (normal, advantage,
  disadvantage, a 1 and a 20), and nothing is shown before the dice land. With 3D dice off, nothing is thrown.
- `pages/combat/CombatPage.test.tsx`: an attack's two d20 are thrown, then the result is shown.
- `state/displaySettings.test.tsx`: the setting is off by default and saved.
- `combat/handler.test.ts`: the attack result carries the d20.
- `scripts/bundle-size.test.mjs`: the bundle measure and the verdict.

## Deploying

Redeploy the `combat` function: the attack result now includes `dice`. There is no migration.
