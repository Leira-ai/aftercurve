/**
 * Promise status engine: pure function, no chain reads.
 * Every status is derived only from state the caller already read on chain:
 * Config facts, curve state, token lock state and fee claimable rows.
 * It never upgrades a promise on hope: no facts read means "waiting",
 * a zero allocation means the promise was never made ("unsupported" with a
 * "Not promised" label), and graduated pool swapping stays "unsupported"
 * while the SDK 0.4.2 catalog refuses the auto-route concentrated factory.
 */

export type PromiseStatus = 'promised' | 'waiting' | 'active' | 'fulfilled' | 'unlocked' | 'unsupported';
export type PromiseKey = 'feeRecipient' | 'lpLock' | 'lpVesting' | 'teamEscrow' | 'feeClaim' | 'swapPool';

export type PromiseRow = {
  key: PromiseKey;
  label: string;
  status: PromiseStatus;
  statusLabel: string;
  detail: string;
};

export type StatusFacts = {
  lpLockedPct: number;
  lpVestingPct: number;
  lpUnlockedPct: number;
  lockedPctOfSupply: number;
  creatorSharePct: number;
  hasCovenant: boolean;
  partnerRecipient?: string;
};

export type StatusCurve = { status: number; canonicalPool?: string } | null | undefined;
export type StatusLock = {
  totalAmount: bigint;
  totalClaimed: bigint;
  claimable: bigint;
  completed?: boolean;
  cancelled?: boolean;
} | null | undefined;
export type StatusClaimRow = { label: string; weth: bigint; token: bigint };

export const STATUS_LABEL: Record<PromiseStatus, string> = {
  promised: 'Promised',
  waiting: 'Waiting for pool to open',
  active: 'Active',
  fulfilled: 'Fulfilled',
  unlocked: 'Unlocked on schedule',
  unsupported: 'Not offered here yet',
};

const ZERO = '0x0000000000000000000000000000000000000000';
const isSet = (a?: string) => !!a && a.toLowerCase() !== ZERO;
const pct = (n: number) => `${Number(n.toFixed(2))}%`;

function row(key: PromiseKey, label: string, status: PromiseStatus, detail: string, statusLabel?: string): PromiseRow {
  return { key, label, status, statusLabel: statusLabel ?? STATUS_LABEL[status], detail };
}

export function promiseStatuses(input: {
  facts?: StatusFacts | null;
  curveState?: StatusCurve;
  lockState?: StatusLock;
  claimable?: StatusClaimRow[] | null;
}): PromiseRow[] {
  const { facts, curveState, lockState, claimable } = input;
  const curveStatus = curveState?.status;
  const migrated = curveStatus === 3;
  const trading = curveStatus === 1 || curveStatus === 2;
  const rows: PromiseRow[] = [];

  // 1. Fee recipient immutable: bound in the Config at registration, so it is
  // active from the first trade, not something graduation switches on.
  if (!facts) {
    rows.push(row('feeRecipient', 'Fee recipient cannot change', 'waiting',
      'Config not read yet. The recipient is fixed in the immutable Config; read it to verify.', 'Launch rules could not be read yet'));
  } else if (isSet(facts.partnerRecipient)) {
    rows.push(row('feeRecipient', 'Fee recipient cannot change', 'active',
      `Partner recipient ${facts.partnerRecipient} is fixed in the Config. Creator takes ${pct(facts.creatorSharePct)} of trading fees.`));
  } else {
    rows.push(row('feeRecipient', 'Fee recipient cannot change', 'promised',
      `No partner recipient set in Config. Creator share is ${pct(facts.creatorSharePct)} of trading fees.`));
  }

  // 2. LP permanent lock: executes at migration, then never unlocks.
  if (!facts) {
    rows.push(row('lpLock', 'Liquidity locked for good', 'waiting', 'Config not read yet.', 'Launch rules could not be read yet'));
  } else if (facts.lpLockedPct <= 0) {
    rows.push(row('lpLock', 'Liquidity locked for good', 'unsupported',
      '0% of pool liquidity is locked for good in these launch rules.', 'Not promised'));
  } else if (!migrated) {
    rows.push(row('lpLock', 'Liquidity locked for good', 'waiting',
      `${pct(facts.lpLockedPct)} of pool liquidity locks for good when the pool opens.`));
  } else {
    rows.push(row('lpLock', 'Liquidity locked for good', 'fulfilled',
      `${pct(facts.lpLockedPct)} of pool liquidity was locked for good by the pool opening transaction. It has no unlock date.`));
  }

  // 3. LP vesting: schedule starts at migration. The token lock read in the
  // vesting center is the team escrow, not the LP vesting position, so this
  // row never borrows its numbers.
  if (!facts) {
    rows.push(row('lpVesting', 'Liquidity released over time', 'waiting', 'Config not read yet.', 'Launch rules could not be read yet'));
  } else if (facts.lpVestingPct <= 0) {
    rows.push(row('lpVesting', 'Liquidity released over time', 'unsupported',
      '0% of pool liquidity is released over time in these launch rules.', 'Not promised'));
  } else if (!migrated) {
    rows.push(row('lpVesting', 'Liquidity released over time', 'waiting',
      `${pct(facts.lpVestingPct)} of pool liquidity is released over time after the pool opens.`));
  } else {
    rows.push(row('lpVesting', 'Liquidity released over time', 'active',
      `${pct(facts.lpVestingPct)} of pool liquidity has been releasing over time since the pool opened.`));
  }

  // 4. Team escrow: created by the graduation adapter; the lock state, when
  // read for this token, is the proof of where the schedule stands.
  if (!facts) {
    rows.push(row('teamEscrow', 'Team share held back', 'waiting', 'Config not read yet.', 'Launch rules could not be read yet'));
  } else if (facts.lockedPctOfSupply <= 0) {
    rows.push(row('teamEscrow', 'Team share held back', 'unsupported',
      'No team allocation is escrowed in this Config.', 'Not promised'));
  } else if (!migrated) {
    rows.push(row('teamEscrow', 'Team share held back', 'waiting',
      `${pct(facts.lockedPctOfSupply)} of supply is held back for the creator when the pool opens, first unlock then periods.`));
  } else if (lockState && (lockState.completed || (lockState.totalAmount > 0n && lockState.totalClaimed >= lockState.totalAmount))) {
    rows.push(row('teamEscrow', 'Team share held back', 'unlocked',
      'Unlock schedule completed: the full held back amount has been claimed.'));
  } else if (lockState && lockState.claimable > 0n) {
    rows.push(row('teamEscrow', 'Team share held back', 'unlocked',
      'Some held back tokens are claimable now under the schedule. The rest stays locked. See the unlock schedule for the amount.'));
  } else if (lockState?.cancelled) {
    rows.push(row('teamEscrow', 'Team share held back', 'active',
      'The lock read on chain reports cancelled. Read the unlock board for the exact amounts.'));
  } else {
    rows.push(row('teamEscrow', 'Team share held back', 'active',
      lockState
        ? 'Tokens are unlocking on schedule. Nothing is claimable at the last read.'
        : 'The lock was created when the pool opened. Read the unlock schedule to see it live.'));
  }

  // 5. Fee claim: fees accrue to fixed recipients; claimable rows are read
  // per wallet, so without a wallet this stays honestly unmeasured.
  const due = (claimable ?? []).filter((r) => r.weth > 0n || r.token > 0n);
  if (curveStatus === undefined || curveStatus === 0) {
    rows.push(row('feeClaim', 'Fee claim', 'promised',
      'Fees accrue to the Config recipients once trading starts.'));
  } else if (due.length) {
    rows.push(row('feeClaim', 'Fee claim', 'active',
      due.map((r) => r.label === 'you' ? 'you have fees claimable' : `the ${r.label} has fees claimable`).join('; ') + '. Amounts are on the Fees and wallet page.'));
  } else if (claimable) {
    rows.push(row('feeClaim', 'Fee claim', 'active',
      'Fee vault read: nothing claimable for the checked wallets yet.'));
  } else {
    rows.push(row('feeClaim', 'Fee claim', 'active',
      trading || migrated
        ? 'Fees are accruing to the Config recipients. Connect a wallet to read claimable amounts.'
        : 'Fees accrue to the Config recipients.'));
  }

  // 6. Graduated pool swap: readable, not tradable here while the SDK
  // catalog refuses the auto-route concentrated factory on chain 91342.
  if (!migrated) {
    rows.push(row('swapPool', 'Swap in opened pool', 'waiting',
      'No pool exists until it opens.'));
  } else {
    rows.push(row('swapPool', 'Swap in opened pool', 'unsupported',
      `Pool ${isSet(curveState?.canonicalPool) ? curveState!.canonicalPool : '(address not read yet)'} is readable here, but swapping in it is not offered yet.`));
  }

  return rows;
}
