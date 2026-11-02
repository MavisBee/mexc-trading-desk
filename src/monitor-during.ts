/** Await independent discovery work while serializing all position-monitor mutations. */
export async function monitorDuring<T>(work:Promise<T>,monitor:()=>Promise<void>,interval=5000):Promise<T>{
 let result:{ok:true;value:T}|{ok:false;error:unknown}|undefined;
 const settled=work.then(value=>{result={ok:true,value};},error=>{result={ok:false,error};});
 while(!result){
  let timer:ReturnType<typeof setTimeout>|undefined;
  await Promise.race([settled,new Promise<void>(resolve=>{timer=setTimeout(resolve,interval);})]);
  if(timer)clearTimeout(timer);
  if(!result){try{await monitor();}catch(error){await settled;throw error;}}
 }
 await settled;const final=result as {ok:true;value:T}|{ok:false;error:unknown};
 if(!final.ok)throw final.error;return final.value;
}
