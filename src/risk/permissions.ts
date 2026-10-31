/** Exchange-side API permissions must independently prohibit withdrawals/transfers. */
export const tradingPolicy = Object.freeze({spotBuy:true,spotSell:true,futuresOpen:true,futuresClose:true,withdraw:false,transfer:false});
export function assertAllowedOperation(operation:string):void {
 if(!['spot_buy','spot_sell','futures_open','futures_close','cancel_order','read_account','read_market'].includes(operation))throw Error('Operation prohibited by bot policy');
}
