import { covenantScore } from './score.ts';

export type CompareLaunch = {
  curve: string;
  status?: number;
  progressBps?: number;
  facts?: any;
};

const STAGE = ['Not started yet', 'Selling on launch curve', 'Ready to open pool', 'Pool open'];
const pct = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? `${Math.round(v * 100) / 100}%` : 'unread');

/** Keep at most two launches in the comparison, newest selection wins. */
export function toggleCompare(current: string[], curve: string): string[] {
  if (current.includes(curve)) return current.filter((c) => c !== curve);
  return [...current, curve].slice(-2);
}

/** Side-by-side rows built only from Config facts already read from chain. */
export function compareRows(launches: CompareLaunch[]): { label: string; values: string[] }[] {
  const cell = (l: CompareLaunch, fn: (f: any) => string) => (l.facts?.hasCovenant ? fn(l.facts) : (l as any).factsState === 'none' ? 'no locks promised' : 'launch rules could not be read yet');
  return [
    { label: 'Stage', values: launches.map((l) => (l.status !== undefined ? STAGE[l.status] ?? String(l.status) : 'not read yet')) },
    { label: 'Way to pool opening', values: launches.map((l) => (l.status === 3 ? 'pool open' : l.progressBps !== undefined ? `${Number((l.progressBps / 100).toFixed(2))}%` : 'not read yet')) },
    { label: 'Score, of 100', values: launches.map((l) => cell(l, (f) => `${covenantScore(f).score}/100, ${covenantScore(f).grade}`)) },
    { label: 'Liquidity locked for good', values: launches.map((l) => cell(l, (f) => pct(f.lpLockedPct))) },
    { label: 'Liquidity released over time', values: launches.map((l) => cell(l, (f) => pct(f.lpVestingPct))) },
    { label: 'Liquidity free', values: launches.map((l) => cell(l, (f) => pct(f.lpUnlockedPct))) },
    { label: 'Team share held back, share of supply', values: launches.map((l) => cell(l, (f) => pct(f.lockedPctOfSupply))) },
    { label: 'Creator fee share', values: launches.map((l) => cell(l, (f) => `${pct(f.creatorSharePct)} of trading fees`)) },
    { label: 'Trading / pool opening fee', values: launches.map((l) => cell(l, (f) => `${f.cliffFeeBps / 100}% / ${f.migrationFeeBps / 100}%`)) },
    { label: 'Flags', values: launches.map((l) => cell(l, (f) => covenantScore(f).flags.join('; ') || 'none')) },
  ];
}
