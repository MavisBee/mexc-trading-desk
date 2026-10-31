import 'dotenv/config';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawn, type ChildProcess} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {Store} from './storage';
const port=4317,origin='http://127.0.0.1:'+port,token=randomBytes(32).toString('hex');
const store=new Store();let child:ChildProcess|undefined;let task='',lastResult='',busy=false;
const permitted=['BOT_POLL_INTERVAL_MS','RISK_MAX_POSITION_USDT','RISK_RISK_PERCENT','DEX_CHAIN_ID','DEX_TOKEN_ADDRESS'];
export function validateSettings(data:Record<string,unknown>){
 if(!data||typeof data!=='object'||Object.keys(data).some(k=>!permitted.includes(k)))throw Error('Unknown setting');
 const out:Record<string,string>={};for(const [k,v]of Object.entries(data)){
 const s=String(v).trim();if(s.length>180||/[\r\n#]/.test(s))throw Error('Invalid setting');
 if(k==='BOT_POLL_INTERVAL_MS'&&(!Number.isInteger(Number(s))||Number(s)<5000||Number(s)>300000))throw Error('Poll interval must be 5000–300000 ms');
 if(k==='RISK_MAX_POSITION_USDT'&&(!Number.isFinite(Number(s))||Number(s)<=0||Number(s)>5))throw Error('Paper position cap must be above 0 and at most 5 USDT');
 if(k==='RISK_RISK_PERCENT'&&(!Number.isFinite(Number(s))||Number(s)<0.1||Number(s)>100))throw Error('Allocation must be 0.1–100 percent');
 if(k.startsWith('DEX_')&&s&&!/^[a-zA-Z0-9_-]+$/.test(s))throw Error('Invalid DEX identity');out[k]=s;
 }return out;
}
function settings(){const env=readFileSync('.env','utf8');const values:Record<string,string>={};for(const k of permitted)values[k]=env.match(new RegExp('^'+k+'=(.*)$','m'))?.[1]?.trim()??'';return values;}
function launch(action:string){if(busy)throw Error('A task is already running');
 const commands:Record<string,string[]>={refresh:['dist/doctor-run.js'],tick:['dist/bot-run.js','--once'],start:['dist/bot-run.js'],analyze:['dist/analyze-run.js']};
 if(!commands[action])throw Error('Unknown action');busy=true;task=action;lastResult='';
 child=spawn(process.execPath,commands[action],{cwd:process.cwd(),env:{...process.env,BOT_DRY_RUN:'true'},windowsHide:true,stdio:'ignore'});
 child.once('error',()=>{busy=false;child=undefined;lastResult='Task could not start';});
 child.once('exit',code=>{busy=false;child=undefined;lastResult=code===0?'Completed':code===null?'Stopped':'Task failed; check connection settings or data freshness';});
}
function snapshot(){const events=store.db.prepare('SELECT time,kind,payload FROM events ORDER BY id DESC LIMIT 80').all().map(r=>({time:r.time,kind:r.kind,payload:JSON.parse(String(r.payload))}));
 return {token,busy,task,lastResult,settings:settings(),diagnostic:store.get('latestDiagnostic')??null,evidence:store.get('latestEvidence')??null,paper:store.get('paper')??null,daily:store.get('paperDaily')??null,events};}
export function startDashboard(){const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 const json=(code:number,value:unknown)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
 if(req.headers.host!=='127.0.0.1:'+port){json(403,{error:'Use the local dashboard address'});return;}
 if(req.method==='GET'&&req.url==='/api/state'){json(200,snapshot());return;}
 if(req.method==='POST'&&req.url?.startsWith('/api/')){
 if(req.headers.origin!==origin||req.headers['x-dashboard-token']!==token){json(403,{error:'Invalid session'});return;}
 try{let raw='';for await(const part of req){raw+=part;if(raw.length>4096)throw Error('Request too large');}const data=JSON.parse(raw||'{}');
 if(req.url==='/api/settings'){if(busy)throw Error('Stop the paper bot before saving settings');const updates=validateSettings(data);const merged={...settings(),...updates};if(Boolean(merged.DEX_CHAIN_ID)!==Boolean(merged.DEX_TOKEN_ADDRESS))throw Error('Set both DEX fields, or leave both blank');
 let env=readFileSync('.env','utf8');for(const[k,v]of Object.entries(updates)){const pattern=new RegExp('^'+k+'=.*$','m');env=pattern.test(env)?env.replace(pattern,k+'='+v):env+'\n'+k+'='+v;}
 writeFileSync('.env.tmp',env);renameSync('.env.tmp','.env');for(const[k,v]of Object.entries(updates))process.env[k]=v;store.event('settings_updated',updates);
 }else if(req.url==='/api/action'){if(data.action==='stop'){child?.kill();}else launch(data.action);}else{json(404,{error:'Not found'});return;}json(200,{ok:true});
 }catch(e){json(400,{error:e instanceof Error?e.message:'Request failed'});}return;}
 const paths:Record<string,[string,string]>={'/':['web/index.html','text/html'],'/app.js':['web/app.js','text/javascript'],'/style.css':['web/style.css','text/css']};
 const file=paths[req.url||''];if(req.method!=='GET'||!file){json(404,{error:'Not found'});return;}res.writeHead(200,{'Content-Type':file[1]});res.end(readFileSync(resolve(file[0])));
 });server.on('close',()=>{child?.kill();store.close();});
 process.once('SIGINT',()=>{child?.kill();server.close();});
 process.once('SIGTERM',()=>{child?.kill();server.close();});
 server.listen(port,'127.0.0.1',()=>console.log('Trading desk: '+origin));return server;}
if(require.main===module)startDashboard();
