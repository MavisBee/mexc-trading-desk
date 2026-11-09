import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/storage';
import {newPortfolio,openProposal,openResearchProposal,closePosition} from '../src/fleet/portfolio';
import {runCapStudy,applyCapCandidate,advanceCapStudy,capStudyView} from '../src/research/cap-study';
import type {Candidate,Observation} from '../src/fleet/types';
const start=Date.parse('2026-11-09T10:00:00Z');
function candidate(i:number):Candidate{const time=start+i*30000;const o:Observation={market:{id:'spot:AAAUSDT',symbol:'AAAUSDT',base:'AAA',venue:'spot',step:.001,minQty:.001,maxQty:10000,minNotional:.01,fee:.001,contractSize:1},time,price:100,bids:[[100,1000]],asks:[[100.01,1000]],closes:Array.from({length:30},(_,n)=>90+n*.3),candle:time-900001,volume24:2e6};return {worker:'spot-scout',id:o.market.id,symbol:o.market.symbol,time,score:80,side:'long',eligible:true,reasons:[],observation:o};}
test('main remains four, research admits fifth through eighth, ninth blocked',()=>{
 const main=newPortfolio(100,start),research=newPortfolio(100,start);
 for(let i=0;i<9;i++){const c=candidate(i),o=c.observation!,marks=new Map([[c.id,o]]);
  if(i<4){const r=openProposal(main,c,marks,5,undefined,c.time,0,20);closePosition(main,r.position,o,'test');}else assert.throws(()=>openProposal(main,c,marks,5,undefined,c.time,0,20),/four/);
  if(i<8){const r=openResearchProposal(research,c,marks,5,undefined,c.time,0,20,1,8);closePosition(research,r.position,o,'test');}else assert.throws(()=>openResearchProposal(research,c,marks,5,undefined,c.time,0,20,1,8),/eight/);
 }
 assert.equal(main.closed,4);assert.equal(research.closed,8);
 assert.throws(()=>openResearchProposal(newPortfolio(100),candidate(0),new Map(),5,undefined,start,0,20,1,100 as any),/Invalid research cap/);
});
test('matched branches start equally, fifth entry differs, monitoring gaps block further entries',async()=>{
 const s=new Store(':memory:');try{await runCapStudy(s,[],100,async c=>c,()=>true,start);const study=s.get<any>('capStudy');assert.deepEqual(study.four,study.eight);
 study.four.portfolio.entryDays={'2026-11-09':4};study.eight.portfolio.entryDays={'2026-11-09':4};s.put('capStudy',study);const c=candidate(0);applyCapCandidate(s,c,new Map([[c.id,c.observation!]]),start);
 const v=capStudyView(s,start) as any;assert.equal(v.four.open,0);assert.equal(v.eight.open,1);assert.equal(v.recent[0].branches.four.status,'blocked');assert.equal(v.recent[0].branches.eight.status,'filled');
 advanceCapStudy(s,new Map(),start+180000);assert.match(capStudyView(s,start+180000).status,/Incomplete/);const before=JSON.stringify(s.get('capStudy'));applyCapCandidate(s,c,new Map(),start+180000);assert.equal(JSON.stringify(s.get('capStudy')),before);
 }finally{s.close();}
});
test('four-entry arm can nominate when eight-entry arm cannot; AI receives neither branch history',async()=>{
 const s=new Store(':memory:');const now=Date.now();try{await runCapStudy(s,[],100,async c=>c,()=>true,now);const study=s.get<any>('capStudy'),day=new Date(now+3600000).toISOString().slice(0,10);study.eight.portfolio.entryDays={[day]:8};study.eight.portfolio.realized=-1;s.put('capStudy',study);
 const c=candidate(0);c.time=now;c.observation!.time=now;c.observation!.candle=now-900001;let calls=0;
 await runCapStudy(s,[c],100,async x=>x,()=>true,now,(async(_s:any,_c:any,p:any,capital:any)=>{calls++;assert.deepEqual(p.entryDays,{});assert.equal(p.realized,0);assert.equal(capital.scope,'cap-study');return {id:'review',time:now,expires:now+45000,candidate:c.id,side:c.side,decision:'take',status:'valid',reason:'trend_supports_entry',evidence:[],input:null};}) as any);
 assert.equal(calls,1);assert.equal(s.get<any>('capStudy').four.portfolio.positions.length,1);assert.equal(s.get<any>('capStudy').eight.portfolio.positions.length,0);
 }finally{s.close();}
});
test('failed comparison journal write rolls back branch fills together',async()=>{
 const s=new Store(':memory:');try{await runCapStudy(s,[],100,async c=>c,()=>true,start);const before=JSON.stringify(s.get('capStudy'));s.db.exec("CREATE TRIGGER fail_comparison BEFORE INSERT ON events WHEN NEW.kind='cap_study_decision' BEGIN SELECT RAISE(ABORT,'injected journal failure'); END");const c=candidate(0);assert.throws(()=>applyCapCandidate(s,c,new Map([[c.id,c.observation!]]),start),/injected/);assert.equal(JSON.stringify(s.get('capStudy')),before);}finally{s.close();}
});
