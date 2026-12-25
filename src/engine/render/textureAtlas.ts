/**
 * Procedural 16x16 pixel-art texture atlas generated onto an HTML5 Canvas.
 * Zero external image requests; produces both a crisp Three.js CanvasTexture
 * and 2D preview data URLs for the hotbar slots so HUD matches in-world blocks 1:1.
 */

import * as THREE from 'three';
import { BlockId, TileKey } from '../core/types';
import { getBlockDef } from '../world/blockRegistry';
import { hash2D } from '../world/noise';

const TILE_SIZE = 16;
const ATLAS_COLS = 4;
const ATLAS_ROWS = 4;

const TILE_LIST: TileKey[] = [
  'grass_top',
  'grass_side',
  'dirt',
  'stone',
  'sand',
  'cobblestone',
  'oak_log_side',
  'oak_log_top',
  'oak_planks',
  'brick',
  'bedrock',
  'glass',
];

const TILE_INDEX = new Map<TileKey, number>();
TILE_LIST.forEach((key, idx) => TILE_INDEX.set(key, idx));

export interface TileUvRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export interface ProceduralAtlas {
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  getTileUv(key: TileKey): TileUvRect;
  getBlockIconUrl(id: BlockId): string;
  dispose(): void;
}

function rgb(r: number, g: number, b: number, a = 1): string {
  return a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
}

function shade(hex: number, delta: number): string {
  const r = Math.max(0, Math.min(255, ((hex >> 16) & 255) + delta));
  const g = Math.max(0, Math.min(255, ((hex >> 8) & 255) + delta));
  const b = Math.max(0, Math.min(255, (hex & 255) + delta));
  return rgb(r, g, b);
}

function noiseInt(x: number, y: number, seed: number, amp: number): number {
  return Math.round((hash2D(x, y, seed) - 0.5) * 2 * amp);
}

function paintTile(
  ctx: CanvasRenderingContext2D,
  key: TileKey,
  ox: number,
  oy: number,
): void {
  for (let py = 0; py < TILE_SIZE; py++) {
    for (let px = 0; px < TILE_SIZE; px++) {
      let color = '#ff00ff';

      switch (key) {
        case 'grass_top': {
          const base = 0x4c8c2e;
          const n = noiseInt(px, py, 101, 14);
          const blade = hash2D(px, py, 102) > 0.85 ? 14 : hash2D(px, py, 103) < 0.12 ? -15 : 0;
          color = shade(base, n + blade);
          break;
        }
        case 'dirt': {
          const base = 0x764b29;
          const n = noiseInt(px, py, 201, 14);
          const pebble = hash2D(px, py, 202) > 0.9 ? 24 : hash2D(px, py, 203) < 0.09 ? -18 : 0;
          color = shade(base, n + pebble);
          break;
        }
        case 'grass_side': {
          const overhang = 3 + Math.floor(hash2D(px, 0, 305) * 2.6);
          if (py < overhang) {
            const topLight = py === 0 ? 12 : py === overhang - 1 ? -18 : 0;
            color = shade(0x4c8c2e, noiseInt(px, py, 301, 12) + topLight);
          } else {
            const edgeShadow = py === overhang ? -24 : 0;
            const n = noiseInt(px, py, 201, 13);
            const pebble = hash2D(px, py, 202) > 0.91 ? 20 : 0;
            color = shade(0x764b29, n + edgeShadow + pebble);
          }
          break;
        }
        case 'stone': {
          const base = 0x6f757c;
          const band = Math.sin((px + py * 1.3) * 0.55) * 7;
          const n = noiseInt(px, py, 401, 13);
          const crack = hash2D(px >> 1, py, 404) > 0.93 ? -22 : 0;
          color = shade(base, Math.round(band) + n + crack);
          break;
        }
        case 'sand': {
          const base = 0xcbb170;
          const ripple = Math.round(Math.sin(py * 0.85 + px * 0.25) * 6);
          const n = noiseInt(px, py, 501, 10);
          const speck = hash2D(px, py, 502) > 0.93 ? 16 : hash2D(px, py, 503) < 0.08 ? -14 : 0;
          color = shade(base, ripple + n + speck);
          break;
        }
        case 'cobblestone': {
          const row = Math.floor(py / 4);
          const offset = (row % 2) * 4;
          const localX = (px + offset) % 8;
          const localY = py % 4;
          const mortar = localX === 0 || localY === 0 || (py === 15);
          if (mortar) {
            color = shade(0x3f4348, noiseInt(px, py, 601, 8));
          } else {
            const stoneTone = noiseInt(Math.floor((px + offset) / 8), row, 602, 20);
            const highlight = localY === 1 && localX > 1 ? 14 : 0;
            const n = noiseInt(px, py, 603, 10);
            color = shade(0x6c7177, stoneTone + highlight + n);
          }
          break;
        }
        case 'oak_log_side': {
          const stripe = ((px % 4 === 0) ? -18 : (px % 4 === 2) ? 10 : 0);
          const furrow = hash2D(px, Math.floor(py / 3), 701) < 0.18 ? -18 : 0;
          const n = noiseInt(px, py, 702, 10);
          color = shade(0x5e4125, stripe + furrow + n);
          break;
        }
        case 'oak_log_top': {
          const dx = px - 7.5;
          const dy = py - 7.5;
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          if (dist >= 6.5) {
            color = shade(0x4f351e, noiseInt(px, py, 801, 10));
          } else {
            const ring = Math.round(dist) % 2 === 0 ? 12 : -14;
            const n = noiseInt(px, py, 802, 8);
            color = shade(0xa27a46, ring + n);
          }
          break;
        }
        case 'oak_planks': {
          const plankRow = Math.floor(py / 4);
          const plankEdge = py % 4 === 0;
          const joint =
            (plankRow % 2 === 0 && px === 8) || (plankRow % 2 === 1 && px === 3);
          if (plankEdge || joint) {
            color = shade(0x5e4123, noiseInt(px, py, 901, 8));
          } else {
            const plankTone = noiseInt(0, plankRow, 902, 12);
            const grain = Math.round(Math.sin(px * 0.65 + plankRow * 1.9) * 6);
            const highlight = py % 4 === 1 ? 10 : 0;
            color = shade(0xa67b44, plankTone + grain + highlight + noiseInt(px, py, 903, 6));
          }
          break;
        }
        case 'brick': {
          const row = Math.floor(py / 4);
          const offset = (row % 2) * 4;
          const mortar = py % 4 === 0 || (px + offset) % 8 === 0;
          if (mortar) {
            color = shade(0xb4aa9a, noiseInt(px, py, 1001, 7));
          } else {
            const tone = noiseInt(Math.floor((px + offset) / 8), row, 1002, 18);
            const topBevel = py % 4 === 1 ? 10 : 0;
            color = shade(0x8e3d2d, tone + topBevel + noiseInt(px, py, 1003, 8));
          }
          break;
        }
        case 'bedrock': {
          const base = 0x3b3e42;
          const vein = hash2D(px, py, 1101) > 0.72 ? 28 : hash2D(px, py, 1102) < 0.25 ? -22 : 0;
          const n = noiseInt(px, py, 1103, 14);
          color = shade(base, vein + n);
          break;
        }
        case 'glass': {
          const isBorder = px === 0 || py === 0 || px === TILE_SIZE - 1 || py === TILE_SIZE - 1;
          const isInner = px === 1 || py === 1 || px === TILE_SIZE - 2 || py === TILE_SIZE - 2;
          const isStreak =
            (px + py === 8 || px + py === 9) && px >= 3 && px <= 7 && py >= 2 && py <= 6;
          const isStreak2 =
            (px + py === 20) && px >= 9 && px <= 12 && py >= 8 && py <= 11;
          if (isBorder) {
            color = rgb(196, 228, 240, 0.92);
          } else if (isInner) {
            color = rgb(232, 246, 252, 0.52);
          } else if (isStreak || isStreak2) {
            color = rgb(255, 255, 255, 0.75);
          } else {
            color = rgb(180, 226, 245, 0.16);
          }
          break;
        }
      }

      ctx.fillStyle = color;
      ctx.fillRect(ox + px, oy + py, 1, 1);
    }
  }
}

export function createProceduralAtlas(maxAnisotropy: number): ProceduralAtlas {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * TILE_SIZE;
  canvas.height = ATLAS_ROWS * TILE_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  TILE_LIST.forEach((key, idx) => {
    const col = idx % ATLAS_COLS;
    const row = Math.floor(idx / ATLAS_COLS);
    paintTile(ctx, key, col * TILE_SIZE, row * TILE_SIZE);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = Math.min(maxAnisotropy, 4);
  texture.needsUpdate = true;

  const iconCache = new Map<BlockId, string>();

  const getTileUv = (key: TileKey): TileUvRect => {
    const idx = TILE_INDEX.get(key) ?? 0;
    const col = idx % ATLAS_COLS;
    const row = Math.floor(idx / ATLAS_COLS);
    // Small pixel inset prevents atlas seam bleeding
    const pad = 0.004;
    const u0 = col / ATLAS_COLS + pad;
    const u1 = (col + 1) / ATLAS_COLS - pad;
    // Canvas y=0 is top; WebGL v=1 is top
    const v1 = 1 - row / ATLAS_ROWS - pad;
    const v0 = 1 - (row + 1) / ATLAS_ROWS + pad;
    return { u0, v0, u1, v1 };
  };

  /** Renders a crisp miniature isometric 3D block icon for the hotbar HUD. */
  const getBlockIconUrl = (id: BlockId): string => {
    const cached = iconCache.get(id);
    if (cached) return cached;

    const def = getBlockDef(id);
    const size = 48;
    const iconCanvas = document.createElement('canvas');
    iconCanvas.width = size;
    iconCanvas.height = size;
    const ic = iconCanvas.getContext('2d')!;
    ic.imageSmoothingEnabled = false;

    const drawFace = (key: TileKey, shadeFactor: number) => {
      const idx = TILE_INDEX.get(key) ?? 0;
      const sx = (idx % ATLAS_COLS) * TILE_SIZE;
      const sy = Math.floor(idx / ATLAS_COLS) * TILE_SIZE;
      const tmp = document.createElement('canvas');
      tmp.width = TILE_SIZE;
      tmp.height = TILE_SIZE;
      const tc = tmp.getContext('2d')!;
      tc.drawImage(canvas, sx, sy, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
      if (shadeFactor < 1) {
        tc.globalCompositeOperation = 'source-atop';
        tc.fillStyle = `rgba(12, 10, 9, ${1 - shadeFactor})`;
        tc.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
      }
      return tmp;
    };

    const topImg = drawFace(def.textures.top, 1.0);
    const leftImg = drawFace(def.textures.side, 0.84);
    const rightImg = drawFace(def.textures.side, 0.68);

    const cx = size / 2;
    const cy = size / 2 + 1;
    const r = 18;
    const hy = r * 0.52;

    // Top diamond
    ic.save();
    ic.setTransform(r / TILE_SIZE, hy / TILE_SIZE, -r / TILE_SIZE, hy / TILE_SIZE, cx, cy - hy * 2);
    ic.drawImage(topImg, 0, 0);
    ic.restore();

    // Left vertical face
    ic.save();
    ic.setTransform(r / TILE_SIZE, hy / TILE_SIZE, 0, (r * 1.08) / TILE_SIZE, cx - r, cy - hy);
    ic.drawImage(leftImg, 0, 0);
    ic.restore();

    // Right vertical face
    ic.save();
    ic.setTransform(r / TILE_SIZE, -hy / TILE_SIZE, 0, (r * 1.08) / TILE_SIZE, cx, cy);
    ic.drawImage(rightImg, 0, 0);
    ic.restore();

    const url = iconCanvas.toDataURL('image/png');
    iconCache.set(id, url);
    return url;
  };

  return {
    texture,
    canvas,
    getTileUv,
    getBlockIconUrl,
    dispose() {
      texture.dispose();
    },
  };
}
