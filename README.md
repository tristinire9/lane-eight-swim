# Lane Eight

A 3D swimming race in the browser. Seven rivals, eight lanes, and it's all about timing.

| Key | Does |
|---|---|
| **A** / **D** | Pull with the left / right arm. Hold for a full, strong stroke; tap for a quick, weak one |
| **W** / **S** | Tip forward (dive) / back (come up) |
| **Space** | Breathe, timed as an arm finishes its pull. Mistime it and you swallow water |
| **C**, **Esc**, **R** | Camera, pause, restart |

- **Start:** lean with W on the block, then hit A or D on the gun.
- **Stroke:** catch with one arm as the other finishes. Holding on too long wastes time.
- **Turn:** tap W about a metre from the wall.

On a phone or tablet, on-screen pads do the same jobs.

## Working on it

```
npm install
npm run dev     # http://localhost:5199
npm test        # physics and race tests
npm run build   # type-check, then dist/
```

`src/types.ts` holds the contracts. `src/sim` (physics, rivals), `src/world` (3D) and `src/ui`
(menus, HUD, touch) depend on it and not on each other; `src/main.ts` joins them. Every number
that affects feel is in `src/sim/tuning.ts`. Rivals swim with the same physics as the player.

Render deploys `main` as a static site (`render.yaml`).
