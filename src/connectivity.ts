import {Store} from './storage';
export type Source='mexc'|'dexscreener';
export interface ConnectionState {lastChecked:number;lastSuccess:number|null;since:number|null;failures:Record<string,number>;}
export function recordConnection(store:Store,source:Source,endpoint:string,ok:boolean,now=Date.now()){
 const key='connection:'+source;const state=store.get<ConnectionState>(key)??{lastChecked:now,lastSuccess:null,since:null,failures:{}};
 const hadFailure=Object.keys(state.failures).length>0;state.lastChecked=now;
 if(ok){state.lastSuccess=now;delete state.failures[endpoint];}
 else{state.failures[endpoint]??=now;state.since??=now;}
 const hasFailure=Object.keys(state.failures).length>0;
 store.transaction(()=>{
  if(!hadFailure&&hasFailure)store.event('connection_lost',{source,reason:'A public data request failed. This does not identify whether the cause was phone signal, network, exchange or rate limiting.',detectedAt:now});
  if(hadFailure&&!hasFailure){store.event('connection_restored',{source,reason:'Previously failed endpoints have responded again. Trading still requires fresh market and portfolio checks.',detectedAt:now,durationMs:now-state.since!});state.since=null;}
  store.put(key,state);
 });
}
export function connectionView(store:Store,now=Date.now()){
 return ['mexc','dexscreener'].map(source=>{const state=store.get<ConnectionState>('connection:'+source);return {source,...state,status:!state?'not observed':now-state.lastChecked>120000?'not recently checked':Object.keys(state.failures).length?'data degraded':'responding'};});
}
