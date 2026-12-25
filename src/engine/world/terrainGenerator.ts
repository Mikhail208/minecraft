/**
 * Pluggable procedural terrain generator producing smooth sunlit rolling hills,
 * subtle rocky outcrops on steeper slopes, sandy lowland basins, and a welcoming
 * open spawn plateau framing a scenic hill landmark ahead.
 */

import { BlockId, CHUNK_SIZE_Y, TerrainGenerator } from '../core/types';
import { blockIndex } from './chunk';
import { fbm2D } from './noise';

export class HillsTerrainGenerator implements TerrainGenerator {
  public readonly id = 'hills_v1';
  public readonly seed: number;

  private readonly baseHeight = 16;
  private readonly sandLevel = 13;

  constructor(seed: number) {
    this.seed = seed;
  }

  public getSurfaceHeight(wx: number, wz: number): number {
    // Broad rolling hills
    const macro = fbm2D(wx, wz, this.seed, {
      octaves: 4,
      frequency: 0.02,
      lacunarity: 2.0,
      gain: 0.48,
    });

    // Medium ridges for silhouette variety
    const ridgeNoise = fbm2D(wx + 240, wz - 180, this.seed + 77, {
      octaves: 3,
      frequency: 0.042,
      lacunarity: 2.1,
      gain: 0.5,
    });
    const ridge = Math.pow(ridgeNoise, 1.4) * 5;

    // Fine surface undulation
    const detail = (fbm2D(wx - 90, wz + 140, this.seed + 313, {
      octaves: 2,
      frequency: 0.085,
      lacunarity: 2.0,
      gain: 0.45,
    }) - 0.5) * 2.2;

    let h = this.baseHeight + (macro - 0.46) * 19 + ridge + detail;

    // Warp coordinates with low-frequency noise so gentle background hills read as
    // organic natural ridges rather than symmetrical cones.
    const warpX = (fbm2D(wx + 50, wz + 90, this.seed + 501, { octaves: 2, frequency: 0.03 }) - 0.5) * 14;
    const warpZ = (fbm2D(wx - 70, wz - 40, this.seed + 607, { octaves: 2, frequency: 0.03 }) - 0.5) * 14;

    const ridgeA = (wx + warpX - 10) / 28;
    const ridgeB = (wz + warpZ + 30) / 22;
    const dA = ridgeA * ridgeA + ridgeB * ridgeB;
    if (dA < 1.8) {
      h += Math.exp(-dA * 1.45) * 8.5 * (0.65 + 0.5 * ridgeNoise);
    }

    const leftA = (wx + warpX * 0.8 + 26) / 22;
    const leftB = (wz + warpZ * 0.8 + 24) / 20;
    const dL = leftA * leftA + leftB * leftB;
    if (dL < 1.6) {
      h += Math.exp(-dL * 1.7) * 7.0;
    }

    // Smooth flattening around spawn area (0, 6) for safe unobstructed landing
    const spawnDx = wx;
    const spawnDz = wz - 6;
    const spawnDist = Math.hypot(spawnDx, spawnDz);
    if (spawnDist < 10) {
      const target = 17;
      const t = Math.max(0, Math.min(1, (spawnDist - 3.5) / 6.5));
      const smooth = t * t * (3 - 2 * t);
      h = target * (1 - smooth) + h * smooth;
    }

    return Math.max(4, Math.min(CHUNK_SIZE_Y - 8, Math.round(h)));
  }

  public generateChunk(
    cx: number,
    cz: number,
    sizeX: number,
    sizeY: number,
    sizeZ: number,
    blocks: Uint8Array,
  ): void {
    const startX = cx * sizeX;
    const startZ = cz * sizeZ;

    // Precompute height grid + local slope for exposed stone ledges
    const heights = new Int16Array(sizeX * sizeZ);
    for (let lz = 0; lz < sizeZ; lz++) {
      const wz = startZ + lz;
      for (let lx = 0; lx < sizeX; lx++) {
        const wx = startX + lx;
        heights[lx + lz * sizeX] = this.getSurfaceHeight(wx, wz);
      }
    }

    for (let lz = 0; lz < sizeZ; lz++) {
      const wz = startZ + lz;
      for (let lx = 0; lx < sizeX; lx++) {
        const wx = startX + lx;
        const surfaceY = heights[lx + lz * sizeX];

        // Estimate local slope from neighboring columns
        const hE = this.getSurfaceHeight(wx + 1, wz);
        const hW = this.getSurfaceHeight(wx - 1, wz);
        const hN = this.getSurfaceHeight(wx, wz - 1);
        const hS = this.getSurfaceHeight(wx, wz + 1);
        const maxSlope = Math.max(
          Math.abs(surfaceY - hE),
          Math.abs(surfaceY - hW),
          Math.abs(surfaceY - hN),
          Math.abs(surfaceY - hS),
        );

        const isSandy = surfaceY <= this.sandLevel;
        const isRockyCliff = maxSlope >= 3 && surfaceY >= 20;
        const dirtDepth = isRockyCliff ? 1 : 3;

        for (let y = 0; y <= surfaceY && y < sizeY; y++) {
          let id: BlockId;
          if (y === 0) {
            id = BlockId.BEDROCK;
          } else if (y === surfaceY) {
            if (isSandy) {
              id = BlockId.SAND;
            } else if (isRockyCliff) {
              id = BlockId.STONE;
            } else {
              id = BlockId.GRASS;
            }
          } else if (y >= surfaceY - dirtDepth) {
            id = isSandy ? BlockId.SAND : BlockId.DIRT;
          } else {
            id = BlockId.STONE;
          }
          blocks[blockIndex(lx, y, lz)] = id;
        }
      }
    }
  }
}
