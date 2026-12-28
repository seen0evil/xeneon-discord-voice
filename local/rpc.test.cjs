'use strict';
// Run: node --test work/local/rpc.test.cjs
// All named pipes and OAuth requests are substituted before calling connect().
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {createHash} = require('node:crypto');
const net = require('node:net');
const {setTimeout:wait} = require('node:timers/promises');
const {connect} = require('./rpc.cjs');
const clientId = '111111111111111111', me = '222222222222222222';
const room = '333333333333333333', friend = '444444444444444444', guild = '555555555555555555';
const sample = () => ({
  id:room, name:'Night call', guild_id:guild,
  voice_states:[
    {user:{id:me, username:'Local', avatar:'c'.repeat(32)}, voice_state:{self_mute:true}},
    {user:{id:friend, username:'Friend', avatar:'evil/url'}, nick:'Nico', voice_state:{deaf:true, self_stream:true}}
  ],
  messages:[{content:'PRIVATE'}]
});
function packet(op, obj) {
  const data = Buffer.from(JSON.stringify(obj));
  const bytes = Buffer.alloc(8+data.length);
  bytes.writeUInt32LE(op); bytes.writeUInt32LE(data.length,4); data.copy(bytes,8);
  return bytes;
}
function mock(t, opts = {}) {
  const seen = [], output = [], errors = [], paths = [], posts = [];
  const s = new EventEmitter();
  const data = {channel:sample(),audio:{mute:true,deaf:false, input:{device_id:'PRIVATE'}}};
  t.mock.method(net,'createConnection', path => {
    paths.push(path);
    const socket = opts.missing || paths.length <= (opts.skip || 0) ? new EventEmitter() : s;
    socket.destroy = () => {
      if (socket.destroyed) return;
      socket.destroyed = true;
      queueMicrotask(()=>socket.emit('close'));
    };
    queueMicrotask(()=>socket === s ? s.emit('connect') : socket.emit('error',new Error('PRIVATE')));
    return socket;
  });
  t.mock.method(global, 'fetch', async (url, init) => {
    posts.push({url,init});
    if (opts.fetchError) throw new Error('PRIVATE');
    return {ok:!opts.denyToken, json:async()=>({access_token:'PRIVATE-access',refresh_token:'PRIVATE-refresh'})};
  });
  const event = (evt, payload) => s.emit('data', packet(1,{cmd:'DISPATCH',evt,data:payload}));
  s.write = bytes => {
    const op = bytes.readUInt32LE(), req = JSON.parse(bytes.subarray(8));
    seen.push({op,req});
    if (op===4) return true;
    queueMicrotask(()=>{
      if (op===0) {
        const ready = packet(1, {cmd:'DISPATCH',evt:'READY',data:{v:1}});
        const combined = Buffer.concat([packet(3,{ping:'echo'}), ready]);
        s.emit('data',combined.subarray(0,3));
        s.emit('data',combined.subarray(3,14));
        s.emit('data',combined.subarray(14));
        return;
      }
      const {cmd,nonce,args} = req;
      if (opts.ignore === cmd) return;
      if (opts.deny === cmd) {
        s.emit('data',packet(1,{cmd,nonce,evt:'ERROR',data:{code:4006,message:'PRIVATE'}}));
        return;
      }
      let result;
      switch(cmd) {
        case 'AUTHORIZE': result={code:'PRIVATE-auth'}; break;
        case 'AUTHENTICATE': result={user:{id:me},scopes:['rpc','identify']}; break;
        case 'GET_SELECTED_VOICE_CHANNEL': result=data.channel; break;
        case 'GET_VOICE_SETTINGS': result=data.audio; break;
        case 'SET_VOICE_SETTINGS': Object.assign(data.audio,args); result=opts.shortReply ? {} : data.audio; break;
        case 'SUBSCRIBE': case 'UNSUBSCRIBE': result={evt:req.evt}; break;
        default: throw new Error('Unexpected RPC command: '+cmd);
      }
      s.emit('data',packet(1,{cmd,nonce,data:result}));
    });
    return true;
  };
  const start = (config={})=>connect({clientId,onUpdate:value=>output.push(value),onError:error=>errors.push(error),...config});
  const calls = cmd=>seen.map(p=>p.req).filter(p=>p.cmd===cmd);
  return {start,calls,seen,output,errors,paths,posts,event,data,s,last:()=>output.at(-1)};
}

test('Discord IPC frame boundaries, ping, PKCE exchange and strictly projected snapshots',async t=>{
  const m = mock(t,{skip:1});
  const session = await m.start(); t.after(session.close);
  assert.deepEqual(m.paths,['\\\\?\\pipe\\discord-ipc-0','\\\\?\\pipe\\discord-ipc-1']);
  assert.deepEqual(m.seen.slice(0,2),[{op:0,req:{v:1,client_id:clientId}},{op:4,req:{ping:'echo'}}]);
  const auth = m.calls('AUTHORIZE')[0].args;
  assert.deepEqual(auth.scopes,['rpc','identify']);
  assert.equal(auth.code_challenge_method,'S256'); assert.equal(auth.redirect_uri,undefined);
  assert.equal(m.posts.length,1);
  const {url,init} = m.posts[0], body = init.body;
  assert.equal(url,'https://discord.com/api/oauth2/token');
  assert.equal(init.method,'POST'); assert.equal(init.redirect,'error');
  assert.equal(body.get('redirect_uri'),'http://127.0.0.1');
  assert.equal(body.get('client_id'),clientId); assert.equal(body.get('code'),'PRIVATE-auth');
  assert.equal(body.has('client_secret'),false);
  assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'),auth.code_challenge);
  assert.deepEqual(m.calls('AUTHENTICATE')[0].args,{access_token:'PRIVATE-access'});
  assert.deepEqual(m.last(),{mute:true,deaf:false,channel:{id:room,name:'Night call',guildId:guild,users:[
    {name:'Local',self:true,mute:true,deaf:false,speaking:false,stream:false,avatar:'https://cdn.discordapp.com/avatars/'+me+'/'+'c'.repeat(32)+'.png?size=64'},
    {name:'Nico',self:false,mute:false,deaf:true,speaking:false,stream:true,avatar:null}
  ]}});
  assert.equal(m.calls('SUBSCRIBE').length,7);
  assert.doesNotMatch(JSON.stringify(m.output),/PRIVATE/);
  assert.equal(m.calls('SET_VOICE_SETTINGS').length,0);
});

test('speaking, roster changes, channel switches, disconnect and no-call state',async t=>{
  const m = mock(t); const session = await m.start(); t.after(session.close);
  m.event('SPEAKING_START',{user_id:friend});
  assert.equal(m.last().channel.users[1].speaking,true);
  m.event('SPEAKING_STOP',{user_id:friend});
  assert.equal(m.last().channel.users[1].speaking,false);
  m.data.channel.voice_states.pop();
  m.event('VOICE_STATE_DELETE',{user:{id:friend}});
  await wait(250); assert.equal(m.last().channel.users.length,1);
  m.data.channel = {...sample(),id:'666666666666666666',guild_id:null,name:'',type:1};
  m.event('VOICE_CHANNEL_SELECT',{channel_id:m.data.channel.id});
  await wait(250); assert.equal(m.last().channel.name,'Direct call');
  assert.equal(m.last().channel.guildId,null); assert.equal(m.calls('UNSUBSCRIBE').length,5);
  m.data.channel = null; m.event('VOICE_CHANNEL_SELECT',{channel_id:null});
  await wait(250); assert.equal(m.last().channel,null);
  assert.equal(m.calls('UNSUBSCRIBE').length,10);
  m.s.emit('error',new Error('PRIVATE'));
  assert.equal(m.errors.length,1); assert.equal(m.errors[0].safe,true);
  assert.doesNotMatch(m.errors[0].message,/PRIVATE/);
  await assert.rejects(session.toggleMute(),/disconnected/);
});

test('fresh reads, serialized toggles, partial response recovery and intentional close',async t=>{
  const m = mock(t,{shortReply:true,deny:'SUBSCRIBE'});
  const session = await m.start(); t.after(session.close);
  m.data.audio.mute = false;
  await Promise.all([session.toggleMute(),session.toggleMute(),session.toggleDeaf()]);
  assert.deepEqual(m.calls('SET_VOICE_SETTINGS').map(p=>p.args),[{mute:true},{mute:false},{deaf:true}]);
  assert.equal(m.last().mute,false); assert.equal(m.last().deaf,true);
  session.close(); session.close(); assert.ok(m.s.destroyed);
  assert.deepEqual(m.errors,[]);
});

test('authorization, token, scope and settings failures never expose raw Discord data',async t=>{
  for(const options of [{deny:'AUTHORIZE'},{denyToken:true},{fetchError:true},{deny:'AUTHENTICATE'},{deny:'GET_VOICE_SETTINGS'}]){
    await t.test(JSON.stringify(options),async nested=>{
      const m = mock(nested,options);
      await assert.rejects(m.start(),e=>e.safe===true && !e.message.includes('PRIVATE'));
      assert.equal(m.s.destroyed,true); assert.deepEqual(m.output,[]); assert.deepEqual(m.errors,[]);
      if(options.deny==='AUTHORIZE') assert.equal(m.posts.length,0);
    });
  }
  const m = mock(t,{deny:'SET_VOICE_SETTINGS'}); const session = await m.start(); t.after(session.close);
  await assert.rejects(session.toggleMute(),/rejected/); assert.equal(m.last().mute,true);
});

test('invalid input never reaches IPC, missing Discord fails after bounded discovery',async t=>{
  const m = mock(t,{missing:true});
  await assert.rejects(m.start({clientId:'wrong'}),/application ID/);
  await assert.rejects(m.start({redirectUri:'https://external.invalid'}),/loopback/);
  assert.equal(m.paths.length,0);
  await assert.rejects(m.start(),/Open Discord/);
  assert.equal(m.paths.length,10); assert.equal(m.posts.length,0);
});

test('authorization timeout closes the pipe and never posts an OAuth request',async t=>{
  const m = mock(t,{ignore:'AUTHORIZE'});
  t.mock.timers.enable({apis:['setTimeout']});
  const opened = m.start();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(m.calls('AUTHORIZE').length,1);
  t.mock.timers.tick(120001);
  await assert.rejects(opened,/timed out/);
  assert.equal(m.s.destroyed,true); assert.equal(m.posts.length,0);
});
