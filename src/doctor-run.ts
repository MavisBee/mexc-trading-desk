import 'dotenv/config';
import { ReadOnlyMexc, checkPermissions } from './api/read-only';
import { valuePortfolio } from './risk/portfolio';
import { Store } from './storage';
async function main() {
    const client = new ReadOnlyMexc();
    const report: Record<string, unknown> = { time: new Date().toISOString(), mode: 'read-only', realOrdersEnabled: false };
    try {
        report.permissions = checkPermissions(await client.spot('/api/v3/apiKeyInfo'));
    }
    catch (e) {
        report.permissionsError = e instanceof Error ? e.message : 'Permission check failed';
    }
    const results = await Promise.allSettled([client.spot('/api/v3/account'), client.futures(), client.prices()]);
    results.forEach((r, i) => { if (r.status === 'rejected')
        report[['spotError', 'futuresError', 'pricesError'][i]] = r.reason instanceof Error ? r.reason.message : 'Request failed'; });
    if (results.every(r => r.status === 'fulfilled')) {
        try {
            report.portfolio = valuePortfolio((results[0] as PromiseFulfilledResult<any>).value, (results[1] as PromiseFulfilledResult<any>).value, (results[2] as PromiseFulfilledResult<any>).value);
        }
        catch (e) {
            report.valuationError = e instanceof Error ? e.message : 'Valuation failed';
        }
    }
    report.dexConfigured = Boolean(process.env.DEX_CHAIN_ID?.trim() && process.env.DEX_TOKEN_ADDRESS?.trim());
    const store = new Store();
    try {
        store.event('read_only_diagnostic', report);
        store.put('latestDiagnostic', report);
    }
    finally {
        store.close();
    }
    console.log(JSON.stringify(report, null, 2));
    if (!report.portfolio || !(report.permissions as any)?.safe)
        process.exitCode = 1;
}
void main().catch(() => { console.error('Diagnostic failed; check configuration or local database access.'); process.exitCode = 1; });
