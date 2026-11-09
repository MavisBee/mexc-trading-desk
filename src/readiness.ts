import type {Store} from './storage';
interface Diagnostic {time?:string;permissions?:{safe?:boolean;ipRestricted?:boolean};portfolio?:{equityUsdt:number};}
export function liveReadiness(d:Diagnostic|undefined,now=Date.now(),store?:Store) {
  const replay=store?.get<any>('engineReplay'),backup=store?.get<any>('verifiedBackup'),study=store?.get<any>('aiComparison');
  const technical=[
    {name:'Isolated execution failure drills',passed:store?.get<any>('executionDrill')?.passed===true&&now-(store?.get<any>('executionDrill')?.time??0)<26*3600000,evidence:'Simulation of lost responses, partial fills, duplicate fees and missing exchange protection; not live exchange acceptance'},
    {name:'Recorded portfolio-engine replay',passed:!!replay&&now>=replay.time&&now-replay.time<600000&&replay.passed>0&&replay.failed===0,evidence:replay?`${replay.passed} matching operations; ${replay.failed} mismatches`:'Awaiting recorded inputs'},
    {name:'Private backup restore test',passed:backup?.status==='verified'&&now>=backup.time&&now-backup.time<26*3600000,evidence:backup?.note??'No verified restore'},
    {name:'Recent scanner heartbeat',passed:!!store&&now>=(store.get<number>('fleetHeartbeat')??Infinity)&&now-(store.get<number>('fleetHeartbeat')??0)<180000,evidence:'A working web page alone is insufficient'},
  ];
  const strategy=[
    {name:'Matched comparison sample',passed:!!study&&!study.incomplete&&study.rules.closed>=30&&study.ai.closed>=30,evidence:study?`Rules-only ${study.rules.closed}; AI-reviewed ${study.ai.closed} closed positions. 30 is a minimum sample gate, not statistical proof.`:'No matched forward study yet'},
    {name:'Evidence of benefit after trading costs',passed:false,evidence:'Independent forward periods, actual exchange fee/funding reconciliation and liquidation-cost validation are still required. AI and hosting bills are outside trading P&L.'},
  ];
  const checks=[
    {name:'Fresh verified account snapshot',passed:!!d?.time&&Number.isFinite(Date.parse(d.time))&&now-Date.parse(d.time)>=0&&now-Date.parse(d.time)<120000&&!!d.portfolio},
    {name:'Restricted API permissions and IP allowlist',passed:d?.permissions?.safe===true&&d.permissions.ipRestricted===true},
    {name:'Complete portfolio, positions, orders and cash-flow reconciliation',passed:false},
    {name:'Live exchange acceptance of durable order recovery (simulation implemented)',passed:false},
    {name:'Exchange protective exits and real fee/funding accounting',passed:false},
    {name:'Spot/futures selection and sustained end-to-end demo validation',passed:false},
  ];
  return {ready:false,mode:'PAPER ONLY',checks,technical,strategy,blockers:checks.filter(c=>!c.passed).map(c=>c.name),aiAuthority:'Advisory review only: AI text cannot create orders or change limits'};
}
export interface FundingInput {time:number;target:'SPOT'|'FUTURES';requiredUsdt:number;spotAvailable:number;futuresAvailable:number;reconciled:boolean;riskAllowsEntry:boolean;}
export function fundingSuggestion(input:FundingInput,now=Date.now()) {
  if(!input.reconciled||!input.riskAllowsEntry||![input.time,input.requiredUsdt,input.spotAvailable,input.futuresAvailable].every(Number.isFinite)||now-input.time>120000||input.time>now||input.requiredUsdt<=0||input.spotAvailable<0||input.futuresAvailable<0||!['SPOT','FUTURES'].includes(input.target))return {status:'blocked',message:'No transfer recommendation: fresh available balances, reconciled positions and risk approval are required.'};
  const own=input.target==='SPOT'?input.spotAvailable:input.futuresAvailable,other=input.target==='SPOT'?input.futuresAvailable:input.spotAvailable;
  const amount=Math.ceil(Math.max(0,input.requiredUsdt-own)*1e6)/1e6;
  if(!amount)return {status:'funded',message:'The selected wallet has sufficient available USDT; no transfer needed.'};
  if(amount>other)return {status:'insufficient',message:'Available funds are insufficient. Skip this trade; do not increase leverage to force it.'};
  return {status:'suggestion',amountUsdt:amount,from:input.target==='SPOT'?'FUTURES':'SPOT',to:input.target,message:'Manual own-wallet transfer only. Recheck balances and risk after moving funds; this is not an order approval.'};
}
