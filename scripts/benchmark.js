// Run against an isolated local server; never modify the team's demo database.
const {spawn}=require('node:child_process'); const {once}=require('node:events');
const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path');
const WS=require('ws'); const {performance}=require('node:perf_hooks');
const {openDatabase}=require('../server/database'); const {createDeliveryService}=require('../server/delivery'); const {createMetrics}=require('../server/metrics');
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'chat-bench-')); const port=process.env.BENCH_PORT||'3100'; const base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['server/index.js'],{env:{...process.env,MEMBER2_MEMORY:'0',PORT:port,CHAT_DB:path.join(dir,'network.sqlite')},stdio:['ignore','pipe','inherit']});
 const sockets=[];
 try {
  await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Server startup timeout')),10000);child.stdout.on('data',chunk=>{if(String(chunk).includes('listening')){clearTimeout(timeout);resolve();}});child.once('exit',()=>{clearTimeout(timeout);reject(Error('Server exited'));});});
  async function post(url,body,token){const r=await fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error(url+' '+r.status);return r.json();}
  async function account(userId){const data={userId,password:'benchmark-only-password'};await post('/api/register',data);return (await post('/api/login',data)).token;}
  const alice=await account('alice'),bob=await account('bob');
  async function socket(userId,token){const ws=new WS(base.replace('http:','ws:')+'/ws');sockets.push(ws);await once(ws,'open');const synced=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Sync timeout')),5000);function handler(raw){if(JSON.parse(raw).type==='message.synced'){clearTimeout(timer);ws.off('message',handler);resolve();}}ws.on('message',handler);});ws.send(JSON.stringify({type:'test.join',userId,token,after:0}));await synced;return ws;}
  const a=await socket('alice',alice), b=await socket('bob',bob);const count=30;let cursor=0;const rows=[];
  function receive(ws,id){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{ws.off('message',handler);reject(Error('Message timeout'));},5000);function handler(raw){const e=JSON.parse(raw);if(e.type==='private.message'&&e.id===id){clearTimeout(timer);ws.off('message',handler);resolve(e);}}ws.on('message',handler);});}
  for(const protocol of ['WebSocket','HTTP long polling']){const samples=[];const begin=performance.now();for(let i=0;i<count;i++){const id=protocol==='WebSocket'?'ws-'+i:'http-'+i;const m={type:'private.send',id,to:'bob',body:'benchmark message'};let start,event;
   if(protocol==='WebSocket'){const wait=receive(b,id);start=performance.now();a.send(JSON.stringify(m));event=await wait;}
   else {const wait=fetch(base+'/api/poll?after='+cursor,{headers:{Authorization:'Bearer '+bob},signal:AbortSignal.timeout(5000)}).then(r=>r.json());start=performance.now();const ack=await post('/api/messages',m,alice);if(ack.status!=='stored')throw Error('No ACK');event=(await wait).messages.find(e=>e.id===id);if(!event)throw Error('Missing message');}
   cursor=event.sequence;samples.push(performance.now()-start);
  }const elapsed=performance.now()-begin;rows.push({label:protocol,latency:samples.reduce((a,b)=>a+b,0)/count,throughput:count*1000/elapsed});}
  const db=openDatabase(path.join(dir,'storage.sqlite'));db.register('alice','benchmark-password');db.register('bob','benchmark-password');
  for(const [label,service] of [['In-memory',createDeliveryService(createMetrics())],['SQLite',createDeliveryService(createMetrics(),null,db)]]){const n=100,start=performance.now();for(let i=0;i<n;i++){const ack=service.saveMessage('alice',{type:'private.send',id:'store-'+i,to:'bob',body:'benchmark message'});if(ack.type!=='message.ack')throw Error('Storage failed');}rows.push({label,storage:(performance.now()-start)/n});}db.close();
  fs.mkdirSync('benchmark-results',{recursive:true});fs.writeFileSync('benchmark-results/results.json',JSON.stringify({date:new Date().toISOString(),node:process.version,platform:process.platform,networkMessagesPerMode:count,storageMessagesPerMode:100,rows},null,2));
  const chart=(key,title,unit)=>{const data=rows.filter(r=>key in r),max=Math.max(...data.map(r=>r[key]),0.00001);return '<h2>'+title+'</h2>'+data.map(r=>'<p>'+r.label+' — '+r[key].toFixed(3)+' '+unit+'</p><div style="height:24px;background:#2869af;width:'+100*r[key]/max+'%"></div>').join('');};
  fs.writeFileSync('benchmark-results/charts.html','<!doctype html><meta charset="utf-8"><title>Measured performance</title><main style="font:16px system-ui;max-width:760px;margin:40px auto"><h1>Measured performance</h1><p>Local loopback, sequential messages, 30 per protocol; storage 100 per mode. Not physical Wi-Fi results.</p>'+chart('latency','Mean sender-to-recipient latency','ms')+chart('throughput','Sequential delivery rate','messages/s')+chart('storage','Mean storage acceptance time','ms')+'</main>');console.table(rows);
 }finally{for(const ws of sockets)ws.terminate();if(child.exitCode===null){const exit=once(child,'exit');child.kill();await exit;}fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
