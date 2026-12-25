/**
 * Fast culled-face chunk mesher with authentic 4-level baked vertex ambient occlusion (AO)
 * and directional face shading. Outputs separate opaque and transparent BufferGeometries.
 */

import * as THREE from 'three';
import { BlockId, CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z } from '../core/types';
import { getBlockDef, isBlockOpaque } from '../world/blockRegistry';
import { Chunk } from '../world/chunk';
import { VoxelWorld } from '../world/world';
import { ProceduralAtlas } from './textureAtlas';

interface FaceDef {
  dir: [number, number, number];
  corners: Array<[number, number, number]>;
  uvs: Array<[number, number]>;
  shade: number;
  faceSlot: 'top' | 'side' | 'bottom';
}

// All 6 faces wound strictly CCW when viewed from outside.
const FACES: FaceDef[] = [
  // +Y (top)
  {
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    uvs: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    shade: 1.0,
    faceSlot: 'top',
  },
  // -Y (bottom)
  {
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    uvs: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    shade: 0.56,
    faceSlot: 'bottom',
  },
  // +Z (south / front)
  {
    dir: [0, 0, 1],
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    uvs: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    shade: 0.86,
    faceSlot: 'side',
  },
  // -Z (north / back)
  {
    dir: [0, 0, -1],
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    uvs: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    shade: 0.78,
    faceSlot: 'side',
  },
  // +X (east / right)
  {
    dir: [1, 0, 0],
    corners: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
    uvs: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    shade: 0.9,
    faceSlot: 'side',
  },
  // -X (west / left)
  {
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    uvs: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    shade: 0.74,
    faceSlot: 'side',
  },
];

const AO_CURVE = [0.48, 0.68, 0.84, 1.0];

interface GeometryBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
}

function createBuffers(): GeometryBuffers {
  return {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
    indices: [],
  };
}

function finalizeGeometry(b: GeometryBuffers): THREE.BufferGeometry | null {
  if (b.positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colors, 3));
  geo.setIndex(b.indices);
  geo.computeBoundingSphere();
  return geo;
}

function computeCornerAo(
  wx: number,
  wy: number,
  wz: number,
  nx: number,
  ny: number,
  nz: number,
  cx: number,
  cy: number,
  cz: number,
  world: VoxelWorld,
): number {
  // Determine tangent offsets pointing outward from the corner on the face plane
  const s1x = nx === 0 ? (cx === 1 ? 1 : -1) : 0;
  const s1y = nx !== 0 ? (cy === 1 ? 1 : -1) : 0;
  const s1z = 0;

  const s2x = 0;
  const s2y = ny === 0 && nx === 0 ? (cy === 1 ? 1 : -1) : 0;
  const s2z = nz === 0 ? (cz === 1 ? 1 : -1) : 0;

  const px = wx + nx;
  const py = wy + ny;
  const pz = wz + nz;

  const side1 = isBlockOpaque(world.getBlock(px + s1x, py + s1y, pz + s1z)) ? 1 : 0;
  const side2 = isBlockOpaque(world.getBlock(px + s2x, py + s2y, pz + s2z)) ? 1 : 0;
  if (side1 && side2) return 0;

  const corner = isBlockOpaque(world.getBlock(px + s1x + s2x, py + s1y + s2y, pz + s1z + s2z))
    ? 1
    : 0;
  return 3 - (side1 + side2 + corner);
}

export interface ChunkMeshPair {
  opaque: THREE.BufferGeometry | null;
  transparent: THREE.BufferGeometry | null;
}

export function buildChunkGeometry(
  chunk: Chunk,
  world: VoxelWorld,
  atlas: ProceduralAtlas,
): ChunkMeshPair {
  const opaqueBuf = createBuffers();
  const transBuf = createBuffers();

  const originX = chunk.cx * CHUNK_SIZE_X;
  const originZ = chunk.cz * CHUNK_SIZE_Z;

  for (let y = 0; y < CHUNK_SIZE_Y; y++) {
    for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
        const id = chunk.getLocal(lx, y, lz);
        if (id === BlockId.AIR) continue;

        const def = getBlockDef(id);
        const wx = originX + lx;
        const wz = originZ + lz;
        const target = def.transparent ? transBuf : opaqueBuf;

        for (let f = 0; f < FACES.length; f++) {
          const face = FACES[f];
          const [nx, ny, nz] = face.dir;
          const neighborId = world.getBlock(wx + nx, y + ny, wz + nz);

          // Skip internal faces between opaque blocks, or between identical transparent blocks
          if (def.transparent) {
            if (neighborId === id || isBlockOpaque(neighborId)) continue;
          } else {
            if (isBlockOpaque(neighborId)) continue;
          }

          const tileKey = def.textures[face.faceSlot];
          const rect = atlas.getTileUv(tileKey);
          const baseVertex = target.positions.length / 3;
          const aoLevels = [3, 3, 3, 3];

          for (let i = 0; i < 4; i++) {
            const [cx, cy, cz] = face.corners[i];
            const [lu, lv] = face.uvs[i];
            target.positions.push(lx + cx, y + cy, lz + cz);
            target.normals.push(nx, ny, nz);
            target.uvs.push(
              rect.u0 + (rect.u1 - rect.u0) * lu,
              rect.v0 + (rect.v1 - rect.v0) * lv,
            );

            const ao = def.transparent
              ? 3
              : computeCornerAo(wx, y, wz, nx, ny, nz, cx, cy, cz, world);
            aoLevels[i] = ao;

            const light = face.shade * AO_CURVE[ao];
            target.colors.push(light, light, light);
          }

          // Flip quad diagonal to eliminate ambient occlusion shading seams
          if (aoLevels[0] + aoLevels[2] > aoLevels[1] + aoLevels[3]) {
            target.indices.push(
              baseVertex,
              baseVertex + 1,
              baseVertex + 2,
              baseVertex,
              baseVertex + 2,
              baseVertex + 3,
            );
          } else {
            target.indices.push(
              baseVertex + 1,
              baseVertex + 2,
              baseVertex + 3,
              baseVertex + 1,
              baseVertex + 3,
              baseVertex,
            );
          }
        }
      }
    }
  }

  chunk.dirty = false;
  return {
    opaque: finalizeGeometry(opaqueBuf),
    transparent: finalizeGeometry(transBuf),
  };
}
