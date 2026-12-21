// A geometric exploded view of a deck, drawn using each theme's palette.
export function DeckMark() {
  return (
    <svg viewBox="0 0 330 360" fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeDasharray="4 6" opacity=".36">
        <path d="M165 0v360M10 90v180M320 90v180" />
      </g>
      {[150, 100, 50, 0].map((dy, i) => (
        <g key={dy} transform={`translate(0 ${dy})`}>
          <path
            d="m10 105 155-80 155 80v8l-155 80-155-80Z"
            fill="var(--ink)"
            stroke="var(--ink)"
            strokeWidth="2"
          />
          <path
            d="m10 105 155-80 155 80-155 80Z"
            fill="var(--paper)"
            stroke="var(--ink)"
            strokeWidth="2"
          />
          <path
            d="m10 105 155-80 155 80-155 80Z"
            fill="var(--accent)"
            opacity={i / 3}
          />
        </g>
      ))}
      <path
        d="m133 91-48 9 19 24m95-39 48 24-56 10m2-46-59 61"
        stroke="var(--ink)"
        strokeWidth="8"
        strokeLinejoin="round"
      />
    </svg>
  );
}
