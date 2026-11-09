import {Store} from '../storage';
import type {Observation} from './types';
import {marketCondition} from './conditions';
/** Detect change, not a predicted ceiling or direction. Protection keeps running. */
export function observeMarketChange(store:Store,observations:Observation[],now=Date.now()){
 const state=store.get<Record<string,any>>('marketChanges')??{};
 for(const o of observations){if(now-o.time>5000||o.time>now||!Number.isFinite(o.price)||o.price<=0)continue;const old=state[o.market.id];if(old&&o.time<=old.time)continue;
  const samples=(old?.samples??(old?[{time:old.time,price:old.price}]:[])).filter((p:any)=>o.time-p.time<=60000&&p.time<o.time);
  const condition=marketCondition(o).name,rapid=samples.some((p:any)=>Math.abs(o.price/p.price-1)>=.03),changed=old&&old.condition!==condition;
  const until=rapid?now+300000:old?.until??0;
  if(rapid&&(!old?.until||old.until<=now)||changed)store.event('market_condition_changed',{market:o.market.id,from:old?.condition,to:condition,rapid:!!rapid,time:o.time,reason:rapid?'Observed price moved at least 3% within one minute; pause new entries five minutes and reassess':'Market condition changed; re-evaluate current evidence'});
  state[o.market.id]={time:o.time,price:o.price,condition,until,samples:[...samples,{time:o.time,price:o.price}].slice(-60)};
 }
 store.put('marketChanges',Object.fromEntries(Object.entries(state).filter(([,v])=>now-v.time<3600000).sort((a,b)=>b[1].time-a[1].time).slice(0,1000)));
}
