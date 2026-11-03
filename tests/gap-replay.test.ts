import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconstructGap,type GapPlan} from '../src/gap-replay';
const plan:GapPlan={side:'long',lastSeen:60000,expires:1800000,trigger:100,invalidation:99,entry:100,entered:0,stop:94,targets:[106,112,118],hit:[false,false,false],peak:100,qty:.05,realized:-.005,market:{fee:.001,step:.001,minQty:.001,maxQty:100,minNotional:0,venue:'spot'}};
const bar=(time:number,open:number,high:number,low:number,close:number)=>({time,open,high,low,close});
test('gap replay closes long/short SL with costs and preserves ambiguity',()=>{
 const sl=reconstructGap(plan,[bar(60000,100,101,93,94)]);assert.equal(sl.status,'closed');assert.ok(sl.pnl!<0);assert.equal(sl.leverage,1);
 assert.equal(reconstructGap(plan,[bar(60000,100,119,93,100)]).status,'ambiguous');
 const short={...plan,side:'short' as const,stop:106,targets:[94,88,82]};assert.equal(reconstructGap(short,[bar(60000,100,107,99,106)]).status,'closed');
 assert.equal(reconstructGap(plan,[bar(60000,100,101,99,100)]).status,'open');
});
test('pending entry respects expiry and does not assert intraminute chronology',()=>{
 const pending={...plan,entry:undefined,entered:undefined,qty:0,realized:0,stop:undefined,targets:[],trigger:100,invalidation:99};
 assert.equal(reconstructGap(pending,[bar(60000,99.9,100.1,99.8,100)]).status,'open');
 assert.equal(reconstructGap(pending,[bar(60000,99.9,107,98,100)]).status,'ambiguous');
 assert.equal(reconstructGap(pending,[bar(1800000,100,101,99,100)]).status,'expired');
});
test('boundary minute, trailing reversal and funding cannot invent a winning outcome',()=>{
 assert.equal(reconstructGap({...plan,lastSeen:60001},[bar(60000,100,119,99,118)]).status,'ambiguous');
 assert.equal(reconstructGap(plan,[bar(60000,105,113,100,112)]).status,'ambiguous');
 assert.equal(reconstructGap({...plan,market:{...plan.market,venue:'futures'},fundingBoundary:90000},[bar(60000,100,119,99,118)]).status,'unknown');
});
