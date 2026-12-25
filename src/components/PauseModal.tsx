import { Home, Play, RefreshCw, RotateCcw, Save } from 'lucide-react';
import { HudSnapshot } from '../engine/core/types';

interface PauseModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onSave: () => void;
  onRespawn: () => void;
  onNewWorld: () => void;
  onTitle: () => void;
}

export function PauseModal({
  hud,
  onResume,
  onSave,
  onRespawn,
  onNewWorld,
  onTitle,
}: PauseModalProps) {
  const savedRecently = hud.saveNoticeAt > 0 && Date.now() - hud.saveNoticeAt < 2200;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(14, 13, 12, 0.56)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-title"
        className="w-full max-w-md rounded-2xl border p-6 sm:p-7 text-stone-100 shadow-2xl"
        style={{
          backgroundColor: 'var(--hud-surface-strong)',
          borderColor: 'var(--hud-border)',
        }}
      >
        <div className="flex items-baseline justify-between gap-4 pb-4 border-b border-stone-700/70">
          <h2 id="pause-title" className="text-2xl font-bold tracking-tight text-stone-50">
            Пауза
          </h2>
          <span className="text-xs font-mono-tabular text-stone-400">
            зерно {hud.seed}
          </span>
        </div>

        {/* Compact tabular world stats */}
        <div className="grid grid-cols-3 gap-2.5 my-5">
          <div className="rounded-lg bg-stone-900/80 border border-stone-700/60 px-3 py-2.5 text-center">
            <div className="text-lg font-bold font-mono-tabular text-stone-50">
              {hud.modifiedCount}
            </div>
            <div className="text-[11px] text-stone-400">Блоков изм.</div>
          </div>
          <div className="rounded-lg bg-stone-900/80 border border-stone-700/60 px-3 py-2.5 text-center">
            <div className="text-lg font-bold font-mono-tabular text-stone-50">
              {Math.floor(hud.playerY)}
            </div>
            <div className="text-[11px] text-stone-400">Высота Y</div>
          </div>
          <div className="rounded-lg bg-stone-900/80 border border-stone-700/60 px-3 py-2.5 text-center">
            <div className="text-lg font-bold font-mono-tabular text-stone-50">
              {hud.loadedChunks}
            </div>
            <div className="text-[11px] text-stone-400">Чанков</div>
          </div>
        </div>

        {/* Primary & secondary actions */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="voxel-btn w-full flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-[#5b940c] hover:bg-[#67a70e] text-white font-bold text-sm cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            <span>Продолжить</span>
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onSave}
              className={`voxel-btn flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-stone-100 font-semibold text-sm cursor-pointer ${
                savedRecently ? 'bg-[#5b940c]' : 'bg-stone-700 hover:bg-stone-600'
              }`}
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{savedRecently ? 'Сохранено' : 'Сохранить'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onRespawn();
                onResume();
              }}
              className="voxel-btn flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-stone-700 hover:bg-stone-600 text-stone-100 font-semibold text-sm cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>На старт</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                onNewWorld();
                onResume();
              }}
              className="voxel-btn flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 font-medium text-sm cursor-pointer border border-stone-700/70"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Новый мир</span>
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="voxel-btn flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 font-medium text-sm cursor-pointer border border-stone-700/70"
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              <span>В меню</span>
            </button>
          </div>
        </div>

        {/* Compact Russian controls legend inside pause menu */}
        <div className="mt-5 pt-4 border-t border-stone-700/70 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-stone-300">
          <div>
            <span className="font-mono-tabular text-stone-100">WASD</span> — движение
          </div>
          <div>
            <span className="font-mono-tabular text-stone-100">ЛКМ / X</span> — ломать блок
          </div>
          <div>
            <span className="font-mono-tabular text-stone-100">Пробел</span> — прыжок / вверх
          </div>
          <div>
            <span className="font-mono-tabular text-stone-100">ПКМ / C</span> — ставить блок
          </div>
          <div>
            <span className="font-mono-tabular text-stone-100">Shift / Ctrl</span> — вниз / ускорение
          </div>
          <div>
            <span className="font-mono-tabular text-stone-100">1–9 / колесо</span> — выбор блока
          </div>
          <div>
            <span className="font-mono-tabular text-stone-100">2×Пробел / F</span> — полёт
          </div>
          <div>
            <span className="font-mono-tabular text-stone-100">M</span> — звук вкл/выкл
          </div>
        </div>
      </div>
    </div>
  );
}
