import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/storage';
import {sealBackup,openBackup,uploadBackup,sendOperationalAlert,pingMonitor} from '../src/delivery';
import {spotMessage,decodeSpot,SpotStream} from '../src/fleet/spot-stream';
import {recordBook} from '../src/research/books';
import {exportMemory} from '../src/export-memory';
import {unpackBackup} from '../src/unpack-backup';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
const now=Date.now(),secret=Buffer.alloc(32,42).toString('base64');
const msg={channel:'spot@public.limit.depth.v3.api.pb@BTCUSDT@20',symbol:'BTCUSDT',sendTime:now,publicLimitDepths:{version:'10',bids:[{price:'100',quantity:'2'}],asks:[{price:'101',quantity:'2'}]}};
const encode=(m:any)=>spotMessage.encode(spotMessage.fromObject(m)).finish();
test('spot protobuf validates exact channel, time, book and malformed messages',()=>{
 assert.equal(decodeSpot(encode(msg),now)?.bids[0][0],100);
 assert.equal(decodeSpot(encode(msg),now+5001),null);assert.equal(decodeSpot(encode(msg),now-1),null);
 assert.equal(decodeSpot(encode({...msg,channel:'incremental'}),now),null);
 assert.equal(decodeSpot(encode({...msg,publicLimitDepths:{...msg.publicLimitDepths,bids:[{price:'102',quantity:'2'}]}}),now),null);
 assert.equal(decodeSpot(new Uint8Array([255]),now),null);
});
test('spot disconnect clears snapshots and old versions never replace newer books',()=>{
 const fake:any={readyState:1,send(){},close(){}};const stream=new SpotStream(()=>{},()=>fake);
 const o:any={market:{venue:'spot',symbol:'BTCUSDT'},time:now,candle:now-900001};
 try{stream.watch([o]);const send=(m:any)=>{const a=encode(m);fake.onmessage({data:a.buffer.slice(a.byteOffset,a.byteOffset+a.byteLength)});};send(msg);assert.equal(stream.observation(o,now)?.price,100.5);
 send({...msg,publicLimitDepths:{...msg.publicLimitDepths,version:'9',asks:[{price:'105',quantity:'1'}]}});assert.equal(stream.observation(o,now)?.price,100.5);
 fake.onclose();assert.equal(stream.observation(o,now),undefined);
 }finally{stream.close();}
});
test('encrypted backups reject modification and wrong keys; remote verification detects bad storage',async()=>{
 const plain=Buffer.from('private data'),sealed=sealBackup(plain,secret);assert.ok(openBackup(sealed,secret).equals(plain));sealed[40]^=1;assert.throws(()=>openBackup(sealed,secret));assert.throws(()=>openBackup(sealBackup(plain,secret),Buffer.alloc(32,1).toString('base64')));
 const store=new Store(':memory:'),dir=mkdtempSync(join(tmpdir(),'delivery-'));for(const n of ['bot.sqlite','settings.json','manifest.json'])writeFileSync(join(dir,n),'private');
 const env={BACKUP_REMOTE_URL:'https://example.com/private',BACKUP_ENCRYPTION_KEY:secret};let remote=Buffer.alloc(0),puts=0;
 const request:any=async(_u:any,o:any)=>{if(o.method==='PUT'){remote=Buffer.from(o.body);puts++;return new Response(null,{status:201});}return new Response(remote);};
 try{await uploadBackup(store,dir,now,env,request);assert.equal(store.get<any>('remoteBackup')?.status,'verified');assert.equal(puts,1);assert.equal(remote.includes('private'),false);
 await uploadBackup(store,dir,now,env,(async()=>new Response('bad')) as any);assert.equal(store.get<any>('remoteBackup')?.status,'failed');
 }finally{store.close();rmSync(dir,{recursive:true});}
});
test('email retries failures, deduplicates accepted alerts, sends recovery; unhealthy monitor is silent',async()=>{
 const store=new Store(':memory:'),env={ALERT_EMAIL_TO:'owner@example.com',ALERT_EMAIL_FROM:'desk@example.com',ALERT_EMAIL_API_KEY:'test'};let calls=0,fail=true;
 const request:any=async()=>{calls++;return fail?new Response(null,{status:503}):Response.json({id:'receipt'});};const alerts=[{code:'test',message:'Needs attention'}];
 try{await sendOperationalAlert(store,alerts,now,env,request);await sendOperationalAlert(store,alerts,now+1,env,request);assert.equal(calls,1);fail=false;await sendOperationalAlert(store,alerts,now+300001,env,request);assert.equal(calls,2);await sendOperationalAlert(store,alerts,now+600002,env,request);assert.equal(calls,2);await sendOperationalAlert(store,[],now+600003,env,request);assert.equal(calls,3);
 await pingMonitor(store,false,now,{MONITOR_PING_URL:'https://example.com/ping'},request);assert.equal(calls,3);
 }finally{store.close();}
});
test('book evidence is sampled and rejects stale observations',()=>{const store=new Store(':memory:');try{const o:any={market:{id:'spot:BTCUSDT'},time:now,bids:[[100,1]],asks:[[101,1]],source:'REST'};recordBook(store,o,now);recordBook(store,o,now);recordBook(store,{...o,time:now-6000},now);assert.equal(store.db.prepare('SELECT count(*) n FROM observed_books').get()?.n,1);}finally{store.close();}});
test('encrypted recovery preserves saved activity, disables autostart and refuses overwrite',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'restore-encrypted-')),s=new Store(join(dir,'bot.sqlite'));
 try{s.event('test',{reason:'preserved'});s.put('fleetDesiredRunning',true);const snapshot=await exportMemory(dir),files=Object.fromEntries(['bot.sqlite','settings.json','manifest.json'].map(n=>[n,readFileSync(join(snapshot,n)).toString('base64')]));const path=join(dir,'backup.mxb');writeFileSync(path,sealBackup(gzipSync(Buffer.from(JSON.stringify({format:1,files}))),secret));const target=join(dir,'restored');unpackBackup(path,target,secret);const restored=new Store(join(target,'bot.sqlite'));try{assert.equal(restored.get('fleetDesiredRunning'),false);assert.equal(restored.db.prepare('SELECT count(*) n FROM events').get()?.n,1);}finally{restored.close();}assert.throws(()=>unpackBackup(path,target,secret));assert.equal(s.get('fleetDesiredRunning'),true);
 }finally{s.close();rmSync(dir,{recursive:true});}
});
