import type {Intent} from './coordinator';
import {decimal} from './decimal';
/** Reviewable protocol mapping only. Nothing here sends a request or approves risk. */
export function futuresEntryBlueprint(intent:Intent,clientId:string,leverage:number){
 if(intent.venue!=='futures'||!/^[A-Z0-9]+_USDT$/.test(intent.symbol)||!/^desk[a-f0-9]{28}$/.test(clientId)||!Number.isInteger(leverage)||leverage<1||leverage>5)throw Error('Invalid futures entry');
 const price=decimal(intent.limitPrice),stop=decimal(intent.stopPrice);if(price<=0n||stop<=0n||decimal(intent.quantity)<=0n||!['buy','sell'].includes(intent.side)||(intent.side==='buy'?stop>=price:stop<=price))throw Error('Invalid protective stop');
 if(intent.takeProfit!==undefined&&(intent.side==='buy'?decimal(intent.takeProfit)<=price:decimal(intent.takeProfit)>=price||decimal(intent.takeProfit)<=0n))throw Error('Invalid profit target');
 return {method:'POST',path:'/api/v1/private/order/create',body:{symbol:intent.symbol,price:intent.limitPrice,vol:intent.quantity,leverage,side:intent.side==='buy'?1:3,type:1,openType:1,externalOid:clientId,stopLossPrice:intent.stopPrice,...(intent.takeProfit?{takeProfitPrice:intent.takeProfit}:{}),lossTrend:2,profitTrend:2,positionMode:1},enabled:false,note:'Isolated hedge-mode limit entry with attached mark-price stop. Account mode, contract-unit rounding, fills and resulting exchange-held stop must be verified. No submission is performed.'};
}
