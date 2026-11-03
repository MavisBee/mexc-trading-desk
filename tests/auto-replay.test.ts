import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/storage';
import {automaticReplay} from '../src/auto-replay';
test('automatic replay starts once, respects persisted interval, rotates venues and retries failures',async()=>{
 const s=new Store(':memory:');try{const inputs:any[]=[];const run:any=async(_:Store,i:any)=>{inputs.push(i);return {id:'report',assessment:'Insufficient evidence'};};const settings={RISK_RISK_PERCENT:'1'};
 await automaticReplay(s,settings,run,10000000);await automaticReplay(s,settings,run,10000001);assert.equal(inputs.length,1);assert.equal(inputs[0].venue,'spot');
 await automaticReplay(s,settings,run,13600000);assert.equal(inputs[1].venue,'futures');
 const fail:any=async()=>{throw Error('offline');};await automaticReplay(s,settings,fail,17200000);assert.equal(s.get<any>('automaticReplay').status,'failed');
 await automaticReplay(s,settings,run,17200001);assert.equal(inputs.length,2);await automaticReplay(s,settings,run,17500000);assert.equal(inputs.length,3);
 }finally{s.close();}
});
