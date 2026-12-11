import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createPublicClient, createWalletClient, defineChain, http, erc20Abi, encodeFunctionData, formatEther, formatUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { AmmoraV4LaunchCurveClient, giwaSepoliaAutoRouteDeployment } from '@ammora-protocol/sdk';
const RPC='https://sepolia-rpc-flashblocks.giwa.io';
const chain=defineChain({id:91342,name:'GIWA Sepolia',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:{default:{http:[RPC]}}});
const pub=createPublicClient({chain,transport:http(RPC,{retryCount:5,retryDelay:700,timeout:60000})});
const dep=giwaSepoliaAutoRouteDeployment.contracts;
const keys=JSON.parse(readFileSync(`${homedir()}/workspace/ammora-build/aftercurve-burners.json`,'utf8')).keys;
const accts=keys.map(k=>privateKeyToAccount(k));
const wallets=accts.map(account=>createWalletClient({account,chain,transport:http(RPC,{retryCount:5,retryDelay:700,timeout:60000})}));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function send(i,tx){const value=tx.value??0n;
 for(let a=0;;a++){try{await pub.call({account:accts[i].address,to:tx.to,data:tx.data,value});break}catch(e){if(a>=4)throw e;await sleep(3000)}}
 const hash=await wallets[i].sendTransaction({to:tx.to,data:tx.data,value});
 const receipt=await pub.waitForTransactionReceipt({hash,timeout:180000});
 if(receipt.status!=='success')throw new Error('reverted '+hash);
 return{hash,block:receipt.blockNumber.toString(),receipt};}
const CURVE='0x710f4280B32a48dEE1B4c027d882B9793F49fD04';
const TOKEN='0xD575Cb3Eb02764011f1E969e6Da99F3530b5E265';
const WETH=dep.tokens.wrappedNative;
const curve=new AmmoraV4LaunchCurveClient(pub,CURVE,{launchFactory:dep.launch.factory,feePolicy:dep.launch.feePolicy});
let head=await pub.getBlockNumber();let st=await curve.getStateAtBlock(head);
console.log('before',head.toString(),'status',st.status,'reserve',formatEther(st.quoteReserve),'pool',st.canonicalPool);
if(st.status===2){
 const plan=await curve.planMigrateAtBlock(head);
 const mig=await send(0,plan.transaction);
 console.log('migrate',JSON.stringify({hash:mig.hash,block:mig.block,logs:mig.receipt.logs.map(l=>({address:l.address,topics:l.topics}))}));
}
for(let a=0;a<10;a++){head=await pub.getBlockNumber();st=await curve.getStateAtBlock(head);
 console.log('after',head.toString(),'status',st.status,'pool',st.canonicalPool,'feeVault',st.feeVault);
 if(st.status===3&&st.canonicalPool!=='0x0000000000000000000000000000000000000000')break;await sleep(4000);}
const feeVaultAbi=[{name:'claimable',type:'function',stateMutability:'view',inputs:[{type:'address'},{type:'address'}],outputs:[{type:'uint256'}]},{name:'claim',type:'function',stateMutability:'nonpayable',inputs:[{type:'address'},{type:'address'}],outputs:[]}];
for(const[i,a]of accts.entries())for(const[label,asset]of[['WETH',WETH],['SEALED',TOKEN]]){
 try{const amt=await pub.readContract({address:st.feeVault,abi:feeVaultAbi,functionName:'claimable',args:[asset,a.address]});
 console.log('claimable',i===0?'creator':'treasury',label,amt.toString());
 if(amt>0n){const data=encodeFunctionData({abi:feeVaultAbi,functionName:'claim',args:[asset,a.address]});
  const r=await send(i,{to:st.feeVault,data});console.log('feeClaim',i===0?'creator':'treasury',label,r.hash);}
 }catch(e){console.log('feeErr',i,label,e.shortMessage||e.message)}}
for(const[i,a]of accts.entries()){
 console.log('balance',i,a.address,'ETH',formatEther(await pub.getBalance({address:a.address})),
 'WETH',formatEther(await pub.readContract({address:WETH,abi:erc20Abi,functionName:'balanceOf',args:[a.address]})),
 'SEALED',formatUnits(await pub.readContract({address:TOKEN,abi:erc20Abi,functionName:'balanceOf',args:[a.address]}),9));}
// pool token balances as pool-formed evidence
if(st.canonicalPool!=='0x0000000000000000000000000000000000000000'){
 console.log('poolWETH',formatEther(await pub.readContract({address:WETH,abi:erc20Abi,functionName:'balanceOf',args:[st.canonicalPool]})));
 console.log('poolSEALED',formatUnits(await pub.readContract({address:TOKEN,abi:erc20Abi,functionName:'balanceOf',args:[st.canonicalPool]}),9));
}
