import { parseEther, type Address } from 'viem';
import { buildPortableAmmoraV4Config, planAmmoraLaunchVesting } from '@ammora-protocol/sdk';
import { WETH } from './chain';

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

/**
 * Builds the immutable Config for a Graduation Covenant.
 * Economics are derived by the SDK portable builder so curve reserves,
 * graduation threshold, destination liquidity and locked vesting reconcile
 * exactly; the SDK validator (assertAmmoraV4Config) runs inside it.
 * Price path is fixed and disclosed: 1e-9 WETH per token at launch rising
 * to 4e-9 at graduation, post-graduation range 1e-9 to 16e-9.
 * Concentrated graduation forces postMigrationCompoundingFeeBps = 0 in the
 * SDK validator, so compounding is not promised here.
 */
export function buildCovenant(input: CovenantInput) {
  const totalSupplyRaw = BigInt(Math.round(input.supplyTokens)) * 10n ** 9n;
  const saleAllocationRaw = (totalSupplyRaw * BigInt(Math.round(input.salePct * 100))) / 10000n;
  const lockedBaseRaw = (totalSupplyRaw * BigInt(Math.round(input.lockedPct * 100))) / 10000n;
  const cliffUnlockRaw = (lockedBaseRaw * BigInt(Math.round(input.cliffPctOfLocked * 100))) / 10000n;
  const vesting = lockedBaseRaw > 0n
    ? planAmmoraLaunchVesting({
        totalAmountRaw: lockedBaseRaw, cliffUnlockAmountRaw: cliffUnlockRaw,
        numberOfPeriods: input.vestPeriods, frequencySeconds: BigInt(Math.round(input.vestFreqHours * 3600)),
        cliffDurationSeconds: BigInt(Math.round(input.vestCliffHours * 3600)), rounding: 'cliff',
      })
    : null;
  const lpSum = input.lp.partnerUnlocked + input.lp.partnerLocked + input.lp.creatorLocked + input.lp.partnerVesting + input.lp.creatorVesting;
  if (Math.round(lpSum) !== 100) throw new Error(`LP distribution must sum to 100 percent. It sums to ${lpSum} percent.`);
  const lpVest = (pct: number) => pct > 0
    ? { allocationBps: Math.round(pct * 100), bpsPerPeriod: Math.ceil(10000 / Math.max(1, input.lpVestPeriods)), numberOfPeriods: input.lpVestPeriods, periodFrequency: Math.round(input.lpVestFreqHours * 3600), cliffDuration: Math.round(input.lpVestCliffHours * 3600) }
    : { allocationBps: 0, bpsPerPeriod: 0, numberOfPeriods: 0, periodFrequency: 0, cliffDuration: 0 };
  const policy: any = {
    quoteToken: WETH,
    partnerRecipient: input.treasury,
    poolCreationFee: 0n,
    cliffFeeBps: input.cliffFeeBps,
    creatorShareOfNonProtocolBps: Math.round(input.creatorSharePct * 100),
    feeNumberOfPeriods: 0, feePeriodFrequency: 0, feeReductionFactorBps: 0, feeSchedulerMode: 0,
    rateLimiterEnabled: false, rateLimiterFeeIncrementBps: 0, rateLimiterDuration: 0, rateLimiterReferenceAmount: 0n,
    dynamicFeeEnabled: false, maxVolatilityAccumulator: 0, variableFeeControl: 0, dynamicFeeBinStepBps: 0,
    dynamicFeeFilterPeriod: 0, dynamicFeeDecayPeriod: 0, dynamicFeeReductionFactorBps: 0, dynamicFeeBinStepQ64: 0n,
    collectFeeMode: 0, enableFirstSwapWithMinFee: false,
    leftoverReceiver: input.treasury,
    creatorMigrationFeeShareBps: 5000,
    postMigrationFeeBps: 100, postMigrationCompoundingFeeBps: 0, postMigrationCollectFeeMode: 0,
    liquidityDistribution: {
      partner: input.treasury,
      partnerUnlockedBps: Math.round(input.lp.partnerUnlocked * 100),
      partnerPermanentLockedBps: Math.round(input.lp.partnerLocked * 100),
      creatorPermanentLockedBps: Math.round(input.lp.creatorLocked * 100),
      partnerVesting: lpVest(input.lp.partnerVesting),
      creatorVesting: lpVest(input.lp.creatorVesting),
    },
    lockedBaseVesting: vesting ? vesting.config : { cliffUnlockAmount: 0n, amountPerPeriod: 0n, numberOfPeriods: 0, frequency: 0n, cliffDuration: 0n },
    postMigrationFeeNumberOfPeriods: 0, postMigrationFeePeriodFrequency: 0, postMigrationFeeReductionFactorBps: 0, postMigrationFeeSchedulerMode: 0,
    activationDelay: 0, activationType: 0,
  };
  const saleTokens = Number(saleAllocationRaw / 10n ** 9n);
  const result: any = buildPortableAmmoraV4Config({
    baseDecimals: 9, quoteDecimals: 18,
    totalSupplyRaw, saleAllocationRaw, lockedBaseRaw,
    start: { price: { numerator: 1n, denominator: 1000000000n } },
    graduation: { price: { numerator: 4n, denominator: 1000000000n } },
    migrationQuoteThreshold: { kind: 'derive' },
    migrationQuoteFeeBps: BigInt(input.migrationFeeBps),
    migration: {
      kind: 'concentrated',
      minPrice: { numerator: 1n, denominator: 1000000000n },
      maxPrice: { numerator: 16n, denominator: 1000000000n },
      baseBudgetRaw: saleAllocationRaw / 4n,
      quoteBudgetRaw: parseEther((saleTokens * 5e-10).toFixed(12)),
      maxQuoteSurplusToProtocolRaw: parseEther('0.02'),
    },
    rounding: { sqrtPrice: 'floor', liquidity: 'floor', requiredAmounts: 'ceil', quoteThreshold: 'ceil', maxPriceErrorBps: 100n, maxSaleDustRaw: 1000000n },
  } as any, policy);
  return { config: result.config, segments: result.segments, threshold: result.migrationQuoteThreshold as bigint, baseThreshold: result.migrationBaseThreshold as bigint, lockedBaseRaw, saleAllocationRaw, totalSupplyRaw };
}

/** Covenant facts read back from an on-chain Config, for badges and receipts. */
export function covenantFacts(config: any) {
  const ld = config.liquidityDistribution;
  const lpLockedBps = ld.partnerPermanentLockedBps + ld.creatorPermanentLockedBps;
  const lpVestingBps = ld.partnerVesting.allocationBps + ld.creatorVesting.allocationBps;
  const lockedTotal = config.lockedBaseVesting.cliffUnlockAmount + config.lockedBaseVesting.amountPerPeriod * BigInt(config.lockedBaseVesting.numberOfPeriods);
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
    hasCovenant: lpLockedBps + lpVestingBps > 0 || lockedTotal > 0n,
  };
}
