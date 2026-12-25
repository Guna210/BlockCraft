import { deriveSeed, hashString } from '../engine/rng';
import { sampleBiome } from '../gen/biomes';
import { sampleTerrainTopY } from '../gen/terrain-height';
import { withTerrainVariant } from '../gen/world-options';

export interface PanoramaSpot {
  seed: string;
  center: { x: number; y: number; z: number };
}

const RADIUS = 48;
const SAMPLE_LIMIT = 12_000;
const CLEARANCE_SAMPLES = 25;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const CANDIDATES = 32;

function camera(seed: string, x: number, z: number): PanoramaSpot {
  const stage = deriveSeed(hashString(seed), 'terrain_shape');
  let top = 64;
  for (let dx = -8; dx <= 8; dx += 4)
    for (let dz = -8; dz <= 8; dz += 4)
      top = Math.max(top, sampleTerrainTopY(stage, x + dx, z + dz));
  return { seed, center: { x, y: top + 16, z } };
}

function wet(world: number, x: number, z: number): boolean {
  const biome = sampleBiome(world, x, z);
  return biome === 'river' || biome.endsWith('ocean');
}

/** Screen on an eight-block grid, then check the whole disk for narrow waterways. */
export function findPanoramaSpot(seed: string): PanoramaSpot {
  return withTerrainVariant(undefined, () => {
    const world = hashString(seed);
    const stage = deriveSeed(world, 'terrain_shape');
    let remaining = SAMPLE_LIMIT - CLEARANCE_SAMPLES;
    // A sunflower spiral spreads probes over the search disk without favouring one axis.
    candidates: for (let i = 0; i < CANDIDATES; i++) {
      const distance = 256 * Math.sqrt(i / CANDIDATES);
      const x = Math.round(Math.cos(i * GOLDEN_ANGLE) * distance);
      const z = Math.round(Math.sin(i * GOLDEN_ANGLE) * distance);
      let centerHeight = 0;
      let low = Infinity;
      let high = -Infinity;
      for (let dx = -RADIUS; dx <= RADIUS; dx += 8)
        for (let dz = -RADIUS; dz <= RADIUS; dz += 8) {
          if (dx * dx + dz * dz > RADIUS * RADIUS) continue;
          if (remaining < 2) break candidates;
          remaining -= 2;
          if (wet(world, x + dx, z + dz)) continue candidates;
          const y = sampleTerrainTopY(stage, x + dx, z + dz);
          if (dx === 0 && dz === 0) centerHeight = y;
          low = Math.min(low, y);
          high = Math.max(high, y);
          if (high - low > 76) continue candidates;
        }
      if (high - low < 12 || high - centerHeight < 8) continue;
      for (let dx = -RADIUS; dx <= RADIUS; dx++)
        for (let dz = -RADIUS; dz <= RADIUS; dz++) {
          if (dx * dx + dz * dz > RADIUS * RADIUS || (dx % 8 === 0 && dz % 8 === 0)) continue;
          if (remaining-- <= 0) break candidates;
          if (wet(world, x + dx, z + dz)) continue candidates;
        }
      return camera(seed, x, z);
    }
    return camera('blockcraft-panorama', -64, -224);
  });
}
