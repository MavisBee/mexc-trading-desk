import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
test('P&L detail cells distinguish profit, loss, break-even and unknown without coloring capital as profit',()=>{
 const source=readFileSync(resolve('web/app.js'),'utf8').split('\n').find(l=>l.startsWith('function detailFacts('))!;
 const node=(tag:string,text?:string)=>({tag,text,children:[] as any[],classes:[] as string[],attributes:{} as any,append(...n:any[]){this.children.push(...n);},classList:{add(...c:string[]){this.owner.classes.push(...c);},owner:null as any},setAttribute(k:string,v:string){this.attributes[k]=v;}});
 const detailNode=(tag:string,text?:string)=>{const n=node(tag,text);n.classList.owner=n;return n;};
 const fn=runInNewContext(source+';detailFacts',{detailNode});const result=fn('Results',[['Net realized P&L','2.00 USDT'],['Net realized P&L','-1.00 USDT'],['Net realized P&L','0.00 USDT'],['Net realized P&L','Not recorded'],['Entry margin','2.00 USDT']]);const cells=result.children[1].children.map((n:any)=>n.children[1]);assert.deepEqual(cells.map((n:any)=>n.classes.join(',')),['positive','negative','muted','','']);assert.match(cells[1].attributes['aria-label'],/^Loss:/);
});
