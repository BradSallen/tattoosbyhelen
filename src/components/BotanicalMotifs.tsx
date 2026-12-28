export function BotanicalSprig({
  className = '',
  width = 148,
}: {
  className?: string;
  width?: number;
}) {
  return (
    <div className={`sprig-divider ${className}`} aria-hidden="true">
      <svg
        width={width}
        height={Math.round(width * 0.24)}
        viewBox="0 0 180 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M12 23C42 21 76 17 110 21C136 24 155 21 168 18"
          stroke="currentColor"
          strokeWidth="1.05"
          strokeLinecap="round"
        />
        {/* Left delicate leaves */}
        <path
          d="M46 19C49 10 62 7 71 9C66 17 56 21 46 19Z"
          stroke="currentColor"
          strokeWidth="0.95"
          strokeLinejoin="round"
        />
        <path
          d="M49 20C54 27 61 34 71 36C69 27 60 22 49 20Z"
          stroke="currentColor"
          strokeWidth="0.95"
          strokeLinejoin="round"
        />
        <path d="M52 17L65 12" stroke="currentColor" strokeWidth="0.65" opacity="0.65" />
        {/* Middle leaves */}
        <path
          d="M86 19C90 11 102 8 112 10C106 18 96 22 86 19Z"
          stroke="currentColor"
          strokeWidth="0.95"
          strokeLinejoin="round"
        />
        <path
          d="M92 20C99 28 110 34 121 34C116 26 105 21 92 20Z"
          stroke="currentColor"
          strokeWidth="0.95"
          strokeLinejoin="round"
        />
        {/* Right buds & leaves */}
        <path
          d="M126 22C132 14 143 12 153 15C146 21 136 24 126 22Z"
          stroke="currentColor"
          strokeWidth="0.95"
          strokeLinejoin="round"
        />
        <path
          d="M134 22C140 28 148 31 157 30C152 24 143 21 134 22Z"
          stroke="currentColor"
          strokeWidth="0.95"
          strokeLinejoin="round"
        />
        {/* Tiny delicate buds matching Helen's graphic */}
        <circle cx="38" cy="11" r="2.2" stroke="currentColor" strokeWidth="0.9" />
        <circle cx="101" cy="36" r="2" stroke="currentColor" strokeWidth="0.9" />
        <circle cx="163" cy="12" r="1.6" stroke="currentColor" strokeWidth="0.85" />
      </svg>
    </div>
  );
}

export function BotanicalAmbientShadows() {
  return (
    <div className="botanical-ambient no-print" aria-hidden="true">
      <svg className="botanical-shadow-left" viewBox="0 0 260 440" fill="currentColor">
        <path d="M-20 20C60 110 110 190 150 320" stroke="currentColor" strokeWidth="8" fill="none" />
        <ellipse cx="78" cy="105" rx="48" ry="15" transform="rotate(-24 78 105)" />
        <ellipse cx="115" cy="148" rx="54" ry="17" transform="rotate(28 115 148)" />
        <ellipse cx="62" cy="176" rx="46" ry="14" transform="rotate(-40 62 176)" />
        <ellipse cx="128" cy="215" rx="58" ry="18" transform="rotate(14 128 215)" />
        <ellipse cx="90" cy="260" rx="50" ry="15" transform="rotate(-32 90 260)" />
        <ellipse cx="152" cy="296" rx="42" ry="13" transform="rotate(35 152 296)" />
        <ellipse cx="124" cy="348" rx="45" ry="13" transform="rotate(-18 124 348)" />
      </svg>
      <svg className="botanical-shadow-right" viewBox="0 0 260 440" fill="currentColor">
        <path d="M-20 20C60 110 110 190 150 320" stroke="currentColor" strokeWidth="8" fill="none" />
        <ellipse cx="78" cy="105" rx="48" ry="15" transform="rotate(-24 78 105)" />
        <ellipse cx="115" cy="148" rx="54" ry="17" transform="rotate(28 115 148)" />
        <ellipse cx="62" cy="176" rx="46" ry="14" transform="rotate(-40 62 176)" />
        <ellipse cx="128" cy="215" rx="58" ry="18" transform="rotate(14 128 215)" />
        <ellipse cx="90" cy="260" rx="50" ry="15" transform="rotate(-32 90 260)" />
      </svg>
    </div>
  );
}
