import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export const settingKeys = ['BOT_POLL_INTERVAL_MS','RISK_SIZING_MODE','RISK_MAX_POSITION_USDT','RISK_RISK_PERCENT','PAPER_TAKE_PROFIT_PERCENT','DEX_CHAIN_ID','DEX_TOKEN_ADDRESS'] as const;
export function validateSettings(data: unknown): Record<string,string> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid settings object');
  const output: Record<string,string> = {};
  for (const [key,value] of Object.entries(data)) {
    if (!(settingKeys as readonly string[]).includes(key)) throw Error('Unknown setting');
    if (typeof value !== 'string' && typeof value !== 'number') throw Error('Invalid setting type');
    const s=String(value).trim();
    if (s.length>180 || /[\r\n#]/.test(s)) throw Error('Invalid setting');
    if(key==='BOT_POLL_INTERVAL_MS'&&(!Number.isInteger(Number(s))||Number(s)<5000||Number(s)>300000)) throw Error('Poll interval must be 5000–300000 ms');
    if(key==='RISK_SIZING_MODE'&&!['adaptive','equity','fixed'].includes(s))throw Error('Invalid sizing mode');
    if(key==='RISK_MAX_POSITION_USDT'&&(!Number.isFinite(Number(s))||Number(s)<=0||Number(s)>1000000)) throw Error('Paper position cap must be above 0 and at most 1000000 USDT');
    if(key==='RISK_RISK_PERCENT'&&(!Number.isFinite(Number(s))||Number(s)<0.1||Number(s)>100)) throw Error('Allocation must be 0.1–100 percent');
    if(key==='PAPER_TAKE_PROFIT_PERCENT'&&(!s||!Number.isFinite(Number(s))||Number(s)<0||Number(s)>90))throw Error('Invalid take-profit percentage');
    if(key.startsWith('DEX_')&&s&&!/^[a-zA-Z0-9_-]+$/.test(s)) throw Error('Invalid DEX identity');
    output[key]=s;
  }
  return output;
}
export function loadSettings(dir='data') {
  const defaults:Record<string,string>={BOT_POLL_INTERVAL_MS:'5000',RISK_SIZING_MODE:'equity',RISK_MAX_POSITION_USDT:'5',RISK_RISK_PERCENT:'1',PAPER_TAKE_PROFIT_PERCENT:'24',DEX_CHAIN_ID:'',DEX_TOKEN_ADDRESS:''};
  for(const k of settingKeys) if(process.env[k]!==undefined) defaults[k]=process.env[k]!;
  const file=join(dir,'settings.json');
  const overrides=existsSync(file)?validateSettings(JSON.parse(readFileSync(file,'utf8'))):{};
  return validateSettings({...defaults,...overrides});
}
export function saveSettings(input:unknown,dir='data') {
  const merged={...loadSettings(dir),...validateSettings(input)};
  if(Boolean(merged.DEX_CHAIN_ID)!==Boolean(merged.DEX_TOKEN_ADDRESS)) throw Error('Set both DEX fields, or leave both blank');
  mkdirSync(dir,{recursive:true});
  const file=join(dir,'settings.json');
  writeFileSync(file+'.tmp',JSON.stringify(merged,null,2),{mode:0o600});renameSync(file+'.tmp',file);
  return merged;
}
export function applyRuntimeSettings() {Object.assign(process.env,loadSettings());}
