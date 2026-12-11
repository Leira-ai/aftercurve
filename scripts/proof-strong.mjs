// Strong-covenant proof token on GIWA Sepolia testnet (free, no real money).
// Covenant designed to be genuinely strong, not to game the score:
// LP 50% permanently locked + 50% vesting over ~450 days, 0% free,
// team escrow 10% of supply, 90-day cliff then 12 monthly periods,
// creator fee share 50%, trading fee 1%, migration fee 1%.
// Expected Covenant Score from src/score.ts weights: 20+20+20+20 = 80/100.
// Simulate before every send. Burner keys live outside the repo (mode 600).
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createPublicClient, createWalletClient, defineChain, http, erc20Abi, encodeFunctionData, formatEther, formatUnits, parseEther, decodeEventLog } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  buildPortableAmmoraV4Config, planAmmoraLaunchVesting,
  buildRegisterConfigAndCreateAmmoraV4Launch, ammoraLaunchFactoryV4Abi,
  AmmoraV4LaunchCurveClient, getAmmoraV4ConfigAtBlock,
  giwaSepoliaAutoRouteDeployment,
} from '@ammora-protocol/sdk';

const RPC = 'https://sepolia-rpc.giwa.io';
const chain = defineChain({ id: 91342, name: 'GIWA Sepolia', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC, { retryCount: 5, retryDelay: 700, timeout: 60000 }) });
const dep = giwaSepoliaAutoRouteDeployment.contracts;
const FACTORY = dep.launch.factory, REGISTRY = dep.launch.configRegistry, FEE_POLICY = dep.launch.feePolicy, WETH = dep.tokens.wrappedNative;
const ZERO = '0x0000000000000000000000000000000000000000';
const keys = JSON.parse(readFileSync(`${homedir()}/workspace/ammora-build/aftercurve-burners.json`, 'utf8')).keys;
const creator = privateKeyToAccount(keys[0]);
const treasury = privateKeyToAccount(keys[1]);
const wallets = [creator, treasury].map((account) => createWalletClient({ account, chain, transport: http(RPC, { retryCount: 5, retryDelay: 700, timeout: 60000 }) }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { chainId: 91342, steps: [] };
const log = (step, data) => { out.steps.push({ step, ...data }); console.log(step, JSON.stringify(data)); };

async function send(walletIdx, tx) {
  const account = [creator, treasury][walletIdx];
  const value = tx.value ?? 0n;
  for (let a = 0; ; a++) {
    try { await pub.call({ account: account.address, to: tx.to, data: tx.data, value }); break; }
    catch (e) { if (a >= 4) throw e; await sleep(2500); }
  }
  const hash = await wallets[walletIdx].sendTransaction({ to: tx.to, data: tx.data, value });
  const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 180000 });
  if (receipt.status !== 'success') throw new Error('reverted ' + hash);
  return { hash, block: receipt.blockNumber.toString(), receipt };
}

// Covenant input (mirrors src/covenant.ts buildCovenant exactly).
const input = {
  treasury: treasury.address, supplyTokens: 20000000, salePct: 50, lockedPct: 10,
  cliffPctOfLocked: 10, vestPeriods: 12, vestFreqHours: 720, vestCliffHours: 2160,
  creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100,
  lp: { partnerUnlocked: 0, partnerLocked: 25, creatorLocked: 25, partnerVesting: 25, creatorVesting: 25 },
  lpVestPeriods: 10, lpVestFreqHours: 720, lpVestCliffHours: 2160,
};
function buildCovenant(input) {
  const totalSupplyRaw = BigInt(Math.round(input.supplyTokens)) * 10n ** 9n;
  const saleAllocationRaw = (totalSupplyRaw * BigInt(Math.round(input.salePct * 100))) / 10000n;
  const lockedBaseRaw = (totalSupplyRaw * BigInt(Math.round(input.lockedPct * 100))) / 10000n;
  const cliffUnlockRaw = (lockedBaseRaw * BigInt(Math.round(input.cliffPctOfLocked * 100))) / 10000n;
  const vesting = planAmmoraLaunchVesting({
    totalAmountRaw: lockedBaseRaw, cliffUnlockAmountRaw: cliffUnlockRaw,
    numberOfPeriods: input.vestPeriods, frequencySeconds: BigInt(Math.round(input.vestFreqHours * 3600)),
    cliffDurationSeconds: BigInt(Math.round(input.vestCliffHours * 3600)), rounding: 'cliff',
  });
  const lpVest = (pct) => pct > 0
    ? { allocationBps: Math.round(pct * 100), bpsPerPeriod: Math.ceil(10000 / Math.max(1, input.lpVestPeriods)), numberOfPeriods: input.lpVestPeriods, periodFrequency: Math.round(input.lpVestFreqHours * 3600), cliffDuration: Math.round(input.lpVestCliffHours * 3600) }
    : { allocationBps: 0, bpsPerPeriod: 0, numberOfPeriods: 0, periodFrequency: 0, cliffDuration: 0 };
  const policy = {
    quoteToken: WETH, partnerRecipient: input.treasury, poolCreationFee: 0n,
    cliffFeeBps: input.cliffFeeBps, creatorShareOfNonProtocolBps: Math.round(input.creatorSharePct * 100),
    feeNumberOfPeriods: 0, feePeriodFrequency: 0, feeReductionFactorBps: 0, feeSchedulerMode: 0,
    rateLimiterEnabled: false, rateLimiterFeeIncrementBps: 0, rateLimiterDuration: 0, rateLimiterReferenceAmount: 0n,
    dynamicFeeEnabled: false, maxVolatilityAccumulator: 0, variableFeeControl: 0, dynamicFeeBinStepBps: 0,
    dynamicFeeFilterPeriod: 0, dynamicFeeDecayPeriod: 0, dynamicFeeReductionFactorBps: 0, dynamicFeeBinStepQ64: 0n,
    collectFeeMode: 0, enableFirstSwapWithMinFee: false, leftoverReceiver: input.treasury,
    creatorMigrationFeeShareBps: 5000, postMigrationFeeBps: 100, postMigrationCompoundingFeeBps: 0, postMigrationCollectFeeMode: 0,
    liquidityDistribution: {
      partner: input.treasury,
      partnerUnlockedBps: Math.round(input.lp.partnerUnlocked * 100),
      partnerPermanentLockedBps: Math.round(input.lp.partnerLocked * 100),
      creatorPermanentLockedBps: Math.round(input.lp.creatorLocked * 100),
      partnerVesting: lpVest(input.lp.partnerVesting), creatorVesting: lpVest(input.lp.creatorVesting),
    },
    lockedBaseVesting: vesting.config,
    postMigrationFeeNumberOfPeriods: 0, postMigrationFeePeriodFrequency: 0, postMigrationFeeReductionFactorBps: 0, postMigrationFeeSchedulerMode: 0,
    activationDelay: 0, activationType: 0,
  };
  const saleTokens = Number(saleAllocationRaw / 10n ** 9n);
  const result = buildPortableAmmoraV4Config({
    baseDecimals: 9, quoteDecimals: 18, totalSupplyRaw, saleAllocationRaw, lockedBaseRaw,
    start: { price: { numerator: 1n, denominator: 1000000000n } },
    graduation: { price: { numerator: 4n, denominator: 1000000000n } },
    migrationQuoteThreshold: { kind: 'derive' }, migrationQuoteFeeBps: BigInt(input.migrationFeeBps),
    migration: {
      kind: 'concentrated',
      minPrice: { numerator: 1n, denominator: 1000000000n },
      maxPrice: { numerator: 16n, denominator: 1000000000n },
      baseBudgetRaw: saleAllocationRaw / 4n,
      quoteBudgetRaw: parseEther((saleTokens * 5e-10).toFixed(12)),
      maxQuoteSurplusToProtocolRaw: parseEther('0.02'),
    },
    rounding: { sqrtPrice: 'floor', liquidity: 'floor', requiredAmounts: 'ceil', quoteThreshold: 'ceil', maxPriceErrorBps: 100n, maxSaleDustRaw: 1000000n },
  }, policy);
  return { config: result.config, segments: result.segments, threshold: result.migrationQuoteThreshold, lockedBaseRaw };
}

// Score preview with the exact src/score.ts formula.
function scorePreview(f) {
  const df = (days) => Math.min(1, 0.25 + 0.75 * (Math.log10(Math.max(1, days * 24)) / Math.log10(90 * 24)));
  const lock = Math.min(40, f.lpLockedPct / 100 * 40);
  const vest = Math.min(20, f.lpVestingPct / 100 * 40) * df(f.lpVestingDays);
  const team = Math.min(20, f.lockedPctOfSupply / 10 * 20) * df(f.teamVestingDays);
  const fee = Math.max(0, 20 - Math.max(0, f.creatorSharePct - 50) * 0.2 - Math.max(0, f.cliffFeeBps - 100) * 0.02 - Math.max(0, f.migrationFeeBps - 100) * 0.01);
  return { lock, vest, team, fee, total: Math.round(lock + vest + team + fee) };
}
const facts = { lpLockedPct: 50, lpVestingPct: 50, lpUnlockedPct: 0, lockedPctOfSupply: 10, creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100, lpVestingDays: 390, teamVestingDays: 450 };
const built = buildCovenant(input);
log('preview', { score: scorePreview(facts), thresholdWeth: formatEther(built.threshold), creator: creator.address, treasury: treasury.address });
if (process.env.PREVIEW_ONLY) process.exit(0);

// Balances before.
for (const [i, a] of [creator, treasury].entries()) {
  log('balanceBefore', { i, address: a.address, eth: formatEther(await pub.getBalance({ address: a.address })), weth: formatEther(await pub.readContract({ address: WETH, abi: erc20Abi, functionName: 'balanceOf', args: [a.address] })) });
}

// Launch: register Config + create token in one tx.
let created = process.env.RESUME_TOKEN ? { token: process.env.RESUME_TOKEN, curve: process.env.RESUME_CURVE, configId: BigInt(process.env.RESUME_CONFIG) } : null;
if (!created) {
const launchBuilt = buildRegisterConfigAndCreateAmmoraV4Launch(built.config, built.segments, {
  name: 'Aftercurve Sealed', symbol: 'SEALED',
  metadataURI: 'https://leira-ai.github.io/aftercurve/', creatorMetadataURI: '',
  tokenDecimals: 9, callback: ZERO, callbackData: '0x',
});
const launch = await send(0, { to: FACTORY, data: launchBuilt.data, value: launchBuilt.value });
const ev = ammoraLaunchFactoryV4Abi.find((x) => x.name === 'LaunchCreated');
let created = null;
for (const lg of launch.receipt.logs) {
  try { const d = decodeEventLog({ abi: [ev], data: lg.data, topics: lg.topics }); if (d.eventName === 'LaunchCreated') created = d.args; } catch { /* other logs */ }
}
if (!created) throw new Error('no LaunchCreated event');
} else log('resume', { token: created.token, curve: created.curve, configId: created.configId.toString() });
const token = created.token, curveAddr = created.curve, configId = created.configId.toString();
log('launchOrResume', { token, curve: curveAddr, configId });

// Read Config back and score from chain facts.
let cfg = null;
for (let a = 0; ; a++) {
  try { const head1 = await pub.getBlockNumber(); cfg = await getAmmoraV4ConfigAtBlock(pub, REGISTRY, BigInt(configId), head1); break; }
  catch (e) { if (a >= 8) throw e; await sleep(4000); }
}
const c = cfg.config, ld = c.liquidityDistribution;
const vestDays = (v) => (Number(v.cliffDuration ?? 0) + Number(v.numberOfPeriods ?? 0) * Number(v.periodFrequency ?? v.frequency ?? 0)) / 86400;
const lockedTotal = c.lockedBaseVesting.cliffUnlockAmount + c.lockedBaseVesting.amountPerPeriod * BigInt(c.lockedBaseVesting.numberOfPeriods);
const chainFacts = {
  lpLockedPct: (ld.partnerPermanentLockedBps + ld.creatorPermanentLockedBps) / 100,
  lpVestingPct: (ld.partnerVesting.allocationBps + ld.creatorVesting.allocationBps) / 100,
  lpUnlockedPct: ld.partnerUnlockedBps / 100,
  lockedPctOfSupply: Number((lockedTotal * 10000n) / c.totalSupply) / 100,
  creatorSharePct: c.creatorShareOfNonProtocolBps / 100,
  cliffFeeBps: c.cliffFeeBps, migrationFeeBps: Number(c.migrationQuoteFeeBps),
  lpVestingDays: vestDays(ld.partnerVesting), teamVestingDays: vestDays(c.lockedBaseVesting),
};
log('configReadback', { facts: chainFacts, score: scorePreview(chainFacts), enabled: !!cfg.enabled });

const curve = new AmmoraV4LaunchCurveClient(pub, curveAddr, { launchFactory: FACTORY, feePolicy: FEE_POLICY });
async function state(label) {
  const head = await pub.getBlockNumber();
  const st = await curve.getStateAtBlock(head);
  log(label, { block: head.toString(), status: st.status, quoteReserve: formatEther(st.quoteReserve), threshold: formatEther(st.migrationQuoteThreshold ?? built.threshold), canonicalPool: st.canonicalPool, feeVault: st.feeVault });
  return st;
}
let st = await state('stateAfterLaunch');

// Buy to graduation: amount comfortably above threshold, partial fill refunds rest.
const amountIn = parseEther(process.env.BUY_AMOUNT || '0.026');
const plan = await curve.planSwapExactInput({
  includedAmountIn: amountIn, baseForQuote: false, allowPartialFill: true,
  slippageBps: 100, recipient: creator.address, deadline: BigInt(Math.floor(Date.now() / 1000) + 1800),
});
log('buyQuote', { amountIn: process.env.BUY_AMOUNT || '0.026', amountOut: formatUnits(plan.quote.amountOut, 9), fee: plan.quote.fee.toString() });
const req = plan.approvalRequirement;
const allowance = await pub.readContract({ address: req.token, abi: erc20Abi, functionName: 'allowance', args: [creator.address, req.spender] });
if (allowance < req.amount) {
  const data = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [req.spender, req.amount] });
  const a = await send(0, { to: req.token, data });
  log('approve', { hash: a.hash, spender: req.spender, amount: formatEther(req.amount) });
}
const tokBefore = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [creator.address] });
const buy = await send(0, plan.transaction);
const tokAfter = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [creator.address] });
log('buy', { hash: buy.hash, block: buy.block, tokenBefore: formatUnits(tokBefore, 9), tokenAfter: formatUnits(tokAfter, 9) });
st = await state('stateAfterBuy');

// Migrate if ready.
if (st.status === 1 || st.status === 2) {
  const head = await pub.getBlockNumber();
  try {
    const mplan = await curve.planMigrateAtBlock(head);
    const mig = await send(0, mplan.transaction);
    log('migrate', { hash: mig.hash, block: mig.block, logs: mig.receipt.logs.length });
  } catch (e) { log('migrateError', { error: e.shortMessage || e.message }); }
}
st = await state('stateAfterMigrate');

// Fee claims: creator and treasury separately, only if claimable > 0.
const feeVaultAbi = [
  { name: 'claimable', type: 'function', stateMutability: 'view', inputs: [{ type: 'address' }, { type: 'address' }], outputs: [{ type: 'uint256' }] },
  { name: 'claim', type: 'function', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'address' }], outputs: [] },
];
for (const [i, a] of [creator, treasury].entries()) {
  for (const [label, asset] of [['WETH', WETH], ['SEALED', token]]) {
    try {
      const amt = await pub.readContract({ address: st.feeVault, abi: feeVaultAbi, functionName: 'claimable', args: [asset, a.address] });
      log('claimable', { who: i === 0 ? 'creator' : 'treasury', asset: label, amount: amt.toString() });
      if (amt > 0n) {
        const data = encodeFunctionData({ abi: feeVaultAbi, functionName: 'claim', args: [asset, a.address] });
        const r = await send(i, { to: st.feeVault, data });
        log('feeClaim', { who: i === 0 ? 'creator' : 'treasury', asset: label, hash: r.hash });
      }
    } catch (e) { log('feeClaimError', { who: i, asset: label, error: e.shortMessage || e.message }); }
  }
}

// Final balances.
for (const [i, a] of [creator, treasury].entries()) {
  log('balanceAfter', { i, address: a.address, eth: formatEther(await pub.getBalance({ address: a.address })), weth: formatEther(await pub.readContract({ address: WETH, abi: erc20Abi, functionName: 'balanceOf', args: [a.address] })), sealed: formatUnits(await pub.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [a.address] }), 9) });
}
out.token = token; out.curve = curveAddr; out.configId = configId; out.symbol = 'SEALED'; out.name = 'Aftercurve Sealed';
writeFileSync(new URL('./proof-strong.json', import.meta.url), JSON.stringify(out, null, 2));
console.log('DONE', JSON.stringify({ token, curve: curveAddr, configId }));
