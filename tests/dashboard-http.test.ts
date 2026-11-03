import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDashboard} from '../src/dashboard';
import {request} from 'node:http';
test('HTTPS hosting requires exact host and origin, secure cookies and private state',async()=>{
 assert.throws(()=>createDashboard({publicOrigin:'http://desk.example'}));
 assert.throws(()=>createDashboard({publicOrigin:'https://desk.example/path'}));
 const dir=mkdtempSync(join(tmpdir(),'mexc-cloud-test-')),app=createDashboard({port:0,dir,publicOrigin:'https://desk.example',launch:()=>{}});
 await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+(app.server.address() as {port:number}).port;
 const call=(path:string,host='desk.example',origin='https://desk.example',body?:unknown)=>new Promise<{status:number;cookie?:string[]}>((resolve,reject)=>{
 const req=request(url+path,{method:body?'POST':'GET',headers:{Host:host,Origin:origin,'Content-Type':'application/json'}},res=>{res.resume();resolve({status:res.statusCode!,cookie:res.headers['set-cookie']});});req.on('error',reject);req.end(body?JSON.stringify(body):undefined);});
 try{assert.equal((await call('/healthz','healthcheck.railway.app')).status,200);assert.equal((await call('/api/state')).status,401);assert.equal((await call('/','evil.example')).status,403);
 assert.equal((await call('/api/login','desk.example','https://evil.example',{key:app.bootstrap})).status,403);
 const login=await call('/api/login','desk.example','https://desk.example',{key:app.bootstrap});assert.equal(login.status,200);assert.match(login.cookie![0],/; Secure/);
 }finally{app.server.closeAllConnections();await new Promise<void>(resolve=>app.server.close(()=>resolve()));rmSync(dir,{recursive:true,force:true});}
});

test('dashboard authentication, CSRF, settings isolation, request limits and action allowlist',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'mexc-http-test-'));const actions:string[]=[];
  const app=createDashboard({port:0,dir,launch:a=>actions.push(a)});
  await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const port=(app.server.address() as {port:number}).port,origin='http://127.0.0.1:'+port;
  const post=(path:string,data:unknown,headers:Record<string,string>={})=>fetch(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
  try{
    assert.equal((await fetch(origin+'/api/state')).status,401);
    assert.equal((await fetch(origin+'/.env')).status,404);
    assert.equal((await fetch(origin+'/data/dashboard-access.key')).status,404);
    const spoofStatus=await new Promise<number|undefined>((resolve,reject)=>{const req=request(origin+'/api/state',{headers:{Host:'attacker.example'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);req.end();});
    assert.equal(spoofStatus,403);
    assert.equal((await post('/api/login',{key:app.bootstrap},{Origin:'https://attacker.example'})).status,403);
    assert.equal((await post('/api/login',{key:'wrong'})).status,401);
    const login=await post('/api/login',{key:app.bootstrap});assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie')!;assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);
    const auth={Cookie:cookie.split(';')[0]};const response=await fetch(origin+'/api/state',{headers:auth});const state=await response.json() as {token:string};
    assert.equal(response.status,200);assert.ok(!JSON.stringify(state).includes(app.bootstrap));
    assert.equal((await post('/api/settings',{},auth)).status,403);
    const headers={...auth,'X-Dashboard-Token':state.token};
    assert.equal((await post('/api/action',{action:'live'},headers)).status,409);
    assert.equal((await post('/api/settings',{BOT_DRY_RUN:'false'},headers)).status,400);
    assert.equal((await post('/api/settings',{MEXC_API_KEY:'must-not-be-saved'},headers)).status,400);
    assert.equal((await post('/api/settings',{RISK_MAX_POSITION_USDT:'2.5'},headers)).status,200);
    assert.equal(JSON.parse(readFileSync(join(dir,'settings.json'),'utf8')).RISK_MAX_POSITION_USDT,'2.5');assert.equal(existsSync(join(dir,'.env')),false);
    assert.equal((await post('/api/settings',{RISK_MAX_POSITION_USDT:'1000001'},headers)).status,400);
    assert.equal((await post('/api/action',{action:'toString'},headers)).status,400);
    assert.equal((await post('/api/action',{action:'withdraw'},headers)).status,400);
    assert.equal((await post('/api/action',{action:'demo'},headers)).status,200);assert.deepEqual(actions,['demo']);
    assert.equal((await post('/api/action',{action:'x'.repeat(5000)},headers)).status,400);
    assert.equal((await fetch(origin+'/api/state',{headers:auth})).status,200);
  } finally {app.server.closeAllConnections();await new Promise<void>(resolve=>app.server.close(()=>resolve()));rmSync(dir,{recursive:true,force:true});}
});
