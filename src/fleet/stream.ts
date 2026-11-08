import type {Observation} from './types';
import {bookLevels} from './data';
type Snapshot={time:number;bids:[number,number][];asks:[number,number][]};
export function parseFullDepth(message:any,contractSize:number,now=Date.now()):Snapshot|null{
 if(message?.channel!=='push.depth.full'||!Number.isFinite(message.ts)||message.ts>now||now-message.ts>5000)return null;
 try{const bids=bookLevels(message.data?.bids,contractSize,true),asks=bookLevels(message.data?.asks,contractSize,false);if(bids[0][0]>=asks[0][0])return null;return {time:message.ts,bids,asks};}catch{return null;}
}
/** Complete futures snapshots only. Never applies deltas to an unverified book. */
export class FuturesStream {
 private ws?:WebSocket;private targets=new Map<string,Observation>();private books=new Map<string,Snapshot>();private next=0;private last=0;private stopped=false;
 private timer:ReturnType<typeof setInterval>;
 constructor(private report:(value:unknown)=>void,private connect=(url:string)=>new WebSocket(url)){
  this.timer=setInterval(()=>this.tick(),10000);this.timer.unref();
 }
 watch(observations:Observation[]){const next=new Map(observations.filter(o=>o.market.venue==='futures').slice(0,6).map(o=>[o.market.symbol,o]));const changed=[...next.keys()].sort().join(',')!==[...this.targets.keys()].sort().join(',');this.targets=next;if(changed){this.disconnect();this.next=0;}this.tick();}
 private disconnect(){const old=this.ws;this.ws=undefined;this.books.clear();old?.close();}
 private tick(){if(this.stopped)return;const now=Date.now();
  if(this.ws&&now-this.last>30000)this.disconnect();
  if(!this.ws&&this.targets.size&&now>=this.next){this.next=now+30000;try{const ws=this.connect('wss://contract.mexc.com/edge');this.ws=ws;this.last=now;
   ws.onopen=()=>{if(this.ws!==ws)return;try{for(const symbol of this.targets.keys())ws.send(JSON.stringify({method:'sub.depth.full',param:{symbol,limit:20},gzip:false}));}catch{this.disconnect();}};
   ws.onmessage=event=>{if(this.ws!==ws||typeof event.data!=='string'||event.data.length>200000)return;let m:any;try{m=JSON.parse(event.data);}catch{return;}if(m.channel==='pong'){this.last=Date.now();return;}const o=this.targets.get(m.symbol);if(!o)return;const book=parseFullDepth(m,o.market.contractSize);if(book&&book.time>(this.books.get(m.symbol)?.time??0)){this.books.set(m.symbol,book);this.last=Date.now();}};
   ws.onclose=()=>{if(this.ws===ws)this.disconnect();};ws.onerror=()=>{if(this.ws===ws)this.disconnect();};
  }catch{this.disconnect();}}
  if(this.ws?.readyState===1){try{this.ws.send(JSON.stringify({method:'ping'}));}catch{this.disconnect();}}
  this.report({time:now,connected:this.ws?.readyState===1,watched:this.targets.size,freshBooks:[...this.books.values()].filter(b=>now-b.time<=5000).length,mode:'Futures full-depth snapshots; REST fallback. Spot has an independent snapshot stream.',note:'Reconnect clears every cached book; no delta reconstruction or synthetic fills.'});
 }
 observation(previous:Observation,now=Date.now()):Observation|undefined{
  const b=this.books.get(previous.market.symbol);if(!b||now-b.time>5000||now<b.time||now-previous.time>30000||previous.time>now||previous.candle+900000>now||now-previous.candle>1800000||!previous.funding||previous.funding.next<=now)return;
  return {...previous,time:b.time,bids:b.bids,asks:b.asks,price:(b.bids[0][0]+b.asks[0][0])/2,source:'futures-full-book-stream'};
 }
 close(){this.stopped=true;clearInterval(this.timer);this.disconnect();}
}
