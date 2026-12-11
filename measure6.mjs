import { createPublicClient, defineChain, http, fallback, erc20Abi } from 'viem';
import { AmmoraV4LaunchCurveClient, ammoraLaunchFactoryV4Abi, getAmmoraV4ConfigAtBlock, giwaSepoliaAutoRouteDeployment } from '@ammora-protocol/sdk';
const RPC='https://sepolia-rpc.giwa.io', FB='https://sepolia-rpc-flashblocks.giwa.io';
const chain=defineChain({id:91342,name:'GIWA Sepolia',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:{default:{http:[RPC]}}});
const mode=process.argv[2];
const transport = mode==='fallback'
 ? fallback([http(RPC,{batch:{wait:16},retryCount:1,retryDelay:600,timeout:15000}),http(FB,{batch:{wait:16},retryCount:1,retryDelay:600,timeout:15000})],{rank:{interval:60000,sampleCount:5,timeout:4000}})
 : http(RPC,{batch:{wait:16},retryCount:3,retryDelay:1000,timeout:45000});
const pub=createPublicClient({chain,transport});
const dep=giwaSepoliaAutoRouteDeployment.contracts, FACTORY=dep.launch.factory, REGISTRY=dep.launch.configRegistry, FEE=dep.launch.feePolicy;
const t0=Date.now(); const head=await pub.getBlockNumber();
const ev=ammoraLaunchFactoryV4Abi.find(x=>x.name==='LaunchCreated');
let found=[];
for(let base=0;base<6&&found.length<24;base+=3){const parts=await Promise.all([0,1,2].map(k=>{const to=head-BigInt(base+k)*10000n;return pub.getLogs({address:FACTORY,event:ev,fromBlock:to-9999n,toBlock:to});}));found=parts.flat().concat(found);}
found=found.slice(-24).reverse().map(l=>({token:l.args.token,curve:l.args.curve,configId:l.args.configId.toString()}));
const cfg=new Map(); let ok=0,fail=0;
const enrich=async(l)=>{const c=new AmmoraV4LaunchCurveClient(pub,l.curve,{launchFactory:FACTORY,feePolicy:FEE});
 const jobs=[pub.readContract({address:l.token,abi:erc20Abi,functionName:'symbol'}),c.getStateAtBlock(head),c.getMigrationProgressAtBlock(head)];
 if(l.configId!=='6'){if(!cfg.has(l.configId))cfg.set(l.configId,getAmmoraV4ConfigAtBlock(pub,REGISTRY,BigInt(l.configId),head));jobs.push(cfg.get(l.configId));}
 const s=await Promise.allSettled(jobs); s.some(r=>r.status==='rejected')?fail++:ok++;};
const queue=async(q)=>{for(let i=0;i<q.length;i+=2)await Promise.all(q.slice(i,i+2).map(enrich));};
await queue(found.slice(0,8)); const tVisible=Date.now()-t0; const okVisible=ok;
await queue(found.slice(8));
console.log(mode,JSON.stringify({launches:found.length,fullRead:ok,failed:fail,visibleFullRead:okVisible,visibleMs:tVisible,totalMs:Date.now()-t0}));
