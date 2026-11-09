import {Store} from '../storage';
import {ExecutionCoordinator,recordLedger,ledgerTotals,type Intent,type Receipt,type ExecutionPort} from './coordinator';
import {reconcileAccount,type AccountEvidence,type ExpectedAccount} from './reconcile';
export async function executionDrill(now=Date.now()){
 const results:{name:string;passed:boolean}[]=[];const db=new Store(':memory:');let submissions=0;let receipt:Receipt|null=null;
 const intent:Intent={key:'fault-drill',venue:'spot',symbol:'BTCUSDT',side:'buy',quantity:'1',limitPrice:'100',stopPrice:'94',created:now,expires:now+45000};
 const port:ExecutionPort={mode:'simulation',async submit(i,clientId){submissions++;receipt={clientId,orderId:'sim-1',symbol:i.symbol,state:'partial',filled:'0.5',quantity:'1',time:Date.now()};throw Error('Injected response loss after acceptance');},async lookup(){return receipt;},async cancel(){if(receipt)receipt={...receipt,state:'cancelled',time:Date.now()};throw Error('Injected cancellation response loss');}};
 try{
  const e=new ExecutionCoordinator(db,port),id=e.prepare(intent,now);await e.submit(id,now);results.push({name:'Lost acknowledgement remains unknown',passed:e.get(id)?.status==='unknown'});
  const restarted=new ExecutionCoordinator(db,port);await restarted.submit(id);results.push({name:'Recovery finds partial fill without resubmission',passed:submissions===1&&restarted.get(id)?.status==='partial'});
  await restarted.cancel(id);results.push({name:'Cancellation confirmed through lookup',passed:restarted.get(id)?.status==='cancelled'});
  const record={venue:'spot' as const,id:'fee-1',kind:'fee' as const,asset:'USDT',amount:'-0.000000000000000001',time:now};recordLedger(db,[record,record]);results.push({name:'Duplicate exchange fee counted exactly once',passed:ledgerTotals(db)['spot:USDT']===record.amount});
  let rollback=false;try{recordLedger(db,[{...record,id:'new',amount:'-1'},{...record,amount:'-2'}]);}catch{rollback=ledgerTotals(db)['spot:USDT']===record.amount;}results.push({name:'Conflicting records roll back entire import',passed:rollback});
  const actual:AccountEvidence={time:now,complete:{balances:true,positions:true,orders:true,fills:true,funding:true,cashFlows:true,protection:true},balances:{'futures:USDT':'5'},positions:[{id:'p',symbol:'BTC_USDT',side:'long',quantity:'1'}],openOrderIds:[],stops:[]};
  const expected:ExpectedAccount={balances:actual.balances,positions:[{...actual.positions[0],stopPrice:'94'}],openOrderIds:[],unresolvedIntents:0};
  results.push({name:'Missing exchange-held stop blocks acceptance',passed:!reconcileAccount(actual,expected,now).passed});
  results.push({name:'Stale account snapshot blocks acceptance',passed:!reconcileAccount({...actual,time:now-60000},expected,now).passed});
  return {time:now,mode:'isolated simulation',passed:results.every(r=>r.passed),results,note:'Injected failures exercise durable intent, duplicate handling and account/protection guards. These are simulated adapter checks, not evidence of real MEXC order acceptance.'};
 }finally{db.close();}
}
