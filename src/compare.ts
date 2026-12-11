import { covenantScore } from './score.ts';

export type CompareLaunch = {
  curve: string;
  status?: number;
  progressBps?: number;
  facts?: any;
};

const STAGE = ['Uninitialized', 'Trading on curve', 'Ready to migrate', 'Migrated'];
const pct = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? `${Math.round(v * 100) / 100}%` : 'unread');

/** Keep at most two launches in the comparison, newest selection wins. */
export function toggleCompare(current: string[], curve: string): string[] {
  if (current.includes(curve)) return current.filter((c) => c !== curve);
  return [...current, curve].slice(-2);
}

/** Side-by-side rows built only from Config facts already read from chain. */
export function compareRows(launches: CompareLaunch[]): { label: string; values: string[] }[] {
  const cell = (l: CompareLaunch, fn: (f: any) => string) => (l.facts?.hasCovenant ? fn(l.facts) : 'no covenant facts');
  return [
    { label: 'Stage', values: launches.map((l) => (l.status !== undefined ? STAGE[l.status] ?? String(l.status) : 'unread')) },
    { label: 'Graduation progress', values: launches.map((l) => (l.status === 3 ? 'migrated' : l.progressBps !== undefined ? `${(l.progressBps / 100).toFixed(1)}%` : 'unread')) },
    { label: 'Covenant Score', values: launches.map((l) => cell(l, (f) => `${covenantScore(f).score}/100, ${covenantScore(f).grade}`)) },
    { label: 'LP permanent lock', values: launches.map((l) => cell(l, (f) => pct(f.lpLockedPct))) },
    { label: 'LP vesting', values: launches.map((l) => cell(l, (f) => pct(f.lpVestingPct))) },
    { label: 'LP unlocked', values: launches.map((l) => cell(l, (f) => pct(f.lpUnlockedPct))) },
    { label: 'Team escrow, share of supply', values: launches.map((l) => cell(l, (f) => pct(f.lockedPctOfSupply))) },
    { label: 'Creator fee share', values: launches.map((l) => cell(l, (f) => `${pct(f.creatorSharePct)} of non-protocol`)) },
    { label: 'Trading / migration fee', values: launches.map((l) => cell(l, (f) => `${f.cliffFeeBps} / ${f.migrationFeeBps} bps`)) },
    { label: 'Flags', values: launches.map((l) => cell(l, (f) => covenantScore(f).flags.join('; ') || 'none')) },
  ];
}
