import { Pause, Save, Volume2, VolumeX } from 'lucide-react';
import { HudSnapshot } from '../engine/core/types';
import { getBlockDef, getHotbarBlocks } from '../engine/world/blockRegistry';

interface GameHudProps {
  hud: HudSnapshot;
  icons: Record<number, string>;
  onSelectSlot: (idx: number) => void;
  onToggleMute: () => void;
  onPause: () => void;
  onSave: () => void;
}

const HOTBAR_BLOCKS = getHotbarBlocks();

export function GameHud({
  hud,
  icons,
  onSelectSlot,
  onToggleMute,
  onPause,
  onSave,
}: GameHudProps) {
  const activeDef = getBlockDef(hud.selectedBlockId);
  const savedRecently = hud.saveNoticeAt > 0 && Date.now() - hud.saveNoticeAt < 2200;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between">
      {/* Top perimeter bar (minimal corners, wide clear center) */}
      <div className="flex items-start justify-between p-4 gap-4">
        {/* Top-left compact coordinates readout */}
        <div
          className="px-3 py-2 rounded-lg border text-xs text-stone-100 leading-tight"
          style={{
            backgroundColor: 'var(--hud-surface)',
            borderColor: 'var(--hud-border)',
          }}
        >
          <div className="font-mono-tabular font-semibold tracking-tight text-stone-50">
            X {Math.floor(hud.playerX)} · Y {Math.floor(hud.playerY)} · Z {Math.floor(hud.playerZ)}
          </div>
          <div className="text-[11px] text-stone-300 mt-0.5 flex items-center gap-1.5">
            <span className={hud.flying ? 'text-amber-300 font-semibold' : undefined}>
              {hud.flying ? 'Полёт · Пробел↑ Shift↓' : 'Ходьба · 2×Пробел полёт'}
            </span>
            {hud.modifiedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">изм. {hud.modifiedCount}</span>
              </>
            )}
          </div>
        </div>

        {/* Center subtle non-blocking hint when pointer isn't locked */}
        {!hud.pointerLocked && (
          <div
            className="hidden md:flex items-center px-3.5 py-1.5 rounded-lg text-xs font-medium text-stone-100 hud-text-shadow"
            style={{ backgroundColor: 'rgba(20, 18, 16, 0.56)' }}
          >
            Кликните по экрану для обзора мышью · X ломать · C ставить
          </div>
        )}

        {/* Top-right compact square utility icon buttons */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Сохранить мир"
            title="Сохранить мир"
            onClick={(e) => {
              e.currentTarget.blur();
              onSave();
            }}
            className="w-10 h-10 flex items-center justify-center rounded-lg border text-stone-100 hover:bg-stone-700/80 transition-colors cursor-pointer"
            style={{
              backgroundColor: savedRecently ? 'rgba(101, 163, 13, 0.9)' : 'var(--hud-surface)',
              borderColor: 'var(--hud-border)',
            }}
          >
            <Save className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={hud.muted ? 'Включить звук' : 'Выключить звук'}
            title={hud.muted ? 'Включить звук [M]' : 'Выключить звук [M]'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-10 h-10 flex items-center justify-center rounded-lg border text-stone-100 hover:bg-stone-700/80 transition-colors cursor-pointer"
            style={{
              backgroundColor: 'var(--hud-surface)',
              borderColor: 'var(--hud-border)',
            }}
          >
            {hud.muted ? (
              <VolumeX className="w-4 h-4 text-amber-300" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Пауза"
            title="Пауза [Esc / P]"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-10 h-10 flex items-center justify-center rounded-lg border text-stone-100 hover:bg-stone-700/80 transition-colors cursor-pointer"
            style={{
              backgroundColor: 'var(--hud-surface)',
              borderColor: 'var(--hud-border)',
            }}
          >
            <Pause className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Exact viewport-center crosshair */}
      <div
        className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
        aria-hidden="true"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <rect x="11" y="4" width="2" height="16" fill="#1c1917" opacity="0.65" />
          <rect x="4" y="11" width="16" height="2" fill="#1c1917" opacity="0.65" />
          <rect x="11.25" y="5" width="1.5" height="14" fill="#fafaf9" opacity="0.95" />
          <rect x="5" y="11.25" width="14" height="1.5" fill="#fafaf9" opacity="0.95" />
        </svg>
      </div>

      {/* Bottom hotbar dock */}
      <div className="flex flex-col items-center gap-2.5 pb-4 px-2">
        <div
          className="text-xs font-semibold text-stone-50 hud-text-shadow tracking-wide"
          data-testid="selected-block-name"
        >
          {activeDef.name}
          {savedRecently && (
            <span className="ml-2 text-lime-300 font-medium">· Сохранено</span>
          )}
        </div>

        <div
          className="pointer-events-auto flex items-center gap-1 p-1.5 rounded-xl border"
          role="toolbar"
          aria-label="Панель блоков"
          style={{
            backgroundColor: 'var(--hud-surface)',
            borderColor: 'var(--hud-border)',
          }}
        >
          {HOTBAR_BLOCKS.map((block, index) => {
            const isActive = index === hud.selectedSlot;
            const iconUrl = icons[block.id];
            return (
              <button
                key={block.id}
                type="button"
                tabIndex={-1}
                aria-label={`Выбрать блок ${block.name}, клавиша ${index + 1}`}
                aria-pressed={isActive}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectSlot(index);
                }}
                className={`relative w-11 h-11 sm:w-12 sm:h-12 flex items-center justify-center rounded-lg cursor-pointer transition-transform ${
                  isActive
                    ? 'voxel-slot-active bg-stone-700/85 scale-[1.06] z-10'
                    : 'bg-stone-900/65 hover:bg-stone-800/85'
                }`}
              >
                <span className="absolute top-0.5 left-1 text-[9px] font-mono-tabular font-semibold text-stone-300/90 leading-none">
                  {index + 1}
                </span>
                {iconUrl ? (
                  <img
                    src={iconUrl}
                    alt=""
                    draggable={false}
                    className="w-8 h-8 sm:w-9 sm:h-9 pointer-events-none select-none"
                    style={{ imageRendering: 'pixelated' }}
                  />
                ) : (
                  <span
                    className="w-6 h-6 rounded-sm"
                    style={{ backgroundColor: `#${block.particleColor.toString(16).padStart(6, '0')}` }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
