import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/storage';
import {compactEquity,compactDecisions,storageTrend,boundEvidence} from '../src/storage-maintenance';
import {profitCalendar} from '../src/calendar';
import {countDecision} from '../src/decision-summary';
test('decision cleanup requires backup and preserves recent decisions and losing trades',()=>{
 const s=new Store(':memory:'),now=Date.now();try{
 const insert=s.db.prepare('INSERT INTO events(time,kind,payload) VALUES(?,?,?)');
 const old=new Date(now-40*86400000).toISOString(),recent=new Date(now).toISOString();
 const detail=JSON.stringify({worker:'spot',symbol:'BTCUSDT',eligible:false,reasons:['spread']});
 insert.run(old,'fleet_decision',detail);insert.run(old,'fleet_decision',detail);
 insert.run(recent,'fleet_decision',detail);insert.run(old,'fleet_close',JSON.stringify({pnl:-1}));
 assert.equal(compactDecisions(s,now),0);
 s.put('verifiedBackup',{status:'verified',time:now});assert.equal(compactDecisions(s,now),2);
 assert.equal(s.db.prepare('SELECT count FROM archived_decisions').get()?.count,2);
 assert.equal(s.db.prepare("SELECT count(*) AS n FROM events WHERE kind='fleet_close'").get()?.n,1);
 assert.equal(s.db.prepare("SELECT count(*) AS n FROM events WHERE kind='fleet_decision'").get()?.n,1);
 assert.equal(compactDecisions(s,now),0);
 }finally{s.close();}
});
test('seven-day evidence cleanup keeps the trade ledger and recent raw evidence',()=>{
 const s=new Store(':memory:'),now=Date.now();try{
 s.db.exec('CREATE TABLE observed_books(id INTEGER PRIMARY KEY,market TEXT,time INTEGER,received INTEGER,source TEXT,book TEXT);CREATE TABLE engine_evidence(id INTEGER PRIMARY KEY,time INTEGER,version TEXT,operation TEXT,input TEXT,expected TEXT)');
 s.db.prepare('INSERT INTO observed_books VALUES(1,?,?,?,?,?)').run('spot:OLD',now-8*86400000,now,'REST','{}');
 s.db.prepare('INSERT INTO observed_books VALUES(2,?,?,?,?,?)').run('spot:NEW',now-6*86400000,now,'REST','{}');
 s.db.prepare('INSERT INTO engine_evidence VALUES(1,?,?,?,?,?)').run(now-8*86400000,'v1','evaluate','{}','hash');
 s.db.prepare('INSERT INTO engine_evidence VALUES(2,?,?,?,?,?)').run(now-6*86400000,'v1','evaluate','{}','hash');
 s.put('verifiedBackup',{status:'verified',time:now});s.event('fleet_close',{pnl:-0.2});boundEvidence(s,now);
 assert.equal(s.db.prepare('SELECT count(*) n FROM observed_books').get()?.n,1);
 assert.equal(s.db.prepare('SELECT count(*) n FROM engine_evidence').get()?.n,1);
 assert.equal(s.db.prepare("SELECT count(*) n FROM events WHERE kind='fleet_close'").get()?.n,1);
 assert.deepEqual(s.get<any>('storageCategories').categories.map((c:any)=>c.expired),[1,1]);
 }finally{s.close();}
});
test('equity compaction preserves calendar totals, counts, gaps and all trades',()=>{
 const s=new Store(':memory:'),now=Date.now();try{
 const start=new Date(now-10*86400000);start.setUTCMinutes(0,0,0);
 const insert=s.db.prepare('INSERT INTO events(time,kind,payload) VALUES(?,?,?)');
 for(let i=0;i<60;i++)insert.run(new Date(+start+i*60000).toISOString(),'fleet_equity',JSON.stringify({equity:5+i/100}));
 insert.run(new Date(+start+20*60000).toISOString(),'fleet_close',JSON.stringify({symbol:'A',pnl:0.2,fee:0.01}));
 const before=profitCalendar(s).days;assert.equal(compactEquity(s,now),0);
 s.put('verifiedBackup',{status:'verified',time:now});assert.equal(compactEquity(s,now),59);
 const after=profitCalendar(s).days.map(({aggregated,...rest})=>rest);
 assert.deepEqual(after,before.map(({aggregated,...rest})=>rest));
 assert.equal(s.db.prepare("SELECT count(*) AS n FROM events WHERE kind='fleet_close'").get()?.n,1);
 assert.equal(compactEquity(s,now),0);
 }finally{s.close();}
});
test('growth estimates require 24 hours and do not invent days remaining for falling use',()=>{
 const s=new Store(':memory:');try{
 storageTrend(s,{time:1000,totalBytes:100,limitBytes:1000});assert.equal(s.get<any>('storageTrend').bytesPerDay,null);
 storageTrend(s,{time:86401000,totalBytes:200,limitBytes:1000});assert.equal(s.get<any>('storageTrend').daysRemaining,8);
 storageTrend(s,{time:172801000,totalBytes:50,limitBytes:1000});assert.equal(s.get<any>('storageTrend').daysRemaining,null);
 }finally{s.close();}
});
test('identical decisions increment one summary and changed reasons remain separate',()=>{
 const s=new Store(':memory:');try{
 const c:any={worker:'spot-scout',symbol:'BTCUSDT',side:'long',eligible:false,reasons:['spread']};
 countDecision(s,c,1000);countDecision(s,c,2000);countDecision(s,{...c,reasons:['trend']},3000);
 const rows=s.db.prepare('SELECT count,first,last FROM decision_summaries ORDER BY first').all();
 assert.deepEqual(rows.map(r=>[r.count,r.first,r.last]),[[2,1000,2000],[1,3000,3000]]);
 }finally{s.close();}
});
