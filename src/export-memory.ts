import {storageHealth,backupHeadroom} from './storage-health';
import 'dotenv/config';
import {DatabaseSync,backup} from 'node:sqlite';
import {mkdirSync,writeFileSync,readFileSync,chmodSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {loadSettings} from './runtime-settings';

/** Consistent database snapshot; never copies a live WAL database as a lone file. */
export async function exportMemory(dir='data'){
 const health=storageHealth(dir);if(!backupHeadroom(health.freeBytes,health.databaseBytes,1).safe)throw Error('Insufficient free space for a private export');
 const target=join(dir,'private-exports',new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8));
 mkdirSync(target,{recursive:true,mode:0o700});
 const source=new DatabaseSync(join(dir,'bot.sqlite'),{readOnly:true});
 try{await backup(source,join(target,'bot.sqlite'));}finally{source.close();}
 const snapshot=new DatabaseSync(join(target,'bot.sqlite'));
 try{
  // A restored host must wait for explicit handover, not compete with the old host.
  snapshot.prepare('INSERT INTO state VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run('fleetDesiredRunning','false');
  const integrity=snapshot.prepare('PRAGMA integrity_check').get();
  if(integrity?.integrity_check!=='ok')throw Error('Snapshot integrity check failed');
  snapshot.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE');
 }finally{snapshot.close();}
 chmodSync(join(target,'bot.sqlite'),0o600);
 writeFileSync(join(target,'settings.json'),JSON.stringify(loadSettings(dir),null,2),{mode:0o600});
 const hashes=Object.fromEntries(['bot.sqlite','settings.json'].map(file=>[file,createHash('sha256').update(readFileSync(join(target,file))).digest('hex')]));
 writeFileSync(join(target,'manifest.json'),JSON.stringify({format:1,created:new Date().toISOString(),hashes,
  purpose:'Private migration snapshot. Contains recorded activity and chat; not a trained model. No API keys or dashboard access key are copied. Settings should not be edited during export. Export is not encrypted. Never commit to Git. Stop the old worker before final export and starting the destination.'},null,2),{mode:0o600});
 return resolve(target);
}
if(require.main===module)void exportMemory().then(path=>console.log('Private snapshot created: '+path+'\nKeep private. No automatic upload or migration was performed.')).catch(()=>{console.error('Snapshot export failed; do not use an incomplete export.');process.exitCode=1;});
