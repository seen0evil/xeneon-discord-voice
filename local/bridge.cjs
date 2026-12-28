'use strict';

// Node 22+, no dependencies. Only the app ID and pairing key survive exit.
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const readline = require('node:readline/promises');
const { spawn } = require('node:child_process');

const HOST = '127.0.0.1';
const PORT = 48632;
const REDIRECT = 'http://127.0.0.1';
const ID = /^[1-9]\d{15,19}$/;
const KEY = /^[0-9a-f]{20}$/;
const helpers = new Map([
  ['/share', [path.join(__dirname, 'CallWindow.exe'), ['--share']]],
  ['/call', [path.join(__dirname, 'CallWindow.exe'), ['--call']]],
  ['/watch', [path.join(__dirname, '..', 'StreamWindow', 'StreamWindow.exe'), []]]
]);
const offline = message => ({ connected: false, message });
const failure = 'Check Discord desktop and restart the bridge.';

function launch(filename, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(filename, args, { shell: false, stdio: 'ignore', cwd: path.dirname(filename) });
    let timer;
    child.once('error', e => { clearTimeout(timer); reject(e); });
    if (!args.length) {
      child.once('spawn', () => { child.unref(); resolve(0); });
    } else {
      timer = setTimeout(() => { child.unref(); resolve(1); }, 5000);
      child.once('exit', code => { clearTimeout(timer); resolve(code ?? 1); });
    }
  });
}

// Return only the fields the voice panel needs. Nothing else from RPC is exposed.
function snapshot({ channel, mute, deaf }) {
  return {
    connected: true, mute: Boolean(mute), deaf: Boolean(deaf),
    channel: !channel ? null : {
      id: String(channel.id), name: String(channel.name), guildId: channel.guildId ? String(channel.guildId) : null,
      users: channel.users.map(u => ({
        name: String(u.name), self: !!u.self, mute: !!u.mute, deaf: !!u.deaf,
        stream: !!u.stream, speaking: !!u.speaking, avatar: typeof u.avatar === 'string' ? u.avatar : null
      }))
    }
  };
}

function createBridge({ key, clientId, connect, runHelper = launch, log = () => {} }) {
  if (!KEY.test(key) || !ID.test(clientId)) throw new Error('Invalid local settings');
  const expected = Buffer.from(key, 'ascii');
  let state = offline('Open Discord and approve the voice connection.');
  let session, pending, closed = false, failed = false;
  const onError = error => {
    if (closed || failed) return;
    failed = true;
    session = null;
    const message = error?.safe === true && typeof error.message === 'string' ? error.message : failure;
    state = offline(message);
    log(message);
  };
  async function start() {
    try {
      const open = await connect({
        clientId, redirectUri: REDIRECT, onError,
        onUpdate(data) {
          if (!closed && !failed) state = snapshot(data);
        }
      });
      if (closed || failed) return open.close();
      session = open;
      log('Discord connected. Keep this window open while using the widget.');
    } catch (e) { onError(e); }
  }
  const server = http.createServer({ requestTimeout: 8000, headersTimeout: 5000, maxHeaderSize: 8192 }, async (req, res) => {
    req.resume();
    const reply = (status, data) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(data === undefined ? '' : JSON.stringify(data));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headersDistinct.host?.length !== 1 || req.headers.host !== HOST + ':' + server.address()?.port) {
      return reply(403, offline('Request denied.'));
    }
    // Local file and iCUE web views have opaque origins. Every non-preflight
    // request must present the randomly generated key. No cookies are used.
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'X-Voice-Key, Content-Type');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      res.setHeader('Access-Control-Max-Age', '600');
      return reply(204);
    }
    const supplied = req.headers['x-voice-key'];
    if (!KEY.test(supplied) || !crypto.timingSafeEqual(expected, Buffer.from(supplied, 'ascii'))) {
      return reply(401, offline('Check your pairing key.'));
    }
    const route = req.url;
    if (route === '/state' && req.method === 'GET') return reply(200, state);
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
    server.close();
    server.closeAllConnections();
    if (session) session.close();
    session = null;
    state = offline('Bridge stopped.');
  }
  return { server, start, close };
}

async function settings(dir, reset) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'pairing.json');
  if (!reset && fs.existsSync(file)) {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (typeof saved.clientId !== 'string' || typeof saved.key !== 'string' ||
        !ID.test(saved.clientId) || !KEY.test(saved.key)) throw new Error('Invalid settings');
    return { clientId: saved.clientId, key: saved.key };
  }
  console.log('In your Discord developer app, use this as the first OAuth2 redirect URL: ' + REDIRECT);
  console.log('Use the numeric Application ID. Never enter a secret or account token.');
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    let clientId;
    do { clientId = (await terminal.question('Discord Application ID: ')).trim(); } while (!ID.test(clientId));
    const config = { clientId, key: crypto.randomBytes(10).toString('hex') };
    fs.writeFileSync(file, JSON.stringify(config), { mode: 0o600, flag: reset ? 'w' : 'wx' });
    return config;
  } finally { terminal.close(); }
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    console.error('Install Node.js 22 or newer.'); process.exitCode = 1; return;
  }
  const { connect } = require('./rpc.cjs');
  const dir = path.join(process.env.LOCALAPPDATA, 'DiscordVoiceEdge');
  const config = await settings(dir, process.argv.includes('--reset'));
  const bridge = createBridge({ ...config, connect, log: console.log });
  bridge.server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? 'Port 48632 is busy. Close the previous bridge before restarting.' : 'Could not open the local bridge.');
    process.exitCode = 1;
  });
  bridge.server.listen(PORT, HOST, () => {
    console.log('\nDiscord Voice for XENEON EDGE');
    console.log('Private pairing key: ' + config.key);
    console.log('Enter this key in the widget. Keep it private. Press Ctrl+C to stop.\n');
    console.log('Check your mic in Discord when closing or reconnecting. Discord can restore the earlier audio settings.\n');
    const stop = () => { bridge.close(); process.exit(0); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    void bridge.start();
  });
}
if (require.main === module) main().catch(() => {
  console.error('Could not start. Check rpc.cjs and your local settings. Use --reset to create a new pairing.');
  process.exitCode = 1;
});
module.exports = { createBridge };
