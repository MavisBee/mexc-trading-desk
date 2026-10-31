import 'dotenv/config';
import { Store } from './storage';
import { analyze, type Evidence } from './ai/deepseek';
import {validateEvidence} from './ai/deepseek';
import {riskDay} from './risk/daily';
async function main() { const store = new Store(); try {
    const evidence = store.get<Evidence>('latestEvidence');
    if (!evidence)
        throw Error('Run a paper tick first');
    validateEvidence(evidence);
    if(!process.env.DEEPSEEK_API_KEY?.trim())throw Error('Set DEEPSEEK_API_KEY locally');
    store.transaction(()=>{
        const day=riskDay();const saved=store.get<{day:string;count:number;last:number}>('aiBudget');
        const budget=saved?.day===day?saved:{day,count:0,last:0};
        if(budget.count>=10||Date.now()-budget.last<60000)throw Error('AI limit: ten requests per day, at least one minute apart');
        store.put('aiBudget',{day,count:budget.count+1,last:Date.now()});
    });
    const result = await analyze(evidence);
    store.event('deepseek_analysis', result);
    console.log(result.text);
}
finally {
    store.close();
} }
void main().catch(e => { console.error(e instanceof Error ? e.message : 'Analysis failed'); process.exitCode = 1; });
