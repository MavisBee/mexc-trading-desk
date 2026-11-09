import {futuresSignature,spotSignature} from '../api/read-only';
import type {Intent,Receipt,ExecutionPort,LedgerRecord} from './coordinator';
import {decimal,format} from './decimal';
/** Preserve decimal amounts and 64-bit IDs; never let JSON.parse round numeric tokens. */
export function parseExchange(text:string){if(text.length>4_000_000)throw Error('Exchange response too large');return JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,(all,quoted,number)=>quoted??JSON.stringify(number)));}
const id=(v:unknown)=>{if(typeof v!=='string'||!v||v.length>100)throw Error('Invalid exchange identity');return v;};
const time=(v:unknown)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<=0)throw Error('Invalid exchange timestamp');return n;};
export function normalizeOrder(data:any,intent:Intent,clientId:string):Receipt{
 const spot=intent.venue==='spot';const states:Record<string,Receipt['state']>=spot?{NEW:'open',PARTIALLY_FILLED:'partial',FILLED:'filled',CANCELED:'cancelled',PARTIALLY_CANCELED:'cancelled',REJECTED:'rejected',EXPIRED:'cancelled'}:{'1':'open','2':'open','3':'filled','4':'cancelled','5':'rejected'};
 let state=states[spot?data.status:String(data.state)];if(!state)throw Error('Unknown exchange order status');
 const filled=spot?data.executedQty:data.dealVol,quantity=spot?(data.Qty??data.origQty):data.vol;
 if(decimal(filled)>0n&&decimal(filled)<decimal(quantity)&&state==='open')state='partial';
 if(id(spot?data.clientOrderId:data.externalOid)!==clientId||data.symbol!==intent.symbol)throw Error('Exchange order identity mismatch');
 return {clientId,orderId:id(data.orderId),symbol:data.symbol,state,filled,quantity,time:Date.now(),exchangeTime:time(data.updateTime)};
}
export function spotTradeRecords(data:any,base:string,quote='USDT'):LedgerRecord[]{
 if(data.symbol!==base+quote||typeof data.isBuyer!=='boolean'||decimal(data.qty)<=0n||decimal(data.quoteQty)<=0n||decimal(data.commission)<0n)throw Error('Invalid spot fill');
 const common={venue:'spot' as const,id:id(data.id),orderId:id(data.orderId),time:time(data.time)},direction=data.isBuyer?1n:-1n;
 return [{...common,kind:'trade',asset:base,amount:format(decimal(data.qty)*direction)},{...common,kind:'trade',asset:quote,amount:format(-decimal(data.quoteQty)*direction)},{...common,kind:'fee',asset:id(data.commissionAsset),amount:format(-decimal(data.commission))}];
}
/** Only exact allowlisted GET reads are available. No withdrawal/transfer endpoints. */
export class MexcEvidencePort implements ExecutionPort {
 readonly mode='live' as const;
 constructor(private key=process.env.MEXC_API_KEY??'',private secret=process.env.MEXC_API_SECRET??'',private request:typeof fetch=fetch){}
 async read(venue:'spot'|'futures',path:string,params:Record<string,string>={}){
  const allowed=venue==='spot'?['/api/v3/order','/api/v3/myTrades','/api/v3/openOrders','/api/v3/account'].includes(path):/^\/api\/v1\/private\/order\/(external\/[A-Z0-9]+_USDT\/[A-Za-z0-9_-]+|deal_details\/[0-9]+)$/.test(path)||['/api/v1/private/account/assets','/api/v1/private/position/open_positions','/api/v1/private/account/risk_limit','/api/v1/private/stoporder/list/orders'].includes(path);
  if(!allowed)throw Error('Private read endpoint not permitted');if(!this.key||!this.secret)throw Error('Missing exchange credentials');
  try{
  const clock=await this.request('https://api.mexc.com/api/v3/time',{redirect:'error',signal:AbortSignal.timeout(10000)});if(!clock.ok)throw Error('Exchange clock unavailable');const stamp=String(time(parseExchange(await clock.text()).serverTime));
  const q=new URLSearchParams(Object.entries(params).sort(([a],[b])=>a.localeCompare(b)));const headers:Record<string,string>={};
  if(venue==='spot'){q.set('recvWindow','5000');q.set('timestamp',stamp);const signature=spotSignature(this.secret,q.toString());q.set('signature',signature);headers['X-MEXC-APIKEY']=this.key;}else{headers.ApiKey=this.key;headers['Request-Time']=stamp;headers['Recv-Window']='5000';headers.Signature=futuresSignature(this.secret,this.key,stamp,q.toString());}
  const response=await this.request('https://api.mexc.com'+path+(q.size?'?'+q:''),{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(15000)});
  const data=parseExchange(await response.text());if(!response.ok||data.success===false||data.code!==undefined&&!['0','200'].includes(String(data.code)))throw Error('Exchange read failed; no conclusive record');return venue==='spot'?data:data.data;
  }catch{throw Error('Exchange read failed; no conclusive record');}
 }
 async lookup(intent:Intent,clientId:string){if(!/^[A-Za-z0-9_-]{1,64}$/.test(clientId)||!/^[A-Z0-9]+_?USDT$/.test(intent.symbol))throw Error('Invalid lookup');const data=await this.read(intent.venue,intent.venue==='spot'?'/api/v3/order':`/api/v1/private/order/external/${intent.symbol}/${clientId}`,intent.venue==='spot'?{symbol:intent.symbol,origClientOrderId:clientId}:{});return normalizeOrder(data,intent,clientId);}
 async submit(_intent:Intent,_clientId:string):Promise<Receipt>{throw Error('Live submission disabled: account acceptance and exchange protection not verified');}
 async cancel(_intent:Intent,_clientId:string):Promise<void>{throw Error('Live cancellation disabled: account acceptance not verified');}
}
