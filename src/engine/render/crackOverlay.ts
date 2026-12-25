/**
 * Procedural 10-stage pixel-art crack overlay rendered tightly around the block
 * currently being mined — gives unmistakable Minecraft-style in-block destruction.
 */

import * as THREE from 'three';
import { CRACK_STAGE_COUNT } from '../physics/mining';

const SIZE = 16;

// Pre-authored branching crack segments growing outward from block center.
// Each segment has [x0, y0, x1, y1, minStage].
const CRACK_SEGMENTS: Array<[number, number, number, number, number]> = [
  // Stage 0–1: central hairline fractures
  [7, 7, 9, 8, 0],
  [8, 7, 7, 9, 0],
  [7, 7, 6, 5, 1],
  [9, 8, 11, 7, 1],
  // Stage 2–3: first outward branches
  [6, 5, 4, 4, 2],
  [7, 9, 6, 11, 2],
  [9, 8, 10, 10, 2],
  [6, 5, 7, 3, 3],
  [11, 7, 13, 6, 3],
  [6, 11, 4, 12, 3],
  // Stage 4–5: deeper widening veins
  [10, 10, 12, 12, 4],
  [4, 4, 2, 5, 4],
  [7, 3, 8, 1, 4],
  [11, 7, 12, 4, 5],
  [6, 11, 8, 13, 5],
  [4, 12, 2, 13, 5],
  // Stage 6–7: perimeter shatter cracks
  [13, 6, 15, 7, 6],
  [12, 4, 14, 2, 6],
  [2, 5, 1, 7, 6],
  [4, 4, 3, 2, 6],
  [12, 12, 14, 13, 7],
  [8, 13, 9, 15, 7],
  [12, 12, 11, 14, 7],
  [8, 1, 10, 0, 7],
  // Stage 8–9: dense full-face fracture web
  [1, 7, 0, 9, 8],
  [2, 13, 1, 15, 8],
  [14, 2, 15, 0, 8],
  [3, 2, 1, 1, 8],
  [6, 8, 3, 8, 8],
  [10, 8, 13, 9, 9],
  [7, 5, 10, 3, 9],
  [5, 10, 4, 15, 9],
  [13, 9, 15, 11, 9],
  [3, 8, 0, 6, 9],
];

function drawLinePixels(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  thickness = 1,
): void {
  ctx.fillStyle = color;
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    ctx.fillRect(x, y, thickness, thickness);
  }
}

function createStageTexture(stage: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, SIZE, SIZE);

  // Subtle darkening vignette as the block weakens toward shattering
  if (stage >= 5) {
    const alpha = ((stage - 4) / 5) * 0.18;
    ctx.fillStyle = `rgba(12, 10, 8, ${alpha.toFixed(3)})`;
    ctx.fillRect(0, 0, SIZE, SIZE);
  }

  for (const [x0, y0, x1, y1, minStage] of CRACK_SEGMENTS) {
    if (stage < minStage) continue;
    // Pale rim highlight gives cracks engraved 3D depth on both light & dark blocks
    drawLinePixels(ctx, x0 + 1, y0 + 1, x1 + 1, y1 + 1, 'rgba(255, 255, 255, 0.22)', 1);
    const thickness = stage >= 7 && minStage <= 2 ? 2 : 1;
    drawLinePixels(ctx, x0, y0, x1, y1, 'rgba(14, 12, 10, 0.88)', thickness);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export class CrackOverlay {
  public readonly mesh: THREE.Mesh;
  private readonly textures: THREE.CanvasTexture[] = [];
  private readonly material: THREE.MeshBasicMaterial;
  private currentStage = -1;

  constructor() {
    for (let i = 0; i < CRACK_STAGE_COUNT; i++) {
      this.textures.push(createStageTexture(i));
    }

    const geo = new THREE.BoxGeometry(1.012, 1.012, 1.012);
    this.material = new THREE.MeshBasicMaterial({
      map: this.textures[0],
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.visible = false;
    this.mesh.renderOrder = 11;
  }

  public show(bx: number, by: number, bz: number, stage: number, progress: number): void {
    const clamped = Math.max(0, Math.min(CRACK_STAGE_COUNT - 1, stage));
    if (clamped !== this.currentStage) {
      this.currentStage = clamped;
      this.material.map = this.textures[clamped];
      this.material.needsUpdate = true;
    }

    // Subtle micro-shudder intensifies right before the block breaks apart
    const jitterAmp = progress > 0.35 ? (progress - 0.35) * 0.014 : 0;
    const jx = (Math.random() - 0.5) * jitterAmp;
    const jy = (Math.random() - 0.5) * jitterAmp;
    const jz = (Math.random() - 0.5) * jitterAmp;
    const scale = 1.0 + progress * 0.014;

    this.mesh.position.set(bx + 0.5 + jx, by + 0.5 + jy, bz + 0.5 + jz);
    this.mesh.scale.setScalar(scale);
    this.mesh.visible = true;
  }

  public hide(): void {
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    for (const tex of this.textures) {
      tex.dispose();
    }
  }
}
