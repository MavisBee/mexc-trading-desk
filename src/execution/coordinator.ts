import {createHash} from 'node:crypto';
import {Store} from '../storage';
import {decimal,format} from './decimal';
export interface Intent {key:string;venue:'spot'|'futures';symbol:string;side:'buy'|'sell';quantity:string;limitPrice:string;stopPrice:string;takeProfit?:string;created:number;expires:number;}
export interface Receipt {clientId:string;orderId:string;symbol:string;state:'open'|'partial'|'filled'|'cancelled'|'rejected';filled:string;quantity:string;time:number;exchangeTime?:number;}
export interface ExecutionPort {readonly mode:'simulation'|'live';submit(intent:Intent,clientId:string):Promise<Receipt>;lookup(intent:Intent,clientId:string):Promise<Receipt|null>;cancel(intent:Intent,clientId:string):Promise<void>;}
type Row={clientId:string;intent:Intent;status:string;receipt?:Receipt;reason?:string};
/** Durable write-ahead intent. No network retry can create a second order. */
export class ExecutionCoordinator {
 constructor(private store:Store,private port:ExecutionPort){store.db.exec('CREATE TABLE IF NOT EXISTS execution_intents(client_id TEXT PRIMARY KEY,intent_key TEXT UNIQUE NOT NULL,report TEXT NOT NULL)');}
 private save(row:Row){this.store.db.prepare('INSERT INTO execution_intents VALUES(?,?,?) ON CONFLICT(client_id) DO UPDATE SET report=excluded.report').run(row.clientId,row.intent.key,JSON.stringify(row));}
 get(clientId:string):Row|undefined{const r=this.store.db.prepare('SELECT report FROM execution_intents WHERE client_id=?').get(clientId);return r?JSON.parse(String(r.report)):undefined;}
 prepare(intent:Intent,now=Date.now()){
  if(!/^[A-Za-z0-9:_-]{1,160}$/.test(intent.key)||!['spot','futures'].includes(intent.venue)||!['buy','sell'].includes(intent.side)||!(/^[A-Z0-9]+_?USDT$/).test(intent.symbol)||!Number.isSafeInteger(intent.created)||!Number.isSafeInteger(intent.expires)||intent.created>now||intent.expires<=now||intent.expires-intent.created>60000)throw Error('Invalid or expired intent');
  if(decimal(intent.quantity)<=0n||decimal(intent.limitPrice)<=0n||decimal(intent.stopPrice)<=0n)throw Error('Invalid order values');
  if(intent.takeProfit!==undefined&&decimal(intent.takeProfit)<=0n)throw Error('Invalid target');
  const clientId='desk'+createHash('sha256').update(intent.key).digest('hex').slice(0,28),old=this.get(clientId);
  if(old){if(JSON.stringify(old.intent)!==JSON.stringify(intent))throw Error('Intent key reused with different parameters');return clientId;}
  if(this.pending().some(r=>['unknown','submitting','cancel_pending'].includes(r.status)))throw Error('Unresolved order outcome blocks new intents');
  this.save({clientId,intent,status:'prepared'});return clientId;
 }
 private accept(row:Row,r:Receipt,now:number){
  if(r.clientId!==row.clientId||r.symbol!==row.intent.symbol||typeof r.orderId!=='string'||!r.orderId||!['open','partial','filled','cancelled','rejected'].includes(r.state)||r.time>now||now-r.time>60000||!Number.isFinite(r.time)||decimal(r.quantity)!==decimal(row.intent.quantity)||decimal(r.filled)<0n||decimal(r.filled)>decimal(r.quantity)||row.receipt&&decimal(r.filled)<decimal(row.receipt.filled)||row.receipt&&r.orderId!==row.receipt.orderId)throw Error('Inconsistent exchange receipt');
  if(r.state==='filled'&&decimal(r.filled)!==decimal(r.quantity))throw Error('Incomplete filled receipt');
  if(row.receipt&&r.time<row.receipt.time)throw Error('Out-of-order receipt');
  if(r.exchangeTime!==undefined&&(!Number.isSafeInteger(r.exchangeTime)||r.exchangeTime>now||row.receipt?.exchangeTime!==undefined&&r.exchangeTime<row.receipt.exchangeTime))throw Error('Invalid exchange update time');
  if(row.receipt?.state==='filled'&&r.state!=='filled')throw Error('Terminal fill cannot regress');
  row.receipt=r;row.status=r.state;delete row.reason;this.save(row);return row;
 }
 async submit(clientId:string,now=Date.now()){
  const row=this.get(clientId);if(!row)throw Error('Unknown intent');
  if(this.port.mode!=='simulation')throw Error('Live execution disabled pending account and protection acceptance');
  if(row.status!=='prepared')return this.recover(clientId,now);
  if(row.intent.expires<=now){row.status='expired';this.save(row);return row;}
  // Claim is committed before the request, including across two competing processes.
  let claimed=false;this.store.transaction(()=>{const current=this.get(clientId)!;if(current.status==='prepared'){current.status='submitting';this.save(current);claimed=true;}});
  if(!claimed)return this.recover(clientId,now);
  let receipt:Receipt;try{receipt=await this.port.submit(row.intent,clientId);}catch{row.status='unknown';row.reason='Submission outcome unknown; lookup only, never blind resubmit';this.save(row);return row;}
  try{return this.accept(row,receipt,Date.now());}catch(e){row.status='unknown';row.reason='Receipt validation or persistence failed; reconcile before proceeding';this.save(row);return row;}
 }
 async recover(clientId:string,now=Date.now()){
  const row=this.get(clientId);if(!row)throw Error('Unknown intent');if(['expired','rejected'].includes(row.status))return row;
  try{const receipt=await this.port.lookup(row.intent,clientId);if(receipt)return this.accept(row,receipt,now);row.status='unknown';row.reason='No conclusive exchange record; absence is not permission to resubmit';}catch{row.status='unknown';row.reason='Lookup failed or inconsistent; reconciliation required';}
  this.save(row);return row;
 }
 async cancel(clientId:string){const row=this.get(clientId);if(!row)throw Error('Unknown intent');if(this.port.mode!=='simulation')throw Error('Live execution disabled');row.status='cancel_pending';this.save(row);try{await this.port.cancel(row.intent,clientId);}catch{}return this.recover(clientId);}
 pending(){return this.store.db.prepare('SELECT report FROM execution_intents').all().map(r=>JSON.parse(String(r.report)) as Row).filter(r=>!['filled','cancelled','rejected','expired'].includes(r.status));}
}
export interface LedgerRecord {venue:'spot'|'futures';id:string;kind:'trade'|'fee'|'funding'|'deposit'|'withdrawal'|'transfer';asset:string;amount:string;time:number;orderId?:string;}
/** Signed cash movements, once only. Trade gross and separate fees must not overlap. */
export function recordLedger(store:Store,records:LedgerRecord[]){
 store.db.exec('CREATE TABLE IF NOT EXISTS exchange_ledger(record_key TEXT PRIMARY KEY,report TEXT NOT NULL)');
 store.transaction(()=>{for(const r of records){if(!['spot','futures'].includes(r.venue)||!['trade','fee','funding','deposit','withdrawal','transfer'].includes(r.kind)||!r.id||!(/^[A-Z0-9]{1,30}$/).test(r.asset)||!Number.isSafeInteger(r.time)||r.time<0)throw Error('Invalid ledger evidence');decimal(r.amount);const key=[r.venue,r.kind,r.id,r.asset].join(':');const old=store.db.prepare('SELECT report FROM exchange_ledger WHERE record_key=?').get(key);const value=JSON.stringify(r);if(old&&String(old.report)!==value)throw Error('Conflicting duplicate exchange record');if(!old)store.db.prepare('INSERT INTO exchange_ledger VALUES(?,?)').run(key,value);}});
}
export function ledgerTotals(store:Store){if(!store.db.prepare("SELECT name FROM sqlite_master WHERE name='exchange_ledger'").get())return {};const sums:Record<string,bigint>={};for(const row of store.db.prepare('SELECT report FROM exchange_ledger').all()){const r=JSON.parse(String(row.report)) as LedgerRecord;const k=r.venue+':'+r.asset;sums[k]=(sums[k]??0n)+decimal(r.amount);}return Object.fromEntries(Object.entries(sums).map(([k,v])=>[k,format(v)]));}
