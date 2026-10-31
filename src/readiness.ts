interface Diagnostic {time?:string;permissions?:{safe?:boolean;ipRestricted?:boolean};portfolio?:{equityUsdt:number};}
export function liveReadiness(d:Diagnostic|undefined,now=Date.now()) {
  const checks=[
    {name:'Fresh verified account snapshot',passed:!!d?.time&&Number.isFinite(Date.parse(d.time))&&now-Date.parse(d.time)>=0&&now-Date.parse(d.time)<120000&&!!d.portfolio},
    {name:'Restricted API permissions and IP allowlist',passed:d?.permissions?.safe===true&&d.permissions.ipRestricted===true},
    {name:'Complete portfolio, positions, orders and cash-flow reconciliation',passed:false},
    {name:'Live execution with duplicate-order and unknown-outcome recovery',passed:false},
    {name:'Exchange protective exits and real fee/funding accounting',passed:false},
    {name:'Spot/futures selection and sustained end-to-end demo validation',passed:false},
  ];
  return {ready:false,mode:'PAPER ONLY',checks,blockers:checks.filter(c=>!c.passed).map(c=>c.name),aiAuthority:'None: AI text cannot create orders or change limits'};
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
