import 'dotenv/config';
import { Store } from './storage';
import { analyze, type Evidence } from './ai/deepseek';
async function main() { const store = new Store(); try {
    const evidence = store.get<Evidence>('latestEvidence');
    if (!evidence)
        throw Error('Run a paper tick first');
    const result = await analyze(evidence);
    store.event('deepseek_analysis', result);
    console.log(result.text);
}
finally {
    store.close();
} }
void main().catch(e => { console.error(e instanceof Error ? e.message : 'Analysis failed'); process.exitCode = 1; });
