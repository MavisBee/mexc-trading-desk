// Simulation only. No HTTP client or live transfer capability.
export interface DemoWallets {SPOT:number;FUTURES:number;}
export function simulateOwnWalletTransfer(wallets:DemoWallets,input:unknown,available:number,allowEntry:boolean):DemoWallets {
  if(!allowEntry)throw Error('Transfers blocked by risk gate');
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid transfer');
  const p=input as Record<string,unknown>;
  if(Object.keys(p).sort().join(',')!=='amount,asset,fromAccountType,toAccountType')throw Error('Unexpected transfer fields');
  const from=p.fromAccountType,to=p.toAccountType;
  if(!((from==='SPOT'&&to==='FUTURES')||(from==='FUTURES'&&to==='SPOT'))||p.asset!=='USDT')throw Error('Only own SPOT/FUTURES USDT transfers allowed');
  const amount=p.amount;
  if(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||!Number.isFinite(available)||available<0||Object.values(wallets).some(v=>!Number.isFinite(v)||v<0)||amount>Math.min(available,wallets[from]))throw Error('Insufficient available funds or invalid amount');
  return {...wallets,[from]:wallets[from]-amount,[to]:wallets[to]+amount};
}
