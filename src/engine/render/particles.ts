/**
 * Textured micro-fragment block break pool (authentic Minecraft creative crumble).
 * Splits a broken block immediately into 64 tiny textured pieces (4x4x4 grid inside
 * the block's exact volume, ~0.065–0.110 units wide) carrying real sub-UVs from the
 * block's own texture atlas tile, tumbling gently down onto the block below.
 */

import * as THREE from 'three';
import { BlockId } from '../core/types';
import { getBlockDef, isBlockSolid } from '../world/blockRegistry';
import { ProceduralAtlas } from './textureAtlas';

const MAX_ACTIVE_SHATTERS = 3;
const GRID = 4;
const CHUNKS_PER_BLOCK = GRID * GRID * GRID; // 64 fine textured crumbs inside the block
const SHARD_BASE_SIZE = 0.095;

interface ChunkPiece {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  baseScale: number;
}

interface ActiveShatter {
  active: boolean;
  life: number;
  maxLife: number;
  pieces: ChunkPiece[];
}

function createShardGeometry(
  ix: number,
  iy: number,
  iz: number,
  blockId: BlockId,
  atlas: ProceduralAtlas,
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(SHARD_BASE_SIZE, SHARD_BASE_SIZE, SHARD_BASE_SIZE);
  const def = getBlockDef(blockId);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z
  const faceSlot: Array<'side' | 'top' | 'bottom'> = [
    'side',
    'side',
    'top',
    'bottom',
    'side',
    'side',
  ];

  // Sample the matching 1/4 sub-patch of the block's actual texture tile
  const step = 1 / GRID;
  for (let f = 0; f < 6; f++) {
    const rect = atlas.getTileUv(def.textures[faceSlot[f]]);
    const du = (rect.u1 - rect.u0) * step;
    const dv = (rect.v1 - rect.v0) * step;

    let uCell = ix;
    let vCell = iy;
    if (f === 0) {
      uCell = GRID - 1 - iz;
      vCell = iy;
    } else if (f === 1) {
      uCell = iz;
      vCell = iy;
    } else if (f === 2) {
      uCell = ix;
      vCell = GRID - 1 - iz;
    } else if (f === 3) {
      uCell = ix;
      vCell = iz;
    } else if (f === 4) {
      uCell = ix;
      vCell = iy;
    } else {
      uCell = GRID - 1 - ix;
      vCell = iy;
    }

    const uMin = rect.u0 + uCell * du;
    const vMin = rect.v0 + vCell * dv;
    const base = f * 4;
    for (let i = 0; i < 4; i++) {
      const lu = uv.getX(base + i);
      const lv = uv.getY(base + i);
      uv.setXY(base + i, uMin + du * lu, vMin + dv * lv);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

export class BlockShatterPool {
  public readonly group = new THREE.Group();
  private readonly atlas: ProceduralAtlas;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly placeholderGeo: THREE.BoxGeometry;
  private readonly geoCache = new Map<BlockId, THREE.BoxGeometry[]>();
  private readonly pool: ActiveShatter[] = [];
  private cursor = 0;

  constructor(atlas: ProceduralAtlas) {
    this.atlas = atlas;
    this.material = new THREE.MeshStandardMaterial({
      map: atlas.texture,
      color: 0xe6e4e0,
      roughness: 0.94,
      metalness: 0.0,
      transparent: true,
      alphaTest: 0.08,
    });

    this.placeholderGeo = new THREE.BoxGeometry(SHARD_BASE_SIZE, SHARD_BASE_SIZE, SHARD_BASE_SIZE);
    for (let s = 0; s < MAX_ACTIVE_SHATTERS; s++) {
      const pieces: ChunkPiece[] = [];
      for (let i = 0; i < CHUNKS_PER_BLOCK; i++) {
        const mesh = new THREE.Mesh(this.placeholderGeo, this.material);
        mesh.visible = false;
        this.group.add(mesh);
        pieces.push({
          mesh,
          x: 0,
          y: -100,
          z: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          rx: 0,
          ry: 0,
          rz: 0,
          vrx: 0,
          vry: 0,
          vrz: 0,
          baseScale: 1,
        });
      }
      this.pool.push({ active: false, life: 0, maxLife: 0.5, pieces });
    }
  }

  private getGeosForBlock(blockId: BlockId): THREE.BoxGeometry[] {
    let cached = this.geoCache.get(blockId);
    if (cached) return cached;
    cached = [];
    for (let iy = 0; iy < GRID; iy++) {
      for (let iz = 0; iz < GRID; iz++) {
        for (let ix = 0; ix < GRID; ix++) {
          cached.push(createShardGeometry(ix, iy, iz, blockId, this.atlas));
        }
      }
    }
    this.geoCache.set(blockId, cached);
    return cached;
  }

  public spawnBlockBreak(bx: number, by: number, bz: number, blockId: BlockId): void {
    const shatter = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_ACTIVE_SHATTERS;
    shatter.active = true;
    shatter.life = 0;
    shatter.maxLife = 0.5;

    const geos = this.getGeosForBlock(blockId);
    let idx = 0;
    for (let iy = 0; iy < GRID; iy++) {
      for (let iz = 0; iz < GRID; iz++) {
        for (let ix = 0; ix < GRID; ix++) {
          const piece = shatter.pieces[idx];
          const geo = geos[idx];
          idx++;

          // Exact 4x4x4 cell inside the broken block so it crumbles densely in place
          const ox = (ix + 0.5) / GRID;
          const oy = (iy + 0.5) / GRID;
          const oz = (iz + 0.5) / GRID;
          piece.x = bx + ox + (Math.random() - 0.5) * 0.08;
          piece.y = by + oy + (Math.random() - 0.5) * 0.08;
          piece.z = bz + oz + (Math.random() - 0.5) * 0.08;

          const dirX = ox - 0.5;
          const dirZ = oz - 0.5;
          piece.vx = dirX * (1.7 + Math.random() * 1.6) + (Math.random() - 0.5) * 0.85;
          piece.vz = dirZ * (1.7 + Math.random() * 1.6) + (Math.random() - 0.5) * 0.85;
          piece.vy = 0.85 + oy * 1.9 + Math.random() * 1.25;

          piece.rx = Math.random() * 0.6;
          piece.ry = Math.random() * 0.6;
          piece.rz = Math.random() * 0.6;
          piece.vrx = (Math.random() - 0.5) * 11;
          piece.vry = (Math.random() - 0.5) * 11;
          piece.vrz = (Math.random() - 0.5) * 11;
          piece.baseScale = 0.68 + Math.random() * 0.48; // final size ~0.065–0.110 units

          piece.mesh.geometry = geo;
          piece.mesh.position.set(piece.x, piece.y, piece.z);
          piece.mesh.rotation.set(piece.rx, piece.ry, piece.rz);
          piece.mesh.scale.setScalar(piece.baseScale);
          piece.mesh.visible = true;
        }
      }
    }
  }

  public update(dt: number, getBlock: (x: number, y: number, z: number) => BlockId): void {
    for (let s = 0; s < this.pool.length; s++) {
      const sh = this.pool[s];
      if (!sh.active) continue;
      sh.life += dt;
      if (sh.life >= sh.maxLife) {
        sh.active = false;
        for (const p of sh.pieces) {
          p.mesh.visible = false;
        }
        continue;
      }

      const t = sh.life / sh.maxLife;
      const fadeScale = t < 0.42 ? 1 : Math.max(0.01, (1 - t) / 0.58);

      for (const p of sh.pieces) {
        p.vy -= 14.5 * dt;
        p.x += p.vx * dt;
        const nextY = p.y + p.vy * dt;
        p.z += p.vz * dt;

        const r = SHARD_BASE_SIZE * 0.5 * p.baseScale * fadeScale;
        const below = getBlock(Math.floor(p.x), Math.floor(nextY - r), Math.floor(p.z));
        if (p.vy < 0 && isBlockSolid(below)) {
          p.y = Math.floor(nextY - r) + 1 + r;
          p.vy = -p.vy * 0.25;
          p.vx *= 0.55;
          p.vz *= 0.55;
          p.vrx *= 0.6;
          p.vry *= 0.6;
          p.vrz *= 0.6;
        } else {
          p.y = nextY;
        }

        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        p.rz += p.vrz * dt;

        p.mesh.position.set(p.x, p.y, p.z);
        p.mesh.rotation.set(p.rx, p.ry, p.rz);
        p.mesh.scale.setScalar(p.baseScale * fadeScale);
      }
    }
  }

  public dispose(): void {
    this.placeholderGeo.dispose();
    for (const geos of this.geoCache.values()) {
      for (const g of geos) g.dispose();
    }
    this.geoCache.clear();
    this.material.dispose();
  }
}
