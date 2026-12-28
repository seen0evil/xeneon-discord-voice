'use strict';
const path = require('node:path');
const {spawn} = require('node:child_process');
const {timingSafeEqual} = require('node:crypto');

function launchMirror() {
  // Fixed sibling GUI app, no URL, token, HWND or command from HTTP.
  return spawn(path.join(__dirname, 'StreamMirror.exe'), [], {
    shell: false, cwd: __dirname, stdio: ['pipe','pipe','ignore']
  });
}
const reasons = new Map([
  ['cancelled','Window selection cancelled.'],
  ['closed','The Discord window closed.'],
  ['resized','Discord changed size. Choose the video area again.'],
  ['unavailable','Window capture is unavailable. Restore Discord and try again.'],
  ['failed','Could not capture this window. Check Discord and try again.'],
  ['timeout','Preview stopped after inactivity.'],
  ['changed','Discord changed views. Choose the video area again.'],
  ['left','You left that call.'],
  ['stopped','Preview stopped.'],
  ['missing','Check the StreamMirror.exe and StreamCapture.dll files.']
]);
const validId = id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
const matches = (id, entry) => !!entry && timingSafeEqual(Buffer.from(id,'hex'), entry.id);

// One owner, one source and at most one undelivered frame. Early picker
// previews never enter this process. A newly approved window gets a new ID.
function createMirror({time, emit, openMirror = launchMirror}) {
  let active = null, last = null;
  function end(m, reason) {
    if (!m || m !== active) return;
    active = null;
    last = {id:m.id, reason:reasons.get(reason) || reasons.get('failed')};
    m.frame = null;
    m.pending = '';
    time.cancel(m.idle);
    time.cancel(m.deadline);
    try { m.child.stdin.destroy(); } catch {}
    try { m.child.kill(); } catch {}
    emit({type:'mirror', state:'off'});
  }
  function touch(m) {
    time.cancel(m.idle);
    m.idle = time.after(() => end(m,'timeout'), 10000);
  }
  function update(m, state) {
    if (m.state === state) return;
    if (state !== 'choosing') time.cancel(m.deadline);
    m.state = state;
    emit({type:'mirror', state});
  }
  function line(m, s) {
    if (s.startsWith('END ')) return end(m, s.slice(4));
    if (s === 'PAUSED') {
      m.frame = null;
      update(m, 'paused');
      return;
    }
    if (!s.startsWith('LIVE ')) return end(m,'failed');
    const bytes = Buffer.from(s.slice(5),'base64');
    if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8 ||
        bytes.readUInt16BE(bytes.length-2) !== 0xffd9) return end(m,'failed');
    m.frame = bytes;
    update(m,'live');
  }
  function start(id, channelId, reply) {
    if (active) return reply(409,{error:'Stop the current preview first.'});
    if (matches(id,last)) return reply(409,{error:'Please start a new preview.'});
    let child;
    try { child = openMirror(); }
    catch { return reply(503,{error:reasons.get('missing')}); }
    const m = active = {id:Buffer.from(id, 'hex'),child,channelId,frame:null,pending:''};
    child.once('error', () => end(m,'missing'));
    child.once('close', () => end(m,'closed'));
    child.stdout.on('error', () => end(m,'failed'));
    child.stdin.on('error', () => end(m,'failed'));
    child.stdout.setEncoding('ascii');
    child.stdout.on('data', chunk => {
      if (active !== m) return;
      m.pending += chunk;
      if (m.pending.length > 2097152) return end(m,'failed');
      let i;
      while (active === m && (i=m.pending.indexOf('\n')) !== -1) {
        const s = m.pending.slice(0,i).trimEnd();
        m.pending = m.pending.slice(i+1);
        line(m,s);
      }
    });
    touch(m);
    m.deadline = time.after(() => end(m,'timeout'),180000);
    update(m, 'choosing');
    reply(200,{status:'choosing'});
  }
  function request(req,res,reply,channelId) {
    const id = req.headers['x-mirror-id'];
    if (req.method !== (req.url === '/frame' ? 'GET' : 'POST')) return reply(405,{error:'Method not allowed.'});
    if (req.url === '/watch' && !channelId) return reply(409,{error:'Join a Discord voice channel first.'});
    if (!validId(id)) return reply(403,{error:'Update the Discord Voice widget and companion.'});
    if (req.url === '/watch') return start(id,channelId,reply);
    const m = active;
    if (!matches(id,m)) return reply(410,{error:matches(id,last) ? last.reason : reasons.get('stopped')});
    if (req.url === '/watch/stop') {
      end(m,'stopped');
      return reply(200,{status:'stopped'});
    }
    touch(m);
    res.setHeader('X-Mirror-State',m.state);
    if (!m.frame) return reply(204);
    const frame = m.frame;
    m.frame = null;
    res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':frame.length});
    res.end(frame);
  }
  return {
    request,
    sync(channelId) { if (active && channelId !== active.channelId) end(active,'left'); },
    stop() { end(active,'stopped'); }
  };
}
module.exports = { createMirror };
