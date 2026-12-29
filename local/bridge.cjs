'use strict';

// Node 22+, no dependencies. The Windows tray manages pairing and startup.
const crypto = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createMirror } = require('./mirror.cjs');
const { createPreferences } = require('./preferences.cjs');

const HOST = '127.0.0.1';
const PORT = 48632;
const REDIRECT = 'http://127.0.0.1';
const ID = /^[1-9]\d{15,19}$/;
const KEY = /^[0-9a-f]{20}$/;
const REQUEST = /^[0-9a-f]{32}$/;
const helpers = new Map([
  ['/share', [path.join(__dirname, 'CallWindow.exe'), ['--share']]],
  ['/call', [path.join(__dirname, 'CallWindow.exe'), ['--call']]]
]);
const offline = message => ({ connected: false, message });
const failure = 'Check Discord desktop and choose Retry in the tray.';
const clock = { now: Date.now, after: setTimeout, cancel: clearTimeout };

function localOrigin(origin) {
  // Qt WebEngine can use a registered local scheme or an opaque origin.
  if (origin === undefined || origin === 'null' || origin === 'file://') return true;
  try {
    const url = new URL(origin);
    if (url.username || url.password) return false;
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    }
    return /^(?:qrc|qt[\w+.-]*|[\w+.-]*(?:icue|corsair|widget)[\w+.-]*):$/i.test(url.protocol);
  } catch { return false; }
}

function pairing(key, emit, time) {
  let current;
  // A new request needs a fresh, unguessable ID. Suppress repeated prompts
  // from the same browser, including delayed polls after a decision.
  const used = new Map();
  const prompts = [];
  function finish(reason='expired') {
    if (!current) return;
    const { id, timer } = current;
    current = null;
    time.cancel(timer);
    used.set(id, time.now() + 120000);
    emit({ type: 'pairEnded', id, reason });
  }
  function expire() {
    if (current && time.now() >= current.expires) finish();
  }
  function decide(id, approved) {
    expire();
    if (current && current.id === id && !current.approved) {
      if (approved) current.approved = true;
      else finish('denied');
    }
  }
  function request(req, reply) {
    if (req.method !== 'POST') return reply(405, offline('Method not allowed.'));
    const id = req.headers['x-voice-request'];
    if (!localOrigin(req.headers.origin) || !REQUEST.test(id)) return reply(403, offline('Request denied.'));
    expire();
    if(req.url==='/pair/cancel'){
      if(current && current.id===id)finish('cancelled');
      return reply(204);
    }
    const now = time.now();
    for (const [old, until] of used) if (now >= until) used.delete(old);
    if (used.has(id)) return reply(403, offline('Pairing ended. Start a new request.'));
    if (current && current.id !== id) return reply(409, offline('Another pairing is in progress.'));
    if (!current) {
      while (prompts.length && prompts[0] <= now - 60000) prompts.shift();
      if (prompts.length >= 4 || now - prompts.at(-1) < 3000) {
        return reply(409, offline('Wait before trying another pairing.'));
      }
      prompts.push(now);
      const code = String(crypto.randomInt(1000000)).padStart(6, '0');
      current = { id, code, approved: false, expires: now + 60000, timer: time.after(finish, 60000) };
      emit({ type: 'pair', id, code });
    }
    if (!current.approved) return reply(202, { code: current.code });
    finish('consumed');
    return reply(200, { key });
  }
  return { request, decide, close: finish };
}

// Match the finger on the EDGE. The 0.7.1–0.7.3 widgets named their requests
// backwards: they sent "next" on a rightward drag and "previous" on a leftward
// drag. Translate those old paths here so installed widgets can stay in place.
const swipeRoutes = new Map([
  ['/swipe/right', 'previous'], ['/swipe/left', 'next'],
  ['/page/next', 'previous'], ['/page/previous', 'next']
]);

// The tray owns the opt-in and input mode. Only a fixed page direction, a
// fresh request ID and a short deadline may reach the Windows process.
function pageNavigation(emit, time, initial) {
  let enabled = initial === true, current, nextAllowed = 0;
  function finish(id, result) {
    if (!current || current.id !== id) return;
    const { timer, reply, expires } = current;
    current = null;
    time.cancel(timer);
    if (time.now() >= expires) return reply(503);
    if (result === 'sent') return reply(204);
    if (result === 'disabled') return reply(409);
    reply(result === 'busy' ? 429 : 503);
  }
  function setEnabled(value) {
    enabled = value === true;
    if (!enabled && current) finish(current.id, 'disabled');
  }
  function request(req, reply) {
    if (req.method !== 'POST') return reply(405);
    if (!localOrigin(req.headers.origin)) return reply(403);
    if (req.headers['transfer-encoding'] !== undefined || (req.headers['content-length'] ?? '0') !== '0') {
      return reply(400);
    }
    if (!enabled) return reply(409);
    const now = time.now();
    if (current || now < nextAllowed) return reply(429);
    nextAllowed = now + 800;
    const id = crypto.randomBytes(16).toString('hex'), expires = now + 1200;
    const direction = swipeRoutes.get(req.url);
    current = { id, expires, reply, timer: time.after(() => finish(id, 'unavailable'), 1200) };
    emit({ type: 'page', direction, id, expires: String(expires) });
  }
  return { get enabled() { return enabled; }, request, finish, setEnabled };
}

function launch(filename, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(filename, args, { shell: false, stdio: 'ignore', cwd: path.dirname(filename) });
    let timer;
    child.once('error', e => { clearTimeout(timer); reject(e); });
    timer = setTimeout(() => { child.unref(); resolve(1); }, 5000);
    child.once('exit', code => { clearTimeout(timer); resolve(code ?? 1); });
  });
}

// Keep requests scoped to the explicit selection. Never put server or channel
// IDs in a URL, and never interpret a missing selection as "all servers".
function selectedServers(value) {
  if (value === 'none') return [];
  if (typeof value !== 'string') return null;
  const ids = value.split(',');
  return ids.length <= 8 && ids.every(id => ID.test(id)) && new Set(ids).size === ids.length ? ids : null;
}

function activity(session, ids) {
  const unavailable = { status:'unavailable', guilds:[], rooms:[] };
  try {
    const feed = session.feed(ids);
    if (!['loading','ready','partial','unavailable'].includes(feed?.status) ||
        !Array.isArray(feed.guilds) || !Array.isArray(feed.rooms)) return unavailable;
    const validId = id => typeof id === 'string' && ID.test(id);
    const label = (s, fallback) => typeof s === 'string' && s.trim() ? s.slice(0,128) : fallback;
    const guilds = feed.guilds.slice(0,200).filter(g => validId(g?.id))
      .map(g => ({ id:g.id, name:label(g.name,'Server') }));
    const selected = new Set(guilds.filter(g => ids.includes(g.id)).map(g => g.id));
    const rooms = [];
    if (feed.status !== 'unavailable') for (const room of feed.rooms.slice(0,100)) {
      if (!validId(room?.id) || !selected.has(room.guildId) || !Array.isArray(room.users)) continue;
      const users = room.users.slice(0,100).filter(u => validId(u?.id)).map(u => ({
        id:u.id, name:label(u.name,'Member'), stream:u.stream === true,
        avatar:typeof u.avatar === 'string' && u.avatar.startsWith('https://cdn.discordapp.com/avatars/'+u.id+'/') ?
          u.avatar.slice(0,256) : null
      }));
      if (users.length) rooms.push({ id:room.id, guildId:room.guildId, name:label(room.name,'Voice channel'), users });
    }
    return { status:feed.status, guilds, rooms };
  } catch {
    // The optional feed must never take the existing call connection offline.
    return unavailable;
  }
}

// Return only the fields the voice panel needs. Nothing else from RPC is exposed.
function snapshot({ channel, mute, deaf }) {
  return {
    connected: true, mirror: true, mirrorArea: true, mirrorDetect: true, mirrorBehind: true, mirrorQuick: true,
    mute: Boolean(mute), deaf: Boolean(deaf),
    channel: !channel ? null : {
      id: String(channel.id), name: String(channel.name), guildId: channel.guildId ? String(channel.guildId) : null,
      users: channel.users.map(u => ({
        ...(typeof u.id === 'string' && ID.test(u.id) ? { id:u.id } : {}),
        name: String(u.name), self: !!u.self, mute: !!u.mute, deaf: !!u.deaf,
        stream: !!u.stream, speaking: !!u.speaking, avatar: typeof u.avatar === 'string' ? u.avatar : null
      }))
    }
  };
}

// This is the only route with a request body. Accept a bounded JSON edit
// only after checking the local origin and the pairing key.
async function editPreferences(req, store, reply) {
  if (req.method === 'GET') return reply(200,store.read());
  if (req.method !== 'POST') return reply(405);
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) return reply(415);
  const size = Number(req.headers['content-length']);
  if (!Number.isInteger(size) || size < 2 || req.headers['transfer-encoding'] !== undefined) return reply(400);
  if (size > 65536) return reply(413);
  let input;
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { return reply(400); }
  try { return reply(200,store.update(input)); }
  catch (error) { return reply(error instanceof TypeError ? 400 : 503); }
}

function createBridge({ key, clientId, connect, runHelper = launch, openMirror, log = () => {}, emit = () => {}, time = clock, silent = false, pageSwipes = false, preferencesFile }) {
  if (typeof key !== 'string' || typeof clientId !== 'string' || !KEY.test(key) || !ID.test(clientId)) {
    throw new Error('Invalid local settings');
  }
  const pair = pairing(key, emit, time);
  const pages = pageNavigation(emit, time, pageSwipes);
  const mirror = createMirror({key, time, emit, openMirror});
  const preferences = createPreferences({key, file:preferencesFile});
  const expected = Buffer.from(key, 'ascii');
  let state = offline('Open Discord and approve the voice connection.');
  let session, pending, closed = false, connecting = false, generation = 0, retryTimer;
  function status(phase, message) {
    log(message);
    emit({ type: 'status', state: phase, message });
  }
  async function start(quiet = silent) {
    if (closed || connecting || session) return;
    time.cancel(retryTimer);
    const attempt = ++generation;
    connecting = true;
    state = offline('Connecting to Discord desktop.');
    status('connecting', state.message);
    const onError = error => {
      if (closed || attempt !== generation) return;
      generation++;
      connecting = false;
      const wasOnline = !!session;
      session = null;
      mirror.sync(null);
      const message = error?.safe === true && typeof error.message === 'string' ? error.message : failure;
      state = offline(message);
      if (error?.retryable === true) {
        retryTimer = time.after(() => void start(wasOnline || quiet), 8000);
        status('waiting', message);
      } else status('error', message);
    };
    try {
      const open = await connect({
        clientId, redirectUri: REDIRECT, silent: quiet === true, onError,
        onUpdate(data) {
          if (!closed && generation === attempt) {
            state = snapshot(data);
            mirror.sync(state.channel?.id, data.channel?.users);
          }
        }
      });
      if (closed || attempt !== generation) return open.close();
      connecting = false;
      session = open;
      status('connected', 'Connected to Discord desktop.');
    } catch (e) { onError(e); }
  }
  const server = http.createServer({ requestTimeout: 8000, headersTimeout: 5000, maxHeaderSize: 8192 }, async (req, res) => {
    const hasEdit = req.url === '/preferences' && req.method === 'POST';
    if (!hasEdit) req.resume();
    const reply = (status, data) => {
      if (hasEdit && !req.readableEnded) req.resume();
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(data === undefined ? '' : JSON.stringify(data));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headersDistinct.host?.length !== 1 || req.headers.host !== HOST + ':' + server.address()?.port) {
      return reply(403, offline('Request denied.'));
    }
    // Pairing requires explicit approval in the tray. All other routes
    // require the secret key, including read-only requests. No cookies.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'X-Mirror-State, X-Mirror-Area');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'X-Voice-Key, X-Voice-Request, X-Voice-Servers, X-Voice-Channel, X-Mirror-Id, X-Mirror-Area, X-Mirror-Mode, X-Mirror-Wait, X-Mirror-Pages, Content-Type');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      res.setHeader('Access-Control-Max-Age', '600');
      return reply(204);
    }
    if (req.url === '/pair' || req.url === '/pair/cancel') return pair.request(req, reply);
    const supplied = req.headers['x-voice-key'];
    if (!KEY.test(supplied) || !crypto.timingSafeEqual(expected, Buffer.from(supplied, 'ascii'))) {
      return reply(401, offline('Check your pairing key.'));
    }
    const route = req.url;
    if (route === '/preferences') {
      if (!localOrigin(req.headers.origin)) return reply(403);
      return editPreferences(req,preferences,reply);
    }
    if (route === '/watch' || route === '/watch/follow' || route === '/watch/stop' || route === '/watch/behind' || route === '/frame') {
      if (!localOrigin(req.headers.origin)) return reply(403,{error:'Request denied.'});
      return mirror.request(req, res, reply, session && state.channel?.id);
    }
    if (swipeRoutes.has(route)) return pages.request(req, reply);
    const canSelect = state.connected && typeof session?.feed === 'function' &&
      typeof session.join === 'function' && typeof session.leave === 'function';
    if (route === '/state' && req.method === 'GET') {
      const data = pages.enabled ? { ...state, pageSwipes: true, swipeDirections: true } : { ...state };
      if (session && state.connected && localOrigin(req.headers.origin)) data.preferencesRevision = preferences.revision;
      if (session && state.channel && localOrigin(req.headers.origin)) {
        data.mirrorPages = true;
        data.mirrorActive = mirror.shared;
      }
      if (canSelect && localOrigin(req.headers.origin)) data.canSelectVoice = true;
      const filter = req.headers['x-voice-servers'];
      if (filter !== undefined) {
        if (!localOrigin(req.headers.origin)) return reply(403);
        const ids = selectedServers(filter);
        if (!ids) return reply(400);
        if (canSelect && !state.channel) data.feed = activity(session, ids);
      }
      return reply(200, data);
    }
    if (route === '/join' || route === '/leave') {
      if (req.method !== 'POST') return reply(405);
      if (!localOrigin(req.headers.origin)) return reply(403);
      const id = req.headers['x-voice-channel'];
      if (!ID.test(id) || req.headers['transfer-encoding'] !== undefined ||
          (req.headers['content-length'] ?? '0') !== '0') return reply(400);
      if (!canSelect) return reply(503);
      if (pending) return reply(409);
      const joining = route === '/join', owner = session;
      if (joining) {
        const ids = selectedServers(req.headers['x-voice-servers']);
        if (!ids?.length) return reply(400);
        if (state.channel || !activity(owner, ids).rooms.some(room => room.id === id)) return reply(409);
      } else if (state.channel?.id !== id) return reply(409);
      pending = true;
      try {
        if (joining) await owner.join(id);
        else await owner.leave(id);
        if (session !== owner || !state.connected) return reply(503);
        return reply((joining ? state.channel?.id === id : !state.channel) ? 204 : 409);
      } catch {
        return reply(409);
      } finally { pending = false; }
    }
    const helper = helpers.get(route);
    if (!helper && !['/mute', '/deafen', '/state'].includes(route)) return reply(404, offline('Unknown action.'));
    if (req.method !== 'POST' || route === '/state') return reply(405, offline('Method not allowed.'));
    if (!state.connected || !session) return reply(503, state.connected ? offline('Discord is starting.') : state);
    if (!state.channel) return reply(409, offline('Join a Discord voice channel first.'));
    if (pending) return reply(409, offline('Wait for the previous action.'));
    pending = true;
    try {
      if (helper) {
        const code = await runHelper(...helper);
        if (code) return reply(409, offline(route === '/share'
          ? 'Open Share Your Screen in Discord manually.' : 'Open the Discord desktop window manually.'));
      }
      else if (route === '/mute') await session.toggleMute();
      else await session.toggleDeaf();
      return reply(state.connected ? 200 : 503, state);
    } catch {
      return reply(503, offline(helper ? 'Could not open the Windows helper.' : 'Discord could not change the audio setting.'));
    } finally { pending = false; }
  });
  function close() {
    if (closed) return;
    closed = true;
    time.cancel(retryTimer);
    mirror.stop();
    pair.close();
    pages.setEnabled(false);
    server.close();
    server.closeAllConnections();
    if (session) session.close();
    session = null;
    state = offline('Bridge stopped.');
  }
  return { server, start, close, retry: () => start(false), decide: pair.decide, stopMirror: mirror.stop,
    setPageSwipes: pages.setEnabled, pageResult: pages.finish };
}

// UTF-8 JSON lines over inherited pipes. No credentials in arguments, logs,
// environment variables, or on disk. Parent exit closes the pipe.
function runTray({ input, output, finish, connect, port = PORT, busyDelay = 5000, preferencesFile }) {
  let bridge, busyTimer, done = false, buffer = '';
  function emit(event) {
    if (!done && output.writable) output.write(JSON.stringify(event) + '\n');
  }
  function stop(code = 0) {
    if (done) return;
    done = true;
    clearTimeout(busyTimer);
    input.pause();
    bridge?.close();
    finish(code);
  }
  function fail(state, message) {
    emit({ type: 'status', state, message });
    stop(1);
  }
  function line(text) {
    const msg = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (!bridge) {
      const { clientId, key, silent, pageSwipes } = msg;
      bridge = createBridge({ clientId, key, connect, emit, silent: silent === true, pageSwipes, preferencesFile });
      bridge.server.on('error', e => {
        if (done) return;
        if (e.code === 'EADDRINUSE') {
          emit({ type:'status', state:'busy', message:'Close the previous Discord Voice window when you’re out of a call. This app will connect automatically when the port is free.' });
          busyTimer=setTimeout(()=>{if(!done) bridge.server.listen(port, HOST);},busyDelay);
        }
        else fail('error', 'Could not open the local bridge.');
      });
      bridge.server.once('listening', () => {if(!done) void bridge.start();});
      bridge.server.listen(port, HOST);
    } else if (msg.cmd === 'stop') stop();
    else if (msg.cmd === 'pageSwipes') bridge.setPageSwipes(msg.enabled);
    else if (msg.cmd === 'pageResult') bridge.pageResult(msg.id, msg.result);
    else if (msg.cmd === 'stopMirror') bridge.stopMirror();
    else if (msg.cmd === 'retry' && bridge.server.listening) void bridge.retry();
    else if (msg.cmd === 'approve' || msg.cmd === 'deny') bridge.decide(msg.id, msg.cmd === 'approve');
  }
  input.setEncoding('utf8');
  input.on('data', chunk => {
    if (done) return;
    buffer += chunk;
    try {
      let i;
      while (!done && (i = buffer.indexOf('\n')) >= 0) {
        const text = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (text.length > 4096) throw Error();
        if (text) line(text);
      }
      if (buffer.length > 4096) throw Error();
    } catch { fail('error', 'Invalid tray configuration or command.'); }
  });
  for (const event of ['end', 'close', 'error']) input.once(event, () => stop());
  output.once('error', () => stop());
  return () => bridge;
}

function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--tray' || process.stdin.isTTY || process.stdout.isTTY) {
    process.exitCode = 1;
    return;
  }
  let connect;
  try {
    if (Number(process.versions.node.split('.')[0]) < 22) throw Error();
    ({ connect } = require('./rpc.cjs'));
  } catch {
    process.stdout.write(JSON.stringify({ type: 'status', state: 'error',
      message: 'Check that Node.js 22 or newer and the voice bridge files are available.' }) + '\n');
    process.exitCode = 1;
    return;
  }
  function finish(code) {
    if (!process.stdout.writable) process.exit(code);
    process.stdout.write('', () => process.exit(code));
    setTimeout(() => process.exit(code), 250).unref();
  }
  const preferencesFile = path.join(process.env.LOCALAPPDATA,'DiscordVoiceEdge','preferences.json');
  runTray({ input: process.stdin, output: process.stdout, connect, finish, preferencesFile });
}
if (require.main === module) main();
module.exports = { createBridge, runTray };
