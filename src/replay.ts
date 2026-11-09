import {marginGuard,validateLeverage} from './fleet/leverage';
import {createHash,randomUUID} from 'node:crypto';
import {PublicData,spotMarket,futuresMarket} from './fleet/data';
import type {Market} from './fleet/types';
import {Store} from './storage';
import {riskDay} from './risk/daily';
export interface Bar {time:number;open:number;high:number;low:number;close:number;}
export interface ReplayConfig {seed:number;allocation:number;takeProfit:number;leverage?:number;funding?:FundingPoint[];leverageResearch?:boolean;markBars?:Bar[];fundingStress?:boolean;}
export interface FundingPoint {time:number;rate:number;cycle:number;}
export function fundingCoverage(rows:any,symbol:string,from:number,to:number):FundingPoint[]{
 if(!Array.isArray(rows)||!rows.length)throw Error('Missing historical funding');
 const rates=rows.map((r:any)=>({symbol:r.symbol,time:Number(r.settleTime),rate:Number(r.fundingRate),cycle:Number(r.collectCycle)*3600000})).sort((a,b)=>a.time-b.time);
 if(rates.some((r,i)=>r.symbol!==symbol||![r.time,r.rate,r.cycle].every(Number.isFinite)||Math.abs(r.rate)>.1||r.cycle<=0||i>0&&r.time-rates[i-1].time!==r.cycle)||rates[0].time>from||rates.at(-1)!.time+rates.at(-1)!.cycle<=to)throw Error('Incomplete historical funding coverage');
 return rates;
}
export function validateBars(bars:Bar[],interval:number,now=Date.now()){
 if(bars.length<100||bars.length>3000)throw Error('Replay needs 100–3000 completed candles');
 for(let i=0;i<bars.length;i++){const b=bars[i];if(![b.time,b.open,b.high,b.low,b.close].every(Number.isFinite)||Math.min(b.open,b.high,b.low,b.close)<=0||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||b.low>b.high||b.time+interval>now||i>0&&b.time-bars[i-1].time!==interval)throw Error('Replay data has invalid, missing or unfinished candles');}
}
export function direction(bars:Bar[],index:number,spot:boolean){
 const mean=(n:number)=>bars.slice(index-n,index).reduce((a,b)=>a+b.close,0)/n;
 if(index<21)return 0;const trend=mean(9)/mean(21)-1,momentum=bars[index-1].close/bars[index-5].close-1;
 return trend>.001&&momentum>0?1:!spot&&trend<-.001&&momentum<0?-1:0;
}
// This is an explicitly simplified candle strategy, not a reconstruction of historical books or fleet scores.
export function simulate(bars:Bar[],market:Market,cfg:ReplayConfig,from=21,to=bars.length){
 if(!Number.isFinite(cfg.seed)||cfg.seed<=0||!Number.isFinite(cfg.allocation)||cfg.allocation<=0||cfg.allocation>100||!Number.isFinite(cfg.takeProfit)||cfg.takeProfit<0||cfg.takeProfit>90)throw Error('Invalid replay settings');
 const leverage=cfg.leverage??1;if(cfg.leverageResearch||leverage!==1)validateLeverage(market,leverage);
 let entriesToday=0;
 let cash=cfg.seed,peak=cash,maxDrawdown=0,day='',baseline=cash,locked=false,skipped=0,ambiguous=0;
 let p:{side:number;entry:number;qty:number;stop:number;target:number|null;peak:number;time:number;entryFee:number;margin:number;funding:number}|undefined;
 const trades:{entryTime:number;exitTime:number;side:string;entry:number;exit:number;qty:number;pnl:number;reason:string;leverage:number;margin:number;notional:number;funding:number}[]=[];
 const curve:{time:number;equity:number}[]=[];
 const marked=(price:number)=>cash+(p?(price-p.entry)*p.qty*p.side:0);
 const close=(price:number,time:number,reason:string)=>{if(!p)return;const exit=price*(1-p.side*.0005),fee=exit*p.qty*market.fee,gain=(exit-p.entry)*p.qty*p.side-fee;cash+=gain;trades.push({entryTime:p.time,exitTime:time,side:p.side===1?'long':'short',entry:p.entry,exit,qty:p.qty,pnl:gain-p.entryFee-p.funding,reason,leverage,margin:p.margin,notional:p.entry*p.qty,funding:p.funding});p=undefined;};
 for(let i=from;i<to;i++){
  const b=bars[i],markBar=cfg.markBars?.[i],newDay=riskDay(new Date(b.time));if(day!==newDay){day=newDay;baseline=marked(b.open);locked=false;entriesToday=0;}
  if(p&&cfg.leverageResearch){for(const rate of cfg.funding??[]){if(rate.time>bars[i-1].time&&rate.time<=b.time&&rate.time>p.time){const signed=p.qty*(markBar?.open??b.open)*rate.rate*p.side,amount=cfg.fundingStress?Math.abs(signed)*3:signed;cash-=amount;p.funding+=amount;}}}
  if(p&&cfg.leverageResearch){const guard=marginGuard({entry:p.entry,qty:p.qty,margin:p.margin,side:p.side===1?'long':'short',funding:p.funding,market});if(p.side===1?b.open<=guard:b.open>=guard){close(b.open,b.time,'paper_margin_guard');locked=true;}}
  if(marked(b.open)<=baseline*.9){close(b.open,b.time,'daily_loss_gap');locked=true;}
  const signal=direction(bars,i,market.venue==='spot');
  if(p&&signal!==p.side)close(b.open,b.time,'prior_candle_trend_exit');
  if(!p&&!locked&&signal&&cash>0&&(!cfg.leverageResearch||entriesToday<4)){const entry=b.open*(1+signal*.0005),budget=cash*cfg.allocation/100;
   const riskCost=.06+2*market.fee+.001,remaining=Math.max(0,cash-baseline*.9);
   const notional=cfg.leverageResearch?Math.min(cash*Math.min(20,cfg.allocation)/100/(1/leverage+market.fee),cash*.03/riskCost,remaining/riskCost,cash*.8/(1/leverage+market.fee)):budget/(1+market.fee);
   const qty=Math.floor(notional/entry/market.step)*market.step;
   if(qty<market.minQty||qty>market.maxQty||qty*entry<market.minNotional||qty*entry>(market.maxNotional??Infinity)){skipped++;}
   else{const entryFee=qty*entry*market.fee;cash-=entryFee;p={side:signal,entry,qty,stop:entry*(1-signal*.06),target:cfg.takeProfit?entry*(1+signal*cfg.takeProfit/100):null,peak:entry,time:b.time,entryFee,margin:qty*entry/leverage,funding:0};entriesToday++;}
  }
  if(p&&markBar&&cfg.leverageResearch){const guard=marginGuard({entry:p.entry,qty:p.qty,margin:p.margin,side:p.side===1?'long':'short',funding:p.funding,market});if(p.side===1?markBar.low<=guard:markBar.high>=guard){close(p.side===1?b.low:b.high,b.time,'paper_margin_guard');locked=true;}}
  if(p){
   // Daily threshold is a protective exit on marked equity, not a guaranteed max loss.
   const dailyPrice=p.entry+(baseline*.9-cash)/(p.qty*p.side);
   const guard=cfg.leverageResearch?marginGuard({entry:p.entry,qty:p.qty,margin:p.margin,side:p.side===1?'long':'short',funding:p.funding,market}):p.side===1?-Infinity:Infinity;
   const stop=p.side===1?Math.max(p.stop,dailyPrice,guard):Math.min(p.stop,dailyPrice,guard);
   const stopHit=p.side===1?b.low<=stop:b.high>=stop,tpHit=p.target!==null&&(p.side===1?b.high>=p.target:b.low<=p.target);
   if(stopHit&&tpHit)ambiguous++;
   if(stopHit){const daily=p.side===1?dailyPrice>=p.stop:dailyPrice<=p.stop;close(p.side===1?Math.min(b.open,stop):Math.max(b.open,stop),b.time,cfg.leverageResearch&&(p.side===1?b.low<=guard:b.high>=guard)?'paper_margin_guard':daily?'daily_loss_stop':'stop_or_trail');if(daily)locked=true;}
   else if(tpHit)close(p.target!,b.time,'take_profit');
   else{
    // Only completed bars tighten the next bar's stop; never assume high/low ordering.
    const favorable=p.side===1?b.high:b.low;p.peak=p.side===1?Math.max(p.peak,favorable):Math.min(p.peak,favorable);
    const move=(p.peak/p.entry-1)*p.side,cost=p.entry*(2*market.fee+.001);
    if(move>=.06)p.stop=p.side===1?Math.max(p.stop,p.entry+cost):Math.min(p.stop,p.entry-cost);
    if(move>=.12)p.stop=p.side===1?Math.max(p.stop,p.entry*1.06,p.peak*.94):Math.min(p.stop,p.entry*.94,p.peak*1.06);
   }
  }
  let value=marked(b.close);if(value<=baseline*.9){close(b.close,b.time,'daily_loss_close');locked=true;value=cash;}
  peak=Math.max(peak,value);maxDrawdown=Math.max(maxDrawdown,peak>0?(peak-value)/peak*100:0);curve.push({time:b.time,equity:value});
 }
 if(p){close(bars[to-1].close,bars[to-1].time,'end_of_sample');curve[curve.length-1].equity=cash;maxDrawdown=Math.max(maxDrawdown,(peak-cash)/peak*100);}
 const wins=trades.filter(t=>t.pnl>0),grossWins=wins.reduce((a,t)=>a+t.pnl,0),losses=-trades.filter(t=>t.pnl<0).reduce((a,t)=>a+t.pnl,0);
 return {seed:cfg.seed,finalEquity:cash,returnPercent:(cash/cfg.seed-1)*100,maxDrawdown,tradeCount:trades.length,winRate:trades.length?wins.length/trades.length*100:null,profitFactor:losses?grossWins/losses:null,skippedMinimumOrSize:skipped,ambiguousCandles:ambiguous,trades,curve};
}
export function compareReplay(bars:Bar[],market:Market,seed:number,allocation:number,interval:number,funding?:FundingPoint[],markBars?:Bar[]){
 validateBars(bars,interval);if(markBars){validateBars(markBars,interval);if(markBars.length!==bars.length||markBars.some((b,i)=>b.time!==bars[i].time))throw Error('Replay mark prices do not align');}const split=Math.floor(bars.length*.7),variants=[12,24,0];
 const training=variants.map(takeProfit=>({takeProfit,result:simulate(bars,market,{seed,allocation,takeProfit},21,split)}));
 const selected=training.slice().sort((a,b)=>b.result.returnPercent-a.result.returnPercent||a.takeProfit-b.takeProfit)[0];
 // Selection is frozen before the holdout segment is evaluated; indicators may use earlier bars only.
 const holdout=simulate(bars,market,{seed,allocation,takeProfit:selected.takeProfit},split,bars.length);
 const leverageStudy=market.venue==='futures'?(()=>{
  const levels=[1,2,3,4,5].filter(n=>n<=(market.maxLeverage??1));
  const development=levels.map(leverage=>({leverage,result:simulate(bars,market,{seed,allocation,takeProfit:selected.takeProfit,leverage,funding,markBars,leverageResearch:true},21,split)}));
  const ranked=development.filter(v=>v.result.tradeCount>=5&&v.result.returnPercent>0&&v.result.maxDrawdown<=5&&v.result.ambiguousCandles===0&&!v.result.trades.some(t=>t.reason==='paper_margin_guard')).sort((a,b)=>b.result.returnPercent-a.result.returnPercent||a.leverage-b.leverage);
  const chosen=ranked[0]?.leverage??1;
  const holdouts=levels.map(leverage=>({leverage,result:simulate(bars,market,{seed,allocation,takeProfit:selected.takeProfit,leverage,funding,markBars,leverageResearch:true},split,bars.length)}));
  const stresses=levels.map(leverage=>({leverage,result:simulate(bars,{...market,fee:Math.min(.02,market.fee*2)},{seed,allocation,takeProfit:selected.takeProfit,leverage,funding,markBars,fundingStress:true,leverageResearch:true},split,bars.length)}));
  for(const rows of [development,holdouts,stresses])for(const v of rows)v.result.curve=[];
  return {version:'paper-leverage-v2',markPricesComplete:markBars!==undefined,stresses,fundingComplete:funding!==undefined,selectedLeverage:chosen,takeProfit:selected.takeProfit,development,holdouts,model:'3% planned entry risk, 20% maximum margin, 20% reserve, four entries/day. Current exchange limits and available risk tiers; historical funding with mark-candle settlement estimates when available. Additional stress doubles fees and charges three times absolute funding. Conservative 5% minimum margin buffer, not exact exchange liquidation; actual liquidation fees remain unverified. Selection frozen on development results.'};
 })():undefined;
 return {leverageStudy,version:'candle-replay-v1' ,datasetHash:createHash('sha256').update(JSON.stringify(bars)).digest('hex'),market,interval,seed,allocation,splitTime:bars[split].time,training,selectedTakeProfit:selected.takeProfit,holdout,
  assessment:selected.result.tradeCount===0||holdout.tradeCount===0?'Insufficient trade evidence: at least one segment contains no completed trades.':'Exploratory result only; one short holdout is not evidence of live readiness.',
  warnings:['Research-only SMA9/21 and momentum strategy, not an exact replay of the fleet score or historical order book.','Entry at next candle open; 0.05% adverse slippage on each fill and current taker fee estimates. Current exchange size rules applied historically.','Stops before targets if both are touched; gap stops fill at worse open. Break-even and trail updates take effect next candle. Intrabar ordering remains unknown.','Main strategy table remains 1x and excludes funding. The separate leverage study models historical funding when available and a conservative margin guard; no exact exchange liquidation or live approval.','70% development / 30% chronological holdout; warm-up from past candles, positions reset at boundary. Repeated tuning after viewing holdout contaminates it.','One market and one position; not shared multi-market portfolio validation. No guaranteed 10% loss ceiling.']};
}
export async function runReplay(store:Store,input:any,client=new PublicData()){
 const venue=input.venue,symbol=input.symbol,seed=Number(input.seed),allocation=Number(input.allocation),interval=Number(input.interval);
 if(!['spot','futures'].includes(venue)||typeof symbol!=='string'||!(venue==='spot'?/^[A-Z0-9]{2,20}USDT$/:/^[A-Z0-9]{2,20}_USDT$/).test(symbol)||![60000,300000,900000].includes(interval)||!Number.isFinite(seed)||seed<1||seed>100000||!Number.isFinite(allocation)||allocation<.1||allocation>100)throw Error('Invalid replay request');
 const end=Math.floor(Date.now()/interval)*interval,begin=end-480*interval;
 let market:Market,bars:Bar[];
 if(venue==='spot'){
  const info=await client.mexc('/api/v3/exchangeInfo',{symbol});const m=info.symbols?.find((s:any)=>s.symbol===symbol);market=spotMarket(m);
  const data=await client.mexc('/api/v3/klines',{symbol,interval:interval===60000?'1m':interval===300000?'5m':'15m',startTime:String(begin),endTime:String(end-1),limit:'500'});
  if(!Array.isArray(data))throw Error('Invalid candle response');bars=data.map((b:any)=>({time:Number(b[0]),open:Number(b[1]),high:Number(b[2]),low:Number(b[3]),close:Number(b[4])}));
 }else{
  const info=await client.mexc('/api/v1/contract/detail',{symbol});market=futuresMarket((Array.isArray(info)?info:[info]).find((s:any)=>s.symbol===symbol));
  const data=await client.mexc('/api/v1/contract/kline/'+symbol,{interval:interval===60000?'Min1':interval===300000?'Min5':'Min15',start:String(begin/1000),end:String((end-1)/1000|0)});
  if(!Array.isArray(data.time))throw Error('Invalid candle response');bars=data.time.map((t:number,i:number)=>({time:t*1000,open:Number(data.open?.[i]),high:Number(data.high?.[i]),low:Number(data.low?.[i]),close:Number(data.close?.[i])}));
 }
 bars=bars.filter(b=>b.time>=begin&&b.time+interval<=end);validateBars(bars,interval);
 let funding:FundingPoint[]|undefined,markBars:Bar[]|undefined;
 if(venue==='futures'){try{const data=await client.mexc('/api/v1/contract/funding_rate/history',{symbol,page_num:'1',page_size:'1000'});funding=fundingCoverage(data.resultList,symbol,bars[0].time,bars.at(-1)!.time);}catch{/* Missing funding leaves the study ineligible; candle research still recorded. */}}
 if(venue==='futures'){try{const data=await client.mexc('/api/v1/contract/kline/fair_price/'+symbol,{interval:interval===60000?'Min1':interval===300000?'Min5':'Min15',start:String(begin/1000),end:String((end-1)/1000|0)});const values:Bar[]=data.time.map((t:number,i:number)=>({time:t*1000,open:Number(data.open[i]),high:Number(data.high[i]),low:Number(data.low[i]),close:Number(data.close[i])}));const filtered=values.filter(b=>b.time>=begin&&b.time+interval<=end);validateBars(filtered,interval);if(filtered.length===bars.length&&filtered.every((b,i)=>b.time===bars[i].time))markBars=filtered;}catch{/* Missing marks block higher-leverage promotion. */}}
 if(store.get<any>('storageHealth')?.researchPaused)throw Error('Replay paused: storage reserve required');
 const report={...compareReplay(bars,market,seed,allocation,interval,funding,markBars),time:new Date().toISOString(),id:randomUUID(),from:bars[0].time,to:bars.at(-1)!.time};
 store.db.exec('CREATE TABLE IF NOT EXISTS replay_runs (id TEXT PRIMARY KEY, time TEXT NOT NULL, report TEXT NOT NULL, candles TEXT NOT NULL)');
 store.db.prepare('INSERT INTO replay_runs VALUES (?,?,?,?)').run(report.id,report.time,JSON.stringify(report),JSON.stringify(bars));store.put('latestReplay',report);
 if(markBars){store.db.exec('CREATE TABLE IF NOT EXISTS replay_mark_sources(id TEXT PRIMARY KEY,candles TEXT NOT NULL)');store.db.prepare('INSERT INTO replay_mark_sources VALUES(?,?)').run(report.id,JSON.stringify(markBars));}
 return report;
}
