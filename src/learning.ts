import {Store} from './storage';
import type {Candidate} from './fleet/types';

export function strategyPause(store:Store,c:Candidate,now=Date.now()){
 if(store.get<any>('executionDrill')?.passed===false)return 'Candidate recovery drill failure; new entries paused';
 if(store.get<any>('engineReplay')?.failed>0)return 'Candidate recorded-engine replay mismatch; new entries paused';
 const change=store.get<Record<string,{until:number}>>('marketChanges')?.[c.id];if(change&&change.until>now)return 'Candidate rapid market change; observe fresh prices before new entry';
 const condition=c.evidence?.condition;if(!condition)return;
 const rows=store.db.prepare("SELECT time,payload FROM events WHERE kind='fleet_close' ORDER BY id DESC LIMIT 100").all().map(r=>({time:Date.parse(String(r.time)),p:JSON.parse(String(r.payload))}));
 const recent=rows.filter(r=>!r.p.partial&&r.p.regime===condition&&r.p.venue===c.observation?.market.venue&&r.p.strategyVersion&&now-r.time>=0&&now-r.time<7*86400000).slice(0,5);
 const result=(p:any)=>p.positionPnl??p.pnl;
 if(recent.length===5&&recent.every(r=>Number.isFinite(result(r.p)))&&recent.filter(r=>result(r.p)<0).length>=4&&recent.reduce((s,r)=>s+result(r.p),0)<0&&now-recent[0].time<86400000)return 'Candidate market-condition cooldown after recent losses; observe for 24 hours';
}

export function assessLeverage(reports:any[],now=Date.now()){
 const groups=new Map<string,any[]>();
 for(const r of reports){const time=Date.parse(r.time);if(r.market?.venue!=='futures'||!r.market.id||!r.leverageStudy||!Number.isFinite(time)||time>now||now-time>14*86400000||!Number.isFinite(r.from)||!Number.isFinite(r.to)||r.from>=r.to||r.to>now)continue;
  const key=r.market.id+':'+r.interval;groups.set(key,[...(groups.get(key)??[]),r]);}
 return [...groups].map(([key,rows])=>{
  const windows:any[]=[];let end=-Infinity;for(const r of rows.sort((a,b)=>a.from-b.from)){if(r.from<=end)continue;windows.push(r);end=r.to;}
  const recent=windows.slice(-10),last=recent.at(-1),leverage=last.leverageStudy.selectedLeverage,takeProfit=last.leverageStudy.takeProfit;
  const results=recent.map(r=>r.leverageStudy.holdouts?.find((v:any)=>v.leverage===leverage)?.result);
  const trades=results.reduce((sum,r)=>sum+(Number.isFinite(r?.tradeCount)?r.tradeCount:0),0);
  const valid=recent.length>=3&&trades>=30&&Number.isInteger(leverage)&&leverage>=2&&leverage<=5&&[0,12,24].includes(takeProfit)&&recent.every((r,i)=>{
   const study=r.leverageStudy,h=results[i],baseline=study.holdouts?.find((v:any)=>v.leverage===1)?.result;
   const stress=study.stresses?.find((v:any)=>v.leverage===leverage)?.result;
   return study.version==='paper-leverage-v2'&&study.markPricesComplete===true&&Number.isFinite(stress?.returnPercent)&&stress.returnPercent>0&&Number.isFinite(stress.maxDrawdown)&&stress.maxDrawdown<=10&&Array.isArray(stress.trades)&&stress.trades.every((t:any)=>t.reason!=='paper_margin_guard')&&study.fundingComplete===true&&study.selectedLeverage===leverage&&study.takeProfit===takeProfit&&h?.tradeCount>=5&&Number.isFinite(h.returnPercent)&&h.returnPercent>0&&Number.isFinite(baseline?.returnPercent)&&h.returnPercent>baseline.returnPercent&&Number.isFinite(h.maxDrawdown)&&h.maxDrawdown<=5&&h.ambiguousCandles===0&&Array.isArray(h.trades)&&h.trades.length===h.tradeCount&&h.trades.every((t:any)=>Number.isFinite(t.pnl)&&t.leverage===leverage&&t.reason!=='paper_margin_guard');
  });
  return {key,evidenceVersion:'paper-leverage-v2',market:last.market.id,symbol:last.market.symbol,interval:last.interval,leverage,takeProfit,eligible:valid,windows:recent.length,trades,expires:Date.parse(last.time)+86400000,reportIds:recent.map(r=>r.id),reason:valid?'At least three independent funded holdouts outperform 1x; experimental paper only':'Needs three independent funded/mark-price windows, positive cost stress tests, 30 holdout trades, consistent leverage/exit selection, positive returns exceeding 1x, drawdown ≤5%, no ambiguous candles or margin-guard exits'};
 });
}

/** Bounded, auditable strategy evaluation, not model retraining or permission to trade. */
export function assessLearning(reports:any[],now=Date.now()){
 const groups=new Map<string,any[]>();
 for(const r of reports){const age=now-Date.parse(r.time);if(age<0||age>14*86400000||!r.market?.id||!Number.isFinite(r.from)||!Number.isFinite(r.to)||r.to>now||r.from>=r.to||![0,12,24].includes(r.selectedTakeProfit))continue;
  const key=r.market.id+':'+r.interval;groups.set(key,[...(groups.get(key)??[]),r]);}
 return [...groups].map(([key,reports])=>{
  const independent:any[]=[];let end=-Infinity;
  for(const r of reports.sort((a,b)=>a.from-b.from)){if(r.from<=end)continue;independent.push(r);end=r.to;}
  const recent=independent.slice(-3),latest=recent.at(-1),tp=latest?.selectedTakeProfit;
  const trades=recent.reduce((n,r)=>n+(Number.isFinite(r.holdout?.tradeCount)?r.holdout.tradeCount:0),0);
  const valid=recent.length===3&&trades>=30&&recent.every(r=>r.version==='candle-replay-v1'&&r.market.venue==='spot'&&r.selectedTakeProfit===tp&&r.holdout?.tradeCount>=5&&Number.isFinite(r.holdout.returnPercent)&&r.holdout.returnPercent>0&&Number.isFinite(r.holdout.maxDrawdown)&&r.holdout.maxDrawdown<=5&&r.holdout.ambiguousCandles===0);
  return {key,market:latest?.market.id,symbol:latest?.market.symbol,venue:latest?.market.venue,interval:latest?.interval,windows:recent.length,trades,takeProfit:tp,eligible:valid,expires:latest?Date.parse(latest.time)+86400000:0,
   reason:valid?'Consistent positive independent holdouts; experimental paper exit selection only':latest?.market.venue==='futures'?'Futures replay lacks historical funding; observe only':'Needs three independent recent windows, 30 holdout trades, consistent selection, positive returns and drawdown ≤5%',reportIds:recent.map(r=>r.id)};
 });
}
export function refreshLearning(store:Store,now=Date.now()){
 const previous=store.get<any>('learning');if(previous&&now-previous.time<300000)return previous;
 const exists=store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='replay_runs'").get();
 const reports=exists?store.db.prepare('SELECT report FROM replay_runs ORDER BY time DESC LIMIT 500').all().map(r=>JSON.parse(String(r.report))):[];
 const policies=assessLearning(reports,now),leveragePolicies=assessLeverage(reports,now);
 const signature=JSON.stringify({exits:policies.filter(p=>p.eligible&&p.expires>now).map(p=>[p.key,p.takeProfit,p.expires]),leverage:leveragePolicies.filter(p=>p.eligible&&p.expires>now).map(p=>[p.key,p.leverage,p.expires])});
 if(store.get<string>('policySignature')!==signature){store.event('research_policy_review',{reason:'Recorded eligibility changed. New positions still require current evidence and all risk gates.',policies,leveragePolicies});store.put('policySignature',signature);}
 const rows=store.db.prepare("SELECT time,payload FROM events WHERE kind='fleet_close' ORDER BY id DESC LIMIT 500").all();
 const performance={recent:{trades:0,net:0},previous:{trades:0,net:0}},sessions:Record<string,{trades:number;net:number}>={};
 for(const r of rows){const age=now-Date.parse(String(r.time)),p=JSON.parse(String(r.payload));if(age<0||age>=14*86400000||!Number.isFinite(p.pnl))continue;const group=age<7*86400000?performance.recent:performance.previous;group.trades++;group.net+=p.pnl;const hour=new Date(Date.parse(String(r.time))+3600000).getUTCHours(),key=hour<6?'00–06':hour<12?'06–12':hour<18?'12–18':'18–24';const bucket=sessions[key]??={trades:0,net:0};bucket.trades++;bucket.net+=p.pnl;}
 const result={time:now,policies,leveragePolicies,performance,sessions,note:'Rolling research evaluation, not AI model retraining. Session results use exit time in Lagos and do not establish a predictive pattern. Closed-fill totals exclude separate funding corrections. Risk rules remain authoritative.'};
 store.put('learning',result);return result;
}
export function learnedExit(store:Store,market:string,fallback:number,now=Date.now()){
 if(store.get<any>('engineReplay')?.failed>0)return {takeProfit:fallback,source:'research paused: engine replay mismatch'};
 const state=store.get<any>('learning');if(!state||now<state.time||now-state.time>600000)return {takeProfit:fallback,source:'configured'};
 const candidates=(state.policies??[]).filter((p:any)=>p.market===market&&p.eligible&&p.expires>now);
 if(!candidates.length||new Set(candidates.map((p:any)=>p.takeProfit)).size!==1)return {takeProfit:fallback,source:'configured'};
 return {takeProfit:candidates[0].takeProfit,source:'validated paper research',reportIds:candidates[0].reportIds};
}
