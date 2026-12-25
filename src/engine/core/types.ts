/**
 * Core voxel engine contracts — pure TypeScript, zero DOM/Three.js/React imports.
 * Designed so new block types, biomes, entities, tools, networking, and persistence
 * adapters can plug in cleanly without rewriting the engine core.
 */

export enum BlockId {
  AIR = 0,
  GRASS = 1,
  DIRT = 2,
  STONE = 3,
  SAND = 4,
  COBBLESTONE = 5,
  OAK_LOG = 6,
  OAK_PLANKS = 7,
  BRICK = 8,
  BEDROCK = 9,
  GLASS = 10,
}

export type TileKey =
  | 'grass_top'
  | 'grass_side'
  | 'dirt'
  | 'stone'
  | 'sand'
  | 'cobblestone'
  | 'oak_log_side'
  | 'oak_log_top'
  | 'oak_planks'
  | 'brick'
  | 'bedrock'
  | 'glass';

export type SoundMaterial = 'grass' | 'dirt' | 'stone' | 'sand' | 'wood' | 'glass';

export interface BlockFaceTextures {
  top: TileKey;
  side: TileKey;
  bottom: TileKey;
}

export interface BlockDefinition {
  id: BlockId;
  key: string;
  name: string;
  solid: boolean;
  /** True when the block fully occludes adjacent neighbor faces. */
  opaque: boolean;
  /** True when rendered in the alpha/transparent pass (e.g. glass, future water/leaves). */
  transparent: boolean;
  breakable: boolean;
  placeable: boolean;
  /** Future hook for survival mining time & tool tier requirements. */
  hardness: number;
  soundMaterial: SoundMaterial;
  /** Representative RGB hex color for break particles & fallback swatches. */
  particleColor: number;
  textures: BlockFaceTextures;
  /** Optional hotbar order (1..9). Undefined means hidden from default hotbar. */
  hotbarOrder?: number;
}

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface ChunkCoord {
  cx: number;
  cz: number;
}

export interface BlockRaycastHit {
  blockX: number;
  blockY: number;
  blockZ: number;
  adjacentX: number;
  adjacentY: number;
  adjacentZ: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  blockId: BlockId;
  distance: number;
}

export interface WorldChangeEvent {
  x: number;
  y: number;
  z: number;
  previousId: BlockId;
  nextId: BlockId;
  source: 'player' | 'generator' | 'system';
}

export interface ChunkLoadedEvent {
  cx: number;
  cz: number;
}

export interface EngineEventMap {
  blockChanged: WorldChangeEvent;
  chunkLoaded: ChunkLoadedEvent;
  chunkUnloaded: ChunkLoadedEvent;
  playerLanded: { impactSpeed: number };
  playerStep: { blockId: BlockId };
  playerJumped: undefined;
}

export interface TerrainGenerator {
  readonly id: string;
  readonly seed: number;
  /** Returns deterministic ground elevation (integer Y of topmost solid block). */
  getSurfaceHeight(wx: number, wz: number): number;
  /** Populates an entire chunk's block buffer. */
  generateChunk(
    cx: number,
    cz: number,
    sizeX: number,
    sizeY: number,
    sizeZ: number,
    blocks: Uint8Array,
  ): void;
}

export interface PlayerPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  flying: boolean;
}

export interface SerializedWorldData {
  version: 1;
  seed: number;
  generatorId: string;
  /** Delta-encoded player modifications: key = "x,y,z", value = BlockId */
  deltas: Array<[number, number, number, BlockId]>;
  player?: PlayerPose;
  selectedSlot?: number;
  savedAt: number;
}

export interface PersistenceAdapter {
  save(data: SerializedWorldData): void;
  load(): SerializedWorldData | null;
  clear(): void;
}

export type GameState = 'title' | 'playing' | 'paused';

export type GameMode = 'creative' | 'survival';

export interface HudSnapshot {
  gameState: GameState;
  playerX: number;
  playerY: number;
  playerZ: number;
  selectedSlot: number;
  selectedBlockId: BlockId;
  flying: boolean;
  muted: boolean;
  pointerLocked: boolean;
  seed: number;
  modifiedCount: number;
  targetedBlockId: BlockId | null;
  loadedChunks: number;
  saveNoticeAt: number;
}

export const CHUNK_SIZE_X = 16;
export const CHUNK_SIZE_Y = 64;
export const CHUNK_SIZE_Z = 16;
export const WORLD_MIN_Y = 0;
export const WORLD_MAX_Y = CHUNK_SIZE_Y - 1;
export const DEFAULT_WORLD_RADIUS = 3; // 7x7 initial chunks = 112x112 blocks
export const UNLOAD_CHUNK_RADIUS = 5;
