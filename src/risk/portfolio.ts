function numeric(n: unknown) { if ((typeof n !== 'number' && typeof n !== 'string') || String(n).trim() === '' || !Number.isFinite(Number(n)))
    throw Error('Invalid portfolio value'); return Number(n); }
export function valuePortfolio(spot: any, futures: any, prices: any) {
    if (!Array.isArray(spot?.balances) || !Array.isArray(futures) || !Array.isArray(prices))
        throw Error('Incomplete portfolio response');
    const rates = new Map<string, number>([['USDT', 1]]);
    for (const p of prices) {
        if (typeof p.symbol === 'string' && p.symbol.endsWith('USDT')) {
            const n = numeric(p.price);
            if (n > 0)
                rates.set(p.symbol.slice(0, -4), n);
        }
    }
    const unknown = new Set<string>();
    let spotUsdt = 0, futuresUsdt = 0;
    const price = (asset: string, amount: number) => { if (!amount)
        return 0; const rate = rates.get(asset); if (rate === undefined) {
        unknown.add(asset);
        return 0;
    } return amount * rate; };
    const seen = new Set<string>();
    for (const b of spot.balances) {
        if (typeof b.asset !== 'string' || seen.has(b.asset))
            throw Error('Invalid or duplicate spot asset');
        seen.add(b.asset);
        const free = numeric(b.free), locked = numeric(b.locked);
        if (free < 0 || locked < 0)
            throw Error('Negative spot balance');
        spotUsdt += price(b.asset, free + locked);
    }
    seen.clear();
    for (const b of futures) {
        if (typeof b.currency !== 'string' || seen.has(b.currency))
            throw Error('Invalid or duplicate futures asset');
        seen.add(b.currency);
        futuresUsdt += price(b.currency, numeric(b.equity));
    }
    if (unknown.size)
        throw Error('Unpriced assets: ' + Array.from(unknown).join(', '));
    const equityUsdt = spotUsdt + futuresUsdt;
    if (!Number.isFinite(equityUsdt))
        throw Error('Invalid total equity');
    return { spotUsdt, futuresUsdt, equityUsdt, dailyBudgetUsdt: Math.max(0, equityUsdt) * 0.1, scope: 'spot and futures only; other MEXC products not yet reconciled' };
}
