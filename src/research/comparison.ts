import {Store} from '../storage';
import {newPortfolio,openProposal,closePosition,exitSignal,updateFunding,riskCheck,equity,fresh,type FleetPortfolio} from '../fleet/portfolio';
import {exposureCheck} from '../fleet/conditions';
import type {Candidate,Observation} from '../fleet/types';
interface Study {version:string;started:number;last:number;incomplete:boolean;rules:FleetPortfolio;ai:FleetPortfolio;decisions:any[];outcomes:any[];tokens:number;unknownUsage?:number;requests:number;}
export function comparisonMarkets(store:Store){const s=store.get<Study>('aiComparison');return [...(s?.rules.positions??[]),...(s?.ai.positions??[])].map(p=>({market:p.market,volume24:0}));}
export function advanceComparison(store:Store,marks:Map<string,Observation>,now=Date.now()){return store.transaction(()=>advanceComparisonAtomic(store,marks,now));}
function advanceComparisonAtomic(store:Store,marks:Map<string,Observation>,now:number){
 const s=store.get<Study>('aiComparison');if(!s)return;
 const held=s.rules.positions.length+s.ai.positions.length;
 if(held&&(now-s.last>120000||now<s.last))s.incomplete=true;
 for(const [name,p]of [['rules',s.rules],['ai',s.ai]] as const){
  const complete=p.positions.every(pos=>fresh(marks.get(pos.market.id),now));
  for(const pos of p.positions){const o=marks.get(pos.market.id);if(fresh(o,now))updateFunding(p,pos,o,now);}
  if(complete)riskCheck(p,marks,now);
  for(const pos of [...p.positions]){const o=marks.get(pos.market.id);if(!fresh(o,now))continue;const reason=exitSignal(pos,o,p.risk?.locked===true);if(reason){try{const r=closePosition(p,pos,o,reason);s.outcomes.push({time:now,branch:name,...r});}catch{pos.exitReason=reason;}}}
  if(p.uncertain)s.incomplete=true;
 }
 if([...s.rules.positions,...s.ai.positions].every(p=>fresh(marks.get(p.market.id),now)))s.last=now;store.put('comparisonMarks',[...marks]);s.outcomes=s.outcomes.slice(-1000);store.put('aiComparison',s);
}
export function compareDecision(store:Store,c:Candidate,decision:'take'|'wait'|'reject',reviewId:string,marks:Map<string,Observation>,options:{seed:number;allocation:number;cap?:number;takeProfit:number;leverage:number;tokens?:number;reserve?:number},now=Date.now()){
 let s=store.get<Study>('aiComparison');if(s?.incomplete&&!s.rules.positions.length&&!s.ai.positions.length){store.db.exec('CREATE TABLE IF NOT EXISTS comparison_archives(id INTEGER PRIMARY KEY,time INTEGER NOT NULL,report TEXT NOT NULL)');store.db.prepare('INSERT INTO comparison_archives(time,report) VALUES(?,?)').run(now,JSON.stringify(s));s=undefined;}if(!s)s={version:'matched-forward-v1',started:now,last:now,incomplete:false,rules:newPortfolio(options.seed,now),ai:newPortfolio(options.seed,now),decisions:[],outcomes:[],tokens:0,requests:0};
 if(s.decisions.some(d=>d.reviewId===reviewId))return;
 const cached=store.get<[string,Observation][]>('comparisonMarks')??[];marks=new Map([...cached.filter(([,o])=>fresh(o,now)),...marks]);
 if(now-s.last>120000&&(s.rules.positions.length+s.ai.positions.length))s.incomplete=true;
 const row:any={time:now,reviewId,market:c.id,decision,sharedObservation:c.observation?.time,branches:{}};
 for(const [name,p]of [['rules',s.rules],['ai',s.ai]] as const){
  if(s.incomplete){row.branches[name]={status:'blocked',reason:'Monitoring gap or unresolved funding; study is incomplete'};continue;}
  if(name==='ai'&&decision!=='take'){row.branches[name]={status:'skipped',reason:decision};continue;}
  try{if(c.observation){const issue=exposureCheck(p,c.observation,c.side,marks);if(issue)throw Error(issue);}
   const r=openProposal(p,c,marks,options.allocation,options.cap,now,options.takeProfit,options.reserve??20,options.leverage);
   row.branches[name]={status:'filled',positionId:r.position.id,notional:r.fill.notional,margin:r.position.margin,fee:r.fill.fee};
  }catch(e){row.branches[name]={status:'blocked',reason:e instanceof Error?e.message:'Unknown validation failure'};}
 }
 s.decisions.push(row);s.decisions=s.decisions.slice(-500);if(Number.isFinite(options.tokens)&&options.tokens!>=0)s.tokens+=options.tokens!;else s.unknownUsage=(s.unknownUsage??0)+1;s.requests++;store.put('aiComparison',s);
}
export function comparisonView(store:Store,now=Date.now()){
 const s=store.get<Study>('aiComparison');if(!s)return {status:'Waiting for matched decisions',sample:0,note:'No historical AI answers are invented or re-requested.'};
 let avoidedLosses=0,missedWinners=0;
 for(const d of s.decisions){if(d.branches.ai?.status!=='skipped'||!d.branches.rules?.positionId)continue;const id=d.branches.rules.positionId;if(s.rules.positions.some(p=>p.id===id))continue;const outcomes=s.outcomes.filter(o=>o.branch==='rules'&&o.positionId===id);if(!outcomes.length)continue;const pnl=outcomes.reduce((sum,o)=>sum+o.pnl,0);if(pnl<0)avoidedLosses++;if(pnl>0)missedWinners++;}
 return {status:s.incomplete?'Incomplete — new comparison entries blocked':'Collecting matched forward observations',started:s.started,last:s.last,stale:now-s.last>120000,sample:s.decisions.length,avoidedLosses,missedWinners,requests:s.requests,tokens:s.tokens,unknownUsage:s.unknownUsage??0,cost:null,rules:{closed:s.rules.closed,realized:s.rules.realized,open:s.rules.positions.length},ai:{closed:s.ai.closed,realized:s.ai.realized,open:s.ai.positions.length},recent:s.decisions.slice(-10),note:'Separate research ledgers receive the same reviewed opportunities and observed quotes. Only valid AI responses enter the study. Shared caps and costs apply independently. This measures reviewed opportunities, not every rejected scanner candidate. Trading P&L excludes AI and hosting bills by design. Token usage is tracked separately. Open trades, incomplete monitoring and unequal capital paths prevent simple causal profit claims.'};
}

