'use strict';
// Personal, authorized Discord desktop RPC. No secrets on disk and no HTTP listener.
// https://docs.discord.com/developers/topics/rpc
// https://docs.discord.com/developers/topics/oauth2#pkce
const net = require('node:net');
const {randomBytes, randomUUID, createHash} = require('node:crypto');

const validId = id => typeof id === 'string' && /^[1-9]\d{15,19}$/.test(id);
const failure = message => Object.assign(new Error(message), {safe:true});
const retryable = message => Object.assign(failure(message), {retryable:true});
const offline = () => failure('Discord desktop disconnected. Open Discord and reconnect.');
const denied = () => failure('Discord declined access. Check your app’s tester access and authorize it in Discord.');
const noVoice = () => failure('Discord did not grant voice access to this app. Check its RPC permissions.');
const roomEvents = ['VOICE_STATE_CREATE','VOICE_STATE_UPDATE','VOICE_STATE_DELETE','SPEAKING_START','SPEAKING_STOP'];

async function openPipe() {
  let unavailableOnly = true;
  for (let i=0; i<10; i++) {
    const pipe = await new Promise(resolve => {
      const socket = net.createConnection('\\\\?\\pipe\\discord-ipc-' + i);
      let absent = false;
      const timeout = setTimeout(() => socket.destroy(), 750);
      function failed(error) {
        absent = error.code === 'ENOENT' || error.code === 'ECONNREFUSED';
        socket.destroy();
      }
      function closed() {
        clearTimeout(timeout);
        if (!absent) unavailableOnly = false;
        resolve(null);
      }
      socket.once('error', failed);
      socket.once('close', closed);
      socket.once('connect', () => {
        clearTimeout(timeout);
        socket.off('close', closed);
        socket.off('error', failed);
        resolve(socket);
      });
    });
    if (pipe) return pipe;
  }
  if (unavailableOnly) throw retryable('Open Discord desktop and sign in. Waiting for Discord.');
  throw failure('Could not open the Discord desktop connection. Check access and reconnect.');
}

function protocol(socket, dispatch, onClose, isActive) {
  let buffer = Buffer.alloc(0), closed = false;
  const pending = new Map();
  function close(reason = offline()) {
    if (closed) return;
    closed = true;
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(reason);
    }
    pending.clear();
    socket.destroy();
    onClose(reason);
  }
  function write(op, payload) {
    const header = Buffer.alloc(8);
    header.writeUInt32LE(op);
    header.writeUInt32LE(payload.length, 4);
    socket.write(Buffer.concat([header, payload]));
  }
  function request(cmd, args = {}, evt) {
    if (closed) return Promise.reject(offline());
    const hello = cmd === 'HANDSHAKE', nonce = hello ? 'READY' : randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(nonce);
        reject(failure(cmd === 'AUTHORIZE' ? 'Discord authorization timed out. Reconnect to try again.' :
          'Discord did not respond in time. Check Discord and reconnect.'));
      }, cmd === 'AUTHORIZE' ? 120000 : 6000);
      pending.set(nonce, {cmd, resolve, reject, timer});
      try {
        const packet = hello ? args : {cmd, args, nonce, evt};
        write(hello ? 0 : 1, Buffer.from(JSON.stringify(packet)));
      } catch { close(); }
    });
  }
  function receive(frame) {
    const nonce = frame.evt === 'READY' ? 'READY' : frame.nonce;
    const p = pending.get(nonce);
    if (!p) {
      if (!nonce && frame.evt === 'ERROR') close(denied());
      else if (frame.cmd === 'DISPATCH') dispatch(frame.evt, frame.data);
      return;
    }
    pending.delete(nonce);
    clearTimeout(p.timer);
    if (frame.evt === 'ERROR' || (nonce !== 'READY' && frame.cmd !== p.cmd)) {
      if (p.cmd === 'SET_VOICE_SETTINGS') p.reject(failure('Discord rejected the change. Check voice control permissions and other connected apps.'));
      else p.reject(p.cmd.includes('VOICE') ? noVoice() : denied());
    } else p.resolve(frame.data);
  }
  socket.on('data', bytes => {
    try {
      buffer = buffer.length ? Buffer.concat([buffer, bytes]) : bytes;
      while (!closed && buffer.length >= 8) {
        const op = buffer.readUInt32LE(), size = buffer.readUInt32LE(4);
        if (size > 8 * 1024 * 1024) return close();
        if (buffer.length < size + 8) return;
        const payload = buffer.subarray(8, size+8);
        buffer = buffer.subarray(size+8);
        if (op === 3) write(4, payload);
        else if (op === 1) receive(JSON.parse(payload.toString('utf8')));
        else if (op === 2) {
          // Explicit RPC close frames may indicate rejection, revocation or rate
          // limiting. Never start another authorization attempt automatically.
          const code = size ? JSON.parse(payload.toString('utf8'))?.code : null;
          const reason = code === 4000 ? 'Discord rejected your application ID. Check the ID and reconnect.' :
            code === 4003 ? 'Discord access was revoked. Reconnect manually to authorize this app.' :
            code === 4002 ? 'Discord limited connection attempts. Wait before reconnecting.' :
            'Discord closed the RPC session. Check app access and reconnect.';
          close(failure(reason));
        } else if (op !== 4) close();
      }
    } catch { close(failure('The Discord desktop connection returned invalid data. Reconnect to try again.')); }
  });
  // A bare loss of transport is transient only after a fully usable session.
  // A disconnect during the handshake or an approval prompt is terminal.
  function lost() {
    close(isActive() ? retryable('Discord disconnected. Waiting for Discord to reopen.') : offline());
  }
  socket.once('error', error => {
    if (['EPIPE','ECONNRESET','ECONNABORTED','ENOTCONN'].includes(error.code)) lost();
    else close();
  });
  socket.once('end', lost);
  socket.once('close', hadError => hadError ? close() : lost());
  return {request, close};
}

async function authorize(request, clientId, redirectUri, signal, silent) {
  await request('HANDSHAKE', {v:1, client_id:clientId});
  const verifier = randomBytes(32).toString('base64url');
  // The RPC code comes back over this same pipe. Discord uses the app's first
  // registered redirect. The matching URI is supplied in the HTTP exchange only.
  const auth = await request('AUTHORIZE', {
    client_id:clientId, scopes:['rpc','identify'], response_type:'code',
    // Reuse previously authorized scopes on background reconnects. A failed
    // background attempt never falls back to a second interactive request.
    ...(silent === true ? {prompt:'none'} : {}),
    code_challenge:createHash('sha256').update(verifier, 'ascii').digest('base64url'),
    code_challenge_method:'S256'
  });
  if (!auth || typeof auth.code !== 'string' || !auth.code) throw denied();
  let access;
  try {
    const res = await fetch('https://discord.com/api/oauth2/token', {
      method:'POST', redirect:'error', credentials:'omit',
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({client_id:clientId, grant_type:'authorization_code',
        code:auth.code, code_verifier:verifier, redirect_uri:redirectUri}),
      signal:AbortSignal.any([signal, AbortSignal.timeout(15000)])
    });
    if (res.ok) access = (await res.json()).access_token;
  } catch {
    if (signal.aborted) throw offline();
    throw failure('Could not contact Discord for authorization. Check your connection and try again.');
  }
  if (typeof access !== 'string' || !access) throw failure('Discord could not authorize the app. Check the application ID and first OAuth2 redirect URI.');
  const identity = await request('AUTHENTICATE', {access_token:access});
  if (!validId(identity?.user?.id)) throw denied();
  return identity.user.id;
}

const label = (...values) => values.find(v => typeof v === 'string' && v.trim())?.slice(0,128) || '';
function parseChannel(raw, me) {
  if (raw === null) return null;
  if (!validId(raw?.id) || !Array.isArray(raw.voice_states)) throw noVoice();
  const members = new Map();
  for (const row of raw.voice_states) {
    const u = row?.user, v = row?.voice_state || {};
    if (!validId(u?.id)) continue;
    const hash = typeof u.avatar === 'string' && /^(?:a_)?[a-f0-9]{32}$/i.test(u.avatar) ? u.avatar : null;
    members.set(u.id, {
      name:label(row.nick, u.global_name, u.username, 'Member'), self:u.id === me,
      mute:v.mute === true || v.self_mute === true || row.mute === true,
      deaf:v.deaf === true || v.self_deaf === true,
      stream:v.self_stream === true || row.self_stream === true,
      avatar:hash ? 'https://cdn.discordapp.com/avatars/'+u.id+'/'+hash+'.png?size=64' : null
    });
  }
  return {id:raw.id, name:label(raw.name, raw.type === 1 ? 'Direct call' : 'Voice call'),
    guildId:validId(raw.guild_id) ? raw.guild_id : null, members};
}

function settings(data) {
  if (typeof data?.mute !== 'boolean' || typeof data.deaf !== 'boolean') throw noVoice();
  return {mute:data.mute, deaf:data.deaf};
}

async function connect({clientId, redirectUri = 'http://127.0.0.1', onUpdate, onError, silent = false}) {
  if (!validId(clientId)) throw failure('Enter your own Discord application ID.');
  if (typeof redirectUri !== 'string' || !/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?(?:\/[^\s?#]*)?$/.test(redirectUri))
    throw failure('Use a loopback OAuth2 redirect URI such as http://127.0.0.1.');
  if (typeof onUpdate !== 'function' || typeof onError !== 'function') throw failure('Missing Discord session callbacks.');
  const socket = await openPipe();
  const controller = new AbortController(), speaking = new Set();
  let active = false, me, channel = null, voice, poll, refreshTimer, chain = Promise.resolve();
  const {request, close:shutdown} = protocol(socket, dispatch, error => {
    controller.abort();
    clearInterval(poll);
    clearTimeout(refreshTimer);
    const notify = active;
    active = false;
    if (notify) onError(error);
  }, () => active);
  function emit() {
    if (!active) return;
    const current = channel && {
      id:channel.id, name:channel.name, guildId:channel.guildId,
      users:Array.from(channel.members, ([id,user]) => ({...user, speaking:speaking.has(id)}))
    };
    onUpdate({channel:current, ...voice});
  }
  // Subscriptions are optional. Older clients may decline them but allow reads.
  function subscribe(evt, id, remove = false) {
    request(remove ? 'UNSUBSCRIBE' : 'SUBSCRIBE', id ? {channel_id:id} : {}, evt).catch(() => {});
  }
  function replaceChannel(next) {
    const last = channel;
    channel = next;
    if (last?.id !== next?.id) {
      speaking.clear();
      if (last) for (const evt of roomEvents) subscribe(evt, last.id, true);
      if (next) for (const evt of roomEvents) subscribe(evt, next.id);
    }
    for (const id of speaking) if (!next?.members.has(id)) speaking.delete(id);
  }
  async function refresh() {
    const [room, audio] = await Promise.all([request('GET_SELECTED_VOICE_CHANNEL'), request('GET_VOICE_SETTINGS')]);
    voice = settings(audio);
    replaceChannel(parseChannel(room, me));
    emit();
  }
  // Serialize read/modify/write, polling and events. Never retry a toggle.
  function enqueue(operation) {
    const result = chain.then(() => {
      if (!active) throw offline();
      return operation();
    });
    chain = result.catch(() => {});
    return result;
  }
  function scheduleRefresh() {
    if (!active || refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      enqueue(refresh).catch(shutdown);
    }, 160);
  }
  function dispatch(evt, data) {
    if (!active) return;
    if (evt === 'SPEAKING_START' || evt === 'SPEAKING_STOP') {
      if (!channel?.members.has(data?.user_id) || (data.channel_id && data.channel_id !== channel.id)) return;
      if (evt === 'SPEAKING_START') speaking.add(data.user_id);
      else speaking.delete(data.user_id);
      emit();
    } else if (evt === 'VOICE_CHANNEL_SELECT' || evt === 'VOICE_SETTINGS_UPDATE' || roomEvents.includes(evt)) {
      scheduleRefresh();
    }
  }
  function toggle(key) {
    return enqueue(async () => {
      const before = settings(await request('GET_VOICE_SETTINGS'));
      const after = await request('SET_VOICE_SETTINGS', {[key]:!before[key]});
      voice = settings(typeof after?.mute === 'boolean' && typeof after.deaf === 'boolean'
        ? after : await request('GET_VOICE_SETTINGS'));
      emit();
      scheduleRefresh();
      if (voice[key] === before[key]) throw failure('Discord did not apply the change. Check your voice settings.');
    });
  }
  function close() {
    active = false;
    shutdown();
  }
  try {
    me = await authorize(request, clientId, redirectUri, controller.signal, silent);
    subscribe('VOICE_CHANNEL_SELECT');
    subscribe('VOICE_SETTINGS_UPDATE');
    await refresh();
    if (controller.signal.aborted) throw offline();
    active = true;
    poll = setInterval(scheduleRefresh, 12000);
    emit();
    return {toggleMute:() => toggle('mute'), toggleDeaf:() => toggle('deaf'), close};
  } catch (error) {
    close();
    throw error?.safe ? error : offline();
  }
}
module.exports = {connect};
