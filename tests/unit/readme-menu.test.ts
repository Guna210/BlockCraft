import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { version } from '../../package.json';
import { deriveSeed, hashString } from '../../src/engine/rng';
import * as biomes from '../../src/gen/biomes';
import * as terrain from '../../src/gen/terrain-height';
import { nextPanorama, VERSION_LABEL } from '../../src/ui/main-menu';
import { findPanoramaSpot } from '../../src/ui/panorama-spot';

it('draws the package version and leaves no milestone footer in src', () => {
  expect(VERSION_LABEL).toBe('BLOCKCRAFT V' + version);
  for (const file of readdirSync('src', { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name);
    expect(readFileSync(path, 'utf8').includes('BLOCKCRAFT M'), path).toBe(false);
  }
});

it('finds deterministic dry viewpoints with relief and clearance within the sampler budget', () => {
  const biome = vi.spyOn(biomes, 'sampleBiome');
  const height = vi.spyOn(terrain, 'sampleTerrainTopY');
  let found = 0;
  try {
    for (let i = 0; i < 50; i++) {
      const seed = 'menu-' + i;
      biome.mockClear();
      height.mockClear();
      const spot = findPanoramaSpot(seed);
      expect(biome.mock.calls.length + height.mock.calls.length).toBeLessThanOrEqual(12000);
      expect(findPanoramaSpot(seed)).toEqual(spot);
      const { x, y, z } = spot.center;
      const world = hashString(spot.seed);
      const stage = deriveSeed(world, 'terrain_shape');
      let top = 64;
      for (let dx = -8; dx <= 8; dx += 4)
        for (let dz = -8; dz <= 8; dz += 4)
          top = Math.max(top, terrain.sampleTerrainTopY(stage, x + dx, z + dz));
      expect(y).toBe(top + 16);
      if (spot.seed !== seed) {
        expect(spot.seed).toBe('blockcraft-panorama');
        expect({ x, z }).toEqual({ x: -64, z: -224 });
        continue;
      }
      found++;
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(256);
      const heights = [];
      const water = new Set(['river', 'ocean', 'deep_ocean', 'frozen_ocean']);
      for (let dx = -48; dx <= 48; dx++)
        for (let dz = -48; dz <= 48; dz++) {
          if (dx * dx + dz * dz > 48 * 48) continue;
          if (water.has(biomes.sampleBiome(world, x + dx, z + dz)))
            throw new Error('Wet spot for ' + seed);
          if (dx % 8 === 0 && dz % 8 === 0)
            heights.push(terrain.sampleTerrainTopY(stage, x + dx, z + dz));
        }
      const relief = Math.max(...heights) - Math.min(...heights);
      expect(Math.max(...heights) - terrain.sampleTerrainTopY(stage, x, z)).toBeGreaterThanOrEqual(
        8,
      );
      expect(relief).toBeGreaterThanOrEqual(12);
      expect(relief).toBeLessThanOrEqual(76);
    }
    expect(found).toBeGreaterThan(25);
  } finally {
    vi.restoreAllMocks();
  }
});

it('honours pins and redraws a repeated fallback only within a fixed limit', () => {
  const fallback = 'blockcraft-panorama';
  const draw = vi.fn(() => 'day');
  expect(nextPanorama(undefined, 'vales', draw)).toEqual(findPanoramaSpot('vales'));
  expect(draw).not.toHaveBeenCalled();
  expect(nextPanorama(fallback, null, draw).seed).toBe(fallback);
  expect(draw).toHaveBeenCalledTimes(5);
  draw.mockReturnValueOnce('day').mockReturnValueOnce('vales');
  expect(nextPanorama(fallback, null, draw).seed).toBe('vales');
});
