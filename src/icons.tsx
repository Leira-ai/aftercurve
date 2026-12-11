/* Theme icons: Lucide sun and moon, vendored unmodified path data.
   Sun is ISC, moon is Feather-derived MIT. See THIRD_PARTY_NOTICES.md.
   Drawn on Lucide's 24x24 grid with stroke 2, rendered at exactly
   24x24 px with aspect-ratio locked, so the circle is a true circle. */
export function ThemeIcon({ dark }: { dark: boolean }) {
  const common = {
    className: 'themeIcon',
    width: 24,
    height: 24,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
  };
  if (dark) {
    // Lucide "sun": shown in dark mode, tap to switch to light.
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2" />
        <path d="M12 20v2" />
        <path d="m4.93 4.93 1.41 1.41" />
        <path d="m17.66 17.66 1.41 1.41" />
        <path d="M2 12h2" />
        <path d="M20 12h2" />
        <path d="m6.34 17.66-1.41 1.41" />
        <path d="m19.07 4.93-1.41 1.41" />
      </svg>
    );
  }
  // Lucide "moon": shown in light mode, tap to switch to dark.
  return (
    <svg {...common}>
      <path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />
    </svg>
  );
}
