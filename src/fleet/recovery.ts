// Entry-only gate: protective monitoring must continue while warming up.
export class EntryRecovery {
 private since:number; private scans=0;
 constructor(now:number){this.since=now;}
 fail(now:number){this.since=now;this.scans=0;}
 sample(healthy:boolean,now:number){if(!healthy)this.fail(now);else this.scans++;return this.view(now);}
 view(now:number){return {ready:this.scans>=2&&now-this.since>=300000,since:this.since,healthyScans:this.scans,remainingMs:Math.max(0,300000-(now-this.since)),message:'New entries require five minutes of observation and two healthy scans after startup or a data failure. Existing positions remain monitored.'};}
}
