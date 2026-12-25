/**
 * Pure VoxelWorld store decoupled from Three.js.
 * Manages chunk streaming, block edits with delta tracking, neighbor dirty flags,
 * and typed events for rendering/audio/particles/persistence.
 */

import { TypedEventBus } from '../core/events';
import {
  BlockId,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Y,
  CHUNK_SIZE_Z,
  EngineEventMap,
  PlayerPose,
  SerializedWorldData,
  TerrainGenerator,
  WORLD_MAX_Y,
  WORLD_MIN_Y,
} from '../core/types';
import { Chunk, chunkKey, worldToChunkCoord } from './chunk';

function deltaKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export class VoxelWorld {
  public readonly chunks = new Map<string, Chunk>();
  public readonly events = new TypedEventBus<EngineEventMap>();
  public readonly generator: TerrainGenerator;
  public readonly modifiedBlocks = new Map<string, [number, number, number, BlockId]>();

  constructor(generator: TerrainGenerator) {
    this.generator = generator;
  }

  public get seed(): number {
    return this.generator.seed;
  }

  public getSurfaceHeight(wx: number, wz: number): number {
    return this.generator.getSurfaceHeight(Math.floor(wx), Math.floor(wz));
  }

  /**
   * Returns highest solid block Y at integer column (wx, wz) using loaded chunk data,
   * falling back to terrain generator height when chunk isn't loaded.
   */
  public getTopSolidY(wx: number, wz: number): number {
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    const { cx, cz, lx, lz } = worldToChunkCoord(ix, iz);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) {
      return this.generator.getSurfaceHeight(ix, iz);
    }
    for (let y = WORLD_MAX_Y; y >= WORLD_MIN_Y; y--) {
      if (chunk.getLocal(lx, y, lz) !== BlockId.AIR) {
        return y;
      }
    }
    return WORLD_MIN_Y;
  }

  public hasChunk(cx: number, cz: number): boolean {
    return this.chunks.has(chunkKey(cx, cz));
  }

  public getChunk(cx: number, cz: number): Chunk | undefined {
    return this.chunks.get(chunkKey(cx, cz));
  }

  public ensureChunk(cx: number, cz: number): Chunk {
    const key = chunkKey(cx, cz);
    const existing = this.chunks.get(key);
    if (existing) return existing;

    const chunk = new Chunk(cx, cz);
    this.generator.generateChunk(cx, cz, CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z, chunk.blocks);

    // Re-apply any saved/recorded player block deltas inside this chunk
    const minX = cx * CHUNK_SIZE_X;
    const maxX = minX + CHUNK_SIZE_X;
    const minZ = cz * CHUNK_SIZE_Z;
    const maxZ = minZ + CHUNK_SIZE_Z;
    for (const [wx, wy, wz, id] of this.modifiedBlocks.values()) {
      if (wx >= minX && wx < maxX && wz >= minZ && wz < maxZ) {
        chunk.setLocal(wx - minX, wy, wz - minZ, id);
      }
    }

    chunk.dirty = true;
    this.chunks.set(key, chunk);

    // Mark loaded orthogonal neighbors dirty so border faces cull accurately
    this.markChunkDirty(cx - 1, cz);
    this.markChunkDirty(cx + 1, cz);
    this.markChunkDirty(cx, cz - 1);
    this.markChunkDirty(cx, cz + 1);

    this.events.emit('chunkLoaded', { cx, cz });
    return chunk;
  }

  public unloadChunk(cx: number, cz: number): boolean {
    const key = chunkKey(cx, cz);
    if (!this.chunks.delete(key)) return false;
    this.events.emit('chunkUnloaded', { cx, cz });
    return true;
  }

  public generateRadius(centerCx: number, centerCz: number, radius: number): void {
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        this.ensureChunk(centerCx + dx, centerCz + dz);
      }
    }
  }

  /**
   * Streams chunks around the player position. Returns arrays of loaded/unloaded keys.
   * Caps chunk creation per call to prevent frame hitches when moving fast.
   */
  public streamAround(
    worldX: number,
    worldZ: number,
    loadRadius: number,
    unloadRadius: number,
    maxNewPerCall = 4,
  ): { loaded: number; unloaded: number } {
    const center = worldToChunkCoord(Math.floor(worldX), Math.floor(worldZ));
    let loaded = 0;
    let unloaded = 0;

    // Load closest missing chunks first
    const missing: Array<{ cx: number; cz: number; dist2: number }> = [];
    for (let dz = -loadRadius; dz <= loadRadius; dz++) {
      for (let dx = -loadRadius; dx <= loadRadius; dx++) {
        const cx = center.cx + dx;
        const cz = center.cz + dz;
        if (!this.chunks.has(chunkKey(cx, cz))) {
          missing.push({ cx, cz, dist2: dx * dx + dz * dz });
        }
      }
    }
    missing.sort((a, b) => a.dist2 - b.dist2);

    const count = Math.min(missing.length, maxNewPerCall);
    for (let i = 0; i < count; i++) {
      this.ensureChunk(missing[i].cx, missing[i].cz);
      loaded++;
    }

    // Unload far chunks (deltas remain safely stored in modifiedBlocks)
    for (const chunk of this.chunks.values()) {
      const dist = Math.max(Math.abs(chunk.cx - center.cx), Math.abs(chunk.cz - center.cz));
      if (dist > unloadRadius) {
        if (this.unloadChunk(chunk.cx, chunk.cz)) {
          unloaded++;
        }
      }
    }

    return { loaded, unloaded };
  }

  public getBlock(wx: number, wy: number, wz: number): BlockId {
    const y = Math.floor(wy);
    if (y < WORLD_MIN_Y || y > WORLD_MAX_Y) return BlockId.AIR;
    const { cx, cz, lx, lz } = worldToChunkCoord(Math.floor(wx), Math.floor(wz));
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) return BlockId.AIR;
    return chunk.getLocal(lx, y, lz);
  }

  public setBlock(
    wx: number,
    wy: number,
    wz: number,
    id: BlockId,
    source: 'player' | 'generator' | 'system' = 'player',
  ): boolean {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    if (y < WORLD_MIN_Y || y > WORLD_MAX_Y) return false;

    const { cx, cz, lx, lz } = worldToChunkCoord(x, z);
    const chunk = this.ensureChunk(cx, cz);
    const previousId = chunk.getLocal(lx, y, lz);
    if (previousId === id) return false;

    chunk.setLocal(lx, y, lz, id);

    // Mark neighboring chunks dirty when editing on a chunk boundary
    if (lx === 0) this.markChunkDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE_X - 1) this.markChunkDirty(cx + 1, cz);
    if (lz === 0) this.markChunkDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE_Z - 1) this.markChunkDirty(cx, cz + 1);

    if (source === 'player') {
      this.modifiedBlocks.set(deltaKey(x, y, z), [x, y, z, id]);
    }

    this.events.emit('blockChanged', { x, y, z, previousId, nextId: id, source });
    return true;
  }

  public markChunkDirty(cx: number, cz: number): void {
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (chunk) {
      chunk.dirty = true;
    }
  }

  public getDirtyChunks(): Chunk[] {
    const dirty: Chunk[] = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.dirty) dirty.push(chunk);
    }
    return dirty;
  }

  public getModifiedCount(): number {
    return this.modifiedBlocks.size;
  }

  public applyDeltas(deltas: Array<[number, number, number, BlockId]>): void {
    for (const [x, y, z, id] of deltas) {
      this.modifiedBlocks.set(deltaKey(x, y, z), [x, y, z, id]);
      const { cx, cz, lx, lz } = worldToChunkCoord(x, z);
      const chunk = this.chunks.get(chunkKey(cx, cz));
      if (chunk) {
        chunk.setLocal(lx, y, lz, id);
        if (lx === 0) this.markChunkDirty(cx - 1, cz);
        if (lx === CHUNK_SIZE_X - 1) this.markChunkDirty(cx + 1, cz);
        if (lz === 0) this.markChunkDirty(cx, cz - 1);
        if (lz === CHUNK_SIZE_Z - 1) this.markChunkDirty(cx, cz + 1);
      }
    }
  }

  public serialize(player?: PlayerPose, selectedSlot?: number): SerializedWorldData {
    return {
      version: 1,
      seed: this.seed,
      generatorId: this.generator.id,
      deltas: Array.from(this.modifiedBlocks.values()),
      player,
      selectedSlot,
      savedAt: Date.now(),
    };
  }
}
