import { createPublicClient, defineChain, http, erc20Abi } from 'viem';
import { AmmoraV4LaunchCurveClient, ammoraLaunchFactoryV4Abi, getAmmoraV4ConfigAtBlock, giwaSepoliaAutoRouteDeployment } from '@ammora-protocol/sdk';
const RPC='https://sepolia-rpc.giwa.io';
const chain=defineChain({id:91342,name:'GIWA Sepolia',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:{default:{http:[RPC]}}});
const pub=createPublicClient({chain,transport:http(RPC,{batch:{wait:16},retryCount:3,retryDelay:700,timeout:30000})});
const dep=giwaSepoliaAutoRouteDeployment.contracts, FACTORY=dep.launch.factory, REGISTRY=dep.launch.configRegistry, FEE=dep.launch.feePolicy;
const mode=process.argv[2]; const t0=Date.now(); const head=await pub.getBlockNumber();
const ev=ammoraLaunchFactoryV4Abi.find(x=>x.name==='LaunchCreated');
let found=[];
if(mode==='old'){ for(let i=0;i<6;i++){const to=head-BigInt(i)*10000n; const part=await pub.getLogs({address:FACTORY,event:ev,fromBlock:to-9999n,toBlock:to}); found=part.concat(found); if(found.length>=24)break; await new Promise(r=>setTimeout(r,300));} }
else { const parts=await Promise.all([0,1,2].map(i=>{const to=head-BigInt(i)*10000n; return pub.getLogs({address:FACTORY,event:ev,fromBlock:to-9999n,toBlock:to});})); found=parts.flat(); }
found=found.slice(-24).reverse().map(l=>({token:l.args.token,curve:l.args.curve,configId:l.args.configId.toString()}));
const tLogs=Date.now()-t0;
const cfgCache=new Map(); let ok=0, fail=0;
const enrich=async(l)=>{ const c=new AmmoraV4LaunchCurveClient(pub,l.curve,{launchFactory:FACTORY,feePolicy:FEE});
 const jobs=[pub.readContract({address:l.token,abi:erc20Abi,functionName:'symbol'}), c.getStateAtBlock(head), c.getMigrationProgressAtBlock(head)];
 if(l.configId!=='6'){ if(mode==='new'&&cfgCache.has(l.configId)) jobs.push(cfgCache.get(l.configId)); else { const p=getAmmoraV4ConfigAtBlock(pub,REGISTRY,BigInt(l.configId),head); if(mode==='new')cfgCache.set(l.configId,p); jobs.push(p);} }
 const s=await Promise.allSettled(jobs); s.some(r=>r.status==='rejected')?fail++:ok++; };
const conc=mode==='old'?4:6;
for(let i=0;i<found.length;i+=conc) await Promise.all(found.slice(i,i+conc).map(enrich));
console.log(mode, JSON.stringify({launches:found.length,fullRead:ok,failed:fail,logsMs:tLogs,totalMs:Date.now()-t0,uniqueConfigs:new Set(found.map(f=>f.configId)).size}));
