import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/storage';
import {assessLeverage} from '../src/learning';
import {chooseLeverage,marginGuard} from '../src/fleet/leverage';
import {newPortfolio,openProposal,closePosition,equity,validatePortfolio,exitSignal,updateFunding} from '../src/fleet/portfolio';
import {compareReplay,fundingCoverage,type Bar} from '../src/replay';
import type {Observation,Candidate} from '../src/fleet/types';
const now=Date.parse('2026-11-07T10:00:00Z');
function observation(price=100):Observation{return {market:{id:'futures:AAA_USDT',symbol:'AAA_USDT',base:'AAA',venue:'futures',step:.001,minQty:.001,maxQty:10000,minNotional:0,fee:.001,contractSize:1,maxLeverage:5},time:now,price,fairPrice:price,markTime:now,bids:[[price,1000]],asks:[[price+.01,1000]],closes:Array(30).fill(price),candle:now-900000,volume24:1e7,funding:{rate:.0001,next:now+1000,cycle:28800000}};}
function candidate(o:Observation,side:'long'|'short'='long'):Candidate{return {worker:'futures-scout',id:o.market.id,symbol:o.market.symbol,time:now,score:80,side,eligible:true,reasons:[],observation:o};}
test('1–5x long/short margin, costs, funding and final equity reconcile after restart',()=>{
 for(const leverage of [1,2,3,4,5])for(const side of ['long','short'] as const){
  let p=newPortfolio(100,now);const o=observation(),r=openProposal(p,candidate(o,side),new Map([[o.market.id,o]]),10,undefined,now,0,20,leverage);
  assert.equal(r.position.leverage,leverage);assert.ok(Math.abs(r.position.margin-r.fill.notional/leverage)<1e-9);
  assert.ok(Math.abs(p.wallets.spot+p.wallets.futures+r.position.margin+r.fill.fee-100)<1e-8);
  assert.ok(r.fill.notional*(.06+2*o.market.fee+.001)<=3+1e-8);
  p=JSON.parse(JSON.stringify(p));validatePortfolio(p);const pos=p.positions[0],exit=observation(side==='long'?110:90);
  exit.funding!.next=now+28801000;updateFunding(p,pos,exit,now+1000);
  const result=closePosition(p,pos,exit,'test');assert.ok(result.pnl>0);assert.equal(result.leverage,leverage);
  assert.ok(Math.abs(p.wallets.spot+p.wallets.futures-(100+result.pnl))<1e-8);
 }
});
test('leverage bounds, unknown metadata, spot borrowing and corrupted saved margin fail closed',()=>{
 const o=observation();for(const l of [0,1.5,6,NaN])assert.throws(()=>openProposal(newPortfolio(100,now),candidate(o),new Map(),20,undefined,now,0,20,l),/leverage/);
 delete o.market.maxLeverage;assert.throws(()=>openProposal(newPortfolio(100,now),candidate(o),new Map(),20,undefined,now,0,20,2),/leverage/);
 o.market.maxLeverage=5;o.market.venue='spot';assert.throws(()=>openProposal(newPortfolio(100,now),candidate(o),new Map(),20,undefined,now,0,20,2),/leverage/);
 o.market.venue='futures';const p=newPortfolio(100,now);openProposal(p,candidate(o),new Map(),10,undefined,now,0,20,5);p.positions[0].margin*=5;assert.throws(()=>validatePortfolio(p),/invalid/);
});
test('partial leveraged exits release proportional margin and preserve total accounting',()=>{
 const p=newPortfolio(100,now),o=observation(),r=openProposal(p,candidate(o),new Map(),10,undefined,now,0,20,5),original=r.position.margin;
 const exit=observation(110);exit.bids=[[110,.1]];const first=closePosition(p,r.position,exit,'test');assert.ok(first.partial);assert.ok(r.position.margin<original);
 const last=closePosition(p,r.position,observation(110),'test');assert.equal(p.positions.length,0);assert.ok(Math.abs(p.wallets.spot+p.wallets.futures-100-first.pnl-last.pnl)<1e-8);
});
test('5x margin guard catches adverse gaps and normal stops tighten without changing leverage',()=>{
 const p=newPortfolio(100,now),o=observation(),r=openProposal(p,candidate(o),new Map(),10,undefined,now,0,20,5),pos=r.position;
 assert.ok(marginGuard(pos)<pos.stop);exitSignal(pos,observation(120),false);const stop=pos.stop;exitSignal(pos,observation(115),false);assert.ok(pos.stop>=stop);assert.equal(pos.leverage,5);
 assert.equal(exitSignal(pos,observation(70),false),'paper_margin_guard');closePosition(p,pos,observation(70),'paper_margin_guard');assert.ok(equity(p,new Map(),now)<100);
});
function reports(){return [0,1,2].map(i=>({id:'r'+i,time:new Date(now-1000).toISOString(),from:now-(6-i*2)*3600000,to:now-(5-i*2)*3600000,interval:300000,market:{id:'futures:AAA_USDT',symbol:'AAA_USDT',venue:'futures'},leverageStudy:{version:'paper-leverage-v2',markPricesComplete:true,stresses:[{leverage:2,result:{returnPercent:1,maxDrawdown:3,trades:[]}}],fundingComplete:true,selectedLeverage:2,takeProfit:0,holdouts:[{leverage:1,result:{returnPercent:1}},{leverage:2,result:{returnPercent:2,maxDrawdown:2,tradeCount:10,ambiguousCandles:0,trades:Array.from({length:10},()=>({pnl:.1,leverage:2,reason:'stop_or_trail'}))}}]}}));}
test('higher leverage requires three independent funded holdouts and matching exit policy; expiry falls back',()=>{
 assert.equal(assessLeverage(reports(),now)[0].eligible,true);
 const duplicate=[reports()[0],reports()[0],reports()[0]];assert.equal(assessLeverage(duplicate,now)[0].eligible,false);
 for(const mutate of [(r:any)=>r.leverageStudy.fundingComplete=false,(r:any)=>r.leverageStudy.holdouts[1].result.trades[0].reason='paper_margin_guard',(r:any)=>r.leverageStudy.holdouts[1].result.returnPercent=.5]){const rows=reports();mutate(rows[1]);assert.equal(assessLeverage(rows,now)[0].eligible,false);}
 const dir=mkdtempSync(join(tmpdir(),'leverage-'));const store=new Store(join(dir,'test.sqlite'));try{
  assert.equal(chooseLeverage(store,observation().market,0,now).leverage,1);
  store.put('learning',{time:now,leveragePolicies:assessLeverage(reports(),now)});
  assert.equal(chooseLeverage(store,observation().market,0,now).leverage,2);
  assert.equal(chooseLeverage(store,observation().market,24,now).leverage,1);
  assert.equal(chooseLeverage(store,observation().market,0,now+600001).leverage,1);
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
test('leverage study compares all supported levels; missing funding cannot qualify and selection ignores holdout',()=>{
 const bars:Bar[]=Array.from({length:140},(_,i)=>({time:now-86400000+i*60000,open:100+i,high:101+i,low:99.9+i,close:100.5+i}));
 const market=observation().market,r=compareReplay(bars,market,100,20,60000);
 assert.equal(r.leverageStudy!.holdouts.length,5);assert.equal(r.leverageStudy!.fundingComplete,false);
 const changed=structuredClone(bars);for(let i=98;i<140;i++)changed[i]={...changed[i],open:50,high:51,low:49,close:50};
 const other=compareReplay(changed,market,100,20,60000);assert.deepEqual(r.leverageStudy!.development,other.leverageStudy!.development);assert.equal(r.leverageStudy!.selectedLeverage,other.leverageStudy!.selectedLeverage);
 const rows=[0,1,2].map(i=>({symbol:market.symbol,settleTime:now-7200000+i*3600000,fundingRate:.001,collectCycle:1}));
 assert.equal(fundingCoverage(rows,market.symbol,now-5400000,now-1000).length,3);
 assert.throws(()=>fundingCoverage([rows[0],rows[2]],market.symbol,now-5400000,now-1000),/Incomplete/);
 assert.throws(()=>fundingCoverage(rows,market.symbol,now-5400000,now+3600000),/Incomplete/);
});
