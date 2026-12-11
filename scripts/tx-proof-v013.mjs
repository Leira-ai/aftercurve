// v0.13 real testnet transaction proof: tiny buy on a live launch curve
// with the dedicated burner wallet (key file outside repo, mode 600).
// Simulate before every send. GIWA Sepolia testnet only, no real money.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createPublicClient, createWalletClient, defineChain, http, erc20Abi, encodeFunctionData, formatEther, formatUnits, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ARLClient, AmmoraV4LaunchCurveClient, giwaSepoliaAutoRouteDeployment } from '@ammora-protocol/sdk';
const RPC='https://sepolia-rpc.giwa.io';
const chain=defineChain({id:91342,name:'GIWA Sepolia',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:{default:{http:[RPC]}}});
const pub=createPublicClient({chain,transport:http(RPC,{retryCount:5,retryDelay:700,timeout:60000})});
const dep=giwaSepoliaAutoRouteDeployment.contracts;
const keys=JSON.parse(readFileSync(`${homedir()}/workspace/ammora-build/aftercurve-burners.json`,'utf8')).keys;
const account=privateKeyToAccount(keys[0]);
const wallet=createWalletClient({account,chain,transport:http(RPC,{retryCount:5,retryDelay:700,timeout:60000})});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function send(tx){ const value=tx.value??0n;
  for(let a=0;;a++){ try{ await pub.call({account:account.address,to:tx.to,data:tx.data,value}); break; }catch(e){ if(a>=4)throw e; await sleep(2500);} }
  const hash=await wallet.sendTransaction({to:tx.to,data:tx.data,value});
  const receipt=await pub.waitForTransactionReceipt({hash,timeout:120000});
  if(receipt.status!=='success') throw new Error('reverted '+hash);
  return {hash,block:receipt.blockNumber.toString()};
}
// Swap probe first (read only): ACURVE graduated pool.
const POOL='0x88F80A61F0663d89E776ef565Ea3709695f57352';
try{ const q=await new ARLClient(pub,POOL,'concentrated').quoteExactInput(dep.tokens.wrappedNative,parseEther('0.001'));
  console.log('SWAP_QUOTE_OK',q.amountOut.toString());
}catch(e){ console.log('SWAP_QUOTE_ERROR',e.shortMessage||e.message); }
// Live curve: SPRYX, config 174, found in latest logs 11 Dec 2026.
const CURVE='0x9070F039aDf63e487c3bCC57786b37B85C32FC9B';
const TOKEN='0x9b58DF86F60AFd91E359f59960Fdc85c9b69a097';
const curve=new AmmoraV4LaunchCurveClient(pub,CURVE,{launchFactory:dep.launch.factory,feePolicy:dep.launch.feePolicy});
const head=await pub.getBlockNumber();
const st=await curve.getStateAtBlock(head);
console.log('curve status',st.status,'quoteReserve',formatEther(st.quoteReserve));
if(st.status!==1) throw new Error('curve not selling, status '+st.status);
const amountIn=parseEther('0.0005');
const wethBal=await pub.readContract({address:dep.tokens.wrappedNative,abi:erc20Abi,functionName:'balanceOf',args:[account.address]});
console.log('burner',account.address,'ETH',formatEther(await pub.getBalance({address:account.address})),'WETH',formatEther(wethBal));
if(wethBal<amountIn){
  const need=amountIn-wethBal+parseEther('0.0001');
  const data=encodeFunctionData({abi:[{name:'deposit',type:'function',stateMutability:'payable',inputs:[],outputs:[]}],functionName:'deposit'});
  const r=await send({to:dep.tokens.wrappedNative,data,value:need});
  console.log('WRAP',JSON.stringify(r));
}
const balBefore=await pub.readContract({address:TOKEN,abi:erc20Abi,functionName:'balanceOf',args:[account.address]});
const plan=await curve.planSwapExactInput({includedAmountIn:amountIn,baseForQuote:false,allowPartialFill:false,slippageBps:100,recipient:account.address,deadline:BigInt(Math.floor(Date.now()/1000)+1800)});
console.log('quote out',formatUnits(plan.quote.amountOut,9),'fee',plan.quote.fee.toString());
const req=plan.approvalRequirement;
const allowance=await pub.readContract({address:req.token,abi:erc20Abi,functionName:'allowance',args:[account.address,req.spender]});
if(allowance<req.amount){
  const data=encodeFunctionData({abi:erc20Abi,functionName:'approve',args:[req.spender,req.amount]});
  console.log('APPROVE',JSON.stringify(await send({to:req.token,data})));
}
const tx=await send(plan.transaction);
const balAfter=await pub.readContract({address:TOKEN,abi:erc20Abi,functionName:'balanceOf',args:[account.address]});
console.log('BUY',JSON.stringify({...tx,token:TOKEN,curve:CURVE,amountIn:'0.0005 WETH',balanceBefore:formatUnits(balBefore,9),balanceAfter:formatUnits(balAfter,9)}));
