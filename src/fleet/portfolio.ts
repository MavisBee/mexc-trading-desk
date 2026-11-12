import {volatilityDistance} from './adaptive-exit';
import {marketCondition,exposureCheck} from './conditions';
import {validateLeverage,marginGuard} from './leverage';
import {randomUUID} from 'node:crypto';
import {assessAccountRisk,type AccountRiskState} from '../risk/account-wide';
import {riskDay} from '../risk/daily';
import type {Candidate,Market,Observation,Position,Side} from './types';
export interface FleetPortfolio {entryDays?:Record<string,number>;seed:number;started:number;wallets:{spot:number;futures:number};positions:Position[];risk?:AccountRiskState;entered:string[];fees:number;funding:number;closed:number;wins:number;realized:number;uncertain:boolean;uncertainReason?:string;}
export const newPortfolio=(seed:number,now=Date.now()):FleetPortfolio=>{
 if(!Number.isFinite(seed)||seed<=0)throw Error('Invalid seed');return {entryDays:{},seed,started:now,wallets:{spot:seed,futures:0},positions:[],entered:[],fees:0,funding:0,closed:0,wins:0,realized:0,uncertain:false};
};
export function validatePortfolio(s:FleetPortfolio){if(!s||![s.seed,s.started,s.wallets?.spot,s.wallets?.futures,s.fees,s.funding,s.realized].every(Number.isFinite)||s.seed<=0||!Array.isArray(s.positions)||!Array.isArray(s.entered)||s.positions.length>3||s.positions.some(p=>![p.qty,p.entry,p.margin,p.stop,p.peak,p.opened,p.entryFee,p.funding].every(Number.isFinite)||p.qty<=0||p.entry<=0||!['long','short'].includes(p.side)||!Number.isInteger(p.leverage??1)||(p.leverage??1)<1||(p.leverage??1)>5||p.market.venue==='spot'&&(p.leverage??1)!==1||Math.abs(p.margin-p.entry*p.qty/(p.leverage??1))>Math.max(1e-8,p.margin*1e-8)))throw Error('Saved fleet portfolio invalid');}
export function fresh(o:Observation|undefined,now:number):o is Observation{return !!o&&Number.isFinite(o.time)&&now-o.time>=0&&now-o.time<=60000&&Number.isFinite(o.price)&&o.price>0;}
export function equity(s:FleetPortfolio,marks:Map<string,Observation>,now:number){let total=s.wallets.spot+s.wallets.futures;for(const p of s.positions){const o=marks.get(p.market.id);if(!fresh(o,now))throw Error('Missing fresh position valuation');total+=p.market.venue==='spot'?p.qty*o.price:p.margin+(o.price-p.entry)*p.qty*(p.side==='long'?1:-1);}return total;}
const floor=(qty:number,step:number)=>Math.floor((qty+step*1e-9)/step)*step;
export function simulateFill(o:Observation,qty:number,buy:boolean){
 const levels=buy?o.asks:o.bids,top=levels[0]?.[0];if(!Number.isFinite(qty)||qty<=0||!Number.isFinite(top)||top<=0)throw Error('Invalid fill request');
 let remaining=qty,cost=0,filled=0;for(const [price,available]of levels){if(Math.abs(price/top-1)>.005)break;const take=Math.min(remaining,available);filled+=take;cost+=take*price;remaining-=take;if(remaining<=o.market.step*1e-8)break;}
 const rounded=floor(filled,o.market.step);if(rounded<=0)throw Error('Insufficient book depth');
 // Re-evaluate exactly the rounded amount; never claim an unobserved fill.
 remaining=rounded;cost=0;for(const[price,available]of levels){if(Math.abs(price/top-1)>.005)break;const take=Math.min(remaining,available);cost+=take*price;remaining-=take;if(remaining<=o.market.step*1e-8)break;}
 const price=cost/rounded*(buy?1.0005:.9995);return {qty:rounded,price,notional:rounded*price,partial:rounded+o.market.step*1e-8<qty,fee:rounded*price*o.market.fee};
}
export function riskCheck(s:FleetPortfolio,marks:Map<string,Observation>,now:number){const value=equity(s,marks,now);
 // The isolated paper ledger has no external flows. Reset only when flat or continuously marked.
 if(s.risk&&riskDay(new Date(now))>s.risk.day&&!s.uncertain&&(s.positions.length===0||now-s.risk.lastSampleAt<=120000))s.risk=undefined;
 const result=assessAccountRisk(s.risk,{time:now,equity:value,complete:true,reconciled:!s.uncertain,permissionsSafe:true,flat:s.positions.length===0},[],now);s.risk=result.state;return result;}
export function openProposal(s:FleetPortfolio,c:Candidate,marks:Map<string,Observation>,allocation:number,cap:number|undefined,now:number,takeProfitPercent=24,reservePercent=0,leverage=1){return openWithLimit(s,c,marks,allocation,cap,now,takeProfitPercent,reservePercent,leverage,4);}
export function openResearchProposal(s:FleetPortfolio,c:Candidate,marks:Map<string,Observation>,allocation:number,cap:number|undefined,now:number,takeProfitPercent:number,reservePercent:number,leverage:number,dailyLimit:4|8,adaptive=false){if(dailyLimit!==4&&dailyLimit!==8)throw Error('Invalid research cap');return openWithLimit(s,c,marks,allocation,cap,now,takeProfitPercent,reservePercent,leverage,dailyLimit,adaptive);}
function openWithLimit(s:FleetPortfolio,c:Candidate,marks:Map<string,Observation>,allocation:number,cap:number|undefined,now:number,takeProfitPercent:number,reservePercent:number,leverage:number,dailyLimit:number,adaptive=false){
 const o=c.observation;if(o)validateLeverage(o.market,leverage);if(!c.eligible||!fresh(o,now)||c.id!==o.market.id)throw Error('Candidate evidence not approved');
 if(!Number.isFinite(allocation)||allocation<=0||allocation>100||cap!==undefined&&(!Number.isFinite(cap)||cap<=0))throw Error('Invalid allocation');
 if(!Number.isFinite(takeProfitPercent)||takeProfitPercent<0||takeProfitPercent>90)throw Error('Invalid allocation: take profit must be 0–90 percent');
 const distance=adaptive?volatilityDistance(o):.06;
 const day=riskDay(new Date(now));
 if(!s.entryDays){if(s.entered.length)throw Error('Shared daily entry history unavailable');s.entryDays={};}
 if(Object.values(s.entryDays).some(n=>!Number.isInteger(n)||n<0))throw Error('Shared daily entry history invalid');
 if((s.entryDays[day]??0)>=dailyLimit)throw Error(dailyLimit===4?'Shared maximum of four entries per day reached':'Research maximum of eight entries per day reached');
 const risk=riskCheck(s,marks,now);if(!risk.allowEntry)throw Error('Shared daily risk gate blocked');
 if(s.positions.some(p=>p.exitReason))throw Error('Shared exit pending; no new entries');
 if(s.positions.length>=3)throw Error('Three shared positions already open');
 if(s.positions.some(p=>p.market.base===o.market.base))throw Error('Same underlying already owned by another worker');
 const entryId=c.id+':'+o.candle;if(s.entered.includes(entryId))throw Error('Already entered on this candle');
 if(c.evidence?.condition){const issue=exposureCheck(s,o,c.side,marks);if(issue)throw Error(issue);}
 if(leverage>1&&(!Number.isFinite(o.fairPrice)||!o.markTime||now-o.markTime>30000||now<o.markTime))throw Error('Missing fresh futures mark price for leveraged entry');
 if(o.market.venue==='spot'&&c.side!=='long')throw Error('Spot cannot short');
 if(o.market.venue==='futures'&&(!o.funding||o.funding.next<=now))throw Error('Missing future funding schedule');
 if(!Number.isFinite(reservePercent)||reservePercent<0||reservePercent>100)throw Error('Invalid allocation reserve');
 const value=equity(s,marks,now),existingRisk=s.positions.reduce((sum,p)=>sum+p.qty*p.entry*((p.exitPolicy?.distance??.06)+2*p.market.fee+.001),0);
 const riskBudget=reservePercent?Math.min(Math.max(0,risk.remaining-existingRisk),adaptive?value*allocation/100*(.06+2*o.market.fee+.001):Infinity)/(distance+2*o.market.fee+.001):Infinity;
 const costPerNotional=1/leverage+o.market.fee;
 const cashEnvelope=Math.min(value*allocation/100,cap??Infinity,leverage>1?value*.2:Infinity);
 const budget=leverage===1?Math.min(value*allocation/100/(reservePercent?1+o.market.fee:1),cap??Infinity,riskBudget,o.market.maxNotional??Infinity,Math.max(0,s.wallets.spot+s.wallets.futures-value*reservePercent/100)/(1+o.market.fee)):Math.min(cashEnvelope/costPerNotional,riskBudget,value*.03/(distance+2*o.market.fee+.001),o.market.maxNotional??Infinity,Math.max(0,s.wallets.spot+s.wallets.futures-value*Math.max(20,reservePercent)/100)/costPerNotional);
 const qty=floor(Math.min(budget/(o.asks[0][0]*1.0005),o.market.maxQty),o.market.step);
 if(qty<o.market.minQty||qty<=0)throw Error('Exchange minimum exceeds shared entry budget');
 const fill=simulateFill(o,qty,c.side==='long');if(fill.qty<o.market.minQty||fill.notional<o.market.minNotional||fill.notional>budget+1e-8)throw Error('Exchange minimum or budget blocks fill');
 if(existingRisk+fill.notional*(distance+2*o.market.fee+.001)>risk.remaining)throw Error('Shared remaining daily allowance cannot cover planned stops and costs');
 const tier=o.market.riskTiers?.find(t=>t.maxQty>=fill.qty);
 if(leverage>1&&o.market.riskTiers?.length&&(!tier||tier.maxLeverage<leverage))throw Error('Invalid allocation: risk tier does not support exposure');
 const margin=fill.notional/leverage;
 const guard=marginGuard({entry:fill.price,qty:fill.qty,margin,side:c.side,funding:0,market:o.market});
 if(leverage>1&&Math.abs(guard/fill.price-1)<distance+.03)throw Error('Invalid allocation: insufficient margin buffer beyond stop');
 const total=margin+fill.fee,venue=o.market.venue,other=venue==='spot'?'futures':'spot';let transfer=0;
 if(s.wallets[venue]<total){transfer=total-s.wallets[venue];if(transfer>s.wallets[other]+1e-8)throw Error('Insufficient shared cash');}
 if(transfer){s.wallets[other]-=transfer;s.wallets[venue]+=transfer;}s.wallets[venue]-=total;s.fees+=fill.fee;
 const position:Position={id:randomUUID(),worker:c.worker,market:o.market,side:c.side,qty:fill.qty,entry:fill.price,margin,leverage,regime:marketCondition(o).name,strategyVersion:'fleet-evidence-v1:'+takeProfitPercent+':'+leverage,stop:fill.price*(1+(c.side==='long'?-distance:distance)),peak:fill.price,opened:now,entryFee:fill.fee,funding:0,fundingNext:o.funding?.next,fundingRate:o.funding?.rate,fundingCycle:o.funding?.cycle};
 if(adaptive){position.exitPolicy={version:"volatility-v1",distance};position.strategyVersion="volatility-v1";}
 position.takeProfit=fill.price*(1+(c.side==='long'?1:-1)*(adaptive?3*distance:(takeProfitPercent||24)/100));
 s.positions.push(position);s.entered.push(entryId);s.entryDays[day]=(s.entryDays[day]??0)+1;return {position,fill,transfer,reason:'Approved deterministic signal and shared risk checks',budget};
}
export function updateFunding(s:FleetPortfolio,p:Position,o:Observation,now:number){
 if(p.market.venue!=='futures')return 0;
 if(!p.fundingNext||p.fundingRate===undefined||!p.fundingCycle||!o.funding){s.uncertain=true;s.uncertainReason='Funding schedule missing while a futures position was open';return 0;}
 let charged=0;if(now>=p.fundingNext){
  if(now-p.fundingNext>120000||o.funding.next<=p.fundingNext){s.uncertain=true;s.uncertainReason='Funding settlement timing could not be confirmed from observed data';return 0;}
  // Estimate from the last observed rate; never label this actual exchange settlement.
  charged=p.qty*o.price*p.fundingRate*(p.side==='long'?1:-1);s.wallets.futures-=charged;s.funding+=charged;p.funding+=charged;
 }
 p.fundingNext=o.funding.next;p.fundingRate=o.funding.rate;p.fundingCycle=o.funding.cycle;return charged;
}
export function exitSignal(p:Position,o:Observation,dailyLocked:boolean){
 if((p.leverage??1)>1){const guard=marginGuard(p);const mark=Number.isFinite(o.fairPrice)&&o.markTime&&o.time-o.markTime<=30000?o.fairPrice!:undefined;if(p.side==='long'?Math.min(o.bids[0][0],mark??Infinity)<=guard:Math.max(o.asks[0][0],mark??-Infinity)>=guard)return 'paper_margin_guard';}
 if(dailyLocked)return 'shared_daily_loss_limit';if(p.exitReason)return p.exitReason;
 // Cost-aware break-even estimate, not a guaranteed net profit after gaps/future funding.
 const costs=p.entryFee/p.qty+Math.max(0,p.funding)/p.qty+p.entry*(p.market.fee+.001);
 if(p.exitPolicy){
  const d=p.exitPolicy.distance;if(!Number.isFinite(d)||d<.02||d>.12)throw Error("Invalid adaptive exit distance");
  if(p.side==='long'){p.peak=Math.max(p.peak,o.price);if(o.bids[0][0]>=p.entry*(1+d))p.stop=Math.max(p.stop,p.entry+costs);if(p.peak>=p.entry*(1+2*d))p.stop=Math.max(p.stop,p.peak*(1-d));if(o.bids[0][0]<=p.stop)return "adaptive_stop_or_trailing";}
  else{p.peak=Math.min(p.peak,o.price);if(o.asks[0][0]<=p.entry*(1-d))p.stop=Math.min(p.stop,p.entry-costs);if(p.peak<=p.entry*(1-2*d))p.stop=Math.min(p.stop,p.peak*(1+d));if(o.asks[0][0]>=p.stop)return "adaptive_stop_or_trailing";}
  if(p.takeProfit!==undefined&&(p.side==='long'?o.bids[0][0]>=p.takeProfit:o.asks[0][0]<=p.takeProfit))return 'adaptive_take_profit';
  return undefined;
 }
 if(p.side==='long'&&o.bids[0][0]>=p.entry*1.06)p.stop=Math.max(p.stop,p.entry+costs);
 if(p.side==='short'&&o.asks[0][0]<=p.entry*.94)p.stop=Math.min(p.stop,p.entry-costs);
 if(p.side==='long'){p.peak=Math.max(p.peak,o.price);if(p.peak>=p.entry*1.12)p.stop=Math.max(p.stop,p.entry*1.06,p.peak*.94);if(o.bids[0][0]<=p.stop)return 'stop_or_trailing_stop';}
 else{p.peak=Math.min(p.peak,o.price);if(p.peak<=p.entry*.88)p.stop=Math.min(p.stop,p.entry*.94,p.peak*1.06);if(o.asks[0][0]>=p.stop)return 'stop_or_trailing_stop';}
 if(p.takeProfit!==undefined&&(p.side==='long'?o.bids[0][0]>=p.takeProfit:o.asks[0][0]<=p.takeProfit))return 'take_profit';
 const avg=(n:number)=>o.closes.slice(-n).reduce((a,b)=>a+b,0)/n;
 if(p.side==='long'?avg(9)<avg(21):avg(9)>avg(21))return 'trend_reversed';return undefined;
}
export function closePosition(s:FleetPortfolio,p:Position,o:Observation,reason:string){
 const fill=simulateFill(o,p.qty,p.side==='short'),ratio=fill.qty/p.qty,margin=p.margin*ratio,leverage=p.leverage??1,entry=p.entry,entryFee=p.entryFee*ratio,funding=p.funding*ratio;
 const pnl=(fill.price-p.entry)*fill.qty*(p.side==='long'?1:-1)-fill.fee-entryFee-funding;
 s.wallets[p.market.venue]+=p.market.venue==='spot'?fill.notional-fill.fee:p.margin*ratio+(fill.price-p.entry)*fill.qty*(p.side==='long'?1:-1)-fill.fee;
 s.fees+=fill.fee;s.realized+=pnl;if((p.leverage??1)>1&&s.wallets.futures<0){s.uncertain=true;s.uncertainReason='Paper futures cash became negative after closing a leveraged position';}
 if(fill.partial){p.partialPnl=(p.partialPnl??0)+pnl;p.qty-=fill.qty;p.margin*=1-ratio;p.entryFee-=entryFee;p.funding-=funding;p.exitReason=reason;}
 else{s.positions=s.positions.filter(x=>x.id!==p.id);s.closed++;if(pnl+(p.partialPnl??0)>0)s.wins++;}
 return {positionId:p.id,positionPnl:fill.partial?undefined:pnl+(p.partialPnl??0),symbol:p.market.symbol,worker:p.worker,venue:p.market.venue,side:p.side,regime:p.regime,strategyVersion:p.strategyVersion,leverage,margin,entry,entryNotional:entry*fill.qty,reason,pnl,...fill};
}
