import {test} from 'node:test';import assert from 'node:assert/strict';import {Store} from '../src/storage';import {profitCalendar} from '../src/calendar';
test('calendar uses Lagos dates, distinguishes gaps and includes costs without double counting',()=>{
 const s=new Store(':memory:');const day=new Date().toISOString().slice(0,10);const insert=(time:string,kind:string,p:unknown)=>s.db.prepare('INSERT INTO events(time,kind,payload) VALUES (?,?,?)').run(day+'T'+time+'Z',kind,JSON.stringify(p));
 insert('22:59:00','fleet_equity',{equity:5});insert('23:00:00','fleet_equity',{equity:5.2});insert('23:01:00','fleet_close',{pnl:.15,fee:.01});insert('23:01:01','fleet_funding',{amount:.02});insert('23:05:00','fleet_equity',{equity:5.1});
 const days=profitCalendar(s).days;assert.equal(days.length,2);assert.equal(days[0].change,0);assert.equal(days[0].gaps,true);assert.equal(days[1].opening,5);assert.ok(Math.abs(days[1].change-.1)<1e-9);assert.equal(days[1].realized,.15);assert.equal(days[1].fees,.01);assert.equal(days[1].funding,.02);assert.equal(days[1].gaps,true);s.close();
});
test('empty calendar does not invent zero-profit days',()=>{const s=new Store(':memory:');assert.deepEqual(profitCalendar(s).days,[]);s.close();});
