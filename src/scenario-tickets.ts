import {Store} from './storage';
import type {Candidate} from './fleet/types';
function setup(s:Store){s.db.exec("CREATE TABLE IF NOT EXISTS scenario_tickets (id TEXT PRIMARY KEY, market TEXT NOT NULL, status TEXT NOT NULL, opened INTEGER NOT NULL, payload TEXT NOT NULL); CREATE INDEX IF NOT EXISTS scenario_active ON scenario_tickets(market,status)");}
export function recordTickets(s:Store,candidates:Candidate[],now=Date.now()){
 setup(s);s.transaction(()=>{
  for(const row of s.db.prepare("SELECT * FROM scenario_tickets WHERE status='pending' AND opened<?").all(now-86400000)){
   const p=JSON.parse(String(row.payload));p.outcome='Expired after 24 hours; no complete exit observed';p.coverageGap=true;
   s.db.prepare("UPDATE scenario_tickets SET status='expired',payload=? WHERE id=?").run(JSON.stringify(p),row.id);
  }
  for(const c of candidates){const o=c.observation;if(!o||now-o.time>60000||o.time>now||![o.time,o.market.fee,o.bids[0]?.[0],o.asks[0]?.[0]].every(Number.isFinite)||o.bids[0][0]<=0||o.asks[0][0]<=o.bids[0][0])continue;
   const rows=s.db.prepare("SELECT * FROM scenario_tickets WHERE market=? AND status='pending'").all(o.market.id);
   for(const row of rows){const p=JSON.parse(String(row.payload));if(o.time<=p.lastSeen)continue;
    if(o.time-p.lastSeen>120000)p.coverageGap=true;
    p.lastSeen=o.time;const quote=p.side==='long'?o.bids[0][0]:o.asks[0][0],dir=p.side==='long'?1:-1;
    const close=(qty:number,price:number,reason:string)=>{const fill=price*(1-dir*.0005);p.realized+=(fill-p.entry)*qty*dir-fill*qty*o.market.fee;p.remaining=Math.max(0,p.remaining-qty);p.events.push({time:o.time,reason,price:fill,qty});};
    if(dir===1?quote<=p.stop:quote>=p.stop){close(p.remaining,quote,'Stop loss hit');p.outcome='Stop loss hit';}
    else{
     for(let i=0;i<3;i++)if(!p.hit[i]&&(dir===1?quote>=p.targets[i]:quote<=p.targets[i])){p.hit[i]=true;close(i===2?p.remaining:p.qty*(i===0?.25:.25),p.targets[i],'TP'+(i+1)+' hit');}
     if(p.remaining<1e-12)p.outcome='TP3 hit · closed';
     else if(p.hit[1])p.outcome='TP2 hit · remainder pending';else if(p.hit[0])p.outcome='TP1 hit · remainder pending';
     // Tightening is prospective: never infer an earlier stop trigger from a sampled quote.
     if(p.hit[0]){const be=p.entry*(1+dir*(2*o.market.fee+.001));p.stop=dir===1?Math.max(p.stop,be):Math.min(p.stop,be);}
     p.peak=dir===1?Math.max(p.peak,quote):Math.min(p.peak,quote);
     if(p.hit[1])p.stop=dir===1?Math.max(p.stop,p.peak*.94):Math.min(p.stop,p.peak*1.06);
    }
    p.mark=quote;p.openPnl=(quote-p.entry)*p.remaining*dir;p.estimatedTotal=p.realized+p.openPnl;
    s.db.prepare('UPDATE scenario_tickets SET status=?,payload=? WHERE id=?').run(p.remaining<1e-12?'closed':'pending',JSON.stringify(p),row.id);
   }
   const returns=o.closes.slice(-21).slice(1).map((v,i)=>v/o.closes.slice(-21)[i]-1),mean=returns.reduce((a,b)=>a+b,0)/Math.max(1,returns.length);
   const volatility=Math.sqrt(returns.reduce((a,b)=>a+(b-mean)**2,0)/Math.max(1,returns.length))*100;
   for(const side of(o.market.venue==='spot'?['long']:['long','short'])){
    if(s.db.prepare("SELECT id FROM scenario_tickets WHERE market=? AND status='pending' AND json_extract(payload,'$.side')=?").get(o.market.id,side))continue;
    const dir=side==='long'?1:-1,entry=(dir===1?o.asks[0][0]:o.bids[0][0])*(1+dir*.0005),qty=5/(entry*(1+o.market.fee));
    const p={version:'sampled-brackets-v1',symbol:o.market.symbol,venue:o.market.venue,side,notionalBudget:5,entry,qty,remaining:qty,stop:entry*(1-dir*.06),initialStop:entry*(1-dir*.06),targets:[6,12,18].map(n=>entry*(1+dir*n/100)),hit:[false,false,false],peak:entry,lastSeen:o.time,coverageGap:false,mark:entry,realized:-entry*qty*o.market.fee,openPnl:0,estimatedTotal:-entry*qty*o.market.fee,outcome:'Pending · hypothetical position',score:c.score,volatilityPercent:volatility,sizeMeetsMinimum:qty>=o.market.minQty&&entry*qty>=o.market.minNotional,events:[]};
    const id=['sampled-brackets-v1',o.market.id,side,o.candle].join('|');
    s.db.prepare("INSERT OR IGNORE INTO scenario_tickets VALUES (?,?,'pending',?,?)").run(id,o.market.id,o.time,JSON.stringify(p));
   }
  }
 });
}
export function ticketView(s:Store){setup(s);return s.db.prepare('SELECT status,opened,payload FROM scenario_tickets ORDER BY opened DESC LIMIT 100').all().map(r=>({status:r.status,opened:r.opened,...JSON.parse(String(r.payload))}));}
