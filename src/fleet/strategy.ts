import {marketCondition} from './conditions';
import type {Candidate,Observation,Worker} from './types';
export function evaluate(worker:Worker,o:Observation,now=Date.now()):Candidate {
 const condition=marketCondition(o);
 const reasons:string[]=[];if(condition.name==='high-volatility'||condition.name==='unknown')reasons.push('market_condition_'+condition.name);const mean=(n:number)=>o.closes.slice(-n).reduce((a,b)=>a+b,0)/n;
 if(now-o.time>60000||o.time>now||o.closes.length<21||o.closes.some(x=>!Number.isFinite(x)||x<=0)||now-o.candle>1800000||o.candle+900000>now)reasons.push('stale_or_invalid_evidence');
 const fast=mean(9),slow=mean(21),momentum=o.closes.at(-1)!/o.closes.at(-5)!-1,trend=fast/slow-1;
 const spread=(o.asks[0][0]-o.bids[0][0])/o.price;
 const side=o.market.venue==='futures'&&trend<0?'short':'long',direction=side==='long'?1:-1;
 if(trend*direction<=.001||momentum*direction<=0)reasons.push('trend_and_momentum_not_aligned');
 if(o.market.venue==='spot'&&trend<=0)reasons.push('spot_does_not_short');
 if(!Number.isFinite(spread)||spread<0||spread>.003)reasons.push('spread_above_0.3_percent');
 if(!Number.isFinite(o.volume24)||o.volume24<1000000)reasons.push('24h_turnover_below_1m');
 if(o.market.venue==='futures'&&(!o.funding||Math.abs(o.funding.rate)>.001))reasons.push('funding_unavailable_or_above_0.1_percent');
 const score=Math.round(Math.min(40,Math.max(0,trend*direction)*4000)+Math.min(30,Math.max(0,momentum*direction)*1500)+(spread>=0&&spread<=.003?20*(1-spread/.003):0)+(o.volume24>=1000000?10:0));
 if(!Number.isFinite(score)||score<70)reasons.push('score_below_70');
 return {worker,id:o.market.id,symbol:o.market.symbol,time:o.time,score:Number.isFinite(score)?score:0,side,eligible:reasons.length===0,reasons,observation:o,evidence:{condition:condition.name,volatility:condition.volatility,fastAverage:fast,slowAverage:slow,momentum,spread,volume24:o.volume24,candle:o.candle,scoreFormula:'trend 40 + momentum 30 + spread 20 + turnover 10; deterministic, not a probability'}};
}
export function screenToken(pair:any,address:string,now=Date.now()) {
 const reasons:string[]=[];const required=[pair?.pairCreatedAt,pair?.marketCap,pair?.liquidity?.usd,pair?.volume?.h1,pair?.priceChange?.h1,pair?.txns?.h1?.buys,pair?.txns?.h1?.sells];
 if(pair?.chainId!=='solana'||pair?.baseToken?.address!==address)reasons.push('token_identity_mismatch');
 if(!['raydium','pumpfun','pumpswap'].includes(pair?.dexId))reasons.push('unsupported_pool');
 if(required.some(x=>typeof x!=='number'||!Number.isFinite(x)))reasons.push('missing_dex_market_evidence');
 else{
  const age=now-pair.pairCreatedAt;if(age<1800000||age>72*3600000)reasons.push('pair_age_outside_30m_72h');
  if(pair.marketCap<300000||pair.marketCap>20000000)reasons.push('market_cap_outside_300k_20m');
  if(pair.liquidity.usd<40000)reasons.push('liquidity_below_40k');if(pair.volume.h1<50000)reasons.push('1h_volume_below_50k');
  if(pair.priceChange.h1>=80)reasons.push('1h_price_rise_at_least_80_percent');
 }
 return {reasons,evidence:{chain:'solana',address,pair:pair?.pairAddress??null,ageMs:typeof pair?.pairCreatedAt==='number'?now-pair.pairCreatedAt:null,marketCap:pair?.marketCap??null,liquidity:pair?.liquidity?.usd??null,volume1h:pair?.volume?.h1??null,priceChange1h:pair?.priceChange?.h1??null,buys1h:pair?.txns?.h1?.buys??null,sells1h:pair?.txns?.h1?.sells??null}};
}
export const missingTokenSafety=['mint_and_freeze_authority_unverified','liquidity_lock_unverified','holder_concentration_unverified','developer_history_unverified','bundled_launch_unverified'];
