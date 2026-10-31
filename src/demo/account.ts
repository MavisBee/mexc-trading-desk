import {assessAccountRisk,type AccountRiskState} from '../risk/account-wide';
export interface DemoPosition {id:string;market:'spot'|'futures';symbol:string;quantity:number;entry:number;}
export interface DemoState {cash:number;positions:DemoPosition[];pending:string[];fees:number;funding:number;risk?:AccountRiskState;}
export class DemoAccount {
  state:DemoState;
  constructor(seed=5.4824,saved?:DemoState){if(!Number.isFinite(seed)||seed<=0)throw Error('Invalid demo seed');this.state=saved?structuredClone(saved):{cash:seed,positions:[],pending:[],fees:0,funding:0};}
  private mark(symbol:string,marks:Record<string,number>){const p=marks[symbol];if(!Number.isFinite(p)||p<=0)throw Error('Missing valid demo mark');return p;}
  equity(marks:Record<string,number>){return this.state.cash+this.state.positions.reduce((total,p)=>total+(p.market==='spot'?this.mark(p.symbol,marks)*p.quantity:(this.mark(p.symbol,marks)-p.entry)*p.quantity),0);}
  risk(marks:Record<string,number>,time:number,now=time){const result=assessAccountRisk(this.state.risk,{time,equity:this.equity(marks),complete:true,reconciled:true,permissionsSafe:true,flat:this.state.positions.length===0&&this.state.pending.length===0},[],now);this.state.risk=result.state;return result;}
  open(market:'spot'|'futures',symbol:string,notional:number,marks:Record<string,number>,time:number){
    if(!this.risk(marks,time).allowEntry)throw Error('Demo entry blocked');
    if(!['spot','futures'].includes(market)||!Number.isFinite(notional)||notional<=0||notional>5)throw Error('Invalid demo order');
    const fill=this.mark(symbol,marks)*1.0005;const fee=notional*0.001;
    const reserved=this.state.positions.filter(p=>p.market==='futures').reduce((s,p)=>s+p.quantity*p.entry,0);
    if(notional+fee>this.state.cash-reserved)throw Error('Insufficient unreserved demo funds');
    if(market==='spot')this.state.cash-=notional;this.state.cash-=fee;this.state.fees+=fee;
    const position={id:'demo-'+(this.state.positions.length+1),market,symbol,quantity:notional/fill,entry:fill};this.state.positions.push(position);return position;
  }
  chargeFunding(amount:number){if(!Number.isFinite(amount)||amount<0)throw Error('Invalid simulated funding');this.state.cash-=amount;this.state.funding+=amount;}
  enforce(marks:Record<string,number>,time:number){const risk=this.risk(marks,time);const actions:string[]=[];
    if(risk.closeExposure){
      if(this.state.pending.length){actions.push('cancel '+this.state.pending.length+' simulated pending order(s)');this.state.pending=[];}
      for(const p of this.state.positions){const fill=this.mark(p.symbol,marks)*0.9995,fee=fill*p.quantity*0.001;
        this.state.cash+=(p.market==='spot'?fill:p.entry===0?0:fill-p.entry)*p.quantity-fee;this.state.fees+=fee;actions.push('close simulated '+p.market+' '+p.symbol);}
      this.state.positions=[];
    }
    return {risk,actions,equityAfter:this.equity(marks)};
  }
}
