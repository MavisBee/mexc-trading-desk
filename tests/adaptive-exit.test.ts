import {test} from 'node:test';
import assert from 'node:assert/strict';
import {volatilityDistance} from '../src/fleet/adaptive-exit';
import {newPortfolio,openResearchProposal,exitSignal} from '../src/fleet/portfolio';
import {Store} from '../src/storage';
import {applyExitCandidate,advanceExitStudy,exitStudyView} from '../src/research/exit-study';
const now=Date.now();
function observation(){return {market:{id:'spot:A',symbol:'A',base:'A',venue:'spot' as const,step:.001,minQty:.001,maxQty:1e5,minNotional:.01,fee:.001,contractSize:1},time:now,price:100,bids:[[100,1000]] as [number,number][],asks:[[100.01,1000]] as [number,number][],closes:Array.from({length:31},(_,i)=>100*Math.exp(i%2?.018:-.018)),candle:now-900000,volume24:1e6};}
function candidate(o=observation()){return {worker:'spot-scout' as const,id:o.market.id,symbol:'A',time:now,score:80,side:'long' as const,eligible:true,reasons:[],observation:o};}
test('volatility evidence is required and excessively volatile entries rejected',()=>{const o=observation();assert.throws(()=>volatilityDistance({...o,closes:[100]}));assert.throws(()=>volatilityDistance({...o,closes:o.closes.map((_,i)=>i%2?200:100)}));assert.equal(volatilityDistance({...o,closes:Array(31).fill(100)}),.02);});
test('adaptive wider stops reduce size and never loosen after gains; baseline unaffected',()=>{
 const o=observation(),c=candidate(o),marks=new Map([[c.id,o]]);
 const fixed=openResearchProposal(newPortfolio(100,now),c,marks,100,undefined,now,24,20,1,4);
 const adaptive=openResearchProposal(newPortfolio(100,now),c,marks,100,undefined,now,24,20,1,4,true);
 assert.ok(adaptive.position.qty<fixed.position.qty);assert.ok(adaptive.position.takeProfit!>adaptive.position.entry);assert.ok(fixed.position.takeProfit);
 const p=adaptive.position,d=p.exitPolicy!.distance;
 const quote=(price:number)=>({...o,price,bids:[[price,1000]] as [number,number][],asks:[[price+.01,1000]] as [number,number][]});
 exitSignal(p,quote(p.entry*(1+2.5*d)),false);const stop=p.stop;assert.ok(stop>p.entry);
 exitSignal(p,quote(p.entry*(1+2*d)),false);assert.ok(p.stop>=stop);
 assert.equal(exitSignal(p,quote(stop-.01),false),'adaptive_stop_or_trailing');
 assert.equal(exitSignal(p,quote(p.entry*2),true),'shared_daily_loss_limit');
 assert.equal(exitSignal(p,quote(p.takeProfit!),false),'adaptive_take_profit');
});
test('automatic exit study persists independent positions and invalidates outage evidence',()=>{
 const s=new Store(':memory:');try{const c=candidate(),marks=new Map([[c.id,c.observation]]);applyExitCandidate(s,c,marks,100,now);
 const v=exitStudyView(s) as any;assert.equal(v.baseline.open,1);assert.equal(v.adaptive.open,1);
 applyExitCandidate(s,c,marks,100,now);assert.equal((exitStudyView(s) as any).adaptive.entries,1);
 advanceExitStudy(s,new Map(),now+180000);assert.match(exitStudyView(s).status,/invalidated/);
 const before=JSON.stringify(s.get('exitStudy'));applyExitCandidate(s,{...c,id:'other'},marks,100,now+180000);assert.equal(JSON.stringify(s.get('exitStudy')),before);
 }finally{s.close();}
});

test('new main and research entries cannot omit a take-profit with a zero target setting',()=>{
 const o=observation(),c=candidate(o),marks=new Map([[c.id,o]]);
 const opened=openResearchProposal(newPortfolio(100,now),c,marks,20,undefined,now,0,20,1,4);
 assert.ok(Number.isFinite(opened.position.stop));assert.ok(opened.position.stop<opened.position.entry);
 assert.ok(opened.position.takeProfit!>opened.position.entry);
});
