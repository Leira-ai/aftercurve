// End-to-end testnet proof for Aftercurve with dedicated burner wallets.
// Keys live in a mode-600 file OUTSIDE the repo and are never printed.
// Mirrors src/covenant.ts default covenant exactly (balanced preset).
// Usage: node scripts/e2e.mjs [init|run]
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import {
  createPublicClient, createWalletClient, defineChain, http, erc20Abi,
  encodeFunctionData, decodeEventLog, formatEther, formatUnits, parseEther, parseUnits,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  ARLClient, AmmoraTokenLockClient, AmmoraV4LaunchCurveClient,
  ammoraLaunchFactoryV4Abi, buildPortableAmmoraV4Config,
  buildRegisterConfigAndCreateAmmoraV4Launch, classifyAmmoraV4ExactInputFill,
  feeVaultAbi, giwaSepoliaAutoRouteDeployment, giwaSepoliaTokenLockDeployment,
  parseAmmoraLaunchVestingCreatedReceipt, planAmmoraLaunchVesting,
} from '@ammora-protocol/sdk';

process.on('unhandledRejection', (e) => { console.error('E2E_ERROR', e?.shortMessage || e?.message || e); process.exit(1); });
const KEY_FILE = process.env.AFTERCURVE_BURNERS || `${homedir()}/workspace/ammora-build/aftercurve-burners.json`;
const RPC = 'https://sepolia-rpc.giwa.io';
const chain = defineChain({ id: 91342, name: 'GIWA Sepolia', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC, { batch: false, retryCount: 3, retryDelay: 700, timeout: 30000 }) });
const dep = giwaSepoliaAutoRouteDeployment.contracts;
const FACTORY = dep.launch.factory, FEE_POLICY = dep.launch.feePolicy, WETH = dep.tokens.wrappedNative;
const ZERO = '0x0000000000000000000000000000000000000000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proofPath = new URL('./proof.json', import.meta.url);
const proof = existsSync(proofPath) ? JSON.parse(readFileSync(proofPath, 'utf8')) : { chainId: 91342, steps: [] };
const record = (step, data) => { proof.steps.push({ step, ...data }); console.log(step, JSON.stringify(data)); writeFileSync(proofPath, JSON.stringify(proof, null, 2)); };
const has = (step) => proof.steps.find((s) => s.step === step);

if (!existsSync(KEY_FILE)) {
  const keys = [generatePrivateKey(), generatePrivateKey()];
  writeFileSync(KEY_FILE, JSON.stringify({ keys }, null, 2), { mode: 0o600 });
  chmodSync(KEY_FILE, 0o600);
  console.log('burner key file created (mode 600, outside repo)');
}
const { keys } = JSON.parse(readFileSync(KEY_FILE, 'utf8'));
const accounts = keys.map((k) => privateKeyToAccount(k));
const [creator, treasury] = accounts;
console.log('creator', creator.address, 'treasury', treasury.address);
if (process.argv[2] === 'init') process.exit(0);
const wallets = accounts.map((account) => createWalletClient({ account, chain, transport: http(RPC, { batch: false, retryCount: 3, retryDelay: 700, timeout: 30000 }) }));
async function send(i, tx) {
  const value = tx.value ?? 0n;
  for (let attempt = 0; ; attempt++) {
    try { await pub.call({ account: accounts[i].address, to: tx.to, data: tx.data, value }); break; }
    catch (e) { if (attempt >= 4) throw e; await sleep(2500); }
  }
  const hash = await wallets[i].sendTransaction({ to: tx.to, data: tx.data, value });
  const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 120000 });
  if (receipt.status !== 'success') throw new Error(`reverted ${hash}`);
  await sleep(400);
  return { hash, receipt };
}
async function approveExact(i, token, spender, amount) {
  const allowance = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [accounts[i].address, spender] });
  if (allowance >= amount) return null;
  const data = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] });
  return (await send(i, { to: token, data })).hash;
}

// Fund dedicated burners from the earlier Rata burner if needed (testnet only).
if (!has('fund')) {
  const rataFile = `${homedir()}/workspace/ammora-build/rata-burners.json`;
  const rataKeys = JSON.parse(readFileSync(rataFile, 'utf8')).keys;
  const funder = privateKeyToAccount(rataKeys[0]);
  const funderWallet = createWalletClient({ account: funder, chain, transport: http(RPC, { batch: false, retryCount: 3, retryDelay: 700, timeout: 30000 }) });
  const sendFunder = async (tx) => {
    const hash = await funderWallet.sendTransaction(tx);
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 120000 });
    if (receipt.status !== 'success') throw new Error(`fund reverted ${hash}`);
    return hash;
  };
  const hashes = [];
  const creatorEth = await pub.getBalance({ address: creator.address });
  if (creatorEth < parseEther('0.004')) hashes.push(await sendFunder({ to: creator.address, value: parseEther('0.005') }));
  const treasuryEth = await pub.getBalance({ address: treasury.address });
  if (treasuryEth < parseEther('0.002')) hashes.push(await sendFunder({ to: treasury.address, value: parseEther('0.003') }));
  const creatorWeth = await pub.readContract({ address: WETH, abi: erc20Abi, functionName: 'balanceOf', args: [creator.address] });
  if (creatorWeth < parseEther('0.025')) {
    const data = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [creator.address, parseEther('0.028')] });
    hashes.push(await sendFunder({ to: WETH, data }));
  }
  record('fund', { from: funder.address, creator: creator.address, treasury: treasury.address, hashes });
}
for (let i = 0; i < 2; i++) {
  const bal = await pub.getBalance({ address: accounts[i].address });
  const weth = await pub.readContract({ address: WETH, abi: erc20Abi, functionName: 'balanceOf', args: [accounts[i].address] });
  record('balance', { burner: i, address: accounts[i].address, eth: formatEther(bal), weth: formatEther(weth) });
}

// Covenant Config, mirroring src/covenant.ts defaults.
function buildCovenant() {
  const totalSupplyRaw = 20000000n * 10n ** 9n;
  const saleAllocationRaw = totalSupplyRaw / 2n;
  const lockedBaseRaw = (totalSupplyRaw * 500n) / 10000n;
  const vesting = planAmmoraLaunchVesting({
    totalAmountRaw: lockedBaseRaw, cliffUnlockAmountRaw: lockedBaseRaw / 10n,
    numberOfPeriods: 9, frequencySeconds: 3600n, cliffDurationSeconds: 72n, rounding: 'cliff',
  });
  const lpVest = (pct) => ({ allocationBps: pct * 100, bpsPerPeriod: Math.ceil(10000 / 10), numberOfPeriods: 10, periodFrequency: 3600, cliffDuration: 612 });
  const policy = {
    quoteToken: WETH, partnerRecipient: treasury.address, poolCreationFee: 0n,
    cliffFeeBps: 100, creatorShareOfNonProtocolBps: 5000,
    feeNumberOfPeriods: 0, feePeriodFrequency: 0, feeReductionFactorBps: 0, feeSchedulerMode: 0,
    rateLimiterEnabled: false, rateLimiterFeeIncrementBps: 0, rateLimiterDuration: 0, rateLimiterReferenceAmount: 0n,
    dynamicFeeEnabled: false, maxVolatilityAccumulator: 0, variableFeeControl: 0, dynamicFeeBinStepBps: 0,
    dynamicFeeFilterPeriod: 0, dynamicFeeDecayPeriod: 0, dynamicFeeReductionFactorBps: 0, dynamicFeeBinStepQ64: 0n,
    collectFeeMode: 0, enableFirstSwapWithMinFee: false,
    leftoverReceiver: treasury.address, creatorMigrationFeeShareBps: 5000,
    postMigrationFeeBps: 100, postMigrationCompoundingFeeBps: 0, postMigrationCollectFeeMode: 0,
    liquidityDistribution: {
      partner: treasury.address, partnerUnlockedBps: 500, partnerPermanentLockedBps: 4000,
      creatorPermanentLockedBps: 2000, partnerVesting: lpVest(10), creatorVesting: lpVest(25),
    },
    lockedBaseVesting: vesting.config,
    postMigrationFeeNumberOfPeriods: 0, postMigrationFeePeriodFrequency: 0, postMigrationFeeReductionFactorBps: 0, postMigrationFeeSchedulerMode: 0,
    activationDelay: 0, activationType: 0,
  };
  const result = buildPortableAmmoraV4Config({
    baseDecimals: 9, quoteDecimals: 18, totalSupplyRaw, saleAllocationRaw, lockedBaseRaw,
    start: { price: { numerator: 1n, denominator: 1000000000n } },
    graduation: { price: { numerator: 4n, denominator: 1000000000n } },
    migrationQuoteThreshold: { kind: 'derive' }, migrationQuoteFeeBps: 100n,
    migration: {
      kind: 'concentrated',
      minPrice: { numerator: 1n, denominator: 1000000000n },
      maxPrice: { numerator: 16n, denominator: 1000000000n },
      baseBudgetRaw: saleAllocationRaw / 4n,
      quoteBudgetRaw: parseEther('0.005'),
      maxQuoteSurplusToProtocolRaw: parseEther('0.02'),
    },
    rounding: { sqrtPrice: 'floor', liquidity: 'floor', requiredAmounts: 'ceil', quoteThreshold: 'ceil', maxPriceErrorBps: 100n, maxSaleDustRaw: 1000000n },
  }, policy);
  return { ...result, lockedBaseRaw };
}
const covenant = buildCovenant();
record('covenantPreview', { thresholdWeth: formatEther(covenant.migrationQuoteThreshold), baseThresholdTokens: formatUnits(covenant.migrationBaseThreshold, 9), lockedTokens: formatUnits(covenant.lockedBaseRaw, 9) });

let token, curveAddr, configId;
if (has('launch')) { ({ token, curve: curveAddr, configId } = has('launch')); }
else {
  const built = buildRegisterConfigAndCreateAmmoraV4Launch(covenant.config, covenant.segments, {
    name: 'Aftercurve', symbol: 'ACURVE', metadataURI: 'https://leira-ai.github.io/aftercurve/',
    creatorMetadataURI: '', tokenDecimals: 9, callback: ZERO, callbackData: '0x',
  });
  const tx = await send(0, { to: FACTORY, data: built.data, value: built.value });
  const ev = ammoraLaunchFactoryV4Abi.find((x) => x.name === 'LaunchCreated');
  let created = null;
  for (const lg of tx.receipt.logs) {
    try { const d = decodeEventLog({ abi: [ev], data: lg.data, topics: lg.topics }); if (d.eventName === 'LaunchCreated') created = d.args; } catch { /* other */ }
  }
  if (!created) throw new Error('no LaunchCreated');
  token = created.token; curveAddr = created.curve; configId = created.configId.toString();
  record('launch', { token, curve: curveAddr, configId, hash: tx.hash, block: tx.receipt.blockNumber.toString() });
}
const curve = new AmmoraV4LaunchCurveClient(pub, curveAddr, { launchFactory: FACTORY, feePolicy: FEE_POLICY });
async function trade(i, baseForQuote, amountIn, label, allowPartialFill = false) {
  let q;
  for (let attempt = 0; ; attempt++) {
    try { q = await curve.quoteExactInputAtBlock(amountIn, baseForQuote, await pub.getBlockNumber()); break; }
    catch (e) { if (attempt >= 5) throw e; await sleep(3000); }
  }
  const fill = classifyAmmoraV4ExactInputFill(q, baseForQuote);
  const plan = await curve.planSwapExactInput({
    includedAmountIn: amountIn, baseForQuote, allowPartialFill: allowPartialFill && fill.allowPartialFill,
    slippageBps: 100, recipient: accounts[i].address, deadline: BigInt(Math.floor(Date.now() / 1000) + 1800),
  });
  const approvalHash = await approveExact(i, plan.approvalRequirement.token, plan.approvalRequirement.spender, plan.approvalRequirement.amount);
  const tx = await send(i, plan.transaction);
  record(label, { amountIn: amountIn.toString(), quoteOut: plan.quote.amountOut.toString(), fee: plan.quote.fee.toString(), fillKind: fill.kind, consumed: fill.consumedAmountIn.toString(), refundable: fill.refundableAmountIn.toString(), approvalHash, hash: tx.hash });
  return plan;
}
if (!has('buy') && !has('thirdPartyFill')) {
  const st0 = await curve.getStateAtBlock(await pub.getBlockNumber());
  if (st0.quoteReserve > st0.migrationQuoteThreshold / 2n) {
    record('thirdPartyFill', { quoteReserve: st0.quoteReserve.toString(), threshold: st0.migrationQuoteThreshold.toString(), note: 'curve was filled by third parties before the proof buy; skipping buy/sell and closing with the final buy' });
  } else {
    const buyPlan = await trade(0, false, parseEther('0.002'), 'buy');
    await trade(0, true, buyPlan.quote.amountOut / 4n, 'sell');
  }
}
let state = await curve.getStateAtBlock(await pub.getBlockNumber());
record('stateBeforeFinal', { status: state.status, quoteReserve: state.quoteReserve.toString(), threshold: state.migrationQuoteThreshold.toString() });
if (state.status === 1 && !has('finalBuy')) {
  await trade(0, false, parseEther('0.025'), 'finalBuy', true);
  state = await curve.getStateAtBlock(await pub.getBlockNumber());
  record('stateAfterFinal', { status: state.status, quoteReserve: state.quoteReserve.toString() });
}
let migrationReceipt = null;
if (!has('migrate')) {
  const head = await pub.getBlockNumber();
  const plan = await curve.planMigrateAtBlock(head);
  const tx = await send(0, plan.transaction);
  migrationReceipt = tx.receipt;
  state = await curve.getStateAtBlock(await pub.getBlockNumber());
  record('migrate', { hash: tx.hash, block: tx.receipt.blockNumber.toString(), status: state.status, canonicalPool: state.canonicalPool, logs: tx.receipt.logs.map((l) => ({ address: l.address, topics: l.topics })) });
} else {
  for (let attempt = 0; ; attempt++) {
    state = await curve.getStateAtBlock(await pub.getBlockNumber());
    if (state.status === 3 || attempt >= 8) break;
    await sleep(3000);
  }
  migrationReceipt = await pub.getTransactionReceipt({ hash: has('migrate').hash });
  record('stateAfterMigrate', { status: state.status, canonicalPool: state.canonicalPool });
}
const pool = state.canonicalPool;
try {
  const poolState = await new ARLClient(pub, pool, 'concentrated').getPoolState();
  record(has('poolStateError') ? 'poolStateVerified' : 'poolState', { reserveBase: poolState.reserveBase.toString(), reserveQuote: poolState.reserveQuote.toString(), currentFeeBps: poolState.currentFeeBps });
} catch (e) { record('poolStateError', { error: e.shortMessage || e.message }); }
try {
  const q = await new ARLClient(pub, pool, 'concentrated').quoteExactInput(WETH, parseEther('0.001'));
  record('arlQuote', { amountOut: q.amountOut.toString() });
} catch (e) { record(has('arlQuoteError') && pool !== ZERO ? 'arlQuoteVerifiedError' : 'arlQuoteError', { pool, error: e.shortMessage || e.message }); }

// Vesting escrow created by graduation.
const lockClient = new AmmoraTokenLockClient(pub, giwaSepoliaTokenLockDeployment);
let lockAddr = has('vestingEscrow')?.lock;
if (!lockAddr) {
  const migBlock = await pub.getBlock({ blockNumber: migrationReceipt.blockNumber });
  try {
    const parsed = parseAmmoraLaunchVestingCreatedReceipt(migrationReceipt, {
      adapter: state.graduationAdapter, factory: giwaSepoliaTokenLockDeployment.factory,
      curve: curveAddr, creator: creator.address, token,
      config: covenant.config.lockedBaseVesting, graduationTimestamp: migBlock.timestamp,
    });
    lockAddr = parsed.lock;
    record('vestingEscrow', { lock: lockAddr, totalAmount: parsed.totalAmount.toString(), recipient: parsed.recipient });
  } catch (e) { record('vestingEscrowParseError', { error: e.shortMessage || e.message }); }
}
if (lockAddr) {
  let lockState; for (let a=0;;a++){ try{ lockState = await lockClient.readAtBlock(lockAddr, await pub.getBlockNumber()); break; }catch(e){ if(a>=8) throw e; await sleep(3000);} }
  record('vestingState', { total: lockState.totalAmount.toString(), claimed: lockState.totalClaimed.toString(), claimable: lockState.claimable.toString(), cliffTime: lockState.cliffTime.toString() });
  if (!has('vestingClaim')) {
    const waitMs = Number(lockState.cliffTime) * 1000 - Date.now() + 8000;
    if (waitMs > 0) { console.log('waiting for cliff ms', waitMs); await sleep(Math.min(waitMs, 180000)); }
    lockState = await lockClient.readAtBlock(lockAddr, await pub.getBlockNumber());
    if (lockState.claimable > 0n) {
      const plan = await lockClient.planClaimAtBlock({ lock: lockAddr, caller: creator.address, blockNumber: await pub.getBlockNumber(), maximumAmount: lockState.claimable });
      const tx = await send(0, plan.transaction);
      record('vestingClaim', { amount: plan.amount.toString(), hash: tx.hash });
    } else record('vestingClaimSkipped', { claimable: '0' });
  }
}
// Fee claims: creator and treasury separately.
for (const [i, label] of [[0, 'creator'], [1, 'treasury']]) {
  const claimable = await pub.readContract({ address: state.feeVault, abi: feeVaultAbi, functionName: 'claimable', args: [WETH, accounts[i].address] });
  record(`feeClaimable-${label}`, { wethRaw: claimable.toString(), weth: formatEther(claimable) });
  if (claimable > 0n && !has(`feeClaim-${label}`)) {
    const data = encodeFunctionData({ abi: feeVaultAbi, functionName: 'claimFor', args: [WETH, accounts[i].address, accounts[i].address] });
    const tx = await send(i, { to: state.feeVault, data });
    record(`feeClaim-${label}`, { amountRaw: claimable.toString(), hash: tx.hash });
  }
}
// Separate team lock funded by creator, claimed by treasury after cliff.
if (!has('teamLockClaim')) {
  const total = parseUnits('1000', 9);
  const cliff = total / 10n, per = (total - cliff) / 9n;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const salt = '0x' + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
  let teamLock = has('teamLock')?.lock;
  for (let step = 0; step < 6 && !teamLock; step++) {
    const plan = await lockClient.planCreateAtBlock({
      token, recipient: treasury.address, caller: creator.address,
      parameters: {
        vestingStartTime: now, cliffTime: now + 60n, frequency: 600n,
        cliffUnlockAmount: cliff, amountPerPeriod: per, numberOfPeriods: 9,
        updateRecipientMode: 0, cancelMode: 0, metadataHash: '0x' + '00'.repeat(32),
      }, userSalt: salt, blockNumber: await pub.getBlockNumber(),
    });
    const tx = await send(0, plan.transaction);
    record(`teamLockStep${step}`, { status: plan.status, lock: plan.lock, hash: tx.hash });
    if (plan.status === 'READY') { teamLock = plan.lock; record('teamLock', { lock: teamLock, total: total.toString() }); }
  }
  if (teamLock) {
    console.log('waiting 70s for team lock cliff'); await sleep(70000);
    const st = await lockClient.readAtBlock(teamLock, await pub.getBlockNumber());
    record('teamLockState', { claimable: st.claimable.toString(), total: st.totalAmount.toString() });
    if (st.claimable > 0n) {
      const plan = await lockClient.planClaimAtBlock({ lock: teamLock, caller: treasury.address, blockNumber: await pub.getBlockNumber(), maximumAmount: st.claimable });
      const tx = await send(1, plan.transaction);
      record('teamLockClaim', { amount: plan.amount.toString(), hash: tx.hash });
    }
  }
}
// Leftover to treasury (covenant leftover receiver), best effort with honest record.
if (!has('leftover') && !has('leftoverError')) {
  try {
    const plan = await curve.planWithdrawLeftover(treasury.address);
    const tx = await send(1, plan.transaction);
    record('leftover', { hash: tx.hash });
  } catch (e) { record('leftoverError', { error: e.shortMessage || e.message }); }
}
state = await curve.getStateAtBlock(await pub.getBlockNumber());
const finalBalances = [];
for (let i = 0; i < 2; i++) {
  finalBalances.push({
    address: accounts[i].address,
    eth: formatEther(await pub.getBalance({ address: accounts[i].address })),
    weth: formatEther(await pub.readContract({ address: WETH, abi: erc20Abi, functionName: 'balanceOf', args: [accounts[i].address] })),
    token: formatUnits(await pub.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [accounts[i].address] }), 9),
  });
}
record('final', { status: state.status, canonicalPool: state.canonicalPool, balances: finalBalances });
proof.token = token; proof.curve = curveAddr; proof.configId = configId;
proof.creator = creator.address; proof.treasury = treasury.address;
proof.lock = lockAddr || null; proof.pool = pool;
writeFileSync(proofPath, JSON.stringify(proof, null, 2));
console.log('PROOF_WRITTEN scripts/proof.json');
