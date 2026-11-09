import {decimal} from './decimal';
export interface AccountEvidence {
 time:number;complete:{balances:boolean;positions:boolean;orders:boolean;fills:boolean;funding:boolean;cashFlows:boolean;protection:boolean};
 balances:Record<string,string>;positions:{id:string;symbol:string;side:'long'|'short';quantity:string}[];openOrderIds:string[];
 stops:{positionId:string;symbol:string;side:'long'|'short';quantity:string;stopPrice:string;active:boolean;reduceOnly:boolean;exchangeHeld:boolean}[];
}
export interface ExpectedAccount {balances:Record<string,string>;positions:{id:string;symbol:string;side:'long'|'short';quantity:string;stopPrice:string}[];openOrderIds:string[];unresolvedIntents:number;}
/** Pure acceptance check. A partial page, stale snapshot or unknown cash flow never passes. */
export function reconcileAccount(actual:AccountEvidence,expected:ExpectedAccount,now=Date.now()){
 const issues:string[]=[];
 if(!Number.isSafeInteger(actual.time)||actual.time>now||now-actual.time>30000)issues.push('Account snapshot stale or invalid');
 for(const k of ['balances','positions','orders','fills','funding','cashFlows','protection'] as const)if(actual.complete?.[k]!==true)issues.push('Incomplete '+k+' coverage');
 if(expected.unresolvedIntents!==0)issues.push('Unresolved order outcomes');
 try{
  for(const key of new Set([...Object.keys(actual.balances),...Object.keys(expected.balances)]))if(!(key in actual.balances)||!(key in expected.balances)||decimal(actual.balances[key])!==decimal(expected.balances[key]))issues.push('Balance mismatch: '+key);
  if(new Set(actual.positions.map(p=>p.id)).size!==actual.positions.length||new Set(expected.positions.map(p=>p.id)).size!==expected.positions.length)issues.push('Duplicate position identity');
  if(actual.positions.length!==expected.positions.length)issues.push('Position count mismatch');
  for(const wanted of expected.positions){const found=actual.positions.find(p=>p.id===wanted.id);if(!found||found.symbol!==wanted.symbol||found.side!==wanted.side||decimal(found.quantity)!==decimal(wanted.quantity)||decimal(wanted.quantity)<=0n){issues.push('Position mismatch: '+wanted.id);continue;}
   const protectedPosition=actual.stops.some(s=>s.positionId===wanted.id&&s.symbol===wanted.symbol&&s.side===wanted.side&&s.active&&s.reduceOnly&&s.exchangeHeld&&decimal(s.quantity)>=decimal(wanted.quantity)&&decimal(s.stopPrice)>0n&&(wanted.side==='long'?decimal(s.stopPrice)>=decimal(wanted.stopPrice):decimal(s.stopPrice)<=decimal(wanted.stopPrice)));
   if(!protectedPosition)issues.push('Unconfirmed or insufficient exchange stop: '+wanted.id);
  }
  if(new Set(actual.openOrderIds).size!==actual.openOrderIds.length||[...actual.openOrderIds].sort().join(',')!==[...expected.openOrderIds].sort().join(','))issues.push('Open order mismatch');
 }catch{issues.push('Invalid decimal or account evidence');}
 return {time:now,passed:issues.length===0,issues,liveEnabled:false,note:'Exact normalized account comparison only; complete API pagination and independent evidence must be supplied. This check cannot enable real trading.'};
}
