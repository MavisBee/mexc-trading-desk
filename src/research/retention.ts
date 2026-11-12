import {Store} from '../storage';
/** Raw replay candles expire after seven days; reports, trade events and learned policies remain. */
export function retainResearch(store:Store,now=Date.now()){
 const backup=store.get<any>('verifiedBackup');
 if(backup?.status!=='verified'||now-backup.time>26*3600000)return {skipped:true,reason:'A recent verified backup is required'};
 const exists=(name:string)=>!!store.db.prepare('SELECT name FROM sqlite_master WHERE type=\'table\' AND name=?').get(name);
 if(!exists('replay_runs'))return {skipped:true,reason:'No replay archive'};
 const pressure=store.get<any>('storageHealth')?.researchPaused===true;const rawDays=7,rawRuns=pressure?100:500;
 const rawBytes=Number(store.db.prepare("SELECT coalesce(sum(length(CAST(candles AS BLOB))),0) AS n FROM replay_runs").get()!.n)+(exists('replay_mark_sources')?Number(store.db.prepare('SELECT coalesce(sum(length(CAST(candles AS BLOB))),0) AS n FROM replay_mark_sources').get()!.n):0);
 const overBudget=rawBytes>256_000_000;
 const expired=store.db.prepare("SELECT id FROM replay_runs WHERE candles <> '[]' AND (? OR time < ? OR id NOT IN (SELECT id FROM replay_runs ORDER BY time DESC,id DESC LIMIT ?)) ORDER BY time LIMIT 25").all(overBudget?1:0,new Date(now-rawDays*86400000).toISOString(),rawRuns);
 const marks=exists('replay_mark_sources');
 store.transaction(()=>{
  for(const row of expired){store.db.prepare("UPDATE replay_runs SET candles='[]' WHERE id=?").run(row.id);if(marks)store.db.prepare('DELETE FROM replay_mark_sources WHERE id=?').run(row.id);}
  if(expired.length)store.event('research_inputs_expired',{ids:expired.map(r=>r.id),reason:'Raw replay inputs expired under bounded retention; summaries preserved. Exact rerun of expired inputs unavailable.',rawDays,rawRuns,pressure});
  store.put('researchRetention',{time:now,expired:expired.length,rawDays,rawRuns,pressure,rawBytes,rawBudget:256_000_000,note:'Raw replay candles older than seven days are removed in batches. Trade history, replay reports and policies are preserved. Freed SQLite pages are reused; file size may not shrink.'});
 });
 return {skipped:false,expired:expired.length};
}
