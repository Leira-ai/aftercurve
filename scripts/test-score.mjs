import assert from 'node:assert';
import { covenantScore, covenantSummary } from '../src/score.ts';

// ACURVE proof covenant: LP 60 locked, 35 vesting, 5 unlocked, team 5%
const acurve = { lpLockedPct: 60, lpVestingPct: 35, lpUnlockedPct: 5, lockedPctOfSupply: 5, creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100, hasCovenant: true, lpVestingDays: 0.42, teamVestingDays: 0.375 };
const a = covenantScore(acurve);
assert.ok(a.score >= 50 && a.score <= 65, `ACURVE score ${a.score}`);
assert.ok(a.flags.some((f) => f.includes('short')), 'short vesting flagged');

const weak = covenantScore({ lpLockedPct: 0, lpVestingPct: 0, lpUnlockedPct: 100, lockedPctOfSupply: 0, creatorSharePct: 90, cliffFeeBps: 500, migrationFeeBps: 1000, hasCovenant: false });
assert.ok(weak.score < 20, `weak score ${weak.score}`);
assert.ok(weak.flags.length >= 5);

const max = covenantScore({ lpLockedPct: 100, lpVestingPct: 0, lpUnlockedPct: 0, lockedPctOfSupply: 10, creatorSharePct: 0, cliffFeeBps: 0, migrationFeeBps: 0, hasCovenant: true, teamVestingDays: 365 });
assert.equal(max.score, 80); // lock 40 + team 20 + fees 20, no vesting points

const summary = covenantSummary('Aftercurve', 'ACURVE', 186, acurve);
assert.ok(summary.includes('Config 186') && summary.includes('Not a safety guarantee'));
console.log('test-score OK', { acurve: a.score, weak: weak.score, max: max.score });

// Game case from the feature audit: no permanent lock, big vesting, big
// team share, fair fees must never read Solid, even with long vesting.
const game = covenantScore({ lpLockedPct: 0, lpVestingPct: 50, lpUnlockedPct: 50, lockedPctOfSupply: 10, creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100, hasCovenant: true, lpVestingDays: 365, teamVestingDays: 365 });
assert.ok(game.score <= 54 && game.grade !== 'Solid covenant', `game score ${game.score} ${game.grade}`);
// Same shape with 1 hour vesting earns far less than 1 year vesting.
const gameShort = covenantScore({ lpLockedPct: 0, lpVestingPct: 50, lpUnlockedPct: 50, lockedPctOfSupply: 10, creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100, hasCovenant: true, lpVestingDays: 1 / 24, teamVestingDays: 1 / 24 });
assert.ok(gameShort.score < game.score - 15, `short ${gameShort.score} vs long ${game.score}`);
console.log('game cases OK', { game: game.score, gameShort: gameShort.score });

// SEALED strong proof covenant, Config 189, read back from chain:
// LP 50 locked, 50 vesting 390d, 0 free, team 10% vesting 450d.
const sealed = covenantScore({ lpLockedPct: 50, lpVestingPct: 50, lpUnlockedPct: 0, lockedPctOfSupply: 10, creatorSharePct: 50, cliffFeeBps: 100, migrationFeeBps: 100, hasCovenant: true, lpVestingDays: 390, teamVestingDays: 450 });
assert.equal(sealed.score, 80, `SEALED score ${sealed.score}`);
assert.equal(sealed.grade, 'Strong covenant');
assert.equal(sealed.flags.length, 0, `SEALED flags ${sealed.flags}`);
console.log('sealed OK', sealed.score);
