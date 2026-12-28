// iCUE Stream Deck provider 1.2. This bridge routes key events only.
// The actions assigned to the four keys live in the Stream Deck app.
(() => {
  'use strict';
  const EMPTY = 'Select a virtual device in iCUE';
  const messages = {
    Disconnected: 'Open Stream Deck and reconnect',
    Connecting: 'Connecting to Stream Deck',
    AuthRequested: 'Approve iCUE in Stream Deck',
    AuthenticationRejected: 'Connection declined in Stream Deck',
    Authenticated: 'Waiting for the virtual device',
    DeviceOpened: 'Stream Deck connected'
  };
  const expanded = () => typeof voiceTiles !== 'undefined' && voiceTiles === true;
  const rows = () => expanded() ? 3 : 1;
  const blank = () => Array(4 * rows()).fill(null);
  const validIndex = (i, count) => Number.isInteger(i) && i >= 0 && i < count;
  const deviceId = () => typeof virtualDeviceId === 'string' ? virtualDeviceId.trim() : '';
  const host = () => typeof iCUE === 'undefined' ? null : iCUE;
  const widgetId = () => typeof uniqueId === 'string' && uniqueId ? uniqueId : host()?.widgetId;
  const preview = () => Boolean(host()?.isPreview);
  let state = { ready: false, configured: false, tiles: expanded(), status: EMPTY, icons: blank() };
  let active = null, initialized = null, suspended = false;

  const getState = () => ({ ...state, icons: state.icons.slice() });

  function publish(status, ready = false, icons = state.icons) {
    const configured = Boolean(deviceId());
    const tiles = icons.length === 12;
    if (state.ready === ready && state.configured === configured && state.tiles === tiles && state.status === status &&
        icons.every((icon, index) => icon === state.icons[index])) return;
    state = { ready, configured, tiles, status, icons };
    window.dispatchEvent(new CustomEvent('deckchange', { detail: getState() }));
  }

  // Always pair each down event with an up event, even on page or device changes.
  function release(session, index) {
    if (!session.held.has(index)) return;
    clearTimeout(session.held.get(index));
    session.held.delete(index);
    try { session.plugin.sendKeyPress(session.id, index, false); }
    catch {
      if (session === active) publish('Key release failed. Reconnect Stream Deck');
    }
  }

  function close() {
    const session = active;
    if (!session) return;
    active = null;
    session.held.forEach((_, i) => release(session, i));
    for (const [signal, handler] of session.listeners) {
      try { signal.disconnect?.(handler); } catch { /* Provider was removed. */ }
    }
    try { session.plugin.disconnectStreamDeck(session.id); } catch { /* Already gone. */ }
  }

  function refresh(session, status = session.plugin.connectionStatus) {
    if (session !== active) return;
    if (status !== 'DeviceOpened' || preview()) {
      session.held.forEach((_, i) => release(session, i));
    }
    if (status === 'DeviceOpened' && preview()) return publish('Preview only. Tap on the XENEON');
    if (status === 'DeviceOpened' && typeof session.plugin.sendKeyPress !== 'function') {
      return publish('Stream Deck controls unavailable');
    }
    const clear = status === 'Disconnected' || status === 'AuthenticationRejected';
    publish(messages[status] || 'Waiting for Stream Deck', status === 'DeviceOpened',
      clear ? blank() : state.icons);
  }

  function listen(session, name, callback) {
    const signal = session.plugin[name];
    if (!signal?.connect) return;
    const handler = (...args) => {
      if (active !== session) return;
      if (name !== 'connectionStatusChanged' && args.shift() !== session.id) return;
      callback(...args);
    };
    signal.connect(handler);
    session.listeners.push([signal, handler]);
  }

  function connect(plugin, id, device) {
    const session = { plugin, id, device, rows: rows(), listeners: [], held: new Map() };
    active = session;
    try {
      listen(session, 'connectionStatusChanged', () => refresh(session));
      listen(session, 'authenticationRequired', () => refresh(session, 'AuthRequested'));
      listen(session, 'authenticationRejected', () => refresh(session, 'AuthenticationRejected'));
      listen(session, 'streamdeckUnreachable', () => refresh(session, 'Disconnected'));
      listen(session, 'streamdeckAuthenticated', () => refresh(session));
      listen(session, 'virtualDeviceCreated', value => {
        if (value === session.device) refresh(session);
        else if (value && value !== session.device) {
          close();
          publish('Select the new virtual device in iCUE', false, blank());
        }
      });
      listen(session, 'buttonIconUpdated', (index, url) => {
        if (!validIndex(index, session.rows * 4) || session.rows !== rows()) return;
        const icons = state.icons.slice();
        icons[index] = typeof url === 'string' && /^data:image\/[a-z0-9.+-]+[;,]/i.test(url) ? url : null;
        publish(state.status, state.ready, icons);
      });
      publish(messages.Connecting, false, blank());
      plugin.connectStreamDeck(id, device, 4, session.rows);
      refresh(session);
    } catch {
      close();
      publish('Could not connect to Stream Deck', false, blank());
    }
  }

  function sync() {
    if (suspended) return;
    const device = deviceId(), id = widgetId(), plugin = window.plugins?.Streamdeck;
    if (active && (active.plugin !== plugin || active.device !== device || active.id !== id)) close();
    if (!device) return publish(EMPTY, false, blank());
    if (!id || !plugin || (initialized !== plugin &&
        typeof pluginStreamdeck_initialized !== 'undefined' && !pluginStreamdeck_initialized)) {
      return publish('Waiting for the iCUE Stream Deck provider', false, blank());
    }
    if (active && active.rows !== rows()) {
      const session = active;
      session.held.forEach((_, i) => release(session, i));
      if (plugin.connectionStatus === 'DeviceOpened' && typeof plugin.updateVirtualDeviceSize === 'function') {
        session.rows = rows();
        publish('Updating Stream Deck layout', false, blank());
        try { plugin.updateVirtualDeviceSize(id, 4, session.rows); }
        catch { close(); }
      } else {
        // Reopen with the new grid if the provider cannot resize the current session.
        close();
      }
    }
    if (active) refresh(active);
    else connect(plugin, id, device);
  }

  function reconnect() {
    if (suspended) return false;
    if (!active || active.rows !== rows() || active.device !== deviceId() || active.id !== widgetId() ||
        active.plugin !== window.plugins?.Streamdeck) {
      sync();
      return Boolean(active);
    }
    const session = active;
    if (session.plugin.connectionStatus === 'DeviceOpened' && state.ready) return true;
    try {
      session.held.forEach((_, i) => release(session, i));
      publish(messages.Connecting, false, blank());
      session.plugin.reconnectStreamDeck(session.id);
      if (session.plugin.connectionStatus !== 'Disconnected') refresh(session);
      return true;
    } catch {
      close();
      publish('Could not reconnect to Stream Deck', false, blank());
      return false;
    }
  }

  function tap(index) {
    const session = active;
    // Rows 2 and 3 display voice tiles and never route a key action.
    if (!session || !validIndex(index, 4) || session.rows !== rows() || !state.ready || preview() || suspended ||
        session.device !== deviceId() || session.id !== widgetId() || session.held.has(index) ||
        session.plugin !== window.plugins?.Streamdeck || session.plugin.connectionStatus !== 'DeviceOpened') {
      return false;
    }
    try {
      session.held.set(index, setTimeout(() => release(session, index), 85));
      session.plugin.sendKeyPress(session.id, index, true);
      return true;
    } catch {
      release(session, index);
      publish('Key press failed. Reconnect Stream Deck');
      return false;
    }
  }

  window.voiceDeck = Object.freeze({ sync, reconnect, tap, getState });
  function onInitialized() {
    initialized = window.plugins?.Streamdeck;
    sync();
  }
  // The host can inject either a global lexical binding or a window property.
  if (typeof pluginStreamdeckEvents !== 'undefined' && pluginStreamdeckEvents) {
    pluginStreamdeckEvents.onInitialized = onInitialized;
  } else {
    try { pluginStreamdeckEvents = { onInitialized }; }
    catch { window.pluginStreamdeckEvents = { onInitialized }; }
  }
  window.addEventListener('pagehide', () => {
    suspended = true;
    close();
    publish(deviceId() ? 'Stream Deck disconnected' : EMPTY, false, blank());
  });
  window.addEventListener('pageshow', () => {
    if (!suspended) return;
    suspended = false;
    sync();
  });
  if (typeof pluginStreamdeck_initialized !== 'undefined' && pluginStreamdeck_initialized) onInitialized();
})();
