import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicView} from '../src/public-view';
test('dashboard removes provider identity and model from nested responses without changing stored data',()=>{
 const source={deepseekStatus:{ok:true,model:'deepseek-flash'},events:[{kind:'deepseek_analysis',payload:{reason:'DeepSeek key missing',model:'deepseek-flash'}}],token:'csrf-token',equity:5};
 const result=publicView(source) as any;
 assert.equal(result.aiStatus.ok,true);assert.equal(result.token,'csrf-token');assert.equal(result.equity,5);assert.equal(result.events[0].kind,'ai_analysis');assert.ok(!JSON.stringify(result).toLowerCase().includes('deepseek'));assert.equal(source.deepseekStatus.model,'deepseek-flash');
});
