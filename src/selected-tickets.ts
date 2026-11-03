import {Store} from './storage';
import {evaluate} from './fleet/strategy';
import {PublicData} from './fleet/data';
import {reconstructGap,type GapBar} from './gap-replay';
import type {Candidate,Market,Observation,Side,Worker} from './fleet/types';

const VERSION='selected-trend-v1', GAP=120000, DAY=86400000;
export const researchDay=(time:number)=>new Date(time+3600000).toISOString().slice(0,10);
type Status='waiting'|'open'|'closed'|'expired'|'interrupted';
interface Event {time:number;kind:string;reason:string;price?:number;pnl?:number;}
interface Ticket {
 id:string;version:string;market:Market;worker:Worker;side:Side;selected:number;day:string;
 status:Status;lastSeen:number;expires:number;trigger:number;invalidation:number;score:number;
 evidence:Record<string,unknown>;reason:string;entry?:number;entered?:number;closed?:number;
 qty:number;stop?:number;targets:number[];hit:boolean[];peak?:number;mark?:number;
 realized:number;openPnl?:number;fundingBoundary?:number;events:Event[];
 gapReview?:{version?:number;checked:number;complete:boolean;bars:number;from:number;to:number;low:number;high:number;possibleTouches:string[];reconstruction?:ReturnType<typeof reconstructGap>};
 recovery?:{to:number;cursor:number;bars:GapBar[]};
 gapAttempt?:number;
}
function setup(s:Store){s.db.exec(`CREATE TABLE IF NOT EXISTS selected_tickets(id TEXT PRIMARY KEY,day TEXT NOT NULL,status TEXT NOT NULL,selected INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS selected_ticket_status ON selected_tickets(status);
 CREATE TABLE IF NOT EXISTS research_runtime(day TEXT PRIMARY KEY,milliseconds REAL NOT NULL);`);}
function all(s:Store):Ticket[]{return s.db.prepare('SELECT payload FROM selected_tickets ORDER BY selected,id').all().map(r=>JSON.parse(String(r.payload)));}
function save(s:Store,p:Ticket){s.db.prepare('INSERT INTO selected_tickets VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,payload=excluded.payload').run(p.id,p.day,p.status,p.selected,JSON.stringify(p));}
function active(p:Ticket){return p.status==='waiting'||p.status==='open';}
function event(p:Ticket,time:number,kind:string,reason:string,extra:Partial<Event>={}){p.reason=reason;p.events.push({time,kind,reason,...extra});}
function valid(o:Observation,now:number){
 const m=o.market;
 return now>=o.time&&now-o.time<=60000&&Number.isFinite(o.time)&&
 [m.step,m.minQty,m.maxQty,m.minNotional,m.fee].every(Number.isFinite)&&m.step>0&&m.minQty>0&&m.maxQty>=m.minQty&&m.minNotional>=0&&m.fee>=0&&m.fee<=.02&&
 o.bids.length>0&&o.asks.length>0&&[...o.bids,...o.asks].every(([p,q])=>Number.isFinite(p)&&p>0&&Number.isFinite(q)&&q>0)&&o.bids[0][0]<o.asks[0][0];
}
function fill(o:Observation,side:Side,qty:number,entry:boolean){
 const buying=entry?side==='long':side==='short',levels=buying?o.asks:o.bids;let left=qty,cost=0;
 for(const [price,available] of levels){const used=Math.min(left,available);cost+=used*price;left-=used;if(left<=1e-12)break;}
 if(left>1e-10)throw Error('Insufficient visible depth');
 return cost/qty*(buying?1.0005:.9995);
}
function size(o:Observation,side:Side){
 const m=o.market,reference=side==='long'?o.asks[0][0]*1.0005:o.bids[0][0]*.9995;
 // Five dollars is a research scenario budget, never a change to the account allocation.
 const qty=Math.floor(5/(reference*(1+m.fee))/m.step)*m.step;
 if(qty<m.minQty||qty>m.maxQty||qty<=0)throw Error('Research budget below quantity rules');
 const price=fill(o,side,qty,true),notional=qty*price;
 if(notional<m.minNotional||notional>(m.maxNotional??Infinity)||notional*(1+m.fee)>5+1e-8)throw Error('Research budget outside notional rules');
 return {qty,price};
}
function interrupt(p:Ticket,time:number,reason:string){p.status='interrupted';p.closed=time;p.openPnl=undefined;event(p,time,'unknown',reason);}
/** Review missed evidence separately from execution. Never resurrect or settle an interrupted ticket. */
export async function reviewSelectedGaps(s:Store,client:PublicData,now=Date.now()){
 setup(s);
 const p=all(s).find(p=>p.status==='interrupted'&&p.events.some(e=>e.kind==='unknown'&&e.reason.includes('two minutes'))&&(p.gapReview?.version!==2||['open','waiting'].includes(p.gapReview.reconstruction?.status??''))&&now-(p.gapAttempt??0)>=120000);
 if(!p)return;
 p.gapAttempt=now;save(s,p);
 const beginning=Math.floor(p.lastSeen/60000)*60000;
 const recovery=p.recovery??{to:Math.floor(now/60000)*60000,cursor:beginning,bars:[]};
 if(recovery.cursor>=recovery.to)recovery.to=Math.floor(now/60000)*60000;
 const from=recovery.cursor,to=recovery.to;
 // One page per cycle; durable cursor permits multi-day recovery without blocking protection.
 const end=Math.min(to,from+499*60000);
 try{
  let bars:{time:number;open:number;high:number;low:number;close:number}[];
  if(p.market.venue==='spot'){
   const raw=await client.mexc('/api/v3/klines',{symbol:p.market.symbol,interval:'1m',startTime:String(from),endTime:String(end-1),limit:'500'});
   if(!Array.isArray(raw))throw Error('Missing candles');
   bars=raw.map((r:any)=>({time:Number(r[0]),open:Number(r[1]),high:Number(r[2]),low:Number(r[3]),close:Number(r[4])}));
  }else{
   const raw=await client.mexc('/api/v1/contract/kline/'+p.market.symbol,{interval:'Min1',start:String(from/1000),end:String(end/1000)});
   if(!Array.isArray(raw.time))throw Error('Missing candles');
   bars=raw.time.map((t:any,i:number)=>({time:Number(t)*1000,open:Number(raw.open?.[i]),high:Number(raw.high?.[i]),low:Number(raw.low?.[i]),close:Number(raw.close?.[i])}));
  }
  bars=bars.filter(b=>b.time>=from&&b.time<end&&b.time+60000<=now).sort((a,b)=>a.time-b.time);
  if(!bars.length||bars.some((b,i)=>!Object.values(b).every(Number.isFinite)||b.time%60000!==0||Math.min(b.low,b.open,b.close)<=0||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||i>0&&b.time<=bars[i-1].time))throw Error('Invalid candles');
  recovery.bars.push(...bars);recovery.cursor=end;
  const current=all(s).find(x=>x.id===p.id);if(!current)return;
  current.recovery=recovery;
  if(end<to){save(s,current);return;}
  bars=recovery.bars;
  const low=bars.reduce((n,b)=>Math.min(n,b.low),Infinity),high=bars.reduce((n,b)=>Math.max(n,b.high),-Infinity);
  const levels:[string,number|undefined][]=[['Entry trigger',p.trigger],['Stop',p.stop],...p.targets.map((v,i)=>['TP'+(i+1),v] as [string,number])];
  const possibleTouches=levels.filter(([,v])=>v!==undefined&&bars.some(b=>b.low<=v&&b.high>=v)).map(([name])=>name);
  const complete=bars[0].time===beginning&&bars.at(-1)!.time+60000===to&&bars.every((b,i)=>i===0||b.time-bars[i-1].time===60000);
  // Re-read to avoid overwriting concurrent monitor updates during the request.
  current.gapReview={version:2,checked:now,complete,bars:bars.length,from:bars[0].time,to:bars.at(-1)!.time+60000,low,high,possibleTouches,reconstruction:complete?reconstructGap(p,bars):undefined};
  const outcome=current.gapReview.reconstruction?.status;
  if(!['open','waiting'].includes(outcome??''))delete current.recovery;
  if(p.gapReview?.reconstruction?.status!==outcome||!p.gapReview)current.events.push({time:now,kind:'gap_review',reason:(complete?'Closed-minute coverage recovered':'Partial closed-minute coverage only')+'. Possible level touches: '+(possibleTouches.join(', ')||'none in returned ranges')+'. Boundary minutes may include time before the gap. Intraminute order and fills are unknown; any candle estimate is recorded separately.'});
  save(s,current);
 }catch{ /* Saved attempt is retried after two minutes. Missing evidence never becomes a result. */ }
}
/** No synthetic fills across downtime. Called even when every network request fails. */
export function advanceSelectedTickets(s:Store,observations:Observation[],now=Date.now()){
 setup(s);s.transaction(()=>{
  const byId=new Map(observations.filter(o=>valid(o,now)).map(o=>[o.market.id,o]));
  for(const p of all(s).filter(active)){
   if(now-p.lastSeen>GAP){interrupt(p,now,'Outcome unknown: more than two minutes without a validated observation. No offline fill reconstructed.');save(s,p);continue;}
   const o=byId.get(p.market.id);if(!o||o.time<=p.lastSeen)continue;
   p.lastSeen=o.time;const dir=p.side==='long'?1:-1;
   if(p.status==='waiting'){
    if(now>=p.expires){p.status='expired';p.closed=now;event(p,now,'expired','Entry window expired without an observed entry');save(s,p);continue;}
    const quote=p.side==='long'?o.asks[0][0]:o.bids[0][0];
    if(dir*(quote-p.invalidation)<=0){p.status='expired';p.closed=now;event(p,now,'expired','Setup invalidated before entry');save(s,p);continue;}
    if(dir*(quote-p.trigger)<0){save(s,p);continue;}
    const fresh=evaluate(p.worker,o,now);
    if(!fresh.eligible||fresh.side!==p.side){p.status='expired';p.closed=now;event(p,now,'expired','Entry trigger reached but current strategy filters no longer pass');save(s,p);continue;}
    if(dir*(quote-p.trigger)/p.trigger>.003){p.status='expired';p.closed=now;event(p,now,'expired','Entry moved more than 0.3% beyond trigger; not chasing');save(s,p);continue;}
    try{const f=size(o,p.side);p.qty=f.qty;p.entry=f.price;}catch{p.status='expired';p.closed=now;event(p,now,'expired','Entry could not satisfy the $5 budget, exchange size rules or visible depth');save(s,p);continue;}
    p.status='open';p.entered=o.time;p.stop=p.entry*(1-dir*.06);p.targets=[6,12,18].map(n=>p.entry!*(1+dir*n/100));p.peak=p.entry;
    p.realized=-p.entry*p.qty*o.market.fee;p.mark=p.entry;p.openPnl=0;p.fundingBoundary=o.funding?.next;
    event(p,o.time,'entry','Paper entry filled from observed depth plus 0.05% adverse slippage',{price:p.entry,pnl:p.realized});save(s,p);continue;
   }
   if(p.market.venue==='futures'&&(!p.fundingBoundary||now>=p.fundingBoundary)){interrupt(p,now,'Funding settlement crossed or unavailable: result incomplete; funding is not modeled in this research version');save(s,p);continue;}
   const quote=p.side==='long'?o.bids[0][0]:o.asks[0][0];p.mark=quote;p.openPnl=(quote-p.entry!)*p.qty*dir;
   const stopped=dir*(quote-p.stop!)<=0;
   let reason=stopped?'Stop loss hit':now-p.entered!>=4*3600000?'Four-hour time exit':'';
   if(!reason){
    for(let i=0;i<3;i++)if(!p.hit[i]&&dir*(quote-p.targets[i])>=0){p.hit[i]=true;event(p,o.time,'tp'+(i+1),'TP'+(i+1)+' reached at an observed quote'+(i<2?' · position remains open':''),{price:quote});}
    if(p.hit[2])reason='TP3 hit';
   }
   if(reason){
    try{const price=fill(o,p.side,p.qty,false),pnl=(price-p.entry!)*p.qty*dir-price*p.qty*o.market.fee;
     p.realized+=pnl;p.openPnl=0;p.status='closed';p.closed=o.time;event(p,o.time,stopped?'sl':'exit',reason,{price,pnl});
    }catch{interrupt(p,o.time,'Exit triggered but visible depth could not fill the position; outcome incomplete');}
   }else{
    const old=p.stop!;p.peak=dir===1?Math.max(p.peak!,quote):Math.min(p.peak!,quote);
    if(p.hit[0]){const be=p.entry!*(1+dir*(2*o.market.fee+.001));p.stop=dir===1?Math.max(p.stop!,be):Math.min(p.stop!,be);}
    if(p.hit[1])p.stop=dir===1?Math.max(p.stop!,p.targets[0],p.peak*(1-.06)):Math.min(p.stop!,p.targets[0],p.peak*(1+.06));
    if(old!==p.stop)event(p,o.time,'stop','Protective stop tightened for subsequent observations',{price:p.stop});
   }
   save(s,p);
  }
 });
}
/** Rank a whole scan deterministically. No random choices, forced quota, or opposing tickets. */
export function selectTickets(s:Store,candidates:Candidate[],now=Date.now()){
 setup(s);s.transaction(()=>{
  const tickets=all(s),day=researchDay(now);let used=tickets.filter(p=>p.day===day).length;
  const rejected:Record<string,number>={};let picked=0;
  const ranked=candidates.filter(c=>c.observation&&valid(c.observation,now)).map(c=>({...evaluate(c.worker,c.observation!,now),observation:c.observation!})).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)||a.worker.localeCompare(b.worker));
  for(const c of ranked){
   let blocked=c.eligible?'':c.reasons.join(', ');
   if(!blocked&&used>=3)blocked='Daily maximum of three selected setups reached';
   if(!blocked&&tickets.some(p=>p.market.base===c.observation.market.base&&(active(p)||p.day===day)))blocked='Coin already selected today or still active';
   if(!blocked&&tickets.filter(active).length>=3)blocked='Three active setups already monitored';
   if(!blocked)try{size(c.observation,c.side);}catch{blocked='$5 research budget fails exchange size or depth rules';}
   if(blocked){rejected[blocked]=(rejected[blocked]??0)+1;continue;}
   const o=c.observation,dir=c.side==='long'?1:-1,quote=c.side==='long'?o.asks[0][0]:o.bids[0][0];
   const p:Ticket={id:[VERSION,o.market.id,o.candle,c.side].join('|'),version:VERSION,market:o.market,worker:c.worker,side:c.side,selected:now,day,status:'waiting',lastSeen:o.time,expires:now+1800000,trigger:quote*(1+dir*.001),invalidation:quote*(1-dir*.01),score:c.score,evidence:c.evidence??{},reason:'',qty:0,targets:[],hit:[false,false,false],realized:0,events:[]};
   if(tickets.some(t=>t.id===p.id))continue;
   event(p,now,'selected','Trend, momentum, spread, turnover and venue checks passed. Waiting for a further 0.1% directional move, up to 30 minutes.');
   save(s,p);tickets.push(p);used++;picked++;
  }
  const missing=candidates.length-ranked.length;if(missing)rejected['Missing, invalid or stale observations']=missing;
  s.put('selectedResearchHealth',{time:now,examined:candidates.length,ranked:ranked.length,picked,used,rejected,version:VERSION});
 });
}
export function selectedMarkets(s:Store){setup(s);return [...new Map(all(s).filter(active).map(p=>[p.market.id,{market:p.market,volume24:Number(p.evidence.volume24)}])).values()];}
export function recordResearchRuntime(s:Store,now=Date.now()){
 setup(s);s.transaction(()=>{const previous=s.get<number>('selectedResearchHeartbeat');
  if(previous&&now>previous&&now-previous<=GAP){let start=previous;while(start<now){const boundary=Math.floor((start+3600000)/DAY)*DAY+DAY-3600000,end=Math.min(now,boundary);s.db.prepare('INSERT INTO research_runtime VALUES(?,?) ON CONFLICT(day) DO UPDATE SET milliseconds=milliseconds+excluded.milliseconds').run(researchDay(start),end-start);start=end;}}
  s.put('selectedResearchHeartbeat',now);
 });
}
export function selectedView(s:Store,now=Date.now()){
 setup(s);const tickets=all(s),days=new Map<string,any>();
 const day=(key:string)=>{if(!days.has(key))days.set(key,{day:key,selected:0,entries:0,stops:0,tp1:0,tp2:0,tp3:0,closed:0,unknown:0,expired:0,recordedPnl:0,completedPnl:0,estimatedPnl:0,estimatedClosed:0,runningMinutes:0,events:[]});return days.get(key);};
 for(const p of tickets){for(const e of p.events){const d=day(researchDay(e.time));if(e.kind==='selected')d.selected++;if(e.kind==='entry')d.entries++;if(e.kind==='sl')d.stops++;if(['tp1','tp2','tp3'].includes(e.kind))d[e.kind]++;if(e.kind==='unknown')d.unknown++;if(e.kind==='expired')d.expired++;d.recordedPnl+=e.pnl??0;d.events.push({...e,symbol:p.market.symbol,side:p.side});}
  const estimate=p.gapReview?.reconstruction;if(estimate?.status==='closed'&&estimate.pnl!==undefined){const exit=estimate.events.at(-1);if(exit){const d=day(researchDay(exit.time));d.estimatedClosed++;d.estimatedPnl+=estimate.pnl;}}
  if(p.status==='closed'&&p.closed){const d=day(researchDay(p.closed));d.closed++;d.completedPnl+=p.realized;}
 }
 for(const r of s.db.prepare('SELECT * FROM research_runtime').all())day(String(r.day)).runningMinutes=Number(r.milliseconds)/60000;
 const windows=[{label:'Last 7 days',from:now-7*DAY,to:now},{label:'Previous 7 days',from:now-14*DAY,to:now-7*DAY}].map(w=>{const selected=tickets.filter(p=>p.selected>=w.from&&p.selected<w.to),closed=selected.filter(p=>p.status==='closed');return {...w,selected:selected.length,completed:closed.length,wins:closed.filter(p=>p.realized>0).length,net:closed.reduce((n,p)=>n+p.realized,0),incomplete:selected.filter(p=>p.status==='interrupted').length,pending:selected.filter(active).length};});
 return {version:VERSION,health:s.get('selectedResearchHealth')??null,monitor:s.get('selectedResearchMonitor')??null,lastMonitor:s.get('selectedResearchHeartbeat')??null,tickets:tickets.slice(-100).reverse(),days:[...days.values()].sort((a,b)=>a.day.localeCompare(b.day)),windows,legacyCount:s.db.prepare("SELECT name FROM sqlite_master WHERE name='scenario_tickets'").get()?Number(s.db.prepare('SELECT count(*) AS n FROM scenario_tickets').get()!.n):0};
}
