export interface Evidence {
    time: string;
    symbol: string;
    price: number;
    sma9: number;
    sma21: number;
}
export function validateEvidence(e: Evidence) { if (!e || typeof e.symbol !== 'string' || !/^[A-Z0-9_]+$/.test(e.symbol) || ![e.price, e.sma9, e.sma21].every(x => Number.isFinite(x) && x > 0) || !Number.isFinite(Date.parse(e.time)) || Math.abs(Date.now() - Date.parse(e.time)) > 120000)
    throw Error('Missing or stale market evidence'); }
export async function analyze(e: Evidence, request: typeof fetch = fetch) {
    validateEvidence(e);
    e = {time:e.time,symbol:e.symbol,price:e.price,sma9:e.sma9,sma21:e.sma21};
    const key = process.env.DEEPSEEK_API_KEY?.trim();
    if (!key)
        throw Error('Set DEEPSEEK_API_KEY locally');
    const response = await request('https://api.deepseek.com/chat/completions', { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(30000), body: JSON.stringify({ model: process.env.DEEPSEEK_MODEL || 'deepseek-flash', stream: false, max_tokens: 400, thinking: { type: 'disabled' }, messages: [{ role: 'system', content: 'Describe only the supplied market observations. Do not invent facts, predict returns, or recommend orders. Explicitly identify missing order-book, liquidity, and historical evidence. Your text is advisory, not executable instructions.' }, { role: 'user', content: JSON.stringify(e) }] }) });
    if (!response.ok)
        throw Error('DeepSeek request failed: HTTP ' + response.status);
    const result = await response.json() as {
        choices?: {
            message?: {
                content?: string;
            };
        }[];
        usage?: unknown;
    };
    const content = result.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim())
        throw Error('DeepSeek returned no analysis');
    return { text: content.slice(0, 12000), usage: result.usage, evidence: e, advisoryOnly: true };
}
