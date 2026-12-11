// Lazy chunk: viem, the Ammora SDK and chain clients load after first paint,
// only when a chain read or write actually runs.
export { erc20Abi, parseEther, parseUnits, encodeFunctionData, decodeEventLog } from 'viem';
export {
  ARLClient, AmmoraTokenLockClient, AmmoraV4LaunchCurveClient,
  ammoraLaunchFactoryV4Abi, buildCreateAmmoraV4Launch,
  buildRegisterConfigAndCreateAmmoraV4Launch, classifyAmmoraV4ExactInputFill,
  feeVaultAbi, getAmmoraV4ConfigAtBlock, giwaSepoliaTokenLockDeployment,
} from '@ammora-protocol/sdk';
export { publicClient, connectWallet, simulateAndSend } from './chain';
