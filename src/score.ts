export type CovenantFactsLike = {
  lpLockedPct: number;
  lpVestingPct: number;
  lpUnlockedPct: number;
  lockedPctOfSupply: number;
  creatorSharePct: number;
  cliffFeeBps: number;
  migrationFeeBps: number;
  hasCovenant: boolean;
};

/**
 * Covenant Score: a transparent, reproducible reading of on-chain Config
 * facts only. It is not a trust score and never claims a token is safe.
 * Weights (100 total): LP permanent lock 40, LP vesting 20, team escrow
 * share of supply 20 (full marks at 10 percent), unlocked LP penalty
 * built into the lock share, fee restraint 20 (creator share and fees).
 */
export function covenantScore(f: CovenantFactsLike): { score: number; grade: string; flags: string[] } {
  const flags: string[] = [];
  if (!f.hasCovenant) flags.push('No covenant in Config');
  if (f.lpUnlockedPct > 20) flags.push(`High unlocked LP: ${f.lpUnlockedPct}% can move at graduation`);
  if (f.lpLockedPct < 30) flags.push('Low permanent LP lock');
  if (f.lockedPctOfSupply <= 0) flags.push('No team vesting escrow');
  if (f.creatorSharePct > 70) flags.push('Creator takes most non-protocol fees');
  if (f.cliffFeeBps > 300) flags.push('High trading fee');
  if (f.migrationFeeBps > 500) flags.push('High migration fee');

  const lockPts = Math.min(40, (f.lpLockedPct / 100) * 40);
  const vestPts = Math.min(20, (f.lpVestingPct / 100) * 40);
  const teamPts = Math.min(20, (f.lockedPctOfSupply / 10) * 20);
  const feePts = Math.max(0, 20 - Math.max(0, f.creatorSharePct - 50) * 0.2 - Math.max(0, f.cliffFeeBps - 100) * 0.02 - Math.max(0, f.migrationFeeBps - 100) * 0.01);
  const score = Math.round(Math.max(0, Math.min(100, lockPts + vestPts + teamPts + feePts)));
  const grade = score >= 75 ? 'Strong covenant' : score >= 55 ? 'Solid covenant' : score >= 35 ? 'Thin covenant' : 'Weak covenant';
  return { score, grade, flags };
}

export function covenantSummary(name: string, symbol: string, configId: string | number, f: CovenantFactsLike): string {
  const s = covenantScore(f);
  return [
    `${name} (${symbol}) on Aftercurve, Config ${configId}`,
    `Covenant Score ${s.score}/100, ${s.grade} (on-chain facts only, not a safety claim)`,
    `LP permanent lock ${f.lpLockedPct}%, LP vesting ${f.lpVestingPct}%, LP unlocked ${f.lpUnlockedPct}%`,
    `Team vesting escrow ${f.lockedPctOfSupply}% of supply, created at graduation`,
    `Creator fee share ${f.creatorSharePct}% of non-protocol, trading fee ${f.cliffFeeBps} bps, migration fee ${f.migrationFeeBps} bps`,
    s.flags.length ? `Flags: ${s.flags.join('; ')}` : 'Flags: none',
    'https://leira-ai.github.io/aftercurve/',
  ].join('\n');
}
