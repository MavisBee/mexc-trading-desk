import {createHash} from 'node:crypto';
import {Store} from '../storage';
import * as portfolioEngine from '../fleet/portfolio';
import {evaluate} from '../fleet/strategy';
const engine={...portfolioEngine,evaluate};
import type {Observation} from '../fleet/types';
export class EvidencePersistenceError extends Error {constructor(){super('Evidence persistence failed');}}
export const ENGINE_VERSION='fleet-evidence-v1';
type Operation='openProposal'|'closePosition'|'exitSignal'|'updateFunding'|'riskCheck'|'evaluate';
function canonical(v:any):any{
 if(typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9-]{27}$/i.test(v))return '<generated-id>';
 if(Array.isArray(v))return v.map(canonical);
 if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
 return v;
}
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
function encode(args:any[]){return args.map(v=>v===undefined?{missingArgument:true}:v instanceof Map?{recordedMap:[...v]}:v);}
function decode(args:any[]){return args.map(v=>v?.missingArgument?undefined:v?.recordedMap?new Map<string,Observation>(v.recordedMap):v);}
function execute(op:Operation,args:any[]){
 // Restore the shared object identity used by closes/funding, lost during JSON serialization.
 if(op==='closePosition'||op==='updateFunding'){const p=args[0].positions.find((p:any)=>p.id===args[1].id);if(p)args[1]=p;}
 let result:unknown,error:string|undefined;
 try{result=(engine[op] as Function)(...args);}catch(e){error=e instanceof Error?e.message:'Unknown engine error';}
 return {args:encode(args),result,error};
}
export function audited<T extends Operation>(store:Store,op:T,...args:Parameters<(typeof engine)[T]>):ReturnType<(typeof engine)[T]>{
 const input=JSON.parse(JSON.stringify(encode(args))),output=execute(op,args);
 try{store.db.exec('CREATE TABLE IF NOT EXISTS engine_evidence(id INTEGER PRIMARY KEY,time INTEGER NOT NULL,version TEXT NOT NULL,operation TEXT NOT NULL,input TEXT NOT NULL,expected TEXT NOT NULL)');
 store.db.prepare('INSERT INTO engine_evidence(time,version,operation,input,expected) VALUES(?,?,?,?,?)').run(Date.now(),ENGINE_VERSION,op,JSON.stringify(input),hash(output));
 // Bounded evidence window, not an unlimited tick archive. Trades remain in the event ledger.
 store.db.prepare('DELETE FROM engine_evidence WHERE id <= (SELECT max(id)-2500 FROM engine_evidence)').run();}catch{throw new EvidencePersistenceError();}
 if(output.error)throw Error(output.error);
 return output.result as ReturnType<(typeof engine)[T]>;
}
export function replayRecorded(store:Store,now=Date.now()){
 if(!store.db.prepare("SELECT name FROM sqlite_master WHERE name='engine_evidence'").get())return {time:now,checked:0,passed:0,failed:0,unsupported:0,note:'No exact input snapshots recorded yet.'};
 const rows=store.db.prepare('SELECT * FROM engine_evidence ORDER BY id DESC LIMIT 2500').all();
 let passed=0,failed=0,unsupported=0;const failures:number[]=[];
 for(const row of rows){if(row.version!==ENGINE_VERSION){unsupported++;continue;}
  try{const actual=execute(String(row.operation) as Operation,decode(JSON.parse(String(row.input))));if(hash(actual)===row.expected)passed++;else{failed++;failures.push(Number(row.id));}}catch{failed++;failures.push(Number(row.id));}}
 const result={time:now,checked:rows.length,passed,failed,unsupported,failures:failures.slice(0,20),note:'Re-executes the actual portfolio engine against recorded books, funding and shared capital snapshots. Checks deterministic behavior, not profitability. Historical periods without snapshots cannot be reconstructed exactly. Last 2,500 operations retained.'};
 store.put('engineReplay',result);return result;
}

export async function replayRecordedResponsive(store:Store,now=Date.now()){
 if(!store.db.prepare("SELECT name FROM sqlite_master WHERE name='engine_evidence'").get())return {time:now,checked:0,passed:0,failed:0,unsupported:0,note:'No exact input snapshots recorded yet.'};
 let checked=0,cursor=Number.MAX_SAFE_INTEGER;
 let passed=0,failed=0,unsupported=0;const failures:number[]=[];
 while(checked<2500){const rows=store.db.prepare('SELECT * FROM engine_evidence WHERE id < ? ORDER BY id DESC LIMIT ?').all(cursor,Math.min(10,2500-checked));if(!rows.length)break;for(const row of rows){checked++;cursor=Number(row.id);if(row.version!==ENGINE_VERSION){unsupported++;continue;}
  try{const actual=execute(String(row.operation) as Operation,decode(JSON.parse(String(row.input))));if(hash(actual)===row.expected)passed++;else{failed++;failures.push(Number(row.id));}}catch{failed++;failures.push(Number(row.id));}}
 await new Promise<void>(resolve=>setImmediate(resolve));}
 const result={time:now,checked,passed,failed,unsupported,failures:failures.slice(0,20),note:'Re-executes the actual portfolio engine against recorded books, funding and shared capital snapshots. Checks deterministic behavior, not profitability. Historical periods without snapshots cannot be reconstructed exactly. Last 2,500 operations retained.'};
 store.put('engineReplay',result);return result;
}
