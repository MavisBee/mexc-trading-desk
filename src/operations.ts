import {compactEquity,storageTrend,boundEvidence,compactDecisions} from './storage-maintenance';
import {retainResearch} from './research/retention';
import {storageHealth} from './storage-health';
import {executionDrill} from './execution/drills';
import {deliveryConfig,uploadBackup,sendOperationalAlert,pingMonitor} from './delivery';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,renameSync,readdirSync,rmSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {exportMemory} from './export-memory';
import {Store} from './storage';
import {validatePortfolio} from './fleet/portfolio';
import {replayRecordedResponsive} from './research/audit';

export function operationalView(store:Store,now=Date.now()){
 const heartbeat=store.get<number>('fleetHeartbeat'),desired=store.get<boolean>('fleetDesiredRunning'),monitor=store.get<any>('protectiveMonitor'),portfolio=store.get<any>('fleetPortfolio'),backup=store.get<any>('verifiedBackup'),ai=store.get<any>('deepseekStatus'),replay=store.get<any>('engineReplay'),fundingRecovery=store.get<any>('fundingRecovery');
 const alerts:{code:string;message:string}[]=[];
 if(store.get<any>('storageHealth')?.safe===false)alerts.push({code:'storage_low',message:'Insufficient free storage for a verified backup. Download a verified backup before cleanup.'});
 if(store.get<any>('executionDrill')?.passed===false)alerts.push({code:'execution_drill_failed',message:'Isolated execution recovery drill failed; new entries paused.'});
 const delivery=deliveryConfig(),remote=store.get<any>('remoteBackup');
 if(delivery.backup&&(!remote||remote.status!=='verified'||now-remote.time>26*3600000))alerts.push({code:'remote_backup_unverified',message:'No recent verified off-server backup.'});
 if(desired&&(!heartbeat||!Number.isFinite(heartbeat)||heartbeat>now||now-heartbeat>180000))alerts.push({code:'worker_stale',message:'Scanner heartbeat is stale or missing.'});
 if(portfolio?.positions?.length&&(!monitor||!Number.isFinite(monitor.completed)||monitor.completed>now||now-monitor.completed>30000||monitor.failures>0))alerts.push({code:'protection_stale',message:'Open positions lack recent complete protection checks.'});
 if(portfolio?.uncertain)alerts.push({code:'ledger_uncertain',message:fundingRecovery?.status==='blocked'&&fundingRecovery.reason?`Funding reconciliation is blocked: ${String(fundingRecovery.reason).slice(0,180)}. New entries remain paused.`:portfolio.uncertainReason?`${String(portfolio.uncertainReason).slice(0,180)}. New entries remain paused while the paper ledger is reconciled.`:'Portfolio accounting needs reconciliation; new entries are blocked.'});
 if(!backup||backup.status!=='verified'||now-backup.time>26*3600000)alerts.push({code:'backup_unverified',message:'No recent successfully restored private backup.'});
 const review=store.get<any>('latestAiTradeReview');if(review?.status==='blocked'&&String(review.reason).includes('HTTP 402'))alerts.push({code:'ai_credit_rejected',message:'AI service rejected the last request for insufficient credit; new entries require a valid review.'});
 if(ai?.ok===false)alerts.push({code:'ai_unavailable',message:'AI service check failed; inspect the backend service configuration.'});
 if(replay?.failed)alerts.push({code:'engine_replay_mismatch',message:'Recorded engine behavior differs from its saved result; research promotion is paused.'});
 return {storage:store.get('storageHealth')??null,storageTrend:store.get('storageTrend')??null,categories:store.get('storageCategories')??null,cleanup:{replay:store.get('researchRetention')??null,equity:store.get('equityCompaction')??null,decisions:store.get('decisionCompaction')??null},executionDrill:store.get('executionDrill')??null,time:now,alerts,heartbeatAgeMs:heartbeat?now-heartbeat:null,backup:backup??null,replay:replay??null,fundingRecovery:fundingRecovery??null,apiCredit:{status:'unknown',note:'No verified account credit balance connected; token counts are not remaining credit.'},email:{configured:delivery.email,...store.get<any>('emailDelivery')},remoteBackup:{configured:delivery.backup,...remote},liquidationEvidence:{status:'unverified',note:'Published maintenance tiers and mark prices inform a conservative guard. Account-specific liquidation fees and execution remain unverified; live trading stays blocked.'},externalMonitoring:{configured:delivery.heartbeat,...store.get<any>('monitorDelivery'),note:'Dashboard alerts cannot notify you while the entire server is offline. An independent monitor can check /readyz.'},note:'Private backups on this volume protect against bad updates, not loss of the whole volume. Keep a downloaded off-server copy.'};
}
/** Restores to a disposable file and validates data without starting a second worker. */
export async function verifiedBackup(store:Store,dir='data',now=Date.now()){
 const health=storageHealth(dir);store.put('storageHealth',health);
 if(!health.safe){store.put('backupDeferred',{time:now,reason:'Insufficient free space',requiredBytes:health.requiredBytes,freeBytes:health.freeBytes});return;}
 const parent=resolve(dir,'verified-backups');mkdirSync(parent,{recursive:true,mode:0o700});
 let target:string|undefined;
 try{
  const exported=await exportMemory(dir);target=join(parent,'snapshot-'+now);renameSync(exported,target);
  const restored=join(target,'restore-check.sqlite');copyFileSync(join(target,'bot.sqlite'),restored);
  const db=new DatabaseSync(restored,{readOnly:true});let events=0;
  try{if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('Integrity failed');const row=db.prepare("SELECT value FROM state WHERE id='fleetPortfolio'").get();if(row)validatePortfolio(JSON.parse(String(row.value)));const desired=db.prepare("SELECT value FROM state WHERE id='fleetDesiredRunning'").get();if(desired?.value!=='false')throw Error('Restore would autostart');events=Number(db.prepare('SELECT count(*) AS n FROM events').get()!.n);}finally{db.close();}
  rmSync(restored);store.put('verifiedBackup',{status:'verified',time:now,events,note:'SQLite snapshot restored to a disposable file; integrity and portfolio schema checked. Worker did not start. Same-volume copy only.'});
  await uploadBackup(store,target,now);
  // Only bounded, application-owned snapshots inside this exact directory are eligible.
  const snapshots=readdirSync(parent,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&/^snapshot-\d+$/.test(e.name)).map(e=>e.name).sort((a,b)=>Number(b.slice(9))-Number(a.slice(9)));
  const keep=storageHealth(dir).verifiedBackupBytes>1_500_000_000?1:2;
  for(const name of snapshots.slice(keep)){const path=resolve(parent,name);if(!path.startsWith(parent+'\\')&&!path.startsWith(parent+'/'))throw Error('Unsafe retention path');rmSync(path,{recursive:true});}
 }catch{store.put('verifiedBackup',{status:'failed',time:now,note:'Snapshot or restore validation failed. Do not assume a usable backup.'});}
}
export async function maintainOperations(store:Store,dir='data',now=Date.now()){
 const usage=storageHealth(dir);store.put('storageHealth',usage);storageTrend(store,usage);
 if(now-(store.get<any>('storageCategories')?.time??0)>3600000)boundEvidence(store,now);
 retainResearch(store,now);
 if(now-(store.get<any>('equityCompaction')?.time??0)>3600000){compactEquity(store,now);compactDecisions(store,now);}
 const drill=store.get<any>('executionDrill');if(!drill||now-drill.time>86400000)store.put('executionDrill',await executionDrill(now));
 const replay=store.get<any>('engineReplay');if(!replay||now-replay.time>=300000)await replayRecordedResponsive(store,now);
 const backup=store.get<any>('verifiedBackup');if(!backup||now-backup.time>=(backup.status==='verified'?86400000:3600000))await verifiedBackup(store,dir,now);
 const current=store.get<any>('verifiedBackup'),remote=store.get<any>('remoteBackup');
 if(deliveryConfig().backup&&current?.status==='verified'&&(!remote||now-remote.time>=3600000&&remote.status!=='verified'||remote.status==='verified'&&remote.time<current.time))await uploadBackup(store,join(resolve(dir,'verified-backups'),'snapshot-'+current.time),now);
 const view=operationalView(store,now),old=store.get<string>('operationAlertKey'),key=view.alerts.map(a=>a.code).sort().join(',');
 if(old!==key){store.event('operations_alert',{alerts:view.alerts,reason:key?'Operational checks need attention':'Operational checks recovered'});store.put('operationAlertKey',key);}
 await sendOperationalAlert(store,view.alerts,now);
 await pingMonitor(store,!view.alerts.some(a=>['worker_stale','protection_stale','ledger_uncertain','engine_replay_mismatch','execution_drill_failed'].includes(a.code)),now);
 store.put('operations',operationalView(store,now));
}
