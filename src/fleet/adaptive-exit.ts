import type {Observation} from './types';
/** Close-to-close volatility proxy, NOT ATR: observations do not contain candle highs/lows. */
export function volatilityDistance(o:Observation){
 const closes=o.closes.slice(-31);
 if(closes.length<31||closes.some(v=>!Number.isFinite(v)||v<=0))throw Error('Insufficient adaptive volatility evidence');
 const returns=closes.slice(1).map((v,i)=>Math.log(v/closes[i]));
 const mean=returns.reduce((a,b)=>a+b,0)/returns.length;
 const sigma=Math.sqrt(returns.reduce((a,b)=>a+(b-mean)**2,0)/(returns.length-1));
 const distance=Math.max(.02,3*sigma);
 if(distance>.12)throw Error('Volatility exceeds adaptive research stop budget');
 return distance;
}
