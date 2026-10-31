import type { Contract } from '../api/market';
export class PaperBroker {
    position?: {
        contracts: number;
        entry: number;
    };
    constructor(public equity: number, public cap: number, public allocationPercent: number,public sizingMode:'fixed'|'equity'='fixed') {
        if (![equity, cap, allocationPercent].every(x => Number.isFinite(x) && x > 0) || allocationPercent > 100)
            throw Error('Invalid risk settings');
    }
    open(price: number, c: Contract) {
        if (this.position)
            return { action: 'hold', reason: 'already long' };
        if (![price, c.contractSize, c.volUnit, c.minVol, c.maxVol].every(x => Number.isFinite(x) && x > 0))
            throw Error('Invalid sizing input');
        const budget = this.sizingMode==='equity'?this.equity*this.allocationPercent/100:Math.min(this.cap, this.equity * this.allocationPercent / 100);
        const contracts = Math.floor(Math.min(budget / (price * c.contractSize), c.maxVol) / c.volUnit) * c.volUnit;
        if (contracts < c.minVol || contracts <= 0 || contracts * price * c.contractSize > budget)
            return { action: 'hold', reason: 'minimum contract exceeds budget' };
        this.position = { contracts, entry: price };
        return { action: 'paper_open_long', contracts, price, notional: contracts * price * c.contractSize };
    }
    close(price: number, c: Contract) {
        if (!Number.isFinite(price) || price <= 0)
            throw Error('Invalid close price');
        if (!this.position)
            return { action: 'hold' };
        const pnl = (price - this.position.entry) * this.position.contracts * c.contractSize, contracts = this.position.contracts;
        this.equity += pnl;
        this.position = undefined;
        return { action: 'paper_close_long', contracts, price, pnl, equity: this.equity };
    }
}
