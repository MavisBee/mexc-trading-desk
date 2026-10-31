import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assessAccountRisk,type AccountSnapshot} from '../src/risk/account-wide';
import {DemoAccount} from '../src/demo/account';
import {Store} from '../src/storage';
import {acquireProcessLock} from '../src/process-lock';

const time=Date.parse('2026-10-31T12:00:00Z');
const snapshot:AccountSnapshot={time,equity:5.4824,complete:true,reconciled:true,permissionsSafe:true,flat:true};
test('untrusted baseline cannot silently become tradable',()=>{
  const initial=assessAccountRisk(undefined,{...snapshot,complete:false},[],time);
  assert.equal(assessAccountRisk(initial.state,snapshot,[],time).allowEntry,false);
});
test('combined portfolio locks exactly at 10% including unrealized losses',()=>{
  const initial=assessAccountRisk(undefined,snapshot,[],time);
  assert.equal(assessAccountRisk(initial.state,{...snapshot,equity:5},[],time).allowEntry,true);
  const breach=assessAccountRisk(initial.state,{...snapshot,equity:5.4824*.9},[],time);
  assert.equal(breach.closeExposure,true);assert.equal(breach.allowEntry,false);
  assert.equal(assessAccountRisk(breach.state,{...snapshot,equity:6},[],time).allowEntry,false);
});
test('cash flows are deduplicated and cannot increase today’s risk budget',()=>{
  const initial=assessAccountRisk(undefined,snapshot,[],time);
  const flow={id:'deposit-1',amount:10,time};
  const adjusted=assessAccountRisk(initial.state,{...snapshot,equity:15.4824},[flow],time);
  assert.equal(adjusted.loss,0);assert.equal(adjusted.budget,initial.budget);
  const again=assessAccountRisk(adjusted.state,{...snapshot,equity:15.4824},[flow],time);
  assert.equal(again.state.netFlows,10);
  assert.equal(assessAccountRisk(again.state,{...snapshot,equity:14.9},[],time).allowEntry,false);
});
test('stale data, missing coverage, unsafe permissions and uncertain flows prohibit entries',()=>{
  for(const bad of [{time:time-120001},{complete:false},{reconciled:false},{permissionsSafe:false}]){
    const result=assessAccountRisk(undefined,{...snapshot,...bad},[],time);assert.equal(result.allowEntry,false);assert.equal(result.closeExposure,false);
  }
});
test('midnight cannot silently reset a lock with open positions or a monitoring gap',()=>{
  const before=Date.parse('2026-10-31T22:59:30Z'),after=before+60000;
  const initial=assessAccountRisk(undefined,{...snapshot,time:before},[],before);
  const locked=assessAccountRisk(initial.state,{...snapshot,time:before,equity:4},[],before);
  assert.equal(assessAccountRisk(locked.state,{...snapshot,time:after,flat:false},[],after).allowEntry,false);
  assert.equal(assessAccountRisk(locked.state,{...snapshot,time:after+600000},[],after+600000).allowEntry,false);
  assert.equal(assessAccountRisk(locked.state,{...snapshot,time:after},[],after).allowEntry,true);
});
test('gap demo closes both markets, cancels pending entries, persists the lock and blocks restart',()=>{
  const account=new DemoAccount();const marks={A:100,B:100};account.risk(marks,time);
  account.open('spot','A',1.5,marks,time);account.open('futures','B',1.5,marks,time);account.state.pending=['pending'];account.chargeFunding(.001);
  const result=account.enforce({A:80,B:80},time+1);assert.equal(result.actions.length,3);assert.equal(account.state.positions.length,0);assert.equal(account.state.pending.length,0);assert.ok(account.state.fees>0);
  const dir=mkdtempSync(join(tmpdir(),'mexc-demo-test-'));const file=join(dir,'demo.sqlite');
  try{const store=new Store(file);store.put('account',account.state);store.close();const reloaded=new Store(file);const restored=new DemoAccount(5.4824,reloaded.get('account'));reloaded.close();assert.throws(()=>restored.open('spot','A',.1,{A:80,B:80},time+2),/blocked/);assert.ok(restored.equity({A:80,B:80})<5.4824*.9);}finally{rmSync(dir,{recursive:true,force:true});}
});
test('fees and funding can trigger the guard without a price move',()=>{
  const account=new DemoAccount();const marks={A:100};account.risk(marks,time);account.open('spot','A',1,marks,time);account.chargeFunding(.548);
  assert.equal(account.enforce(marks,time+1).risk.allowEntry,false);
});
test('process lock excludes competing paper processes and can be released',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mexc-lock-test-'));
  try{const release=acquireProcessLock('paper-bot',dir);assert.throws(()=>acquireProcessLock('paper-bot',dir),/already running/);release();acquireProcessLock('paper-bot',dir)();}finally{rmSync(dir,{recursive:true,force:true});}
});
