import type { Address } from './constants';

export type CovenantInput = {
  treasury: Address;
  supplyTokens: number;       // whole tokens, 9 decimals on chain
  salePct: number;            // share of supply sold on the curve
  lockedPct: number;          // share locked as creator vesting at graduation
  cliffPctOfLocked: number;   // cliff unlock as share of the locked amount
  vestPeriods: number;
  vestFreqHours: number;
  vestCliffHours: number;
  creatorSharePct: number;    // creator share of non-protocol trading fees
  cliffFeeBps: number;
  migrationFeeBps: number;
  lp: { partnerUnlocked: number; partnerLocked: number; creatorLocked: number; partnerVesting: number; creatorVesting: number }; // percent, must sum 100
  lpVestPeriods: number;
  lpVestFreqHours: number;
  lpVestCliffHours: number;
};

export const PRESETS: Record<string, Partial<CovenantInput>> = {
  balanced: { salePct: 50, lockedPct: 5, creatorSharePct: 50, lp: { partnerUnlocked: 5, partnerLocked: 40, creatorLocked: 20, partnerVesting: 10, creatorVesting: 25 } },
  lockedHeavy: { salePct: 40, lockedPct: 10, creatorSharePct: 40, lp: { partnerUnlocked: 0, partnerLocked: 55, creatorLocked: 30, partnerVesting: 5, creatorVesting: 10 } },
  treasuryFirst: { salePct: 60, lockedPct: 3, creatorSharePct: 30, lp: { partnerUnlocked: 15, partnerLocked: 35, creatorLocked: 10, partnerVesting: 25, creatorVesting: 15 } },
};

/** Covenant facts read back from an on-chain Config, for badges and receipts. */
export function covenantFacts(config: any) {
  const ld = config.liquidityDistribution;
  const lpLockedBps = ld.partnerPermanentLockedBps + ld.creatorPermanentLockedBps;
  const lpVestingBps = ld.partnerVesting.allocationBps + ld.creatorVesting.allocationBps;
  const lockedTotal = config.lockedBaseVesting.cliffUnlockAmount + config.lockedBaseVesting.amountPerPeriod * BigInt(config.lockedBaseVesting.numberOfPeriods);
  const vestDays = (v: any) => (Number(v.cliffDuration ?? 0) + Number(v.numberOfPeriods ?? 0) * Number(v.periodFrequency ?? v.frequency ?? 0)) / 86400;
  const lpVestingDays = lpVestingBps > 0
    ? (ld.partnerVesting.allocationBps * vestDays(ld.partnerVesting) + ld.creatorVesting.allocationBps * vestDays(ld.creatorVesting)) / lpVestingBps
    : 0;
  return {
    lpLockedPct: lpLockedBps / 100,
    lpVestingPct: lpVestingBps / 100,
    lpUnlockedPct: ld.partnerUnlockedBps / 100,
    lockedTotal,
    lockedPctOfSupply: config.totalSupply > 0n ? Number((lockedTotal * 10000n) / config.totalSupply) / 100 : 0,
    creatorSharePct: config.creatorShareOfNonProtocolBps / 100,
    cliffFeeBps: config.cliffFeeBps,
    migrationFeeBps: config.migrationQuoteFeeBps,
    partnerRecipient: config.partnerRecipient as Address,
    lpPartner: ld.partner as Address,
    lpVestingDays,
    teamVestingDays: vestDays(config.lockedBaseVesting),
    hasCovenant: lpLockedBps + lpVestingBps > 0 || lockedTotal > 0n,
  };
}
