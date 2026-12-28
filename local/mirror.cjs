'use strict';
const path = require('node:path');
const {spawn} = require('node:child_process');
const {timingSafeEqual, createHmac} = require('node:crypto');

function launchMirror(useArea, detect, quick) {
  // Fixed sibling GUI app, no URL, token, HWND or command from HTTP.
  const args=quick ? ['--quick'] : detect ? ['--detect'] : useArea ? ['--area'] : [];
  return spawn(path.join(__dirname, 'StreamMirror.exe'), args, {
    shell: false, cwd: __dirname, stdio: ['pipe','pipe','ignore']
  });
}
const reasons = new Map([
  ['cancelled','Window selection cancelled.'],
  ['notfound','Focus one playing stream in Discord, or choose a window manually.'],
  ['lost','Stream no longer in view. Focus it in Discord and try again.'],
  ['closed','The Discord window closed.'],
  ['resized','Discord changed size. Choose the video area again.'],
  ['unavailable','Window capture is unavailable. Restore Discord and try again.'],
  ['failed','Could not capture this window. Check Discord and try again.'],
  ['timeout','Preview stopped after inactivity.'],
  ['changed','Discord changed views. Choose the video area again.'],
  ['left','You left that call.'],
  ['ended','The Discord stream ended.'],
  ['stopped','Preview stopped.'],
  ['missing','Check the StreamMirror.exe and StreamCapture.dll files.']
]);
const validId = id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
// The native picker alone understands a saved selection. The bridge transports
// only a bounded, canonical, opaque Windows-protected blob. No geometry or HWND.
const validArea = s => typeof s === 'string' && s.length > 0 && s.length <= 2048 &&
  /^[A-Za-z0-9+/]+={0,2}$/.test(s) && Buffer.from(s,'base64').toString('base64') === s;
const matches = (id, entry) => !!entry && timingSafeEqual(Buffer.from(id,'hex'), entry.id);

// One owner, one source and at most one undelivered frame. Early picker
// previews never enter this process. A newly approved window gets a new ID.
function createMirror({key, time, emit, openMirror = launchMirror}) {
  let active = null, last = null, remote = [];
  // The pop-out doesn't identify its broadcaster. Only arm after a live
  // frame and a positive stream signal. Wait for the last remote stream
  // to end; an omitted flag for a still-present broadcaster is inconclusive.
  function checkStreams(m) {
    if (!m.delivered) return;
    const live = remote.filter(u => u.stream);
    if (live.length) m.broadcasters = new Set(live.map(u => u.id));
    if (!m.broadcasters) return;
    if (live.length || remote.some(u => m.broadcasters.has(u.id) && u.streamKnown === false)) {
      time.cancel(m.endCheck);
      m.endCheck = null;
    } else if (m.endCheck == null) {
      m.endCheck = time.after(() => end(m,'ended'), 8000);
    }
  }
  function settle(m, ok) {
    const pending=m.command;
    if(!pending)return;
    m.command=null;
    time.cancel(pending.timer);
    if(pending.reply) {
      if(ok)pending.reply(200,{status:'behind'});
      else pending.reply(409,{error:'Restore Discord, turn off Stay On Top, and switch to your game.'});
    }
  }
  function behind(m,reply) {
    if(!m.delivered || !['live','paused'].includes(m.state))return reply(409,{error:'Wait for the video to start.'});
    if(m.command)return reply(409,{error:'A window request is already pending.'});
    // One fixed command, sent only to the active picker on its inherited pipe.
    // No HWND, PID, or other window selector can come from the widget.
    const cmd=m.command={reply};
    cmd.timer=time.after(()=>{
      if(m.command!==cmd)return;
      cmd.reply=null; // ignore a late acknowledgment until this command drains
      reply(409,{error:'Discord did not respond. Restore it and switch to your game.'});
    },2400);
    try {m.child.stdin.write('BEHIND\n','ascii');}catch{settle(m,false);}
  }
  function end(m, reason) {
    if (!m || m !== active) return;
    active = null;
    settle(m,false);
    last = {id:m.id, reason:reasons.get(reason) || reasons.get('failed')};
    m.frame = null;
    m.approval = null;
    m.pull?.();
    m.pending = '';
    time.cancel(m.idle);
    time.cancel(m.deadline);
    time.cancel(m.endCheck);
    // A manual selection can own a parked pop-out. Closing its command pipe
    // tells the picker to return that window. Invalidate the stream immediately
    // above and allow bounded time for the native finally block to run.
    if (m.useArea && !m.closed) {
      m.shutdown=time.after(()=>{if(!m.closed)try{m.child.kill();}catch{}},2800);
      try { m.child.stdin.end(); } catch { try { m.child.stdin.destroy(); } catch {} }
    } else if (!m.closed) {
      try { m.child.stdin.destroy(); } catch {}
      try { m.child.kill(); } catch {}
    }
    emit({type:'mirror', state:'off'});
  }
  function touch(m) {
    time.cancel(m.idle);
    m.idle = time.after(() => end(m,'timeout'), 10000);
  }
  function update(m, state) {
    if (m.state === state) return;
    if (state === 'live' || state === 'paused') time.cancel(m.deadline);
    m.state = state;
    emit({type:'mirror', state});
  }
  function line(m, s) {
    if(s==='BEHIND ok' || s==='BEHIND denied')return settle(m,s==='BEHIND ok');
    if (s.startsWith('END ')) return end(m, m.detect && s==='END changed'?'lost':s.slice(4));
    if (m.useArea && (m.state === 'matching' || m.state === 'choosing')) {
      if (s === 'PICKING') {
        update(m,'choosing');
        return;
      }
      if (s.startsWith('AREA ')) {
        const result = s.slice(5);
        if (m.approval || (result !== 'clear' && !validArea(result))) return end(m,'failed');
        m.approval = result;
        return;
      }
    }
    if (s === 'PAUSED' || s === 'WAITING') {
      m.frame = null;
      update(m, s==='PAUSED'?'paused':'searching');
      return;
    }
    if (!s.startsWith('LIVE ')) return end(m,'failed');
    const bytes = Buffer.from(s.slice(5),'base64');
    if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8 ||
        bytes.readUInt16BE(bytes.length-2) !== 0xffd9) return end(m,'failed');
    m.frame = bytes;
    update(m,'live');
  }
  function start(id, channelId, area, mode, reply) {
    if (active) return reply(409,{error:'Stop the current preview first.'});
    if (matches(id,last)) return reply(409,{error:'Please start a new preview.'});
    const useArea = area !== undefined;
    const detect = mode === 'detect';
    const quick = mode === 'quick';
    if (mode !== undefined && !(detect && !useArea) && !(quick && useArea)) {
      return reply(400,{error:'Choose one source mode.'});
    }
    if (useArea && area !== 'new' && !validArea(area)) {
      return reply(400,{error:'Choose a new stream area.'});
    }
    let child;
    try { child = openMirror(useArea,detect,quick); }
    catch { return reply(503,{error:reasons.get('missing')}); }
    const m = active = {id:Buffer.from(id, 'hex'),child,channelId,useArea,detect,quick,frame:null,pending:''};
    child.once('error', () => end(m,'missing'));
    child.once('close', () => {m.closed=true;time.cancel(m.shutdown);end(m,'closed');});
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
      if(m.frame || m.state!=='live')m.pull?.();
    });
    touch(m);
    m.deadline = time.after(() => end(m,detect?'notfound':'timeout'),detect?15000:180000);
    update(m, quick || detect || (useArea && area !== 'new') ? 'matching' : 'choosing');
    if (useArea) {
      // Bind reuse to this pairing and the current RPC channel. Neither the
      // channel ID nor the pairing key is made available to the capture helper.
      const context = createHmac('sha256', key).update('DiscordVoice/area/v1/'+channelId).digest('hex');
      try { child.stdin.write('AREA '+context+' '+area+'\n','ascii'); }
      catch { end(m,'failed');return reply(503,{error:reasons.get('failed')}); }
    }
    reply(200,{status:quick?'matching':'choosing'});
  }
  function request(req,res,reply,channelId) {
    const id = req.headers['x-mirror-id'];
    if (req.method !== (req.url === '/frame' ? 'GET' : 'POST')) return reply(405,{error:'Method not allowed.'});
    if (req.url === '/watch' && !channelId) return reply(409,{error:'Join a Discord voice channel first.'});
    if (!validId(id)) return reply(403,{error:'Update the Discord Voice widget and companion.'});
    if (req.url === '/watch') return start(id,channelId,req.headers['x-mirror-area'],req.headers['x-mirror-mode'],reply);
    const m = active;
    if (!matches(id,m)) return reply(410,{error:matches(id,last) ? last.reason : reasons.get('stopped')});
    if (req.url === '/watch/behind') return behind(m,reply);
    if (req.url === '/watch/stop') {
      end(m,'stopped');
      return reply(200,{status:'stopped'});
    }
    touch(m);
    // The decoder consumes only one frame at a time. If this poll arrives
    // just ahead of capture, wait for the next image instead of skipping a
    // display interval. At most one pending response exists per session.
    if(req.headers['x-mirror-wait']==='1' && m.delivered && !m.frame && m.state==='live' && !m.pull) {
      const closed=()=>finish(true);
      const finish=(aborted=false)=>{
        if(m.pull!==finish)return;
        m.pull=null;
        time.cancel(timer);
        res.off('close',closed);
        if(aborted || res.destroyed || res.writableEnded)return;
        if(active!==m)return reply(410,{error:last?.reason || reasons.get('stopped')});
        return deliver(m,res,reply);
      };
      const timer=time.after(finish,45);
      m.pull=finish;
      res.once('close',closed);
      return;
    }
    return deliver(m,res,reply);
  }
  function deliver(m,res,reply) {
    res.setHeader('X-Mirror-State',m.state);
    if (!m.frame) return reply(204);
    const frame = m.frame;
    m.frame = null;
    if (!m.delivered) {
      m.delivered = true;
      checkStreams(m);
    }
    if (m.approval) {
      res.setHeader('X-Mirror-Area',m.approval);
      m.approval = null;
    }
    res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':frame.length});
    res.end(frame);
  }
  return {
    request,
    sync(channelId, users) {
      remote = Array.isArray(users) ? users.filter(u => !u.self).map(({id,stream,streamKnown}) => ({id,stream,streamKnown})) : [];
      if (active && channelId !== active.channelId) end(active,'left');
      else if (active) checkStreams(active);
    },
    stop() { end(active,'stopped'); }
  };
}
module.exports = { createMirror };
