import {Store} from '../storage';
import type {Observation} from '../fleet/types';
/** Sampled evidence only: missing intervals remain unknown, never reconstructed. */
export function recordBook(store:Store,o:Observation,now=Date.now()){
 if(!Number.isFinite(o.time)||o.time>now||now-o.time>5000)return;
 store.db.exec('CREATE TABLE IF NOT EXISTS observed_books (id INTEGER PRIMARY KEY, market TEXT NOT NULL, time INTEGER NOT NULL, received INTEGER NOT NULL, source TEXT NOT NULL, book TEXT NOT NULL); CREATE INDEX IF NOT EXISTS observed_books_market ON observed_books(market,time)');
 const last=store.db.prepare('SELECT time FROM observed_books WHERE market=? ORDER BY time DESC LIMIT 1').get(o.market.id);
 if(last&&o.time-Number(last.time)<10000)return;
 store.transaction(()=>{
  store.db.prepare('INSERT INTO observed_books(market,time,received,source,book) VALUES (?,?,?,?,?)').run(o.market.id,o.time,now,o.source??'REST',JSON.stringify({bids:o.bids.slice(0,20),asks:o.asks.slice(0,20)}));
  store.db.exec('DELETE FROM observed_books WHERE id <= (SELECT max(id)-20000 FROM observed_books)');
 });
 store.put('bookEvidence',{time:now,mode:'Sampled top-20 books, at most once per coin per 10 seconds; latest 20,000 samples retained. Gaps and pre-installation books are unknown.'});
}
