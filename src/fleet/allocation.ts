import {riskDay} from '../risk/daily';
import type {Candidate} from './types';
import type {FleetPortfolio} from './portfolio';
/** Equal cash envelopes for distinct qualified markets, never an AI win-probability estimate. */
export function allocationPlan(portfolio:FleetPortfolio,candidates:Candidate[],equity:number,now=Date.now(),dailyLimit:4|8=4){
 if(!Number.isFinite(equity)||equity<=0)throw Error('Shared portfolio valuation incomplete');
 const reserve=equity*.2,available=Math.max(0,portfolio.wallets.spot+portfolio.wallets.futures-reserve);
 const dailyRemaining=Math.max(0,dailyLimit-(portfolio.entryDays?.[riskDay(new Date(now))]??0));
 const occupied=new Set(portfolio.positions.map(p=>p.market.base)),chosen:Candidate[]=[];
 for(const c of [...candidates].sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))){const base=c.observation?.market.base;if(!c.eligible||!base||occupied.has(base)||chosen.length>=Math.min(dailyRemaining,3-portfolio.positions.length))continue;occupied.add(base);chosen.push(c);}
 const perTrade=chosen.length?available/chosen.length:0;
 return {mode:'adaptive',dailyRemaining,equity,reserve,available,perTrade,allocationPercent:perTrade/equity*100,ids:chosen.map(c=>c.id),reason:'Split spendable cash across distinct qualified opportunities; retain 20% equity in cash. Fees, size rules and remaining daily risk can reduce or reject each entry.'};
}
