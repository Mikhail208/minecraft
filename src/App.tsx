/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { PauseModal } from './components/PauseModal';
import { TitleScreen } from './components/TitleScreen';
import { BlockId, HudSnapshot } from './engine/core/types';
import { VoxelEngine } from './engine/render/VoxelEngine';

const INITIAL_HUD: HudSnapshot = {
  gameState: 'title',
  playerX: 0,
  playerY: 18,
  playerZ: 6,
  selectedSlot: 0,
  selectedBlockId: BlockId.GRASS,
  flying: false,
  muted: false,
  pointerLocked: false,
  seed: 428615,
  modifiedCount: 0,
  targetedBlockId: null,
  loadedChunks: 49,
  saveNoticeAt: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<VoxelEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [icons, setIcons] = useState<Record<number, string>>({});
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new VoxelEngine(container, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onIconsReady: (nextIcons) => setIcons(nextIcons),
      onContextLost: () => setContextLost(true),
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#8cc4f0]">
      {/* Dedicated isolated WebGL canvas container (never torn down by HUD updates) */}
      <div
        ref={mountRef}
        data-testid="voxel-canvas-mount"
        className="w-full h-full"
      />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/85 p-6 text-center">
          <div className="max-w-sm rounded-xl border border-stone-700 bg-stone-900 p-6">
            <h2 className="text-lg font-bold text-stone-100">Контекст 3D потерян</h2>
            <p className="mt-2 text-sm text-stone-300">
              Перезагрузите страницу, чтобы восстановить отображение мира.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-[#65a30d] px-5 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              Перезагрузить
            </button>
          </div>
        </div>
      )}

      {hud.gameState === 'title' && (
        <TitleScreen
          seed={hud.seed}
          hasSavedEdits={hud.modifiedCount > 0}
          onStart={() => engineRef.current?.start()}
          onNewWorld={() => engineRef.current?.generateNewWorld()}
        />
      )}

      {hud.gameState === 'playing' && (
        <GameHud
          hud={hud}
          icons={icons}
          onSelectSlot={(idx) => engineRef.current?.selectSlot(idx)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPause={() => engineRef.current?.pause()}
          onSave={() => engineRef.current?.saveWorld(true)}
        />
      )}

      {hud.gameState === 'paused' && (
        <PauseModal
          hud={hud}
          onResume={() => engineRef.current?.resume()}
          onSave={() => engineRef.current?.saveWorld(true)}
          onRespawn={() => engineRef.current?.respawnAtSurface(true)}
          onNewWorld={() => engineRef.current?.generateNewWorld()}
          onTitle={() => engineRef.current?.returnToTitle()}
        />
      )}
    </main>
  );
}
