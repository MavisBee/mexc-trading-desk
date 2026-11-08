import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {Store} from './storage';
const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
function key(value:string){if(!/^[A-Za-z0-9+/]{43}=$/.test(value))throw Error('Expected 32-byte base64 backup key');const b=Buffer.from(value,'base64');if(b.length!==32)throw Error('Invalid backup key');return b;}
export function sealBackup(payload:Buffer,secret:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(secret),iv);cipher.setAAD(Buffer.from('MEXC-BACKUP-1'));const bytes=Buffer.concat([cipher.update(payload),cipher.final()]);return Buffer.concat([Buffer.from('MXB1'),iv,cipher.getAuthTag(),bytes]);}
export function openBackup(bytes:Buffer,secret:string){if(bytes.subarray(0,4).toString()!=='MXB1')throw Error('Unknown backup format');const d=createDecipheriv('aes-256-gcm',key(secret),bytes.subarray(4,16));d.setAAD(Buffer.from('MEXC-BACKUP-1'));d.setAuthTag(bytes.subarray(16,32));return Buffer.concat([d.update(bytes.subarray(32)),d.final()]);}
function https(value:string){const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.hash)throw Error('HTTPS endpoint required');return u.toString();}
export function deliveryConfig(env=process.env){return {email:!!(env.ALERT_EMAIL_TO&&env.ALERT_EMAIL_FROM&&env.ALERT_EMAIL_API_KEY),backup:!!(env.BACKUP_REMOTE_URL&&env.BACKUP_ENCRYPTION_KEY),heartbeat:!!env.MONITOR_PING_URL};}
export async function uploadBackup(store:Store,path:string,now=Date.now(),env=process.env,request:typeof fetch=fetch){
 if(!deliveryConfig(env).backup)return;
 try{
  const url=https(env.BACKUP_REMOTE_URL!),files=Object.fromEntries(['bot.sqlite','settings.json','manifest.json'].map(n=>[n,readFileSync(join(path,n)).toString('base64')]));
  const plain=gzipSync(Buffer.from(JSON.stringify({format:1,files})));if(plain.length>32*1024*1024)throw Error('Backup too large');const bytes=sealBackup(plain,env.BACKUP_ENCRYPTION_KEY!);
  const headers:Record<string,string>={'Content-Type':'application/octet-stream'};if(env.BACKUP_REMOTE_TOKEN)headers.Authorization='Bearer '+env.BACKUP_REMOTE_TOKEN;
  const sent=await request(url,{method:'PUT',headers,body:bytes,redirect:'error',signal:AbortSignal.timeout(30000)});if(!sent.ok)throw Error('Upload rejected');await sent.body?.cancel();
  const got=await request(url,{headers,redirect:'error',signal:AbortSignal.timeout(30000)});if(!got.ok||!got.body)throw Error('Readback rejected');
  const chunks:Buffer[]=[];let size=0;for await(const c of got.body as any){size+=c.length;if(size>bytes.length)throw Error('Readback too large');chunks.push(Buffer.from(c));}const downloaded=Buffer.concat(chunks);
  if(digest(downloaded)!==digest(bytes)||!openBackup(downloaded,env.BACKUP_ENCRYPTION_KEY!).equals(plain))throw Error('Readback mismatch');
  // Decompression is bounded; the original snapshot was already restore-tested locally.
  gunzipSync(openBackup(downloaded,env.BACKUP_ENCRYPTION_KEY!),{maxOutputLength:128*1024*1024});
  store.put('remoteBackup',{status:'verified',time:now,bytes:bytes.length,note:'Encrypted upload downloaded and authenticated against the locally restore-tested snapshot.'});
 }catch{store.put('remoteBackup',{status:'failed',time:now,note:'Upload/readback failed. Local snapshot retained; no off-server protection confirmed.'});}
}
export async function sendOperationalAlert(store:Store,alerts:{code:string;message:string}[],now=Date.now(),env=process.env,request:typeof fetch=fetch){
 if(!deliveryConfig(env).email)return;
 const signature=digest(JSON.stringify(alerts)),old=store.get<any>('emailDelivery');if(old?.signature===signature&&old.status==='accepted')return;if(old&&now-old.attempt<300000)return;
 const attempt=now,id=digest(signature+':'+(old?.signature===signature?old.batch:now)),batch=old?.signature===signature?old.batch:now;
 try{
  const response=await request('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.ALERT_EMAIL_API_KEY,'Content-Type':'application/json','Idempotency-Key':id},body:JSON.stringify({from:env.ALERT_EMAIL_FROM,to:[env.ALERT_EMAIL_TO],subject:alerts.length?'Trading desk needs attention':'Trading desk checks recovered',text:alerts.length?alerts.map(a=>a.message).join('\n'):'Operational checks recovered. This does not imply readiness for real trading.'}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Email rejected');const result=await response.json() as any;if(typeof result.id!=='string')throw Error('Missing receipt');
  store.put('emailDelivery',{status:'accepted',signature,attempt,batch,note:'Accepted by email provider; inbox delivery is not confirmed.'});
 }catch{store.put('emailDelivery',{status:'failed',signature,attempt,batch,note:'Email request failed; retry in five minutes.'});}
}
export async function pingMonitor(store:Store,healthy:boolean,now=Date.now(),env=process.env,request:typeof fetch=fetch){
 if(!env.MONITOR_PING_URL||!healthy)return;
 try{const r=await request(https(env.MONITOR_PING_URL),{redirect:'error',signal:AbortSignal.timeout(10000)});await r.body?.cancel();if(!r.ok)throw Error('Rejected');store.put('monitorDelivery',{status:'accepted',time:now});}catch{store.put('monitorDelivery',{status:'failed',time:now});}
}
