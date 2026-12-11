/* Theme icons on a 24x24 grid (icon-system skill): every shape is a true
   circle, so nothing renders as a squashed oval. Sun: centre circle r=5
   plus eight equal rays on exact 45 degree axes. Moon: two perfect
   circles subtracted with a mask, never hand-drawn arcs. */
export function ThemeIcon({ dark }: { dark: boolean }) {
  if (dark) {
    // Sun: shown in dark mode, tap to switch to light.
    const rays = Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      const r1 = 8.2, r2 = 10.6;
      return {
        x1: 12 + r1 * Math.cos(a), y1: 12 + r1 * Math.sin(a),
        x2: 12 + r2 * Math.cos(a), y2: 12 + r2 * Math.sin(a),
      };
    });
    return (
      <svg className="themeIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="5" />
        {rays.map((r, i) => (
          <line key={i} x1={r.x1.toFixed(2)} y1={r.y1.toFixed(2)} x2={r.x2.toFixed(2)} y2={r.y2.toFixed(2)} />
        ))}
      </svg>
    );
  }
  // Moon: shown in light mode, tap to switch to dark.
  return (
    <svg className="themeIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <defs>
        <mask id="moonCut">
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <circle cx="16.5" cy="7.5" r="7" fill="black" />
        </mask>
      </defs>
      <circle cx="12" cy="12" r="9" mask="url(#moonCut)" />
    </svg>
  );
}
