import {Store} from '../storage';
/** Completed position outcomes only: never count partial exits twice. */
export function forwardEvidence(store:Store,now=Date.now()){
 const rows=store.db.prepare("SELECT time,payload FROM events WHERE kind='fleet_close' ORDER BY id DESC LIMIT 5000").all();
 const groups:Record<string,{trades:number;net:number;wins:number;days:Set<string>}>={};const seen=new Set<string>();let excluded=0;
 for(const row of rows){const t=Date.parse(String(row.time)),p=JSON.parse(String(row.payload));if(t>now||now-t>28*86400000||p.partial)continue;if(!p.positionId||seen.has(p.positionId)||!Number.isFinite(p.positionPnl)||!p.regime||!p.strategyVersion){excluded++;continue;}seen.add(p.positionId);
  const period=now-t<7*86400000?'last 7 days':'previous 21 days',key=[period,p.venue,p.regime,p.strategyVersion].join(' · '),g=groups[key]??={trades:0,net:0,wins:0,days:new Set()};g.trades++;g.net+=p.positionPnl;if(p.positionPnl>0)g.wins++;g.days.add(new Date(t+3600000).toISOString().slice(0,10));
 }
 return {time:now,groups:Object.entries(groups).map(([group,g])=>({group,trades:g.trades,net:g.net,wins:g.wins,days:g.days.size})),excluded,note:'Rolling completed-position results by strategy version and market condition. Partial fills are not counted as separate winning trades. Missing legacy totals are excluded. Market conditions can change within minutes; these retrospective groups are not forecasts. Trading costs included in paper position results; AI/hosting excluded. This report does not enable live trading.'};
}
