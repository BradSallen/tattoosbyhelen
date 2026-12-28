import { BODY_MAP_PINS } from '../data/bodyMap';
import type { ClientTattoo } from '../types';

interface BodyPlacementMapProps {
  tattoos: ClientTattoo[];
  selectedPlacement: string | null;
  onSelectPlacement: (placement: string | null) => void;
  onQuickLogPlacement?: (placement: string) => void;
}

function Silhouette({
  view,
  counts,
  selectedPlacement,
  onSelectPlacement,
  onQuickLogPlacement,
}: {
  view: 'front' | 'back';
  counts: Record<string, number>;
  selectedPlacement: string | null;
  onSelectPlacement: (placement: string | null) => void;
  onQuickLogPlacement?: (placement: string) => void;
}) {
  const pins = BODY_MAP_PINS.filter((p) => p.view === view);

  return (
    <div className="silhouette-col">
      <div className="eyebrow silhouette-label">{view === 'front' ? 'Front' : 'Back'}</div>
      <svg viewBox="0 0 180 392" className="silhouette-svg" role="img" aria-label={`${view} placement map`}>
        <defs>
          <linearGradient id={`silGrad-${view}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FAF5EF" />
            <stop offset="55%" stopColor="#F1E9E1" />
            <stop offset="100%" stopColor="#EAE0D7" />
          </linearGradient>
        </defs>
        {/* Graceful minimal atelier silhouette matching our 3D studio figure */}
        <g fill={`url(#silGrad-${view})`} stroke="#C0B2A5" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
          {/* Sleek topknot updo */}
          <ellipse cx="90" cy="14" rx="10" ry="8.5" fill="#EDE4DC" />
          {/* Head */}
          <ellipse cx="90" cy="40" rx="16.5" ry="21.5" />
          {/* Neck */}
          <path d="M84 61 L83 77 Q90 80 97 77 L96 61" fill={`url(#silGrad-${view})`} />
          {/* Torso, relaxed arms & legs */}
          <path d="M83 77 C65 79 51 86 45 102 L34 166 L30 207 C30 215 39 216 41 207 L49 167 L58 122 L63 125 L62 154 C60 172 54 188 57 212 L63 292 L65 358 L57 371 C57 376 74 376 76 370 L78 302 L86 226 L94 226 L102 302 L104 370 C106 376 123 376 123 371 L115 358 L117 292 L123 212 C126 188 120 172 118 154 L117 125 L122 122 L131 167 L139 207 C141 216 150 215 150 207 L146 166 L135 102 C129 86 115 79 97 77 Z" />
        </g>

        {/* Subtle activewear studio cue lines */}
        <g fill="none" stroke="#D5C8BC" strokeWidth="0.85" strokeDasharray={view === 'back' ? '2 3' : undefined}>
          {view === 'back' ? (
            <>
              <path d="M68 82 L68 128 Q90 132 112 128 L112 82" strokeDasharray="none" opacity="0.65" />
              <path d="M90 86 L90 198" opacity="0.7" />
            </>
          ) : (
            <>
              <path d="M69 89 Q90 96 111 89" opacity="0.75" />
              <path d="M65 134 Q90 138 115 134" opacity="0.55" />
              <path d="M58 172 Q90 177 122 172" opacity="0.45" />
            </>
          )}
        </g>

        {pins.map((pin) => {
          const count = counts[pin.placement] || 0;
          const isSelected = selectedPlacement === pin.placement;

          if (count === 0 && !isSelected) {
            return (
              <g
                key={pin.placement}
                role="button"
                tabIndex={0}
                aria-label={`Log a tattoo on ${pin.label}`}
                style={{ cursor: onQuickLogPlacement ? 'pointer' : 'default', outline: 'none' }}
                onClick={() => onQuickLogPlacement?.(pin.placement)}
                onKeyDown={(e) => {
                  if (onQuickLogPlacement && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onQuickLogPlacement(pin.placement);
                  }
                }}
              >
                <circle cx={pin.cx} cy={pin.cy} r="9" fill="transparent" />
                <circle
                  cx={pin.cx}
                  cy={pin.cy}
                  r="3.4"
                  fill="#FFFDFA"
                  stroke="#C9B9AC"
                  strokeWidth="1"
                  opacity="0.85"
                />
                <title>
                  {pin.label} — tap to log a piece
                </title>
              </g>
            );
          }

          return (
            <g
              key={pin.placement}
              role="button"
              tabIndex={0}
              aria-label={`${pin.label}: ${count} ${count === 1 ? 'tattoo' : 'tattoos'}`}
              style={{ cursor: 'pointer', outline: 'none' }}
              onClick={() => onSelectPlacement(isSelected ? null : pin.placement)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectPlacement(isSelected ? null : pin.placement);
                }
              }}
            >
              <circle
                cx={pin.cx}
                cy={pin.cy}
                r={isSelected ? 15 : 11.5}
                fill={isSelected ? 'rgba(133, 110, 103, 0.25)' : 'rgba(166, 143, 136, 0.18)'}
              />
              <circle
                cx={pin.cx}
                cy={pin.cy}
                r="7.8"
                fill={isSelected ? '#856E67' : '#A68F88'}
                stroke="#FAF8F5"
                strokeWidth="1.5"
              />
              <text
                x={pin.cx}
                y={pin.cy + 3.1}
                textAnchor="middle"
                fontSize="8.5"
                fill="#FFFDFA"
                fontFamily="Jost, sans-serif"
                fontWeight="500"
              >
                {count}
              </text>
              <title>
                {pin.label}: {count} {count === 1 ? 'tattoo' : 'tattoos'}
              </title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function BodyPlacementMap({
  tattoos,
  selectedPlacement,
  onSelectPlacement,
  onQuickLogPlacement,
}: BodyPlacementMapProps) {
  const counts: Record<string, number> = {};
  for (const t of tattoos) {
    counts[t.placement] = (counts[t.placement] || 0) + 1;
  }
  const zonesCount = Object.keys(counts).length;

  return (
    <div>
      <div className="body-map-wrap">
        <Silhouette
          view="front"
          counts={counts}
          selectedPlacement={selectedPlacement}
          onSelectPlacement={onSelectPlacement}
          onQuickLogPlacement={onQuickLogPlacement}
        />
        <Silhouette
          view="back"
          counts={counts}
          selectedPlacement={selectedPlacement}
          onSelectPlacement={onSelectPlacement}
          onQuickLogPlacement={onQuickLogPlacement}
        />
      </div>

      <div className="silhouette-footer">
        <div className="silhouette-legend">
          <span>
            <i className="legend-dot filled" /> {zonesCount} {zonesCount === 1 ? 'zone' : 'zones'} inked
          </span>
          <span>
            <i className="legend-dot empty" /> Empty dot = tap to add
          </span>
        </div>
        {selectedPlacement ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onSelectPlacement(null)}
          >
            Show all placements
          </button>
        ) : (
          <p className="tiny-muted" style={{ margin: '4px 0 0', fontSize: '0.76rem' }}>
            Tap a numbered pin to filter · tap an open dot to log a piece
          </p>
        )}
      </div>
    </div>
  );
}
