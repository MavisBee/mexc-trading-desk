import type {Observation,Side} from './types';
import type {FleetPortfolio} from './portfolio';
export function marketCondition(o:Observation){
 const prices=o.closes.slice(-30),returns=prices.slice(1).map((v,i)=>Math.log(v/prices[i]));
 if(prices.length<21||prices.some(v=>!Number.isFinite(v)||v<=0))return {name:'unknown',volatility:null,trend:null};
 const mean=returns.reduce((a,b)=>a+b,0)/returns.length,volatility=Math.sqrt(returns.reduce((a,b)=>a+(b-mean)**2,0)/returns.length);
 const fast=prices.slice(-9).reduce((a,b)=>a+b,0)/9,slow=prices.slice(-21).reduce((a,b)=>a+b,0)/21,trend=fast/slow-1;
 const spread=(o.asks[0][0]-o.bids[0][0])/o.price;
 const name=spread>.003||o.volume24<1e6?'illiquid':volatility>.025?'high-volatility':Math.abs(trend)>.001?'trending':'ranging';
 return {name,volatility,trend};
}
export function correlation(a:Observation,b:Observation){
 if(a.candle!==b.candle||a.closes.length<21||b.closes.length<21)return null;
 const returns=(o:Observation)=>o.closes.slice(-21).slice(1).map((v,i)=>Math.log(v/o.closes.slice(-21)[i]));
 const x=returns(a),y=returns(b);if([...x,...y].some(v=>!Number.isFinite(v)))return null;
 const mx=x.reduce((a,b)=>a+b)/x.length,my=y.reduce((a,b)=>a+b)/y.length;
 const xx=x.reduce((s,v)=>s+(v-mx)**2,0),yy=y.reduce((s,v)=>s+(v-my)**2,0);
 if(xx<1e-12||yy<1e-12)return null;
 return x.reduce((s,v,i)=>s+(v-mx)*(y[i]-my),0)/Math.sqrt(xx*yy);
}
export function exposureCheck(p:FleetPortfolio,o:Observation,side:Side,marks:Map<string,Observation>){
 for(const held of p.positions){const other=marks.get(held.market.id);if(!other)return 'Shared correlation evidence unavailable';const rho=correlation(o,other);if(rho===null)return 'Shared aligned correlation evidence unavailable';
  const directional=rho*(side===held.side?1:-1);if(directional>=.85)return 'Shared highly correlated directional exposure blocked';}
 return null;
}
