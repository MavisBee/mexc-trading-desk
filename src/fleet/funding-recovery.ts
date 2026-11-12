import {Store} from '../storage';
import {PublicData} from './data';
import type {FleetPortfolio} from './portfolio';

/** Funding history does not include collectCycle. Validate ordered settlements
 * against hourly cadences, including cadence changes. */
export function fundingScheduleValid(rates:{time:number}[],toleranceMs=120000){
 const allowed=Array.from({length:8},(_,i)=>(i+1)*3600000);
 return rates.every((r,i)=>Number.isFinite(r.time)&&
  (i===0||(()=>{const delta=r.time-rates[i-1].time;return delta>0&&allowed.some(cycle=>Math.abs(delta-cycle)<=toleranceMs);})()));
}

// Paper-only reconciliation. Historical candle opens approximate settlement marks;
// they are never represented as actual exchange funding debits.
export async function recoverFlatFunding(store:Store,p:FleetPortfolio,client:PublicData,now=Date.now()){
 if(!p.uncertain||p.positions.length)return;
 const previous=store.get<{attempt:number}>('fundingRecovery');
 if(previous&&now-previous.attempt<300000)return;
 store.put('fundingRecovery',{attempt:now,status:'checking'});
 try{
  const rows=store.db.prepare("SELECT time,kind,payload FROM events WHERE kind IN ('fleet_open','fleet_close') ORDER BY id").all();
  if(!rows.length||rows.length>2000)throw Error('Incomplete or oversized trade ledger');
  const open=new Map<string,{time:number;qty:number;side:string}>();
  const trades:{symbol:string;start:number;end:number;qty:number;side:string}[]=[];
  let closed=0;
  for(const row of rows){const e=JSON.parse(String(row.payload)),time=Date.parse(String(row.time));
   if(e.partial||!Number.isFinite(time)||!Number.isFinite(e.qty)||e.qty<=0||!['long','short'].includes(e.side))throw Error('Trade history needs manual reconciliation');
   const key=e.venue+':'+e.symbol;
   if(row.kind==='fleet_open'){if(open.has(key))throw Error('Overlapping trade history');open.set(key,{time,qty:e.qty,side:e.side});}
   else{const entry=open.get(key);if(!entry||entry.side!==e.side||Math.abs(entry.qty-e.qty)>1e-8||time<=entry.time)throw Error('Unmatched trade history');open.delete(key);closed++;
    if(e.venue==='futures'){if(!/^[A-Z0-9]+_USDT$/.test(e.symbol))throw Error('Invalid symbol');trades.push({symbol:e.symbol,start:entry.time,end:time,qty:e.qty,side:e.side});}}
  }
  if(open.size||closed!==p.closed||!trades.length)throw Error('Incomplete closed-position ledger');
  let total=0;const settlements:{symbol:string;time:number;rate:number;mark:number;amount:number}[]=[];
  for(const t of trades){
   const history:any[]=[];let pages=0,totalPages=1;
   // History is returned newest-first and omits collectCycle. Page until the
   // trade's start is covered; cap work so a very old ledger cannot stall worker.
   while(pages<Math.min(totalPages,100)){
    const page=pages+1,data=await client.mexc('/api/v1/contract/funding_rate/history',{symbol:t.symbol,page_num:String(page),page_size:'1000'});
    if(!Array.isArray(data.resultList)||!data.resultList.length)throw Error('Missing historical funding page '+page);
    history.push(...data.resultList);pages++;
    totalPages=Number.isInteger(Number(data.totalPage))&&Number(data.totalPage)>0?Number(data.totalPage):pages;
    const oldest=Math.min(...data.resultList.map((r:any)=>Number(r.settleTime)).filter(Number.isFinite));
    if(oldest<=t.start)break;
   }
   const rates=history.map((r:any)=>({symbol:r.symbol,time:Number(r.settleTime),rate:Number(r.fundingRate)})).sort((a:any,b:any)=>a.time-b.time);
   if(rates.some((r:any)=>r.symbol!==t.symbol||![r.time,r.rate].every(Number.isFinite)||Math.abs(r.rate)>.1))throw Error('Invalid historical funding record');
   if(!rates.length||rates[0].time>t.start||(rates.at(-1)?.time??-Infinity)<t.end)throw Error('Historical funding does not cover trade');
   // Ignore unrelated old history gaps; validate exposure plus neighboring settlements.
   const first=rates.findIndex((r:any)=>r.time>t.start),last=rates.findIndex((r:any)=>r.time>t.end);
   const relevant=rates.slice(Math.max(0,first-1),last<0?rates.length:last+1);
   if(!fundingScheduleValid(relevant))throw Error('Incomplete funding schedule inside trade window');
   for(const r of rates.filter((r:any)=>r.time>t.start&&r.time<=t.end)){
    const sec=r.time/1000,bars=await client.mexc('/api/v1/contract/kline/'+t.symbol,{interval:'Min1',start:String(sec),end:String(sec+60)});
    const i=Array.isArray(bars.time)?bars.time.indexOf(sec):-1,mark=i>=0?Number(bars.open?.[i]):NaN;
    if(!Number.isFinite(mark)||mark<=0)throw Error('Missing settlement candle');
    const amount=t.qty*mark*r.rate*(t.side==='long'?1:-1);total+=amount;settlements.push({symbol:t.symbol,time:r.time,rate:r.rate,mark,amount});
   }
  }
  const adjustment=total-p.funding;
  if(!Number.isFinite(adjustment)||p.wallets.futures-adjustment<0)throw Error('Funding adjustment exceeds paper cash');
  const next={...p,wallets:{...p.wallets,futures:p.wallets.futures-adjustment},funding:total,realized:p.realized-adjustment,uncertain:false,uncertainReason:undefined};
  store.transaction(()=>{store.put('fleetPortfolio',next);store.event('fleet_funding_reconciled',{adjustment,total,settlements,reason:'Paper estimate using historical funding rates and settlement-minute candle opens. Prior trade P&L remains as originally recorded; this separate adjustment corrects the portfolio.'});store.put('fundingRecovery',{attempt:now,status:'reconciled',adjustment,settlements:settlements.length});});
  Object.assign(p,next);
 }catch(e){store.put('fundingRecovery',{attempt:now,status:'blocked',reason:e instanceof Error?e.message:'Historical funding unavailable'});}
}
