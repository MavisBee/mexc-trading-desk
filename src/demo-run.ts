import {DemoAccount} from './demo/account';
import {Store} from './storage';
import {acquireProcessLock} from './process-lock';
export function runDemoScenario(seed=5.4824,store=new Store('data/demo.sqlite')) {
  const release=acquireProcessLock('demo-account');
  try {
    const start=Date.now();const marks={DEMO_SPOT:100,DEMO_FUTURES:100};const account=new DemoAccount(seed);
    account.risk(marks,start);account.open('spot','DEMO_SPOT',1.5,marks,start);account.open('futures','DEMO_FUTURES',1.5,marks,start);
    account.state.pending=['unfilled-demo-order'];account.chargeFunding(0.001);
    const stressed={DEMO_SPOT:80,DEMO_FUTURES:80};const result=account.enforce(stressed,start+1000);
    store.transaction(()=>{store.put('demoAccount',account.state);store.event('demo_liquidation',{...result,synthetic:true});});
    const restored=new DemoAccount(seed,store.get('demoAccount'));
    let reentryBlocked=false;try{restored.open('spot','DEMO_SPOT',0.1,stressed,start+2000);}catch{reentryBlocked=true;}
    const report={time:new Date().toISOString(),mode:'LOCAL SIMULATION — NOT MEXC DEMO API',synthetic:true,startingEquity:seed,dailyBudget:seed*.1,entryEquity:seed-.003,stressedEquity:seed-result.risk.loss,closingEquity:result.equityAfter,fees:account.state.fees,funding:account.state.funding,actions:result.actions,pendingRemaining:account.state.pending.length,positionsRemaining:account.state.positions.length,locked:account.state.risk?.locked,reentryBlocked,passed:result.actions.length===3&&reentryBlocked&&account.state.positions.length===0,note:'Synthetic 20% gap, 0.1% fee per fill and 0.05% slippage per fill. Assumptions, not exchange quotes. Shows why actual loss can exceed 10% before exits fill.'};
    store.put('lastDemoReport',report);store.event('demo_report',report);return report;
  } finally {release();store.close();}
}
if(require.main===module){try{const result=runDemoScenario();const main=new Store();try{main.put('lastDemoReport',result);main.event('demo_report',result);}finally{main.close();}console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=1;}catch{console.error('Local demo failed; no exchange orders were sent.');process.exitCode=1;}}
