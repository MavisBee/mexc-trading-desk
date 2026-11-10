import {createHash} from 'node:crypto';
import {Store} from './storage';
import type {Candidate} from './fleet/types';
/** A repeated decision increments a compact daily counter; price changes alone do not add detail rows. */
export function countDecision(store:Store,c:Candidate,now=Date.now()){
 const day=new Date(now+3600000).toISOString().slice(0,10);
 const detail={worker:c.worker,symbol:c.symbol,side:c.side,eligible:c.eligible,reasons:c.reasons};
 const key=day+':'+createHash('sha256').update(JSON.stringify(detail)).digest('hex');
 store.db.exec('CREATE TABLE IF NOT EXISTS decision_summaries(id TEXT PRIMARY KEY,day TEXT,detail TEXT,count INTEGER,first INTEGER,last INTEGER)');
 store.db.prepare('INSERT INTO decision_summaries VALUES(?,?,?,1,?,?) ON CONFLICT(id) DO UPDATE SET count=count+1,last=excluded.last').run(key,day,JSON.stringify(detail),now,now);
}
