import assert from 'node:assert';
import { compareRows, toggleCompare } from '../src/compare.ts';
import { resolveTheme } from '../src/theme.ts';

assert.deepEqual(toggleCompare([], 'a'), ['a']);
assert.deepEqual(toggleCompare(['a'], 'b'), ['a', 'b']);
assert.deepEqual(toggleCompare(['a', 'b'], 'c'), ['b', 'c']);
assert.deepEqual(toggleCompare(['a', 'b'], 'a'), ['b']);

const strong = { curve: 'a', status: 3, facts: { lpLockedPct: 60, lpVestingPct: 35, lpUnlockedPct: 5, lockedPctOfSupply: 5, creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100, hasCovenant: true, lpVestingDays: 90, teamVestingDays: 90 } };
const bare = { curve: 'b', status: 1, progressBps: 2500 };
const rows = compareRows([strong, bare]);
assert.equal(rows.length, 10);
assert.equal(rows[0].values[0], 'Pool open');
assert.equal(rows[1].values[1], '25%');
assert.ok(rows[2].values[0].includes('/100'));
assert.equal(rows[2].values[1], 'launch rules could not be read yet');
assert.equal(rows[9].values[0], 'none');

assert.equal(resolveTheme('system', true), 'dark');
assert.equal(resolveTheme('system', false), 'light');
assert.equal(resolveTheme('light', true), 'light');
assert.equal(resolveTheme('dark', false), 'dark');
console.log('test-compare-theme OK');
