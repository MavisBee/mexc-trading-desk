import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulateOwnWalletTransfer as transfer} from '../src/demo/transfers';
test('simulated own-wallet transfer preserves total equity and restricts destinations',()=>{
 const initial={SPOT:5.4824,FUTURES:0};const input={fromAccountType:'SPOT',toAccountType:'FUTURES',asset:'USDT',amount:2};
 const next=transfer(initial,input,5.4824,true);assert.equal(next.SPOT,3.4824);assert.equal(next.FUTURES,2);assert.equal(next.SPOT+next.FUTURES,initial.SPOT);assert.equal(initial.FUTURES,0);
 assert.deepEqual(transfer(next,{...input,fromAccountType:'FUTURES',toAccountType:'SPOT'},2,true),initial);
 for(const bad of [{...input,toAccountType:'OTC'},{...input,address:'external'},{...input,asset:'BTC'},{...input,amount:-1},{...input,amount:NaN}])assert.throws(()=>transfer(initial,bad,5.4824,true));
 assert.throws(()=>transfer(initial,input,1,true));assert.throws(()=>transfer(initial,input,5.4824,false));
});
