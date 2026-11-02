import {test} from 'node:test';
import assert from 'node:assert/strict';
import {monitorDuring} from '../src/monitor-during';
test('slow discovery keeps protective checks serialized',async()=>{let active=0,max=0,count=0;const result=await monitorDuring(new Promise<number>(r=>setTimeout(()=>r(7),40)),async()=>{active++;max=Math.max(max,active);count++;await new Promise(r=>setTimeout(r,4));active--;},1);assert.equal(result,7);assert.ok(count>0);assert.equal(max,1);assert.equal(active,0);});
test('monitor error drains discovery before caller can close database',async()=>{let done=false;await assert.rejects(monitorDuring(new Promise<number>(r=>setTimeout(()=>{done=true;r(1);},10)),async()=>{throw Error('storage failed');},1),/storage failed/);assert.equal(done,true);});
