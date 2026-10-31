import {mkdirSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

/** Prevents two bot processes from acting on one local portfolio. */
export function acquireProcessLock(name:string,dir='data') {
  if(!/^[a-z-]+$/.test(name))throw Error('Invalid lock name');
  mkdirSync(dir,{recursive:true});const file=join(dir,name+'.lock');const owner=randomUUID();
  const create=()=>writeFileSync(file,JSON.stringify({pid:process.pid,owner}),{flag:'wx',mode:0o600});
  try {create();} catch(e) {
    if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;
    const old=JSON.parse(readFileSync(file,'utf8'));
    if(!Number.isSafeInteger(old.pid)||old.pid<=0)throw Error('Invalid process lock; review local state');
    let alive=true;try{process.kill(old.pid,0);}catch(err){if((err as NodeJS.ErrnoException).code==='ESRCH')alive=false;else throw Error('Cannot verify process lock');}
    if(alive)throw Error('Another '+name+' process is already running');
    // Only remove the stale lock if it still belongs to the inspected process.
    if(readFileSync(file,'utf8')!==JSON.stringify(old))throw Error('Process lock changed; retry');
    unlinkSync(file);create();
  }
  let released=false;
  return ()=>{if(released)return;const current=JSON.parse(readFileSync(file,'utf8'));if(current.owner!==owner)throw Error('Process lock ownership changed');unlinkSync(file);released=true;};
}
