// Style preview directions (11 Dec 2026). Opt in only via ?style=... so the
// main look stays untouched. Spec: arah-gaya-aftercurve-20261211.md.
export type PreviewStyle = 'konsol' | 'lembar' | 'prisma';

export const PREVIEW_STYLES: { id: PreviewStyle; label: string; defaultTheme: 'light' | 'dark' }[] = [
  { id: 'konsol', label: 'A Konsol Kurva', defaultTheme: 'dark' },
  { id: 'lembar', label: 'B Lembar Lulus', defaultTheme: 'light' },
  { id: 'prisma', label: 'C Prisma Malam', defaultTheme: 'dark' },
];

/** Returns the preview style from a query string, or null for the main look. */
export function parsePreviewStyle(search: string): PreviewStyle | null {
  const v = new URLSearchParams(search).get('style');
  return v === 'konsol' || v === 'lembar' || v === 'prisma' ? v : null;
}

export function previewDefaultTheme(style: PreviewStyle): 'light' | 'dark' {
  return PREVIEW_STYLES.find((s) => s.id === style)!.defaultTheme;
}
