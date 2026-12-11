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
  waiting: 'Waiting for graduation',
  active: 'Active',
  fulfilled: 'Fulfilled',
  unlocked: 'Unlocked on schedule',
  unsupported: 'Not supported by SDK',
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
    rows.push(row('feeRecipient', 'Fee recipient immutable', 'waiting',
      'Config not read yet. The recipient is fixed in the immutable Config; read it to verify.', 'Waiting for Config read'));
  } else if (isSet(facts.partnerRecipient)) {
    rows.push(row('feeRecipient', 'Fee recipient immutable', 'active',
      `Partner recipient ${facts.partnerRecipient} is fixed in the Config. Creator takes ${pct(facts.creatorSharePct)} of non-protocol fees.`));
  } else {
    rows.push(row('feeRecipient', 'Fee recipient immutable', 'promised',
      `No partner recipient set in Config. Creator share is ${pct(facts.creatorSharePct)} of non-protocol fees.`));
  }

  // 2. LP permanent lock: executes at migration, then never unlocks.
  if (!facts) {
    rows.push(row('lpLock', 'LP permanent lock', 'waiting', 'Config not read yet.', 'Waiting for Config read'));
  } else if (facts.lpLockedPct <= 0) {
    rows.push(row('lpLock', 'LP permanent lock', 'unsupported',
      '0% of graduated LP is permanently locked in this Config.', 'Not promised'));
  } else if (!migrated) {
    rows.push(row('lpLock', 'LP permanent lock', 'waiting',
      `${pct(facts.lpLockedPct)} of graduated LP locks permanently when migration executes.`));
  } else {
    rows.push(row('lpLock', 'LP permanent lock', 'fulfilled',
      `${pct(facts.lpLockedPct)} of graduated LP was permanently locked by the migration transaction. It has no unlock date.`));
  }

  // 3. LP vesting: schedule starts at migration. The token lock read in the
  // vesting center is the team escrow, not the LP vesting position, so this
  // row never borrows its numbers.
  if (!facts) {
    rows.push(row('lpVesting', 'LP vesting', 'waiting', 'Config not read yet.', 'Waiting for Config read'));
  } else if (facts.lpVestingPct <= 0) {
    rows.push(row('lpVesting', 'LP vesting', 'unsupported',
      '0% of graduated LP vests in this Config.', 'Not promised'));
  } else if (!migrated) {
    rows.push(row('lpVesting', 'LP vesting', 'waiting',
      `${pct(facts.lpVestingPct)} of graduated LP vests on the Config schedule after migration.`));
  } else {
    rows.push(row('lpVesting', 'LP vesting', 'active',
      `${pct(facts.lpVestingPct)} of graduated LP is vesting on the Config schedule since migration.`));
  }

  // 4. Team escrow: created by the graduation adapter; the lock state, when
  // read for this token, is the proof of where the schedule stands.
  if (!facts) {
    rows.push(row('teamEscrow', 'Team vesting escrow', 'waiting', 'Config not read yet.', 'Waiting for Config read'));
  } else if (facts.lockedPctOfSupply <= 0) {
    rows.push(row('teamEscrow', 'Team vesting escrow', 'unsupported',
      'No team allocation is escrowed in this Config.', 'Not promised'));
  } else if (!migrated) {
    rows.push(row('teamEscrow', 'Team vesting escrow', 'waiting',
      `${pct(facts.lockedPctOfSupply)} of supply is escrowed for the creator at graduation, cliff then periods.`));
  } else if (lockState && (lockState.completed || (lockState.totalAmount > 0n && lockState.totalClaimed >= lockState.totalAmount))) {
    rows.push(row('teamEscrow', 'Team vesting escrow', 'unlocked',
      'Escrow schedule completed: the full locked amount has been claimed.'));
  } else if (lockState && lockState.claimable > 0n) {
    rows.push(row('teamEscrow', 'Team vesting escrow', 'unlocked',
      `${lockState.claimable.toString()} raw units are claimable now under the schedule; the rest stays locked.`));
  } else if (lockState?.cancelled) {
    rows.push(row('teamEscrow', 'Team vesting escrow', 'active',
      'Escrow lock read on chain reports cancelled. Read the lock board for the exact amounts.'));
  } else {
    rows.push(row('teamEscrow', 'Team vesting escrow', 'active',
      lockState
        ? 'Escrow is vesting; nothing is claimable at the last lock read.'
        : 'Escrow was created at migration. Read the token lock to see the live schedule.'));
  }

  // 5. Fee claim: fees accrue to fixed recipients; claimable rows are read
  // per wallet, so without a wallet this stays honestly unmeasured.
  const due = (claimable ?? []).filter((r) => r.weth > 0n || r.token > 0n);
  if (curveStatus === undefined || curveStatus === 0) {
    rows.push(row('feeClaim', 'Fee claim', 'promised',
      'Fees accrue to the Config recipients once trading starts.'));
  } else if (due.length) {
    rows.push(row('feeClaim', 'Fee claim', 'active',
      due.map((r) => `${r.label}: ${r.weth.toString()} raw WETH, ${r.token.toString()} raw token claimable`).join('; ') + '.'));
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
    rows.push(row('swapPool', 'Swap in graduated pool', 'waiting',
      'No graduated pool exists until migration executes.'));
  } else {
    rows.push(row('swapPool', 'Swap in graduated pool', 'unsupported',
      `Pool ${isSet(curveState?.canonicalPool) ? curveState!.canonicalPool : '(address unread)'} is readable here, but SDK 0.4.2 refuses its factory as unsupported on chain 91342, so swapping is not offered.`));
  }

  return rows;
}
