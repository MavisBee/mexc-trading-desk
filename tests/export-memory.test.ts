import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {Store} from '../src/storage';
import {exportMemory} from '../src/export-memory';
test('portable snapshot retains ledger and history, stops destination and excludes credentials',async()=>{const dir=mkdtempSync(join(tmpdir(),'desk-export-'));const s=new Store(join(dir,'bot.sqlite'));try{s.put('fleetPortfolio',{seed:5,positions:[{id:'preserve'}]});s.put('fleetDesiredRunning',true);s.event('test',{record:'preserve'});const dest=await exportMemory(dir);const manifest=JSON.parse(readFileSync(join(dest,'manifest.json'),'utf8'));assert.equal(createHash('sha256').update(readFileSync(join(dest,'bot.sqlite'))).digest('hex'),manifest.hashes['bot.sqlite']);const copy=new Store(join(dest,'bot.sqlite'));try{assert.deepEqual(copy.get('fleetPortfolio'),s.get('fleetPortfolio'));assert.equal(copy.get('fleetDesiredRunning'),false);assert.equal(copy.db.prepare('SELECT count(*) AS n FROM events').get()?.n,1);}finally{copy.close();}assert.equal(s.get('fleetDesiredRunning'),true);assert.equal(existsSync(join(dest,'.env')),false);assert.equal(existsSync(join(dest,'dashboard-access.key')),false);}finally{s.close();rmSync(dir,{recursive:true,force:true});}});
