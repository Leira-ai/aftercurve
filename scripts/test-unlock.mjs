import assert from 'node:assert';
import { buildUnlockIcs, unlockBoard, unlockReminderText, unlockSchedule } from '../src/unlock.ts';

// Cliff 100 at t=1000, then 9 periods of 100 every 600s, end at 6400.
const lock = {
  totalAmount: 1000n, totalClaimed: 0n, claimable: 0n,
  vestingStartTime: 900n, cliffTime: 1000n, frequency: 600n, numberOfPeriods: 9,
  cliffUnlockAmount: 100n, amountPerPeriod: 100n, endTime: 6400n,
  completed: false, cancelled: false,
};

const schedule = unlockSchedule(lock);
assert.equal(schedule.length, 10);
assert.deepEqual(schedule[0], { time: 1000, amount: 100n, kind: 'cliff', cumulative: 100n });
assert.equal(schedule[1].time, 1600); // anchored so last period lands on endTime
assert.equal(schedule[9].time, 6400);
assert.equal(schedule[9].cumulative, 1000n);

// Before cliff: everything remaining, next unlock is the cliff.
let board = unlockBoard(lock, { nowSec: 500, totalSupply: 20000n });
assert.equal(board.remaining, 1000n);
assert.equal(board.nextUnlock.kind, 'cliff');
assert.equal(board.nextUnlock.time, 1000);
assert.equal(board.pctOfSupply, 5);
assert.equal(board.remainingPctOfSupply, 5);
assert.equal(board.scheduleComplete, false);

// Cliff claimable, one period claimed: next is the following period.
board = unlockBoard({ ...lock, totalClaimed: 100n, claimable: 100n }, { nowSec: 1700, totalSupply: 20000n });
assert.equal(board.remaining, 800n);
assert.equal(board.claimedPct, 10);
assert.equal(board.claimablePct, 10);
assert.equal(board.remainingPct, 80);
assert.equal(board.remainingPctOfSupply, 4);
assert.equal(board.nextUnlock.time, 2200);
assert.equal(board.nextUnlock.amount, 100n);

// Fully claimed: complete, no next unlock, nothing remaining.
board = unlockBoard({ ...lock, totalClaimed: 1000n, completed: true }, { nowSec: 7000 });
assert.equal(board.scheduleComplete, true);
assert.equal(board.nextUnlock, null);
assert.equal(board.remaining, 0n);
assert.equal(board.pctOfSupply, null); // supply unknown stays unknown

// Past end but unclaimed: claimable covers all, no future unlock invented.
board = unlockBoard({ ...lock, claimable: 1000n }, { nowSec: 7000 });
assert.equal(board.nextUnlock, null);
assert.equal(board.remaining, 0n);

// No cliff amount and no endTime: periods anchor on cliffTime.
const noCliff = { ...lock, cliffUnlockAmount: 0n, endTime: 0n, numberOfPeriods: 2, totalAmount: 200n };
assert.deepEqual(unlockSchedule(noCliff).map((e) => e.time), [1600, 2200]);

// Cancelled flag passes through untouched.
assert.equal(unlockBoard({ ...lock, cancelled: true }, { nowSec: 500 }).cancelled, true);

// ICS: valid envelope, UTC times, escaped text, covenant URL inside.
const ics = buildUnlockIcs({
  name: 'Aftercurve, Inc; test', symbol: 'ACURVE', amountText: '100',
  unlockTimeSec: 1000, url: 'https://leira-ai.github.io/aftercurve/#covenant/token=0x1',
  uid: 'unlock-acurve-1000@aftercurve', nowSec: 500,
});
assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
assert.ok(ics.includes('DTSTART:19700101T001640Z'));
assert.ok(ics.includes('DTEND:19700101T004640Z'));
assert.ok(ics.includes('SUMMARY:ACURVE unlock: 100 ACURVE'));
assert.ok(ics.includes('Aftercurve\\, Inc\\; test'));
assert.ok(ics.includes('URL:https://leira-ai.github.io/aftercurve/#covenant/token=0x1'));
assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));

const reminder = unlockReminderText({
  name: 'Aftercurve', symbol: 'ACURVE', amountText: '100', unlockTimeSec: 1000,
  url: 'https://leira-ai.github.io/aftercurve/#covenant/token=0x1',
});
assert.ok(reminder.includes('100 ACURVE') && reminder.includes('1970-01-01T00:16:40.000Z'));

console.log('test-unlock OK', { entries: schedule.length, next: board.nextUnlock });
