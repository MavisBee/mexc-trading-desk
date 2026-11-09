import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {isStorageFull,storageRecoveryServer} from '../src/storage-recovery';
test('storage recovery serves health but never presents trading readiness',async()=>{
 assert.equal(isStorageFull({errcode:13}),true);assert.equal(isStorageFull(new Error('other failure')),false);
 const server=storageRecoveryServer(0,'127.0.0.1');await once(server,'listening');
 try{const address=server.address();assert.ok(address&&typeof address==='object');
 const base='http://127.0.0.1:'+address.port;
 assert.equal((await fetch(base+'/healthz')).status,200);
 assert.equal((await fetch(base+'/readyz')).status,503);
 assert.equal((await fetch(base+'/api/action',{method:'POST'})).status,503);
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
