import { Play, RefreshCw } from 'lucide-react';

interface TitleScreenProps {
  seed: number;
  hasSavedEdits: boolean;
  onStart: () => void;
  onNewWorld: () => void;
}

export function TitleScreen({ seed, hasSavedEdits, onStart, onNewWorld }: TitleScreenProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10">
      {/* Upper sky negative-space band framing floating emblem & CTA */}
      <div className="flex flex-col items-center pt-4 sm:pt-8">
        <div className="pointer-events-auto flex flex-col items-center gap-4">
          {/* Bespoke inline SVG voxel emblem & Russian title lockup */}
          <div className="flex flex-col items-center gap-2">
            <svg
              width="64"
              height="64"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="drop-shadow-[0_6px_12px_rgba(0,0,0,0.3)]"
            >
              {/* Top grass diamond */}
              <polygon points="32,6 56,19 32,32 8,19" fill="#5fb438" stroke="#1b2616" strokeWidth="2.5" strokeLinejoin="round" />
              <polygon points="32,10 49,19 32,28 15,19" fill="#77cb4d" opacity="0.55" />
              {/* Left dirt face */}
              <polygon points="8,19 32,32 32,57 8,44" fill="#8b5a34" stroke="#1b2616" strokeWidth="2.5" strokeLinejoin="round" />
              {/* Left grass overhang */}
              <polygon points="8,19 32,32 32,39 24,35 19,38 14,31 8,28" fill="#50992d" stroke="#1b2616" strokeWidth="1.5" strokeLinejoin="round" />
              {/* Right dirt face (shaded) */}
              <polygon points="56,19 32,32 32,57 56,44" fill="#6b4426" stroke="#1b2616" strokeWidth="2.5" strokeLinejoin="round" />
              {/* Right grass overhang */}
              <polygon points="56,19 32,32 32,39 39,36 44,38 50,31 56,28" fill="#417d24" stroke="#1b2616" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>

            <h1
              className="text-5xl sm:text-6xl font-extrabold tracking-tight text-stone-50 leading-none select-none"
              style={{
                textShadow: '0 4px 0 rgba(22, 20, 18, 0.78), 0 10px 26px rgba(0, 0, 0, 0.4)',
              }}
            >
              Кубомир
            </h1>
            <p className="text-sm font-semibold text-stone-50 hud-text-shadow">
              Воксельный мир · зерно{' '}
              <span className="font-mono-tabular">{seed}</span>
            </p>
          </div>

          {/* Primary actions (<= 2 clean buttons) */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              data-start="true"
              onClick={(e) => {
                e.currentTarget.blur();
                onStart();
              }}
              className="voxel-btn flex items-center gap-2.5 px-8 py-3.5 rounded-lg bg-[#5b940c] hover:bg-[#67a70e] text-white font-bold text-base tracking-wide cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-300"
            >
              <Play className="w-5 h-5 fill-current" aria-hidden="true" />
              <span>{hasSavedEdits ? 'Продолжить мир' : 'Играть'}</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onNewWorld();
              }}
              className="voxel-btn flex items-center gap-2 px-5 py-3.5 rounded-lg text-stone-100 font-semibold text-sm cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-300"
              style={{ backgroundColor: 'rgba(32, 29, 25, 0.88)' }}
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Новый мир</span>
            </button>
          </div>
        </div>
      </div>

      {/* Single flat borderless inline control hint strip */}
      <div className="flex justify-center pb-1">
        <p className="text-xs sm:text-sm font-semibold text-stone-50 hud-text-shadow text-center tracking-wide">
          WASD Ходьба · Пробел Прыжок · 2×Пробел Полёт · ЛКМ Ломать · ПКМ Ставить · Esc Пауза
        </p>
      </div>
    </div>
  );
}
