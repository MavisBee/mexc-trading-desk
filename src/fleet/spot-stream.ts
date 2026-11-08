import {parse} from 'protobufjs';
import {bookLevels} from './data';
import type {Observation} from './types';
// Wire-compatible subset of mexcdevelop/websocket-proto, retrieved 2026-11-08.
// Unknown wrapper fields are skipped; incremental depth is never accepted here.
export const spotMessage=parse(`syntax="proto3";
message Item { string price=1; string quantity=2; }
message Depth { repeated Item asks=1; repeated Item bids=2; string eventType=3; string version=4; int64 lastOrderCreateTime=5; }
message Wrapper { string channel=1; string symbol=3; int64 sendTime=6; Depth publicLimitDepths=303; }
`).root.lookupType('Wrapper');
export function decodeSpot(bytes:Uint8Array,now=Date.now()){
 if(bytes.length>200000)return null;
 try{
  const m=spotMessage.toObject(spotMessage.decode(bytes),{longs:String}),d=m.publicLimitDepths,time=Number(m.sendTime);
  if(!/^[A-Z0-9]+USDT$/.test(m.symbol)||m.channel!==`spot@public.limit.depth.v3.api.pb@${m.symbol}@20`||!Number.isSafeInteger(time)||time>now||now-time>5000||!/^\d{1,30}$/.test(d?.version))return null;
  if(!Array.isArray(d.bids)||!Array.isArray(d.asks)||d.bids.length>20||d.asks.length>20)return null;
  const bids=bookLevels(d.bids.map((x:any)=>[Number(x.price),Number(x.quantity)]),1,true),asks=bookLevels(d.asks.map((x:any)=>[Number(x.price),Number(x.quantity)]),1,false);
  if(bids[0][0]>=asks[0][0])return null;
  return {symbol:String(m.symbol),time,bids,asks,version:BigInt(d.version)};
 }catch{return null;}
}
export class SpotStream {
 private ws?:WebSocket;private targets=new Set<string>();private books=new Map<string,NonNullable<ReturnType<typeof decodeSpot>>>();private next=0;private last=0;private stopped=false;
 private timer:ReturnType<typeof setInterval>;
 constructor(private report:(value:unknown)=>void,private connect=(url:string)=>new WebSocket(url)){this.timer=setInterval(()=>this.tick(),10000);this.timer.unref();}
 watch(observations:Observation[]){const next=new Set(observations.filter(o=>o.market.venue==='spot').slice(0,6).map(o=>o.market.symbol));const changed=[...next].sort().join(',')!==[...this.targets].sort().join(',');this.targets=next;if(changed){this.disconnect();this.next=0;}this.tick();}
 private disconnect(){const old=this.ws;this.ws=undefined;this.books.clear();old?.close();}
 private tick(){if(this.stopped)return;const now=Date.now();if(this.ws&&now-this.last>30000)this.disconnect();
  if(!this.ws&&this.targets.size&&now>=this.next){this.next=now+30000;try{const ws=this.connect('wss://wbs-api.mexc.com/ws');this.ws=ws;ws.binaryType='arraybuffer';this.last=now;
   ws.onopen=()=>{if(this.ws!==ws)return;try{ws.send(JSON.stringify({method:'SUBSCRIPTION',params:[...this.targets].map(s=>`spot@public.limit.depth.v3.api.pb@${s}@20`)}));}catch{this.disconnect();}};
   ws.onmessage=e=>{if(this.ws!==ws)return;if(typeof e.data==='string'){try{if(JSON.parse(e.data).msg==='PONG')this.last=Date.now();}catch{}return;}if(!(e.data instanceof ArrayBuffer))return;const b=decodeSpot(new Uint8Array(e.data));if(!b||!this.targets.has(b.symbol))return;const old=this.books.get(b.symbol);if(old&&(b.version<=old.version||b.time<old.time))return;this.books.set(b.symbol,b);this.last=Date.now();};
   ws.onclose=()=>{if(this.ws===ws)this.disconnect();};ws.onerror=()=>{if(this.ws===ws)this.disconnect();};
  }catch{this.disconnect();}}
  if(this.ws?.readyState===1)try{this.ws.send(JSON.stringify({method:'PING'}));}catch{this.disconnect();}
  this.report({time:now,connected:this.ws?.readyState===1,watched:this.targets.size,freshBooks:[...this.books.values()].filter(b=>now-b.time<=5000).length,mode:'Spot top-20 snapshots; REST fallback'});
 }
 observation(previous:Observation,now=Date.now()):Observation|undefined{const b=this.books.get(previous.market.symbol);if(previous.market.venue!=='spot'||!b||now-b.time>5000||now<b.time||now-previous.time>30000||previous.time>now||previous.candle+900000>now||now-previous.candle>1800000)return;return {...previous,time:b.time,bids:b.bids,asks:b.asks,price:(b.bids[0][0]+b.asks[0][0])/2,source:'spot-full-book-stream'};}
 close(){this.stopped=true;clearInterval(this.timer);this.disconnect();}
}
