import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fundingSuggestion,liveReadiness} from '../src/readiness';
test('live gate stays blocked even with a fresh safe funded account',()=>{
 assert.equal(liveReadiness({time:new Date().toISOString(),permissions:{safe:true,ipRestricted:true},portfolio:{equityUsdt:5}}).ready,false);
 assert.ok(liveReadiness(undefined).blockers.length>=6);
});
test('funding suggestions use available funds and fail closed on uncertainty',()=>{
 const input={time:1000,target:'FUTURES' as const,requiredUsdt:2,spotAvailable:5,futuresAvailable:0,reconciled:true,riskAllowsEntry:true};
 assert.equal(fundingSuggestion(input,1000).amountUsdt,2);
 assert.equal(fundingSuggestion({...input,target:'SPOT',spotAvailable:0,futuresAvailable:3},1000).from,'FUTURES');
 assert.equal(fundingSuggestion({...input,futuresAvailable:2},1000).status,'funded');
 assert.equal(fundingSuggestion({...input,spotAvailable:1},1000).status,'insufficient');
 for(const change of [{reconciled:false},{riskAllowsEntry:false},{time:1001},{requiredUsdt:NaN},{spotAvailable:-1}])assert.equal(fundingSuggestion({...input,...change},1000).status,'blocked');
 assert.equal(fundingSuggestion(input,122000).status,'blocked');
});
