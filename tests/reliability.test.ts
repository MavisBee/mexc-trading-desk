import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/storage';
import {audited,replayRecorded,replayRecordedResponsive,EvidencePersistenceError} from '../src/research/audit';
import {newPortfolio} from '../src/fleet/portfolio';
import {marketCondition,correlation,exposureCheck} from '../src/fleet/conditions';
import {compareDecision,advanceComparison,comparisonView} from '../src/research/comparison';
import {parseFullDepth,FuturesStream} from '../src/fleet/stream';
import {operationalView,verifiedBackup} from '../src/operations';
import {strategyPause} from '../src/learning';
import {liveReadiness} from '../src/readiness';
import type {Observation,Candidate} from '../src/fleet/types';
const time=Date.parse('2026-11-08T10:00:00Z');
function observation(price=100):Observation{return {market:{id:'spot:AAAUSDT',symbol:'AAAUSDT',base:'AAA',venue:'spot',step:.001,minQty:.001,maxQty:10000,minNotional:.01,fee:.001,contractSize:1},time,price,bids:[[price,1000]],asks:[[price+.01,1000]],closes:Array.from({length:30},(_,i)=>90+i*.3+Math.sin(i)*.1),candle:time-900001,volume24:2e6};}
function candidate(o=observation()):Candidate{return {worker:'spot-scout',id:o.market.id,symbol:o.market.symbol,time:o.time,score:80,side:'long',eligible:true,reasons:[],observation:o};}
test('actual engine replay matches signals, shared ledger, UUID creation, undefined caps, stops and closes; tampering is detected',()=>{
 const store=new Store(':memory:');try{const p=newPortfolio(100,time),o=observation(),marks=new Map([[o.market.id,o]]);
  audited(store,'evaluate','spot-scout',o,time);
  const entry=audited(store,'openProposal',p,candidate(o),marks,20,undefined,time,0,20);
  audited(store,'riskCheck',p,marks,time);audited(store,'exitSignal',entry.position,observation(115),false);
  audited(store,'closePosition',p,entry.position,observation(110),'test');
  assert.throws(()=>audited(store,'openProposal',p,candidate(o),marks,0,undefined,time),/Invalid allocation/);
  const before=JSON.stringify(p),report=replayRecorded(store,time);assert.equal(report.failed,0);assert.equal(report.passed,6);assert.equal(JSON.stringify(p),before);
  store.db.prepare("UPDATE engine_evidence SET expected='wrong' WHERE id=1").run();assert.equal(replayRecorded(store,time).failed,1);
 }finally{store.close();}
});
test('conditions and aligned directional correlation reject concentrated exposures and missing evidence',()=>{
 const a=observation(),b=structuredClone(a);b.market={...b.market,id:'spot:BBB',base:'BBB'};
 assert.equal(marketCondition(a).name,'trending');assert.equal(marketCondition({...a,volume24:1}).name,'illiquid');
 assert.ok(correlation(a,b)!>.99);assert.equal(correlation(a,{...b,candle:b.candle-900000}),null);
 const p=newPortfolio(100,time),store=new Store(':memory:');try{audited(store,'openProposal',p,candidate(a),new Map(),10,undefined,time);
  assert.match(exposureCheck(p,b,'long',new Map([[a.market.id,a]]))!,/correlated/);
  assert.equal(exposureCheck(p,b,'short',new Map([[a.market.id,a]])),null);
  assert.match(exposureCheck(p,b,'long',new Map())!,/unavailable/);
 }finally{store.close();}
});
test('evidence write failures are fatal persistence errors rather than ordinary rejected candidates',()=>{
 const store=new Store(':memory:');try{store.db.exec('PRAGMA query_only=ON');assert.throws(()=>audited(store,'riskCheck',newPortfolio(100,time),new Map(),time),EvidencePersistenceError);}finally{store.close();}
});
test('matched comparison uses isolated portfolios, records missed winners, avoids duplicate reviews and stops new entries after gaps',()=>{
 const store=new Store(':memory:');try{const o=observation(),c=candidate(o),options={seed:100,allocation:20,takeProfit:0,leverage:1,tokens:20};
  compareDecision(store,c,'reject','r1',new Map(),options,time);compareDecision(store,c,'reject','r1',new Map(),options,time);
  let s=store.get<any>('aiComparison');assert.equal(s.rules.positions.length,1);assert.equal(s.ai.positions.length,0);assert.equal(s.requests,1);
  const up={...observation(120),time:time+1000};advanceComparison(store,new Map([[o.market.id,up]]),time+1000);
  const retreat={...observation(110),time:time+2000};advanceComparison(store,new Map([[o.market.id,retreat]]),time+2000);
  assert.equal(comparisonView(store,time+2000).missedWinners,1);assert.equal(store.get('fleetPortfolio'),undefined);
  const next={...o,time:time+3000,candle:o.candle+900000};compareDecision(store,candidate(next),'take','r2',new Map(),options,time+3000);
  advanceComparison(store,new Map(),time+200000);s=store.get<any>('aiComparison');assert.equal(s.incomplete,true);
  compareDecision(store,candidate({...next,time:time+200001}),'take','r3',new Map(),options,time+200001);assert.equal(store.get<any>('aiComparison').decisions.at(-1).branches.ai.status,'blocked');
 }finally{store.close();}
});
test('full-book stream validates snapshots and clearing a connection prevents reuse of old books',()=>{
 const now=Date.now(),message={channel:'push.depth.full',symbol:'AAA_USDT',ts:now,data:{bids:[[99,10]],asks:[[101,10]]}};
 assert.equal(parseFullDepth(message,1,now)?.bids[0][0],99);assert.equal(parseFullDepth({...message,ts:now-5001},1,now),null);assert.equal(parseFullDepth({...message,data:{bids:[[102,1]],asks:[[101,1]]}},1,now),null);
 const fake:any={readyState:1,send(){},close(){this.readyState=3;this.onclose?.();}},stream=new FuturesStream(()=>{},()=>fake);
 try{const o={...observation(),market:{...observation().market,venue:'futures' as const,symbol:'AAA_USDT'},time:now,candle:now-900001,funding:{rate:0,next:now+3600000,cycle:3600000}};stream.watch([o]);fake.onmessage({data:JSON.stringify(message)});assert.ok(stream.observation(o,now));fake.onclose();assert.equal(stream.observation(o,now),undefined);}finally{stream.close();}
});
test('private backup is actually restored and checked; live readiness stays false despite healthy research',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'desk-restore-')),store=new Store(join(dir,'bot.sqlite'));try{store.put('fleetPortfolio',newPortfolio(100,time));store.put('fleetDesiredRunning',true);store.event('test',{value:1});await verifiedBackup(store,dir,time);
  assert.equal(store.get<any>('verifiedBackup').status,'verified');assert.equal(readdirSync(join(dir,'verified-backups')).length,1);assert.equal(store.get('fleetDesiredRunning'),true);
  assert.ok(operationalView(store,time+300000).alerts.some(a=>a.code==='worker_stale'));
  store.put('engineReplay',{time,passed:50,failed:0});store.put('fleetHeartbeat',time);assert.equal(liveReadiness(undefined,time,store).ready,false);
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
test('recent condition losses impose a cooldown, and replay mismatches block new entries',()=>{
 const store=new Store(':memory:');try{const c=candidate();c.evidence={condition:'trending'};
  for(let i=0;i<5;i++)store.db.prepare('INSERT INTO events(time,kind,payload) VALUES(?,?,?)').run(new Date(time-i*1000).toISOString(),'fleet_close',JSON.stringify({regime:'trending',venue:'spot',strategyVersion:'v1',pnl:i===0?1:-1}));
  assert.match(strategyPause(store,c,time)!,/cooldown/);assert.equal(strategyPause(store,c,time+86400001),undefined);
  store.put('engineReplay',{failed:1});assert.match(strategyPause(store,c,time)!,/mismatch/);
 }finally{store.close();}
});

test('responsive replay yields to requests and preserves verification results',async()=>{
 const store=new Store(':memory:');try{
 for(let i=0;i<25;i++)audited(store,'evaluate','spot-scout',observation(),time);
 const expected=replayRecorded(store,time);let yielded=false;setImmediate(()=>{yielded=true;});
 const actual=await replayRecordedResponsive(store,time);
 assert.equal(yielded,true);assert.equal(actual.checked,expected.checked);assert.equal(actual.passed,expected.passed);assert.equal(actual.failed,0);
 store.db.prepare("UPDATE engine_evidence SET expected='bad' WHERE id=1").run();
 assert.equal((await replayRecordedResponsive(store,time)).failed,1);
 }finally{store.close();}
});
