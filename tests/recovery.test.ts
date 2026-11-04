import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EntryRecovery} from '../src/fleet/recovery';
import {coinResults} from '../src/fleet/coin-results';
import {Store} from '../src/storage';
test('recovery requires elapsed observation and healthy scans, resets on failure',()=>{const g=new EntryRecovery(0);assert.equal(g.sample(true,0).ready,false);assert.equal(g.sample(true,60000).ready,false);assert.equal(g.view(300000).ready,true);g.fail(300001);assert.equal(g.sample(true,600001).ready,false);assert.equal(g.sample(true,600002).ready,true);assert.equal(g.sample(false,600003).ready,false);});
test('coin results separate venue, costs-inclusive closed results and stale open marks',()=>{const s=new Store(':memory:');try{s.event('fleet_close',{symbol:'ABC',venue:'spot',pnl:2});s.event('fleet_close',{symbol:'ABC',venue:'spot',pnl:-1});s.event('fleet_close',{symbol:'ABC',venue:'futures',pnl:3});s.put('fleetPortfolio',{positions:[{id:'p',market:{symbol:'ABC',venue:'spot'}}]});s.put('fleetView',{monitorTime:100,positions:[{id:'p',unrealized:.5}]});const rows=coinResults(s,200);assert.equal(rows[0].realized,1);assert.equal(rows[0].gains,2);assert.equal(rows[0].losses,-1);assert.equal(rows[0].openGross,.5);assert.equal(rows[1].realized,3);assert.equal(coinResults(s,70000)[0].openGross,null);}finally{s.close();}});
