import {Store} from './storage';
import type {Candidate,Observation} from './fleet/types';

// Separate research ledger. Never writes the trading portfolio or creates orders.
const version='forward-quotes-v1';
const horizons=[15*60000,60*60000,4*60*60000];
const tolerance=5*60000;
function setup(s:Store){s.db.exec(`CREATE TABLE IF NOT EXISTS research_quotes (
 id TEXT PRIMARY KEY, market TEXT NOT NULL, opened INTEGER NOT NULL, due INTEGER NOT NULL,
 status TEXT NOT NULL, payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS research_pending ON research_quotes(status,due)`);}
function valid(o:Observation,now:number){return Number.isFinite(o.time)&&now>=o.time&&now-o.time<=60000&&Number.isFinite(o.candle)&&
 [o.bids[0]?.[0],o.asks[0]?.[0]].every(p=>Number.isFinite(p)&&p>0)&&o.bids[0][0]<=o.asks[0][0]&&Number.isFinite(o.market.fee)&&o.market.fee>=0;}
export function recordCounterfactuals(s:Store,candidates:Candidate[],now=Date.now()){
 setup(s);
 const observations=new Map(candidates.filter(c=>c.observation&&valid(c.observation,now)).map(c=>[c.observation!.market.id,c.observation!]));
 s.transaction(()=>{
  let inserted=0,observed=0,missing=0;
  // Compare only with a quote observed at/after the horizon, with bounded lateness.
  for(const row of s.db.prepare("SELECT * FROM research_quotes WHERE status='pending' AND due<=?").all(now)){
   const p=JSON.parse(String(row.payload)),o=observations.get(String(row.market));
   if(o&&o.time>=Number(row.due)&&o.time<=Number(row.due)+tolerance){
    const exit=p.side==='long'?o.bids[0][0]:o.asks[0][0];
    const gross=(exit-p.entry)/p.entry*(p.side==='long'?1:-1)*100;
    // Per entry-notional percentage, 1x; fees and fixed adverse slippage estimate only.
    Object.assign(p,{exit,exitTime:o.time,lateByMs:o.time-Number(row.due),grossPercent:gross,
     afterEstimatedCostsPercent:gross-(p.entryFee+o.market.fee*exit/p.entry)*100-0.1});
    s.db.prepare("UPDATE research_quotes SET status='observed',payload=? WHERE id=?").run(JSON.stringify(p),row.id);observed++;
   }else if(now>Number(row.due)+tolerance){
    p.missingReason='No valid sampled quote within five minutes after the horizon; outcome unknown';
    s.db.prepare("UPDATE research_quotes SET status='missing',payload=? WHERE id=?").run(JSON.stringify(p),row.id);missing++;
   }
  }
  for(const c of candidates){const o=c.observation;if(!o||!valid(o,now))continue;
   const fast=o.closes.slice(-9).reduce((a,b)=>a+b,0)/9,slow=o.closes.slice(-21).reduce((a,b)=>a+b,0)/21;
   const regime=o.closes.length<21?'unknown':fast/slow>1.001?'uptrend':fast/slow<.999?'downtrend':'flat';
   for(const side of(o.market.venue==='futures'?['long','short']:['long']))for(const horizon of horizons){
    const id=[version,o.market.id,o.candle,side,horizon].join('|');
    const p={version,symbol:o.market.symbol,venue:o.market.venue,worker:c.worker,side,regime,
     score:c.score,signalSide:c.side,reasons:c.reasons,signalEligible:c.eligible,
     paperEntryRecorded:null,candle:o.candle,
     entry:side==='long'?o.asks[0][0]:o.bids[0][0],entryFee:o.market.fee,horizonMs:horizon};
    inserted+=Number(s.db.prepare("INSERT OR IGNORE INTO research_quotes VALUES (?,?,?,?,'pending',?)").run(id,o.market.id,o.time,o.time+horizon,JSON.stringify(p)).changes);
   }
  }
  const prior=s.get<any>('researchHealth');s.put('researchHealth',{time:now,version,candidates:candidates.length,fresh:observations.size,inserted,observed,missing,lastInsertedAt:inserted?now:prior?.lastInsertedAt??null});
 });
}
export function researchView(s:Store,now=Date.now()){
 setup(s);
 const counts=s.db.prepare('SELECT status,count(*) AS count FROM research_quotes GROUP BY status').all();
 const groups=s.db.prepare(`SELECT CASE WHEN opened>=? THEN 'Last 24 hours' ELSE 'Previous 24 hours' END AS period,
 json_extract(payload,'$.venue') AS venue,json_extract(payload,'$.side') AS side,json_extract(payload,'$.regime') AS regime,
 json_extract(payload,'$.horizonMs') AS horizonMs,status,count(*) AS samples,
 avg(json_extract(payload,'$.afterEstimatedCostsPercent')) AS meanEstimatedPercent
 FROM research_quotes WHERE opened>=? GROUP BY period,venue,side,regime,horizonMs,status`).all(now-86400000,now-172800000);
 const rows=s.db.prepare('SELECT opened,due,status,payload FROM research_quotes ORDER BY opened DESC,id LIMIT 90').all().map(r=>({opened:r.opened,due:r.due,status:r.status,...JSON.parse(String(r.payload))}));
 const health=s.get<any>('researchHealth')??null;
 const recorderStatus=!health?'No recorder heartbeat. Start the updated scanner; a running older scanner must be restarted.':now-health.time>300000?'Recorder heartbeat is over five minutes old. Scanner may be stopped, outdated or unable to complete scans.':health.fresh===0?'Recorder active, but the last batch had no fresh valid quotes.':'Recorder active. Pending results need a follow-up quote at their target time.';
 return {version,health,recorderStatus,counts,groups,rows,note:'Forward quote comparisons only, not executed trades or portfolio profit. Futures compares both directions at 1x; spot only long. Top-of-book quotes do not prove executable size. Estimated fees and 0.10% round-trip slippage included; funding, borrowing, liquidation and intrahorizon SL/TP/break-even paths NOT modeled. Overlapping samples are not independent. Missing observations are unknown. No automatic strategy changes or live approval.'};
}
