import {statfsSync,statSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
const MiB=1024*1024;
function bytes(path:string):number{
 try{const s=statSync(path);if(s.isFile())return s.size;
 return readdirSync(path,{withFileTypes:true}).reduce((n,e)=>n+(e.isSymbolicLink()?0:bytes(join(path,e.name))),0);
 }catch{return 0;}
}
export function backupHeadroom(freeBytes:number,databaseBytes:number,copies=2){
 return {requiredBytes:Math.ceil(databaseBytes*copies*1.15)+32*MiB,
 safe:freeBytes>=Math.ceil(databaseBytes*copies*1.15)+32*MiB};
}
/** Read-only diagnostics: never deletes history, snapshots or credentials. */
export function storageHealth(dir='data'){
 const root=resolve(dir),disk=statfsSync(root),freeBytes=disk.bavail*disk.bsize;
 const databaseBytes=bytes(join(root,'bot.sqlite'))+bytes(join(root,'bot.sqlite-wal'));
 return {time:Date.now(),freeBytes,databaseBytes,
 verifiedBackupBytes:bytes(join(root,'verified-backups')),
 privateExportBytes:bytes(join(root,'private-exports')),
 ...backupHeadroom(freeBytes,databaseBytes),
 note:'Filesystem free space may differ from the hosting volume quota. No files removed.'};
}
