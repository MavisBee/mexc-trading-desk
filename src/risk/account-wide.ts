import {riskDay} from './daily';
export interface AccountRiskState {
  day:string; baseline:number; netFlows:number; flowIds:string[]; locked:boolean; lastSampleAt:number; untrustedBaseline?:boolean;
}
export interface AccountSnapshot {
  time:number; equity:number; complete:boolean; reconciled:boolean; permissionsSafe:boolean; flat:boolean;
}
export interface CashFlow {id:string;amount:number;time:number;}
export function assessAccountRisk(previous:AccountRiskState|undefined,snapshot:AccountSnapshot,flows:CashFlow[]=[],now=Date.now()) {
  if(!Number.isFinite(snapshot.equity)||!Number.isFinite(snapshot.time)||!Number.isFinite(now))throw Error('Invalid account valuation');
  if(previous&&(!Number.isFinite(previous.baseline)||previous.baseline<0||!Number.isFinite(previous.netFlows)||!Array.isArray(previous.flowIds)))throw Error('Invalid saved account risk state');
  const day=riskDay(new Date(now));const reasons:string[]=[];
  if(snapshot.time>now+5000||now-snapshot.time>120000)reasons.push('stale account snapshot');
  if(!snapshot.complete)reasons.push('portfolio coverage incomplete');
  if(!snapshot.reconciled)reasons.push('cash flows not reconciled');
  if(!snapshot.permissionsSafe)reasons.push('unsafe or unverified API permissions');
  if(previous&&(snapshot.time<previous.lastSampleAt||day<previous.day))reasons.push('clock moved backwards');
  let state:AccountRiskState=previous?{...previous,flowIds:[...previous.flowIds]}:{day,baseline:Math.max(0,snapshot.equity),netFlows:0,flowIds:[],locked:snapshot.equity<=0,lastSampleAt:snapshot.time};
  if(!previous&&reasons.length)state.untrustedBaseline=true;
  if(state.untrustedBaseline)reasons.push('initial baseline requires reconciliation and review');
  if(previous&&day!==previous.day){
    if(!snapshot.flat||snapshot.time-previous.lastSampleAt>120000||reasons.length)reasons.push('new-day baseline requires review');
    else state={day,baseline:Math.max(0,snapshot.equity),netFlows:0,flowIds:[],locked:snapshot.equity<=0,lastSampleAt:snapshot.time};
  }
  // Cash flows are applied only to trustworthy, same-day observations. Deposits cannot enlarge today's loss budget.
  if(!reasons.length){
    for(const flow of flows){
      if(!flow.id||!Number.isFinite(flow.amount)||!Number.isFinite(flow.time)||flow.time>snapshot.time||riskDay(new Date(flow.time))!==day)throw Error('Unreconciled cash flow');
      if(!state.flowIds.includes(flow.id)){state.netFlows+=flow.amount;state.flowIds.push(flow.id);}
    }
  }
  const loss=Math.max(0,state.baseline-(snapshot.equity-state.netFlows));
  const budget=state.baseline*0.1;
  if(!reasons.length){state.locked=state.locked||snapshot.equity<=0||loss>=budget-1e-10;state.lastSampleAt=snapshot.time;}
  if(state.locked)reasons.push('daily loss lock');
  return {state,loss,budget,remaining:Math.max(0,budget-loss),allowEntry:reasons.length===0,closeExposure:state.locked&&reasons.every(r=>r==='daily loss lock'),reasons};
}
