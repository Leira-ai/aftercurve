/**
 * Unlock board math: pure functions over a token lock state already read
 * on chain, plus Config facts for the share of supply. No chain reads,
 * no holder data, so nothing here claims holder concentration.
 *
 * Schedule semantics: cliff amount unlocks at cliffTime, then
 * amountPerPeriod each frequency for numberOfPeriods. Period times are
 * anchored so the last period lands on the contract endTime when it is
 * set, which matches either cliff-anchored or start-anchored schedules.
 */

export type UnlockLock = {
  totalAmount: bigint;
  totalClaimed: bigint;
  claimable: bigint;
  cliffTime: bigint | number;
  vestingStartTime?: bigint | number;
  frequency: bigint | number;
  numberOfPeriods: number;
  cliffUnlockAmount?: bigint;
  amountPerPeriod?: bigint;
  endTime: bigint | number;
  completed?: boolean;
  cancelled?: boolean;
};

export type UnlockEntry = { time: number; amount: bigint; kind: 'cliff' | 'period'; cumulative: bigint };

export type UnlockBoard = {
  total: bigint;
  claimed: bigint;
  claimable: bigint;
  /** Still locked after claimed and currently claimable amounts. */
  remaining: bigint;
  cliffTime: number;
  endTime: number;
  nextUnlock: UnlockEntry | null;
  claimedPct: number;
  claimablePct: number;
  remainingPct: number;
  /** Lock total as percent of supply, null when supply is unknown. */
  pctOfSupply: number | null;
  /** Still-locked remainder as percent of supply, null when unknown. */
  remainingPctOfSupply: number | null;
  scheduleComplete: boolean;
  cancelled: boolean;
};

const num = (v: bigint | number | undefined) => (v === undefined ? 0 : Number(v));
const sharePct = (part: bigint, whole: bigint) =>
  whole > 0n ? Number((part * 10000n) / whole) / 100 : 0;

export function unlockSchedule(lock: UnlockLock): UnlockEntry[] {
  const cliffTime = num(lock.cliffTime);
  const frequency = num(lock.frequency);
  const periods = Math.max(0, Math.floor(lock.numberOfPeriods || 0));
  const endTime = num(lock.endTime);
  const cliffAmount = lock.cliffUnlockAmount ?? 0n;
  const perPeriod = lock.amountPerPeriod ?? 0n;
  const entries: UnlockEntry[] = [];
  let cumulative = 0n;
  if (cliffAmount > 0n) {
    cumulative += cliffAmount;
    entries.push({ time: cliffTime, amount: cliffAmount, kind: 'cliff', cumulative });
  }
  for (let i = 1; i <= periods; i++) {
    if (perPeriod <= 0n) break;
    const time = endTime > 0 && frequency > 0
      ? endTime - (periods - i) * frequency
      : cliffTime + i * frequency;
    cumulative += perPeriod;
    entries.push({ time, amount: perPeriod, kind: 'period', cumulative });
  }
  return entries.sort((a, b) => a.time - b.time);
}

export function unlockBoard(
  lock: UnlockLock,
  opts: { nowSec?: number; totalSupply?: bigint } = {},
): UnlockBoard {
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const total = lock.totalAmount;
  const claimed = lock.totalClaimed;
  const claimable = lock.claimable;
  const vested = claimed + claimable;
  const remaining = total > vested ? total - vested : 0n;
  const schedule = unlockSchedule(lock);
  // Next unlock is the first scheduled entry that vests more than the chain
  // already reports as claimed plus claimable, and is still in the future.
  const nextUnlock = schedule.find((e) => e.cumulative > vested && e.time > nowSec) ?? null;
  const supply = opts.totalSupply && opts.totalSupply > 0n ? opts.totalSupply : null;
  return {
    total,
    claimed,
    claimable,
    remaining,
    cliffTime: num(lock.cliffTime),
    endTime: num(lock.endTime),
    nextUnlock,
    claimedPct: sharePct(claimed, total),
    claimablePct: sharePct(claimable, total),
    remainingPct: sharePct(remaining, total),
    pctOfSupply: supply ? sharePct(total, supply) : null,
    remainingPctOfSupply: supply ? sharePct(remaining, supply) : null,
    scheduleComplete: !!lock.completed || (total > 0n && claimed >= total),
    cancelled: !!lock.cancelled,
  };
}

const icsEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsTime = (sec: number) => new Date(sec * 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export function unlockReminderText(input: {
  name: string;
  symbol: string;
  amountText: string;
  unlockTimeSec: number;
  url: string;
}): string {
  const when = new Date(input.unlockTimeSec * 1000).toISOString();
  return `Aftercurve unlock reminder: ${input.amountText} ${input.symbol} (${input.name}) unlocks at ${when} UTC. Covenant: ${input.url}`;
}

/** RFC 5545 calendar file for one unlock, no backend and no account. */
export function buildUnlockIcs(input: {
  name: string;
  symbol: string;
  amountText: string;
  unlockTimeSec: number;
  url: string;
  uid: string;
  nowSec?: number;
}): string {
  const start = input.unlockTimeSec;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Aftercurve//Unlock Reminder//EN',
    'BEGIN:VEVENT',
    `UID:${icsEscape(input.uid)}`,
    `DTSTAMP:${icsTime(input.nowSec ?? Math.floor(Date.now() / 1000))}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(start + 1800)}`,
    `SUMMARY:${icsEscape(`${input.symbol} unlock: ${input.amountText} ${input.symbol}`)}`,
    `DESCRIPTION:${icsEscape(`${input.amountText} ${input.symbol} (${input.name}) unlocks under its Aftercurve Graduation Covenant. Covenant page: ${input.url}`)}`,
    `URL:${input.url}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape(`${input.symbol} unlock in 15 minutes`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}
