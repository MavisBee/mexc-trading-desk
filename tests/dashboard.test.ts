import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateSettings} from '../src/dashboard';
test('dashboard blocks live switches and excessive allocation',()=>{
  for(const value of [{BOT_DRY_RUN:'false'},{RISK_MAX_POSITION_USDT:'1000001'},{RISK_SIZING_MODE:'unlimited'},{BOT_POLL_INTERVAL_MS:'1'},{RISK_RISK_PERCENT:'NaN'},{DEX_CHAIN_ID:'ethereum\nBOT_DRY_RUN=false'}]) assert.throws(()=>validateSettings(value));
});
test('dashboard accepts bounded settings',()=>{
  assert.deepEqual(validateSettings({RISK_MAX_POSITION_USDT:'2.5',DEX_CHAIN_ID:'ethereum'}),{RISK_MAX_POSITION_USDT:'2.5',DEX_CHAIN_ID:'ethereum'});
});
