// Fixed precision accounting. Never round exchange ledger values through binary floats.
export const SCALE=10n**18n;
export function decimal(value:string):bigint{if(typeof value!=='string'||!/^[-+]?\d+(\.\d{1,18})?$/.test(value)||value.length>80)throw Error('Invalid decimal evidence');const negative=value.startsWith('-'),[whole,fraction='']=value.replace(/^[-+]/,'').split('.');return (BigInt(whole)*SCALE+BigInt(fraction.padEnd(18,'0')))*(negative?-1n:1n);}
export function format(value:bigint){const sign=value<0n?'-':'',v=value<0n?-value:value,f=(v%SCALE).toString().padStart(18,'0').replace(/0+$/,'');return sign+(v/SCALE).toString()+(f?'.'+f:'');}
