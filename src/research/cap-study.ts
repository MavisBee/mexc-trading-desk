import {exitMarkets,advanceExitStudy,applyExitCandidate} from './exit-study';
import {Store} from '../storage';
import {newPortfolio,openResearchProposal,closePosition,exitSignal,updateFunding,riskCheck,equity,fresh,type FleetPortfolio} from '../fleet/portfolio';
import {allocationPlan} from '../fleet/allocation';
import {strategyPause,learnedExit} from '../learning';
import {chooseLeverage} from '../fleet/leverage';
import {reviewTrade,approvalApplies} from '../ai/trade-review';
import type {Candidate,Observation} from '../fleet/types';
type Branch={portfolio:FleetPortfolio;peak:number;drawdown:number;value:number|null;days:Record<string,number>};
type Study={version:number;started:number;last:number;incomplete:boolean;four:Branch;eight:Branch;seen:string[];decisions:any[];tokens:number;reviews:number};
const names=['four','eight'] as const;
function init(seed:number,now:number):Study{const branch=():Branch=>({portfolio:newPortfolio(seed,now),peak:seed,drawdown:0,value:seed,days:{}});return {version:2,started:now,last:now,incomplete:false,four:branch(),eight:branch(),seen:[],decisions:[],tokens:0,reviews:0};}
export function capMarkets(store:Store){const s=store.get<Study>('capStudy');return [...exitMarkets(store),...names.flatMap(n=>(s?.[n].portfolio.positions??[]).map(p=>({market:p.market,volume24:0})))];}
export function advanceCapStudy(store:Store,marks:Map<string,Observation>,now=Date.now()){advanceExitStudy(store,marks,now);return store.transaction(()=>advanceCapStudyAtomic(store,marks,now));}
function advanceCapStudyAtomic(store:Store,marks:Map<string,Observation>,now:number){
 const s=store.get<Study>('capStudy');if(!s)return;const positions=names.flatMap(n=>s[n].portfolio.positions);
 if(positions.length&&(now-s.last>120000||now<s.last))s.incomplete=true;
 for(const n of names){const b=s[n],p=b.portfolio;const complete=p.positions.every(pos=>fresh(marks.get(pos.market.id),now));
  for(const pos of p.positions){const o=marks.get(pos.market.id);if(fresh(o,now))updateFunding(p,pos,o,now);}
  if(complete)riskCheck(p,marks,now);
  for(const pos of [...p.positions]){const o=marks.get(pos.market.id);if(!fresh(o,now))continue;const reason=exitSignal(pos,o,p.risk?.locked===true);if(reason)try{const result=closePosition(p,pos,o,reason);store.event('cap_study_exit',{branch:n,...result});}catch{pos.exitReason=reason;}}
  if(p.uncertain)s.incomplete=true;
  try{b.value=equity(p,marks,now);b.peak=Math.max(b.peak,b.value);b.drawdown=Math.max(b.drawdown,(b.peak-b.value)/b.peak*100);b.days[new Date(now+3600000).toISOString().slice(0,10)]=b.value;}catch{b.value=null;}
 }
 if(positions.every(p=>fresh(marks.get(p.market.id),now)))s.last=now;
 store.put('capStudyMarks',[...marks]);store.put('capStudy',s);
}
function params(store:Store,s:Study,n:typeof names[number],c:Candidate,marks:Map<string,Observation>,now:number){
 const p=s[n].portfolio,limit=n==='four'?4:8;
 const allocation=allocationPlan(p,[c],equity(p,marks,now),now,limit);
 if(!allocation.dailyRemaining)throw Error('Daily research entry cap reached');
 const exit=learnedExit(store,c.id,Number(process.env.PAPER_TAKE_PROFIT_PERCENT??24),now);const leverage=chooseLeverage(store,c.observation!.market,exit.takeProfit,now).leverage;
 return {allocation:allocation.allocationPercent,cap:allocation.perTrade/(1+c.observation!.market.fee),tp:exit.takeProfit,leverage,limit} as const;
}
export function applyCapCandidate(store:Store,c:Candidate,marks:Map<string,Observation>,now=Date.now()){
 const s=store.get<Study>('capStudy');if(!s||s.incomplete)return;
 const row:any={time:now,symbol:c.symbol,condition:c.evidence?.condition??'unknown',branches:{}};
 for(const n of names){try{const v=params(store,s,n,c,marks,now);const r=openResearchProposal(s[n].portfolio,c,marks,v.allocation,v.cap,now,v.tp,20,v.leverage,v.limit);row.branches[n]={status:'filled',margin:r.position.margin,positionId:r.position.id,leverage:v.leverage,takeProfit:v.tp,strategyVersion:r.position.strategyVersion};}catch(e){row.branches[n]={status:'blocked',reason:e instanceof Error?e.message:'Validation failed'};}}
 s.decisions.push(row);s.decisions=s.decisions.slice(-500);store.transaction(()=>{store.put('capStudy',s);store.event('cap_study_decision',row);});applyExitCandidate(store,c,marks,s.four.portfolio.seed,now);
}
/** Independent of the main portfolio's cap. One common AI decision for both research arms. */
export async function runCapStudy(store:Store,candidates:Candidate[],seed:number,refresh:(c:Candidate)=>Promise<Candidate>,ready:()=>boolean,now=Date.now(),reviewer:typeof reviewTrade=reviewTrade){
 let s=store.get<Study>('capStudy');if(s&&s.version!==2){s.incomplete=true;store.put('capStudy',s);}
 if(s?.incomplete&&names.every(n=>!s![n].portfolio.positions.length)){store.event('cap_study_archived',s);s=undefined;}
 if(!s){s=init(seed,now);store.put('capStudy',s);}if(s.incomplete||!ready())return;
 const marks=new Map<string,Observation>(store.get<[string,Observation][]>('capStudyMarks')??[]);
 for(const c of candidates){const id=c.id+':'+c.observation?.candle;if(!c.eligible||s.seen.includes(id)||strategyPause(store,c))continue;
  const possible=names.flatMap(n=>{try{const v=params(store,s!,n,c,marks,now);const r=openResearchProposal(structuredClone(s![n].portfolio),c,marks,v.allocation,v.cap,now,v.tp,20,v.leverage,v.limit);return [r];}catch{return [];}});
  if(!possible.length)continue;
  // Do not consume a candidate just because the review throttle is temporarily active.
  const throttle=store.get<{last:number;day:string;count:number}>('capStudyAiBudget');if(throttle&&now-throttle.last<60000)return;
  const reference=newPortfolio(s.four.portfolio.seed,now);
  const review=await reviewer(store,c,reference,{equity:reference.seed,budget:reference.seed*.2,leverage:possible[0].position.leverage,researchDailyLimit:8,scope:'cap-study'});
  s=store.get<Study>('capStudy')!;
  if(review.status==='valid'){s.seen.push(id);s.seen=s.seen.slice(-2000);}
  store.event('cap_study_review',{candidate:c.id,candle:c.observation?.candle,reviewId:review.id,status:review.status,decision:review.decision,reason:review.reason});
  store.put('capStudy',s);
  // Monitoring continues during requests; reload rather than overwrite updated positions.
  s=store.get<Study>('capStudy')!;s.reviews++;s.tokens+=review.tokens??0;store.put('capStudy',s);
  if(review.status!=='valid'||review.decision!=='take')return;
  const freshCandidate=await refresh(c);if(!ready()||!approvalApplies(review,freshCandidate)||freshCandidate.observation?.candle!==c.observation?.candle)return;
  const current=new Map<string,Observation>(store.get<[string,Observation][]>('capStudyMarks')??[]);current.set(freshCandidate.id,freshCandidate.observation!);
  if(strategyPause(store,freshCandidate))return;applyCapCandidate(store,freshCandidate,current);return;
 }
}
export function capStudyView(store:Store,now=Date.now()){
 const s=store.get<Study>('capStudy');if(!s)return {status:'Waiting for next healthy scanner cycle'};
 const view=(b:Branch)=>({entries:Object.values(b.portfolio.entryDays??{}).reduce((a,v)=>a+v,0),closed:b.portfolio.closed,open:b.portfolio.positions.length,equity:b.value,net:b.value===null?null:b.value-b.portfolio.seed,realized:b.portfolio.realized,fees:b.portfolio.fees,funding:b.portfolio.funding,drawdown:b.drawdown,days:Object.keys(b.days).length});
 const four=view(s.four),eight=view(s.eight),enough=!s.incomplete&&now-s.last<=120000&&four.closed>=30&&eight.closed>=30&&four.days>=14&&eight.days>=14&&!four.open&&!eight.open;
 const conclusion=enough&&four.net!==null&&eight.net!==null?`Observed net difference (eight minus four): ${(eight.net-four.net).toFixed(4)} USDT; drawdown difference: ${(eight.drawdown-four.drawdown).toFixed(2)} percentage points. Provisional forward evidence only; no automatic promotion.`:'Collecting evidence: require at least 30 closed trades per branch, 14 observed days, fresh complete monitoring and no open positions before a provisional comparison. These minimums do not prove profitability.';
 return {conclusion,status:s.incomplete?'Incomplete monitoring — new entries blocked':now-s.last>120000?'Waiting for fresh monitoring':'Collecting forward evidence',started:s.started,four:view(s.four),eight:view(s.eight),recent:s.decisions.slice(-8),reviews:s.reviews,tokens:s.tokens,note:'Two separate research portfolios start equally and share approved opportunities, 20% reserve, 10% day-loss gate, three concurrent positions and tested leverage. Only the daily entry maximum differs. Adaptive sizing runs separately as cash diverges. Either arm may nominate a feasible candidate. AI approval uses a fixed reference portfolio for both arms, independently of branch balances/history. Research has a separate bounded 20-review daily budget. Trading P&L includes exchange execution costs and funding; AI and hosting bills are deliberately excluded. Drawdown is sampled, not guaranteed intraperiod maximum. Gaps invalidate the cohort. No automatic cap promotion; evidence across different market periods is required.'};
}
