# README — Project README, version label and random menu panorama

Status: incomplete (awaiting PR CI)

Depends on: M00a–M23 on `ca13544`, especially M18a and M23

Full verify: PR CI

## Acceptance criteria owned

- [x] Version follows the package and no milestone footer remains under `src/` → `tests/unit/readme-menu.test.ts`.
- [x] For 50 fixed seeds, independently check dry biomes, terrain relief, camera clearance or exact fallback, determinism and sampler-call budget. Check pin and redraw behavior → `tests/unit/readme-menu.test.ts`.
- [x] Check both live streams, different seeds across Save & Quit, centers and package label → `tests/e2e/readme-menu.spec.ts` with the shared error fixture.
- [x] Owner-approved M23 CI timeout edit only → `tests/e2e/m23-playthrough.spec.ts:981`.
- [x] Project overview, play link, controls, local setup, multiplayer, technology, build history and MIT license → [project README](../README.md).

## Screenshots (docs/readme/)

- `banner.png` crops the menu to the grass-topped stone logo, pale clouds and green treetops.
- `menu.png` shows a wooded slope and gray cliff, a tilted yellow “MADE OF PURE VOXELS!” splash, four buttons and BLOCKCRAFT V1.0.0 at lower left.
- `vista.png` looks from a snowy ridge over a river gorge and wooded hills toward a sandy coastline and deep blue bay at render distance 24.
- `sunset.png` shows an orange sun and rays through block-shaped clouds, a snowy ridge at left and a wooded valley at right. The capture checks the bloom and god rays passes.
- `hamlet.png` looks down on four houses with different roofs, raised stone paths, a central well, a tall lookout and planted rows on a grassy hillside.
- `cave.png` shows cool blue light across the exposed ore wall and ledge, with a bright orange lava pool on the right. The capture script cuts back part of the ledge to expose the generated Lumite vein.
- `current.png` shows a Lever and two sections of Copper Trace on either side of a dark Relay. A bright Lamp lights the wood-edged stone platform and the surrounding grass.
- `crafting.png` shows the inventory and player on the left, iron ingots and sticks in the Workbench with an iron pickaxe result, and the Recipe Book filtered to PICKAXE on the right.
- `hollowdeep.png` shows a tall orange lavafall beside a green, layered Glowcap with hanging vines. A dimmer fall recedes into purple haze above the magma.

The unchanged M18a regression [m18-main-menu.png](../docs/screenshots/README/m18-main-menu.png) shows the stone logo and four buttons against blue sky, clouds, snowy steps and green trees. The yellow splash reads “TORCHES SOLD SEPARATELY... NOT!” and the lower-left label reads BLOCKCRAFT V1.0.0.

## What was built

- Added the project README and the separate `readme:shots` command. The [capture spec](../scripts/readme-screenshots.spec.ts) uses the production game and the existing debug API. The [capture config](../scripts/readme-shots.config.ts) inherits the browser settings without starting multiplayer servers.
- Changed M18a's main menu to share the release label with the debug snapshot. Its panorama uses the new spot finder, with the same seed and center passed to the existing WorldManager streaming lifecycle. The UI debug module and core API types expose the active spot and pin control.
- With the owner's explicit approval, changed M23's test at line 981 from 25 to 35 minutes on CI for slow runners, including pushes to master. The local 60 minutes, zero retries, waits and assertions are unchanged.

## Decisions

[Menu version, randomness, terrain criteria, budget, fallback and capture workflow](../decisions/README-menu.md)

## Local verification

- `MILESTONE=M18 npm run verify:quick` passed typecheck, lint, placeholder checks, Vitest (174 files, 1612 tests) and Playwright (14 passed in 14.9m). M18a remained unchanged.
- `tests/e2e/m23-playthrough.spec.ts` passed in 30.7m on the build preceding the final camera pitch and repeat-seed refinements. The initial combined run ended with 1 failed, 1 passed (31.4m). The new menu test forced render distance 2 during startup and hit “Light block data missing for 5,4”. Removed that override from the new test.
- `tests/e2e/readme-menu.spec.ts` with default settings passed on its own (1 passed in 36.4s). Both panoramas streamed through the shared fixture without errors.
- Outside verification, `npm run readme:shots` completed with 6 passed (8.2m). Reviewed all nine images and kept the earlier menu and banner frames for clearer lettering against the sky.

## Known limitations

- The dry-land test excludes water biomes. Small water features can still appear. A bounded search can still return the original valley, including on consecutive starts if every redraw fails.
- Screenshots can differ with splash text, panorama rotation and animation timing.

## Notes for dependent tasks

Use `?debug=1` and `setPanoramaSeed(text)` before the next panorama starts. Pass null to unpin. Read the effective seed and camera center from `getMenuState()` once `panorama` is true.

This directory holds one progress record per task under AGENTS.md §§8 and 12.
