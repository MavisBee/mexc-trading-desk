import {Store} from '../storage';
import {newPortfolio,openResearchProposal,closePosition,exitSignal,updateFunding,riskCheck,equity,fresh,type FleetPortfolio} from '../fleet/portfolio';
import type {Candidate,Observation} from '../fleet/types';
type Arm={portfolio:FleetPortfolio;peak:number;drawdown:number;value:number|null};
type Study={version?:number;started:number;last:number;incomplete:boolean;baseline:Arm;adaptive:Arm;seen:string[]};
const arms=['baseline','adaptive'] as const;
export function exitMarkets(store:Store){const s=store.get<Study>('exitStudy');return arms.flatMap(n=>(s?.[n].portfolio.positions??[]).map(p=>({market:p.market,volume24:0})));}
export function applyExitCandidate(store:Store,c:Candidate,marks:Map<string,Observation>,seed:number,now:number){
 store.transaction(()=>{
 let s=store.get<Study>('exitStudy');
 if(s&&s.version!==2){s.incomplete=true;if(arms.every(n=>!s![n].portfolio.positions.length)){store.event('exit_study_archived',s);s=undefined;}else{store.put('exitStudy',s);return;}}
 if(!s){const arm=():Arm=>({portfolio:newPortfolio(seed,now),peak:seed,drawdown:0,value:seed});s={version:2,started:now,last:now,incomplete:false,baseline:arm(),adaptive:arm(),seen:[]};}
 const key=c.id+':'+c.observation?.candle;if(s.incomplete||s.seen.includes(key))return;
 const branches:Record<string,unknown>={};
 for(const n of arms){try{
 // Equal allocation and 1x leverage isolate exit-policy behavior from leverage learning.
 const r=openResearchProposal(s[n].portfolio,c,marks,20,undefined,now,24,20,1,4,n==='adaptive');
 branches[n]={status:'filled',position:r.position};
 }catch(e){branches[n]={status:'blocked',reason:e instanceof Error?e.message:'Validation failed'};}}
 s.seen.push(key);s.seen=s.seen.slice(-2000);store.put('exitStudy',s);store.event('exit_study_entry',{time:now,symbol:c.symbol,branches});
 });
}
export function advanceExitStudy(store:Store,marks:Map<string,Observation>,now:number){
 store.transaction(()=>{const s=store.get<Study>('exitStudy');if(!s)return;
 if(s.version!==2)s.incomplete=true;
 const positions=arms.flatMap(n=>s[n].portfolio.positions);
 if(positions.length&&(now-s.last>120000||now<s.last))s.incomplete=true;
 for(const n of arms){const b=s[n],p=b.portfolio;
 for(const pos of p.positions){const o=marks.get(pos.market.id);if(fresh(o,now))updateFunding(p,pos,o,now);}
 if(p.positions.every(pos=>fresh(marks.get(pos.market.id),now)))riskCheck(p,marks,now);
 for(const pos of [...p.positions]){const o=marks.get(pos.market.id);if(!fresh(o,now))continue;const reason=exitSignal(pos,o,p.risk?.locked===true);if(reason){let result;try{result=closePosition(p,pos,o,reason);}catch{pos.exitReason=reason;continue;}store.event('exit_study_exit',{branch:n,...result});}}
 if(p.uncertain)s.incomplete=true;
 try{b.value=equity(p,marks,now);b.peak=Math.max(b.peak,b.value);b.drawdown=Math.max(b.drawdown,(b.peak-b.value)/b.peak*100);}catch{b.value=null;}
 }
 if(positions.every(p=>fresh(marks.get(p.market.id),now)))s.last=now;
 store.put('exitStudy',s);
 });
}
export function exitStudyView(store:Store){const s=store.get<Study>('exitStudy');if(!s)return {status:'Waiting for a shared approved research candidate'};
 const view=(b:Arm)=>({entries:Object.values(b.portfolio.entryDays??{}).reduce((a,v)=>a+v,0),closed:b.portfolio.closed,open:b.portfolio.positions.length,net:b.value===null?null:b.value-b.portfolio.seed,fees:b.portfolio.fees,funding:b.portfolio.funding,drawdown:b.drawdown});
 return {status:s.incomplete?'Monitoring gap: comparison invalidated; new entries blocked':'Collecting provisional evidence',baseline:view(s.baseline),adaptive:view(s.adaptive),note:'Same approved cap-study candidates, 1x leverage, 20% allocation/reserve and four-entry cap. Baseline: 6% stop, 6% break-even, 12% trailing activation, 24% target and trend-reversal exit. Adaptive: initial distance is three close-return standard deviations (minimum 2%, reject above 12%); break-even after one distance, trail after two distances. Take-profit at three initial stop distances; no trend-reversal exit. Stop never loosens. This compares complete exit policies, not one isolated parameter. Candidate selection is inherited from cap research and may be biased. No automatic promotion or profitability claim.'};}

