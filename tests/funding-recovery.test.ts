import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/storage';
import {newPortfolio} from '../src/fleet/portfolio';
import {recoverFlatFunding} from '../src/fleet/funding-recovery';
import {fundingScheduleValid} from '../src/fleet/funding-recovery';
import {PublicData} from '../src/fleet/data';
function fixture(){const s=new Store(':memory:'),p=newPortfolio(5);p.uncertain=true;p.closed=1;p.wallets={spot:0,futures:5};for(const [kind,time]of [['fleet_open',1000],['fleet_close',3700000]] as const)s.db.prepare('INSERT INTO events(time,kind,payload) VALUES(?,?,?)').run(new Date(time).toISOString(),kind,JSON.stringify({symbol:'AAA_USDT',venue:'futures',side:'long',qty:1}));return {s,p};}
const client={mexc:async(path:string)=>path.endsWith('history')?{resultList:[0,3600000,7200000].map(settleTime=>({symbol:'AAA_USDT',settleTime,fundingRate:.001,collectCycle:1}))}:{time:[3600],open:[2]}} as PublicData;
test('funding history accepts a declared cycle transition but rejects missing settlements',()=>{
 assert.equal(fundingScheduleValid([{time:0,cycle:8*3600000},{time:8*3600000,cycle:4*3600000},{time:12*3600000,cycle:4*3600000}]),true);
 assert.equal(fundingScheduleValid([{time:0,cycle:8*3600000},{time:12*3600000,cycle:4*3600000}]),false);
 assert.equal(fundingScheduleValid([{time:0,cycle:8*3600000},{time:0,cycle:8*3600000}]),false);
});
test('historical funding corrects flat paper cash once and preserves history',async()=>{const {s,p}=fixture();try{await recoverFlatFunding(s,p,client);assert.equal(p.uncertain,false);assert.equal(p.funding,.002);assert.equal(p.wallets.futures,4.998);assert.equal(p.realized,-.002);await recoverFlatFunding(s,p,client);assert.equal(s.db.prepare('SELECT count(*) n FROM events').get()?.n,3);}finally{s.close();}});
test('missing historical coverage cannot clear funding uncertainty',async()=>{const {s,p}=fixture();try{await recoverFlatFunding(s,p,{mexc:async()=>({resultList:[]})} as unknown as PublicData);assert.equal(p.uncertain,true);assert.equal(p.wallets.futures,5);assert.equal(s.get<any>('fundingRecovery').status,'blocked');}finally{s.close();}});
test('open positions and unmatched history cannot be silently reconciled',async()=>{const {s,p}=fixture();try{p.closed=2;await recoverFlatFunding(s,p,client);assert.equal(p.uncertain,true);assert.equal(p.funding,0);}finally{s.close();}});
