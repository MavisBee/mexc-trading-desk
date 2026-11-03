export interface GapBar {time:number;open:number;high:number;low:number;close:number;}
export interface GapPlan {side:'long'|'short';lastSeen:number;expires:number;trigger:number;invalidation:number;entry?:number;entered?:number;stop?:number;targets:number[];hit:boolean[];peak?:number;qty:number;realized:number;market:{fee:number;step:number;minQty:number;maxQty:number;minNotional:number;maxNotional?:number;venue:string};fundingBoundary?:number;}
/** Candle-only counterfactual, separate from observed fills and the account ledger. */
export function reconstructGap(p:GapPlan,bars:GapBar[]){
 const d=p.side==='long'?1:-1,events:{time:number;kind:string;price?:number;note:string}[]=[];
 let entry=p.entry,entered=p.entered,stop=p.stop,targets=[...p.targets],hit=[...p.hit],peak=p.peak??entry,qty=p.qty,pnl=p.realized;
 const result=(status:string,note:string)=>({status,note,entry,entered,qty,leverage:1,notional:entry?entry*qty:0,stop,targets,pnl:status==='closed'?pnl:undefined,events});
 for(const b of bars){
  if(![b.time,b.open,b.high,b.low,b.close].every(Number.isFinite)||b.low<=0||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close))return result('unknown','Invalid candle');
  // Only complete minutes wholly after the saved quote can establish chronology.
  if(b.time<p.lastSeen){
   const levels=entry?[stop,...targets]:[p.trigger,p.invalidation];
   if(levels.some(v=>v!==undefined&&b.low<=v&&b.high>=v))return result('ambiguous','A relevant level lies in the boundary minute; its timing relative to the last quote is unknown');
   continue;
  }
  if(!entry){
   if(b.time>=p.expires)return result('expired','No candle entry before the saved entry deadline');
   const trigger=d===1?b.high>=p.trigger:b.low<=p.trigger,invalid=d===1?b.low<=p.invalidation:b.high>=p.invalidation;
   if(trigger&&invalid)return result('ambiguous','Entry and invalidation touched in the same minute');
   if(invalid)return result('expired','Invalidation reached before the entry trigger');
   if(!trigger)continue;
   if(b.time+60000>p.expires)return result('ambiguous','Entry minute crosses the saved expiry time');
   const raw=d===1?Math.max(b.open,p.trigger):Math.min(b.open,p.trigger);
   if(d*(raw-p.trigger)/p.trigger>.003)return result('expired','Opening gap exceeded the saved chase limit');
   entry=raw*(1+d*.0005);entered=b.time;qty=Math.floor(5/(entry*(1+p.market.fee))/p.market.step)*p.market.step;
   if(qty<p.market.minQty||qty>p.market.maxQty||entry*qty<p.market.minNotional||entry*qty>(p.market.maxNotional??Infinity))return result('untradable','Historical scenario fails saved size rules');
   pnl=-entry*qty*p.market.fee;stop=entry*(1-d*.06);targets=[6,12,18].map(n=>entry!*(1+d*n/100));peak=entry;
   events.push({time:b.time,kind:'estimated entry',price:entry,note:'Conditional candle simulation; historical spread, depth and entry score unavailable'});
   if((d===1?b.low<=stop:b.high>=stop)||targets.some(v=>d===1?b.high>=v:b.low<=v))return result('ambiguous','Entry and an exit/milestone occur within the same minute');
   continue;
  }
  if(stop===undefined||targets.length!==3)return result('unknown','Saved protection is incomplete');
  if(p.market.venue==='futures'&&(!p.fundingBoundary||b.time+60000>=p.fundingBoundary))return result('unknown','Funding settlement not reconstructed');
  const sl=d===1?b.low<=stop:b.high>=stop,tp=targets.map((v,i)=>!hit[i]&&(d===1?b.high>=v:b.low<=v));
  if(sl&&tp.some(Boolean))return result('ambiguous','Stop and target touched in one minute; execution order unknown');
  const timed=entered!==undefined&&b.time>=entered+4*3600000;
  if(sl||tp[2]||timed){
   const raw=timed?b.open:sl?(d===1?Math.min(b.open,stop):Math.max(b.open,stop)):targets[2];
   const exit=raw*(1-d*.0005);pnl+=(exit-entry)*qty*d-exit*qty*p.market.fee;
   events.push({time:b.time,kind:timed?'estimated time exit':sl?'estimated SL':'estimated TP3',price:exit,note:'Minute-resolution candle estimate with fees and 0.05% exit slippage'});
   return result('closed','Candle-based paper estimate, not an observed or exchange-confirmed fill');
  }
  for(let i=0;i<3;i++)if(tp[i]){hit[i]=true;events.push({time:b.time,kind:'estimated TP'+(i+1),price:targets[i],note:'Milestone, not partial sale'});}
  peak=d===1?Math.max(peak??entry,b.high):Math.min(peak??entry,b.low);
  let next=stop;if(hit[0]){const be=entry*(1+d*(2*p.market.fee+.001));next=d===1?Math.max(next,be):Math.min(next,be);}
  if(hit[1])next=d===1?Math.max(next,targets[0],peak*.94):Math.min(next,targets[0],peak*1.06);
  if(next!==stop&&(d===1?b.low<=next:b.high>=next))return result('ambiguous','New break-even/trailing stop may have been hit within its activation minute');
  stop=next;
 }
 return result(entry?'open':'waiting',entry?'Still open at the end of recovered candles under this model':'No entry in recovered candles');
}
