import { mexcRequest } from '../http/mexc-http';
import type { ContractTicker, KlineBar } from '../types';
export interface Contract {
    symbol: string;
    contractSize: number;
    minVol: number;
    maxVol: number;
    volUnit: number;
}
export async function fetchContract(symbol: string): Promise<Contract> {
    const data = await mexcRequest<Contract | Contract[]>('GET', '/api/v1/contract/detail', { symbol });
    const c = Array.isArray(data) ? data.find(x => x.symbol === symbol) : data;
    if (!c || c.symbol !== symbol || ![c.contractSize, c.minVol, c.maxVol, c.volUnit].every(x => Number.isFinite(x) && x > 0))
        throw Error('Invalid contract metadata');
    return c;
}
export async function fetchTicker(symbol: string): Promise<ContractTicker> {
    const t = await mexcRequest<ContractTicker>('GET', '/api/v1/contract/ticker', { symbol });
    if (t.symbol !== symbol || !Number.isFinite(t.lastPrice) || t.lastPrice <= 0)
        throw Error('Invalid ticker');
    return t;
}
export function parseKlines(data: Record<string, number[]>, now = Date.now() / 1000): KlineBar[] {
    if (!data || !['time', 'open', 'close', 'high', 'low', 'vol'].every(k => Array.isArray(data[k]) && data[k].length === data.time.length))
        throw Error('Invalid candle arrays');
    const bars = data.time.map((time, i) => ({ time, open: data.open[i], close: data.close[i], high: data.high[i], low: data.low[i], vol: data.vol[i] }));
    if (bars.some((b, i) => !Object.values(b).every(Number.isFinite) || b.close <= 0 || b.open <= 0 || b.low <= 0 || b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close) || b.vol < 0 || (i > 0 && b.time <= bars[i - 1].time)))
        throw Error('Invalid candles');
    return bars.filter(b => b.time + 900 <= now);
}
export async function fetchKlines(symbol: string): Promise<KlineBar[]> {
    const end = Math.floor(Date.now() / 1000), data = await mexcRequest<Record<string, number[]>>('GET', '/api/v1/contract/kline/' + symbol, { interval: 'Min15', start: end - 900 * 122, end });
    const bars = parseKlines(data, end);
    if (bars.length < 21 || end - bars[bars.length - 1].time > 1800 || bars.slice(-21).some((b, i, a) => i > 0 && b.time - a[i - 1].time !== 900))
        throw Error('Missing, stale or discontinuous candles');
    return bars;
}
