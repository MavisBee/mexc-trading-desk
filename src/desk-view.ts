import {Store} from './storage';
export function deskView(store:Store){
 const rows=store.db.prepare("SELECT time,kind,payload FROM events WHERE kind NOT IN ('paper_tick','paper_equity') ORDER BY id DESC LIMIT 150").all();
 const events=rows.map(r=>({time:r.time,kind:r.kind,payload:JSON.parse(String(r.payload))}));
 const history=store.db.prepare("SELECT time,payload FROM events WHERE kind='paper_equity' ORDER BY id DESC LIMIT 360").all().reverse().map(r=>({time:r.time,...JSON.parse(String(r.payload))}));
 const totals=store.db.prepare("SELECT payload FROM events WHERE kind='paper_tick' AND json_extract(payload,'$.action')='paper_close_long'").iterate();
 let closed=0,wins=0,realized=0;
 for(const row of totals){const p=JSON.parse(String(row.payload));if(p.action==='paper_close_long'&&Number.isFinite(p.pnl)){closed++;if(p.pnl>0)wins++;realized+=p.pnl;}}
 return {events,history,performance:{closed,wins,realized},origin:store.get('paperOrigin')??null,tick:store.get('latestTick')??null,contract:store.get('contractMetadata')??null};
}
