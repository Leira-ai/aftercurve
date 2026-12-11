export type ThemeChoice = 'system' | 'light' | 'dark';

/** Explicit choice wins; otherwise follow the operating system. */
export function resolveTheme(choice: ThemeChoice, systemDark: boolean): 'light' | 'dark' {
  if (choice === 'light' || choice === 'dark') return choice;
  return systemDark ? 'dark' : 'light';
}
