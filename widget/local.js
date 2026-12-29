/* The pairing key belongs to the local companion. Discord credentials stay in its RPC process. */
window.callLink = (() => {
  const endpoint='http://127.0.0.1:48632/';
  const valid = str => typeof str==='string' && /^[0-9a-f]{20}$/.test(str);
  const validId = str => typeof str==='string' && /^[1-9]\d{15,19}$/.test(str);
  let key='', generation=0, timer, busy=false, latest='', emit, current=null;
  let servers=[];
  let onChange=()=>{}, onFollow, onPreferences;
  let pairing=null;
  function cancelPair(notifyTray=true) {
    const p=pairing;
    if(!p) return;
    pairing=null;
    clearTimeout(p.timer);clearTimeout(p.deadline);clearInterval(p.tick);
    p.request?.abort();
    if(notifyTray && p.code) fetch(endpoint+'pair/cancel',{
      method:'POST',headers:{'X-Voice-Request':p.id},credentials:'omit',redirect:'error',
      cache:'no-store',referrerPolicy:'no-referrer',keepalive:true
    }).catch(()=>{});
  }
  // A pairing request exists only for the lifetime of the confirmation sheet.
  // Use a fresh random capability for each attempt, including explicit retries.
  function pair({showCode,remaining,approved,failed}) {
    cancelPair();
    const p=pairing={expires:Date.now()+60000,code:''};
    const fail=message=>{
      if(pairing!==p) return;
      cancelPair();
      failed(message);
    };
    const expired=()=>fail('This code expired. Try again to get a new one.');
    try {
      p.id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    } catch {
      fail('Pairing is unavailable here. Enter a key manually in settings.');
      return;
    }
    p.deadline=setTimeout(expired,60000);
    p.tick=setInterval(()=>{
      if(pairing===p) remaining(Math.max(0,Math.ceil((p.expires-Date.now())/1000)));
    },1000);
    async function check() {
      if(pairing!==p) return;
      if(Date.now()>=p.expires) return expired();
      const controller=p.request=new AbortController();
      const limit=setTimeout(()=>controller.abort(),6000);
      try {
        const response=await fetch(endpoint+'pair',{
          method:'POST',headers:{'X-Voice-Request':p.id},credentials:'omit',
          cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal
        });
        if(pairing!==p) return;
        if(response.status===403) return fail('Pairing was declined on this PC.');
        if(response.status===409) return fail('Another request is waiting. Dismiss it in Discord Voice, then try again.');
        if(response.status===410) return expired();
        if(response.status!==202 && response.status!==200) return fail('Discord Voice could not pair. Check the app in your Windows tray.');
        const data=await response.json();
        if(pairing!==p) return;
        if(Date.now()>=p.expires) return expired();
        if(response.status===202 && typeof data?.code==='string' && /^\d{6}$/.test(data.code)) {
          if(p.code && p.code!==data.code) return fail('The code changed. Cancel the Windows request and try again.');
          if(!p.code) {p.code=data.code;showCode(p.code);}
          p.timer=setTimeout(check,1500);
        } else if(response.status===200 && p.code && valid(data?.key)) {
          cancelPair(false);
          approved(data.key);
        } else fail('Couldn’t verify the pairing request. Try again.');
      } catch {
        fail('Start Discord Voice on this PC and allow local access in iCUE. Then try again.');
      } finally { clearTimeout(limit); }
    }
    check();
  }
  // Each view uses a fresh ID. Leaving a shared EDGE page must not stop the
  // capture on another page. Only an explicit Stop ends it for everyone.
  let mirror=null;
  const updateHint='Update the Discord Voice companion on this PC to watch in Streams.';
  const detectHint='Finding a stream needs Discord Voice 0.5.0 or later. You can still choose a window manually.';
  const quickHint='One-tap Watch needs Discord Voice 0.7.0 or later. Open Options to choose a window.';
  // The companion owns the encrypted crop record. Treat it as opaque bytes.
  const validArea=value=>typeof value==='string' && value.length>0 && value.length<=2048 &&
    value.length%4===0 && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value);
  function stopMirror(message='',sendStop=!mirror?.shared) {
    const session=mirror;
    if(!session) return;
    mirror=null;
    clearTimeout(session.timer);
    session.controller.abort();
    if(sendStop && session.started) {
      fetch(endpoint+'watch/stop',{method:'POST',headers:session.headers,keepalive:true,
        credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'})
        .catch(()=>{});
    }
    session.ended(message);
  }
  function mirrorFetch(session,path,timeout,area='') {
    // Quick Watch is allowed a crop. Focused detection never receives one.
    // Only the start request gets these options, never frame, behind or stop.
    let headers=session.headers;
    if(path==='watch' && session.quick) headers={...headers,'X-Mirror-Mode':'quick','X-Mirror-Area':area || 'new'};
    else if(path==='watch' && session.detect) headers={...headers,'X-Mirror-Mode':'detect'};
    else if(path==='watch' && area) headers={...headers,'X-Mirror-Area':area};
    else if(path==='frame' && session.waitForFrame) headers={...headers,'X-Mirror-Wait':'1'};
    if(session.shared && (path==='watch' || path==='watch/follow')) headers={...headers,'X-Mirror-Pages':session.channel};
    return fetch(endpoint+path,{
      method:path==='frame'?'GET':'POST',headers,credentials:'omit',
      redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
      signal:AbortSignal.any([session.controller.signal,AbortSignal.timeout(timeout)])
    });
  }
  function mirrorMessage(session,json) {
    const raw=typeof json?.error==='string'?json.error.trim():'';
    const secrets=[session.area,session.received,...Object.values(session.headers)];
    return secrets.some(secret=>secret && raw.includes(secret))?'':raw.slice(0,160);
  }
  async function mirrorError(session,response) {
    const json=await response.json().catch(()=>null);
    if(mirror!==session) return;
    const message=mirrorMessage(session,json);
    stopMirror(message || (response.status===404?updateHint:'The local stream ended. Choose a window to try again.'),
      !session.shared && response.status!==410 && response.status!==409);
  }
  function canBehind() {
    return !!(mirror?.hasFrame && mirror.supportsBehind && !mirror.stateFailures &&
      current?.mirrorBehind===true && current?.channel?.id===mirror.channel);
  }
  // Window placement is an explicit user action. A rejection must never tear
  // down an otherwise healthy preview or trigger another placement request.
  async function behind() {
    if(!canBehind() || mirror.behindBusy) return null;
    const session=mirror;
    session.behindBusy=true;
    try {
      const response=await mirrorFetch(session,'watch/behind',4500);
      const json=await response.json().catch(()=>null);
      if(mirror!==session) return null;
      if(response.status===200 && json?.status==='behind') return 'Discord is behind your other windows.';
      return mirrorMessage(session,json) || 'Couldn’t move Discord behind your game. Restore the window manually.';
    } catch {
      return mirror===session?'Couldn’t reach Discord Voice. Restore the window manually.':null;
    } finally { session.behindBusy=false; }
  }
  function retryFrame(session) {
    if(mirror!==session) return;
    session.nextDue=0;
    session.lastFrame=0;
    session.status('searching');
    session.misses=(session.misses || 0)+1;
    if(session.misses>4) return stopMirror('Video interrupted. Bring Discord back and try again.');
    session.timer=setTimeout(()=>nextFrame(session),Math.min(900,180*session.misses));
  }
  async function nextFrame(session) {
    if(mirror!==session) return;
    // If a call-state request was lost, wait for a fresh channel check before
    // consuming any more private video. A confirmed channel change stops it.
    if(session.stateFailures) {
      session.timer=setTimeout(()=>nextFrame(session),250);
      return;
    }
    const start=performance.now();
    let idleDelay=0;
    try {
      const response=await mirrorFetch(session,'frame',2200);
      if(mirror!==session) return;
      if(session.stateFailures) return retryFrame(session);
      if(response.status===204) {
        const state=response.headers.get('X-Mirror-State');
        session.nextDue=0;
        if(['choosing','paused','matching','searching'].includes(state)) {
          if(state==='choosing') session.manual=true;
          idleDelay=state==='paused'?350:state==='choosing'?210:state==='matching'?95:155;
          session.lastFrame=0;
          session.status(session.detect && state==='choosing'?'matching':state);
        } else {
          // A single miss is often the gap just before the next frame. Back
          // off on a quiet source rather than polling an empty buffer at 30 Hz.
          session.empties=(session.empties || 0)+1;
          idleDelay=session.empties===1?14:session.empties<5?34:95;
          if(session.waitForFrame) idleDelay=Math.max(4,idleDelay-(performance.now()-start));
          if(state!=='live' || !session.lastFrame || start-session.lastFrame>2600) session.status('waiting');
        }
      } else if(response.status===200 && /^image\/jpeg(?:;|$)/i.test(response.headers.get('Content-Type')||'')) {
        // Pass in-memory bytes straight to the decoder. No blob URLs or data URLs.
        const jpeg=await response.blob();
        if(mirror!==session) return;
        if(!jpeg.size || jpeg.size>8*1024*1024) throw new Error('Invalid frame size');
        const bitmap=await createImageBitmap(jpeg);
        try {
          if(mirror!==session) return;
          if(session.stateFailures) return retryFrame(session);
          session.hasFrame=true;
          session.frame(bitmap);
          session.lastFrame=performance.now();
          session.empties=0;
          if(session.supportsAreas && !session.saved && mirror===session) {
            const choice=response.headers.get('X-Mirror-Area');
            if(choice==='clear' || validArea(choice)) {
              session.saved=true;
              session.received=choice==='clear'?'':choice;
              session.remember(session.received);
            } else if(!session.manual && session.area && !session.touched) {
              // A successful match may not repeat the existing token.
              session.touched=true;
              session.remember(session.area);
            }
          }
        } finally { bitmap.close(); }
      } else if(response.status>=500) {
        return retryFrame(session);
      } else {
        await mirrorError(session,response);
        return;
      }
      // One in-flight frame, paced by a monotonic clock. Fetch immediately
      // when decoding took a whole frame, skipping missed slots instead of
      // building up a queue. Never use a visibility-throttled animation loop.
      session.misses=0;
      if(mirror!==session) return;
      if(idleDelay) {
        session.timer=setTimeout(()=>nextFrame(session),idleDelay);
        return;
      }
      const now=performance.now();
      // Ask a few milliseconds early when the companion can hold the GET
      // until its next 30 FPS frame. Older companions return immediately.
      session.nextDue=Math.max(now,(session.nextDue || start)+(session.waitForFrame?29:1000/30));
      if(session.nextDue<=now) nextFrame(session);
      else session.timer=setTimeout(()=>nextFrame(session),session.nextDue-now);
    } catch {
      retryFrame(session);
    }
  }
  async function watch({status,frame,ended,area='',detect=false,quick=false,device=false,follow=false,remember=()=>{}}) {
    if(mirror) return;
    if(!key || !current?.channel || current.mirror!==true) return ended(updateHint);
    if(detect && (detect!==true || area || current.mirrorDetect!==true)) return ended(detectHint);
    if(quick && (quick!==true || detect || current.mirrorQuick!==true)) return ended(quickHint);
    if(typeof createImageBitmap!=='function') return ended('Update iCUE to enable video playback.');
    const session=mirror={controller:new AbortController(),channel:current.channel.id,status,frame,ended,remember,detect,quick,device};
    try {
      const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
      session.headers={'X-Voice-Key':key,'X-Mirror-Id':id};
      // Pre-0.3 companions used /watch for a different action. Never send a
      // start request based only on a cached flag or an audio-command response.
      // Automatic follows are already inside a successful state poll. They
      // must never fall back to /watch if the source disappears meanwhile.
      const fresh=follow?current:await hit('state');
      if(mirror!==session) return;
      if(!fresh.connected || fresh.channel?.id!==session.channel) return stopMirror('The active call changed.');
      if(fresh.mirror!==true) return stopMirror(updateHint);
      if(detect && (current?.mirrorDetect!==true || fresh.mirrorDetect!==true)) return stopMirror(detectHint);
      if(quick && (current?.mirrorQuick!==true || fresh.mirrorQuick!==true)) return stopMirror(quickHint);
      session.waitForFrame=current?.mirrorQuick===true && fresh.mirrorQuick===true;
      session.supportsBehind=current?.mirrorBehind===true && fresh.mirrorBehind===true;
      session.shared=device && current?.mirrorPages && fresh.mirrorPages && validId(session.channel);
      if(follow || (session.shared && fresh.mirrorActive)) {
        if(!session.shared || !fresh.mirrorActive) return stopMirror();
        session.started=true;
        const response=await mirrorFetch(session,'watch/follow',2200);
        if(mirror!==session) return;
        if(response.status!==200) return stopMirror();
        return nextFrame(session);
      }
      session.supportsAreas=quick || (!detect && current?.mirrorArea===true && fresh.mirrorArea===true);
      if(area && (!session.supportsAreas || !validArea(area))) {
        return stopMirror('Saved areas need Discord Voice 0.4.0 or later. Choose a window manually.');
      }
      session.area=area;
      session.manual=!quick && !detect && !area;
      session.started=true;
      const response=await mirrorFetch(session,'watch',6500,session.supportsAreas?(area || 'new'):'');
      if(mirror!==session) return;
      if(response.status!==200) return await mirrorError(session,response);
      const data=await response.json();
      if(mirror!==session) return;
      if(data?.status!=='choosing' && !(quick && data?.status==='matching')) return stopMirror(updateHint);
      status(detect || quick || area?'matching':'choosing');
      nextFrame(session);
    } catch {
      if(mirror===session) stopMirror(follow?'':detect || quick?'Couldn’t find a playing stream. Check Discord Voice on this PC.':'Couldn’t open the window picker. Check Discord Voice on this PC.');
    }
  }
  function stop() {
    stopMirror();
    cancelPair();
    ++generation;
    key=''; clearTimeout(timer); busy=false; current=null; latest=''; emit=null; servers=[]; onFollow=null;onPreferences=null;
  }
  function setServers(ids) {
    const selected=Array.isArray(ids)?[...new Set(ids.filter(validId))].slice(0,8):[];
    if(selected.join()===servers.join()) return;
    servers=selected;
    if(!key || busy || !current?.connected || current.channel) return;
    // Ignore a late reply for the old selection, even when both are empty.
    clearTimeout(timer); latest=''; poll();
  }
  function cleanFeed(feed) {
    if(!['loading','ready','partial','unavailable'].includes(feed?.status) ||
       !Array.isArray(feed.guilds) || !Array.isArray(feed.rooms)) {
      return {status:'unavailable',guilds:[],rooms:[]};
    }
    const name=(value,fallback)=>typeof value==='string'&&value.trim()?value.slice(0,100):fallback;
    const guilds=feed.guilds.slice(0,200).filter(g=>validId(g?.id)).map(g=>({id:g.id,name:name(g.name,'Server')}));
    const selected=new Set(guilds.filter(g=>servers.includes(g.id)).map(g=>g.id));
    const rooms=[];
    if(feed.status!=='unavailable') for(const room of feed.rooms.slice(0,100)) {
      if(!validId(room?.id) || !selected.has(room.guildId) || !Array.isArray(room.users)) continue;
      const users=room.users.slice(0,100).filter(u=>validId(u?.id)).map(u=>({
        id:u.id,name:name(u.name,'Member'),stream:u.stream===true,
        avatar:typeof u.avatar==='string'&&u.avatar.startsWith('https://cdn.discordapp.com/avatars/'+u.id+'/')?
          u.avatar.slice(0,256):null
      }));
      if(users.length) rooms.push({id:room.id,guildId:room.guildId,name:name(room.name,'Voice channel'),users});
    }
    return {status:feed.status,guilds,rooms};
  }
  function clean(data) {
    if(data?.connected!==true) return {connected:false,message:String(data?.message||'Allow the connection in Discord Desktop.').slice(0,180)};
    const ch=data.channel;
    if(!ch) return {connected:true,channel:null,mute:!!data.mute,deaf:!!data.deaf};
    if(!Array.isArray(ch.users)) throw new Error('Unexpected call data');
    return {connected:true,mute:!!data.mute,deaf:!!data.deaf,channel:{
      id:String(ch.id||''),name:String(ch.name||'Voice call').slice(0,100),
      users:ch.users.map(u=>({
        ...(validId(u.id)?{id:u.id}:{}),
        name:String(u.name||'Member').slice(0,100),self:!!u.self,
        mute:!!u.mute,deaf:!!u.deaf,stream:!!u.stream,speaking:!!u.speaking,
        avatar:/^https:\/\/cdn\.discordapp\.com\/(?:avatars|embed\/avatars)\//.test(u.avatar)?u.avatar:null
      }))
    }};
  }
  function publish(data) {
    if(mirror && (data.channel?.id!==mirror.channel || data.mirror!==true ||
        (mirror.detect && data.mirrorDetect!==true) || (mirror.quick && data.mirrorQuick!==true))) stopMirror();
    if(mirror) {
      mirror.stateFailures=0;
      if(data.mirrorQuick!==true) mirror.waitForFrame=false;
    }
    const json=JSON.stringify(data);
    if(latest!==json) {latest=json;current=data;onChange(data);}
  }
  async function preferences(edit) {
    if(!key) throw new Error('Not paired');
    const headers={'X-Voice-Key':key};
    if(edit) headers['Content-Type']='application/json';
    const response=await fetch(endpoint+'preferences',{
      method:edit?'POST':'GET',headers,body:edit?JSON.stringify(edit):undefined,
      credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
      keepalive:!!edit,signal:AbortSignal.timeout(3500)
    });
    if(!response.ok) throw new Error('Preferences unavailable');
    const result=await response.json();
    if(!/^[0-9a-f]{32}$/.test(result?.revision) || !result.values || typeof result.values!=='object') {
      throw new Error('Invalid preferences');
    }
    return result;
  }
  async function hit(path,feedRequested=false) {
    const headers={'X-Voice-Key':key};
    if(feedRequested) headers['X-Voice-Servers']=servers.join()||'none';
    const res=await fetch(endpoint+path,{method:path==='state'?'GET':'POST',
      headers,credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(path==='state'?(mirror?2200:3000):8500)});
    if(res.status===401 || res.status===403) return {connected:false,message:'Pairing key rejected. Open Settings to pair again or check your iCUE key.'};
    if(!res.ok) throw new Error('Companion unavailable');
    const json=await res.json(), data=clean(json);
    // Navigating the display does not need an active Discord connection.
    data.pageSwipes=path==='state'?json.pageSwipes===true:current?.pageSwipes===true;
    data.swipeDirections=path==='state'?json.swipeDirections===true:current?.swipeDirections===true;
    if(data.connected) {
      if(path==='state' && /^[0-9a-f]{32}$/.test(json.preferencesRevision)) data.preferencesRevision=json.preferencesRevision;
      data.canSelectVoice=path==='state'?json.canSelectVoice===true:current?.canSelectVoice===true;
      if(data.canSelectVoice && !data.channel) {
        data.feed=feedRequested || json.feed ? cleanFeed(json.feed) : {status:'loading',guilds:[],rooms:[]};
      }
      data.mirror=path==='state'?json.mirror===true:current?.mirror===true;
      data.mirrorArea=data.mirror && (path==='state'?json.mirrorArea===true:current?.mirrorArea===true);
      data.mirrorDetect=data.mirror && (path==='state'?json.mirrorDetect===true:current?.mirrorDetect===true);
      data.mirrorBehind=data.mirror && (path==='state'?json.mirrorBehind===true:current?.mirrorBehind===true);
      data.mirrorQuick=data.mirror && (path==='state'?json.mirrorQuick===true:current?.mirrorQuick===true);
      data.mirrorPages=data.mirror && (path==='state'?json.mirrorPages===true:current?.mirrorPages===true);
      data.mirrorActive=data.mirrorPages && (path==='state'?json.mirrorActive===true:current?.mirrorActive===true);
    }
    return data;
  }
  async function poll() {
    const id=generation, ticket=emit={};
    if(!key || busy) return;
    // Old companions don't allow the new CORS headers. Probe for support
    // with a regular state request before sending a selection.
    const feedRequested=current?.canSelectVoice===true && !current.channel;
    try {
      const {preferencesRevision,...data}=await hit('state',feedRequested);
      if(id!==generation || emit!==ticket) return;
      // Load the profile before the first roster or server request. A stale
      // local favorite must not appear briefly while a page is reopening.
      if(data.connected) {
        const loading=onPreferences?.(preferencesRevision);
        if(!current?.connected && loading) await loading;
      }
      if(id===generation && emit===ticket) {
        publish(data);
        if(!mirror && data.mirrorActive) onFollow?.();
      }
    } catch {
      if(id===generation && emit===ticket) {
        if(mirror?.started && (mirror.stateFailures || 0)<2) {
          mirror.stateFailures=(mirror.stateFailures || 0)+1;
          mirror.lastFrame=0;
          mirror.status('searching');
        } else publish({connected:false,message:'Start Discord Voice on this PC and allow local access in iCUE.'});
      }
    } finally {
      const discover=!feedRequested && current?.canSelectVoice && !current.channel;
      if(id===generation && emit===ticket) timer=setTimeout(poll,discover?0:mirror?.stateFailures?350:current?.connected?800:4000);
    }
  }
  function start(value,callback,follow,syncPreferences) {
    const selection=key?[]:servers;
    stop();servers=selection;onChange=callback;onFollow=follow;onPreferences=syncPreferences;
    if(!valid(value)) return publish({connected:false,message:'Check the 20-character key shown in the companion.'});
    key=value;poll();
  }
  async function selectVoice(action,channel) {
    if(!key || busy || !current?.canSelectVoice || !validId(channel)) return false;
    const headers={'X-Voice-Key':key,'X-Voice-Channel':channel};
    if(action==='join') {
      if(current.channel || !current.feed?.rooms.some(r=>r.id===channel && servers.includes(r.guildId))) return false;
      headers['X-Voice-Servers']=servers.join();
    } else if(current.channel?.id!==channel) return false;
    const id=generation;
    clearTimeout(timer);emit=null;busy=true;
    try {
      const res=await fetch(endpoint+action,{method:'POST',headers,credentials:'omit',cache:'no-store',
        redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
      return id===generation && res.status===204;
    } catch {return false;}
    finally {
      // A lost response may still mean Discord switched. Re-read once and
      // never retry an action that joins or disconnects a voice channel.
      if(id===generation) {busy=false;await poll();}
    }
  }
  async function send(action) {
    if(!['mute','deafen','share','call'].includes(action) || !key || busy || !current?.channel) return false;
    const id=generation;
    clearTimeout(timer);emit=null;busy=true;
    try {
      const data=await hit(action);
      if(id!==generation) return false;
      publish(data);return data.connected===true;
    } catch {return false;}
    finally {if(id===generation) {busy=false;timer=setTimeout(poll,200);}}
  }
  async function turnPage(direction) {
    if(!key || !current?.pageSwipes || !['right','left'].includes(direction)) return;
    // Older companions accept page names. Choose one endpoint before sending the gesture.
    const path=current.swipeDirections?'swipe/'+direction:'page/'+(direction==='right'?'previous':'next');
    const id=generation;
    try {
      const response=await fetch(endpoint+path,{
        method:'POST',headers:{'X-Voice-Key':key},credentials:'omit',cache:'no-store',
        redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(1800)
      });
      if(id!==generation || response.status===204) return;
      if(response.status===429) return 'Release any held shortcut keys and swipe again.';
      if(response.status===409) return 'Enable EDGE page swipes in the Discord Voice tray menu.';
    } catch { /* Never repeat a page change if the reply was lost. */ }
    if(id===generation) return 'Couldn’t turn the page. Check iCUE and Discord Voice.';
  }
  return Object.freeze({start,stop,send,setServers,preferences,join:id=>selectVoice('join',id),leave:id=>selectVoice('leave',id),
    turnPage,valid,pair,cancelPair,watch,stopMirror:()=>stopMirror('',true),detachMirror:()=>stopMirror(),
    isDeviceMirror:()=>!!mirror?.device,validArea,canBehind,behind});
})();
