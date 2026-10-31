import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PaperBroker } from '../src/bot/paper';
import { parseKlines } from '../src/api/market';
import { assessDex } from '../src/signals/dex';
import { mexcRequest } from '../src/http/mexc-http';
const contract = { symbol: 'BTC_USDT', contractSize: 0.0001, minVol: 1, maxVol: 1000000, volUnit: 1 };
test('cap and contract rounding; duplicate entries blocked', () => {
    const b = new PaperBroker(1000, 50, 10);
    const order = b.open(60000, contract);
    assert.equal(order.action, 'paper_open_long');
    assert.equal(order.notional, 48);
    assert.equal(b.position?.contracts, 8);
    assert.equal(b.open(60000, contract).action, 'hold');
});
test('minimum size cannot override budget', () => { const b = new PaperBroker(1000, 1, 1); assert.equal(b.open(60000, contract).action, 'hold'); assert.equal(b.position, undefined); });
test('close flattens position and realizes PnL', () => { const b = new PaperBroker(1000, 50, 10); b.open(60000, contract); const result = b.close(61000, contract); assert.equal(result.pnl, 0.8); assert.equal(b.position, undefined); assert.equal(b.equity, 1000.8); });
test('invalid risk settings fail', () => { for (const n of [NaN, Infinity, 0, -1])
    assert.throws(() => new PaperBroker(1000, n, 1)); });
test('candle arrays parsed and forming candle excluded', () => { const d = { time: [900, 1800], open: [10, 10], close: [11, 11], high: [12, 12], low: [9, 9], vol: [1, 1] }; assert.equal(parseKlines(d, 2700).length, 2); assert.equal(parseKlines(d, 2699).length, 1); assert.throws(() => parseKlines({ ...d, close: [NaN, 11] })); assert.throws(() => parseKlines({ ...d, time: [1800, 900] })); });
test('DEX veto, exact identity, missing liquidity', () => {
    const p = { chainId: 'ethereum', baseToken: { address: '0xabc' }, liquidity: { usd: 100 }, volume: { h24: 600 } };
    assert.equal(assessDex([p], 'ethereum', '0xabc').riskFlag, true);
    assert.equal(assessDex([{ ...p, volume: { h24: 400 } }], 'ethereum', '0xabc').riskFlag, false);
    assert.equal(assessDex([p], 'ethereum', '0xdef').riskFlag, true);
    assert.equal(assessDex([{ ...p, liquidity: undefined }], 'ethereum', '0xabc').riskFlag, true);
});
test('private reads and all order writes blocked before network', async () => {
    await assert.rejects(mexcRequest('GET', '/api/v1/private/account/assets'), /disabled/);
    await assert.rejects(mexcRequest('POST', '/api/v1/private/order/submit'), /disabled/);
});
