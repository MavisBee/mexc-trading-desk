import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/storage';
import {selectTickets,advanceSelectedTickets,selectedView,selectedMarkets,recordResearchRuntime,researchDay} from '../src/selected-tickets';
import type {Candidate,Observation} from '../src/fleet/types';
import {reviewSelectedGaps} from '../src/selected-tickets';
import {PublicData} from '../src/fleet/data';
const t=Date.UTC(2026,10,2,10),second=1000;
test('TP2 raises protection at least to TP1 for long and short research',()=>{
 for(const short of [false,true]){const s=new Store(':memory:');try{enter(s,short);advanceSelectedTickets(s,[observation(t+2000,short?87:113,'AAA',short,short?'futures':'spot')],t+2000);const p=selected(s);assert.equal(p.hit[1],true);assert.ok(short?p.stop!<=p.targets[0]:p.stop!>=p.targets[0]);}finally{s.close();}}
});
test('multi-page outage review resumes its saved cursor after database reopen',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gap-pages-')),path=join(dir,'bot.sqlite');let s=new Store(path);
 try{enter(s);advanceSelectedTickets(s,[],t+600*60000);
 const requests:number[]=[];const client=new PublicData(async(input)=>{const url=new URL(String(input)),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));requests.push(start);const rows=[];for(let time=start;time<=end;time+=60000)rows.push([time,100.2,100.3,100.1,100.2]);return new Response(JSON.stringify(rows));});
 await reviewSelectedGaps(s,client,t+600*60000);assert.equal(selected(s).recovery?.cursor,t+499*60000);assert.equal(selected(s).gapReview,undefined);
 s.close();s=new Store(path);await reviewSelectedGaps(s,client,t+602*60000);assert.equal(selected(s).gapReview?.bars,600);assert.equal(selected(s).gapReview?.complete,true);assert.deepEqual(requests,[t,t+499*60000]);assert.equal(selected(s).status,'interrupted');
 }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});
test('outage candles document possible touches without inventing fills; failures retry',async()=>{
 const s=new Store(':memory:');try{enter(s);const before=selected(s).realized;advanceSelectedTickets(s,[],t+180000);
 let fail=true,calls=0;const client=new PublicData(async()=>{calls++;if(fail)throw Error('offline');return new Response(JSON.stringify([0,1,2,3,4].map(i=>[t+i*60000,100,120,90,101])));});
 await reviewSelectedGaps(s,client,t+180000);assert.equal(selected(s).gapReview,undefined);
 await reviewSelectedGaps(s,client,t+181000);assert.equal(calls,1);
 fail=false;await reviewSelectedGaps(s,client,t+300000);
 const p=selected(s);assert.equal(p.status,'interrupted');assert.equal(p.realized,before);assert.equal(p.gapReview?.complete,true);assert.ok(p.gapReview?.possibleTouches.includes('Stop'));assert.ok(p.gapReview?.possibleTouches.includes('TP3'));assert.equal(selectedView(s,t).days[0].closed,0);
 await reviewSelectedGaps(s,client,t+500000);assert.equal(calls,2);
 }finally{s.close();}
});
test('missing outage minutes remain partial and flat markets may select zero trades',async()=>{
 const s=new Store(':memory:');try{const flat=observation();flat.closes=Array(60).fill(100);selectTickets(s,[candidate(flat)],t);assert.equal(selectedView(s,t).tickets.length,0);
 enter(s);advanceSelectedTickets(s,[],t+180000);
 const client=new PublicData(async()=>new Response(JSON.stringify([[t,100,101,99,100],[t+120000,100,101,99,100]])));
 await reviewSelectedGaps(s,client,t+180000);assert.equal(selected(s).gapReview?.complete,false);assert.equal(selected(s).status,'interrupted');
 }finally{s.close();}
});
function observation(time=t,price=100,base='AAA',short=false,venue:'spot'|'futures'='spot'):Observation{return {market:{id:venue+':'+base,symbol:base+(venue==='spot'?'USDT':'_USDT'),base,venue,step:.001,minQty:.001,maxQty:10000,minNotional:.01,fee:.001,contractSize:1},time,price,bids:[[price*.9999,100]],asks:[[price*1.0001,100]],closes:Array.from({length:60},(_,i)=>short?160-i:40+i),candle:Math.floor(time/900000)*900000-900000,volume24:2000000,funding:venue==='futures'?{rate:.0001,next:t+8*3600000,cycle:8*3600000}:undefined};}
function candidate(o=observation()):Candidate{return {id:o.market.id,worker:o.market.venue==='spot'?'spot-scout':'futures-scout',symbol:o.market.symbol,time:o.time,score:0,side:'long',eligible:false,reasons:[],observation:o};}
function selected(s:Store){return selectedView(s,t).tickets[0];}
function enter(s:Store,short=false){selectTickets(s,[candidate(observation(t,100,'AAA',short,short?'futures':'spot'))],t);advanceSelectedTickets(s,[observation(t+second,short?99.85:100.15,'AAA',short,short?'futures':'spot')],t+second);assert.equal(selected(s).status,'open');}
test('selection re-evaluates evidence, is deterministic, rejects flat markets and caps all workers at three',()=>{const s=new Store(':memory:');try{
 const flat=observation(t,100,'FLAT');flat.closes=Array(60).fill(100);
 selectTickets(s,[candidate(observation(t,100,'DDD')),candidate(flat),candidate(observation(t,100,'CCC')),candidate(observation(t,100,'BBB')),candidate(observation())],t);
 assert.deepEqual(selectedView(s,t).tickets.map(p=>p.market.base).sort(),['AAA','BBB','CCC']);assert.ok(selectedView(s,t).tickets.every(p=>p.status==='waiting'&&!p.entry));
 selectTickets(s,[candidate(observation(t+second,100,'EEE'))],t+second);assert.equal(selectedView(s,t).tickets.length,3);
 assert.equal(s.get('fleetPortfolio'),undefined);
}finally{s.close();}});
test('one coin cannot get opposing or cross-venue setups on the same day',()=>{const s=new Store(':memory:');try{selectTickets(s,[candidate(observation()),candidate(observation(t,100,'AAA',true,'futures'))],t);assert.equal(selectedView(s,t).tickets.length,1);}finally{s.close();}});
test('entry requires a later trigger; precision, fees, TP milestones and full final exit are accounted for',()=>{const s=new Store(':memory:');try{
 selectTickets(s,[candidate()],t);advanceSelectedTickets(s,[observation(t+second,100)],t+second);assert.equal(selected(s).status,'waiting');
 advanceSelectedTickets(s,[observation(t+2*second,100.15)],t+2*second);const entry=selected(s);assert.equal(entry.status,'open');assert.ok(entry.entry! * entry.qty*1.001<=5);assert.ok(entry.realized<0);
 advanceSelectedTickets(s,[observation(t+3*second,107)],t+3*second);const tp=selected(s);assert.equal(tp.hit[0],true);assert.equal(tp.status,'open');assert.ok(tp.stop!>tp.entry!);assert.equal(tp.realized,entry.realized);
 advanceSelectedTickets(s,[observation(t+4*second,119)],t+4*second);const closed=selected(s);assert.equal(closed.status,'closed');assert.deepEqual(closed.hit,[true,true,true]);assert.ok(closed.realized>0);
 const d=selectedView(s,t+4*second).days[0];assert.equal(d.entries,1);assert.equal(d.tp3,1);assert.equal(d.closed,1);assert.ok(Math.abs(d.recordedPnl-d.completedPnl)<1e-10);
}finally{s.close();}});
test('short selects short only, records stop loss and never pretends it is take profit',()=>{const s=new Store(':memory:');try{enter(s,true);assert.equal(selected(s).side,'short');advanceSelectedTickets(s,[observation(t+2*second,107,'AAA',true,'futures')],t+2*second);assert.equal(selected(s).status,'closed');assert.equal(selected(s).reason,'Stop loss hit');assert.ok(selected(s).realized<0);assert.equal(selectedView(s,t).days[0].stops,1);}finally{s.close();}});
test('pending and entered gaps become unknown without fake fills and are excluded from completed results',()=>{const s=new Store(':memory:');try{enter(s);const fee=selected(s).realized;advanceSelectedTickets(s,[observation(t+121001,120)],t+121001);assert.equal(selected(s).status,'interrupted');assert.equal(selected(s).realized,fee);assert.equal(selectedView(s,t+121001).windows[0].completed,0);assert.equal(selectedMarkets(s).length,0);}finally{s.close();}});
test('database reopen preserves waiting setup, cap and history; later observation continues it',()=>{const dir=mkdtempSync(join(tmpdir(),'selected-')),file=join(dir,'bot.sqlite');try{let s=new Store(file);selectTickets(s,[candidate()],t);const id=selected(s).id;s.close();s=new Store(file);try{advanceSelectedTickets(s,[observation(t+second,100.15)],t+second);assert.equal(selected(s).id,id);assert.equal(selected(s).status,'open');selectTickets(s,[candidate(observation(t+second,100))],t+second);assert.equal(selectedView(s,t).tickets.length,1);}finally{s.close();}}finally{rmSync(dir,{recursive:true,force:true});}});
test('small size, stale quotes and runaway entries cannot produce fills',()=>{const s=new Store(':memory:');try{const o=observation();o.market.minNotional=10;selectTickets(s,[candidate(o)],t);assert.equal(selectedView(s,t).tickets.length,0);selectTickets(s,[candidate()],t);advanceSelectedTickets(s,[observation(t+second,102)],t+second);assert.equal(selected(s).status,'expired');assert.equal(selected(s).entry,undefined);}finally{s.close();}});
test('funding boundary and insufficient exit depth produce incomplete outcomes',()=>{for(const mode of ['funding','depth']){const s=new Store(':memory:');try{enter(s,true);const o=observation(t+2*second,107,'AAA',true,'futures');if(mode==='depth')o.asks=[[107,.00001]];else{s.db.prepare("UPDATE selected_tickets SET payload=json_set(payload,'$.fundingBoundary',?)").run(t+1500);}advanceSelectedTickets(s,[o],t+2*second);assert.equal(selected(s).status,'interrupted');assert.equal(selectedView(s,t).days[0].closed,0);}finally{s.close();}}});
test('Lagos calendar splits runtime at midnight and does not count offline hours',()=>{const s=new Store(':memory:');try{const midnight=Date.UTC(2026,10,2,23);recordResearchRuntime(s,midnight-1000);recordResearchRuntime(s,midnight+1000);recordResearchRuntime(s,midnight+3600000);const r=selectedView(s,midnight+3600000);assert.equal(r.days.length,2);assert.equal(r.days[0].runningMinutes,1/60);assert.equal(r.days[1].runningMinutes,1/60);assert.equal(researchDay(midnight),'2026-11-03');}finally{s.close();}});
