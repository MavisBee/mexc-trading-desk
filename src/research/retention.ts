import {Store} from '../storage';
/** Only raw replay inputs expire; trade events, reports and learned policies are untouched. */
export function retainResearch(store:Store,now=Date.now()){
 const backup=store.get<any>('verifiedBackup');
 if(backup?.status!=='verified'||now-backup.time>26*3600000)return {skipped:true,reason:'A recent verified backup is required'};
 const exists=(name:string)=>!!store.db.prepare('SELECT name FROM sqlite_master WHERE type=\'table\' AND name=?').get(name);
 if(!exists('replay_runs'))return {skipped:true,reason:'No replay archive'};
 const expired=store.db.prepare("SELECT id FROM replay_runs WHERE candles <> '[]' AND (time < ? OR id NOT IN (SELECT id FROM replay_runs ORDER BY time DESC,id DESC LIMIT 500)) ORDER BY time LIMIT 25").all(new Date(now-30*86400000).toISOString());
 const marks=exists('replay_mark_sources');
 store.transaction(()=>{
  for(const row of expired){store.db.prepare("UPDATE replay_runs SET candles='[]' WHERE id=?").run(row.id);if(marks)store.db.prepare('DELETE FROM replay_mark_sources WHERE id=?').run(row.id);}
  if(expired.length)store.event('research_inputs_expired',{ids:expired.map(r=>r.id),reason:'Raw replay inputs retain at most 30 days and latest 500 runs; summaries preserved. Exact rerun of expired inputs unavailable.'});
  store.put('researchRetention',{time:now,expired:expired.length,rawDays:30,rawRuns:500,note:'Trade history, replay reports and policies preserved. Freed SQLite pages are reused; file size may not shrink.'});
 });
 return {skipped:false,expired:expired.length};
}
