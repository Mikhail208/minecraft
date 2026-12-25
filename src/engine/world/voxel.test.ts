import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId, CHUNK_SIZE_X, CHUNK_SIZE_Z } from '../core/types';
import { chunkKey, floorDiv, floorMod, worldToChunkCoord } from './chunk';
import { fbm2D, valueNoise2D } from './noise';
import { HillsTerrainGenerator } from './terrainGenerator';
import { VoxelWorld } from './world';
import { getHotbarBlocks, isBlockSolid } from './blockRegistry';
import { raycastVoxels } from '../physics/raycast';
import {
  MAX_FLY_HEIGHT,
  createPlayerState,
  isDoubleSpaceTap,
  stepPlayerPhysics,
  togglePlayerFlight,
  wouldBlockIntersectPlayer,
} from '../physics/playerPhysics';
import { MiningController, getMiningDuration } from '../physics/mining';

test('negative world coordinates map to chunk and local coords accurately', () => {
  assert.equal(floorDiv(-1, 16), -1);
  assert.equal(floorMod(-1, 16), 15);
  assert.deepEqual(worldToChunkCoord(-1, -17), {
    cx: -1,
    cz: -2,
    lx: 15,
    lz: 15,
  });
  assert.deepEqual(worldToChunkCoord(32, 16), {
    cx: 2,
    cz: 1,
    lx: 0,
    lz: 0,
  });
  assert.equal(chunkKey(-1, 2), '-1,2');
});

test('noise and terrain generator are deterministic by seed', () => {
  const n1 = valueNoise2D(12.3, -4.5, 424242);
  const n2 = valueNoise2D(12.3, -4.5, 424242);
  assert.equal(n1, n2);
  assert.ok(n1 >= 0 && n1 <= 1);

  const f1 = fbm2D(10, 20, 12345);
  const f2 = fbm2D(10, 20, 12345);
  assert.equal(f1, f2);

  const genA = new HillsTerrainGenerator(777777);
  const genB = new HillsTerrainGenerator(777777);
  const genC = new HillsTerrainGenerator(999999);
  assert.equal(genA.getSurfaceHeight(15, -22), genB.getSurfaceHeight(15, -22));
  assert.notEqual(genA.getSurfaceHeight(40, 35), genC.getSurfaceHeight(40, 35));
});

test('terrain creates bedrock floor, solid hills, air above, and flat spawn clearing', () => {
  const world = new VoxelWorld(new HillsTerrainGenerator(424242));
  world.generateRadius(0, 0, 1);

  const spawnH = world.getSurfaceHeight(0, 6);
  assert.equal(world.getBlock(0, 0, 6), BlockId.BEDROCK);
  assert.equal(world.getBlock(0, spawnH, 6), BlockId.GRASS);
  assert.equal(world.getBlock(0, spawnH + 1, 6), BlockId.AIR);
  assert.equal(world.getBlock(0, spawnH + 2, 6), BlockId.AIR);

  // Spawn plateau neighbors stay level for clean unobstructed entry
  assert.equal(world.getSurfaceHeight(2, 6), spawnH);
  assert.equal(world.getSurfaceHeight(-2, 6), spawnH);
});

test('world setBlock marks neighboring chunks dirty on chunk boundaries and tracks deltas', () => {
  const world = new VoxelWorld(new HillsTerrainGenerator(101010));
  world.generateRadius(0, 0, 1);

  const c0 = world.ensureChunk(0, 0);
  const cLeft = world.ensureChunk(-1, 0);
  c0.dirty = false;
  cLeft.dirty = false;

  // Edit at lx = 0 boundary
  const changed = world.setBlock(0, 30, 5, BlockId.BRICK, 'player');
  assert.equal(changed, true);
  assert.equal(world.getBlock(0, 30, 5), BlockId.BRICK);
  assert.equal(c0.dirty, true);
  assert.equal(cLeft.dirty, true);
  assert.equal(world.getModifiedCount(), 1);

  // Serialize and restore into fresh world
  const saved = world.serialize({ x: 2, y: 20, z: 5, yaw: 0, pitch: 0, flying: false }, 3);
  const restored = new VoxelWorld(new HillsTerrainGenerator(saved.seed));
  restored.applyDeltas(saved.deltas);
  restored.ensureChunk(0, 0);
  assert.equal(restored.getBlock(0, 30, 5), BlockId.BRICK);
  assert.equal(restored.getModifiedCount(), 1);

  // Chunk dimensions sanity
  assert.equal(CHUNK_SIZE_X, 16);
  assert.equal(CHUNK_SIZE_Z, 16);
});

test('hotbar exposes 9 placeable blocks and respects solid flags', () => {
  const hotbar = getHotbarBlocks();
  assert.equal(hotbar.length, 9);
  for (const def of hotbar) {
    assert.equal(def.placeable, true);
    assert.equal(isBlockSolid(def.id), true);
  }
  assert.equal(isBlockSolid(BlockId.AIR), false);
});

test('DDA raycaster hits front and top faces with accurate normal and adjacent placement coords', () => {
  const getBlock = (x: number, y: number, z: number): BlockId => {
    if (x === 0 && y === 10 && z === -4) return BlockId.STONE;
    return BlockId.AIR;
  };

  // Horizontal ray facing -Z
  const hitFront = raycastVoxels(0.5, 10.5, 0.5, 0, 0, -1, 8, getBlock);
  assert.ok(hitFront);
  assert.equal(hitFront.blockX, 0);
  assert.equal(hitFront.blockY, 10);
  assert.equal(hitFront.blockZ, -4);
  assert.equal(hitFront.normalZ, 1);
  assert.equal(hitFront.adjacentZ, -3);

  // Downward ray onto top face
  const hitTop = raycastVoxels(0.5, 14, -3.5, 0, -1, 0, 8, getBlock);
  assert.ok(hitTop);
  assert.equal(hitTop.normalY, 1);
  assert.equal(hitTop.adjacentY, 11);

  // Beyond max distance returns null
  const miss = raycastVoxels(0.5, 10.5, 10, 0, 0, -1, 5, getBlock);
  assert.equal(miss, null);
});

test('player physics lands on ground, jumps cleanly, and prevents placing inside player AABB', () => {
  const getBlock = (_x: number, y: number, _z: number): BlockId =>
    y <= 10 ? BlockId.GRASS : BlockId.AIR;

  const player = createPlayerState(0.5, 13, 0.5);
  const idleInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    jumpHeld: false,
    jumpJustPressed: false,
    descendHeld: false,
  };

  // Simulate falling until grounded on y = 11
  for (let i = 0; i < 60; i++) {
    stepPlayerPhysics(player, idleInput, 1 / 60, getBlock);
  }
  assert.equal(player.grounded, true);
  assert.ok(Math.abs(player.y - 11) < 0.01);

  // Jump upward
  const jumpRes = stepPlayerPhysics(
    player,
    { ...idleInput, jumpHeld: true, jumpJustPressed: true },
    1 / 60,
    getBlock,
  );
  assert.equal(jumpRes.jumped, true);
  assert.ok(player.vy > 7);

  // Cannot place block intersecting player's body (feet at y=11, head at 12.8)
  assert.equal(wouldBlockIntersectPlayer(0, 11, 0, { x: 0.5, y: 11, z: 0.5 }), true);
  assert.equal(wouldBlockIntersectPlayer(0, 12, 0, { x: 0.5, y: 11, z: 0.5 }), true);
  assert.equal(wouldBlockIntersectPlayer(0, 13, 0, { x: 0.5, y: 11, z: 0.5 }), false);
  assert.equal(wouldBlockIntersectPlayer(2, 11, 0, { x: 0.5, y: 11, z: 0.5 }), false);
});

test('double-Space flight toggles cleanly, ascends above the world, hovers, and lands', () => {
  assert.equal(isDoubleSpaceTap(0, 100), false);
  assert.equal(isDoubleSpaceTap(1000, 1250), true);
  assert.equal(isDoubleSpaceTap(1000, 1500), false);

  const getBlock = (_x: number, y: number, _z: number): BlockId =>
    y <= 10 ? BlockId.GRASS : BlockId.AIR;

  const player = createPlayerState(0.5, 11, 0.5);
  player.grounded = true;

  // Toggle flight ON (lifts off ground immediately)
  assert.equal(togglePlayerFlight(player), true);
  assert.equal(player.flying, true);
  assert.equal(player.grounded, false);

  const idle = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    jumpHeld: false,
    jumpJustPressed: false,
    descendHeld: false,
  };

  // Ascend high above terrain with Space held
  for (let i = 0; i < 60; i++) {
    stepPlayerPhysics(player, { ...idle, jumpHeld: true }, 0.05, getBlock);
  }
  assert.ok(player.y > 30, `Expected high flight altitude > 30, got ${player.y}`);

  // Hover in place without falling when Space is released
  const hoverStartY = player.y;
  for (let i = 0; i < 30; i++) {
    stepPlayerPhysics(player, idle, 0.05, getBlock);
  }
  assert.ok(Math.abs(player.y - hoverStartY) < 1.5, 'Player should hover steadily while flying');

  // Ceiling prevents flying into infinity
  player.y = MAX_FLY_HEIGHT - 0.1;
  stepPlayerPhysics(player, { ...idle, jumpHeld: true }, 0.05, getBlock);
  assert.equal(player.y, MAX_FLY_HEIGHT);

  // Descending onto ground lands and disables flight
  player.y = 12;
  for (let i = 0; i < 40; i++) {
    stepPlayerPhysics(player, { ...idle, descendHeld: true }, 0.05, getBlock);
  }
  assert.equal(player.grounded, true);
  assert.equal(player.flying, false);
  assert.ok(Math.abs(player.y - 11) < 0.01);
});

test('mining controller advances crack stages, resets on release or target change, and completes block break', () => {
  const mining = new MiningController();
  const targetA = { x: 2, y: 10, z: -3, id: BlockId.STONE };
  const targetB = { x: 3, y: 10, z: -3, id: BlockId.DIRT };

  const dur = getMiningDuration(BlockId.STONE);
  assert.ok(dur > 0.4 && dur < 1.2);
  assert.equal(getMiningDuration(BlockId.BEDROCK), Infinity);

  const start = mining.step(true, targetA, 0.05);
  assert.equal(start.snapshot.active, true);
  assert.equal(start.snapshot.stage, 0);

  // Advance halfway through stone mining
  let lastStage = 0;
  for (let i = 0; i < 8; i++) {
    const r = mining.step(true, targetA, 0.05);
    assert.ok(r.snapshot.stage >= lastStage);
    lastStage = r.snapshot.stage;
  }
  assert.ok(lastStage >= 3, `Expected visible mid-crack stage, got ${lastStage}`);

  // Switching target resets cracks cleanly to stage 0
  const switched = mining.step(true, targetB, 0.05);
  assert.equal(switched.snapshot.stage, 0);
  assert.equal(switched.snapshot.blockX, 3);

  // Releasing break input resets mining
  const released = mining.step(false, targetB, 0.05);
  assert.equal(released.snapshot.active, false);

  // Completing dirt break fires completion event once
  let completed = false;
  for (let i = 0; i < 30; i++) {
    const r = mining.step(true, targetB, 0.05);
    if (r.completed) {
      completed = true;
      assert.deepEqual(r.completedBlock, { x: 3, y: 10, z: -3, id: BlockId.DIRT });
      break;
    }
  }
  assert.equal(completed, true);
});
