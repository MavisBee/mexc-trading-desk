import 'dotenv/config';
import { ReadOnlyMexc, checkPermissions } from './api/read-only';
import { valuePortfolio } from './risk/portfolio';
import { Store } from './storage';
import {assessAccountRisk,type AccountRiskState} from './risk/account-wide';
import {loadSettings} from './runtime-settings';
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
    const settings=loadSettings();
    report.dexConfigured = Boolean(settings.DEX_CHAIN_ID && settings.DEX_TOKEN_ADDRESS);
    const store = new Store();
    try {
        if(report.portfolio){
            const now=Date.now();
            const risk=assessAccountRisk(store.get<AccountRiskState>('accountRiskMonitor'),{
                time:now,equity:(report.portfolio as {equityUsdt:number}).equityUsdt,
                complete:false,reconciled:false,flat:false,
                permissionsSafe:Boolean((report.permissions as {safe?:boolean;ipRestricted?:boolean})?.safe&&(report.permissions as {ipRestricted?:boolean})?.ipRestricted)
            });
            store.put('accountRiskMonitor',risk.state);
            report.accountRisk={...risk,mode:'READ-ONLY MONITOR',note:'Baseline is the first observed account equity. Whole-account coverage and cash-flow reconciliation are not complete. No real-order enforcement.'};
        }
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
