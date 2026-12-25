/**
 * Pure Chunk data structure (16 x 64 x 16 voxels stored in a compact Uint8Array).
 * Zero Three.js dependencies so chunks can run in workers, tests, or Node servers.
 */

import {
  BlockId,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
} from '../core/types';

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function parseChunkKey(key: string): [number, number] {
  const [cx, cz] = key.split(',').map(Number);
  return [cx, cz];
}

export function floorDiv(value: number, divisor: number): number {
  return Math.floor(value / divisor);
}

export function floorMod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

export function worldToChunkCoord(wx: number, wz: number): {
  cx: number;
  cz: number;
  lx: number;
  lz: number;
} {
  return {
    cx: floorDiv(wx, CHUNK_SIZE_X),
    cz: floorDiv(wz, CHUNK_SIZE_Z),
    lx: floorMod(wx, CHUNK_SIZE_X),
    lz: floorMod(wz, CHUNK_SIZE_Z),
  };
}

export function blockIndex(lx: number, y: number, lz: number): number {
  return lx + lz * CHUNK_SIZE_X + y * CHUNK_SIZE_X * CHUNK_SIZE_Z;
}

export class Chunk {
  public readonly cx: number;
  public readonly cz: number;
  public readonly sizeX = CHUNK_SIZE_X;
  public readonly sizeY = CHUNK_SIZE_Y;
  public readonly sizeZ = CHUNK_SIZE_Z;
  public readonly blocks: Uint8Array;
  public dirty = true;

  constructor(cx: number, cz: number) {
    this.cx = cx;
    this.cz = cz;
    this.blocks = new Uint8Array(this.sizeX * this.sizeY * this.sizeZ);
  }

  public getKey(): string {
    return chunkKey(this.cx, this.cz);
  }

  public isLocalInBounds(lx: number, y: number, lz: number): boolean {
    return (
      lx >= 0 &&
      lx < this.sizeX &&
      y >= 0 &&
      y < this.sizeY &&
      lz >= 0 &&
      lz < this.sizeZ
    );
  }

  public getLocal(lx: number, y: number, lz: number): BlockId {
    if (!this.isLocalInBounds(lx, y, lz)) return BlockId.AIR;
    return this.blocks[blockIndex(lx, y, lz)] as BlockId;
  }

  public setLocal(lx: number, y: number, lz: number, id: BlockId): boolean {
    if (!this.isLocalInBounds(lx, y, lz)) return false;
    const idx = blockIndex(lx, y, lz);
    if (this.blocks[idx] === id) return false;
    this.blocks[idx] = id;
    this.dirty = true;
    return true;
  }
}
