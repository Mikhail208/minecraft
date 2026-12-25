/**
 * Orchestrated Three.js Voxel Engine facade.
 * Owns renderer, scene, chunk meshes, lighting, sky, clouds, particles, audio,
 * input handling, and simulation loop — completely decoupled from React reconciliation.
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BlockId,
  BlockRaycastHit,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  DEFAULT_WORLD_RADIUS,
  GameState,
  HudSnapshot,
  PersistenceAdapter,
  UNLOAD_CHUNK_RADIUS,
} from '../core/types';
import {
  PLAYER_EYE_HEIGHT,
  REACH_DISTANCE,
  createPlayerState,
  isDoubleSpaceTap,
  stepPlayerPhysics,
  togglePlayerFlight,
  wouldBlockIntersectPlayer,
} from '../physics/playerPhysics';
import { MiningController } from '../physics/mining';
import { raycastVoxels } from '../physics/raycast';
import { getBlockDef, getHotbarBlocks } from '../world/blockRegistry';
import { chunkKey, parseChunkKey } from '../world/chunk';
import { generateRandomSeed } from '../world/noise';
import { LocalStoragePersistence } from '../world/persistence';
import { HillsTerrainGenerator } from '../world/terrainGenerator';
import { VoxelWorld } from '../world/world';
import { VoxelAudio } from './audio';
import { buildChunkGeometry } from './chunkMesher';
import { CrackOverlay } from './crackOverlay';
import { BlockShatterPool } from './particles';
import { ProceduralAtlas, createProceduralAtlas } from './textureAtlas';

const _forward = new THREE.Vector3();
const _dummy = new THREE.Object3D();

interface ChunkMeshRecord {
  opaqueMesh?: THREE.Mesh;
  transparentMesh?: THREE.Mesh;
}

interface CloudData {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  speed: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onIconsReady: (icons: Record<number, string>) => void;
  onContextLost?: () => void;
}

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#2b79d6'); // crisp deep azure zenith
  grad.addColorStop(0.32, '#5ca8ef'); // rich daylight sky
  grad.addColorStop(0.52, '#b6dcf8'); // soft horizon haze matching Fog
  grad.addColorStop(0.62, '#cce5f9'); // horizon band
  grad.addColorStop(1.0, '#a8cae4'); // lower hemisphere bounce
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function applyBlockUvsToBox(geo: THREE.BoxGeometry, id: BlockId, atlas: ProceduralAtlas): void {
  const def = getBlockDef(id);
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z
  const faceOrder: Array<'side' | 'top' | 'bottom'> = [
    'side',
    'side',
    'top',
    'bottom',
    'side',
    'side',
  ];

  for (let f = 0; f < 6; f++) {
    const rect = atlas.getTileUv(def.textures[faceOrder[f]]);
    const base = f * 4;
    for (let i = 0; i < 4; i++) {
      const u = uvAttr.getX(base + i);
      const v = uvAttr.getY(base + i);
      uvAttr.setXY(
        base + i,
        rect.u0 + (rect.u1 - rect.u0) * u,
        rect.v0 + (rect.v1 - rect.v0) * v,
      );
    }
  }
  uvAttr.needsUpdate = true;
}

export class VoxelEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly atlas: ProceduralAtlas;
  private readonly audio = new VoxelAudio();
  private readonly shatterPool: BlockShatterPool;
  private readonly crackOverlay = new CrackOverlay();
  private readonly mining = new MiningController();
  private readonly persistence: PersistenceAdapter = new LocalStoragePersistence();

  private readonly opaqueMat: THREE.MeshStandardMaterial;
  private readonly transparentMat: THREE.MeshStandardMaterial;
  private readonly worldGroup = new THREE.Group();
  private readonly chunkMeshes = new Map<string, ChunkMeshRecord>();

  private readonly highlightBox: THREE.LineSegments;
  private readonly heldBlockGroup = new THREE.Group();
  private heldBlockMesh: THREE.Mesh;
  private readonly heldBlockMat: THREE.MeshStandardMaterial;

  private readonly cloudsMesh: THREE.InstancedMesh;
  private readonly clouds: CloudData[] = [];
  private readonly skyMesh: THREE.Mesh;
  private readonly sunMesh: THREE.Mesh;
  private readonly fog: THREE.Fog;

  private readonly hotbarBlocks = getHotbarBlocks();
  private world!: VoxelWorld;
  private player = createPlayerState(0.5, 19, 6.5, 0, -0.1);
  private gameState: GameState = 'title';
  private selectedSlot = 0;
  private currentHit: BlockRaycastHit | null = null;
  private pointerLocked = false;
  private wasPointerLocked = false;

  // Input state
  private readonly keys = new Set<string>();
  private jumpQueued = false;
  private lastSpaceTapMs = 0;
  private draggingLook = false;
  private dragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Loop & animation state
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private titleTime = 0;
  private hudEmitTimer = 0;
  private swingProgress = 0;
  private isSwinging = false;
  private saveTimer = 0;
  private dirtySave = false;
  private saveNoticeAt = 0;
  private streamTimer = 0;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);
    this.renderer.setSize(width, height);
    container.appendChild(this.renderer.domElement);

    // Scene & atmosphere
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc2e0f8);
    this.fog = new THREE.Fog(0xc2e0f8, 36, 92);
    this.scene.fog = this.fog;

    // Studio environment map for balanced PBR reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    pmrem.dispose();

    // Camera (extended far plane so terrain remains visible from high altitude)
    this.camera = new THREE.PerspectiveCamera(72, width / height, 0.1, 280);
    this.scene.add(this.camera);

    // Sky dome + stylized sun disc (follow camera so player can fly high above the world)
    const skyGeo = new THREE.SphereGeometry(180, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({
      map: createSkyTexture(),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);

    const sunGeo = new THREE.BoxGeometry(11, 11, 11);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff8d6, fog: false });
    this.sunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.sunMesh.position.set(55, 68, -72);
    this.scene.add(this.sunMesh);

    // Warm/cool daylight lighting rig
    const hemi = new THREE.HemisphereLight(0xaad5ff, 0x625138, 0.65);
    this.scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(0xffecc4, 1.32);
    sunLight.position.set(42, 64, -36);
    if (!this.isSoftwareGl) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 10;
      sunLight.shadow.camera.far = 160;
      const d = 48;
      sunLight.shadow.camera.left = -d;
      sunLight.shadow.camera.right = d;
      sunLight.shadow.camera.top = d;
      sunLight.shadow.camera.bottom = -d;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.025;
    }
    this.scene.add(sunLight);

    // Procedural texture atlas & shared block materials
    this.atlas = createProceduralAtlas(this.renderer.capabilities.getMaxAnisotropy());
    this.opaqueMat = new THREE.MeshStandardMaterial({
      map: this.atlas.texture,
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
    });
    this.transparentMat = new THREE.MeshStandardMaterial({
      map: this.atlas.texture,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      alphaTest: 0.08,
      roughness: 0.16,
      metalness: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.shatterPool = new BlockShatterPool(this.atlas);
    this.scene.add(this.worldGroup);
    this.scene.add(this.shatterPool.group);
    this.scene.add(this.crackOverlay.mesh);

    // Targeted block wireframe highlight
    const hlGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.008, 1.008, 1.008));
    const hlMat = new THREE.LineBasicMaterial({
      color: 0x1c1917,
      transparent: true,
      opacity: 0.78,
    });
    this.highlightBox = new THREE.LineSegments(hlGeo, hlMat);
    this.highlightBox.visible = false;
    this.highlightBox.renderOrder = 10;
    this.scene.add(this.highlightBox);

    // First-person held block viewmodel attached to camera
    this.heldBlockMat = new THREE.MeshStandardMaterial({
      map: this.atlas.texture,
      color: 0xe6e4e0,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      alphaTest: 0.06,
    });
    const heldGeo = new THREE.BoxGeometry(0.26, 0.26, 0.26);
    applyBlockUvsToBox(heldGeo, this.getSelectedBlockId(), this.atlas);
    this.heldBlockMesh = new THREE.Mesh(heldGeo, this.heldBlockMat);
    this.heldBlockGroup.position.set(0.49, -0.37, -0.66);
    this.heldBlockGroup.rotation.set(0.24, -0.58, 0.08);
    this.heldBlockGroup.add(this.heldBlockMesh);
    this.heldBlockGroup.visible = false;
    this.camera.add(this.heldBlockGroup);

    // Stylized drifting voxel clouds
    const cloudGeo = new THREE.BoxGeometry(1, 1, 1);
    const cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
    });
    const cloudCount = 24;
    this.cloudsMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
    this.cloudsMesh.frustumCulled = false;
    for (let i = 0; i < cloudCount; i++) {
      const c: CloudData = {
        x: (Math.random() - 0.5) * 140,
        y: 43 + Math.random() * 5,
        z: (Math.random() - 0.5) * 140,
        sx: 8 + Math.random() * 14,
        sy: 1.4 + Math.random() * 1.1,
        sz: 6 + Math.random() * 10,
        speed: 0.7 + Math.random() * 0.9,
      };
      this.clouds.push(c);
      _dummy.position.set(c.x, c.y, c.z);
      _dummy.scale.set(c.sx, c.sy, c.sz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.updateMatrix();
      this.cloudsMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.cloudsMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.cloudsMesh);

    // Emit hotbar icon previews to React UI
    const icons: Record<number, string> = {};
    for (const def of this.hotbarBlocks) {
      icons[def.id] = this.atlas.getBlockIconUrl(def.id);
    }
    callbacks.onIconsReady(icons);

    // Load saved world or create fresh sunlit valley world
    const saved = this.persistence.load();
    if (saved) {
      this.initWorld(saved.seed, saved.deltas, saved.player, saved.selectedSlot);
    } else {
      this.initWorld(428615);
    }

    // Check ?autostart=1 URL param
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      this.setGameState('playing');
    } else {
      this.setGameState('title');
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind listeners & resize observer
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.bindEvents();

    // Sync initial camera immediately so first frame looks crisp
    this.updateCamera(0);
    this.emitHud();
    this.startLoop();
  }

  private initWorld(
    seed: number,
    deltas?: Array<[number, number, number, BlockId]>,
    savedPlayer?: { x: number; y: number; z: number; yaw: number; pitch: number; flying: boolean },
    savedSlot?: number,
  ): void {
    // Clear existing chunk meshes
    for (const rec of this.chunkMeshes.values()) {
      this.disposeChunkRecord(rec);
    }
    this.chunkMeshes.clear();

    const gen = new HillsTerrainGenerator(seed);
    this.world = new VoxelWorld(gen);
    if (deltas && deltas.length > 0) {
      this.world.applyDeltas(deltas);
    }

    // Hook typed engine events for audio + textured block fracture + dirty saves
    this.world.events.on('blockChanged', (ev) => {
      if (ev.source === 'player') {
        this.dirtySave = true;
        if (ev.nextId === BlockId.AIR && ev.previousId !== BlockId.AIR) {
          const prevDef = getBlockDef(ev.previousId);
          this.shatterPool.spawnBlockBreak(ev.x, ev.y, ev.z, ev.previousId);
          this.audio.playBreak(prevDef.soundMaterial);
        } else if (ev.nextId !== BlockId.AIR) {
          const nextDef = getBlockDef(ev.nextId);
          this.audio.playPlace(nextDef.soundMaterial);
        }
      }
    });

    this.world.events.on('chunkUnloaded', ({ cx, cz }) => {
      const key = chunkKey(cx, cz);
      const rec = this.chunkMeshes.get(key);
      if (rec) {
        this.disposeChunkRecord(rec);
        this.chunkMeshes.delete(key);
      }
    });

    if (typeof savedSlot === 'number' && savedSlot >= 0 && savedSlot < this.hotbarBlocks.length) {
      this.selectedSlot = savedSlot;
      this.refreshHeldBlockMesh();
    }

    if (savedPlayer && Number.isFinite(savedPlayer.x) && Number.isFinite(savedPlayer.y)) {
      this.player = createPlayerState(
        savedPlayer.x,
        savedPlayer.y,
        savedPlayer.z,
        savedPlayer.yaw,
        savedPlayer.pitch,
      );
      this.player.flying = Boolean(savedPlayer.flying);
      const centerCx = Math.floor(savedPlayer.x / CHUNK_SIZE_X);
      const centerCz = Math.floor(savedPlayer.z / CHUNK_SIZE_Z);
      this.world.generateRadius(centerCx, centerCz, DEFAULT_WORLD_RADIUS);
    } else {
      this.world.generateRadius(0, 0, DEFAULT_WORLD_RADIUS);
      this.respawnAtSurface(false);
    }

    this.rebuildDirtyChunks(999);
    this.emitHud();
  }

  private disposeChunkRecord(rec: ChunkMeshRecord): void {
    if (rec.opaqueMesh) {
      this.worldGroup.remove(rec.opaqueMesh);
      rec.opaqueMesh.geometry.dispose();
    }
    if (rec.transparentMesh) {
      this.worldGroup.remove(rec.transparentMesh);
      rec.transparentMesh.geometry.dispose();
    }
  }

  private rebuildDirtyChunks(limit = 6): void {
    const dirty = this.world.getDirtyChunks();
    if (dirty.length === 0) return;

    const count = Math.min(dirty.length, limit);
    for (let i = 0; i < count; i++) {
      const chunk = dirty[i];
      const key = chunk.getKey();
      const prev = this.chunkMeshes.get(key) ?? {};
      const pair = buildChunkGeometry(chunk, this.world, this.atlas);
      const ox = chunk.cx * CHUNK_SIZE_X;
      const oz = chunk.cz * CHUNK_SIZE_Z;

      if (prev.opaqueMesh) {
        this.worldGroup.remove(prev.opaqueMesh);
        prev.opaqueMesh.geometry.dispose();
        prev.opaqueMesh = undefined;
      }
      if (pair.opaque) {
        const mesh = new THREE.Mesh(pair.opaque, this.opaqueMat);
        mesh.position.set(ox, 0, oz);
        if (!this.isSoftwareGl) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
        this.worldGroup.add(mesh);
        prev.opaqueMesh = mesh;
      }

      if (prev.transparentMesh) {
        this.worldGroup.remove(prev.transparentMesh);
        prev.transparentMesh.geometry.dispose();
        prev.transparentMesh = undefined;
      }
      if (pair.transparent) {
        const mesh = new THREE.Mesh(pair.transparent, this.transparentMat);
        mesh.position.set(ox, 0, oz);
        mesh.renderOrder = 2;
        this.worldGroup.add(mesh);
        prev.transparentMesh = mesh;
      }

      this.chunkMeshes.set(key, prev);
    }
  }

  private getSelectedBlockId(): BlockId {
    return this.hotbarBlocks[this.selectedSlot]?.id ?? BlockId.GRASS;
  }

  private refreshHeldBlockMesh(): void {
    const geo = new THREE.BoxGeometry(0.26, 0.26, 0.26);
    applyBlockUvsToBox(geo, this.getSelectedBlockId(), this.atlas);
    this.heldBlockMesh.geometry.dispose();
    this.heldBlockMesh.geometry = geo;
    const def = getBlockDef(this.getSelectedBlockId());
    this.heldBlockMat.opacity = def.transparent ? 0.85 : 1.0;
  }

  public start(): void {
    this.audio.unlock();
    this.setGameState('playing');
    this.requestPointerLock();
  }

  public resume(): void {
    this.audio.unlock();
    this.setGameState('playing');
    this.requestPointerLock();
  }

  public pause(): void {
    if (this.gameState === 'paused') return;
    this.saveWorld(false);
    this.setGameState('paused');
    this.exitPointerLock();
  }

  public returnToTitle(): void {
    this.saveWorld(false);
    this.exitPointerLock();
    this.setGameState('title');
  }

  public generateNewWorld(): void {
    this.persistence.clear();
    this.dirtySave = false;
    this.initWorld(generateRandomSeed());
    this.emitHud();
  }

  public saveWorld(showNotice = true): void {
    const data = this.world.serialize(
      {
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        flying: this.player.flying,
      },
      this.selectedSlot,
    );
    this.persistence.save(data);
    this.dirtySave = false;
    if (showNotice) {
      this.saveNoticeAt = Date.now();
      this.emitHud();
    }
  }

  public selectSlot(index: number): void {
    const wrapped = ((index % this.hotbarBlocks.length) + this.hotbarBlocks.length) % this.hotbarBlocks.length;
    if (wrapped === this.selectedSlot) return;
    this.selectedSlot = wrapped;
    this.refreshHeldBlockMesh();
    this.dirtySave = true;
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.muted = !this.audio.muted;
    this.emitHud();
  }

  public respawnAtSurface(emit = true): void {
    const spawnX = 0.5;
    const spawnZ = 6.5;
    const groundY = this.world.getTopSolidY(spawnX, spawnZ);
    this.player = createPlayerState(spawnX, groundY + 1.05, spawnZ, 0.04, -0.14);
    this.player.grounded = true;
    if (emit) this.emitHud();
  }

  private setGameState(next: GameState): void {
    this.gameState = next;
    document.body.dataset.state = next;
    this.keys.clear();
    this.jumpQueued = false;
    this.lastSpaceTapMs = 0;
    this.draggingLook = false;
    this.mining.reset();
    this.crackOverlay.hide();
    this.heldBlockGroup.visible = next === 'playing';
    if (next !== 'playing') {
      this.highlightBox.visible = false;
    }
    this.emitHud();
  }

  private requestPointerLock(): void {
    try {
      const el = this.renderer.domElement;
      if (document.pointerLockElement !== el && typeof el.requestPointerLock === 'function') {
        const res = el.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
    } catch {
      // Safe fallback when pointer lock is unavailable in iframe/headless environments
    }
  }

  private exitPointerLock(): void {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  }

  private triggerSwing(): void {
    this.isSwinging = true;
    this.swingProgress = 0;
  }

  private breakTargetedBlock(): void {
    if (!this.currentHit) return;
    const { blockX, blockY, blockZ } = this.currentHit;
    this.completeBreakBlock(blockX, blockY, blockZ);
  }

  private completeBreakBlock(x: number, y: number, z: number): void {
    const blockId = this.world.getBlock(x, y, z);
    const def = getBlockDef(blockId);
    if (!def.breakable) return;
    const ok = this.world.setBlock(x, y, z, BlockId.AIR, 'player');
    if (ok) {
      this.crackOverlay.hide();
      this.triggerSwing();
      this.rebuildDirtyChunks(8);
      this.updateRaycast();
      this.emitHud();
    }
  }

  private placeBlockAtTarget(): void {
    if (!this.currentHit) return;
    const { adjacentX, adjacentY, adjacentZ } = this.currentHit;
    const blockId = this.getSelectedBlockId();
    if (!getBlockDef(blockId).placeable) return;
    if (wouldBlockIntersectPlayer(adjacentX, adjacentY, adjacentZ, this.player)) return;
    if (this.world.getBlock(adjacentX, adjacentY, adjacentZ) !== BlockId.AIR) return;

    const ok = this.world.setBlock(adjacentX, adjacentY, adjacentZ, blockId, 'player');
    if (ok) {
      this.triggerSwing();
      this.rebuildDirtyChunks(8);
      this.updateRaycast();
      this.emitHud();
    }
  }

  private updateRaycast(): void {
    if (this.gameState !== 'playing') {
      this.currentHit = null;
      this.highlightBox.visible = false;
      return;
    }

    this.camera.getWorldDirection(_forward);
    const hit = raycastVoxels(
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      _forward.x,
      _forward.y,
      _forward.z,
      REACH_DISTANCE,
      (x, y, z) => this.world.getBlock(x, y, z),
    );
    this.currentHit = hit;

    if (hit) {
      this.highlightBox.position.set(hit.blockX + 0.5, hit.blockY + 0.5, hit.blockZ + 0.5);
      this.highlightBox.visible = true;
    } else {
      this.highlightBox.visible = false;
    }
  }

  private updateCamera(dt: number): void {
    if (this.gameState === 'title') {
      this.titleTime += dt;
      const angle = this.titleTime * 0.12 + 0.25;
      const radius = 26;
      const cx = Math.sin(angle) * radius;
      const cz = -10 + Math.cos(angle) * radius;
      const groundAtCam = this.world.getSurfaceHeight(cx, cz);
      const cy = Math.max(28, groundAtCam + 12 + Math.sin(this.titleTime * 0.28) * 1.4);
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(2, 18, -14);
      return;
    }

    // Subtle distance-synced head bob while walking
    const speed = Math.hypot(this.player.vx, this.player.vz);
    const bobAmount = this.player.grounded && !this.player.flying ? Math.min(1, speed / 4.6) : 0;
    const bobY = Math.sin(this.player.walkDistance * 2.15) * 0.045 * bobAmount;
    const bobX = Math.cos(this.player.walkDistance * 1.075) * 0.025 * bobAmount;

    this.camera.position.set(
      this.player.x + bobX,
      this.player.y + PLAYER_EYE_HEIGHT + bobY,
      this.player.z,
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.player.yaw;
    this.camera.rotation.x = this.player.pitch;
    this.camera.rotation.z = 0;

    // Held block bob & break/place swing animation
    let swingRotX = 0;
    let swingRotZ = 0;
    let swingPosZ = 0;
    if (this.isSwinging) {
      this.swingProgress += dt * 5.6;
      if (this.swingProgress >= 1) {
        this.isSwinging = false;
        this.swingProgress = 0;
      } else {
        const s = Math.sin(this.swingProgress * Math.PI);
        swingRotX = -s * 0.72;
        swingRotZ = s * 0.34;
        swingPosZ = -s * 0.14;
      }
    }

    this.heldBlockGroup.position.set(
      0.49 + bobX * 0.7,
      -0.37 + Math.abs(bobY) * 0.65,
      -0.66 + swingPosZ,
    );
    this.heldBlockGroup.rotation.set(0.24 + swingRotX, -0.58, 0.08 + swingRotZ);

    // Keep sky & sun centered on player camera so soaring above clouds never clips sky dome
    this.skyMesh.position.copy(this.camera.position);
    this.sunMesh.position.set(
      this.camera.position.x + 65,
      this.camera.position.y + 78,
      this.camera.position.z - 86,
    );

    // Smoothly expand fog when flying high above the hills so terrain stays readable below
    const altitudeBoost = Math.max(0, this.player.y - 34) * 1.45;
    this.fog.near = 36 + altitudeBoost * 0.45;
    this.fog.far = 92 + altitudeBoost * 1.35;

    // Subtle dynamic FOV kick when flying fast with Ctrl
    const isFastFly = this.player.flying && speed > 12;
    const targetFov = isFastFly ? 78 : this.player.flying ? 74 : 72;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      const fovBlend = dt > 0 ? 1 - Math.exp(-8 * dt) : 1;
      this.camera.fov += (targetFov - this.camera.fov) * fovBlend;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateClouds(dt: number): void {
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.x += c.speed * dt;
      if (c.x > 85) c.x = -85;
      _dummy.position.set(c.x, c.y, c.z);
      _dummy.scale.set(c.sx, c.sy, c.sz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.updateMatrix();
      this.cloudsMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.cloudsMesh.instanceMatrix.needsUpdate = true;
  }

  private handleResize(): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, rect.width || window.innerWidth);
    const h = Math.max(1, rect.height || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate({
      gameState: this.gameState,
      playerX: this.player.x,
      playerY: this.player.y,
      playerZ: this.player.z,
      selectedSlot: this.selectedSlot,
      selectedBlockId: this.getSelectedBlockId(),
      flying: this.player.flying,
      muted: this.audio.muted,
      pointerLocked: this.pointerLocked,
      seed: this.world.seed,
      modifiedCount: this.world.getModifiedCount(),
      targetedBlockId: this.currentHit ? this.currentHit.blockId : null,
      loadedChunks: this.world.chunks.size,
      saveNoticeAt: this.saveNoticeAt,
    });
  }

  // ---- Event Listeners ----

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    // Prevent scrolling on Space & arrows during gameplay
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      if (this.gameState !== 'paused') {
        e.preventDefault();
      }
    }

    if (this.gameState === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.start();
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.gameState === 'playing') {
        this.pause();
      } else if (this.gameState === 'paused') {
        this.resume();
      }
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (this.gameState !== 'playing') return;

    // Hotbar number keys 1..9
    if (code.startsWith('Digit')) {
      const n = Number(code.slice(5));
      if (n >= 1 && n <= this.hotbarBlocks.length) {
        this.selectSlot(n - 1);
      }
      return;
    }

    if (code === 'KeyF' && !e.repeat) {
      togglePlayerFlight(this.player);
      this.emitHud();
      return;
    }

    if (code === 'KeyR' && !e.repeat) {
      this.respawnAtSurface(true);
      return;
    }

    if (code === 'KeyX' && !e.repeat) {
      this.audio.unlock();
      this.breakTargetedBlock();
      return;
    }

    if ((code === 'KeyC' || code === 'KeyE') && !e.repeat) {
      this.audio.unlock();
      this.placeBlockAtTarget();
      return;
    }

    if (code === 'Space' && !e.repeat) {
      const nowMs = performance.now();
      if (isDoubleSpaceTap(this.lastSpaceTapMs, nowMs)) {
        togglePlayerFlight(this.player);
        this.lastSpaceTapMs = 0;
        this.jumpQueued = false;
        this.emitHud();
      } else {
        this.lastSpaceTapMs = nowMs;
        this.jumpQueued = true;
      }
    }

    this.keys.add(code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.gameState !== 'playing') return;

    if (this.pointerLocked) {
      const sens = 0.0022;
      this.player.yaw -= e.movementX * sens;
      this.player.pitch = Math.max(
        -Math.PI / 2 + 0.02,
        Math.min(Math.PI / 2 - 0.02, this.player.pitch - e.movementY * sens),
      );
    } else if (this.draggingLook) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
      const sens = 0.0042;
      this.player.yaw -= dx * sens;
      this.player.pitch = Math.max(
        -Math.PI / 2 + 0.02,
        Math.min(Math.PI / 2 - 0.02, this.player.pitch - dy * sens),
      );
    }
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (this.gameState !== 'playing') return;
    if (e.target !== this.renderer.domElement) return;

    this.audio.unlock();

    if (this.pointerLocked) {
      if (e.button === 0) {
        this.breakTargetedBlock();
      } else if (e.button === 2) {
        this.placeBlockAtTarget();
      } else if (e.button === 1 && this.currentHit) {
        // Middle click pick-block
        const idx = this.hotbarBlocks.findIndex((b) => b.id === this.currentHit!.blockId);
        if (idx >= 0) this.selectSlot(idx);
      }
      return;
    }

    // Fallback when PointerLock is not active: click to break, drag to look
    if (e.button === 0) {
      this.draggingLook = true;
      this.dragMoved = false;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    } else if (e.button === 2) {
      this.placeBlockAtTarget();
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (this.gameState !== 'playing') return;
    if (e.target !== this.renderer.domElement && !this.draggingLook) return;

    if (!this.pointerLocked && this.draggingLook && e.button === 0) {
      const wasClick = !this.dragMoved;
      this.draggingLook = false;
      if (wasClick) {
        this.breakTargetedBlock();
        this.requestPointerLock();
      }
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (this.gameState !== 'playing') return;
    if (e.deltaY === 0) return;
    const step = e.deltaY > 0 ? 1 : -1;
    this.selectSlot(this.selectedSlot + step);
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    if (this.gameState === 'playing' || e.target === this.renderer.domElement) {
      e.preventDefault();
    }
  };

  private readonly onPointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    this.pointerLocked = locked;
    if (locked) {
      this.wasPointerLocked = true;
    } else if (this.wasPointerLocked && this.gameState === 'playing') {
      this.wasPointerLocked = false;
      this.pause();
      return;
    }
    this.emitHud();
  };

  private readonly onWindowBlur = (): void => {
    this.keys.clear();
    this.jumpQueued = false;
    this.draggingLook = false;
    this.mining.reset();
    this.crackOverlay.hide();
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.keys.clear();
      this.jumpQueued = false;
      this.draggingLook = false;
      this.mining.reset();
      this.crackOverlay.hide();
      if (this.dirtySave) this.saveWorld(false);
    }
  };

  private readonly onBeforeUnload = (): void => {
    if (this.dirtySave || this.world.getModifiedCount() > 0) {
      this.saveWorld(false);
    }
  };

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost?.();
  };

  private bindEvents(): void {
    const canvas = this.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    document.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
  }

  private unbindEvents(): void {
    const canvas = this.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    document.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    canvas.removeEventListener('webglcontextlost', this.onContextLost);
  }

  // ---- Render Loop (Software WebGL Safe) ----

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;

      const now = performance.now();
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      if (this.gameState === 'playing') {
        // Keyboard camera turn fallback (arrow keys)
        const turnSpeed = 2.0;
        if (this.keys.has('ArrowLeft')) this.player.yaw += turnSpeed * dt;
        if (this.keys.has('ArrowRight')) this.player.yaw -= turnSpeed * dt;
        if (this.keys.has('ArrowUp')) {
          this.player.pitch = Math.min(Math.PI / 2 - 0.02, this.player.pitch + turnSpeed * 0.75 * dt);
        }
        if (this.keys.has('ArrowDown')) {
          this.player.pitch = Math.max(-Math.PI / 2 + 0.02, this.player.pitch - turnSpeed * 0.75 * dt);
        }

        const isFlying = this.player.flying;
        const stepRes = stepPlayerPhysics(
          this.player,
          {
            forward: this.keys.has('KeyW'),
            backward: this.keys.has('KeyS'),
            left: this.keys.has('KeyA'),
            right: this.keys.has('KeyD'),
            sprint: isFlying
              ? this.keys.has('ControlLeft') || this.keys.has('ControlRight')
              : this.keys.has('ShiftLeft') ||
                this.keys.has('ShiftRight') ||
                this.keys.has('ControlLeft'),
            jumpHeld: this.keys.has('Space'),
            jumpJustPressed: this.jumpQueued,
            descendHeld:
              this.keys.has('ShiftLeft') ||
              this.keys.has('ShiftRight'),
          },
          dt,
          (x, y, z) => this.world.getBlock(x, y, z),
        );
        this.jumpQueued = false;

        if (stepRes.stepped) {
          this.audio.playStep(getBlockDef(stepRes.groundBlockId).soundMaterial);
        }
        if (stepRes.landedImpact > 0) {
          this.audio.playLand(stepRes.landedImpact);
        }
        if (this.player.y < -10) {
          this.respawnAtSurface(false);
        }

        // Stream chunks as player explores
        this.streamTimer += dt;
        if (this.streamTimer >= 0.35) {
          this.streamTimer = 0;
          this.world.streamAround(
            this.player.x,
            this.player.z,
            DEFAULT_WORLD_RADIUS,
            UNLOAD_CHUNK_RADIUS,
            2,
          );
        }
        this.rebuildDirtyChunks(3);

        // Auto-save deltas cleanly every 5s when dirty
        if (this.dirtySave) {
          this.saveTimer += dt;
          if (this.saveTimer >= 5) {
            this.saveTimer = 0;
            this.saveWorld(false);
          }
        }
      }

      this.updateCamera(dt);
      this.updateRaycast();
      this.updateClouds(dt);
      this.shatterPool.update(dt, (x, y, z) => this.world.getBlock(x, y, z));

      // Throttled HUD updates (~8Hz)
      this.hudEmitTimer += dt;
      if (this.hudEmitTimer >= 0.12 && this.gameState === 'playing') {
        this.hudEmitTimer = 0;
        this.emitHud();
      }

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.unbindEvents();
    this.resizeObserver.disconnect();
    this.exitPointerLock();

    for (const rec of this.chunkMeshes.values()) {
      this.disposeChunkRecord(rec);
    }
    this.chunkMeshes.clear();

    this.atlas.dispose();
    this.opaqueMat.dispose();
    this.transparentMat.dispose();
    this.heldBlockMat.dispose();
    this.heldBlockMesh.geometry.dispose();
    this.highlightBox.geometry.dispose();
    (this.highlightBox.material as THREE.Material).dispose();
    this.cloudsMesh.geometry.dispose();
    (this.cloudsMesh.material as THREE.Material).dispose();
    this.crackOverlay.dispose();
    this.shatterPool.dispose();
    this.audio.dispose();

    // Ensure unused chunk keys check stays clean
    void parseChunkKey;

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
