// Style directions (11 Dec 2026). Leira chose C Prisma Malam as the main
// look, so it is the default with no parameter. ?style=konsol|lembar|prisma
// still opens the comparison previews with the picker.
// Spec: arah-gaya-aftercurve-20261211.md.
export type PreviewStyle = 'konsol' | 'lembar' | 'prisma';

export const PREVIEW_STYLES: { id: PreviewStyle; label: string; defaultTheme: 'light' | 'dark' }[] = [
  { id: 'konsol', label: 'A Konsol Kurva', defaultTheme: 'dark' },
  { id: 'lembar', label: 'B Lembar Lulus', defaultTheme: 'light' },
  { id: 'prisma', label: 'C Prisma Malam', defaultTheme: 'dark' },
];

/** Returns the explicit preview style from a query string, or null. */
export function parsePreviewStyle(search: string): PreviewStyle | null {
  const v = new URLSearchParams(search).get('style');
  return v === 'konsol' || v === 'lembar' || v === 'prisma' ? v : null;
}

export function previewDefaultTheme(style: PreviewStyle): 'light' | 'dark' {
  return PREVIEW_STYLES.find((s) => s.id === style)!.defaultTheme;
}

export const MAIN_STYLE: PreviewStyle = 'prisma';

/** Style actually rendered: explicit preview, else the chosen main look. */
export function resolveStyle(search: string): PreviewStyle {
  return parsePreviewStyle(search) ?? MAIN_STYLE;
}
