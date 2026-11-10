import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/storage';
import {PublicData,spotCloses,spotMarket,futuresMarket} from '../src/fleet/data';
import {evaluate,screenToken,missingTokenSafety} from '../src/fleet/strategy';
import {newPortfolio,equity,openProposal,closePosition,riskCheck,simulateFill,exitSignal,updateFunding,validatePortfolio} from '../src/fleet/portfolio';
import type {Observation,Candidate,Venue,Worker} from '../src/fleet/types';
import {allocationPlan} from '../src/fleet/allocation';
const time=Date.parse('2026-11-01T10:00:01Z');
test('four daily entries shared across venues persist after closing and restarting; next day renews slots',()=>{
 let s=newPortfolio(100,time);
 for(let i=0;i<4;i++){const o=observation('COIN'+i,i%2?'futures':'spot'),marks=new Map([[o.market.id,o]]);const r=openProposal(s,proposal(o),marks,10,undefined,time);closePosition(s,r.position,o,'test');s=JSON.parse(JSON.stringify(s));}
 const o=observation('FIFTH'),marks=new Map([[o.market.id,o]]);assert.throws(()=>openProposal(s,proposal(o),marks,10,undefined,time),/four entries per day/);
 assert.equal(allocationPlan(s,[proposal(o)],99,time).ids.length,0);
 const tomorrow=time+86400000;o.time=tomorrow;o.candle+=86400000;openProposal(s,proposal(o),marks,10,undefined,tomorrow);assert.equal(s.positions.length,1);
});
test('adaptive envelopes scale with equity, reserve cash and never force a minimum-sized trade',()=>{
 for(const seed of [5,100]){const s=newPortfolio(seed,time),a=observation(),b=observation('BBB'),marks=new Map([a,b].map(o=>[o.market.id,o])),candidates=[proposal(a),proposal(b)];
 const plan=allocationPlan(s,candidates,seed);assert.equal(plan.perTrade,seed*.4);assert.equal(plan.reserve,seed*.2);
 for(const c of candidates)openProposal(s,c,marks,plan.allocationPercent,undefined,time,24,20);
 assert.equal(s.positions.length,2);assert.ok(s.wallets.spot+s.wallets.futures>=equity(s,marks,time)*.2-1e-8);
 }
 const s=newPortfolio(5,time),o=observation();o.market.minNotional=10;const c=proposal(o),marks=new Map([[o.market.id,o]]),plan=allocationPlan(s,[c],5);
 assert.equal(plan.perTrade,4);assert.throws(()=>openProposal(s,c,marks,plan.allocationPercent,undefined,time,24,20),/minimum/);assert.equal(s.positions.length,0);
 assert.equal(allocationPlan(s,[],5).perTrade,0);
});
test('adaptive allocation never treats duplicate venues as diversification',()=>{const s=newPortfolio(5,time),a=proposal(observation()),b=proposal(observation('AAA','futures'));assert.equal(allocationPlan(s,[a,b],5).ids.length,1);});
function observation(base='AAA',venue:Venue='spot',price=1):Observation{return {market:{id:venue+':'+base,symbol:base+(venue==='spot'?'USDT':'_USDT'),base,venue,step:.001,minQty:.001,maxQty:100000,minNotional:.001,fee:.001,contractSize:1},time,price,bids:[[price*.9999,10000]],asks:[[price*1.0001,10000]],closes:Array.from({length:30},(_,i)=>price*Math.exp((i-29)*.01+.01*Math.sin(i*(base.charCodeAt(0)%7+1)))),candle:time-900001,volume24:2000000,funding:venue==='futures'?{rate:.0001,next:time+1000,cycle:28800000}:undefined};}
function proposal(o:Observation,worker:Worker='spot-scout'):Candidate{return {...evaluate(worker,o,time),eligible:true,reasons:[],side:'long'};}
test('three workers share one balance; paper transfers conserve capital and reserve futures margin',()=>{
 const s=newPortfolio(5,time);const a=observation(),b=observation('BBB','futures'),c=observation('CCC');const marks=new Map([a,b,c].map(o=>[o.market.id,o]));
 openProposal(s,proposal(a),marks,20,undefined,time);const f=openProposal(s,proposal(b,'futures-scout'),marks,20,undefined,time);openProposal(s,proposal(c,'token-scout'),marks,20,undefined,time);
 assert.equal(s.positions.length,3);assert.ok(f.transfer>0);assert.ok(s.wallets.spot>=0&&s.wallets.futures>=-1e-10);assert.ok(equity(s,marks,time)<5);assert.ok(equity(s,marks,time)>4.98);assert.equal(s.seed,5);
 assert.throws(()=>openProposal(s,proposal(observation('DDD')),marks,20,undefined,time),/Three shared positions/);
});
test('duplicate underlying is blocked across workers and venues; restart preserves candle idempotency',()=>{
 const s=newPortfolio(5,time),a=observation(),b=observation('AAA','futures'),marks=new Map([a,b].map(o=>[o.market.id,o]));
 const first=openProposal(s,proposal(a),marks,20,undefined,time);assert.throws(()=>openProposal(s,proposal(b,'futures-scout'),marks,20,undefined,time),/underlying/);closePosition(s,first.position,a,'test');
 const dir=mkdtempSync(join(tmpdir(),'fleet-ledger-'));try{const db=new Store(join(dir,'test.sqlite'));db.put('fleet',s);db.close();const reopened=new Store(join(dir,'test.sqlite'));const restored=reopened.get<typeof s>('fleet')!;validatePortfolio(restored);assert.throws(()=>openProposal(restored,proposal(a),marks,20,undefined,time),/Already entered/);reopened.close();}finally{rmSync(dir,{recursive:true,force:true});}
});
test('spot and short futures settle principal, margin, fees and realized P&L correctly',()=>{
 for(const venue of ['spot','futures'] as const){const s=newPortfolio(10,time),o=observation('AAA',venue),marks=new Map([[o.market.id,o]]);const c=proposal(o,venue==='spot'?'spot-scout':'futures-scout');if(venue==='futures')c.side='short';const opened=openProposal(s,c,marks,30,undefined,time);const exit=observation('AAA',venue,venue==='spot'?1.1:.9);const result=closePosition(s,opened.position,exit,'test');assert.ok(result.pnl>0);assert.equal(s.positions.length,0);assert.ok(Math.abs(s.wallets.spot+s.wallets.futures-(10+result.pnl))<1e-8);assert.equal(s.closed,1);assert.equal(s.wins,1);}
});
test('daily lock is shared, survives a restart, and missing marks prohibit entries',()=>{
 const s=newPortfolio(5,time),o=observation(),marks=new Map([[o.market.id,o]]);openProposal(s,proposal(o),marks,80,undefined,time);const crashed=observation('AAA','spot',.7);marks.set(o.market.id,crashed);assert.equal(riskCheck(s,marks,time).allowEntry,false);const restored=structuredClone(s);assert.equal(restored.risk?.locked,true);const b=observation('BBB');assert.throws(()=>openProposal(restored,proposal(b),marks,10,undefined,time),/risk gate/);assert.throws(()=>equity(restored,new Map(),time),/valuation/);
});
test('planned total stop exposure cannot exceed remaining daily allowance',()=>{
 const s=newPortfolio(5,time),o=observation(),marks=new Map([[o.market.id,o]]);riskCheck(s,marks,time);s.wallets.spot=4.6;assert.throws(()=>openProposal(s,proposal(o),marks,100,undefined,time),/remaining daily/);
});
test('partial fills preserve the unfilled position and block new entries until exit completes',()=>{
 const s=newPortfolio(5,time),o=observation(),marks=new Map([[o.market.id,o]]);const p=openProposal(s,proposal(o),marks,50,undefined,time).position;const thin={...o,bids:[[1,.5]] as [number,number][]};const result=closePosition(s,p,thin,'stop');assert.equal(result.partial,true);assert.ok(p.qty>0);assert.equal(s.closed,0);assert.equal(p.exitReason,'stop');const b=observation('BBB');assert.throws(()=>openProposal(s,proposal(b),marks,10,undefined,time),/exit pending/);closePosition(s,p,o,'stop');assert.equal(s.positions.length,0);assert.equal(s.closed,1);
});
test('stop cannot loosen and activates a six-percent trail after twelve-percent gain',()=>{
 const s=newPortfolio(5,time),o=observation(),marks=new Map([[o.market.id,o]]);const p=openProposal(s,proposal(o),marks,20,undefined,time).position;const initial=p.stop;exitSignal(p,observation('AAA','spot',1.2),false);const raised=p.stop;assert.ok(raised>initial);exitSignal(p,observation('AAA','spot',1.18),false);assert.equal(p.stop,raised);assert.equal(exitSignal(p,o,true),'shared_daily_loss_limit');
});
test('long and short stops move toward estimated break-even and fixed TP triggers on executable side',()=>{
 for(const side of ['long','short'] as const){const s=newPortfolio(5,time),o=observation('AAA','futures'),marks=new Map([[o.market.id,o]]);const p=openProposal(s,{...proposal(o,'futures-scout'),side},marks,20,undefined,time,24).position;
  exitSignal(p,observation('AAA','futures',side==='long'?1.08:.92),false);assert.ok(side==='long'?p.stop>p.entry:p.stop<p.entry);const stop=p.stop;exitSignal(p,observation('AAA','futures',side==='long'?1.07:.93),false);assert.equal(p.stop,stop);
  const hit=observation('AAA','futures',side==='long'?1.3:.7);assert.equal(exitSignal(p,hit,false),'take_profit');
 }
});
test('zero target uses mandatory fallback and invalid targets fail before spending',()=>{const s=newPortfolio(5,time),o=observation(),marks=new Map([[o.market.id,o]]);assert.throws(()=>openProposal(s,proposal(o),marks,20,undefined,time,NaN),/take profit/);assert.equal(s.positions.length,0);assert.ok(openProposal(s,proposal(o),marks,20,undefined,time,0).position.takeProfit!>o.price);});
test('legacy trailing-only long can exceed 100 percent and stops never loosen',()=>{const s=newPortfolio(5,time),o=observation(),marks=new Map([[o.market.id,o]]),p=openProposal(s,proposal(o),marks,20,undefined,time,0).position;delete p.takeProfit;const high=observation('AAA','spot',2.2);assert.equal(exitSignal(p,high,false),undefined);const stop=p.stop;assert.ok(stop>p.entry*2);assert.equal(exitSignal(p,observation('AAA','spot',1.9),false),'stop_or_trailing_stop');assert.equal(p.stop,stop);});
test('estimated funding charges long and credits short, once; missed settlement blocks new risk',()=>{
 for(const side of ['long','short'] as const){const s=newPortfolio(5,time),o=observation('AAA','futures'),marks=new Map([[o.market.id,o]]);const p=openProposal(s,{...proposal(o,'futures-scout'),side},marks,20,undefined,time).position;const settled={...o,time:time+1001,funding:{rate:.0002,next:time+28801000,cycle:28800000}};const charge=updateFunding(s,p,settled,time+1001);assert.equal(Math.sign(charge),side==='long'?1:-1);assert.equal(updateFunding(s,p,settled,time+1002),0);p.fundingNext=time;updateFunding(s,p,settled,time+120001);assert.equal(s.uncertain,true);}
});
test('growth uses current equity, not starting capital; new-day baseline only resets safely',()=>{
 const s=newPortfolio(5,time),o=observation(),marks=new Map([[o.market.id,o]]);s.wallets.spot=10;const p=openProposal(s,proposal(o),marks,80,undefined,time);assert.ok(p.fill.notional>5);assert.equal(s.seed,5);
 const flat=newPortfolio(5,time);riskCheck(flat,new Map(),time);flat.wallets.spot=10;assert.equal(riskCheck(flat,new Map(),time+1000).budget,.5);assert.equal(riskCheck(flat,new Map(),time+86400000).budget,1);
});
test('token checks do not treat missing evidence or an identity mismatch as safe',()=>{
 const pair={chainId:'solana',dexId:'raydium',baseToken:{address:'mint'},pairCreatedAt:time-3600000,marketCap:1000000,liquidity:{usd:50000},volume:{h1:60000},priceChange:{h1:10},txns:{h1:{buys:20,sells:10}}};assert.equal(screenToken(pair,'mint',time).reasons.length,0);assert.ok(missingTokenSafety.length>=5);assert.ok(screenToken({...pair,marketCap:null},'mint',time).reasons.includes('missing_dex_market_evidence'));assert.ok(screenToken(pair,'different',time).reasons.includes('token_identity_mismatch'));assert.ok(screenToken({...pair,priceChange:{h1:80}},'mint',time).reasons.includes('1h_price_rise_at_least_80_percent'));
});
test('scores are deterministic and stale candles or broad spreads veto the proposal',()=>{
 const o=observation();assert.deepEqual(evaluate('spot-scout',o,time),evaluate('spot-scout',o,time));assert.equal(evaluate('spot-scout',o,time+60001).eligible,false);assert.equal(evaluate('spot-scout',{...o,asks:[[1.1,10]]},time).eligible,false);
});
test('public client rejects private endpoints before any network access',async()=>{
 const client=new PublicData((async()=>{throw Error('Network should not run');}) as typeof fetch);await assert.rejects(client.mexc('/api/v3/order'),/not allowed/);await assert.rejects(client.mexc('/api/v3/capital/transfer'),/not allowed/);await assert.rejects(client.dex('/anything'),/not allowed/);
});
test('spot minimum quantity and precision are different rules; invalid metadata fails closed',()=>{
 const raw={symbol:'AAAUSDT',baseAsset:'AAA',quoteAsset:'USDT',status:'1',isSpotTradingAllowed:true,tradeSideType:1,orderTypes:['MARKET'],baseAssetPrecision:3,baseSizePrecision:'.01',quoteAmountPrecisionMarket:'1',maxQuoteAmountMarket:'100',takerCommission:'.001'};const m=spotMarket(raw);assert.equal(m.step,.001);assert.equal(m.minQty,.01);assert.throws(()=>spotMarket({...raw,quoteAmountPrecisionMarket:undefined}));assert.throws(()=>futuresMarket({apiAllowed:false}));
});
