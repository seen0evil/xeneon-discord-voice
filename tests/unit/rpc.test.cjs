'use strict';
// All named pipes and OAuth requests are substituted before calling connect().
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {createHash} = require('node:crypto');
const net = require('node:net');
const {setTimeout:wait} = require('node:timers/promises');
const {connect} = require('../../local/rpc.cjs');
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
    queueMicrotask(()=>socket === s ? s.emit('connect') : socket.emit('error',
      Object.assign(new Error('PRIVATE'),{code:opts.pipeError || 'ENOENT'})));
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
        if (opts.rejectHandshake) return s.emit('data',packet(2,{code:4000,message:'PRIVATE'}));
        if (opts.hangup === 'HANDSHAKE') return s.emit('end');
        const ready = packet(1, {cmd:'DISPATCH',evt:'READY',data:{v:1}});
        const combined = Buffer.concat([packet(3,{ping:'echo'}), ready]);
        s.emit('data',combined.subarray(0,3));
        s.emit('data',combined.subarray(3,14));
        s.emit('data',combined.subarray(14));
        return;
      }
      const {cmd,nonce,args} = req;
      if (opts.hangup === cmd) return s.emit('end');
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
        case 'GET_GUILDS': result={guilds:data.guilds}; break;
        case 'GET_CHANNELS': result={channels:data.channels[args.guild_id]}; break;
        case 'GET_CHANNEL': result=data.rooms[args.channel_id]; break;
        case 'SELECT_VOICE_CHANNEL':
          data.channel = args.channel_id ? data.rooms[args.channel_id] : null;
          result = data.channel;
          break;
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
  assert.equal(auth.prompt,undefined);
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
    {id:me,name:'Local',self:true,mute:true,deaf:false,speaking:false,stream:false,streamKnown:false,avatar:'https://cdn.discordapp.com/avatars/'+me+'/'+'c'.repeat(32)+'.png?size=64'},
    {id:friend,name:'Nico',self:false,mute:false,deaf:true,speaking:false,stream:true,streamKnown:true,avatar:null}
  ]}});
  assert.equal(m.calls('SUBSCRIBE').length,7);
  assert.doesNotMatch(JSON.stringify(m.output),/PRIVATE/);
  assert.equal(m.calls('SET_VOICE_SETTINGS').length,0);
});

const second = '666666666666666666', other = '777777777777777777', empty = '888888888888888888';
async function idle(t, opts = {}) {
  const m = mock(t,opts);
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval'], now:1000000});
  Object.assign(m.data,{
    channel:null,
    guilds:[{id:guild,name:'Games',icon:'PRIVATE'},{id:second,name:'Other'},{id:'bad'}],
    channels:{
      [guild]:[{id:room,type:2,name:'Night call'},{id:room,type:2,name:'Night call'},
        {id:empty,type:2,name:'No one'},{id:friend,type:0},{id:me,type:13},{id:'broken',type:2}],
      [second]:[{id:other,type:2,name:'Lounge'}]
    },
    rooms:{
      [room]:{...sample(),type:2},
      [empty]:{id:empty,guild_id:guild,type:2,voice_states:[]},
      [other]:{id:other,guild_id:second,type:2,voice_states:[{user:{id:second,username:'Maya'}}]}
    }
  });
  const session = await m.start(); t.after(session.close);
  async function tick(ms=250) {
    t.mock.timers.tick(ms);
    await new Promise(resolve=>setImmediate(resolve));
  }
  async function load(ids=[guild]) {
    const first = session.feed(ids);
    assert.equal(first.status,'loading');
    await tick(0);
    for(let i=0;i<8 && session.feed(ids).status==='loading';i++) await tick();
    return session.feed(ids);
  }
  return {...m,session,tick,load};
}

test('idle directory and voice rosters are demand-driven, shared across widgets and strictly projected',async t=>{
  const m=await idle(t), {session}=m;
  assert.equal(m.calls('GET_GUILDS').length,0);
  assert.deepEqual(session.feed(['bad']),{status:'unavailable',guilds:[],rooms:[]});
  assert.equal(session.feed(Array(9).fill(guild)).status,'unavailable');
  const list=await m.load([]);
  assert.deepEqual(list,{status:'ready',guilds:[{id:guild,name:'Games'},{id:second,name:'Other'}],rooms:[]});
  assert.equal(m.calls('GET_CHANNELS').length,0);
  assert.equal(session.feed([clientId]).status,'unavailable');
  for(let i=0;i<100;i++) {
    session.feed([guild,guild]);
    session.feed([second]);
  }
  assert.equal(m.calls('GET_GUILDS').length,1);
  assert.equal(m.calls('GET_CHANNELS').length,0);
  for(let i=0;i<5;i++) await m.tick();
  assert.deepEqual(m.calls('GET_CHANNELS').map(r=>r.args),[{guild_id:guild},{guild_id:second}]);
  assert.deepEqual(m.calls('GET_CHANNEL').map(r=>r.args),[{channel_id:room},{channel_id:other},{channel_id:empty}]);
  assert.deepEqual(session.feed([guild]),{status:'ready',guilds:list.guilds,rooms:[
    {id:room,guildId:guild,name:'Night call',users:[{id:friend,name:'Nico',avatar:null,stream:true}]}
  ]});
  assert.deepEqual(session.feed([second]).rooms.map(r=>r.id),[other]);
  assert.deepEqual(session.feed([]).rooms,[]);
  assert.deepEqual(m.errors,[]);
  await m.tick(16000);
  assert.equal(m.calls('GET_CHANNEL').length,3);
  assert.equal(m.calls('SELECT_VOICE_CHANNEL').length,0);
});

test('feed denial is nonfatal and distinct from an empty roster or an incomplete view',async t=>{
  for(const cmd of ['GET_GUILDS','GET_CHANNELS','GET_CHANNEL']){
    await t.test(cmd,async tt=>{
      const m=await idle(tt,{deny:cmd});
      const result=await m.load();
      assert.equal(result.status,'unavailable');
      assert.deepEqual(result.rooms,[]);
      assert.deepEqual(m.errors,[]);
      const requests=m.calls(cmd).length;
      await m.tick(1000);
      assert.equal(m.session.feed([guild]).status,'unavailable');
      assert.equal(m.calls(cmd).length,requests);
      assert.equal(m.s.destroyed,undefined);
    });
  }
  const m=await idle(t);
  m.data.rooms[room].guild_id=second;
  const partial=await m.load();
  assert.equal(partial.status,'partial');
  assert.deepEqual(partial.rooms,[]);
  await assert.rejects(m.session.join(room),/changed/);
  assert.equal(m.calls('SELECT_VOICE_CHANNEL').length,0);
});

test('voice selection is explicit, offered-only and synchronized, without force or automatic retries',async t=>{
  const m=await idle(t), {session}=m;
  await assert.rejects(session.join(room),/changed/);
  assert.equal((await m.load()).rooms.length,1);
  await assert.rejects(session.join(empty),/changed/);
  await assert.rejects(session.join(other),/changed/);
  await assert.rejects(session.leave(room),/changed/);
  await session.join(room);
  assert.equal(m.last().channel.id,room);
  assert.equal(session.feed([guild]).status,'unavailable');
  await assert.rejects(session.join(room),/changed/);
  await assert.rejects(session.leave(other),/changed/);
  await session.leave(room);
  assert.equal(m.last().channel,null);
  await assert.rejects(session.join(room),/changed/);
  assert.deepEqual(m.calls('SELECT_VOICE_CHANNEL').map(r=>r.args),[{channel_id:room},{channel_id:null}]);
  assert.deepEqual(m.errors,[]);
});

test('manual Discord changes, stale offers and selection errors never force a switch',async t=>{
  await t.test('manual change before the tap',async tt=>{
    const m=await idle(tt);
    await m.load();
    m.data.channel=m.data.rooms[other];
    await assert.rejects(m.session.join(room),/changed/);
    assert.equal(m.last().channel.id,other);
    m.data.channel=m.data.rooms[room];
    await assert.rejects(m.session.leave(other),/changed/);
    assert.equal(m.calls('SELECT_VOICE_CHANNEL').length,0);
  });
  await t.test('stale room',async tt=>{
    const m=await idle(tt);
    await m.load();
    await m.tick(46000);
    await assert.rejects(m.session.join(room),/changed/);
    assert.equal(m.calls('SELECT_VOICE_CHANNEL').length,0);
  });
  await t.test('denied',async tt=>{
    const m=await idle(tt,{deny:'SELECT_VOICE_CHANNEL'});
    await m.load();
    await assert.rejects(m.session.join(room),e=>e.safe && !e.message.includes('PRIVATE'));
    await m.tick(15000);
    assert.equal(m.calls('SELECT_VOICE_CHANNEL').length,1);
    assert.deepEqual(m.errors,[]);
  });
});

test('an incoming call cancels pending idle discovery, and close stops work',async t=>{
  const m=await idle(t);
  m.session.feed([guild]);
  await m.tick(0);
  await m.tick();
  assert.equal(m.calls('GET_CHANNELS').length,1);
  m.data.channel=sample();
  m.event('VOICE_CHANNEL_SELECT',{channel_id:room});
  assert.equal(m.session.feed([guild]).status,'unavailable');
  await m.tick();
  assert.equal(m.last().channel.id,room);
  assert.equal(m.calls('GET_CHANNEL').length,0);
  m.data.channel=null;
  m.event('VOICE_CHANNEL_SELECT',{channel_id:null});
  await m.tick();
  assert.equal(m.session.feed([guild]).status,'loading');
  m.session.close();
  await m.tick(5000);
  assert.equal(m.session.feed([guild]).status,'unavailable');
  assert.equal(m.calls('GET_CHANNELS').length,1);
  assert.deepEqual(m.errors,[]);
});

test('a fresh empty roster removes a previously occupied room and revokes the Join offer',async t=>{
  const m=await idle(t);
  assert.equal((await m.load()).rooms.length,1);
  m.data.rooms[room].voice_states=[];
  for(let i=0;i<22;i++) {
    m.session.feed([guild]);
    await m.tick(800);
  }
  assert.deepEqual(m.session.feed([guild]).rooms,[]);
  assert.equal(m.session.feed([guild]).status,'ready');
  assert.equal(m.calls('GET_GUILDS').length,1);
  assert.equal(m.calls('GET_CHANNELS').length,1);
  assert.equal(m.calls('GET_CHANNEL').length,4);
  await assert.rejects(m.session.join(room),/changed/);
  assert.equal(m.calls('SELECT_VOICE_CHANNEL').length,0);
});

test('an explicit stream end is distinguishable from a missing Discord field',async t=>{
  const m=mock(t);
  t.mock.timers.enable({apis:['setTimeout']});
  const session=await m.start(); t.after(session.close);
  for(const flag of [false,undefined,true]) {
    m.data.channel.voice_states[1].voice_state.self_stream=flag;
    m.event('VOICE_STATE_UPDATE',{user:{id:friend}});
    t.mock.timers.tick(160);
    await new Promise(resolve=>setImmediate(resolve));
    const user=m.last().channel.users[1];
    assert.equal(user.streamKnown,flag!==undefined);
    assert.equal(user.stream,flag===true);
  }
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
  m.s.emit('error',Object.assign(new Error('PRIVATE'),{code:'ECONNRESET'}));
  assert.equal(m.errors.length,1); assert.equal(m.errors[0].safe,true);
  assert.equal(m.errors[0].retryable,true);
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
      await assert.rejects(m.start(),e=>e.safe===true && !e.retryable && !e.message.includes('PRIVATE'));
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
  await assert.rejects(m.start(),e=>e.safe && e.retryable===true && /Open Discord/.test(e.message));
  assert.equal(m.paths.length,10); assert.equal(m.posts.length,0);
});

test('authorization timeout closes the pipe and never posts an OAuth request',async t=>{
  const m = mock(t,{ignore:'AUTHORIZE'});
  t.mock.timers.enable({apis:['setTimeout']});
  const opened = m.start();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(m.calls('AUTHORIZE').length,1);
  t.mock.timers.tick(120001);
  await assert.rejects(opened,e=>!e.retryable && /timed out/.test(e.message));
  assert.equal(m.s.destroyed,true); assert.equal(m.posts.length,0);
});

test('background reconnect requests existing approval once, without an interactive retry',async t=>{
  await t.test('approved client',async nested=>{
    const m = mock(nested);
    const session = await m.start({silent:true}); nested.after(session.close);
    assert.deepEqual(m.calls('AUTHORIZE').map(p=>p.args.prompt),['none']);
    assert.deepEqual(m.calls('AUTHORIZE')[0].args.scopes,['rpc','identify']);
    m.s.emit('end');
    assert.equal(m.errors.length,1);
    assert.equal(m.errors[0].retryable,true);
  });
  for (const opts of [{missing:true,pipeError:'EACCES'},{rejectHandshake:true},{hangup:'HANDSHAKE'},
    {hangup:'AUTHORIZE'},{deny:'AUTHORIZE'},{deny:'GET_SELECTED_VOICE_CHANNEL'}]) {
    await t.test(JSON.stringify(opts),async nested=>{
      const m = mock(nested,opts);
      await assert.rejects(m.start({silent:true}),e=>e.safe===true && !e.retryable && !e.message.includes('PRIVATE'));
      const approvals = m.calls('AUTHORIZE');
      assert.ok(approvals.length<=1);
      if (approvals.length) assert.equal(approvals[0].args.prompt,'none');
      if (opts.rejectHandshake || opts.hangup==='HANDSHAKE' || opts.missing) assert.equal(approvals.length,0);
      assert.deepEqual(m.errors,[]);
    });
  }
});

test('explicit RPC rejection, rate limiting, revocation and permission errors stop retries',async t=>{
  for(const code of [4000,4002,4003,'EACCES']){
    await t.test(String(code),async nested=>{
      const m = mock(nested);
      const session = await m.start(); nested.after(session.close);
      if (typeof code==='number') m.s.emit('data',packet(2,{code,message:'PRIVATE'}));
      else m.s.emit('error',Object.assign(new Error('PRIVATE'),{code}));
      m.s.emit('close');
      assert.equal(m.errors.length,1);
      assert.equal(m.errors[0].safe,true);
      assert.notEqual(m.errors[0].retryable,true);
      assert.doesNotMatch(m.errors[0].message,/PRIVATE/);
      assert.equal(m.calls('AUTHORIZE').length,1);
    });
  }
});
