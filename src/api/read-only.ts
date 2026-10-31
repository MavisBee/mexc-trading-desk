import 'dotenv/config';
import { createHmac } from 'node:crypto';
const origin = 'https://api.mexc.com';
const spotPaths = new Set(['/api/v3/account', '/api/v3/apiKeyInfo']);
export function spotSignature(secret: string, query: string) { return createHmac('sha256', secret).update(query).digest('hex'); }
export function futuresSignature(secret: string, key: string, time: string, query: string) { return spotSignature(secret, key + time + query); }
export class ReadOnlyMexc {
    constructor(private key = process.env.MEXC_API_KEY?.trim() || '', private secret = process.env.MEXC_API_SECRET?.trim() || '', private request: typeof fetch = fetch) { }
    private async json(path: string, headers: Record<string, string> = {}) {
        let r: Response;
        try {
            r = await this.request(origin + path, { method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
        }
        catch {
            throw Error('MEXC connection failed or timed out');
        }
        let data: any;
        try {
            data = await r.json();
        }
        catch {
            throw Error('MEXC returned invalid JSON');
        }
        if (!r.ok || data.success === false || (typeof data.code === 'number' && data.code !== 0 && data.code !== 200))
            throw Error('MEXC HTTP ' + r.status + '; code ' + (typeof data.code === 'number' ? data.code : 'unavailable'));
        return data;
    }
    private credentials() { if (!this.key || !this.secret)
        throw Error('Missing MEXC credentials'); }
    async spot(path: string) {
        if (!spotPaths.has(path))
            throw Error('Endpoint not permitted');
        this.credentials();
        const time = await this.json('/api/v3/time');
        if (!Number.isSafeInteger(time.serverTime))
            throw Error('Invalid exchange time');
        const p = new URLSearchParams();
        if (path === '/api/v3/apiKeyInfo')
            p.set('accessKey', this.key);
        p.set('recvWindow', '5000');
        p.set('timestamp', String(time.serverTime));
        const query = p.toString();
        return this.json(path + '?' + query + '&signature=' + spotSignature(this.secret, query), { 'X-MEXC-APIKEY': this.key });
    }
    async futures() {
        this.credentials();
        const time = await this.json('/api/v3/time');
        if (!Number.isSafeInteger(time.serverTime))
            throw Error('Invalid exchange time');
        const t = String(time.serverTime);
        const result = await this.json('/api/v1/private/account/assets', { ApiKey: this.key, 'Request-Time': t, Signature: futuresSignature(this.secret, this.key, t, ''), 'Recv-Window': '5000' });
        return result.data;
    }
    async prices() { return this.json('/api/v3/ticker/price'); }
}
export function checkPermissions(info: any) {
    if (!info || typeof info.permissions !== 'string' || info.status !== 'VALID')
        throw Error('Unable to verify active API-key permissions');
    const permissions = info.permissions.split(',').map((s: string) => s.trim()).filter(Boolean);
    const allowed = new Set(['SPOT_ACCOUNT_READ', 'SPOT_DEAL_READ', 'SPOT_DEAL_WRITE', 'CONTRACT_ACCOUNT_READ', 'CONTRACT_DEAL_READ', 'CONTRACT_DEAL_WRITE', 'SPOT_TRANSFER_READ', 'SPOT_WITHDRAW_READ']);
    const unexpected = permissions.filter((p: string) => !allowed.has(p));
    return { safe: unexpected.length === 0, unexpected, spotRead: permissions.includes('SPOT_ACCOUNT_READ'), futuresRead: permissions.includes('CONTRACT_ACCOUNT_READ'), spotTrade: permissions.includes('SPOT_DEAL_WRITE'), futuresTrade: permissions.includes('CONTRACT_DEAL_WRITE'), ipRestricted: typeof info.ipWhiteList === 'string' && info.ipWhiteList.trim().length > 0 };
}
