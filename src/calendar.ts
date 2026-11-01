import {Store} from './storage';
/** Lagos is UTC+1 year-round. Missing days are absent, never fabricated as zero. */
export function profitCalendar(store:Store){
 const rows=store.db.prepare("SELECT time,kind,payload FROM events WHERE kind IN ('fleet_equity','fleet_open','fleet_close','fleet_funding') AND time >= datetime('now','-400 days') ORDER BY id").all();
 const days=new Map<string,any>();let previous:{time:number;equity:number}|undefined;
 for(const row of rows){const time=Date.parse(String(row.time));if(!Number.isFinite(time))continue;const day=new Date(time+3600000).toISOString().slice(0,10),p=JSON.parse(String(row.payload));
  let d=days.get(day);if(!d){d={day,opening:null,closing:null,change:null,realized:0,fees:0,funding:0,entries:0,exits:0,samples:0,first:null,last:null,gaps:false};days.set(day,d);}
  if(row.kind==='fleet_equity'&&Number.isFinite(p.equity)){
   if(!d.samples){const continuous=previous&&time-previous.time<=120000;d.opening=continuous?previous!.equity:p.equity;d.first=String(row.time);if(!continuous)d.gaps=true;}
   else if(previous&&time-previous.time>120000)d.gaps=true;
   d.samples++;d.closing=p.equity;d.last=String(row.time);d.change=d.closing-d.opening;previous={time,equity:p.equity};
  }
  if(row.kind==='fleet_open')d.entries++;
  if(row.kind==='fleet_close'){d.exits++;if(Number.isFinite(p.pnl))d.realized+=p.pnl;}
  if(['fleet_open','fleet_close'].includes(String(row.kind))&&Number.isFinite(p.fee))d.fees+=p.fee;
  if(row.kind==='fleet_funding'&&Number.isFinite(p.amount))d.funding+=p.amount;
 }
 return {timezone:'Africa/Lagos',mode:'paper',days:[...days.values()],note:'Observed equity change includes open positions and simulated costs. Gaps and partial days are not full-day results. Realized results allocate entry fees and funding to the exit day; do not add them to equity change.'};
}
