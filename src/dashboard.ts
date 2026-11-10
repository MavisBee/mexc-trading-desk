import {exitStudyView} from './research/exit-study';
import {isStorageFull,storageRecoveryServer} from './storage-recovery';
import {forwardEvidence} from './research/forward';
import {capStudyView} from './research/cap-study';
import {maintainOperations,operationalView} from './operations';
import {comparisonView} from './research/comparison';
import {coinResults} from './fleet/coin-results';
import {aiReviewView} from './ai/trade-review';
import 'dotenv/config';
import {createServer, type IncomingMessage} from 'node:http';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawn,type ChildProcess} from 'node:child_process';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {Store} from './storage';
import {loadSettings,saveSettings} from './runtime-settings';
import {liveReadiness} from './readiness';
import {publicView} from './public-view';
import {deskView} from './desk-view';
import {profitCalendar} from './calendar';
import {ticketView} from './scenario-tickets';
import {selectedView} from './selected-tickets';
import {runReplay} from './replay';
import {automaticReplay} from './auto-replay';
import {researchView} from './counterfactual';
import {askDesk} from './ai/desk-chat';
import {connectionView} from './connectivity';
export {validateSettings} from './runtime-settings';

function equal(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
function accessKey(dir:string){mkdirSync(dir,{recursive:true});const file=join(dir,'dashboard-access.key');
  if(!existsSync(file)){try{writeFileSync(file,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}}
  const key=readFileSync(file,'utf8').trim();if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid local dashboard access key');return key;
}
async function body(req:IncomingMessage){
  if(!req.headers['content-type']?.startsWith('application/json'))throw Error('JSON content type required');
  let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>4096)throw Error('Request too large');}
  const value=JSON.parse(raw||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid request body');return value;
}
const commands:Record<string,string[]>={refresh:['dist/doctor-run.js'],tick:['dist/fleet-run.js','--once'],start:['dist/fleet-run.js'],analyze:['dist/analyze-run.js'],demo:['dist/demo-run.js']};
export function createDashboard(options:{port?:number;dir?:string;webDir?:string;publicOrigin?:string;launch?: (action:string)=>void}={}){
  const publicOrigin=options.publicOrigin??process.env.DESK_PUBLIC_ORIGIN;
  if(publicOrigin){const u=new URL(publicOrigin);if(u.protocol!=='https:'||u.origin!==publicOrigin||u.username||u.password)throw Error('Invalid HTTPS public origin');}
  const port=options.port??Number(process.env.PORT??4317),dir=options.dir??'data';
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid port');
  const bootstrap=accessKey(dir),store=new Store(join(dir,'bot.sqlite'));
  const sessions=new Map<string,{csrf:string;expires:number;writes:number[]}>();let attempts:number[]=[];
  let child:ChildProcess|undefined,busy=false,task='',lastResult='',closing=false;
  let replayBusy=false,replayLast=0;
  let replayTimer:ReturnType<typeof setInterval>|undefined;
  const autoReplay=async()=>{if(closing||replayBusy||options.launch)return;replayBusy=true;try{await maintainOperations(store,dir);await automaticReplay(store,loadSettings(dir));}catch{lastResult="Automatic replay failed; inspect research status";}finally{replayBusy=false;if(closing)store.close();}};
  let retry:ReturnType<typeof setTimeout>|undefined;
  let desired=store.get<boolean>('fleetDesiredRunning')??process.env.DESK_AUTOSTART==='true';
  const lastLaunch=new Map<string,number>();
  function launch(action:string){
    if(!Object.hasOwn(commands,action))throw Error('Unknown action');
    if(busy)throw Error('A task is already running');
    if(Date.now()-(lastLaunch.get(action)??0)<5000)throw Error('Wait five seconds before repeating this action');
    lastLaunch.set(action,Date.now());
    if(action==='start'){desired=true;store.put('fleetDesiredRunning',true);if(retry)clearTimeout(retry);}
    if(options.launch){options.launch(action);return;}
    busy=true;task=action;lastResult='';
    try{const proc=spawn(process.execPath,commands[action],{cwd:process.cwd(),env:{...process.env,...loadSettings(dir),BOT_DRY_RUN:'true'},windowsHide:true,stdio:'ignore'});child=proc;
      const finish=(message:string)=>{if(child===proc){busy=false;child=undefined;lastResult=message;
        if(action==='start'&&desired&&!closing){lastResult+=' · automatic restart in 30 seconds';retry=setTimeout(()=>{if(!closing&&desired&&!busy){try{launch('start');}catch{lastResult='Automatic restart failed; inspect local service';}}},30000);}
      }};
      proc.once('error',()=>finish('Task could not start'));
      proc.once('exit',code=>finish(code===0?'Completed':code===null?'Stopped':(store.get<{reason:string}>('fleetFailure')?.reason??'Task failed; check settings or data freshness')));
    }catch{busy=false;child=undefined;throw Error('Task could not start');}
  }
  const server=createServer(async(req,res)=>{
    const address=server.address();const actualPort=typeof address==='object'&&address?address.port:port;
    const origin=publicOrigin??'http://127.0.0.1:'+actualPort;
    const json=(code:number,value:unknown)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(publicView(value)));};
    res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    if(req.url==='/healthz'&&req.method==='GET'){json(200,{ok:true});return;}
    if(req.url==='/readyz'&&req.method==='GET'){const health=operationalView(store);const ready=!health.alerts.some(a=>['worker_stale','protection_stale','ledger_uncertain','engine_replay_mismatch','execution_drill_failed'].includes(a.code));json(ready?200:503,{ok:ready});return;}
    if(publicOrigin)res.setHeader('Strict-Transport-Security','max-age=31536000');
    if(req.headers.host!==new URL(origin).host||req.headers['sec-fetch-site']==='cross-site'){json(403,{error:'Invalid request origin'});return;}
    try{
      if(req.url==='/api/login'&&req.method==='POST'){
        if(req.headers.origin!==origin){json(403,{error:'Invalid origin'});return;}
        attempts=attempts.filter(t=>Date.now()-t<60000);if(attempts.length>=5){json(429,{error:'Too many login attempts. Wait one minute.'});return;}attempts.push(Date.now());
        const input=await body(req);if(typeof input.key!=='string'||!equal(input.key,bootstrap)){json(401,{error:'Invalid local access key'});return;}
        for(const[id,s]of sessions)if(s.expires<Date.now())sessions.delete(id);
        if(sessions.size>=16)sessions.delete(sessions.keys().next().value!);
        const id=randomBytes(32).toString('hex'),csrf=randomBytes(32).toString('hex');sessions.set(id,{csrf,expires:Date.now()+8*3600000,writes:[]});
        res.setHeader('Set-Cookie','desk_session='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'+(publicOrigin?'; Secure':''));json(200,{ok:true});return;
      }
      const id=req.headers.cookie?.match(/(?:^|;\s*)desk_session=([a-f0-9]{64})(?:;|$)/)?.[1]??'';const session=sessions.get(id);
      if(req.url?.startsWith('/api/')){
        if(!session||session.expires<Date.now()){sessions.delete(id);json(401,{error:'Open the desk using Start Trading Desk.cmd to sign in locally.'});return;}
        if(req.url?.split('?')[0]==='/api/state'&&req.method==='GET'){
 const page=new URL(req.url,origin).searchParams.get('page')??'all';const show=(...pages:string[])=>page==='all'||pages.includes(page);
          const desk={...deskView(store,show('activity')?Math.max(0,Math.min(1000000,Number(new URL(req.url,origin).searchParams.get('activityPage'))||0)):0),calendar:show('calendar')?profitCalendar(store):{days:[]},connections:connectionView(store)};const events=desk.events;
          const fleet=store.get('fleetView')??null;const fleetStatus=store.get('fleetStatus')??null;
          json(200,{exitStudy:show('replay')?exitStudyView(store):null,forwardEvidence:show('replay')?forwardEvidence(store):null,capStudy:show('replay')?capStudyView(store):null,operations:operationalView(store),comparison:show('replay')?comparisonView(store):null,spotMarketStream:store.get('spotMarketStream'),bookEvidence:store.get('bookEvidence'),marketStream:store.get('marketStream')??null,learning:store.get('learning')??null,coinResults:coinResults(store),entryRecovery:store.get('entryRecovery')??null,aiTradeReview:aiReviewView(store),automaticReplay:store.get('automaticReplay')??null,deepseekStatus:store.get('deepseekStatus')??null,selectedResearch:show('research','calendar')?selectedView(store):null,tickets:show('research')?ticketView(store):[],replayBusy,replay:show('replay')?(store.get('latestReplay')??null):null,protectiveMonitor:store.get('protectiveMonitor')??null,research:show('research')?researchView(store):null,chat:store.get('deskChat')??[],token:session.csrf,busy,task,lastResult,desk,fleet,fleetStatus,readiness:liveReadiness(store.get('latestDiagnostic'),Date.now(),store),funding:{status:'blocked',message:'No real transfer recommended. Fleet wallet moves are simulated only; real available funds are not reconciled.'},settings:loadSettings(dir),diagnostic:store.get('latestDiagnostic')??null,evidence:store.get('latestEvidence')??null,paper:store.get('paper')??null,daily:store.get('paperDaily')??null,demo:store.get('lastDemoReport')??null,events});return;
        }
        if(req.method!=='POST'){json(405,{error:'Method not allowed'});return;}
        if(req.headers.origin!==origin||typeof req.headers['x-dashboard-token']!=='string'||!equal(req.headers['x-dashboard-token'],session.csrf)){json(403,{error:'Invalid session request'});return;}
        session.writes=session.writes.filter(t=>Date.now()-t<60000);if(session.writes.length>=30){json(429,{error:'Too many requests'});return;}session.writes.push(Date.now());
        const input=await body(req);
        if(req.url==='/api/replay'){if(replayBusy||Date.now()-replayLast<60000)throw Error('Wait one minute between replay requests');replayBusy=true;replayLast=Date.now();try{json(200,{report:await runReplay(store,input)});}finally{replayBusy=false;}return;}
        if(req.url==='/api/chat'){const reply=await askDesk(store,input.question,busy&&task==='start');json(200,{reply});return;}
        if(req.url==='/api/settings'){if(busy)throw Error('Stop the paper bot before saving settings');const saved=saveSettings(input,dir);store.event('settings_updated',saved);}
        else if(req.url==='/api/action'){
          if(Object.keys(input).length!==1||typeof input.action!=='string')throw Error('Invalid action');
          if(input.action==='live'){json(409,{error:'Live trading is not implemented safely yet.',readiness:liveReadiness(store.get('latestDiagnostic'),Date.now(),store)});return;}
          if(input.action==='stop'){desired=false;store.put('fleetDesiredRunning',false);if(retry)clearTimeout(retry);child?.kill();}else launch(input.action);
        }else{json(404,{error:'Not found'});return;}
        json(200,{ok:true});return;
      }
      const paths:Record<string,[string,string]>={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};
      if(req.method!=='GET'||!Object.hasOwn(paths,req.url??'')){json(404,{error:'Not found'});return;}
      const file=paths[req.url!];res.writeHead(200,{'Content-Type':file[1]});res.end(readFileSync(resolve(options.webDir??'web',file[0])));
    }catch(e){if(!res.headersSent)json(400,{error:e instanceof Error&&/^(Replay|Chat unavailable|Invalid|Unknown|Stop|Set DEEPSEEK|Set both|Paper position|Poll interval|Allocation|Wait|A task|JSON content|Request too|Task could)/.test(e.message)?e.message:'Request could not be completed'});else res.end();}
  });
  server.requestTimeout=10000;server.headersTimeout=10000;
  server.once('listening',()=>{void autoReplay();replayTimer=setInterval(()=>{void autoReplay();},60000);if(desired){try{launch('start');}catch{lastResult='Automatic startup failed; inspect local service';}}});
  server.on('close',()=>{closing=true;if(replayTimer)clearInterval(replayTimer);if(retry)clearTimeout(retry);child?.kill();sessions.clear();if(!replayBusy)store.close();});
  return {server,port,bootstrap,dir,publicOrigin};
}
export function startDashboard(){let app:ReturnType<typeof createDashboard>;try{app=createDashboard();}catch(error){if(!isStorageFull(error))throw error;console.error('Storage full: scanners stopped; recovery console available.');return storageRecoveryServer(Number(process.env.PORT??4317),process.env.DESK_PUBLIC_ORIGIN?'0.0.0.0':'127.0.0.1');}
  app.server.once('error',(error:NodeJS.ErrnoException)=>{
    if(error.code==='EADDRINUSE'&&process.argv.includes('--open')){
      console.log('The desk is already running. Opening its local sign-in shortcut.');
      spawn('explorer.exe',[resolve(app.dir,'Open Trading Desk.url')],{windowsHide:true,stdio:'ignore'}).on('error',()=>console.error('Open data/Open Trading Desk.url manually.'));
      app.server.emit('close');
    }else{console.error('Dashboard could not start: local port unavailable.');app.server.emit('close');process.exitCode=1;}
  });
  const stop=()=>{app.server.close();app.server.closeAllConnections();};process.once('SIGINT',stop);process.once('SIGTERM',stop);
  app.server.listen(app.port,app.publicOrigin?'0.0.0.0':'127.0.0.1',()=>{
    if(app.publicOrigin){console.log('Trading desk: '+app.publicOrigin+' — sign in with data/dashboard-access.key.');return;}
    const url='http://127.0.0.1:'+app.port+'/#access='+app.bootstrap;
    // A local shortcut carries the bootstrap key in its fragment (never sent in an HTTP URL).
    writeFileSync(join(app.dir,'Open Trading Desk.url'),'[InternetShortcut]\r\nURL='+url+'\r\n',{mode:0o600});
    console.log('Trading desk: http://127.0.0.1:'+app.port+' — open data/Open Trading Desk.url to authenticate.');
    if(process.argv.includes('--open'))spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'}).on('error',()=>console.error('Open data/Open Trading Desk.url manually.'));
  });return app.server;
}
if(require.main===module)startDashboard();
