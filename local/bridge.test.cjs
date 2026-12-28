'use strict';
// No Discord calls, configuration files or Windows programs are used by these tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const { createBridge } = require('./bridge.cjs');
const key = '1234567890abcdef1234';
const clientId = '123456789012345678';
const voice = () => ({
  channel: { id: '1', name: 'Room', guildId: '2',
    users: [{ name: 'You', self: true, stream: true, speaking: false, avatar: null, token: 'hidden' }] },
  mute: false, deaf: false, secret: 'hidden'
});

async function fake(t, fn) {
  const state = voice(), launches = [], events = {};
  const bridge = createBridge({
    key, clientId,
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
  function send(url, method = 'GET', headers = { 'X-Voice-Key': key }) {
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: address, port, path: url, method, headers }, res => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, body: body ? JSON.parse(body) : null }));
      });
      req.on('error', reject);
      req.end();
    });
  }
  return { send, state, events, launches, bridge };
}

test('preflight, origin, host, pairing, method and exact routes', async t => {
  const { send, launches } = await fake(t);
  const pre = await send('/state', 'OPTIONS', { Origin: 'null', 'Access-Control-Request-Private-Network': 'true' });
  assert.equal(pre.code, 204);
  assert.equal(pre.headers['access-control-allow-private-network'], 'true');
  assert.match(pre.headers['access-control-allow-headers'], /X-Voice-Key/i);
  assert.equal(pre.headers['access-control-allow-credentials'], undefined);
  assert.equal((await send('/state', 'GET', { Host: 'external.example', 'X-Voice-Key': key })).code, 403);
  for (const route of ['/state','/mute','/deafen','/call','/share','/watch']) {
    const method = route === '/state' ? 'GET' : 'POST';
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
  for (const route of ['/share','/call','/watch']) assert.equal((await send(route,'POST')).code, 200);
  assert.deepEqual(launches, [
    [path.join(__dirname, 'CallWindow.exe'), ['--share']],
    [path.join(__dirname, 'CallWindow.exe'), ['--call']],
    [path.join(__dirname, '..', 'StreamWindow', 'StreamWindow.exe'), []]
  ]);
  events.exit = 1;
  assert.equal((await send('/share', 'POST')).code, 409);
  events.fail = true;
  const failed = await send('/watch', 'POST');
  assert.equal(failed.code, 503);
  assert.doesNotMatch(failed.body.message, /hidden/);
  events.onUpdate({ ...state, channel: null });
  for (const route of ['/share','/call','/watch']) assert.equal((await send(route,'POST')).code, 409);
  assert.equal(launches.length, 4);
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
