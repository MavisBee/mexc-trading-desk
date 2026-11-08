import {parseKlines} from '../api/market';
import type {Market,Observation} from './types';
export const nativeAssets=new Set(['BTC','ETH','XRP','DOGE','LTC','ADA','AVAX','DOT','BCH']);
const fixed=new Set(['/api/v3/exchangeInfo','/api/v3/ticker/24hr','/api/v3/depth','/api/v3/klines','/api/v1/contract/detail','/api/v1/contract/ticker','/api/v1/contract/funding_rate/history']);
export class PublicData {
 constructor(private request:typeof fetch=fetch,private report?:(source:'mexc'|'dexscreener',endpoint:string,ok:boolean)=>void){}
 async mexc(path:string,params:Record<string,string>={}){
  if(!fixed.has(path)&&!/^\/api\/v1\/contract\/(depth|kline|kline\/fair_price|fair_price|funding_rate)\/[A-Z0-9]+_USDT$/.test(path))throw Error('Public endpoint not allowed');
  const url=new URL(path,'https://api.mexc.com');url.search=new URLSearchParams(params).toString();
  let data:any;const key=path+(params.symbol?':'+params.symbol:'');
  try{const r=await this.request(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Market service HTTP '+r.status);
   data=await r.json() as any;if(path.startsWith('/api/v1/')){if(data.success!==true)throw Error('Invalid futures response');data=data.data;}
  }catch(e){this.report?.('mexc',key,false);throw e;}
  this.report?.('mexc',key,true);return data;
 }
 async dex(path:string){
  if(path!=='/token-profiles/latest/v1'&&!/^\/token-pairs\/v1\/solana\/[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(path)&&!/^\/token-pairs\/v1\/(ethereum|bsc|base)\/0x[a-fA-F0-9]{40}$/.test(path))throw Error('DEX endpoint not allowed');
  let data:any;try{const r=await this.request('https://api.dexscreener.com'+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('DEX service HTTP '+r.status);data=await r.json();if(!Array.isArray(data))throw Error('Invalid DEX data');}catch(e){this.report?.('dexscreener',path,false);throw e;}this.report?.('dexscreener',path,true);return data;
 }
}
const number=(value:unknown)=>{if(value===null||value===undefined||value===''||!Number.isFinite(Number(value)))throw Error('Missing numeric exchange rule');return Number(value);};
export function spotMarket(s:any):Market {
 if(s.quoteAsset!=='USDT'||String(s.status)!=='1'||s.isSpotTradingAllowed!==true||Number(s.tradeSideType)!==1||!s.orderTypes?.includes('MARKET')||!/^\w+USDT$/.test(s.symbol))throw Error('Spot market not API-tradable');
 const precision=number(s.baseAssetPrecision),step=10**-precision,minQty=number(s.baseSizePrecision),minNotional=number(s.quoteAmountPrecisionMarket),maxQuote=number(s.maxQuoteAmountMarket),fee=number(s.takerCommission);
 if(!Number.isInteger(precision)||precision<0||precision>12||step<=0||minQty<=0||minNotional<=0||maxQuote<minNotional||fee<0||fee>.02)throw Error('Invalid spot limits');
 return {id:'spot:'+s.symbol,symbol:s.symbol,base:s.baseAsset,venue:'spot',step,minQty,maxQty:Number.MAX_SAFE_INTEGER,minNotional,maxNotional:maxQuote,fee,contractSize:1,address:typeof s.contractAddress==='string'?s.contractAddress:undefined};
}
export function futuresMarket(s:any):Market {
 if(s.quoteCoin!=='USDT'||s.settleCoin!=='USDT'||s.state!==0||s.apiAllowed!==true||number(s.minLeverage)>1||s.futureType!==1||!/^\w+_USDT$/.test(s.symbol))throw Error('Futures market not API-tradable at 1x');
 const size=number(s.contractSize),step=number(s.volUnit)*size,minQty=number(s.minVol)*size,maxQty=number(s.maxVol)*size,fee=number(s.takerFeeRate);
 if(size<=0||step<=0||minQty<=0||maxQty<minQty||fee<0||fee>.02)throw Error('Invalid futures limits');
 return {id:'futures:'+s.symbol,symbol:s.symbol,base:s.baseCoin,venue:'futures',step,minQty,maxQty,minNotional:0,fee,contractSize:size,maxLeverage:Number.isInteger(Number(s.maxLeverage))&&Number(s.maxLeverage)>=1?Math.min(5,Number(s.maxLeverage)):1,riskTiers:Array.isArray(s.riskLimitCustom)?s.riskLimitCustom.map((t:any)=>({maxQty:Number(t.maxVol)*size,mmr:Number(t.mmr),maxLeverage:Number(t.maxLeverage)})).filter((t:any)=>Number.isFinite(t.maxQty)&&t.maxQty>0&&Number.isFinite(t.mmr)&&t.mmr>=0&&t.mmr<1&&Number.isInteger(t.maxLeverage)&&t.maxLeverage>=1).sort((a:any,b:any)=>a.maxQty-b.maxQty):undefined,maintenanceMarginRate:Number.isFinite(Number(s.maintenanceMarginRate))&&Number(s.maintenanceMarginRate)>=0&&Number(s.maintenanceMarginRate)<.1?Number(s.maintenanceMarginRate):undefined};
}
export function spotCloses(rows:any,now:number){
 if(!Array.isArray(rows))throw Error('Invalid spot candles');
 const closed=rows.filter((r:any)=>Array.isArray(r)&&number(r[0])+900000<=now);
 if(closed.length<21)throw Error('Insufficient closed candles');
 for(let i=0;i<closed.length;i++){const r=closed[i];const [o,h,l,c]=r.slice(1,5).map(number);if(Math.min(o,h,l,c)<=0||h<Math.max(o,c)||l>Math.min(o,c)||h<l||i>0&&number(r[0])-number(closed[i-1][0])!==900000)throw Error('Invalid or discontinuous candles');}
 const candle=number(closed.at(-1)[0]);if(now-candle>1800000)throw Error('Stale candles');return {closes:closed.map((r:any)=>number(r[4])),candle};
}
export function bookLevels(data:any,factor:number,descending:boolean):[number,number][]{
 if(!Array.isArray(data)||!data.length)throw Error('Missing book depth');const levels=data.map((r:any)=>[number(r[0]),number(r[1])*factor] as [number,number]);
 if(levels.some(([p,q],i)=>p<=0||q<=0||i>0&&(descending?p>=levels[i-1][0]:p<=levels[i-1][0])))throw Error('Invalid order book');return levels;
}
export async function observe(client:PublicData,m:Market,volume24=0):Promise<Observation>{
 const start=Date.now();let book:any,bars:any,funding:any,mark:any;
 if(m.venue==='spot'){
  [book,bars]=await Promise.all([client.mexc('/api/v3/depth',{symbol:m.symbol,limit:'20'}),client.mexc('/api/v3/klines',{symbol:m.symbol,interval:'15m',limit:'60'})]);
  bars=spotCloses(bars,Date.now());
 }else{
  [book,bars,funding,mark]=await Promise.all([client.mexc('/api/v1/contract/depth/'+m.symbol,{limit:'20'}),client.mexc('/api/v1/contract/kline/'+m.symbol,{interval:'Min15',start:String(Math.floor(start/1000)-900*62),end:String(Math.floor(start/1000))}),client.mexc('/api/v1/contract/funding_rate/'+m.symbol),client.mexc('/api/v1/contract/fair_price/'+m.symbol).catch(()=>undefined)]);
  if(Math.abs(Date.now()-number(book.timestamp))>60000)throw Error('Stale futures book');
  const parsed=parseKlines(bars);if(parsed.length<21||Date.now()/1000-parsed.at(-1)!.time>1800||parsed.slice(-21).some((b,i,a)=>i>0&&b.time-a[i-1].time!==900))throw Error('Stale or discontinuous futures candles');
  bars={closes:parsed.map(b=>b.close),candle:parsed.at(-1)!.time*1000};
  if(funding.symbol!==m.symbol||Math.abs(Date.now()-number(funding.timestamp))>60000||number(funding.nextSettleTime)<=Date.now()||Math.abs(number(funding.fundingRate))>.1||number(funding.collectCycle)<=0)throw Error('Invalid funding schedule');
 }
 if(Date.now()-start>30000)throw Error('Observation took too long');
 const bids=bookLevels(book.bids,m.contractSize,true),asks=bookLevels(book.asks,m.contractSize,false);if(bids[0][0]>=asks[0][0])throw Error('Crossed order book');
 const markValid=mark?.symbol===m.symbol&&Number.isFinite(Number(mark.fairPrice))&&Number(mark.fairPrice)>0&&Number.isFinite(Number(mark.timestamp))&&Math.abs(Date.now()-Number(mark.timestamp))<=30000;
 return {market:m,time:start,fairPrice:markValid?Number(mark.fairPrice):undefined,markTime:markValid?Number(mark.timestamp):undefined,source:'REST',price:(bids[0][0]+asks[0][0])/2,bids,asks,...bars,volume24,funding:funding?{rate:number(funding.fundingRate),next:number(funding.nextSettleTime),cycle:number(funding.collectCycle)*3600000}:undefined};
}

