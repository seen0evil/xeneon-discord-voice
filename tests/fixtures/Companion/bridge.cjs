// TEST HARNESS no network, IPC, authorization or settings
const rl=require('node:readline').createInterface({input:process.stdin});
const say=v=>process.stdout.write(JSON.stringify(v)+'\n');
const id='1234'.repeat(8);
rl.on('line',line=>{
 const r=JSON.parse(line.replace(/^\uFEFF/,''));
 if(r.cmd==='stop')return process.exit(0);
 if(r.cmd==='approve' && r.id===id){
  say({type:'pairEnded',id,reason:'consumed'});
  say({type:'status',state:'connected',message:'Ready'});
  return;
 }
 if(r.clientId!=='123456789012345678' || r.key!=='1234567890abcdef1234' || !r.silent)process.exit(10);
 say({type:'status',state:'busy',message:'Another listener is present.'});
 say({type:'pair',id,code:'002131'});
});
