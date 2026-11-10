import {countDecision} from './decision-summary';
import {observeMarketChange} from './fleet/market-change';
import {advanceCapStudy,runCapStudy,capMarkets} from './research/cap-study';
import {SpotStream} from './fleet/spot-stream';
import {recordBook} from './research/books';
import {audited,EvidencePersistenceError} from './research/audit';
import {advanceComparison,compareDecision,comparisonMarkets} from './research/comparison';
import {FuturesStream} from './fleet/stream';
import {strategyPause} from './learning';
import {chooseLeverage} from './fleet/leverage';
import {refreshLearning,learnedExit} from './learning';
import {saveSettings} from './runtime-settings';
import {EntryRecovery} from './fleet/recovery';
import {recoverFlatFunding} from './fleet/funding-recovery';
import {reviewTrade,recordReviewOutcome,approvalApplies} from './ai/trade-review';
import {riskDay} from './risk/daily';
import {allocationPlan} from './fleet/allocation';
import './env';
import {monitorDuring} from './monitor-during';
import {advanceSelectedTickets,selectTickets,selectedMarkets,recordResearchRuntime,reviewSelectedGaps} from './selected-tickets';
import {recordCounterfactuals} from './counterfactual';
import {Store} from './storage';
import {acquireProcessLock} from './process-lock';
import {installShutdownHandlers,isShuttingDown} from './signals';
import {sleep} from './backoff';
import {PublicData,observe} from './fleet/data';
import {catalog,scanMarkets,scanOpportunities,type Catalog} from './fleet/scanners';
import {newPortfolio,validatePortfolio,equity,riskCheck as coreRisk,openProposal as coreOpen,closePosition as coreClose,exitSignal as coreExit,updateFunding as coreFunding,fresh,type FleetPortfolio} from './fleet/portfolio';
import type {Candidate,Observation,Worker} from './fleet/types';
import {evaluate as coreEvaluate} from './fleet/strategy';
import {recordConnection} from './connectivity';
const workers:Worker[]=['spot-scout','futures-scout','opportunity-scout'];
export async function runFleet(once=process.argv.includes('--once')){
 if(process.env.BOT_DRY_RUN==='false')throw Error('Three-worker fleet is paper-only');
 const release=acquireProcessLock('paper-bot');const store=new Store();const client=new PublicData(fetch,(source,path,ok)=>recordConnection(store,source,path,ok));
 let persistenceFailed=false;
 const record=<T>(fn:()=>T):T=>{try{return fn();}catch(e){if(e instanceof EvidencePersistenceError)persistenceFailed=true;throw e;}};
 const openProposal=(...a:Parameters<typeof coreOpen>)=>record(()=>audited(store,'openProposal',...a));
 const closePosition=(...a:Parameters<typeof coreClose>)=>record(()=>audited(store,'closePosition',...a));
 const exitSignal=(...a:Parameters<typeof coreExit>)=>record(()=>audited(store,'exitSignal',...a));
 const updateFunding=(...a:Parameters<typeof coreFunding>)=>record(()=>audited(store,'updateFunding',...a));
 const riskCheck=(...a:Parameters<typeof coreRisk>)=>record(()=>audited(store,'riskCheck',...a));
 const evaluate=(...a:Parameters<typeof coreEvaluate>)=>record(()=>audited(store,'evaluate',a[0],a[1],a[2]??Date.now()));
 const quoteCache=new Map<string,Observation>();
 const stream=new FuturesStream(value=>store.put('marketStream',value));
 const spotStream=new SpotStream(value=>store.put('spotMarketStream',value));
 const fastObserve=async(m:Observation['market'],volume:number)=>{const old=quoteCache.get(m.id),live=old?(m.venue==='spot'?spotStream:stream).observation(old):undefined;if(live){recordBook(store,live);observeMarketChange(store,[live]);return live;}const o=await observe(client,m,volume);quoteCache.set(m.id,o);recordBook(store,o);observeMarketChange(store,[o]);return o;};
 try{
  const legacy=store.get<{equity:number;position?:unknown}>('paper');if(!store.get('fleetPortfolio')&&legacy?.position)throw Error('Close or review the legacy paper position before starting the fleet');
  let portfolio=store.get<FleetPortfolio>('fleetPortfolio')??newPortfolio(legacy?.equity??Number(process.env.PAPER_EQUITY_USDT??5));validatePortfolio(portfolio);
  // User-requested trailing-only baseline for new entries. Preserve existing exits.
  if(!store.get('trailingBaselineV1')){saveSettings({PAPER_TAKE_PROFIT_PERCENT:'0'});process.env.PAPER_TAKE_PROFIT_PERCENT='0';store.put('trailingBaselineV1',true);store.event('settings_updated',{reason:'New entries use trailing-only baseline; validated paper research may select a tested exit target. Existing positions retain their exits.'});}
  if(!portfolio.entryDays){portfolio.entryDays={};const rows=store.db.prepare("SELECT time FROM events WHERE kind='fleet_open'").all();for(const r of rows){const day=riskDay(new Date(String(r.time)));portfolio.entryDays[day]=(portfolio.entryDays[day]??0)+1;}if(rows.length<portfolio.entered.length)portfolio.entryDays[riskDay()]=Math.max(4,portfolio.entryDays[riskDay()]??0);store.put('fleetPortfolio',portfolio);}
  let round=store.get<number>('fleetRound')??0,cat:Catalog|undefined;let previousKeys=store.get<Record<string,string>>('fleetDecisionKeys')??{};
  let stats=store.get<Record<Worker,{evaluated:number;proposals:number;blocked:number}>>('fleetStats')??Object.fromEntries(workers.map(w=>[w,{evaluated:0,proposals:0,blocked:0}])) as Record<Worker,{evaluated:number;proposals:number;blocked:number}>;
  for(const worker of workers)stats[worker]??={evaluated:0,proposals:0,blocked:0};
  const saveStatus=(status:string,details:Record<string,unknown>={})=>store.put('fleetStatus',{status,time:Date.now(),round,workers,stats,...details});
  const recovery=new EntryRecovery(Date.now());let lastPass=Date.now();store.put('entryRecovery',recovery.view(Date.now()));
  let unavailable=store.get<{status:string}>('fleetStatus')?.status==='data unavailable';
  const previousHeartbeat=store.get<number>('fleetHeartbeat');
  if(previousHeartbeat&&Date.now()-previousHeartbeat>120000)store.event('monitoring_gap',{reason:'Worker was not observed during this interval. Cause unknown; no missing prices or fills reconstructed.',from:previousHeartbeat,to:Date.now(),durationMs:Date.now()-previousHeartbeat});
  const persist=(fn:()=>void)=>{if(persistenceFailed)throw Error('Fleet evidence persistence failure');try{store.transaction(fn);}catch{persistenceFailed=true;throw Error('Fleet persistence failure');}};
  const monitor=async()=>{
   if(isShuttingDown())return;
   const started=Date.now(),marks=new Map<string,Observation>(),events:{kind:string;payload:Record<string,unknown>}[]=[];
   try{advanceSelectedTickets(store,[]);}catch{persistenceFailed=true;throw Error('Research persistence failed');}
   const researchMarkets=selectedMarkets(store);
   const markets=new Map([...portfolio.positions.map(p=>({market:p.market,volume24:cat?.volumes[p.market.id]??0})),...researchMarkets,...comparisonMarkets(store),...capMarkets(store)].map(p=>[p.market.id,p]));
   const observations=await Promise.allSettled([...markets.values()].map(p=>fastObserve(p.market,cat?.volumes[p.market.id]??p.volume24)));
   for(const id of quoteCache.keys())if(!markets.has(id))quoteCache.delete(id);
   spotStream.watch([...quoteCache.values()]);
   stream.watch([...markets.keys()].map(id=>quoteCache.get(id)).filter((o):o is Observation=>!!o));
   if(observations.some(r=>r.status==='rejected')){recovery.fail(Date.now());store.put('entryRecovery',recovery.view(Date.now()));}
   for(const r of observations)if(r.status==='fulfilled')marks.set(r.value.market.id,r.value);
   try{advanceCapStudy(store,marks);advanceComparison(store,marks);advanceSelectedTickets(store,[...marks.values()]);recordResearchRuntime(store);store.put('selectedResearchMonitor',{time:Date.now(),requested:researchMarkets.length,valid:researchMarkets.filter(p=>marks.has(p.market.id)).length});}catch{persistenceFailed=true;throw Error('Research persistence failed');}
   for(const p of portfolio.positions){const o=marks.get(p.market.id);if(fresh(o,Date.now())){const amount=updateFunding(portfolio,p,o,Date.now());if(amount)events.push({kind:'fleet_funding',payload:{symbol:p.market.symbol,amount,reason:'Estimated funding during protective check'}});}}
   if(portfolio.positions.every(p=>fresh(marks.get(p.market.id),Date.now())))riskCheck(portfolio,marks,Date.now());
   for(const p of [...portfolio.positions]){const o=marks.get(p.market.id);if(!fresh(o,Date.now()))continue;const oldStop=p.stop,reason=exitSignal(p,o,portfolio.risk?.locked===true);if(oldStop!==p.stop)events.push({kind:'fleet_stop_moved',payload:{symbol:p.market.symbol,oldStop,stop:p.stop,reason:'Protective check tightened stop'}});if(reason){try{events.push({kind:'fleet_close',payload:closePosition(portfolio,p,o,reason)});}catch{p.exitReason=reason;events.push({kind:'fleet_exit_blocked',payload:{symbol:p.market.symbol,reason:'Insufficient executable depth'}});}}}
   persist(()=>{store.put('fleetPortfolio',portfolio);const view=store.get<any>('fleetView');if(view){let value:number|null=null;try{value=equity(portfolio,marks,Date.now());}catch{}store.put('fleetView',{...view,monitorTime:Date.now(),equity:value,portfolio,positions:portfolio.positions.map(p=>{const o=marks.get(p.market.id),valid=fresh(o,Date.now());return {...p,currentPrice:valid?o.price:null,unrealized:valid?(o.price-p.entry)*p.qty*(p.side==='long'?1:-1):null};})});}store.put('protectiveMonitor',{started,completed:Date.now(),targetMs:2000,positions:portfolio.positions.length,validQuotes:marks.size,failures:observations.filter(r=>r.status==='rejected').length});for(const e of events)store.event(e.kind,e.payload);});
  };
  await monitor();
  do{
   try{
    if(Date.now()-lastPass>120000)recovery.fail(Date.now());
    store.put('fleetHeartbeat',Date.now());saveStatus('scanning',{message:'Three workers collecting public evidence. One shared paper ledger.'});
    await recoverFlatFunding(store,portfolio,client);
    refreshLearning(store);
    const marks=new Map<string,Observation>();const events:{kind:string;payload:Record<string,unknown>}[]=[];
    // Position monitoring takes priority over finding new entries.
    for(const p of portfolio.positions){try{marks.set(p.market.id,await observe(client,p.market,cat?.volumes[p.market.id]??0));}catch{events.push({kind:'fleet_monitor_blocked',payload:{symbol:p.market.symbol,reason:'No fresh position mark; new entries blocked'}});}}
    let fullyMarked=portfolio.positions.every(p=>fresh(marks.get(p.market.id),Date.now()));
    for(const p of portfolio.positions){const o=marks.get(p.market.id);if(fresh(o,Date.now())){const charge=updateFunding(portfolio,p,o,Date.now());if(charge)events.push({kind:'fleet_funding',payload:{symbol:p.market.symbol,amount:charge,reason:'Estimated funding from last observed rate'}});}}
    if(fullyMarked)riskCheck(portfolio,marks,Date.now());
    for(const p of [...portfolio.positions]){const o=marks.get(p.market.id);if(!fresh(o,Date.now()))continue;const oldStop=p.stop;const reason=exitSignal(p,o,portfolio.risk?.locked===true);if(p.stop!==oldStop)events.push({kind:'fleet_stop_moved',payload:{symbol:p.market.symbol,reason:'Paper stop tightened; never loosened',oldStop,stop:p.stop}});if(reason){try{events.push({kind:'fleet_close',payload:closePosition(portfolio,p,o,reason)});}catch{p.exitReason=reason;events.push({kind:'fleet_exit_blocked',payload:{symbol:p.market.symbol,reason:'Exit depth unavailable; position remains open'}});}}}
    // Persist exits before slower scouting. A crash cannot resurrect a completed paper exit.
    persist(()=>{store.put('fleetPortfolio',portfolio);for(const e of events)store.event(e.kind,e.payload);});events.length=0;
    // Catalog failure must not prevent checking protective exits on existing positions.
    if(!cat||Date.now()-cat.time>300000)cat=await monitorDuring(catalog(client),monitor);
    // Solana scout is disabled. Third worker checks MEXC-listed memes and other liquid tokens.
    const recordScan=(items:Candidate[])=>{try{recordCounterfactuals(store,items);}catch{persistenceFailed=true;throw Error("Research persistence failed");}return items;};
    const scans=await monitorDuring(Promise.allSettled([scanMarkets(client,cat,'spot-scout',round).then(recordScan),scanMarkets(client,cat,'futures-scout',round).then(recordScan),scanOpportunities(client,cat,round).then(recordScan)]),monitor);
    if(persistenceFailed)throw Error("Research persistence failed");
    const candidates:Candidate[]=scans.flatMap((r,i)=>r.status==='fulfilled'?r.value:[{worker:workers[i],id:workers[i]+':error',symbol:'Data unavailable',time:Date.now(),score:0,side:'long' as const,eligible:false,reasons:['worker_data_source_unavailable']}]);
      await monitorDuring(reviewSelectedGaps(store,client),monitor);
      const healthy=fullyMarked&&scans.every(r=>r.status==='fulfilled')&&candidates.length>0&&candidates.every(c=>!!c.observation&&fresh(c.observation,Date.now()));
      const entryRecovery=recovery.sample(healthy,Date.now());store.put('entryRecovery',entryRecovery);
      try{if(entryRecovery.ready)selectTickets(store,candidates);}catch{persistenceFailed=true;throw Error('Research persistence failed');}
    // Re-mark held positions after scanning; an old quote cannot approve spending.
    for(const p of portfolio.positions){try{marks.set(p.market.id,await observe(client,p.market,cat.volumes[p.market.id]??0));}catch{marks.delete(p.market.id);}}
    fullyMarked=portfolio.positions.every(p=>fresh(marks.get(p.market.id),Date.now()));
    if(fullyMarked)riskCheck(portfolio,marks,Date.now());
    // Check protective exits again after scouting before allocating any new exposure.
    for(const p of [...portfolio.positions]){const o=marks.get(p.market.id);if(!fresh(o,Date.now()))continue;const oldStop=p.stop;const reason=exitSignal(p,o,portfolio.risk?.locked===true);if(p.stop!==oldStop)events.push({kind:'fleet_stop_moved',payload:{symbol:p.market.symbol,reason:'Paper stop tightened; never loosened',oldStop,stop:p.stop}});if(reason){try{events.push({kind:'fleet_close',payload:closePosition(portfolio,p,o,reason)});}catch{p.exitReason=reason;events.push({kind:'fleet_exit_blocked',payload:{symbol:p.market.symbol,reason:'Exit depth unavailable; position remains open'}});}}}
    persist(()=>{store.put('fleetPortfolio',portfolio);for(const e of events)store.event(e.kind,e.payload);});events.length=0;
    observeMarketChange(store,candidates.map(c=>c.observation).filter((o):o is Observation=>!!o));
    const approved=candidates.filter(c=>c.eligible).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
    const researchCandidates=structuredClone(approved);
    const adaptive=process.env.RISK_SIZING_MODE==='adaptive';
    const plan=adaptive&&fullyMarked?allocationPlan(portfolio,approved,equity(portfolio,marks,Date.now())):undefined;
    if(plan)store.put('allocationPlan',{...plan,time:Date.now()});
    for(const c of approved){
     let aiReviewId:string|undefined;
     if(adaptive&&(!plan||!plan.ids.includes(c.id)||plan.allocationPercent<=0))continue;
     try{
      if(!recovery.view(Date.now()).ready)throw Error('Shared restart recovery: observe before entering');
      if(Date.now()-c.time>60000)throw Error('Candidate expired; wait for a new scan');
      if(!fullyMarked)throw Error('Shared portfolio valuation incomplete');
      const pause=strategyPause(store,c);if(pause)throw Error(pause);
      const exitPolicy=learnedExit(store,c.id,Number(process.env.PAPER_TAKE_PROFIT_PERCENT??24));
      // Preflight on an isolated copy avoids spending AI credit on an impossible order.
      const leveragePolicy=chooseLeverage(store,c.observation!.market,exitPolicy.takeProfit);
      const initial=openProposal(structuredClone(portfolio),c,marks,plan?.allocationPercent??Number(process.env.RISK_RISK_PERCENT??1),plan?plan.perTrade/(1+c.observation!.market.fee):process.env.RISK_SIZING_MODE==='fixed'?Number(process.env.RISK_MAX_POSITION_USDT):undefined,Date.now(),exitPolicy.takeProfit,adaptive?20:0,leveragePolicy.leverage);
      const review=await monitorDuring(reviewTrade(store,c,portfolio,{equity:equity(portfolio,marks,Date.now()),budget:initial.position.margin+initial.fill.fee,leverage:leveragePolicy.leverage}),monitor);aiReviewId=review.id;
      if(review.status!=='valid'){recordReviewOutcome(store,review.id,'AI unavailable: '+review.reason);throw Error('Candidate AI review unavailable');}
      if(Date.now()>review.expires)throw Error('Candidate AI approval expired');
      // Refresh and rescore immediately before a simulated order, never execute stale scan quotes.
      const o=await observe(client,c.observation!.market,cat.volumes[c.observation!.market.id]??0);const proposal=evaluate(c.worker,o);marks.set(o.market.id,o);
      if(proposal.side!==c.side||o.candle!==c.observation!.candle)throw Error('Candidate direction or candle changed; wait for a new scan');
      if(!recovery.view(Date.now()).ready)throw Error('Shared recovery restarted during AI review');
      if(Date.now()>review.expires)throw Error('Candidate AI approval expired after fresh observation');
      compareDecision(store,proposal,review.decision,review.id,marks,{seed:equity(portfolio,marks,Date.now()),allocation:plan?.allocationPercent??Number(process.env.RISK_RISK_PERCENT??1),cap:plan?plan.perTrade/(1+o.market.fee):process.env.RISK_SIZING_MODE==='fixed'?Number(process.env.RISK_MAX_POSITION_USDT):undefined,reserve:adaptive?20:0,takeProfit:exitPolicy.takeProfit,leverage:leveragePolicy.leverage,tokens:review.tokens});
      if(review.decision!=='take'){recordReviewOutcome(store,review.id,'AI '+review.decision+': '+review.reason);throw Error('Candidate AI review: '+review.decision);}
      const freshPause=strategyPause(store,proposal);if(freshPause)throw Error(freshPause);
      if(!approvalApplies(review,proposal))throw Error('Candidate AI approval expired or fresh evidence no longer qualifies');
      if(chooseLeverage(store,o.market,exitPolicy.takeProfit).leverage!==leveragePolicy.leverage)throw Error('Candidate leverage approval changed or expired');
      const result=openProposal(portfolio,proposal,marks,plan?.allocationPercent??Number(process.env.RISK_RISK_PERCENT??1),plan?plan.perTrade/(1+o.market.fee):process.env.RISK_SIZING_MODE==='fixed'?Number(process.env.RISK_MAX_POSITION_USDT):undefined,Date.now(),exitPolicy.takeProfit,adaptive?20:0,leveragePolicy.leverage);
      recordReviewOutcome(store,review.id,'paper_filled',result.position.id);
      events.push({kind:'fleet_open',payload:{exitPolicy,leveragePolicy,leverage:result.position.leverage,margin:result.position.margin,positionId:result.position.id,aiReviewId:review.id,worker:c.worker,symbol:o.market.symbol,venue:o.market.venue,side:proposal.side,score:proposal.score,...result.fill,reason:result.reason}});
      if(result.transfer)events.push({kind:'fleet_paper_transfer',payload:{amount:result.transfer,to:o.market.venue,reason:'Simulated own-wallet funding; no real transfer'}});
      c.score=proposal.score;c.time=proposal.time;c.observation=o;c.reasons=['paper_entry_filled'];
      persist(()=>{store.put('fleetPortfolio',portfolio);for(const e of events)store.event(e.kind,e.payload);});events.length=0;
     }catch(e){if(persistenceFailed)throw e;if(aiReviewId)recordReviewOutcome(store,aiReviewId,'No fill: '+(e instanceof Error?e.message:'validation failed'));c.eligible=false;c.reasons.push(e instanceof Error&&/^(Shared|Candidate|Three|Same|Already|Spot|Missing|Exchange|Insufficient|Invalid allocation)/.test(e.message)?e.message:'fresh_execution_evidence_unavailable');}
    }
    try{await monitorDuring(runCapStudy(store,researchCandidates,portfolio.seed,async c=>evaluate(c.worker,await observe(client,c.observation!.market,cat!.volumes[c.id]??0)),()=>recovery.view(Date.now()).ready),monitor);}catch{store.event('cap_study_error',{reason:'Research comparison did not complete; no real orders are possible.'});}
    for(const c of candidates){countDecision(store,c);stats[c.worker].evaluated++;if(c.eligible)stats[c.worker].proposals++;else stats[c.worker].blocked++;const key=JSON.stringify([c.eligible,c.reasons,c.side]);if(previousKeys[c.id]!==key){events.push({kind:'fleet_decision',payload:{worker:c.worker,symbol:c.symbol,score:c.score,side:c.side,eligible:c.eligible,reasons:c.reasons,evidence:c.evidence??{},reason:c.reasons.join(' · ')}});previousKeys[c.id]=key;}}
    // Bound dedup state to the active sample; all underlying decisions remain journaled.
    if(Object.keys(previousKeys).length>1000)previousKeys=Object.fromEntries(candidates.map(c=>[c.id,previousKeys[c.id]]));
    let value:number|null=null;try{value=equity(portfolio,marks,Date.now());}catch{}
    const positionViews=portfolio.positions.map(p=>{const o=marks.get(p.market.id),valid=fresh(o,Date.now());return {...p,currentPrice:valid?o.price:null,unrealized:valid?(o.price-p.entry)*p.qty*(p.side==='long'?1:-1):null};});
    round++;
    persist(()=>{
     store.put('fleetPortfolio',portfolio);store.put('fleetRound',round);store.put('fleetStats',stats);store.put('fleetDecisionKeys',previousKeys);
     store.put('fleetView',{time:Date.now(),equity:value,portfolio,positions:positionViews,candidates,stats,round,allocation:plan?.allocationPercent??Number(process.env.RISK_RISK_PERCENT??1),allocationPlan:plan??null,coverage:{spot:cat!.spot.length,futures:cat!.futures.length,dex:'Exact MEXC EVM address context for listed opportunity markets; Solana disabled'},assumptions:'Paper only. Metadata fee estimates, observed depth, 0.05% additional slippage, estimated funding. Leverage 1–5x only after funded research gates. Conservative paper margin guard; no exchange liquidation, latency or queue model.'});
     if(value!==null)store.event('fleet_equity',{equity:value});for(const e of events)store.event(e.kind,e.payload);saveStatus(value===null?'valuation blocked':'waiting',{message:'Scan complete. Waiting for next cycle; real orders remain disabled.'});
    });
    console.log(JSON.stringify({round,equity:value,positions:portfolio.positions.length,candidates:candidates.length,live:false}));
    lastPass=Date.now();unavailable=false;
   }catch{
    if(persistenceFailed)throw Error('Fleet persistence failure; restart requires reviewing the ledger');
    recovery.fail(Date.now());store.put('entryRecovery',recovery.view(Date.now()));
    saveStatus('data unavailable',{message:'Cycle stopped: market data could not be validated. Retrying without new entries.'});if(!unavailable)store.event('fleet_cycle_blocked',{reason:'Cycle data unavailable; no new entries until validated'});unavailable=true;if(once)throw Error('Fleet cycle failed');
   }
   if(once||isShuttingDown())break;await monitorDuring(sleep(Math.max(60000,Number(process.env.BOT_POLL_INTERVAL_MS??60000))),monitor,2000);
  }while(!isShuttingDown());
 }finally{spotStream.close();stream.close();store.close();release();}
}
if(require.main===module){installShutdownHandlers(()=>{});void runFleet().catch(error=>{
 const message=error instanceof Error?error.message:'';
 const reason=message.includes('process is already running')?'Existing worker lock blocks startup':message.includes('process lock')?'Worker lock needs verification':message.includes('disk is full')?'Database or disk is full':message.includes('persistence')?'Ledger persistence failed':message.includes('legacy paper position')?'Legacy position needs review':message.includes('portfolio')?'Portfolio validation failed':'Worker startup or monitoring failed';
 console.error('Fleet stopped safely: '+reason);
 try{const diagnostic=new Store();try{diagnostic.put('fleetFailure',{time:Date.now(),reason});}finally{diagnostic.close();}}catch{}
 process.exitCode=1;
});}
