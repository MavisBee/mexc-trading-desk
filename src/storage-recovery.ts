import {createServer} from 'node:http';
export function isStorageFull(error:unknown){return !!error&&typeof error==='object'&&'errcode' in error&&error.errcode===13;}
/** Keeps the container available for authenticated hosting-console recovery. No DB writes or worker. */
export function storageRecoveryServer(port:number,host:string){
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','text/plain; charset=utf-8');
  res.statusCode=req.url==='/healthz'?200:503;
  res.end(req.url==='/healthz'?'Recovery service running':'Storage recovery required. Trading and research are stopped. Use the hosting console to back up and recover storage.');
 });
 server.listen(port,host);return server;
}
