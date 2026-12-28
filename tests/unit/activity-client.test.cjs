'use strict';

// Drive the real widget transport with deterministic timers and an in-memory
// companion. No call, desktop application or network connection is opened.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../../widget/local.js'),'utf8');
const key='1234567890abcdef1234', first='123456789012345678', second='223456789012345678';
const room='323456789012345678', member='423456789012345678';
const idle={connected:true,channel:null,canSelectVoice:true,pageSwipes:true};
const channel={id:room,guildId:first,name:'Lounge',users:[{id:member,name:'Member',stream:true}]};
const feed={status:'ready',guilds:[{id:first,name:'One'},{id:second,name:'Two'}],rooms:[channel]};
const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));

function client(handle) {
  const requests=[], updates=[], timers=new Map();
  const context={
    window:{},AbortSignal,
    setTimeout(callback,ms) {timers.set(callback,ms);return callback;},
    clearTimeout(callback) {timers.delete(callback);},
    async fetch(url,options) {
      const path=new URL(url).pathname;
      requests.push({url,path,...options});
      const result=await handle(path,options.headers);
      if(typeof result==='number')return {status:result,ok:result<400};
      return {status:200,ok:true,json:async()=>result};
    }
  };
  vm.runInNewContext(source,context);
  const link=context.window.callLink;
  async function start(ids) {
    link.setServers(ids);
    link.start(key,data=>updates.push(data));
    await nextTurn();
  }
  function tick() {
    assert.equal(timers.size,1);
    const [callback]=timers.keys();
    timers.delete(callback);
    return callback();
  }
  return {link,start,tick,requests,updates,timers};
}

test('legacy companions never receive extra headers, and an unpaired widget stays silent',async()=>{
  const c=client(()=>({connected:true,channel:null}));
  c.link.setServers([first]);
  assert.equal(await c.link.join(room),false);
  assert.equal(c.requests.length,0);
  await c.start([first]);
  await c.tick();
  assert.equal(c.updates[0].canSelectVoice,false);
  assert.equal(await c.link.join(room),false);
  assert.equal(c.requests.length,2);
  for(const r of c.requests)assert.deepEqual(Object.keys(r.headers),['X-Voice-Key']);
  c.link.stop();
  assert.equal(c.timers.size,0);
});

test('feed handshake, room membership, join and leave are scoped to the selected servers and exact call',async()=>{
  let active=null;
  const c=client((path,headers)=>{
    if(path==='/join') {active=channel;return 204;}
    if(path==='/leave') {active=null;return 204;}
    if(active)return {...idle,channel:active};
    return headers['X-Voice-Servers'] ? {...idle,feed} : idle;
  });
  await c.start([first,first,'bad']);
  assert.equal(c.requests[0].headers['X-Voice-Servers'],undefined);
  assert.equal(c.updates.at(-1).feed.status,'loading');
  await c.tick();
  assert.equal(c.requests.at(-1).headers['X-Voice-Servers'],first);
  assert.equal(c.updates.at(-1).feed.rooms[0].users[0].id,member);
  assert.equal(await c.link.join(member),false);
  const joining=c.link.join(room);
  assert.equal(await c.link.join(room),false);
  assert.equal(await joining,true);
  assert.equal(c.updates.at(-1).channel.users[0].id,member);
  assert.equal(c.updates.at(-1).feed,undefined);
  assert.equal(await c.link.leave(member),false);
  assert.equal(await c.link.leave(room),true);
  await c.tick();
  assert.equal(c.updates.at(-1).feed.status,'ready');
  const actions=c.requests.filter(r=>r.method==='POST');
  assert.deepEqual(actions.map(r=>r.path),['/join','/leave']);
  for (const action of actions) {
    assert.equal(action.headers['X-Voice-Channel'],room);
    assert.equal(action.headers['X-Voice-Key'],key);
    assert.equal(action.body,undefined);
    assert.equal(action.url,'http://127.0.0.1:48632'+action.path);
  }
  assert.equal(actions[0].headers['X-Voice-Servers'],first);
  assert.equal(actions[1].headers['X-Voice-Servers'],undefined);
  c.link.stop();
  await c.start([]);
  await c.tick();
  assert.equal(c.requests.at(-1).headers['X-Voice-Servers'],'none');
  assert.equal(c.updates.at(-1).feed.rooms.length,0);
});

test('changing servers discards stale data, and a lost response only refreshes state',async()=>{
  let release;
  const c=client((path,headers)=>{
    if(path==='/join')throw Error('lost');
    const selected=headers['X-Voice-Servers'];
    if(!selected)return idle;
    if(selected===second)return new Promise(resolve=>{release=resolve;});
    return {...idle,feed};
  });
  await c.start([first]);
  await c.tick();
  c.link.setServers([second]);
  assert.equal(await c.link.join(room),false);
  c.link.setServers([first]);
  await nextTurn();
  const count=c.updates.length;
  release({...idle,feed:{...feed,status:'unavailable'}});
  await nextTurn();
  assert.equal(c.updates.length,count);
  assert.equal(c.updates.at(-1).feed.status,'ready');
  assert.equal(await c.link.join(room),false);
  await c.tick();
  assert.equal(c.requests.filter(r=>r.path==='/join').length,1);
  assert.equal(c.updates.at(-1).connected,true);
});
