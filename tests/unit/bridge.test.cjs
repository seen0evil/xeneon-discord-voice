'use strict';
// No Discord calls, configuration files or Windows programs are used by these tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { once, EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createBridge, runTray } = require('../../local/bridge.cjs');
test('tray leaves an older listener alone, then reuses its port once released',async t=>{
  const previous=http.createServer();
  previous.listen(0,'127.0.0.1');await once(previous,'listening');
  const port=previous.address().port;
  const input=new PassThrough(),output=new PassThrough(),events=[];
  let attempts=0;
  output.on('data',chunk=>events.push(JSON.parse(chunk.toString('utf8'))));
  const getBridge=runTray({input,output,finish:()=>{},port,busyDelay:50,
    async connect(options){++attempts;assert.ok(options.silent);return {close(){}};}
  });
  t.after(()=>{input.end();previous.close();});
  const pending=once(output,'data');
  input.write(JSON.stringify({key,clientId,silent:true})+'\n');
  await pending;
  assert.equal(events[0].state,'busy');
  assert.equal(attempts,0);assert.equal(previous.listening,true);
  previous.close();
  await once(getBridge().server,'listening');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(attempts,1);assert.equal(events.at(-1).state,'connected');
  input.write('{"cmd":"stop"}\n');
});
const key = '1234567890abcdef1234';
const clientId = '123456789012345678';
const voice = () => ({
  channel: { id: '1', name: 'Room', guildId: '2',
    users: [{ name: 'You', self: true, stream: true, speaking: false, avatar: null, token: 'hidden' }] },
  mute: false, deaf: false, secret: 'hidden'
});

async function fake(t, fn, extra = {}) {
  const state = voice(), launches = [], events = {};
  const bridge = createBridge({
    key, clientId, ...extra,
    async connect(options) {
      Object.assign(events, options);
      if (fn) return fn(options);
      options.onUpdate(state);
      return {
        async toggleMute() { state.mute = !state.mute; options.onUpdate(state); },
        async toggleDeaf() { state.deaf = !state.deaf; options.onUpdate(state); },
        close() { events.closed = true; }
      };
    },
    async runHelper(file, args) {
      if (events.fail) throw Error('hidden');
      launches.push([file, args]);
      return events.exit || 0;
    }
  });
  t.after(() => bridge.close());
  bridge.server.listen(0, '127.0.0.1');
  await once(bridge.server, 'listening');
  const { address, port } = bridge.server.address();
  assert.equal(address, '127.0.0.1');
  await bridge.start();
  assert.equal(events.redirectUri, 'http://127.0.0.1');
  assert.equal(events.clientId, clientId);
  return { send: requester(address, port), state, events, launches, bridge };
}

function requester(address, port) {
  return function send(url, method = 'GET', headers = { 'X-Voice-Key': key }, body) {
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: address, port, path: url, method, headers }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          resolve({ code: res.statusCode, headers: res.headers, body: res.headers['content-type']==='image/jpeg' ?
            body : body.length ? JSON.parse(body.toString()) : null });
        });
      });
      req.on('error', reject);
      req.end(body);
    });
  };
}

test('preflight, origin, host, pairing, method and exact routes', async t => {
  const { send, launches } = await fake(t);
  const pre = await send('/state', 'OPTIONS', { Origin: 'null', 'Access-Control-Request-Private-Network': 'true' });
  assert.equal(pre.code, 204);
  assert.equal(pre.headers['access-control-allow-private-network'], 'true');
  assert.match(pre.headers['access-control-allow-headers'], /X-Voice-Key/i);
  assert.match(pre.headers['access-control-allow-headers'], /X-Voice-Request/i);
  assert.match(pre.headers['access-control-allow-headers'], /X-Voice-Servers/i);
  assert.match(pre.headers['access-control-allow-headers'], /X-Voice-Channel/i);
  assert.equal(pre.headers['access-control-allow-credentials'], undefined);
  assert.equal((await send('/state', 'GET', { Host: 'external.example', 'X-Voice-Key': key })).code, 403);
  assert.match(pre.headers['access-control-allow-headers'], /X-Mirror-Id/i);
  assert.match(pre.headers['access-control-allow-headers'], /X-Mirror-Area/i);
  assert.match(pre.headers['access-control-allow-headers'], /X-Mirror-Mode/i);
  assert.match(pre.headers['access-control-allow-headers'], /X-Mirror-Wait/i);
  assert.match(pre.headers['access-control-allow-headers'], /X-Mirror-Pages/i);
  for (const route of ['/state','/join','/leave','/mute','/deafen','/call','/share','/watch','/watch/follow','/watch/stop','/watch/behind','/frame','/page/previous','/page/next','/swipe/right','/swipe/left']) {
    const method = route === '/state' || route === '/frame' ? 'GET' : 'POST';
    const a = await send(route, method, { Cookie: 'key=' + key });
    assert.equal(a.code, 401);
    assert.equal(a.body.connected, false);
    assert.equal((await send(route, method, { 'X-Voice-Key': 'a'.repeat(20) })).code, 401);
    assert.equal((await send(route, method === 'GET' ? 'POST' : 'GET')).code, 405);
  }
  assert.equal((await send('/share?cmd=ignored', 'POST')).code, 404);
  assert.equal((await send('/call/other', 'POST')).code, 404);
  assert.equal(launches.length, 0);
});

const guildId='123456789012345678', otherGuild='223456789012345678', roomId='323456789012345678';
const userId='423456789012345678';
test('preferences require a local pairing, accept bounded JSON edits and expose only a revision on state',async t=>{
  const {send}=await fake(t);
  const headers={'X-Voice-Key':key,Origin:'null','Content-Type':'application/json'};
  const remote={...headers,Origin:'https://example.invalid'};
  const edit=JSON.stringify({starredPeople:{id:userId,starred:true}});
  for(const method of ['GET','POST']) {
    assert.equal((await send('/preferences',method,{})).code,401);
    assert.equal((await send('/preferences',method,remote,method==='POST'?edit:undefined)).code,403);
  }
  assert.equal((await send('/state','GET',remote)).body.preferencesRevision,undefined);
  assert.equal((await send('/preferences','PUT',headers)).code,405);
  assert.equal((await send('/preferences','POST',{'X-Voice-Key':key},edit)).code,415);
  assert.equal((await send('/preferences','POST',headers,' '.repeat(65537))).code,413);
  assert.equal((await send('/preferences','POST',headers,'{bad')).code,400);
  assert.equal((await send('/preferences','POST',headers,JSON.stringify({pairedKey:key}))).code,400);
  const initial=(await send('/preferences')).body;
  assert.deepEqual(initial.values,{});
  assert.equal(initial.revision,(await send('/state')).body.preferencesRevision);
  const result=await send('/preferences','POST',headers,edit);
  assert.equal(result.code,200);
  assert.notEqual(result.body.revision,initial.revision);
  assert.deepEqual(result.body.values,{starredPeople:[userId]});
  assert.deepEqual((await send('/preferences')).body,result.body);
  const state=(await send('/state')).body;
  assert.equal(state.preferencesRevision,result.body.revision);
  assert.ok(!JSON.stringify(state).includes(userId));
});
const selectedHeaders={'X-Voice-Key':key,'X-Voice-Servers':guildId,Origin:'null'};
const joinHeaders={...selectedHeaders,'X-Voice-Channel':roomId};
const leaveHeaders={'X-Voice-Key':key,'X-Voice-Channel':roomId};
function activitySession(onUpdate) {
  const user={id:userId,name:'Nico',stream:true,streamKnown:true,avatar:'https://example.invalid/private',secret:'secret'};
  const room={id:roomId,guildId,name:'Lounge',users:[user],info:'secret'};
  const feedData={status:'ready',guilds:[{id:guildId,name:'Team',extra:'secret'},{id:otherGuild,name:'Club'}],
    rooms:[room,{...room,id:'523456789012345678',users:[]},{...room,guildId:otherGuild,name:'Unselected'}]};
  onUpdate({channel:null});
  return {
    calls:[], feed(ids) {this.calls.push(ids);return feedData;},
    async join(id) {this.calls.push(['join',id]);onUpdate({channel:room});},
    async leave(id) {this.calls.push(['leave',id]);onUpdate({channel:null});},
    close() {}
  };
}
test('only opted-in local idle clients see their selected occupied voice rooms',async t=>{
  let session;
  const {send,events}=await fake(t,({onUpdate})=>session=activitySession(onUpdate));
  const legacy=(await send('/state')).body;
  assert.equal(legacy.canSelectVoice,true);
  assert.equal(legacy.feed,undefined);
  assert.equal((await send('/state','GET',{...selectedHeaders,Origin:'https://example.invalid'})).code,403);
  assert.equal((await send('/state','GET',{'X-Voice-Servers':guildId})).code,401);
  for (const value of ['','*',guildId+','+guildId,'0',Array.from({length:9},(_,i)=>String(i+1)+guildId).join(',')]) {
    assert.equal((await send('/state','GET',{...selectedHeaders,'X-Voice-Servers':value})).code,400);
  }
  assert.equal(session.calls.length,0);
  const list=(await send('/state','GET',{...selectedHeaders,'X-Voice-Servers':'none'})).body.feed;
  assert.equal(list.guilds.length,2);
  assert.deepEqual(list.rooms,[]);
  const {body}=await send('/state','GET',selectedHeaders);
  assert.equal(body.feed.status,'ready');
  assert.deepEqual(body.feed.rooms,[{id:roomId,guildId,name:'Lounge',users:[{id:userId,name:'Nico',avatar:null,stream:true}]}]);
  assert.doesNotMatch(JSON.stringify(body),/secret|Unselected|private/);
  assert.deepEqual(session.calls,[[],[guildId]]);
  session.feed=()=>{throw Error('secret');};
  const bad=(await send('/state','GET',selectedHeaders)).body;
  assert.deepEqual(bad.feed,{status:'unavailable',guilds:[],rooms:[]});
  assert.equal(bad.connected,true);
  events.onError(new Error('secret'));
  assert.equal((await send('/state','GET',selectedHeaders)).body.feed,undefined);
  assert.equal((await send('/join','POST',joinHeaders)).code,503);
});

test('join and leave accept only empty local commands matching the offered or active voice room',async t=>{
  let session;
  const {send}=await fake(t,({onUpdate})=>session=activitySession(onUpdate));
  for(const [route,headers] of [['/join',joinHeaders],['/leave',leaveHeaders]]) {
    assert.equal((await send(route,'POST',{...headers,Origin:'https://example.invalid'})).code,403);
    assert.equal((await send(route,'POST',{...headers,'X-Voice-Channel':'123'})).code,400);
    assert.equal((await send(route,'POST',headers,'body')).code,400);
    assert.equal((await send(route+'?id='+roomId,'POST',headers)).code,404);
  }
  assert.equal((await send('/leave','POST',leaveHeaders)).code,409);
  assert.equal((await send('/join','POST',leaveHeaders)).code,400);
  assert.equal((await send('/join','POST',{...joinHeaders,'X-Voice-Channel':userId})).code,409);
  assert.equal((await send('/join','POST',joinHeaders)).code,204);
  const active=(await send('/state','GET',selectedHeaders)).body;
  assert.equal(active.channel.users[0].id,userId);
  assert.equal(active.channel.users[0].streamKnown,undefined);
  assert.equal(active.canSelectVoice,true);
  assert.equal(active.feed,undefined);
  assert.equal((await send('/join','POST',joinHeaders)).code,409);
  assert.equal((await send('/leave','POST',{...leaveHeaders,'X-Voice-Channel':userId})).code,409);
  assert.equal((await send('/leave','POST',leaveHeaders)).code,204);
  assert.deepEqual(session.calls,[[guildId],[guildId],['join',roomId],['leave',roomId]]);
  assert.equal((await send('/state','GET',selectedHeaders)).body.feed.rooms.length,1);
});

test('a voice action cannot overlap, silently succeed on a stale call, or leak a Discord error',async t=>{
  let session,resolve,started;
  const entered=new Promise(f=>{started=f;});
  const waiting=new Promise(f=>{resolve=f;});
  const {send,events}=await fake(t,({onUpdate})=>session=activitySession(onUpdate));
  session.join=async()=>{started();await waiting;};
  const pending=send('/join','POST',joinHeaders);
  await entered;
  try {assert.equal((await send('/join','POST',joinHeaders)).code,409);}
  finally {resolve();}
  assert.equal((await pending).code,409);
  session.join=async()=>{throw Error('private');};
  const rejection=await send('/join','POST',joinHeaders);
  assert.equal(rejection.code,409);
  assert.equal(rejection.body,null);
  session.join=async()=>{events.onError(new Error('private'));};
  assert.equal((await send('/join','POST',joinHeaders)).code,503);
});

test('only voice display fields are returned, toggles reflect RPC changes', async t => {
  const { send, events, bridge } = await fake(t);
  const state = await send('/state');
  assert.equal(state.code, 200);
  assert.equal(state.headers['cache-control'], 'no-store');
  assert.equal(state.body.channel.users[0].name, 'You');
  assert.equal(state.body.connected, true);
  assert.doesNotMatch(JSON.stringify(state.body), /hidden/);
  assert.equal((await send('/mute','POST')).body.mute, true);
  assert.equal((await send('/deafen','POST')).body.deaf, true);
  assert.equal((await send('/mute','POST')).body.mute, false);
  bridge.close();
  assert.equal(events.closed, true);
});

test('helper allowlist and exit codes, no launches outside a call', async t => {
  const { send, state, events, launches } = await fake(t);
  for (const route of ['/share','/call']) assert.equal((await send(route,'POST')).code, 200);
  assert.equal((await send('/watch','POST')).code,403);
  const helper = path.resolve(__dirname, '../../local/CallWindow.exe');
  assert.deepEqual(launches, [[helper, ['--share']], [helper, ['--call']]]);
  events.exit = 1;
  assert.equal((await send('/share', 'POST')).code, 409);
  events.fail = true;
  const failed = await send('/call', 'POST');
  assert.equal(failed.code, 503);
  assert.doesNotMatch(failed.body.message, /hidden/);
  events.onUpdate({ ...state, channel: null });
  for (const route of ['/share','/call','/watch']) assert.equal((await send(route,'POST')).code, 409);
  assert.equal(launches.length, 3);
});

test('disconnection clears stale state, rejects commands and ignores late updates', async t => {
  const { send, events, state } = await fake(t);
  events.onError(new Error('hidden'));
  events.onUpdate(state);
  const result = await send('/state');
  assert.equal(result.body.connected, false);
  assert.doesNotMatch(JSON.stringify(result.body), /hidden|Room/);
  assert.equal((await send('/mute', 'POST')).code, 503);
  assert.equal((await send('/share', 'POST')).code, 503);
});

test('safe setup messages are surfaced without error stacks', async t => {
  const { send } = await fake(t, async () => { throw Object.assign(new Error('Open Discord.'), { safe: true }); });
  assert.deepEqual((await send('/state')).body, { connected: false, message: 'Open Discord.' });
});

test('simultaneous actions cannot overlap', async t => {
  let release, started;
  const waiting = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { started = resolve; });
  const { send } = await fake(t, async ({onUpdate}) => {
    onUpdate(voice());
    return { async toggleMute() { started(); await waiting; }, close() {} };
  });
  const pending = send('/mute','POST');
  await entered;
  try { assert.equal((await send('/deafen','POST')).code, 409); }
  finally { release(); }
  assert.equal((await pending).code, 200);
});

function timeMachine() {
  let now = 100000;
  const timers = new Map();
  return {
    now: () => now,
    after(callback, delay) { timers.set(callback, now + delay); return callback; },
    cancel(timer) { timers.delete(timer); },
    async tick(ms) {
      now += ms;
      for (const [cb, due] of [...timers]) if (due <= now) {
        timers.delete(cb);
        cb();
      }
      await new Promise(resolve => setImmediate(resolve));
    }
  };
}

test('page commands require tray opt-in, a local origin and an exact empty POST', async t => {
  const commands = [], auth = { 'X-Voice-Key': key };
  const { bridge, send, launches } = await fake(t, null, { emit: e => commands.push(e) });
  assert.equal((await send('/state')).body.pageSwipes, undefined);
  assert.equal((await send('/state')).body.swipeDirections, undefined);
  assert.equal((await send('/swipe/right','POST')).code, 409);
  assert.equal((await send('/page/next','POST')).code, 409);
  bridge.setPageSwipes('true');
  assert.equal((await send('/page/previous','POST')).code, 409);
  bridge.setPageSwipes(true);
  assert.equal((await send('/state')).body.pageSwipes, true);
  assert.equal((await send('/state')).body.swipeDirections, true);
  assert.equal((await send('/swipe/left','GET')).code, 405);
  assert.equal((await send('/swipe/right','POST',{ ...auth, Origin:'https://evil.example' })).code, 403);
  assert.equal((await send('/swipe/right','POST',auth,'coordinates')).code, 400);
  assert.equal((await send('/swipe/right?x=10','POST')).code, 404);
  assert.equal((await send('/swipe/up','POST')).code, 404);
  assert.equal((await send('/page/next','POST',{ ...auth, Origin:'https://evil.example' })).code, 403);
  assert.equal((await send('/page/previous?key=F1','POST')).code, 404);
  assert.equal((await send('/page/other','POST')).code, 404);
  assert.equal((await send('/page/next','POST',auth,'F1')).code, 400);
  assert.equal((await send('/page/next','POST',{ ...auth, 'Transfer-Encoding':'chunked' },'F1')).code, 400);
  assert.equal(commands.some(e => e.type === 'page'), false);
  assert.equal(launches.length, 0);
});

test('current and legacy widgets both go back on a rightward drag and forward on a leftward drag', {timeout:5000}, async t => {
  const time = timeMachine(), sent = new EventEmitter();
  const { bridge, send } = await fake(t, null, { time, pageSwipes:true,
    emit(e) { if (e.type === 'page') sent.emit('page',e); }
  });
  for (const [path,direction] of [['/swipe/right','previous'],['/swipe/left','next'],
                                  ['/page/next','previous'],['/page/previous','next']]) {
    const arrived = once(sent,'page');
    const response = send(path,'POST');
    const [event] = await arrived;
    assert.equal(event.direction,direction);
    bridge.pageResult(event.id,'sent');
    assert.equal((await response).code,204);
    await time.tick(800);
  }
});

test('page gestures work offline through the tray pipe and can be disabled immediately', {timeout:5000}, async t => {
  const input = new PassThrough(), output = new PassThrough();
  const getBridge = runTray({ input, output, port:0, finish:()=>{},
    async connect() { throw Error('No Discord connection'); }
  });
  const write = msg => input.write(JSON.stringify(msg)+'\n');
  t.after(() => input.end());
  write({ key, clientId, pageSwipes:true });
  const { server } = getBridge();
  await once(server,'listening');
  const { address, port } = server.address();
  const send = requester(address,port);
  const { body:state } = await send('/state');
  assert.equal(state.connected, false);
  assert.equal(state.pageSwipes, true);
  // Drain status notifications before reading the gesture event.
  output.read();
  const received = once(output,'data');
  const pending = send('/swipe/right','POST',{ 'X-Voice-Key':key, Origin:'null' });
  const [chunk] = await received;
  const event = JSON.parse(chunk);
  assert.match(event.id,/^[a-f0-9]{32}$/);
  assert.match(event.expires,/^\d+$/);
  assert.deepEqual(event,{ type:'page', direction:'previous', id:event.id, expires:event.expires });
  write({ cmd:'pageResult', id:event.id, result:'sent' });
  assert.equal((await pending).code,204);
  write({ cmd:'pageSwipes', enabled:false });
  assert.equal((await send('/page/next','POST')).code,409);
  assert.equal((await send('/state')).body.pageSwipes,undefined);
  write({ cmd:'pageSwipes', enabled:true });
  assert.equal((await send('/state')).body.pageSwipes,true);
});

test('idle swipes are single-flight, rate limited, require a matching response and never retry', {timeout:5000}, async t => {
  const time = timeMachine(), sent = new EventEmitter();
  let count = 0;
  const { bridge, events, send, state } = await fake(t, null, { time, pageSwipes:true,
    emit(e) { if (e.type === 'page') { count++; sent.emit('page',e); } }
  });
  events.onUpdate({ ...state, channel:null });
  async function swipe() {
    const arrived = once(sent,'page');
    const response = send('/swipe/left','POST');
    const [event] = await arrived;
    assert.equal(event.direction,'next');
    assert.equal(event.expires,String(time.now()+1200));
    return { response, id:event.id };
  }
  const first = await swipe();
  bridge.pageResult(first.id,'sent');
  assert.equal((await first.response).code,204);
  await time.tick(799);
  assert.equal((await send('/page/previous','POST')).code,429);
  await time.tick(1);
  const second = await swipe();
  assert.notEqual(first.id,second.id);
  bridge.pageResult(first.id,'sent');
  await time.tick(1199);
  assert.equal((await send('/page/next','POST')).code,429);
  await time.tick(1);
  assert.equal((await second.response).code,503);
  for (const [result,status] of [['busy',429],['unavailable',503],['disabled',409],['unknown',503]]) {
    const current = await swipe();
    bridge.pageResult(current.id,result);
    assert.equal((await current.response).code,status);
    await time.tick(800);
  }
  const last = await swipe();
  bridge.setPageSwipes(false);
  bridge.pageResult(last.id,'sent');
  assert.equal((await last.response).code,409);
  await time.tick(10000);
  assert.equal(count,7);
});

const first = 'a'.repeat(32), other = 'b'.repeat(32);
const headers = id => ({ 'X-Voice-Request': id, Origin: 'null' });
test('only the originating pairing request can cancel a pending code',async t=>{
  const events=[];
  const { bridge, send }=await fake(t,null,{time:timeMachine(),emit:e=>events.push(e)});
  const item=await send('/pair','POST',headers(first));
  await send('/pair/cancel','POST',headers(other));
  assert.deepEqual((await send('/pair','POST',headers(first))).body,item.body);
  assert.equal((await send('/pair/cancel','POST',headers(first))).code,204);
  assert.deepEqual(events.at(-1),{type:'pairEnded',id:first,reason:'cancelled'});
  bridge.decide(first,true);
  assert.equal((await send('/pair','POST',headers(first))).code,403);
});

test('explicit tray approval issues exactly one response to the original browser', async t => {
  const events = [];
  const { bridge, send } = await fake(t, null, { emit: e => events.push(e), time: timeMachine() });
  assert.equal((await send('/pair','GET',headers(first))).code,405);
  assert.equal((await send('/pair','POST',headers('invalid'))).code,403);
  assert.equal((await send('/pair','POST',{ ...headers(first), Host: 'fake.invalid' })).code,403);
  assert.equal((await send('/pair','POST',{ ...headers(first), Origin: 'https://evil.example' })).code,403);
  assert.equal((await send('/pair?test=1','POST',headers(first))).code,401);
  assert.equal((await send('/state','GET',headers(first))).code,401);
  assert.equal((await send('/mute','POST',headers(first))).code,401);
  const pending = await send('/pair','POST',headers(first));
  assert.equal(pending.code,202);
  assert.match(pending.body.code,/^\d{6}$/);
  assert.equal(pending.body.key,undefined);
  assert.deepEqual(events.filter(e => e.type === 'pair'), [{type:'pair',id:first,code:pending.body.code}]);
  bridge.decide(other,true);
  assert.deepEqual((await send('/pair','POST',headers(first))).body,pending.body);
  assert.equal((await send('/pair','POST',headers(other))).code,409);
  bridge.decide(first,true);
  assert.equal((await send('/pair','POST',headers(other))).code,409);
  const results = await Promise.all([send('/pair','POST',headers(first)), send('/pair','POST',headers(first))]);
  assert.deepEqual(results.map(r => r.code).sort(), [200,403]);
  assert.deepEqual(results.find(r => r.code === 200).body,{key});
  assert.equal(events.filter(e => e.type === 'pair').length,1);
  assert.deepEqual(events.at(-1),{type:'pairEnded',id:first,reason:'consumed'});
  assert.doesNotMatch(JSON.stringify(events),new RegExp(key));
});

test('denied and expired requests cannot be revived, short cooldown limits new prompts', async t => {
  const time = timeMachine(), events = [];
  const { bridge, send } = await fake(t,null,{ time, emit: e => events.push(e) });
  assert.equal((await send('/pair','POST',{ ...headers(first), Origin: 'icue-widget://local' })).code,202);
  bridge.decide(first,false);
  bridge.decide(first,true);
  assert.deepEqual(events.at(-1),{type:'pairEnded',id:first,reason:'denied'});
  assert.equal((await send('/pair','POST',headers(first))).code,403);
  assert.equal((await send('/pair','POST',headers(other))).code,409);
  await time.tick(3000);
  assert.equal((await send('/pair','POST',headers(other))).code,202);
  bridge.decide(other,true);
  await time.tick(60000);
  assert.deepEqual(events.at(-1),{type:'pairEnded',id:other,reason:'expired'});
  assert.equal((await send('/pair','POST',headers(other))).code,403);
  for (let i=0; i<5; i++) {
    const id = String(i).repeat(32);
    assert.equal((await send('/pair','POST',headers(id))).code,i===4 ? 409 : 202);
    bridge.decide(id,false);
    await time.tick(3000);
  }
});

test('offline retry at 8s, silent reconnection, terminal denial only retries on command', async t => {
  const time = timeMachine(), events = [], attempts = [];
  const { bridge, send } = await fake(t, async options => {
    attempts.push(options);
    if (attempts.length === 1) throw Object.assign(Error('No pipe.'), {safe:true,retryable:true});
    if (attempts.length === 3) throw Object.assign(Error('Approval denied.'), {safe:true});
    options.onUpdate(voice());
    return { close() {} };
  }, { time, emit:e => events.push(e) });
  assert.equal(events.at(-1).state,'waiting');
  await time.tick(7999);
  assert.equal(attempts.length,1);
  await time.tick(1);
  assert.equal(attempts[1].silent,false);
  assert.equal(events.at(-1).state,'connected');
  attempts[1].onError(Object.assign(Error('Disconnected.'),{retryable:true,safe:true}));
  assert.equal((await send('/state')).body.connected,false);
  await time.tick(8000);
  assert.equal(attempts[2].silent,true);
  assert.equal(events.at(-1).state,'error');
  await time.tick(50000);
  assert.equal(attempts.length,3);
  await bridge.retry();
  assert.equal(attempts[3].silent,false);
  attempts[1].onUpdate({ ...voice(), channel:null });
  assert.equal((await send('/state')).body.channel.name,'Room');
  attempts[3].onError(Object.assign(Error('Disconnected.'),{retryable:true}));
  bridge.close();
  await time.tick(10000);
  assert.equal(attempts.length,4);
});

test('tray reads redirected fragments, emits no credentials or roster, closes on parent EOF', async t => {
  const input = new PassThrough(), output = new PassThrough(), events = [], sessions = [];
  let exit, closed = 0;
  output.setEncoding('utf8');
  output.on('data', text => events.push(JSON.parse(text)));
  const getBridge = runTray({
    input, output, port:0, finish:code => {exit=code;},
    async connect(o) {
      sessions.push(o);
      if (sessions.length === 1) throw Error('hidden');
      o.onUpdate(voice());
      return { close() { closed++; } };
    }
  });
  t.after(() => getBridge()?.close());
  const line = '\uFEFF' + JSON.stringify({clientId,key,silent:true}) + '\r\n';
  input.write(line.slice(0,8));
  input.write(line.slice(8));
  await once(getBridge().server,'listening');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sessions[0].silent,true);
  assert.equal(events.at(-1).state,'error');
  input.write('{"cmd":"retry"}\n');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events.at(-1).state,'connected');
  assert.equal(sessions[1].silent,false);
  assert.doesNotMatch(JSON.stringify(events),new RegExp(key+'|'+clientId+'|Room|hidden|You'));
  input.end();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed,1);
  assert.equal(exit,0);
  assert.equal(getBridge().server.listening,false);
});
const mirrorHeaders = (id = first) => ({'X-Voice-Key':key,'X-Mirror-Id':id, Origin:'null'});
const frame = n => Buffer.from([0xff,0xd8,n,0xff,0xd9]);
const packet = n => 'LIVE '+frame(n).toString('base64')+'\r\n';
async function captureTest(t) {
  const opened=[], output=[], time=timeMachine();
  const app=await fake(t,null,{time, emit:e=>output.push(e), openMirror(useArea,detect,quick) {
    const child=Object.assign(new EventEmitter(), {
      stdout:new PassThrough(),stdin:new PassThrough(),useArea,detect,quick,killed:false,kill(){this.killed=true;}
    });
    opened.push(child);
    return child;
  }});
  return {...app,opened,output,time,watch: (id=first)=>app.send('/watch','POST',mirrorHeaders(id)),
    area:(value='new',id=first)=>app.send('/watch','POST',{...mirrorHeaders(id),'X-Mirror-Area':value}),
    frame: (id=first)=>app.send('/frame','GET',mirrorHeaders(id)),
    stop: (id=first)=>app.send('/watch/stop','POST',mirrorHeaders(id))};
}
test('stream end waits for the last remote stream and a grace period before restoring a parked pop-out',async t=>{
  const a=await captureTest(t);
  const publish=(...users)=>{
    a.state.channel.users=[a.state.channel.users[0],...users];
    a.events.onUpdate(a.state);
  };
  const one={id:'1',stream:true}, two={id:'2',stream:true};
  publish(one,two);
  await a.area();
  const source=a.opened[0];
  source.stdout.write(packet(1));
  assert.equal((await a.frame()).code,200);
  publish(two);
  await a.time.tick(8100);
  assert.equal((await a.frame()).code,204);
  publish({...two,stream:false,streamKnown:false});
  await a.time.tick(8100);
  assert.equal((await a.frame()).code,204);
  publish();
  await a.time.tick(7999);
  publish(two);
  await a.time.tick(20);
  assert.equal((await a.frame()).code,204);
  publish({...two,stream:false,streamKnown:true});
  await a.time.tick(7000);
  publish({...two,stream:false,streamKnown:true});
  assert.equal(source.stdin.writableEnded,false);
  await a.time.tick(1000);
  assert.equal(source.stdin.writableEnded,true);
  assert.equal(source.killed,false);
  const stopped=await a.frame();
  assert.equal(stopped.code,410);
  assert.match(stopped.body.error,/stream ended/);
});
test('a missing stream signal never stops a preview on its own',async t=>{
  const a=await captureTest(t);
  await a.watch();
  a.opened[0].stdout.write(packet(1));
  assert.equal((await a.frame()).code,200);
  a.events.onUpdate(a.state);
  await a.time.tick(8500);
  assert.equal((await a.frame()).code,204);
});
test('Watch needs a paired, local, unique owner and an active call',async t=>{
  const a=await captureTest(t);
  assert.equal((await a.send('/state')).body.mirror,true);
  assert.equal((await a.send('/frame','GET',{'X-Mirror-Id':first})).code,401);
  assert.equal((await a.send('/watch','POST',{...mirrorHeaders(),Origin:'https://irrelevant.example'})).code,403);
  assert.equal((await a.watch('bad')).code,403);
  assert.equal(a.opened.length,0);
  assert.equal((await a.watch()).body.status,'choosing');
  assert.equal((await a.watch(other)).code,409);
  assert.equal(a.opened.length,1);
  assert.equal((await a.frame(other)).code,410);
  assert.equal((await a.stop(other)).code,410);
  assert.equal(a.opened[0].killed,false);
  const r = await a.frame();
  assert.equal(r.code,204);
  assert.equal(r.headers['x-mirror-state'],'choosing');
  assert.equal(r.headers['cache-control'],'no-store');
  assert.match(r.headers['access-control-expose-headers'],/X-Mirror-State/i);
  assert.equal((await a.stop()).body.status,'stopped');
  assert.ok(a.opened[0].killed);
  assert.equal((await a.frame()).code,410);
  assert.equal((await a.watch()).code,409);
  a.events.onUpdate({...a.state,channel:null});
  assert.equal((await a.watch(other)).code,409);
  assert.equal(a.opened.length,1);
});
const pageHeaders=(id,channel='1')=>({...mirrorHeaders(id),'X-Mirror-Pages':channel});
test('following needs a local, shared preview in this call and never starts a capture',async t=>{
  const a=await captureTest(t);
  const follow=headers=>a.send('/watch/follow','POST',headers);
  assert.equal((await a.send('/state')).body.mirrorPages,true);
  assert.equal((await follow(pageHeaders(other))).code,410);
  assert.equal((await a.send('/watch','POST',pageHeaders(first,'wrong'))).code,409);
  assert.equal(a.opened.length,0);
  await a.watch();
  assert.equal((await a.send('/state')).body.mirrorActive,false);
  assert.equal((await follow(pageHeaders(other))).code,410);
  await a.stop();
  const owner='c'.repeat(32);
  assert.equal((await a.send('/watch','POST',pageHeaders(owner))).code,200);
  const state=(await a.send('/state')).body;
  assert.equal(state.mirrorActive,true);
  assert.ok(!JSON.stringify(state).includes(owner));
  const remote={...pageHeaders(other),Origin:'https://example.invalid'};
  assert.equal((await a.send('/state','GET',remote)).body.mirrorActive,undefined);
  assert.equal((await follow(remote)).code,403);
  assert.equal((await follow(mirrorHeaders(other))).code,410);
  assert.equal((await follow(pageHeaders(other,'wrong'))).code,409);
  assert.equal((await follow(pageHeaders(owner))).code,409);
  assert.equal((await a.frame(other)).code,410);
  assert.equal((await follow(pageHeaders(other))).code,200);
  a.events.onUpdate({...a.state,channel:{...a.state.channel,id:'2'}});
  assert.equal((await a.frame(other)).code,410);
  assert.equal((await a.send('/state')).body.mirrorActive,false);
  assert.equal((await follow(pageHeaders(other))).code,409);
  assert.equal(a.opened.length,2);
});
test('EDGE pages share one latest frame, separate waits and a single Stop, without sharing crop records',async t=>{
  const a=await captureTest(t);
  const saved=Buffer.from('private crop').toString('base64');
  await a.send('/watch','POST',{...pageHeaders(first),'X-Mirror-Area':'new'});
  const source=a.opened[0];
  await a.send('/watch/follow','POST',pageHeaders(other));
  source.stdout.write('AREA '+saved+'\n'+packet(1));
  const firstRead=await a.frame(other);
  assert.deepEqual(firstRead.body,frame(1));
  assert.equal(firstRead.headers['x-mirror-area'],undefined);
  const owner=await a.frame();
  assert.deepEqual(owner.body,frame(1));
  assert.equal(owner.headers['x-mirror-area'],saved);
  assert.equal((await a.frame(other)).code,204);
  assert.equal((await a.frame()).code,204);
  const wait=id=>a.send('/frame','GET',{...mirrorHeaders(id),'X-Mirror-Wait':'1'});
  const waiting=[];
  for(const id of [first,other]) {
    const arrived=once(a.bridge.server,'request');
    waiting.push(wait(id));
    await arrived;
  }
  source.stdout.write(packet(2)+packet(3));
  for(const result of await Promise.all(waiting)) assert.deepEqual(result.body,frame(3));
  source.stdout.write(packet(4)+'PAUSED\n');
  for(const id of [first,other]) {
    const paused=await a.frame(id);
    assert.equal(paused.code,204);
    assert.equal(paused.headers['x-mirror-state'],'paused');
  }
  assert.equal(a.opened.length,1);
  assert.equal((await a.stop(other)).code,200);
  assert.ok(source.stdin.writableEnded);
  assert.equal((await a.frame()).code,410);
  assert.equal((await a.frame(other)).code,410);
  assert.equal((await a.send('/state')).body.mirrorActive,false);
  const next='d'.repeat(32);
  assert.equal((await a.send('/watch','POST',pageHeaders(next))).code,200);
  assert.equal((await a.stop(first)).code,410);
  assert.equal((await a.stop(other)).code,410);
  assert.equal((await a.frame(next)).code,204);
});
test('a new EDGE page keeps the helper alive through frame requests only',async t=>{
  const a=await captureTest(t);
  await a.send('/watch','POST',pageHeaders(first));
  const source=a.opened[0];
  source.stdout.write(packet(1));
  await a.frame();
  await a.time.tick(9500);
  await a.send('/watch/follow','POST',pageHeaders(other));
  assert.deepEqual((await a.frame(other)).body,frame(1));
  await a.time.tick(9000);
  assert.equal(source.killed,false);
  const next='c'.repeat(32);
  assert.equal((await a.send('/watch/follow','POST',pageHeaders(next))).code,200);
  assert.equal((await a.frame(first)).code,410);
  assert.equal((await a.send('/state')).body.mirrorActive,true);
  await a.time.tick(1000);
  assert.equal(source.killed,true);
  assert.match((await a.frame(other)).body.error,/inactivity/);
  assert.equal((await a.send('/watch/follow','POST',pageHeaders(first))).code,410);
  assert.equal(a.opened.length,1);
});
test('consumes only the latest JPEG across pipe boundaries, clears immediately on pause',async t=>{
  const a=await captureTest(t);
  await a.watch();
  const stream=a.opened[0].stdout;
  stream.write(packet(1)+packet(2).slice(0,5));
  stream.write(packet(2).slice(5));
  const r=await a.frame();
  assert.equal(r.code,200);
  assert.equal(r.headers['cache-control'],'no-store');
  assert.equal(r.headers['x-mirror-state'],'live');
  assert.deepEqual(r.body,frame(2));
  assert.equal((await a.frame()).code,204);
  stream.write(packet(3)+'PAUSED\n');
  const pause=await a.frame();
  assert.equal(pause.code,204);
  assert.equal(pause.headers['x-mirror-state'],'paused');
  stream.write(packet(4));
  assert.deepEqual((await a.frame()).body,frame(4));
  stream.write(packet(5)+'END resized\n');
  assert.match((await a.frame()).body.error,/size/i);
  assert.deepEqual(a.output.filter(e=>e.type==='mirror').map(e=>e.state),['choosing','live','paused','live','off']);
  assert.doesNotMatch(JSON.stringify(a.output),new RegExp(first+'|'+key+'|LIVE'));
});
test('switch, disconnect, tray stop, helper crash and shutdown discard preview and late output',async t=>{
  const a=await captureTest(t);
  await a.watch();
  const child=a.opened[0];
  child.stdout.write(packet(1));
  a.events.onUpdate({...a.state,mute:true});
  assert.equal(child.killed,false);
  a.events.onUpdate({...a.state,channel:{...a.state.channel,id:'next'}});
  assert.equal(child.killed,true);
  assert.match((await a.frame()).body.error,/left/);
  await a.watch(other);
  child.stdout.write(packet(2));
  child.emit('close',0);
  assert.equal((await a.frame(other)).code,204);
  a.bridge.stopMirror();
  assert.ok(a.opened.at(-1).killed);
  await a.watch();
  a.opened.at(-1).emit('error',new Error('private error'));
  assert.match((await a.frame()).body.error,/StreamMirror/);
  await a.watch(other);
  a.events.onError(new Error('disconnect'));
  assert.ok(a.opened.at(-1).killed);
  assert.equal((await a.frame(other)).code,410);
  const b=await captureTest(t);
  await b.watch();
  b.bridge.close();
  assert.ok(b.opened[0].killed);
});
test('timeouts only reset on owner frame requests and apply even during window selection',async t=>{
  const a=await captureTest(t);
  await a.watch();
  await a.time.tick(9000);
  assert.equal((await a.frame()).code,204);
  await a.time.tick(9000);
  await a.frame(other);
  assert.equal(a.opened[0].killed,false);
  await a.time.tick(1001);
  assert.equal(a.opened[0].killed,true);
  assert.match((await a.frame()).body.error,/inactivity/);
  await a.watch(other);
  for(let i=0;i<20;i++) {await a.frame(other);await a.time.tick(9100);}
  assert.equal(a.opened[1].killed,true);
});
test('invalid or oversized pipe output and cancelled dialog never send video', async t=>{
  const a=await captureTest(t);
  await a.watch();
  a.opened.at(-1).stdout.write('LIVE invalid\n');
  assert.equal((await a.frame()).code,410);
  await a.watch(other);
  a.opened.at(-1).stdout.write('A'.repeat(2100000));
  assert.equal((await a.frame(other)).code,410);
  await a.watch();
  a.opened.at(-1).stdout.write('END cancelled\r\n');
  assert.match((await a.frame()).body.error,/cancelled/);
});
const savedCrop = Buffer.alloc(430, 249).toString('base64');
test('behind is a fixed action for the live owner only and reports native success or denial',async t=>{
  const a=await captureTest(t);
  const behind=(id=first)=>a.send('/watch/behind','POST',mirrorHeaders(id));
  assert.equal((await a.send('/state')).body.mirrorBehind,true);
  assert.equal((await behind()).code,410);
  await a.watch();
  const child=a.opened[0];
  assert.equal((await behind()).code,409);
  child.stdout.write(packet(1));
  assert.equal((await behind()).code,409);
  await a.frame();
  assert.equal((await behind(other)).code,410);
  assert.equal((await a.send('/watch/behind?window=any','POST',mirrorHeaders())).code,404);
  assert.equal(child.stdin.read(),null);
  let received=once(child.stdin,'readable');
  const request=behind();
  await received;
  assert.equal(child.stdin.read().toString(),'BEHIND\n');
  assert.equal((await behind()).code,409);
  child.stdout.write('BEHIND ok\n');
  assert.deepEqual((await request).body,{status:'behind'});
  child.stdout.write(packet(2)+'WAITING\n');
  const looking=await a.frame();
  assert.equal(looking.code,204);assert.equal(looking.headers['x-mirror-state'],'searching');
  assert.equal((await behind()).code,409);
  child.stdout.write(packet(3)+'PAUSED\n');
  const pause=await a.frame();
  assert.equal(pause.code,204);assert.equal(pause.headers['x-mirror-state'],'paused');
  received=once(child.stdin,'readable');
  const denied=behind();
  await received;
  assert.equal(child.stdin.read().toString(),'BEHIND\n');
  child.stdout.write('BEHIND denied\n');
  assert.equal((await denied).code,409);
  child.stdout.write(packet(4));
  assert.deepEqual((await a.frame()).body,frame(4));
  assert.equal(child.killed,false);
});
test('a timed-out placement cannot be confirmed by a late reply, and leaving ends a pending action',async t=>{
  const a=await captureTest(t);
  await a.watch();const child=a.opened[0];child.stdout.write(packet(1));await a.frame();
  let received=once(child.stdin,'readable');
  const expired=a.send('/watch/behind','POST',mirrorHeaders());
  await received;child.stdin.read();
  await a.time.tick(2500);
  assert.equal((await expired).code,409);
  assert.equal((await a.send('/watch/behind','POST',mirrorHeaders())).code,409);
  child.stdout.write('BEHIND ok\n');
  received=once(child.stdin,'readable');
  const cancelled=a.send('/watch/behind','POST',mirrorHeaders());
  await received;
  a.events.onUpdate({...a.state,channel:null});
  assert.equal((await cancelled).code,409);
  assert.ok(child.killed);
});
test('detection is explicit, cannot carry a saved area or inject options, and aborts on lost detection',async t=>{
  const a=await captureTest(t);
  const detect=(id=first,extra={})=>a.send('/watch','POST',{...mirrorHeaders(id),'X-Mirror-Mode':'detect',...extra});
  assert.equal((await a.send('/state')).body.mirrorDetect,true);
  assert.equal((await detect(first,{'X-Mirror-Area':'new'})).code,400);
  assert.equal((await detect(first,{'X-Mirror-Mode':'--foo'})).code,400);
  assert.equal(a.opened.length,0);
  assert.equal((await detect()).code,200);
  const task=a.opened[0];
  assert.ok(task.detect && !task.useArea);
  assert.equal(task.stdin.read(),null);
  assert.equal((await a.frame()).headers['x-mirror-state'],'matching');
  task.stdout.write(packet(1));
  assert.deepEqual((await a.frame()).body,frame(1));
  task.stdout.write(packet(2)+'END changed\n');
  assert.equal(task.killed,true);
  assert.match((await a.frame()).body.error,/no longer/);
  await detect(other);
  a.opened.at(-1).stdout.write('END notfound\n');
  assert.match((await a.frame(other)).body.error,/Focus/);
  await detect();
  a.opened.at(-1).stdout.write('AREA '+savedCrop+'\n'+packet(3));
  assert.equal((await a.frame()).code,410);
  await detect(other);
  await a.time.tick(8000);await a.frame(other);await a.time.tick(7001);
  assert.ok(a.opened.at(-1).killed);
});
test('one tap asks for a pop-out or approved crop, with explicit picker fallback',async t=>{
  const a=await captureTest(t);
  assert.equal((await a.send('/state')).body.mirrorQuick,true);
  const quick=(extra,id=first)=>a.send('/watch','POST',{...mirrorHeaders(id),'X-Mirror-Mode':'quick',...extra});
  assert.equal((await quick({})).code,400);
  assert.equal((await quick({'X-Mirror-Area':'--window 100'})).code,400);
  assert.equal((await quick({'X-Mirror-Area':'new','X-Mirror-Mode':'quick --window'})).code,400);
  assert.equal(a.opened.length,0);
  assert.equal((await quick({'X-Mirror-Area':'new'})).body.status,'matching');
  const child=a.opened[0];
  assert.ok(child.useArea && child.quick && !child.detect);
  assert.match(child.stdin.read().toString(),/^AREA [a-f0-9]{64} new\n$/);
  assert.equal((await a.frame()).headers['x-mirror-state'],'matching');
  child.stdout.write(packet(3));
  const seen=await a.frame();
  assert.deepEqual(seen.body,frame(3));
  assert.equal(seen.headers['x-mirror-area'],undefined);
  await a.stop();
  const saved=Buffer.from('opaque saved area').toString('base64');
  assert.equal((await quick({'X-Mirror-Area':saved},other)).code,200);
  assert.ok(a.opened[1].stdin.read().toString().endsWith(' '+saved+'\n'));
  a.opened[1].stdout.write('PICKING\n');
  assert.equal((await a.frame(other)).headers['x-mirror-state'],'choosing');
  a.opened[1].stdout.write('AREA clear\n'+packet(8));
  assert.equal((await a.frame(other)).headers['x-mirror-area'],'clear');
  await a.stop(other);
});
test('a bounded frame wait wakes on fresh video, interruption, timeout and ownership loss',async t=>{
  const a=await captureTest(t);
  await a.area();
  const child=a.opened[0], headers={...mirrorHeaders(),'X-Mirror-Wait':'1'};
  const wait=()=>a.send('/frame','GET',headers);
  child.stdout.write(packet(1));
  assert.deepEqual((await wait()).body,frame(1));
  async function pending(){
    const outstanding=wait();
    // Issue a second request after the first arrives at the bridge.
    await new Promise(resolve=>a.bridge.server.once('request',()=>setImmediate(resolve)));
    assert.equal((await a.frame(other)).code,410);
    return {outstanding};
  }
  let p=await pending();
  child.stdout.write(packet(2)+packet(3));
  assert.deepEqual((await p.outstanding).body,frame(3));
  p=await pending();
  child.stdout.write(packet(4)+'WAITING\n');
  assert.equal((await p.outstanding).headers['x-mirror-state'],'searching');
  child.stdout.write(packet(5));
  assert.deepEqual((await wait()).body,frame(5));
  p=await pending();
  await a.time.tick(46);
  assert.equal((await p.outstanding).code,204);
  p=await pending();
  a.events.onUpdate({...a.state,channel:null});
  assert.equal((await p.outstanding).code,410);
  assert.ok(child.stdin.writableEnded);
});
test('manual Stop revokes access immediately and lets the picker return a parked window',async t=>{
  const a=await captureTest(t);
  await a.area();
  const child=a.opened[0];
  child.stdout.write('PICKING\nAREA clear\n'+packet(5));
  assert.equal((await a.frame()).code,200);
  assert.equal((await a.stop()).code,200);
  assert.ok(child.stdin.writableEnded);
  assert.equal(child.killed,false);
  child.stdout.write(packet(7));
  assert.equal((await a.frame()).code,410);
  child.emit('close');
  await a.time.tick(3100);
  assert.equal(child.killed,false);
  await a.area('new',other);
  const hung=a.opened.at(-1);
  a.events.onUpdate({...a.state,channel:null});
  assert.ok(hung.stdin.writableEnded);
  await a.time.tick(2900);
  assert.ok(hung.killed);
});
test('area setup is opt-in, returns the protected selection on the first delivered frame only', async t=>{
  const a=await captureTest(t);
  assert.equal((await a.send('/state')).body.mirrorArea,true);
  assert.equal((await a.watch()).code,200);
  assert.equal(a.opened[0].useArea,false);
  assert.equal(a.opened[0].stdin.read(),null);
  await a.stop();
  assert.equal((await a.area('new',other)).code,200);
  const helper=a.opened.at(-1);
  assert.equal(helper.useArea,true);
  assert.match(helper.stdin.read().toString(),/^AREA [a-f0-9]{64} new\n$/);
  helper.stdout.write('PICKING\nAREA '+savedCrop+'\n');
  assert.equal((await a.frame(other)).headers['x-mirror-area'],undefined);
  helper.stdout.write(packet(1)+packet(2));
  assert.equal((await a.frame()).code,410);
  assert.ok(!JSON.stringify(await a.send('/state')).includes(savedCrop));
  const firstFrame=await a.frame(other);
  assert.deepEqual(firstFrame.body,frame(2));
  assert.equal(firstFrame.headers['x-mirror-area'],savedCrop);
  assert.match(firstFrame.headers['access-control-expose-headers'],/X-Mirror-Area/);
  helper.stdout.write(packet(3));
  assert.equal((await a.frame(other)).headers['x-mirror-area'],undefined);
  assert.ok(!JSON.stringify(a.output).includes(savedCrop));
});
test('saved area is bound to this channel and pairing across calls, no auto launch on join',async t=>{
  const a=await captureTest(t);
  const context=async id=>{
    assert.equal((await a.area(savedCrop,id)).code,200);
    const child=a.opened.at(-1);
    const input=child.stdin.read().toString().trim().split(' ');
    assert.deepEqual([input[0],input[2]],['AREA',savedCrop]);
    assert.match(input[1],/^[a-f0-9]{64}$/);
    assert.ok(!input[1].includes(key));
    assert.equal((await a.frame(id)).headers['x-mirror-state'],'matching');
    child.stdout.write(packet(7));
    assert.equal((await a.frame(id)).headers['x-mirror-state'],'live');
    return input[1];
  };
  const one=await context(first);
  a.events.onUpdate({...a.state,channel:null});
  a.events.onUpdate(a.state);
  assert.equal(a.opened.length,1);
  assert.equal(await context(other),one);
  a.events.onUpdate({...a.state,channel:{...a.state.channel,id:'3'}});
  assert.equal(a.opened.length,2);
  assert.notEqual(await context(first),one);
  await a.stop(first);
  const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill(){}});
  const b=await fake(t,null,{key:'a'.repeat(20),openMirror:()=>child});
  await b.send('/watch','POST',{...mirrorHeaders(other),'X-Voice-Key':'a'.repeat(20),'X-Mirror-Area':savedCrop});
  assert.notEqual(child.stdin.read().toString().split(' ')[1],one);
});
test('a picker fallback can clear the saved area, and invalid or mixed requests fail closed',async t=>{
  const a=await captureTest(t);
  for(const invalid of ['../odd','too long','A'.repeat(2052),'=aA==','new, new','abc?!']){
    assert.equal((await a.area(invalid)).code,400);
  }
  assert.equal(a.opened.length,0);
  await a.area(savedCrop);
  const child=a.opened.at(-1);
  child.stdout.write('PICKING\n');
  assert.equal((await a.frame()).headers['x-mirror-state'],'choosing');
  child.stdout.write('AREA clear\n'+packet(2));
  assert.equal((await a.frame()).headers['x-mirror-area'],'clear');
  await a.stop();
  await a.area('new',other);
  a.opened.at(-1).stdout.write('AREA bad|token\n'+packet(3));
  assert.equal((await a.frame(other)).code,410);
  await a.area();
  a.opened.at(-1).stdout.write('AREA '+savedCrop+'\nAREA clear\n'+packet(3));
  assert.equal((await a.frame()).code,410);
});

