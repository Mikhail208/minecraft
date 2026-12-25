/**
 * Pure block mining progress controller.
 * Advances crack stages (0..9) based on block hardness while the player holds break.
 */

import { BlockId } from '../core/types';
import { getBlockDef } from '../world/blockRegistry';

export const CRACK_STAGE_COUNT = 10;

export interface MiningSnapshot {
  active: boolean;
  blockX: number;
  blockY: number;
  blockZ: number;
  blockId: BlockId;
  progress: number; // [0, 1]
  stage: number; // integer [0, 9]
}

export interface MiningStepResult {
  snapshot: MiningSnapshot;
  completed: boolean;
  completedBlock?: { x: number; y: number; z: number; id: BlockId };
  stageIncreased: boolean;
}

export function getMiningDuration(blockId: BlockId): number {
  const def = getBlockDef(blockId);
  if (!def.breakable || !Number.isFinite(def.hardness)) return Infinity;
  // Crisp, snappy break feel while keeping every crack stage clearly visible
  return Math.max(0.28, Math.min(1.15, def.hardness * 0.52 + 0.1));
}

export class MiningController {
  private active = false;
  private bx = 0;
  private by = 0;
  private bz = 0;
  private blockId: BlockId = BlockId.AIR;
  private elapsed = 0;
  private duration = 0.45;
  private lastStage = -1;

  public reset(): void {
    this.active = false;
    this.blockId = BlockId.AIR;
    this.elapsed = 0;
    this.lastStage = -1;
  }

  public getSnapshot(): MiningSnapshot {
    const progress = this.active ? Math.min(1, this.elapsed / this.duration) : 0;
    const stage = Math.min(CRACK_STAGE_COUNT - 1, Math.floor(progress * CRACK_STAGE_COUNT));
    return {
      active: this.active,
      blockX: this.bx,
      blockY: this.by,
      blockZ: this.bz,
      blockId: this.blockId,
      progress,
      stage: this.active ? stage : 0,
    };
  }

  public step(
    miningHeld: boolean,
    target: { x: number; y: number; z: number; id: BlockId } | null,
    rawDt: number,
  ): MiningStepResult {
    const dt = Math.min(Math.max(rawDt, 0), 0.05);

    if (!miningHeld || !target) {
      this.reset();
      return { snapshot: this.getSnapshot(), completed: false, stageIncreased: false };
    }

    const def = getBlockDef(target.id);
    if (!def.breakable) {
      this.reset();
      return { snapshot: this.getSnapshot(), completed: false, stageIncreased: false };
    }

    const sameTarget =
      this.active &&
      this.bx === target.x &&
      this.by === target.y &&
      this.bz === target.z &&
      this.blockId === target.id;

    if (!sameTarget) {
      this.active = true;
      this.bx = target.x;
      this.by = target.y;
      this.bz = target.z;
      this.blockId = target.id;
      this.duration = getMiningDuration(target.id);
      this.elapsed = 0;
      this.lastStage = 0;
      return { snapshot: this.getSnapshot(), completed: false, stageIncreased: true };
    }

    this.elapsed += dt;
    if (this.elapsed >= this.duration) {
      const doneBlock = { x: this.bx, y: this.by, z: this.bz, id: this.blockId };
      this.reset();
      return {
        snapshot: this.getSnapshot(),
        completed: true,
        completedBlock: doneBlock,
        stageIncreased: false,
      };
    }

    const snapshot = this.getSnapshot();
    const stageIncreased = snapshot.stage > this.lastStage;
    if (stageIncreased) {
      this.lastStage = snapshot.stage;
    }

    return {
      snapshot,
      completed: false,
      stageIncreased,
    };
  }
}
