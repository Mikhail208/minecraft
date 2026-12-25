/**
 * Data-driven block registry.
 * Adding a new block type is as simple as adding a definition here and its tile
 * to the texture atlas — meshing, physics, raycasting, and hotbar pick it up automatically.
 */

import { BlockDefinition, BlockId } from '../core/types';

const registry = new Map<BlockId, BlockDefinition>();

const DEFAULT_BLOCKS: BlockDefinition[] = [
  {
    id: BlockId.AIR,
    key: 'air',
    name: 'Воздух',
    solid: false,
    opaque: false,
    transparent: false,
    breakable: false,
    placeable: false,
    hardness: 0,
    soundMaterial: 'grass',
    particleColor: 0xffffff,
    textures: { top: 'dirt', side: 'dirt', bottom: 'dirt' },
  },
  {
    id: BlockId.GRASS,
    key: 'grass',
    name: 'Травный блок',
    solid: true,
    opaque: true,
    transparent: false,
    breakable: true,
    placeable: true,
    hardness: 0.6,
    soundMaterial: 'grass',
    particleColor: 0x5f9c3d,
    textures: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' },
    hotbarOrder: 1,
  },
  {
    id: BlockId.DIRT,
    key: 'dirt',
    name: 'Земля',
    solid: true,
    opaque: true,
    transparent: false,
    breakable: true,
    placeable: true,
    hardness: 0.5,
    soundMaterial: 'dirt',
    particleColor: 0x865934,
    textures: { top: 'dirt', side: 'dirt', bottom: 'dirt' },
    hotbarOrder: 2,
  },
  {
    id: BlockId.STONE,
    key: 'stone',
    name: 'Камень',
    solid: true,
    opaque: true,
    transparent: false,
    breakable: true,
    placeable: true,
    hardness: 1.5,
    soundMaterial: 'stone',
    particleColor: 0x7e8388,
    textures: { top: 'stone', side: 'stone', bottom: 'stone' },
    hotbarOrder: 3,
  },
  {
    id: BlockId.COBBLESTONE,
    key: 'cobblestone',
    name: 'Булыжник',
    solid: true,
    opaque: true,
    transparent: false,
    breakable: true,
    placeable: true,
    hardness: 1.8,
    soundMaterial: 'stone',
    particleColor: 0x6f7377,
    textures: { top: 'cobblestone', side: 'cobblestone', bottom: 'cobblestone' },
    hotbarOrder: 4,
  },
  {
    id: BlockId.SAND,
    key: 'sand',
    name: 'Песок',
    solid: true,
    opaque: true,
    transparent: false,
    breakable: true,
    placeable: true,
    hardness: 0.4,
    soundMaterial: 'sand',
    particleColor: 0xd8c182,
    textures: { top: 'sand', side: 'sand', bottom: 'sand' },
    hotbarOrder: 5,
  },
  {
    id: BlockId.OAK_LOG,
    key: 'oak_log',
    name: 'Бревно дуба',
    solid: true,
    opaque: true,
    transparent: false,
    breakable: true,
    placeable: true,
    hardness: 1.2,
    soundMaterial: 'wood',
    particleColor: 0x6e4f30,
    textures: { top: 'oak_log_top', side: 'oak_log_side', bottom: 'oak_log_top' },
    hotbarOrder: 6,
  },
  {
    id: BlockId.OAK_PLANKS,
    key: 'oak_planks',
    name: 'Доски',
    solid: true,
    opaque: true,
    transparent: false,
    breakable: true,
    placeable: true,
    hardness: 1.0,
    soundMaterial: 'wood',
    particleColor: 0xb18751,
    textures: { top: 'oak_planks', side: 'oak_planks', bottom: 'oak_planks' },
    hotbarOrder: 7,
  },
  {
    id: BlockId.BRICK,
    key: 'brick',
    name: 'Кирпич',
    solid: true,
    opaque: true,
    transparent: false,
    breakable: true,
    placeable: true,
    hardness: 1.8,
    soundMaterial: 'stone',
    particleColor: 0xa45441,
    textures: { top: 'brick', side: 'brick', bottom: 'brick' },
    hotbarOrder: 8,
  },
  {
    id: BlockId.GLASS,
    key: 'glass',
    name: 'Стекло',
    solid: true,
    opaque: false,
    transparent: true,
    breakable: true,
    placeable: true,
    hardness: 0.3,
    soundMaterial: 'glass',
    particleColor: 0xc2e6f5,
    textures: { top: 'glass', side: 'glass', bottom: 'glass' },
    hotbarOrder: 9,
  },
  {
    id: BlockId.BEDROCK,
    key: 'bedrock',
    name: 'Коренная порода',
    solid: true,
    opaque: true,
    transparent: false,
    breakable: false,
    placeable: false,
    hardness: Infinity,
    soundMaterial: 'stone',
    particleColor: 0x3b3d40,
    textures: { top: 'bedrock', side: 'bedrock', bottom: 'bedrock' },
  },
];

export function registerBlock(def: BlockDefinition): void {
  registry.set(def.id, def);
}

for (const def of DEFAULT_BLOCKS) {
  registerBlock(def);
}

const AIR_FALLBACK = DEFAULT_BLOCKS[0];

export function getBlockDef(id: BlockId): BlockDefinition {
  return registry.get(id) ?? AIR_FALLBACK;
}

export function getAllBlocks(): BlockDefinition[] {
  return Array.from(registry.values());
}

export function getHotbarBlocks(): BlockDefinition[] {
  return getAllBlocks()
    .filter((b) => b.hotbarOrder !== undefined && b.placeable)
    .sort((a, b) => (a.hotbarOrder ?? 0) - (b.hotbarOrder ?? 0));
}

export function isBlockSolid(id: BlockId): boolean {
  return id !== BlockId.AIR && getBlockDef(id).solid;
}

export function isBlockOpaque(id: BlockId): boolean {
  return id !== BlockId.AIR && getBlockDef(id).opaque;
}

export function isBlockTransparent(id: BlockId): boolean {
  return id !== BlockId.AIR && getBlockDef(id).transparent;
}
