import {Store} from './storage';
import {runReplay} from './replay';
export async function automaticReplay(store:Store,settings:Record<string,string>,run=runReplay,now=Date.now()){
 if(store.get<any>('storageHealth')?.researchPaused)return;
 const previous=store.get<any>('automaticReplay');
 if(previous&&now-previous.attempt<(previous.status==='failed'?300000:3600000))return;
 const fleet=store.get<any>('fleetView'),index=previous?.next??0,venue=index%2?'futures':'spot';
 const candidates=(fleet?.candidates??[]).filter((c:any)=>c.observation?.market?.venue===venue);const candidate=candidates.length?candidates[Math.floor(index/2)%candidates.length]:undefined;
 const symbol=candidate?.observation?.market?.symbol??(venue==='spot'?'BTCUSDT':'BTC_USDT');
 const seed=Number.isFinite(fleet?.equity)&&fleet.equity>=1?Math.min(fleet.equity,100000):5;
 const input={venue,symbol,seed,allocation:settings.RISK_SIZING_MODE==='adaptive'?80:Number(settings.RISK_RISK_PERCENT),interval:index%4<2?300000:900000};
 store.put('automaticReplay',{attempt:now,status:'running',input,next:index});
 try{const report=await run(store,input);store.put('automaticReplay',{attempt:now,completed:Date.now(),status:'completed',input,next:index+1,reportId:report.id,assessment:report.assessment});}
 catch{store.put('automaticReplay',{attempt:now,status:'failed',input,next:index,error:'Replay could not validate market data or exchange rules; retries after five minutes.'});}
}
