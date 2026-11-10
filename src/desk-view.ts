import {Store} from './storage';
export function deskView(store:Store,activityPage=0){
 const fleet=store.get<any>('fleetPortfolio');
 const rows=store.db.prepare("SELECT time,kind,payload FROM events WHERE kind NOT IN ('paper_tick','paper_equity','fleet_equity') ORDER BY id DESC LIMIT 51 OFFSET ?").all(Math.max(0,Math.min(1000000,Math.floor(activityPage)))*50);
 const events=rows.slice(0,50).map(r=>({time:r.time,kind:r.kind,payload:JSON.parse(String(r.payload))}));
 const history=store.db.prepare("SELECT time,payload FROM events WHERE kind=? ORDER BY id DESC LIMIT 360").all(fleet?'fleet_equity':'paper_equity').reverse().map(r=>({time:r.time,...JSON.parse(String(r.payload))}));
 const totals=store.db.prepare("SELECT payload FROM events WHERE kind='paper_tick' AND json_extract(payload,'$.action')='paper_close_long'").iterate();
 let closed=0,wins=0,realized=0;
 for(const row of fleet?[]:totals){const p=JSON.parse(String(row.payload));if(p.action==='paper_close_long'&&Number.isFinite(p.pnl)){closed++;if(p.pnl>0)wins++;realized+=p.pnl;}}
 return {activityPage,hasMore:rows.length>50,events,history,performance:fleet?{closed:fleet.closed,wins:fleet.wins,realized:fleet.realized}:{closed,wins,realized},origin:fleet?{equity:fleet.seed,time:new Date(fleet.started).toISOString()}:store.get('paperOrigin')??null,tick:store.get('latestTick')??null,contract:store.get('contractMetadata')??null};
}
