import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/storage';
import {ExecutionCoordinator,recordLedger,ledgerTotals,type Intent,type Receipt,type ExecutionPort} from '../src/execution/coordinator';
import {parseExchange,normalizeOrder,spotTradeRecords,MexcEvidencePort} from '../src/execution/mexc-evidence';
import {reconcileAccount,type AccountEvidence,type ExpectedAccount} from '../src/execution/reconcile';
import {executionDrill} from '../src/execution/drills';
import {futuresEntryBlueprint} from '../src/execution/order-blueprint';
import {decimal,format} from '../src/execution/decimal';
import {observeMarketChange} from '../src/fleet/market-change';
import {strategyPause} from '../src/learning';
import {forwardEvidence} from '../src/research/forward';
const now=Date.now();const intent:Intent={key:'case-1',venue:'spot',symbol:'BTCUSDT',side:'buy',quantity:'1',limitPrice:'100',stopPrice:'94',created:now,expires:now+60000};
test('durable unknown submission survives database reopen and never double-submits',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'intent-')),path=join(dir,'bot.sqlite');let store=new Store(path),calls=0,receipt:Receipt|null=null;
 const port:ExecutionPort={mode:'simulation',async submit(i,clientId){calls++;receipt={clientId,orderId:'exchange-1',symbol:i.symbol,state:'filled',filled:'1',quantity:'1',time:Date.now()};throw Error('response lost');},async lookup(){return receipt;},async cancel(){}};
 try{let executor=new ExecutionCoordinator(store,port);const id=executor.prepare(intent,now);await executor.submit(id,now);assert.equal(executor.get(id)?.status,'unknown');assert.throws(()=>executor.prepare({...intent,key:'different'},now),/Unresolved/);store.close();store=new Store(path);executor=new ExecutionCoordinator(store,port);await executor.submit(id);assert.equal(calls,1);assert.equal(executor.get(id)?.status,'filled');assert.throws(()=>executor.prepare({...intent,quantity:'2'},now),/reused/);
 }finally{store.close();rmSync(dir,{recursive:true});}
});
test('crash after durable claim before network does not authorize blind retry',async()=>{
 const store=new Store(':memory:');let submissions=0;const port:ExecutionPort={mode:'simulation',async submit(){submissions++;throw Error();},async lookup(){return null;},async cancel(){}};
 try{const e=new ExecutionCoordinator(store,port),id=e.prepare(intent,now),row=e.get(id)!;row.status='submitting';store.db.prepare('UPDATE execution_intents SET report=? WHERE client_id=?').run(JSON.stringify(row),id);await e.submit(id,now);assert.equal(submissions,0);assert.equal(e.get(id)?.status,'unknown');}finally{store.close();}
});
test('partial fill cancellation and delayed receipts cannot regress accepted quantities',async()=>{
 const store=new Store(':memory:');let receipt:Receipt;const port:ExecutionPort={mode:'simulation',async submit(i,clientId){return receipt={clientId,orderId:'o',symbol:i.symbol,state:'partial',filled:'0.5',quantity:'1',time:Date.now()};},async lookup(){return receipt;},async cancel(){receipt={...receipt,state:'cancelled',time:Date.now()};throw Error('cancel response lost');}};
 try{const e=new ExecutionCoordinator(store,port),id=e.prepare(intent,now);await e.submit(id,now);await e.cancel(id);assert.equal(e.get(id)?.status,'cancelled');assert.equal(e.get(id)?.receipt?.filled,'0.5');receipt={...receipt!,filled:'0.1'};await e.recover(id);assert.equal(e.get(id)?.status,'unknown');assert.equal(e.get(id)?.receipt?.filled,'0.5');}finally{store.close();}
});
test('exchange numeric strings preserve 64-bit IDs and tiny fees without float rounding',()=>{
 const parsed=parseExchange('{"id":739113577038255616,"fee":0.000000000000000001,"text":"123 \\" 456","nested":[true,null,2]}');assert.equal(parsed.id,'739113577038255616');assert.equal(parsed.fee,'0.000000000000000001');assert.equal(parsed.text,'123 " 456');assert.equal(format(decimal(parsed.fee)+decimal(parsed.fee)),'0.000000000000000002');assert.throws(()=>decimal('NaN'));assert.throws(()=>decimal('1e-8'));
});
test('spot records reconcile quote, base and non-quote commission; duplicates and conflict are atomic',()=>{
 const store=new Store(':memory:');try{const records=spotTradeRecords({symbol:'BTCUSDT',isBuyer:true,qty:'0.01',quoteQty:'5',commission:'0.00001',commissionAsset:'BTC',id:'fill',orderId:'o',time:now},'BTC');recordLedger(store,records);recordLedger(store,records);assert.deepEqual(ledgerTotals(store),{'spot:BTC':'0.00999','spot:USDT':'-5'});assert.throws(()=>recordLedger(store,[{...records[0],id:'new'}, {...records[0],amount:'2'}]),/Conflicting/);assert.deepEqual(ledgerTotals(store),{'spot:BTC':'0.00999','spot:USDT':'-5'});}finally{store.close();}
});
test('account reconciliation requires complete exact balances and sufficient tighter reduce-only stops',()=>{
 const expected:ExpectedAccount={balances:{'futures:USDT':'5'},positions:[{id:'p',symbol:'BTC_USDT',side:'long',quantity:'2',stopPrice:'94'}],openOrderIds:['o'],unresolvedIntents:0};
 const actual:AccountEvidence={time:now,complete:{balances:true,positions:true,orders:true,fills:true,funding:true,cashFlows:true,protection:true},balances:{'futures:USDT':'5.00'},positions:[expected.positions[0]],openOrderIds:['o'],stops:[{...expected.positions[0],active:true,reduceOnly:true,exchangeHeld:true,positionId:'p'}]};
 assert.equal(reconcileAccount(actual,expected,now).passed,true);
 for(const key of Object.keys(actual.complete)){const a=structuredClone(actual);(a.complete as any)[key]=false;assert.equal(reconcileAccount(a,expected,now).passed,false);}
 assert.equal(reconcileAccount({...actual,stops:[{...actual.stops[0],quantity:'1'}]},expected,now).passed,false);
 assert.equal(reconcileAccount({...actual,stops:[{...actual.stops[0],stopPrice:'93'}]},expected,now).passed,false);
 assert.equal(reconcileAccount({...actual,balances:{'futures:USDT':'4.999999999999999999'}},expected,now).passed,false);
 assert.equal(reconcileAccount(actual,{...expected,unresolvedIntents:1},now).passed,false);
});
test('real transport rejects writes and transfer/withdrawal paths before any network',async()=>{
 let calls=0;const port=new MexcEvidencePort('key','secret',(async()=>{calls++;throw Error('network');}) as any);await assert.rejects(port.submit(intent,'id'),/disabled/);await assert.rejects(port.cancel(intent,'id'),/disabled/);await assert.rejects(port.read('spot','/api/v3/capital/withdraw/apply'),/not permitted/);await assert.rejects(port.read('futures','/api/v1/private/account/transfer'),/not permitted/);assert.equal(calls,0);
});
test('MEXC normalization preserves old order update time but fresh lookup time and rejects wrong client',()=>{
 const data={clientOrderId:'client',orderId:'large-id',symbol:'BTCUSDT',Qty:'1',executedQty:'0.5',status:'PARTIALLY_FILLED',updateTime:String(now-3600000)};const r=normalizeOrder(data,intent,'client');assert.equal(r.exchangeTime,now-3600000);assert.ok(r.time>=now);assert.throws(()=>normalizeOrder(data,intent,'other'),/identity/);
 const blueprint=futuresEntryBlueprint({...intent,venue:'futures',symbol:'BTC_USDT'},'desk'+'a'.repeat(28),5);assert.equal(blueprint.enabled,false);assert.equal(blueprint.body.openType,1);assert.equal(blueprint.body.stopLossPrice,'94');assert.throws(()=>futuresEntryBlueprint({...intent,venue:'futures',symbol:'BTC_USDT',stopPrice:'101'},'desk'+'a'.repeat(28),5),/stop/);
});
test('automated failure drill is isolated and passes',async()=>{const r=await executionDrill();assert.equal(r.passed,true);assert.equal(r.results.length,7);});
test('rapid market changes pause new entries and later expire without resetting history',()=>{
 const store=new Store(':memory:');try{const o:any={market:{id:'spot:BTCUSDT'},price:100,time:now,closes:Array(30).fill(100),asks:[[100.1,1]],bids:[[100,1]],volume24:2e6};observeMarketChange(store,[o],now);observeMarketChange(store,[{...o,price:104,time:now+10000}],now+10000);const c:any={id:o.market.id};assert.match(strategyPause(store,c,now+10001)!,/rapid/);assert.equal(strategyPause(store,c,now+310001),undefined);}finally{store.close();}
});
test('forward evidence counts completed position total once, excludes partial and unknown legacy results',()=>{
 const store=new Store(':memory:');try{const row={positionId:'p',positionPnl:2,pnl:1,venue:'spot',regime:'trending',strategyVersion:'v'};store.event('fleet_close',{...row,partial:true});store.event('fleet_close',row);store.event('fleet_close',row);store.event('fleet_close',{pnl:2});const report=forwardEvidence(store,Date.now());assert.equal(report.groups[0].trades,1);assert.equal(report.groups[0].net,2);assert.equal(report.excluded,2);}finally{store.close();}
});
