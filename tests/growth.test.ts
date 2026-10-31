import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PaperBroker} from '../src/bot/paper';
import {dailyGuard} from '../src/risk/daily';
import {Store} from '../src/storage';
import {deskView} from '../src/desk-view';
test('equity sizing grows beyond initial five dollars while daily budget stays fixed',()=>{
 const c={symbol:'TEST_USDT',contractSize:1,minVol:1,maxVol:100,volUnit:1};
 const b=new PaperBroker(5,5,100,'equity');b.equity=10;
 assert.equal(b.open(1,c).notional,10);
 const start=dailyGuard(undefined,5,'2026-10-31');const growth=dailyGuard(start,10,'2026-10-31');
 assert.equal(growth.baseline*.1,.5);assert.equal(dailyGuard(growth,4.5,'2026-10-31').locked,true);
 assert.equal(dailyGuard(growth,10,'2026-11-01').baseline*.1,1);
 const fixed=new PaperBroker(10,5,100,'fixed');assert.equal(fixed.open(1,c).notional,5);
});
test('activity excludes repeated observations and growth data contains only recorded samples',()=>{
 const s=new Store(':memory:');try{
 for(let i=0;i<5;i++)s.event('paper_tick',{action:'hold',price:100+i});
 s.event('paper_decision',{action:'hold',reason:'minimum contract exceeds budget'});
 s.event('paper_tick',{action:'paper_close_long',pnl:.5});s.event('paper_equity',{equity:5.5});
 const v=deskView(s);assert.equal(v.events.length,1);assert.equal(v.history.length,1);assert.equal(v.performance.realized,.5);assert.equal(v.performance.closed,1);
 }finally{s.close();}
});
