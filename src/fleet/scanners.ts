import {PublicData,spotMarket,futuresMarket,observe,nativeAssets} from './data';
import {evaluate,screenToken,missingTokenSafety} from './strategy';
import type {Candidate,Market,Worker} from './types';
export interface Catalog {time:number;spot:Market[];futures:Market[];volumes:Record<string,number>;}
export async function catalog(client:PublicData):Promise<Catalog>{
 const [spot,contracts,st,ft]=await Promise.all([client.mexc('/api/v3/exchangeInfo'),client.mexc('/api/v1/contract/detail'),client.mexc('/api/v3/ticker/24hr'),client.mexc('/api/v1/contract/ticker')]);
 if(!Array.isArray(spot.symbols)||!Array.isArray(contracts)||!Array.isArray(st)||!Array.isArray(ft))throw Error('Incomplete market catalog');
 const parse=(rows:any[],fn:(r:any)=>Market)=>rows.flatMap(r=>{try{return [fn(r)];}catch{return [];}});
 const volumes:Record<string,number>={};for(const t of st)if(Number.isFinite(Number(t.quoteVolume)))volumes['spot:'+t.symbol]=Number(t.quoteVolume);for(const t of ft)if(Number.isFinite(Number(t.amount24)))volumes['futures:'+t.symbol]=Number(t.amount24);
 return {time:Date.now(),spot:parse(spot.symbols,spotMarket),futures:parse(contracts,futuresMarket),volumes};
}
export async function scanMarkets(client:PublicData,c:Catalog,worker:'spot-scout'|'futures-scout',round:number):Promise<Candidate[]>{
 const pool=(worker==='spot-scout'?c.spot:c.futures).filter(m=>nativeAssets.has(m.base)&&(c.volumes[m.id]??0)>=1000000).sort((a,b)=>c.volumes[b.id]-c.volumes[a.id]);
 const selected=Array.from({length:Math.min(3,pool.length)},(_,i)=>pool[(round*3+i)%pool.length]);const results:Candidate[]=[];
 for(const market of selected){try{results.push(evaluate(worker,await observe(client,market,c.volumes[market.id])));}catch{results.push({worker,id:market.id,symbol:market.symbol,time:Date.now(),score:0,side:'long',eligible:false,reasons:['market_evidence_unavailable']});}}
 if(!selected.length)results.push({worker,id:worker+':empty',symbol:'No eligible market',time:Date.now(),score:0,side:'long',eligible:false,reasons:['no_verified_native_markets_above_1m_turnover']});return results;
}
// Archived Solana discovery implementation. Deliberately not called by the fleet.
export async function scanTokens(client:PublicData,c:Catalog,round:number):Promise<Candidate[]>{
 const profiles=(await client.dex('/token-profiles/latest/v1')).filter((p:any)=>p.chainId==='solana'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(p.tokenAddress));
 const unique=[...new Set(profiles.map((p:any)=>String(p.tokenAddress)))].slice(0,30);const results:Candidate[]=[];
 for(let i=0;i<Math.min(4,unique.length);i++){
  const address=unique[(round*4+i)%unique.length];let result:Candidate={worker:'token-scout',id:'solana:'+address,symbol:address.slice(0,8)+'…',time:Date.now(),score:0,side:'long',eligible:false,reasons:[]};
  try{
   const pairs=(await client.dex('/token-pairs/v1/solana/'+address)).filter((p:any)=>p.chainId==='solana'&&p.baseToken?.address===address).sort((a:any,b:any)=>(b.liquidity?.usd??0)-(a.liquidity?.usd??0));const pair=pairs[0];
   const screened=screenToken(pair,address);result.reasons=[...screened.reasons,...missingTokenSafety];result.evidence=screened.evidence;result.symbol=typeof pair?.baseToken?.symbol==='string'?pair.baseToken.symbol:result.symbol;
   const matches=c.spot.filter(m=>m.address===address);if(matches.length!==1)result.reasons.push('exact_mexc_listing_not_verified');
   else{
    const o=await observe(client,matches[0],c.volumes[matches[0].id]??0);const technical=evaluate('token-scout',o);
    result={...technical,id:'solana:'+address,symbol:matches[0].symbol,eligible:false,reasons:[...result.reasons,...technical.reasons],evidence:{...technical.evidence,...screened.evidence,mexcAddress:matches[0].address,mapping:'Exact Solana address matched to MEXC exchangeInfo; no ticker-only match'},observation:{...o,dex:screened.evidence}};
    const dexPrice=Number(pair?.priceUsd);if(!Number.isFinite(dexPrice)||dexPrice<=0||Math.abs(dexPrice/o.price-1)>.05)result.reasons.push('dex_mexc_price_mismatch');
   }
  }catch{result.reasons.push('dex_or_candle_evidence_unavailable');}results.push(result);
 }
 if(!results.length)results.push({worker:'token-scout',id:'dex:empty',symbol:'No profiles returned',time:Date.now(),score:0,side:'long',eligible:false,reasons:['no_solana_profiles_in_sample']});return results;
}
const opportunityAssets=new Set(['SHIB','PEPE','FLOKI','BABYDOGE','TURBO','MEME','LINK','UNI','AAVE','ATOM','NEAR','SUI','ARB','OP','INJ']);
export async function scanOpportunities(client:PublicData,c:Catalog,round:number):Promise<Candidate[]>{
 const pool=[...c.spot,...c.futures].filter(m=>opportunityAssets.has(m.base)&&(c.volumes[m.id]??0)>=1000000).sort((a,b)=>c.volumes[b.id]-c.volumes[a.id]);const results:Candidate[]=[];
 for(let i=0;i<Math.min(3,pool.length);i++){
  const market=pool[(round*3+i)%pool.length];try{
   const o=await observe(client,market,c.volumes[market.id]),candidate=evaluate('opportunity-scout',o);
   const addresses=[...new Set(c.spot.filter(m=>m.base===market.base&&/^0x[a-fA-F0-9]{40}$/.test(m.address??'')).map(m=>m.address!.toLowerCase()))];
   let dex:Record<string,unknown>={status:'No unique MEXC EVM contract available; DEX comparison unavailable'};
   if(addresses.length===1){const address=addresses[0],chains=['ethereum','bsc','base'];const reads=await Promise.allSettled(chains.map(chain=>client.dex('/token-pairs/v1/'+chain+'/'+address)));const pairs=reads.flatMap((r,index)=>r.status==='fulfilled'?r.value.filter((p:any)=>p.chainId===chains[index]&&String(p.baseToken?.address).toLowerCase()===address):[]).filter((p:any)=>Number.isFinite(p.liquidity?.usd)&&Number.isFinite(Number(p.priceUsd))&&Number(p.priceUsd)>0).sort((a:any,b:any)=>b.liquidity.usd-a.liquidity.usd);
    const pair=pairs[0];if(pair)dex={status:'Exact exchange contract address match; chain not independently verified. Context only, not a safety certification.',address,chain:pair.chainId,pair:pair.pairAddress,liquidity:pair.liquidity.usd,volume24:pair.volume?.h24??null,buys1h:pair.txns?.h1?.buys??null,sells1h:pair.txns?.h1?.sells??null,dexPrice:Number(pair.priceUsd),mexcPrice:o.price,priceDifferencePercent:(Number(pair.priceUsd)/o.price-1)*100,observedAt:Date.now()};else dex={status:'No matching DEX pair observed',address};
   }
   candidate.evidence={...candidate.evidence,dex,whaleActivity:'Unverified: no wallet-labelled transfers or holder data. Order-book size and buy counts do not establish whale activity.'};results.push(candidate);
  }catch{results.push({worker:'opportunity-scout',id:market.id,symbol:market.symbol,time:Date.now(),score:0,side:'long',eligible:false,reasons:['market_evidence_unavailable']});}
 }
 if(!results.length)results.push({worker:'opportunity-scout',id:'opportunity:empty',symbol:'No eligible listing',time:Date.now(),score:0,side:'long',eligible:false,reasons:['no_watchlist_markets_above_1m_turnover']});return results;
}
