import {Store} from './storage';
/** Lagos is UTC+1 year-round. Missing days are absent, never fabricated as zero. */
export function profitCalendar(store:Store){
 const rows=store.db.prepare("SELECT time,kind,payload FROM events WHERE kind IN ('fleet_equity','fleet_open','fleet_close','fleet_funding') AND (time >= datetime('now','-400 days') OR kind IN ('fleet_open','fleet_close')) ORDER BY id").all();
 const holdings=new Map<string,any>();const cutoff=Date.now()-400*86400000;
 const days=new Map<string,any>();let previous:{time:number;equity:number}|undefined;
 for(const row of rows){const time=Date.parse(String(row.time));if(!Number.isFinite(time))continue;const day=new Date(time+3600000).toISOString().slice(0,10),p=JSON.parse(String(row.payload));
  const key=[p.venue,p.symbol,p.side].join(':');
  if(row.kind==='fleet_open'&&typeof p.symbol==='string'&&Number.isFinite(p.qty))holdings.set(key,{symbol:p.symbol,venue:p.venue,side:p.side,qty:p.qty,entry:p.price,leverage:p.leverage??1,margin:p.margin??p.notional??p.price*p.qty,opened:time});
  if(row.kind==='fleet_close'&&holdings.has(key)&&Number.isFinite(p.qty)){const h=holdings.get(key);const ratio=Math.max(0,1-p.qty/h.qty);h.margin*=ratio;h.qty-=p.qty;if(h.qty<=1e-10)holdings.delete(key);}
  if(time<cutoff)continue;
  let d=days.get(day);if(!d){d={day,opening:null,closing:null,change:null,realized:0,fees:0,funding:0,entries:0,exits:0,samples:0,first:null,last:null,gaps:false,trades:[]};days.set(day,d);}
  d.holdings=[...holdings.values()].map(h=>({...h}));
  if(row.kind==='fleet_equity'&&Number.isFinite(p.equity)){
   if(!d.samples){const continuous=previous&&time-previous.time<=120000;d.opening=continuous?previous!.equity:p.equity;d.first=String(row.time);if(!continuous)d.gaps=true;}
   else if(previous&&time-previous.time>120000)d.gaps=true;
   const summary=p.equitySummary;d.samples+=summary?.count??1;d.closing=summary?.lastEquity??p.equity;d.last=summary?.last??String(row.time);d.gaps=d.gaps||summary?.gaps===true;d.aggregated=d.aggregated||!!summary;d.change=d.closing-d.opening;previous={time:Date.parse(d.last),equity:d.closing};
  }
  if(['fleet_open','fleet_close'].includes(String(row.kind)))d.trades.push({time:String(row.time),kind:row.kind,...p});
  if(row.kind==='fleet_open')d.entries++;
  if(row.kind==='fleet_close'){d.exits++;if(Number.isFinite(p.pnl))d.realized+=p.pnl;}
  if(['fleet_open','fleet_close'].includes(String(row.kind))&&Number.isFinite(p.fee))d.fees+=p.fee;
  if(row.kind==='fleet_funding'&&Number.isFinite(p.amount))d.funding+=p.amount;
 }
 return {timezone:'Africa/Lagos',mode:'paper',days:[...days.values()],note:'Observed equity change includes open positions and simulated costs. Gaps and partial days are not full-day results. Realized results allocate entry fees and funding to the exit day; do not add them to equity change.'};
}
