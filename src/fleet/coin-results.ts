import type {Store} from '../storage';
export function coinResults(store:Store,now=Date.now()){
 const rows=new Map<string,{symbol:string;venue:string;exitFills:number;gains:number;losses:number;realized:number;open:number;openGross:number|null}>();
 const row=(symbol:string,venue:string)=>{const key=venue+':'+symbol;if(!rows.has(key))rows.set(key,{symbol,venue,exitFills:0,gains:0,losses:0,realized:0,open:0,openGross:0});return rows.get(key)!;};
 for(const event of store.db.prepare("SELECT payload FROM events WHERE kind='fleet_close'").all()){
  const p=JSON.parse(String(event.payload));if(typeof p.symbol!=='string'||typeof p.venue!=='string'||!Number.isFinite(p.pnl))continue;
  const r=row(p.symbol,p.venue);r.exitFills++;r.realized+=p.pnl;r.gains+=Math.max(0,p.pnl);r.losses+=Math.min(0,p.pnl);
 }
 const view=store.get<any>('fleetView');const portfolio=store.get<any>('fleetPortfolio');
 for(const p of portfolio?.positions??[]){const r=row(p.market.symbol,p.market.venue);r.open++;const mark=view?.positions?.find((x:any)=>x.id===p.id);const age=now-(view?.monitorTime??view?.time??0);if(age<0||age>60000||!Number.isFinite(mark?.unrealized))r.openGross=null;else if(r.openGross!==null)r.openGross+=mark.unrealized;}
 return [...rows.values()];
}
