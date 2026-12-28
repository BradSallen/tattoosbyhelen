import { SEASONS, getSeasonConfig, type SeasonId } from '../data/seasons';

interface SeasonalBackdropProps {
  season: SeasonId;
}

export function SeasonalBackdrop({ season }: SeasonalBackdropProps) {
  const active = getSeasonConfig(season);
  return (
    <div className="seasonal-backdrop no-print" aria-hidden="true">
      {SEASONS.map((s) => (
        <img
          key={s.id}
          src={s.image}
          alt=""
          className={`seasonal-backdrop-img ${s.id === active.id ? 'is-active' : ''}`}
          loading={s.id === active.id ? 'eager' : 'lazy'}
        />
      ))}
      <div
        className="seasonal-backdrop-veil"
        style={{
          background: `radial-gradient(ellipse at 50% 48%, ${active.veilTint} 0%, rgba(250, 248, 245, 0.14) 58%, rgba(250, 248, 245, 0.02) 100%)`,
        }}
      />
    </div>
  );
}
