export interface DexPair {
    chainId: string;
    baseToken: {
        address: string;
    };
    liquidity?: {
        usd?: number;
    };
    volume?: {
        h24?: number;
    };
}
export function assessDex(pairs: DexPair[], chain: string, address: string) {
    const top = pairs.filter(p => p.chainId === chain && (chain === 'solana' ? p.baseToken?.address === address : p.baseToken?.address?.toLowerCase() === address.toLowerCase())).sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
    const liquidity = top?.liquidity?.usd, volume24h = top?.volume?.h24;
    if (!Number.isFinite(liquidity) || !Number.isFinite(volume24h) || liquidity! <= 0 || volume24h! < 0)
        return { riskFlag: true, reason: 'DEX data unavailable' };
    return { liquidity, volume24h, riskFlag: volume24h! > liquidity! * 5, reason: 'DEX volume/liquidity check' };
}
let cache: {
    at: number;
    result: ReturnType<typeof assessDex>;
} | undefined;
export async function getDexSignal() {
    const chain = process.env.DEX_CHAIN_ID?.trim(), address = process.env.DEX_TOKEN_ADDRESS?.trim();
    if (!chain && !address)
        return { riskFlag: false, reason: 'DEX not configured: technical-only mode' };
    if (!chain || !address)
        return { riskFlag: true, reason: 'DEX mapping incomplete' };
    if (cache && Date.now() - cache.at < 60000)
        return cache.result;
    try {
        const response = await fetch('https://api.dexscreener.com/token-pairs/v1/' + encodeURIComponent(chain) + '/' + encodeURIComponent(address), { signal: AbortSignal.timeout(10000) });
        if (!response.ok)
            throw Error('DEX HTTP error');
        const data = await response.json();
        if (!Array.isArray(data))
            throw Error('Invalid response');
        const result = assessDex(data, chain, address);
        cache = { at: Date.now(), result };
        return result;
    }
    catch {
        return { riskFlag: true, reason: 'DEX request failed; entry blocked' };
    }
}
