import {Store} from './storage';
import {createHash} from 'node:crypto';
export function compactDecisions(store:Store,now=Date.now()){
 const backup=store.get<any>('verifiedBackup');if(backup?.status!=='verified'||now-backup.time>26*3600000)return 0;
 const bytes=Number(store.db.prepare("SELECT coalesce(sum(length(CAST(payload AS BLOB))),0) AS n FROM events WHERE kind='fleet_decision'").get()!.n);
 const days=7;
 const rows=store.db.prepare("SELECT id,time,payload FROM events WHERE kind='fleet_decision' AND time < ? ORDER BY id LIMIT 100").all(new Date(now-days*86400000).toISOString());
 store.db.exec('CREATE TABLE IF NOT EXISTS archived_decisions(id TEXT PRIMARY KEY,detail TEXT,count INTEGER,first TEXT,last TEXT)');
 store.transaction(()=>{for(const row of rows){const p=JSON.parse(String(row.payload));
  const detail=JSON.stringify({worker:p.worker,symbol:p.symbol,side:p.side,eligible:p.eligible,reasons:p.reasons??[p.reason],condition:p.evidence?.condition});
  const id=createHash('sha256').update(detail).digest('hex');
  store.db.prepare('INSERT INTO archived_decisions VALUES(?,?,1,?,?) ON CONFLICT(id) DO UPDATE SET count=count+1,first=min(first,excluded.first),last=max(last,excluded.last)').run(id,detail,row.time,row.time);
  store.db.prepare("DELETE FROM events WHERE id=? AND kind='fleet_decision'").run(row.id);
 }store.put('decisionCompaction',{time:now,removed:rows.length,bytesBefore:bytes,budget:64_000_000,rawDays:days,note:'Decision detail older than seven days is summarized by coin, side, reasons and condition. Executed trades and strategy outcomes are never selected.'});});
 return rows.length;
}
export function storageTrend(store:Store,current:{time:number;totalBytes:number;limitBytes:number}){
 const history=store.get<{time:number;bytes:number}[]>('storageSamples')??[];
 if(!history.length||current.time-history.at(-1)!.time>=3600000){history.push({time:current.time,bytes:current.totalBytes});while(history.length>168)history.shift();store.put('storageSamples',history);}
 const first=history[0],elapsed=first?current.time-first.time:0;
 const bytesPerDay=elapsed>=86400000?(current.totalBytes-first.bytes)/elapsed*86400000:null;
 store.put('storageTrend',{time:current.time,bytesPerDay,daysRemaining:bytesPerDay!==null&&bytesPerDay>0?Math.max(0,(current.limitBytes-current.totalBytes)/bytesPerDay):null,note:'Estimate from observed net growth after cleanup; at least 24 hours required. Not a guarantee.'});
}
export function boundEvidence(store:Store,now=Date.now()){
 const backup=store.get<any>('verifiedBackup');if(backup?.status!=='verified'||now-backup.time>26*3600000)return;
 const categories=[];
 for(const [table,column,budget] of [['observed_books','book',64_000_000],['engine_evidence','input',128_000_000]] as const){
  if(!store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))continue;
  let bytes=Number(store.db.prepare(`SELECT coalesce(sum(length(CAST(${column} AS BLOB))),0) AS n FROM ${table}`).get()!.n),removed=0;
  const cutoff=now-7*86400000;
  const expired=store.db.prepare(`SELECT id,length(CAST(${column} AS BLOB)) AS n FROM ${table} WHERE time < ? ORDER BY time,id LIMIT 250`).all(cutoff);
  store.transaction(()=>{for(const row of expired){store.db.prepare(`DELETE FROM ${table} WHERE id=?`).run(row.id);bytes-=Number(row.n);removed++;}
   if(bytes>budget){const rows=store.db.prepare(`SELECT id,length(CAST(${column} AS BLOB)) AS n FROM ${table} ORDER BY id LIMIT 250`).all();for(const row of rows){if(bytes<=budget)break;store.db.prepare(`DELETE FROM ${table} WHERE id=?`).run(row.id);bytes-=Number(row.n);removed++;}}
  });
  categories.push({category:table,bytes,budget,removed,expired:expired.length,rawDays:7});
 }
 store.put('storageCategories',{time:now,categories,note:'Observed books and exact engine snapshots older than seven days are deleted in bounded batches; payload budgets remain in force. Trade ledger and learned summaries are preserved.'});
}
/** Compacts observations only. Trades, fees, funding and strategy outcomes are never selected. */
export function compactEquity(store:Store,now=Date.now()){
 const backup=store.get<any>('verifiedBackup');
 if(backup?.status!=='verified'||now-backup.time>26*3600000)return 0;
 const cutoff=new Date(now-7*86400000).toISOString().slice(0,13);
 const hours=store.db.prepare("SELECT substr(time,1,13) AS hour FROM events WHERE kind='fleet_equity' AND substr(time,1,13) < ? AND json_extract(payload,'$.equitySummary') IS NULL GROUP BY hour HAVING count(*)>1 ORDER BY hour LIMIT 24").all(cutoff);
 let removed=0;
 for(const {hour} of hours){store.transaction(()=>{
  const rows=store.db.prepare("SELECT id,time,payload FROM events WHERE kind='fleet_equity' AND substr(time,1,13)=? AND json_extract(payload,'$.equitySummary') IS NULL ORDER BY id").all(hour);
  const samples=rows.map(r=>({id:r.id,time:String(r.time),equity:JSON.parse(String(r.payload)).equity}));
  if(samples.length<2||samples.some((s,i)=>!Number.isFinite(s.equity)||!Number.isFinite(Date.parse(s.time))||i>0&&s.time<samples[i-1].time))return;
  const first=samples[0],last=samples.at(-1)!;
  const equitySummary={count:samples.length,first:first.time,last:last.time,lastEquity:last.equity,min:Math.min(...samples.map(s=>s.equity)),max:Math.max(...samples.map(s=>s.equity)),gaps:samples.some((s,i)=>i>0&&Date.parse(s.time)-Date.parse(samples[i-1].time)>120000)};
  store.db.prepare('UPDATE events SET payload=? WHERE id=?').run(JSON.stringify({equity:first.equity,equitySummary}),first.id);
  const del=store.db.prepare("DELETE FROM events WHERE id=? AND kind='fleet_equity'");for(const s of samples.slice(1)){del.run(s.id);removed++;}
 });}
 store.put('equityCompaction',{time:now,removed,hours:hours.length,note:'Older than seven days: hourly first/last, minimum/maximum, sample counts and gaps retained. Individual ticks expire; executed trades are unchanged.'});
 return removed;
}
