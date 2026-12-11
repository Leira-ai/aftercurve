import assert from 'node:assert';
import { giwaSepoliaAutoRouteDeployment, giwaSepoliaTokenLockDeployment } from '@ammora-protocol/sdk';
import { FACTORY, REGISTRY, FEE_POLICY, WETH, LOCK_FACTORY } from '../src/constants.ts';
import { formatEther, formatUnits } from '../src/format.ts';
import { formatEther as viemEther, formatUnits as viemUnits } from 'viem';

// Constants in the entry chunk must match the SDK catalog exactly.
const dep = giwaSepoliaAutoRouteDeployment.contracts;
assert.equal(FACTORY, dep.launch.factory);
assert.equal(REGISTRY, dep.launch.configRegistry);
assert.equal(FEE_POLICY, dep.launch.feePolicy);
assert.equal(WETH, dep.tokens.wrappedNative);
assert.equal(LOCK_FACTORY, giwaSepoliaTokenLockDeployment.factory);

// Pure formatters must match viem on shown value shapes.
for (const v of [0n, 1n, 10n ** 18n, 1234567890123456789n, 5n * 10n ** 15n, 42n * 10n ** 18n]) {
  assert.equal(formatEther(v), viemEther(v), `formatEther ${v}`);
}
for (const [v, d] of [[0n, 9], [1000000000n, 9], [1234567891n, 9], [7n, 9], [1000000n, 6]]) {
  assert.equal(formatUnits(v, d), viemUnits(v, d), `formatUnits ${v} ${d}`);
}
console.log('test-constants ok');
