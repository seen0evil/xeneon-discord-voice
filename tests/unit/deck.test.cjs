const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../../widget/deck.js'), 'utf8');

function makeBridge({ selected = '', preview = false, initialized = true, tiles = false } = {}) {
  const calls = [], changes = [], listeners = {}, timers = new Map();
  let seq = 0;
  function signal() {
    const handlers = new Set();
    return { connect: f => handlers.add(f), disconnect: f => handlers.delete(f),
      fire: (...args) => handlers.forEach(f => f(...args)), count: () => handlers.size };
  }
  const plugin = {
    connectionStatus: 'Disconnected',
    connectionStatusChanged: signal(), authenticationRequired: signal(), authenticationRejected: signal(),
    buttonIconUpdated: signal(), streamdeckUnreachable: signal(), virtualDeviceCreated: signal(),
    set(status) { this.connectionStatus = status; this.connectionStatusChanged.fire(); },
    connectStreamDeck(...args) { calls.push(['connect', ...args]); this.set('Connecting'); },
    disconnectStreamDeck(...args) { calls.push(['disconnect', ...args]); this.set('Disconnected'); },
    reconnectStreamDeck(...args) { calls.push(['reconnect', ...args]); this.set('Connecting'); },
    updateVirtualDeviceSize(...args) { calls.push(['resize', ...args]); },
    sendKeyPress(...args) { calls.push(['press', ...args]); }
  };
  const ctx = {
    plugins: { Streamdeck: plugin }, uniqueId: 'one', iCUE: { isPreview: preview },
    pluginStreamdeck_initialized: initialized, virtualDeviceId: selected, voiceTiles: tiles,
    CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } },
    dispatchEvent: event => changes.push(event),
    addEventListener: (name, f) => { listeners[name] = f; },
    setTimeout: f => { timers.set(++seq, f); return seq; }, clearTimeout: id => timers.delete(id)
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext('let pluginStreamdeckEvents; const icueEvents = 19;', ctx);
  vm.runInContext(source, ctx);
  assert.equal(vm.runInContext('icueEvents', ctx), 19);
  function init() { vm.runInContext('pluginStreamdeckEvents.onInitialized()', ctx); }
  function tick() { timers.forEach(f => f()); }
  return { ctx, plugin, deck: ctx.voiceDeck, calls, changes, tick, init, listeners };
}

test('No selection never opens or creates a device and no load action is sent', () => {
  const { deck, init, calls } = makeBridge();
  init(); deck.sync(); deck.reconnect();
  assert.equal(deck.getState().configured, false);
  assert.equal(deck.tap(1), false);
  assert.deepEqual(calls, []);
});

test('Wait for provider, respect approval and identify widgets and keys', () => {
  const { plugin, init, deck, calls, changes, tick } = makeBridge({ selected: 'A', initialized: false });
  deck.sync(); assert.equal(calls.length, 0);
  init(); init(); deck.sync();
  assert.deepEqual(calls, [['connect', 'one', 'A', 4, 1]]);
  plugin.authenticationRequired.fire('wrong');
  assert.match(deck.getState().status, /Connecting/);
  plugin.authenticationRequired.fire('one');
  assert.match(deck.getState().status, /Approve/);
  plugin.set('Authenticated'); assert.equal(deck.tap(1), false);
  plugin.set('DeviceOpened'); assert.equal(deck.getState().ready, true);
  const url = 'data:image/png;base64,AA==';
  plugin.buttonIconUpdated.fire('wrong', 0, url);
  plugin.buttonIconUpdated.fire('one', 0, 'https://example.invalid');
  plugin.buttonIconUpdated.fire('one', 9, url);
  plugin.buttonIconUpdated.fire('one', 1, url);
  const icons = deck.getState().icons;
  assert.deepEqual([...icons], [null, url, null, null]);
  icons[1] = null; assert.equal(deck.getState().icons[1], url);
  for (const index of [-1, 4, 1.2, '0']) assert.equal(deck.tap(index), false);
  assert.equal(deck.tap(1), true); assert.equal(deck.tap(1), false);
  tick();
  assert.deepEqual(calls.slice(1), [['press', 'one', 1, true], ['press', 'one', 1, false]]);
  assert.ok(changes.length > 0 && changes.every(e => e.type === 'deckchange'));
});

test('Preview cannot send a press even as the host changes mode', () => {
  const { ctx, plugin, deck, calls } = makeBridge({ selected: 'A', preview: true });
  plugin.set('DeviceOpened');
  assert.equal(deck.getState().ready, false); assert.equal(deck.tap(0), false);
  ctx.iCUE.isPreview = false; deck.sync(); assert.equal(deck.getState().ready, true);
  ctx.iCUE.isPreview = true; assert.equal(deck.tap(0), false);
  assert.equal(calls.length, 1);
});

test('Switch, disconnect and restore release pending buttons and avoid extra listeners', () => {
  const { ctx, plugin, deck, calls, listeners, tick } = makeBridge({ selected: 'A' });
  plugin.set('DeviceOpened'); assert.ok(deck.tap(2));
  ctx.virtualDeviceId = 'B'; assert.equal(deck.tap(3), false); deck.sync();
  tick();
  assert.deepEqual(calls.slice(1), [
    ['press', 'one', 2, true], ['press', 'one', 2, false], ['disconnect', 'one'], ['connect', 'one', 'B', 4, 1]
  ]);
  assert.equal(plugin.buttonIconUpdated.count(), 1);
  plugin.set('AuthenticationRejected'); assert.equal(deck.tap(1), false);
  deck.reconnect(); assert.deepEqual(calls.at(-1), ['reconnect', 'one']);
  plugin.set('DeviceOpened'); assert.ok(deck.tap(0));
  listeners.pagehide(); tick(); assert.equal(plugin.buttonIconUpdated.count(), 0);
  assert.deepEqual(calls.slice(-2), [['press', 'one', 0, false], ['disconnect', 'one']]);
  listeners.pageshow(); assert.deepEqual(calls.at(-1), ['connect', 'one', 'B', 4, 1]);
  ctx.virtualDeviceId = ''; deck.sync();
  assert.equal(deck.getState().configured, false); assert.equal(plugin.buttonIconUpdated.count(), 0);
});

test('Browser without injected iCUE variables loads without calling a provider', () => {
  const ctx = { addEventListener() {}, dispatchEvent() { throw new Error('unexpected event'); } };
  ctx.window = ctx;
  vm.runInNewContext(source, ctx);
  ctx.voiceDeck.sync(); assert.equal(ctx.voiceDeck.tap(0), false);
  assert.equal(ctx.voiceDeck.getState().configured, false);
});

test('The expanded grid accepts eight display tiles but can only press keys 0–3', () => {
  const { plugin, deck, calls, tick } = makeBridge({ selected: 'A', tiles: true });
  assert.deepEqual(calls, [['connect', 'one', 'A', 4, 3]]);
  plugin.set('DeviceOpened');
  assert.equal(deck.getState().tiles, true);
  const url = 'data:image/png;base64,AA==';
  for (let index = 4; index <= 12; index++) {
    plugin.buttonIconUpdated.fire('one', index, url);
    assert.equal(deck.tap(index), false);
  }
  assert.deepEqual([...deck.getState().icons], [...Array(4).fill(null), ...Array(8).fill(url)]);
  assert.ok(deck.tap(3)); tick();
  assert.deepEqual(calls.slice(1), [['press', 'one', 3, true], ['press', 'one', 3, false]]);
});

test('Live grid changes release keys, clear old images and resize just once', () => {
  const { plugin, deck, calls, ctx, tick, changes } = makeBridge({ selected: 'A' });
  const url = 'data:image/png;base64,AA==';
  plugin.set('DeviceOpened');
  plugin.buttonIconUpdated.fire('one', 0, url);
  assert.ok(deck.tap(1));
  ctx.voiceTiles = true;
  assert.equal(deck.tap(2), false);
  deck.sync(); deck.sync(); tick();
  assert.deepEqual(calls.slice(1), [
    ['press', 'one', 1, true], ['press', 'one', 1, false], ['resize', 'one', 4, 3]
  ]);
  assert.deepEqual([...deck.getState().icons], Array(12).fill(null));
  assert.equal(changes.at(-1).detail.tiles, true);
  plugin.buttonIconUpdated.fire('one', 0, url);
  plugin.buttonIconUpdated.fire('one', 11, url);
  assert.equal(deck.getState().icons[11], url);
  ctx.voiceTiles = false;
  deck.sync(); deck.sync();
  plugin.buttonIconUpdated.fire('one', 11, url);
  assert.equal(deck.getState().tiles, false);
  assert.deepEqual([...deck.getState().icons], Array(4).fill(null));
  assert.deepEqual(calls.at(-1), ['resize', 'one', 4, 1]);
  assert.equal(plugin.buttonIconUpdated.count(), 1);
  assert.equal(deck.getState().ready, true);
});

test('Layout settings remain safe with no device or a provider unable to resize', () => {
  const { plugin, deck, calls, ctx } = makeBridge({ tiles: true });
  assert.equal(deck.getState().icons.length, 12);
  ctx.voiceTiles = 'true'; deck.sync();
  assert.equal(deck.getState().tiles, false);
  assert.deepEqual(calls, []);
  ctx.virtualDeviceId = 'B'; deck.sync(); plugin.set('DeviceOpened');
  plugin.updateVirtualDeviceSize = () => { throw new Error('resize unavailable'); };
  ctx.voiceTiles = true; deck.sync();
  assert.deepEqual(calls.slice(-2), [['disconnect', 'one'], ['connect', 'one', 'B', 4, 3]]);
  assert.equal(deck.getState().ready, false);
  assert.equal(deck.getState().tiles, true);
  assert.equal(plugin.buttonIconUpdated.count(), 1);
});
