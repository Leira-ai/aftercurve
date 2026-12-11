import assert from 'node:assert';
import { promiseStatuses } from '../src/status.ts';
import { buildCovenantUrl, parseCovenantLink } from '../src/link.ts';
import { creatorAnalytics } from '../src/analytics.ts';
import { isNonZeroAddress, sanitizeStoredTreasury, ZERO_ADDRESS } from '../src/address.ts';

const PARTNER = '0x1Db6CbD44eb1b5fC429df122Fd2f7bD40BA283b7';
const POOL = '0x00000000000000000000000000000000000000aa';
const facts = {
  lpLockedPct: 60, lpVestingPct: 35, lpUnlockedPct: 5, lockedPctOfSupply: 5,
  creatorSharePct: 50, hasCovenant: true, partnerRecipient: PARTNER,
};
const byKey = (rows) => Object.fromEntries(rows.map((r) => [r.key, r]));

// Trading on curve: recipient already active, graduation promises waiting.
let rows = byKey(promiseStatuses({ facts, curveState: { status: 1 }, claimable: null }));
assert.equal(rows.feeRecipient.status, 'active');
assert.equal(rows.lpLock.status, 'waiting');
assert.equal(rows.lpVesting.status, 'waiting');
assert.equal(rows.teamEscrow.status, 'waiting');
assert.equal(rows.feeClaim.status, 'active');
assert.equal(rows.swapPool.status, 'waiting');

// Ready to migrate is still waiting, nothing executes early.
rows = byKey(promiseStatuses({ facts, curveState: { status: 2 }, claimable: [] }));
assert.equal(rows.lpLock.status, 'waiting');
assert.ok(rows.feeClaim.detail.includes('nothing claimable'));

// Migrated: lock fulfilled, vesting and escrow active, swap unsupported.
rows = byKey(promiseStatuses({
  facts, curveState: { status: 3, canonicalPool: POOL },
  claimable: [{ label: 'creator', weth: 10n, token: 0n }],
}));
assert.equal(rows.lpLock.status, 'fulfilled');
assert.equal(rows.lpVesting.status, 'active');
assert.equal(rows.teamEscrow.status, 'active');
assert.ok(rows.feeClaim.detail.includes('has fees claimable'));
assert.equal(rows.swapPool.status, 'unsupported');
assert.ok(rows.swapPool.detail.includes(POOL));

// Escrow unlock transitions come only from the lock read.
const lock = (over) => ({ totalAmount: 1000n, totalClaimed: 0n, claimable: 0n, ...over });
rows = byKey(promiseStatuses({ facts, curveState: { status: 3, canonicalPool: POOL }, lockState: lock({ claimable: 100n }) }));
assert.equal(rows.teamEscrow.status, 'unlocked');
rows = byKey(promiseStatuses({ facts, curveState: { status: 3, canonicalPool: POOL }, lockState: lock({ totalClaimed: 1000n }) }));
assert.equal(rows.teamEscrow.status, 'unlocked');
assert.ok(rows.teamEscrow.detail.includes('completed'));
rows = byKey(promiseStatuses({ facts, curveState: { status: 3, canonicalPool: POOL }, lockState: lock({ cancelled: true }) }));
assert.equal(rows.teamEscrow.status, 'active');
assert.ok(rows.teamEscrow.detail.includes('cancelled'));

// Zero allocations were never promised; missing facts never upgrade.
const empty = { lpLockedPct: 0, lpVestingPct: 0, lpUnlockedPct: 100, lockedPctOfSupply: 0, creatorSharePct: 90, hasCovenant: false, partnerRecipient: '0x0000000000000000000000000000000000000000' };
rows = byKey(promiseStatuses({ facts: empty, curveState: { status: 3, canonicalPool: POOL } }));
assert.equal(rows.lpLock.statusLabel, 'Not promised');
assert.equal(rows.lpVesting.statusLabel, 'Not promised');
assert.equal(rows.teamEscrow.statusLabel, 'Not promised');
assert.equal(rows.feeRecipient.status, 'promised');
rows = byKey(promiseStatuses({ facts: null, curveState: null }));
assert.equal(rows.feeRecipient.status, 'waiting');
assert.equal(rows.lpLock.status, 'waiting');
assert.equal(rows.feeClaim.status, 'promised');
assert.equal(rows.swapPool.status, 'waiting');

// Covenant link round trip, every accepted form, junk rejected.
const link = { token: '0xdFD5CD0ED1C30FD81768863de2dDeB1CccD63AEc', curve: '0x7dDDFD949Bf97DE4f06d92ac363e99b1Fe188e35', configId: '186' };
const url = buildCovenantUrl('https://leira-ai.github.io/aftercurve/', link);
assert.ok(url.startsWith('https://leira-ai.github.io/aftercurve/#covenant/'));
assert.deepEqual(parseCovenantLink(new URL(url).hash), link);
assert.deepEqual(parseCovenantLink(`#covenant?token=${link.token}&curve=${link.curve}&config=186`), link);
assert.deepEqual(parseCovenantLink(`#?token=${link.token}&curve=${link.curve}&config=186`), link);
assert.deepEqual(parseCovenantLink('', `?token=${link.token}&curve=${link.curve}&config=186`), link);
assert.equal(parseCovenantLink('#discover'), null);
assert.equal(parseCovenantLink('#covenant/token=0x123&curve=' + link.curve), null);
assert.equal(parseCovenantLink(`#covenant/token=${link.token}&curve=${link.curve}&config=abc`), null);
assert.deepEqual(parseCovenantLink(`#covenant/token=${link.token}&curve=${link.curve}`), { ...link, configId: '' });

// Creator analytics: window label, average score denominator, stage split.
const scored = { lpLockedPct: 60, lpVestingPct: 35, lpUnlockedPct: 5, lockedPctOfSupply: 5, creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100, hasCovenant: true };
const weak = { lpLockedPct: 0, lpVestingPct: 0, lpUnlockedPct: 100, lockedPctOfSupply: 0, creatorSharePct: 90, cliffFeeBps: 500, migrationFeeBps: 1000, hasCovenant: false };
const a = creatorAnalytics([
  { creator: '0xa', block: '100', status: 3, facts: scored },
  { creator: '0xa', block: '200', status: 1, facts: weak },
  { creator: '0xb', block: '300', status: 2 },
]);
assert.equal(a.totalLaunches, 3);
assert.equal(a.totalMigrated, 1);
assert.equal(a.totalCovenant, 1);
assert.equal(a.scored, 2);
assert.ok(a.avgScore > 0 && a.avgScore < 100);
assert.deepEqual(a.stages, { trading: 1, ready: 1, migrated: 1, other: 0 });
assert.ok(a.windowLabel.includes('latest 3 launches') && a.windowLabel.includes('not volume'));
const rowA = a.rows.find((r) => r.creator === '0xa');
assert.equal(rowA.launches, 2);
assert.equal(rowA.scored, 2);
assert.ok(rowA.avgScore !== null);
assert.equal(a.rows.find((r) => r.creator === '0xb').avgScore, null);
assert.equal(creatorAnalytics([]).avgScore, null);

// Audit A-01/A-02: zero and demo recipients are never accepted.
assert.equal(isNonZeroAddress(ZERO_ADDRESS), false);
assert.equal(isNonZeroAddress(''), false);
assert.equal(isNonZeroAddress('0x123'), false);
assert.equal(isNonZeroAddress(PARTNER), true);
assert.equal(sanitizeStoredTreasury(PARTNER, PARTNER), ''); // stored demo treasury dropped
assert.equal(sanitizeStoredTreasury(ZERO_ADDRESS, PARTNER), '');
assert.equal(sanitizeStoredTreasury('', PARTNER), '');
assert.equal(sanitizeStoredTreasury('0x1346479278d70C4FBaC34814Aa1011811A5Cd735', PARTNER), '0x1346479278d70C4FBaC34814Aa1011811A5Cd735');

console.log('test-status OK', { avgScore: a.avgScore, window: a.windowLabel.slice(0, 60) });
