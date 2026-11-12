import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/storage';
import {retainResearch} from '../src/research/retention';
test('retention requires verified backup and only expires raw replay inputs',()=>{
 const s=new Store(':memory:'),now=Date.now();try{
 s.db.exec('CREATE TABLE replay_runs(id TEXT PRIMARY KEY,time TEXT,report TEXT,candles TEXT);CREATE TABLE replay_mark_sources(id TEXT PRIMARY KEY,candles TEXT)');
 s.db.prepare('INSERT INTO replay_runs VALUES(?,?,?,?)').run('old',new Date(now-31*86400000).toISOString(),'{"score":80}','[1]');
 s.db.prepare('INSERT INTO replay_runs VALUES(?,?,?,?)').run('new',new Date(now).toISOString(),'{"score":90}','[2]');
 s.db.exec("INSERT INTO replay_mark_sources VALUES('old','[1]')");
 s.event('fleet_close',{pnl:1});s.put('learning',{policy:'keep'});
 assert.equal(retainResearch(s,now).skipped,true);
 s.put('verifiedBackup',{status:'verified',time:now});assert.equal(retainResearch(s,now).expired,1);
 assert.equal(s.db.prepare("SELECT candles FROM replay_runs WHERE id='old'").get()?.candles,'[]');
 assert.equal(s.db.prepare("SELECT report FROM replay_runs WHERE id='old'").get()?.report,'{"score":80}');
 assert.equal(s.db.prepare("SELECT candles FROM replay_runs WHERE id='new'").get()?.candles,'[2]');
 assert.equal(s.db.prepare('SELECT count(*) AS n FROM replay_mark_sources').get()?.n,0);
 assert.equal(s.db.prepare("SELECT count(*) AS n FROM events WHERE kind='fleet_close'").get()?.n,1);
 assert.deepEqual(s.get('learning'),{policy:'keep'});assert.equal(retainResearch(s,now).expired,0);
 }finally{s.close();}
});

test('raw replay inputs expire after seven days without storage pressure',()=>{
 const s=new Store(':memory:'),now=Date.now();try{
 s.db.exec('CREATE TABLE replay_runs(id TEXT PRIMARY KEY,time TEXT,report TEXT,candles TEXT)');
 s.db.prepare('INSERT INTO replay_runs VALUES(?,?,?,?)').run('week-old',new Date(now-8*86400000).toISOString(),'{}','[1]');
 s.db.prepare('INSERT INTO replay_runs VALUES(?,?,?,?)').run('recent',new Date(now-6*86400000).toISOString(),'{}','[2]');
 s.put('verifiedBackup',{status:'verified',time:now});assert.equal(retainResearch(s,now).expired,1);
 assert.equal(s.db.prepare("SELECT candles FROM replay_runs WHERE id='week-old'").get()?.candles,'[]');
 assert.equal(s.db.prepare("SELECT report FROM replay_runs WHERE id='week-old'").get()?.report,'{}');
 assert.equal(s.db.prepare("SELECT candles FROM replay_runs WHERE id='recent'").get()?.candles,'[2]');
 }finally{s.close();}
});
