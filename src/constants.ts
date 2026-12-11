// Deployment constants copied from the Ammora SDK 0.4.2 catalog
// (giwaSepoliaAutoRouteDeployment, giwaSepoliaTokenLockDeployment) so the
// first paint does not need the SDK bundle. scripts/test-constants.mjs
// verifies every value against the SDK catalog.
export type Address = `0x${string}`;
export type Hex = `0x${string}`;
export const EXPLORER = 'https://sepolia-explorer.giwa.io';
export const FACTORY = '0x35353a2Dab7426EcCAe6f5FB267702a542ab68fA' as Address;
export const REGISTRY = '0x6d043014972b87406C4757a5f2d655A24e0b0aF9' as Address;
export const FEE_POLICY = '0x17B44C14F640fD429740FA3220f47a567c62725C' as Address;
export const WETH = '0x4200000000000000000000000000000000000006' as Address;
export const LOCK_FACTORY = '0x191E814b1f4a6A66377775477671E7890c9Da799' as Address;
export const ZERO = '0x0000000000000000000000000000000000000000' as Address;
export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
export const txUrl = (h: string) => `${EXPLORER}/tx/${h}`;
export const addrUrl = (a: string) => `${EXPLORER}/address/${a}`;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const isAddress = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a.trim());
