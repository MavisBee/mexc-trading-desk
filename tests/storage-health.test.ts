import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {backupHeadroom,storageHealth} from '../src/storage-health';
test('backup guard reserves room for snapshot, restore check and ongoing writes',()=>{
 const m=1024*1024;
 assert.equal(backupHeadroom(100*m,50*m).safe,false);
 assert.equal(backupHeadroom(200*m,50*m).safe,true);
 assert.equal(backupHeadroom(100*m,50*m,1).safe,true);
});
test('storage diagnostics include WAL and preserve source files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'desk-storage-'));
 try{writeFileSync(join(dir,'bot.sqlite'),'12345');writeFileSync(join(dir,'bot.sqlite-wal'),'123');
 const result=storageHealth(dir);assert.equal(result.databaseBytes,8);assert.ok(result.freeBytes>0);
 assert.equal(storageHealth(dir).databaseBytes,8);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
