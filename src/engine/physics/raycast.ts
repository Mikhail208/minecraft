/**
 * Exact DDA (Amanatides & Woo) voxel grid raycaster.
 * Pure math — zero Three.js dependency, O(distance) constant cost regardless of world size.
 */

import { BlockId, BlockRaycastHit } from '../core/types';
import { isBlockSolid } from '../world/blockRegistry';

export type VoxelGetter = (wx: number, wy: number, wz: number) => BlockId;

export function raycastVoxels(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDistance: number,
  getBlock: VoxelGetter,
): BlockRaycastHit | null {
  const len = Math.hypot(dirX, dirY, dirZ);
  if (len < 1e-8) return null;

  const dx = dirX / len;
  const dy = dirY / len;
  const dz = dirZ / len;

  let x = Math.floor(originX);
  let y = Math.floor(originY);
  let z = Math.floor(originZ);

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX =
    stepX > 0
      ? (x + 1 - originX) * tDeltaX
      : stepX < 0
        ? (originX - x) * tDeltaX
        : Infinity;
  let tMaxY =
    stepY > 0
      ? (y + 1 - originY) * tDeltaY
      : stepY < 0
        ? (originY - y) * tDeltaY
        : Infinity;
  let tMaxZ =
    stepZ > 0
      ? (z + 1 - originZ) * tDeltaZ
      : stepZ < 0
        ? (originZ - z) * tDeltaZ
        : Infinity;

  let normalX = 0;
  let normalY = 0;
  let normalZ = 0;
  let dist = 0;

  const maxSteps = Math.ceil(maxDistance * 3) + 4;
  for (let i = 0; i < maxSteps; i++) {
    if (dist > maxDistance) break;

    const id = getBlock(x, y, z);
    if (isBlockSolid(id)) {
      return {
        blockX: x,
        blockY: y,
        blockZ: z,
        adjacentX: x + normalX,
        adjacentY: y + normalY,
        adjacentZ: z + normalZ,
        normalX,
        normalY,
        normalZ,
        blockId: id,
        distance: dist,
      };
    }

    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        x += stepX;
        dist = tMaxX;
        tMaxX += tDeltaX;
        normalX = -stepX;
        normalY = 0;
        normalZ = 0;
      } else {
        z += stepZ;
        dist = tMaxZ;
        tMaxZ += tDeltaZ;
        normalX = 0;
        normalY = 0;
        normalZ = -stepZ;
      }
    } else {
      if (tMaxY < tMaxZ) {
        y += stepY;
        dist = tMaxY;
        tMaxY += tDeltaY;
        normalX = 0;
        normalY = -stepY;
        normalZ = 0;
      } else {
        z += stepZ;
        dist = tMaxZ;
        tMaxZ += tDeltaZ;
        normalX = 0;
        normalY = 0;
        normalZ = -stepZ;
      }
    }
  }

  return null;
}
