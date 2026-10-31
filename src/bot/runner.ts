import { fetchContract, fetchTicker, fetchKlines } from '../api/market';
import { mexcEnv, BOT_POLL_INTERVAL_MS } from '../env';
import { isShuttingDown } from '../signals';
import { sleep, withBackoff } from '../backoff';
import { sma } from '../indicators/sma';
import { getDexSignal } from '../signals/dex';
import { PaperBroker } from './paper';
import { appendFileSync, mkdirSync } from 'node:fs';
import { Store } from '../storage';
import { dailyGuard, riskDay, type DailyState } from '../risk/daily';
import {acquireProcessLock} from '../process-lock';
export async function runBotLoop() {
    const release=acquireProcessLock('paper-bot');
    try {await runBotSession();} finally {release();}
}
async function runBotSession() {
    if (!/^[A-Z0-9]+_USDT$/.test(mexcEnv.symbol))
        throw Error('Use a symbol such as BTC_USDT');
    if ((process.env.BOT_STRATEGY ?? 'ma-cross') !== 'ma-cross')
        throw Error('Only ma-cross supported');
    if (!Number.isFinite(BOT_POLL_INTERVAL_MS))
        throw Error('Invalid poll interval');
    const broker = new PaperBroker(Number(process.env.PAPER_EQUITY_USDT ?? 5), Number(process.env.RISK_MAX_POSITION_USDT ?? 5), Number(process.env.RISK_RISK_PERCENT ?? 1));
    const contract = await withBackoff(() => fetchContract(mexcEnv.symbol));
    const store = new Store();
    const saved = store.get<{
        equity: number;
        position?: {
            contracts: number;
            entry: number;
        };
        symbol: string;
    }>('paper');
    if (saved) {
        if (saved.symbol !== mexcEnv.symbol)
            throw Error('Paper database belongs to another symbol');
        broker.equity = saved.equity;
        broker.position = saved.position;
    }
    let daily = store.get<DailyState>('paperDaily');
    const once = process.argv.includes('--once');
    mkdirSync('logs', { recursive: true });
    let lastEntryCandle = store.get<number>('lastEntryCandle') ?? 0;
    console.info('Persistent paper session; daily loss cutoff 10%, Africa/Lagos', { symbol: mexcEnv.symbol, contractSize: contract.contractSize, cap: broker.cap });
    do {
        try {
            const [ticker, bars] = await Promise.all([fetchTicker(mexcEnv.symbol), fetchKlines(mexcEnv.symbol)]);
            const closes = bars.map(b => b.close), f = sma(closes, 9), s = sma(closes, 21), fast = f[f.length - 1], slow = s[s.length - 1], candle = bars[bars.length - 1].time;
            const equity = broker.equity + (broker.position ? (ticker.lastPrice - broker.position.entry) * broker.position.contracts * contract.contractSize : 0);
            daily = dailyGuard(daily, equity, riskDay());
            store.put('paperDaily', daily);
            let result: object = { action: 'hold', reason: 'no entry' };
            if (broker.position && (daily.locked || fast < slow))
                result = broker.close(ticker.lastPrice, contract);
            else if (!daily.locked && !broker.position && fast > slow && candle !== lastEntryCandle) {
                const dex = await getDexSignal();
                result = dex.riskFlag ? { action: 'skip', ...dex } : { ...broker.open(ticker.lastPrice, contract), dex };
                if (broker.position)
                    lastEntryCandle = candle;
            }
            const event = { time: new Date().toISOString(), symbol: mexcEnv.symbol, price: ticker.lastPrice, sma9: fast, sma21: slow, position: broker.position ?? null, ...result };
            store.transaction(() => { store.put('paper', { equity: broker.equity, position: broker.position, symbol: mexcEnv.symbol }); store.put('lastEntryCandle', lastEntryCandle); store.put('latestEvidence', { time: event.time, symbol: event.symbol, price: event.price, sma9: fast, sma21: slow }); store.event('paper_tick', { ...event, daily }); });
            console.info(JSON.stringify({ ...event, daily }));
            appendFileSync('logs/paper.jsonl', JSON.stringify(event) + '\n');
        }
        catch (e) {
            // Halt on storage/data failures rather than risk continuing from inconsistent state.
            store.close();
            throw e;
        }
        if (once || isShuttingDown())
            break;
        await sleep(BOT_POLL_INTERVAL_MS);
    } while (!isShuttingDown());
    store.close();
}
