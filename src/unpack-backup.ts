import 'dotenv/config';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {openBackup} from './delivery';
import {validatePortfolio} from './fleet/portfolio';
/** Extract into a NEW directory only. Never imports into or starts a running bot. */
export function unpackBackup(file:string,destination:string,secret:string){
 const envelope=readFileSync(file);if(envelope.length>33*1024*1024)throw Error('Backup too large');
 const parsed=JSON.parse(gunzipSync(openBackup(envelope,secret),{maxOutputLength:128*1024*1024}).toString());if(parsed.format!==1)throw Error('Unknown format');
 const files:Record<string,Buffer>={};for(const n of ['bot.sqlite','settings.json','manifest.json']){if(typeof parsed.files?.[n]!=='string')throw Error('Missing file');files[n]=Buffer.from(parsed.files[n],'base64');}
 const manifest=JSON.parse(files['manifest.json'].toString());for(const n of ['bot.sqlite','settings.json'])if(createHash('sha256').update(files[n]).digest('hex')!==manifest.hashes?.[n])throw Error('Manifest mismatch');
 const target=resolve(destination);mkdirSync(target,{mode:0o700});for(const [n,b] of Object.entries(files))writeFileSync(join(target,n),b,{flag:'wx',mode:0o600});
 const db=new DatabaseSync(join(target,'bot.sqlite'),{readOnly:true});try{if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('Invalid database');const p=db.prepare("SELECT value FROM state WHERE id='fleetPortfolio'").get();if(p)validatePortfolio(JSON.parse(String(p.value)));if(db.prepare("SELECT value FROM state WHERE id='fleetDesiredRunning'").get()?.value!=='false')throw Error('Autostart not disabled');}finally{db.close();}
 return target;
}
if(require.main===module){try{const [file,target]=process.argv.slice(2);if(!file||!target)throw Error('Arguments required');console.log('Verified private snapshot: '+unpackBackup(file,target,process.env.BACKUP_ENCRYPTION_KEY??'')+'\nStop the old worker before restoring; no running data was changed.');}catch{console.error('Backup extraction failed. Do not use a partial destination. Usage: node dist/unpack-backup.js encrypted-file NEW-directory');process.exitCode=1;}}
