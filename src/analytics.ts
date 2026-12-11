/**
 * Creator analytics from the same discovery window the page already read:
 * factory events enriched with curve status and Config facts. Counts and
 * Covenant Score averages only. Never volume, never active users.
 */

import { covenantScore, type CovenantFactsLike } from './score.ts';

export type AnalyticsLaunch = {
  creator: string;
  block: string;
  status?: number;
  facts?: CovenantFactsLike & { hasCovenant: boolean };
};

export type CreatorRow = {
  creator: string;
  launches: number;
  migrated: number;
  covenant: number;
  /** Launches whose Config facts were read, the denominator of avgScore. */
  scored: number;
  avgScore: number | null;
  stages: { trading: number; ready: number; migrated: number; other: number };
};

export type CreatorAnalytics = {
  rows: CreatorRow[];
  windowLabel: string;
  totalLaunches: number;
  totalMigrated: number;
  totalCovenant: number;
  scored: number;
  avgScore: number | null;
  stages: { trading: number; ready: number; migrated: number; other: number };
};

export function creatorAnalytics(launches: AnalyticsLaunch[], limit = 6): CreatorAnalytics {
  const map = new Map<string, CreatorRow & { scoreSum: number }>();
  const stages = { trading: 0, ready: 0, migrated: 0, other: 0 };
  let scoreSum = 0;
  let scored = 0;
  let totalMigrated = 0;
  let totalCovenant = 0;
  const blocks = launches.map((l) => Number(l.block)).filter((b) => Number.isFinite(b) && b > 0);

  for (const l of launches) {
    const row = map.get(l.creator) ?? {
      creator: l.creator, launches: 0, migrated: 0, covenant: 0, scored: 0,
      avgScore: null, scoreSum: 0, stages: { trading: 0, ready: 0, migrated: 0, other: 0 },
    };
    row.launches++;
    const stage = l.status === 1 ? 'trading' : l.status === 2 ? 'ready' : l.status === 3 ? 'migrated' : 'other';
    row.stages[stage]++;
    stages[stage]++;
    if (l.status === 3) { row.migrated++; totalMigrated++; }
    if (l.facts?.hasCovenant) { row.covenant++; totalCovenant++; }
    if (l.facts) {
      const s = covenantScore(l.facts).score;
      row.scored++; row.scoreSum += s;
      scored++; scoreSum += s;
    }
    map.set(l.creator, row);
  }

  const rows = [...map.values()]
    .map(({ scoreSum: sum, ...row }) => ({ ...row, avgScore: row.scored ? Math.round((sum / row.scored) * 10) / 10 : null }))
    .sort((a, b) => b.migrated - a.migrated || b.launches - a.launches)
    .slice(0, limit);

  const range = blocks.length
    ? `blocks ${Math.min(...blocks).toLocaleString('en-US')} to ${Math.max(...blocks).toLocaleString('en-US')}`
    : 'block range unread';
  return {
    rows,
    windowLabel: `Discovery window: latest ${launches.length} launches from LaunchFactory events, ${range}. Score averages cover the ${scored} launches whose Config was read. Counts only, not volume or active users.`,
    totalLaunches: launches.length,
    totalMigrated,
    totalCovenant,
    scored,
    avgScore: scored ? Math.round((scoreSum / scored) * 10) / 10 : null,
    stages,
  };
}
