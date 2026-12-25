# README menu and image capture

## Version

The menu imports the named `version` export from the root `package.json`. Its canvas footer and the debug snapshot share `VERSION_LABEL`, so a package release changes both in the next build. The package version and existing scripts stay unchanged.

## Panorama lifecycle

At the delayed start of each panorama, the menu joins four unsigned 32-bit values from `crypto.getRandomValues` into a seed string. The resulting spot supplies the camera, the WorldManager seed and the streaming origin together. Menu worlds stay unsaved. Starting a played world still uses the existing teardown and render-distance restoration.

With `?debug=1`, `getMenuState()` reports `versionLabel`, `panoramaSeed` and `panoramaCenter` (including camera Y). Seed and center are null while the panorama is inactive. `setPanoramaSeed(text)` pins the input for subsequent starts on the page. Passing null restores random selection. Neither call changes a running view. Pins pass through the same terrain search.

## Choosing a view

- Use the default Overworld variant and restore the caller's terrain variant afterward. Hash the seed text for `sampleBiome` and derive the `terrain_shape` seed for `sampleTerrainTopY`, as in the LOD worker.
- Search up to 32 centers in a golden-angle spiral within 256 blocks of the origin. First sample an eight-block grid in a disk of radius 48. Require 12–76 blocks of relief (highest minus lowest grid sample) with the highest point at least eight blocks above the center. This favors views with a rise in the surrounding landscape.
- Reject River, Ocean, Deep Ocean and Frozen Ocean. Check all remaining integer columns in the disk before accepting a candidate so narrow channels between grid lines count too. This checks biomes before features, so small water features can still appear.
- Keep the original clearance rule. Sample every four blocks from −8 to +8 on each axis and put the camera 16 blocks above the greater of sea level and the highest of those 25 samples. Tilt the view down 0.36 radians to show more foreground on downhill stretches of the rotation.
- Bound the search by sample count so machine load cannot change the result. Each seed costs at most 12,000 combined biome and terrain calls, including 25 reserved for clearance. If no candidate passes within budget, use the original `blockcraft-panorama` seed at (−64, −224) with its original clearance.
- Distinct inputs can return the same fallback. If an unpinned result repeats the previous seed, draw again, up to five searches total per start (60,000 calls maximum). If all repeat, keep the fallback. A pinned start always runs one search.

## README screenshots

`npm run readme:shots` uses a separate Playwright config in `scripts/` to capture the production game at 1280×720 with the regular Chromium flags, debug API and error fixture. Its build and temporary files live under `artifacts/`. It writes the gallery and a clipped logo view to `docs/readme/`. The banner hides the rotating menu's separate splash caption.

The gallery is an editorial selection. Rotation, splashes and streaming timing vary, and capturing distant terrain takes time on software rendering. Keeping it outside the standard Playwright test directory prevents CI from rewriting tracked artwork. The menu regression test lives in `tests/e2e/` and runs in Verify.
