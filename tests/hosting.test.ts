import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createDashboard} from '../src/dashboard';import {Store} from '../src/storage';
test('persisted start resumes on listening; deliberate stop survives dashboard restart',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'desk-hosting-')),actions:string[]=[];const s=new Store(join(dir,'bot.sqlite'));s.put('fleetDesiredRunning',true);s.close();
 const make=()=>createDashboard({port:0,dir,launch:a=>actions.push(a)});let app=make();
 try{await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));assert.deepEqual(actions,['start']);const origin='http://127.0.0.1:'+(app.server.address() as any).port;
  const post=(path:string,value:unknown,extra:Record<string,string>={})=>fetch(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...extra},body:JSON.stringify(value)});
  const login=await post('/api/login',{key:app.bootstrap}),cookie=login.headers.get('set-cookie')!.split(';')[0];const state=await (await fetch(origin+'/api/state',{headers:{Cookie:cookie}})).json() as any;
  assert.equal((await post('/api/action',{action:'stop'},{Cookie:cookie,'X-Dashboard-Token':state.token})).status,200);
  await new Promise<void>(r=>app.server.close(()=>r()));app=make();await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));assert.deepEqual(actions,['start']);
 }finally{await new Promise<void>(r=>app.server.close(()=>r()));rmSync(dir,{recursive:true,force:true});}
});
