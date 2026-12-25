/**
 * Pure AABB voxel player physics and collision resolution.
 * Supports crisp axis-separated sliding, coyote time, jump buffering, sprinting,
 * optional creative flight, and player-block overlap checks.
 */

import { BlockId } from '../core/types';
import { isBlockSolid } from '../world/blockRegistry';
import { VoxelGetter } from './raycast';

export const PLAYER_WIDTH = 0.6;
export const PLAYER_HALF_W = PLAYER_WIDTH / 2;
export const PLAYER_HEIGHT = 1.8;
export const PLAYER_EYE_HEIGHT = 1.62;

export const GRAVITY = 24.0;
export const JUMP_VELOCITY = 8.5;
export const WALK_SPEED = 4.6;
export const SPRINT_SPEED = 6.8;
export const FLY_SPEED = 10.5;
export const FLY_SPRINT_SPEED = 18.0;
export const FLY_VERTICAL_SPEED = 8.2;
export const MAX_FLY_HEIGHT = 128;
export const DOUBLE_SPACE_MS = 320;
export const COYOTE_TIME = 0.1;
export const JUMP_BUFFER_TIME = 0.12;
export const REACH_DISTANCE = 6.5;

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  flying: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  walkDistance: number;
  stepAccumulator: number;
}

export interface PlayerInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  descendHeld: boolean;
}

export interface PhysicsStepResult {
  landedImpact: number;
  jumped: boolean;
  stepped: boolean;
  groundBlockId: BlockId;
}

export function createPlayerState(x: number, y: number, z: number, yaw = 0, pitch = -0.14): PlayerState {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    pitch,
    grounded: false,
    flying: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    walkDistance: 0,
    stepAccumulator: 0,
  };
}

/** Toggles creative flight mode cleanly, lifting off smoothly when activated. */
export function togglePlayerFlight(player: PlayerState, forceState?: boolean): boolean {
  const next = forceState !== undefined ? forceState : !player.flying;
  if (next === player.flying) return player.flying;
  player.flying = next;
  player.coyoteTimer = 0;
  player.jumpBufferTimer = 0;
  if (next) {
    player.grounded = false;
    player.vy = Math.max(player.vy, 1.8);
  }
  return player.flying;
}

/** Pure double-tap window checker (real-time milliseconds). */
export function isDoubleSpaceTap(lastTapMs: number, nowMs: number, windowMs = DOUBLE_SPACE_MS): boolean {
  return lastTapMs > 0 && nowMs - lastTapMs <= windowMs && nowMs >= lastTapMs;
}

/** Checks if placing a solid block at integer (bx, by, bz) would intersect player AABB. */
export function wouldBlockIntersectPlayer(
  bx: number,
  by: number,
  bz: number,
  player: Pick<PlayerState, 'x' | 'y' | 'z'>,
): boolean {
  const minX = player.x - PLAYER_HALF_W;
  const maxX = player.x + PLAYER_HALF_W;
  const minY = player.y;
  const maxY = player.y + PLAYER_HEIGHT;
  const minZ = player.z - PLAYER_HALF_W;
  const maxZ = player.z + PLAYER_HALF_W;

  const eps = 0.002;
  return (
    maxX > bx + eps &&
    minX < bx + 1 - eps &&
    maxY > by + eps &&
    minY < by + 1 - eps &&
    maxZ > bz + eps &&
    minZ < bz + 1 - eps
  );
}

function collidesAt(
  x: number,
  y: number,
  z: number,
  getBlock: VoxelGetter,
): boolean {
  const eps = 0.001;
  const minX = Math.floor(x - PLAYER_HALF_W + eps);
  const maxX = Math.floor(x + PLAYER_HALF_W - eps);
  const minY = Math.floor(y + eps);
  const maxY = Math.floor(y + PLAYER_HEIGHT - eps);
  const minZ = Math.floor(z - PLAYER_HALF_W + eps);
  const maxZ = Math.floor(z + PLAYER_HALF_W - eps);

  for (let by = minY; by <= maxY; by++) {
    for (let bz = minZ; bz <= maxZ; bz++) {
      for (let bx = minX; bx <= maxX; bx++) {
        if (isBlockSolid(getBlock(bx, by, bz))) {
          return true;
        }
      }
    }
  }
  return false;
}

export function stepPlayerPhysics(
  player: PlayerState,
  input: PlayerInput,
  rawDt: number,
  getBlock: VoxelGetter,
): PhysicsStepResult {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  const result: PhysicsStepResult = {
    landedImpact: 0,
    jumped: false,
    stepped: false,
    groundBlockId: BlockId.GRASS,
  };

  // Horizontal desired direction in XZ plane (Three.js forward is -Z when yaw = 0)
  let moveF = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
  let moveR = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const mag = Math.hypot(moveF, moveR);
  if (mag > 1e-5) {
    moveF /= mag;
    moveR /= mag;
  }

  const sinY = Math.sin(player.yaw);
  const cosY = Math.cos(player.yaw);
  const wishX = -sinY * moveF + cosY * moveR;
  const wishZ = -cosY * moveF - sinY * moveR;

  const targetSpeed = player.flying
    ? input.sprint
      ? FLY_SPRINT_SPEED
      : FLY_SPEED
    : input.sprint
      ? SPRINT_SPEED
      : WALK_SPEED;

  const accel = player.flying ? 11 : player.grounded ? 18 : 7.5;
  const blend = 1 - Math.exp(-accel * dt);
  player.vx += (wishX * targetSpeed - player.vx) * blend;
  player.vz += (wishZ * targetSpeed - player.vz) * blend;

  if (Math.abs(player.vx) < 0.005) player.vx = 0;
  if (Math.abs(player.vz) < 0.005) player.vz = 0;

  if (player.flying) {
    const verticalWish = (input.jumpHeld ? 1 : 0) - (input.descendHeld ? 1 : 0);
    const vSpeed = input.sprint ? FLY_VERTICAL_SPEED * 1.35 : FLY_VERTICAL_SPEED;
    const vBlend = 1 - Math.exp(-12 * dt);
    player.vy += (verticalWish * vSpeed - player.vy) * vBlend;
    if (Math.abs(player.vy) < 0.005) player.vy = 0;
    player.coyoteTimer = 0;
    player.jumpBufferTimer = 0;
  } else {
    // Track coyote time & jump buffer for responsive jumping
    if (player.grounded) {
      player.coyoteTimer = COYOTE_TIME;
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    }

    if (input.jumpJustPressed) {
      player.jumpBufferTimer = JUMP_BUFFER_TIME;
    } else {
      player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
    }

    if (player.jumpBufferTimer > 0 && player.coyoteTimer > 0) {
      player.vy = JUMP_VELOCITY;
      player.grounded = false;
      player.coyoteTimer = 0;
      player.jumpBufferTimer = 0;
      result.jumped = true;
    } else {
      player.vy -= GRAVITY * dt;
      if (player.vy < -42) player.vy = -42;
    }
  }

  const prevX = player.x;
  const prevZ = player.z;
  const wasGrounded = player.grounded;
  const prevVy = player.vy;

  // Axis-separated X movement
  const nextX = player.x + player.vx * dt;
  if (!collidesAt(nextX, player.y, player.z, getBlock)) {
    player.x = nextX;
  } else {
    player.vx = 0;
  }

  // Axis-separated Z movement
  const nextZ = player.z + player.vz * dt;
  if (!collidesAt(player.x, player.y, nextZ, getBlock)) {
    player.z = nextZ;
  } else {
    player.vz = 0;
  }

  // Axis-separated Y movement (clamped cleanly at high-altitude ceiling)
  const nextY = Math.min(MAX_FLY_HEIGHT, player.y + player.vy * dt);
  if (player.y + player.vy * dt > MAX_FLY_HEIGHT) {
    player.y = MAX_FLY_HEIGHT;
    player.vy = 0;
    player.grounded = false;
  } else if (!collidesAt(player.x, nextY, player.z, getBlock)) {
    player.y = nextY;
    player.grounded = false;
  } else {
    if (player.vy < 0) {
      // Snap cleanly onto top face of supporting block
      const footBlockY = Math.floor(nextY + 0.001);
      player.y = footBlockY + 1;
      if (!wasGrounded && prevVy < -3.5) {
        result.landedImpact = Math.abs(prevVy);
      }
      player.grounded = true;
      player.flying = false;
    } else if (player.vy > 0) {
      const headBlockY = Math.floor(nextY + PLAYER_HEIGHT - 0.001);
      player.y = headBlockY - PLAYER_HEIGHT;
    }
    player.vy = 0;
  }

  // Sample ground block under player feet for footsteps
  const belowId = getBlock(
    Math.floor(player.x),
    Math.floor(player.y - 0.05),
    Math.floor(player.z),
  );
  if (isBlockSolid(belowId)) {
    result.groundBlockId = belowId;
  }

  // Distance-synced walk bobbing & footsteps
  const distMoved = Math.hypot(player.x - prevX, player.z - prevZ);
  if (player.grounded && distMoved > 1e-4) {
    player.walkDistance += distMoved;
    player.stepAccumulator += distMoved;
    const stride = input.sprint ? 1.85 : 1.55;
    if (player.stepAccumulator >= stride) {
      player.stepAccumulator -= stride;
      result.stepped = true;
    }
  } else if (!player.grounded) {
    player.stepAccumulator = Math.min(player.stepAccumulator, 0.8);
  }

  return result;
}
