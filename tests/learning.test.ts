import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assessLearning,learnedExit} from '../src/learning';
import {Store} from '../src/storage';
const now=Date.parse('2026-11-07T12:00:00Z');
function report(i:number){return {id:String(i),version:'candle-replay-v1',market:{id:'spot:BTCUSDT',symbol:'BTCUSDT',venue:'spot'},interval:300000,from:now-(4-i)*86400000,to:now-(4-i)*86400000+3600000,time:new Date(now-(4-i)*86400000+3600000).toISOString(),selectedTakeProfit:0,holdout:{tradeCount:10,returnPercent:1,maxDrawdown:2,ambiguousCandles:0}};}
test('overlapping holdouts never inflate learning evidence',()=>{const r=report(3);assert.equal(assessLearning([r,{...r,id:'duplicate'},{...r,id:'again'}],now)[0].eligible,false);});
test('only consistent independent recent spot evidence can select a paper exit',()=>{const rs=[1,2,3].map(report);assert.equal(assessLearning(rs,now)[0].eligible,true);rs[2].holdout.returnPercent=-1;assert.equal(assessLearning(rs,now)[0].eligible,false);});
test('funding-free futures replay and stale policies cannot approve exits',()=>{const rs=[1,2,3].map(i=>({...report(i),market:{id:'futures:BTC_USDT',symbol:'BTC_USDT',venue:'futures'}}));assert.equal(assessLearning(rs,now)[0].eligible,false);const s=new Store(':memory:');try{s.put('learning',{time:now-700000,policies:assessLearning([1,2,3].map(report),now)});assert.equal(learnedExit(s,'spot:BTCUSDT',24,now).takeProfit,24);}finally{s.close();}});
