export type Venue='spot'|'futures';
export type Worker='spot-scout'|'futures-scout'|'token-scout'|'opportunity-scout';
export type Side='long'|'short';
export interface Market {id:string;symbol:string;base:string;venue:Venue;step:number;minQty:number;maxQty:number;minNotional:number;maxNotional?:number;fee:number;contractSize:number;maxLeverage?:number;maintenanceMarginRate?:number;riskTiers?:{maxQty:number;mmr:number;maxLeverage:number}[];address?:string;}
export interface Observation {market:Market;time:number;price:number;fairPrice?:number;markTime?:number;source?:string;bids:[number,number][];asks:[number,number][];closes:number[];candle:number;volume24:number;funding?:{rate:number;next:number;cycle:number};dex?:Record<string,unknown>;}
export interface Candidate {worker:Worker;id:string;symbol:string;time:number;score:number;side:Side;eligible:boolean;reasons:string[];observation?:Observation;evidence?:Record<string,unknown>;}
export interface Position {id:string;worker:Worker;market:Market;side:Side;qty:number;entry:number;margin:number;leverage?:number;regime?:string;strategyVersion?:string;stop:number;takeProfit?:number;peak:number;opened:number;entryFee:number;funding:number;partialPnl?:number;fundingNext?:number;fundingRate?:number;fundingCycle?:number;exitReason?:string;exitPolicy?:{version:"volatility-v1";distance:number};}
