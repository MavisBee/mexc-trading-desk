import type {Market,Position} from './types';
import type {Store} from '../storage';

export const MAX_PAPER_LEVERAGE=5;
// Deliberately conservative paper margin guard; not an exchange liquidation quote.
export const PAPER_MARGIN_BUFFER=.05;
export function validateLeverage(m:Market,value:number){
 if(!Number.isInteger(value)||value<1||value>MAX_PAPER_LEVERAGE||m.venue==='spot'&&value!==1||value>(m.maxLeverage??1))throw Error('Invalid allocation: leverage outside verified 1–5x limits');
 return value;
}
export function marginGuard(p:Pick<Position,'entry'|'qty'|'margin'|'side'|'funding'|'market'>){
 const tier=p.market.riskTiers?.find(t=>t.maxQty>=p.qty);
 const buffer=Math.max(PAPER_MARGIN_BUFFER,tier?.mmr??p.market.maintenanceMarginRate??0)+p.market.fee+.001;
 const distance=p.margin/p.qty-p.entry*buffer-Math.max(0,p.funding)/p.qty;
 return p.entry+(p.side==='long'?-1:1)*Math.max(0,distance);
}
export function chooseLeverage(store:Store,m:Market,takeProfit:number,now=Date.now()){
 const fallback={leverage:1,source:'1x baseline; awaiting independent funded research',reportIds:[] as string[]};
 if(store.get<any>('engineReplay')?.failed>0)return {...fallback,source:'Research paused: engine replay mismatch'};
 if(m.venue==='spot')return {...fallback,source:'Spot is unleveraged'};
 const state=store.get<any>('learning');
 if(!state||now<state.time||now-state.time>600000)return fallback;
 const policies=(state.leveragePolicies??[]).filter((p:any)=>p.market===m.id&&p.takeProfit===takeProfit&&p.evidenceVersion==='paper-leverage-v2'&&p.eligible&&p.expires>now);
 if(!policies.length||new Set(policies.map((p:any)=>p.leverage)).size!==1)return fallback;
 const p=policies[0];try{validateLeverage(m,p.leverage);}catch{return fallback;}
 return {leverage:p.leverage,source:'Independent paper leverage research; conservative margin model',reportIds:p.reportIds};
}
