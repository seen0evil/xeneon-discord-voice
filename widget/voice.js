(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const deck = window.voiceDeck;
  const link=window.callLink;
  let call=null, localKey='', nativeKey='', focusDemo=true, activeScope='';
  const focused=()=>mode==='call' || (demo() && focusDemo);
  const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true" ' +
    (name==='discord' ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"') +
    '>'+window.voiceSymbols[name]+'</svg>';
  document.querySelectorAll('[data-icon]').forEach(el=>{ el.innerHTML=icon(el.dataset.icon); });
  const make = (tag, cls, text) => {
    const node=document.createElement(tag);
    if (cls) node.className=cls;
    if (text!==undefined) node.textContent=text;
    return node;
  };
  const key = ()=>'local.lawrence.discordvoice.v1.'+(typeof uniqueId==='string' && uniqueId ? uniqueId : 'preview');
  const validId = id => typeof id==='string' && /^[1-9]\d{15,19}$/.test(id);
  const preferences=window.createVoicePreferences({key,link,validId,notify,changed:refreshPreferences});
  const {slot:read,saveSlot:save}=preferences;
  // Save only opaque, channel-scoped crop records. Never save image pixels,
  // window titles or a pending picker selection. Most recently used comes first.
  function areaRecords() {
    const records=preferences.read().mirrorAreas;
    return Array.isArray(records)?records.filter(r=>typeof r?.channel==='string' && r.channel.length>0 &&
      r.channel.length<=128 && link.validArea(r.token)).slice(0,10):[];
  }
  function savedArea() {
    const channel=call?.channel?.id;
    if(mode!=='call' || !channel || !(call.mirrorArea || call.mirrorQuick) || key()!==activeScope) return '';
    return areaRecords().find(r=>r.channel===channel)?.token || '';
  }
  function storeArea(scope,channel,token) {
    if(scope!==key() || scope!==activeScope || mode!=='call' || !channel || channel.length>128 ||
        channel!==call?.channel?.id || (token && !link.validArea(token))) return false;
    const records=areaRecords().filter(r=>r.channel!==channel);
    if(token) records.unshift({channel,token});
    return preferences.save({mirrorAreas:records.length?records.slice(0,10):undefined},{mirrorAreas:{channel,token}});
  }
  function parseSource(value) {
    const str=String(value||'').trim();
    if(validId(str)) return {guild:str};
    const match=str.match(/^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)(?:\/\d+)?\/?(?:[?#].*)?$/i);
    if(match && validId(match[1]) && validId(match[2])) return {guild:match[1],room:match[2]};
    return null;
  }
  const demoMe = {name:'Lawrence',portrait:1,self:true};
  const sample = {
    name:'Night Shift',online:18,
    rooms:[
      {id:'lounge', name:'Lounge', users:[
        {name:'Mochi',portrait:0,speaking:true},
        {name:'Nova',portrait:3,stream:true},
        {name:'Sprout',portrait:2,mute:true},demoMe
      ]},
      {id:'gaming',name:'Co-op',users:[{name:'Orbit',portrait:4,speaking:true},{name:'Lumi',portrait:5}]},
      {id:'quiet',name:'AFK',users:[]}
    ]
  };
  const sim={muted:false,deaf:false,share:false,watch:false};
  let source=null, server=sample, selected='lounge', mode='demo', nativeValue='', lastNative=null;
  let refreshTimer, request, epoch=0, earliest=0, toastTimer, status='', lastUpdate=0, initialRoom=null;
  let lastDevice='', initialized=false, modalKind='', lastTiles=false, tileFrame=0;
  const room=()=>server?.rooms.find(c=>c.id===selected);
  const demo=()=>mode==='demo';
  const controls=['Mute','Deafen','Share screen','Watch stream'];
  const buttons=['mic','headphones','screen-share','monitor-play'];
  function notify(msg,duration=2600) {
    $('notice').textContent=msg;
    $('notice').hidden=false;
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>$('notice').hidden=true,duration);
  }
  // iCUE routes the entire interactive slot to the widget. Keep native vertical
  // scrolling, and translate one deliberate background drag on release only.
  const panel=$('panel');
  const appearance=window.createAppearance({read:preferences.read,save:preferences.save,close,notify});
  const feed=window.createVoiceFeed({link,read:preferences.read,save:preferences.save,dialog,close,notify,make,icon,avatar,validId});
  const onDevice=()=>typeof iCUE!=='undefined' && iCUE?.isPreview===false;
  function refreshPreferences() {
    applyDim(preferences.read().dimVideo===true);
    appearance.refresh();
    if(mode==='call') feed.refresh();
    render();
  }
  const swipesEnabled=()=>onDevice() && mode==='call' && call?.pageSwipes===true && activeScope===key();
  const allowSwipe=()=>swipesEnabled() && !$('sheet').open && !player.classList.contains('expanded');
  let swipe=null, nextSwipe=0;
  function cancelSwipe(){ swipe=null; }
  function syncSwipes() {
    if(!panel.classList.toggle('pageSwipes',swipesEnabled())) cancelSwipe();
  }
  panel.addEventListener('pointerdown',e=>{
    if(swipe || !e.isPrimary) return cancelSwipe();
    if(!e.isTrusted || e.button!==0 || !allowSwipe() || performance.now()<nextSwipe ||
       e.target.closest('button,input,a,summary,[role="button"],#mirrorPlayer')) return;
    // Keep a drag that crosses a control from activating it on release.
    try { panel.setPointerCapture(e.pointerId); }
    catch { return; } // iCUE may already have cancelled this contact.
    swipe={id:e.pointerId,x:e.clientX,y:e.clientY,start:performance.now()};
  });
  panel.addEventListener('pointermove',e=>{
    if(swipe?.id!==e.pointerId) return;
    const dy=Math.abs(e.clientY-swipe.y);
    if(dy>20 && dy>Math.abs(e.clientX-swipe.x)) cancelSwipe();
  });
  panel.addEventListener('pointerup',async e=>{
    if(swipe?.id!==e.pointerId) return;
    const {x,y,start}=swipe, now=performance.now();
    cancelSwipe();
    const dx=e.clientX-x, dy=e.clientY-y;
    if(!e.isTrusted || !allowSwipe() || now-start>1200 ||
       Math.abs(dx)<Math.max(64,Math.min(110,innerWidth*.09)) || Math.abs(dx)<2*Math.abs(dy)) return;
    nextSwipe=now+800;
    const direction=dx>0?'right':'left';
    notify(direction==='right'?'Previous page':'Next page',900);
    const message=await link.turnPage(direction);
    if(message) notify(message);
  });
  panel.addEventListener('pointercancel',e=>{if(e.pointerId===swipe?.id) cancelSwipe();});
  panel.addEventListener('lostpointercapture',e=>{
    if(e.target===panel && e.pointerId===swipe?.id) cancelSwipe();
  });
  window.addEventListener('pagehide',cancelSwipe);
  window.addEventListener('blur',cancelSwipe);
  function openExternal(url) {
    if(window.plugins?.Linkprovider && typeof pluginLinkprovider_initialized!=='undefined' && pluginLinkprovider_initialized)
      window.plugins.Linkprovider.open(url);
    else if(typeof iCUE!=='undefined') notify('The iCUE link provider is unavailable.');
    else window.open(url,'_blank','noopener,noreferrer');
  }
  function readServer(json) {
    if(!json || json.id!==source.guild || !Array.isArray(json.channels) || !Array.isArray(json.members)) throw new Error('Bad widget data');
    const rooms=json.channels.filter(c=>validId(c?.id)).sort((a,b)=>a.position-b.position)
      .map(c=>({id:c.id,name:String(c.name||'Voice channel'),users:[]}));
    const byId=new Map(rooms.map(c=>[c.id,c]));
    for(const m of json.members.slice(0,100)) {
      const group=byId.get(m?.channel_id);
      if(!group) continue;
      const avatar=typeof m.avatar_url==='string' && /^https:\/\/cdn\.discordapp\.com\/(?:widget-avatars|embed\/avatars|avatars)\//.test(m.avatar_url) ? m.avatar_url : null;
      group.users.push({name:String(m.username||'Member'),avatar,mute:!!(m.mute||m.self_mute),deaf:!!(m.deaf||m.self_deaf),stream:m.self_stream===true});
    }
    return {name:String(json.name||'Discord'),online:Number.isFinite(json.presence_count)?json.presence_count:null,rooms};
  }
  function stopNetwork() {
    epoch++;
    clearTimeout(refreshTimer);
    request?.abort();
    request=null;
  }
  async function refresh() {
    if(!source || request || demo()) return;
    if(Date.now()<earliest) {notify('Please wait '+Math.ceil((earliest-Date.now())/1000)+'s before refreshing.');return;}
    clearTimeout(refreshTimer);
    const token=epoch, controller=request=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    let again=30000;
    earliest=Date.now()+5000;
    $('refresh').classList.add('busy');
    try {
      const res=await fetch('https://discord.com/api/guilds/'+source.guild+'/widget.json',
        {signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error'});
      const json=await res.json().catch(()=>({}));
      if(token!==epoch) return;
      if(!res.ok) {
        if(res.status===429) {
          const retry=Number(json.retry_after)||Number(res.headers.get('Retry-After'))||60;
          again=Math.max(30000,Math.ceil(retry*1000));
          earliest=Date.now()+again;
          status='Discord asked us to wait. Retrying in '+Math.ceil(again/1000)+'s.';
        } else if(res.status===403 || res.status===404 || json.code===50004) {
          again=0;
          server=null;
          status=json.code===50004 ? 'This server’s public widget is disabled. Choose another server or use the controls on their own.' :
            'Check the server ID and whether its public widget is available.';
        } else {status='Discord is unavailable. Retrying in 30 seconds.';}
      } else {
        server=readServer(json);
        lastUpdate=Date.now();
        status='';
        if(!room()) selected=server.rooms.find(c=>c.id===initialRoom)?.id ||
          server.rooms.find(c=>c.users.length)?.id || server.rooms[0]?.id || '';
        initialRoom=null;
      }
    } catch {
      if(token!==epoch) return;
      status='Can’t reach Discord. Check your connection and iCUE network permissions.';
    } finally {
      clearTimeout(timeout);
      if(token===epoch) {
        request=null;
        $('refresh').classList.remove('busy');
        render();
        if(again) refreshTimer=setTimeout(refresh,again);
      }
    }
  }
  function changeMode(next, input) {
    cancelSwipe();
    link.stop();call=null;localKey='';
    if(preferences.disconnect()) {
      applyDim(read().dimVideo===true);
      appearance.refresh();
    }
    stopNetwork();
    if($('sheet').open) close();
    $('notice').hidden=true;
    earliest=0; status=''; lastUpdate=0;
    source=next==='live' ? parseSource(input) : null;
    mode=next;
    focusDemo=true;
    server=demo()?sample:null;
    selected=demo()?'lounge':'';
    if(demo()) Object.assign(sim,{muted:false,deaf:false,watch:false,share:false});
    initialRoom=source?.room || (source && read().guild===source.guild ? read().room : null);
    if(mode==='live' && !source) status='Use a numeric server ID or copy a Discord channel link.';
    render();
    if(source) refresh();
    if(mode==='call') {
      localKey=input;
      feed.connect();
      link.start(input, data=>{
        const previous=server?.rooms[0]?.id;
        call=data;
        const ch=data.channel;
        if($('sheet').open && ['share','watch'].includes(modalKind) && (!ch || previous!==ch.id)) close();
        server=ch?{name:ch.name,rooms:[ch]}:null;
        selected=ch?.id || '';
        if(!ch || ch.id!==previous) $('roster').scrollTop=0;
        render();
      },()=>{
        if(onDevice() && activeScope===key() && !$('sheet').open) beginMirror('follow');
      },revision=>{
        if(onDevice() && activeScope===key()) return preferences.sync(revision,localKey);
      });
    }
  }
  function drawHeader() {
    $('viewToggle').hidden=!demo();
    $('viewToggle').textContent=focusDemo?'Channels':'Current call';
    if(focused()) {
      const ch=room();
      $('server').textContent=ch?.name || 'Discord Voice';
      $('server').title=$('server').textContent;
      $('mode').className='';
      $('mode').textContent=demo()?'Demo':ch?'In call':call?.connected?'Ready':call?'Offline':'Pairing';
      $('online').className=ch?'available':'';
      $('online').textContent=ch?'Voice connected':call?.connected?'No active voice channel':'Local companion';
      $('inVoice').replaceChildren();
      if(ch) {
        $('inVoice').innerHTML=icon('users');
        $('inVoice').append(ch.users.length+' in voice');
      }
      return;
    }
    const n=server?.rooms.reduce((sum,r)=>sum+r.users.length,0) || 0;
    const stale=!!server && !!status;
    $('server').textContent=server?.name || (mode==='tiles'?'Current call':mode==='controls'?'Voice controls':'Discord Voice');
    $('server').title=$('server').textContent;
    $('mode').textContent=demo()?'Demo':stale?'Stale':mode==='tiles'?'Call':mode==='controls'?'Keys':server?'Public':status?'Offline':'Syncing';
    $('mode').classList.toggle('warn',stale);
    $('online').className=''; $('inVoice').replaceChildren();
    if(server && !stale) {
      $('online').className='available';
      $('online').textContent=server.online===null?'Public server':server.online.toLocaleString()+' online';
      $('inVoice').innerHTML=icon('audio-lines');
      $('inVoice').append((demo()?n+' in voice':n+' shown in voice'));
    } else if(stale) {
      $('online').textContent='Last update '+new Date(lastUpdate).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
      $('online').className='stale';
    } else {
      $('online').textContent=(mode==='controls' || mode==='tiles')?deck.getState().status:status?'Roster unavailable':'Looking up server…';
    }
  }
  function drawChannels() {
    const list=$('channels'), scroll=list.scrollTop;
    list.replaceChildren();
    for(const channel of server.rooms) {
      const btn=make('button','channel');
      const active=selected===channel.id;
      btn.setAttribute('aria-pressed',String(active));
      btn.title=channel.name;
      btn.innerHTML=icon(channel.id==='quiet'?'moon':'volume-2');
      btn.append(make('span','truncate',channel.name),make('span','count',channel.users.length));
      btn.onclick=()=>{
        const changed=selected!==channel.id;
        selected=channel.id;
        if(!demo()) save({guild:source.guild,room:selected});
        if(changed){ $('roster').scrollTop=0; sim.watch=false; }
        for(const el of list.children) el.setAttribute('aria-pressed',String(el===btn));
        drawRoster();drawControls();
      };
      list.append(btn);
    }
    list.scrollTop=scroll;
    $('refresh').hidden=demo();
  }
  function avatar(user) {
    const pic=make('div','avatar');
    if(user.portrait!=null) pic.innerHTML=window.pixelPortrait(user.portrait);
    else {
      pic.textContent=Array.from(user.name)[0]?.toUpperCase() || '?';
      pic.style.background='hsl('+(user.name.codePointAt(0)*47%360)+' 39% 38%)';
      if(user.avatar) {
        const img=new Image();img.alt='';img.referrerPolicy='no-referrer';
        img.onerror=()=>img.remove();img.src=user.avatar;pic.append(img);
      }
    }
    return pic;
  }
  function person(user) {
    const item=make('div','person'), pic=avatar(user);
    const label=make('span','truncate',user.name);
    label.title=user.name;
    item.append(pic,label);
    if(user.self) item.append(make('span','you','You'));
    const side=make('div','activity');
    const muted=user.self?(demo()?sim.muted||sim.deaf:call?.mute||user.mute):user.mute;
    const deaf=user.self?(demo()?sim.deaf:call?.deaf||user.deaf):user.deaf;
    if(user.self&&demo()?sim.share:user.stream) {
      const live=make('span','live','Live');
      live.title='Streaming';
      side.append(live);
    }
    if(user.speaking && !muted && !deaf) {
      pic.classList.add('speaking');
      const eq=make('span','wave');eq.setAttribute('aria-label','Speaking');
      eq.innerHTML='<i></i><i></i><i></i><i></i><i></i>';side.append(eq);
    } else if(deaf||muted) {
      const badge=make('span','muted');
      badge.innerHTML=icon(deaf?'headphone-off':'mic-off');
      badge.title=deaf?'Deafened':'Muted';
      side.append(badge);
    }
    item.append(side);
    return item;
  }
  function drawRoster() {
    const current=room();
    if(!current) return;
    const list=$('roster'), scroll=list.scrollTop;
    $('roomTitle').textContent=focused()?'In this call':current.name+' · '+current.users.length;
    $('roomTitle').title=current.name;
    $('jump').hidden=demo() || mode==='call';
    list.replaceChildren();
    if(demo() && sim.watch && !focused()) {
      const player=make('button','watching');
      player.innerHTML='<span>'+icon('monitor-play')+'Nova · Stream preview</span><span>Demo &nbsp; / &nbsp; Close '+icon('x')+'</span>';
      player.onclick=()=>toggleDemo(3);
      list.append(player);
    } else if(current.users.length) {
      for(const user of current.users) {
        const row=person(user);
        if(mode==='call' && !user.self && validId(user.id)) row.lastElementChild.append(feed.star(user));
        list.append(row);
      }
    } else {
      const quiet=make('div','quiet'); quiet.innerHTML=icon('volume-2');
      quiet.append(make('span','',demo()?'Nobody here yet':'No members listed'));
      list.append(quiet);
    }
    list.scrollTop=scroll;
  }
  function drawStreams() {
    // Keep the active canvas and its backing store intact across voice events.
    if(watching()) return updateBehind();
    const list=$('streamList'), oldScroll=list.scrollTop;
    const saved=!!savedArea(), quick=mode==='call' && call?.mirrorQuick===true;
    $('areaOptions').hidden=!saved && !quick;
    $('optionsLabel').textContent=quick?'Options':'Saved area';
    $('areaOptions').setAttribute('aria-label',quick?'Watch options':'Saved area options');
    const streams=(room()?.users||[]).filter(u=>u.self&&demo()?sim.share:u.stream);
    $('streamHead').textContent=streams.length?'Streams · '+streams.length:'Streams';
    list.replaceChildren();
    if(demo() && sim.watch) {
      const poster=make('button','watching');
      poster.innerHTML='<span>'+icon('monitor-play')+'Nova · Demo</span><span>Close preview '+icon('x')+'</span>';
      poster.onclick=()=>toggleDemo(3);
      list.append(poster);
    } else {
      for(const user of streams) {
        const tile=make('button','streamCard'+(demo() && !user.self?' sampleVideo':''));
        const badge=make('span','live','Live');
        const avatar=person({...user,speaking:false}).firstElementChild;
        const play=make('span','play');play.innerHTML=icon(user.self?'screen-share':'play');
        const name=make('span','streamLabel');
        name.append(avatar,make('span','truncate',user.self?'Your screen':user.name));
        tile.append(badge,play,name);
        tile.title=demo()?(user.self?'Your stream':'Preview stream'):saved?'Watch saved area':quick?'Watch stream':'Watch in Streams';
        tile.onclick=()=>demo()?toggleDemo(user.self?2:3):showWatch();
        list.append(tile);
      }
      if(!streams.length) {
        const none=make('button','streamCard emptyStream');
        none.innerHTML=icon('monitor-play')+'<span>'+(saved?'Watch saved area':quick?'Watch stream':'Watch a Discord stream')+'</span>';
        none.onclick=showWatch;list.append(none);
      }
    }
    list.scrollTop=oldScroll;
  }
  const player=$('mirrorPlayer'), canvas=$('mirrorCanvas');
  const watching=()=>!player.hidden;
  function applyDim(dim) {
    canvas.classList.toggle('dimVideo',dim);
    $('dimVideo').setAttribute('aria-pressed',String(dim));
  }
  $('dimVideo').onclick=()=>{
    if(activeScope!==key()) return;
    const dim=!canvas.classList.contains('dimVideo');
    applyDim(dim);
    preferences.save({dimVideo:dim});
  };
  let behindRequest=null, recoveryHint, hiddenStop;
  function updateBehind() {
    const button=$('mirrorBehind'), paused=player.dataset.state==='paused';
    button.hidden=!watching() || !link.canBehind();
    button.disabled=!!behindRequest;
    const label=paused?'Restore behind':'Send behind';
    button.title=label;
    button.setAttribute('aria-label',label);
    $('behindLabel').textContent=label;
    if(paused) $('mirrorStatus').textContent=button.hidden?
      'Discord is minimized. Restore the window.':'Discord is minimized. Tap Restore behind.';
  }
  $('mirrorBehind').onclick=async()=>{
    if(!watching() || behindRequest || !link.canBehind()) return;
    const request=behindRequest=link.behind();
    updateBehind();
    const result=await request;
    if(request!==behindRequest) return;
    behindRequest=null;
    updateBehind();
    if(result) notify(result,Math.min(5800,Math.max(2200,result.length*65)));
  };
  let pendingVideoTap=null;
  function expandMirror(expanded,immersive=false) {
    clearTimeout(pendingVideoTap);
    pendingVideoTap=null;
    player.classList.toggle('expanded',expanded);
    player.classList.toggle('immersive',expanded && immersive);
    for(const el of document.querySelectorAll('.banner,.members,#controls')) el.inert=expanded;
    const label=expanded?'Return to call':'Expand stream';
    for(const el of [$('mirrorViewport'),$('mirrorExpand')]) {
      el.setAttribute('aria-label',label);
      el.setAttribute('aria-pressed',String(expanded));
    }
    $('mirrorExpand').title=label;
    $('mirrorExpand').innerHTML=icon(expanded?'arrow-left':'maximize-2');
    if(immersive)$('mirrorViewport').setAttribute('aria-label','Show playback controls');
  }
  function mirrorStatus(state) {
    if(player.dataset.state===state) {
      if($('mirrorBehind').hidden===link.canBehind()) updateBehind();
      return;
    }
    clearTimeout(recoveryHint);
    player.dataset.state=state;
    const live=state==='live', paused=state==='paused', searching=state==='searching';
    if(!live && player.classList.contains('immersive'))expandMirror(true);
    $('mirrorMessage').hidden=live;
    $('mirrorFlag').textContent=live?'Live':paused?'Paused':searching?'Reconnecting':'Streams';
    $('streamHead').textContent='Streams';
    updateBehind();
    if(live) return;
    // Clear the old window's pixels immediately on pause or a source change.
    canvas.width=canvas.height=1;
    const matching=state==='matching', finding=matching && player.dataset.method==='detect';
    const quick=matching && player.dataset.method==='quick';
    $('mirrorGlyph').innerHTML=icon(paused?'pause':matching?'maximize-2':state==='choosing'?'monitor':'waves');
    $('mirrorTitle').textContent=paused?'Stream paused':searching?'Reconnecting':finding || quick?'Finding stream':matching?'Finding saved area':state==='choosing'?'Choose a window':'Waiting for video';
    if(!paused) $('mirrorStatus').textContent=searching?'Looking for the video again…':quick?(savedArea()?'Checking your saved area first.':'Looking for a Discord pop-out.'):finding?'Keep one Go Live video in focus.':matching?'Keep Discord open on this PC.':state==='choosing'?
      'Select Discord on your main screen.':'Bring Discord back and check the video.';
    if(searching || matching) recoveryHint=setTimeout(()=>{
      if(watching() && player.dataset.state===state) $('mirrorStatus').textContent=
        player.dataset.method==='detect'?'Bring Discord back and focus one stream.':'Bring the Discord window back into view.';
    },3000);
  }
  function finishMirror(message) {
    clearTimeout(recoveryHint);
    clearTimeout(hiddenStop);
    behindRequest=null;
    expandMirror(false);
    player.hidden=true;
    delete player.dataset.state;
    delete player.dataset.method;
    updateBehind();
    canvas.width=canvas.height=1;
    $('streamList').hidden=false;
    if(mode==='call' && room()) {
      drawStreams();
      drawControls();
    }
    if(message) notify(message,Math.min(8500,Math.max(3600,message.length*70)));
  }
  function beginMirror(method='manual') {
    if(mode!=='call' || !call?.channel || call.mirror!==true || watching()) return;
    const restore=method==='saved', detect=method==='detect', quick=method==='quick', follow=method==='follow';
    if(detect && call.mirrorDetect!==true) {
      close();
      return notify('Finding a stream is unavailable. Choose a window manually.',4500);
    }
    const scope=key(), channel=call.channel.id, owner=localKey;
    const area=restore || quick?savedArea():'';
    if(restore && !area) return showWatch();
    if($('sheet').open) close();
    $('notice').hidden=true;
    const context=canvas.getContext('2d',{alpha:false});
    if(!context) return notify('Canvas playback is unavailable. Update iCUE and try again.');
    $('streamList').hidden=true;
    $('areaOptions').hidden=true;
    player.hidden=false;
    player.dataset.method=method;
    expandMirror(false);
    mirrorStatus(follow?'searching':detect || quick || area?'matching':'choosing');
    drawControls();
    link.watch({
      area,detect,quick,device:onDevice(),follow,
      remember(token) {
        if(!detect && owner===localKey && watching()) storeArea(scope,channel,token);
      },
      status:mirrorStatus,
      frame(bitmap) {
        if(bitmap.width!==canvas.width || bitmap.height!==canvas.height) {
          canvas.width=bitmap.width;canvas.height=bitmap.height;
        }
        context.drawImage(bitmap,0,0);
        mirrorStatus('live');
      },
      ended:finishMirror
    });
  }
  function behindHint() {
    if(call?.mirrorQuick) return '<p class="behindHint quickHint"><span aria-hidden="true">'+icon('send-behind')+'</span><span><strong>Watch</strong> finds an open pop-out and parks it behind iCUE. Turn off <strong>Stay On Top</strong>.</span></p>';
    return call?.mirrorBehind?'<p class="behindHint"><span aria-hidden="true">'+icon('send-behind')+'</span><span><strong>Send behind</strong> keeps Discord open under your game. Minimizing pauses video.</span></p>':'';
  }
  function watchMethods(body,saved) {
    const scope=key(), channel=call.channel.id;
    const manual=saved?
      '<div class="methodTitle">'+icon('maximize-2')+'<b>Saved area</b><span class="truncate" id="areaChannel"></span></div>'+
      (call.mirrorQuick?'<p>Watch checks your saved crop first. Change area lets you pick a different window or adjust the crop.</p>':
        '<p>Watch reuses your crop and any saved pop-out placement. Use Change area to choose another window.</p>')+
      '<div class="row"><button class="secondary" id="forgetArea">Forget area</button><button class="secondary" id="changeArea">Change area</button></div>':
      '<div class="methodTitle">'+icon('monitor')+'<b>'+(call.mirrorQuick?'Manual crop':'Pop-out or manual crop')+'</b></div>'+
      '<p'+(call.mirrorArea?' class="areaHint"':'')+'>'+
      (call.mirrorQuick?'Choose a window yourself. Drag to crop and check <strong>Remember this area</strong> to reuse it.':
       call.mirrorBehind?'For a pop-out, turn off Stay On Top and select <strong>Park behind iCUE</strong> in Windows. Drag to crop and choose <strong>Remember this area</strong>.':
        'Choose a Discord window and drag to crop.'+(call.mirrorArea?' Select <strong>Remember this area</strong> to reuse the crop.':' Audio stays in Discord.'))+'</p>'+
      '<div class="row"><button class="secondary" id="chooseSource">Choose window</button></div>';
    body.innerHTML=(call.mirrorQuick?behindHint():'')+'<div class="watchMethods"><section class="findMethod">'+
      '<div class="methodTitle">'+icon('monitor-play')+'<b>Focused video</b><span class="trial">Experimental</span></div>'+
      '<p>Play one Go Live stream in Discord’s main window and click the video to focus it. No pop-out needed. Overlays may appear here.</p>'+
      '<div class="row"><button class="primary" id="findStream">Find playing stream</button><button class="secondary" id="callOpen">Open Discord</button></div>'+
      '</section><section>'+manual+'</section></div>'+(call.mirrorQuick?'':behindHint());
    $('findStream').onclick=()=>{
      if(scope===key() && channel===call?.channel?.id && $('sheet').open && modalKind==='watch') beginMirror('detect');
    };
    $('callOpen').onclick=()=>localAction('call');
    if(!saved) $('chooseSource').onclick=()=>beginMirror();
  }
  function showWatch() {
    if(mode!=='call' || !call?.channel) return;
    if(watching()) return link.stopMirror();
    if(call.mirror!==true) {
      const body=dialog('Update companion','watch');
      body.innerHTML='<p>Open Discord Voice 0.3.0 or later on this PC to watch video inside the widget. Your call controls still work.</p>'+
        '<div class="row"><button class="secondary" id="dismissWatch">Close</button></div>';
      $('dismissWatch').onclick=close;
      return;
    }
    if(call.mirrorQuick) return beginMirror('quick');
    if(savedArea()) return beginMirror('saved');
    showSources();
  }
  function showSources() {
    const body=dialog(call.mirrorQuick?'Watch options':'Watch in Streams','watch');
    if(call.mirrorDetect) return watchMethods(body,false);
    body.innerHTML='<div class="watchIntro"><span>'+icon('monitor-play')+'</span><div><b>Play the stream in Discord first.</b>'+
      '<p>Use your main Discord window. No pop-out needed.</p></div></div>'+
      '<p>Choose the main Discord window or a pop-out and drag to crop the video. Audio stays in Discord.</p>'+
      (call.mirrorArea?'<p class="areaHint">Select <strong>Remember this area</strong> in Windows to watch with one tap next time you’re in this channel.</p>':'')+
      '<div class="row watchActions"><button class="secondary" id="callOpen">Open Discord</button>'+
      '<button class="primary" id="chooseSource">Choose window</button></div>'+behindHint();
    $('callOpen').onclick=()=>localAction('call');
    $('chooseSource').onclick=()=>beginMirror();
  }
  $('areaOptions').onclick=()=>{
    if(watching() || mode!=='call' || !call?.channel || !call.mirror) return;
    if(!savedArea()) {
      if(call.mirrorQuick) showSources();
      return;
    }
    const scope=key(), channel=call.channel.id;
    const body=dialog(call.mirrorQuick?'Watch options':'Saved area','watch');
    if(call.mirrorDetect) watchMethods(body,true);
    else body.innerHTML='<div class="watchIntro"><span>'+icon('maximize-2')+'</span><div><b>One-tap Watch</b><p id="areaChannel" class="truncate"></p></div></div>'+
      '<p>Watch shows the same part of Discord each time. Check that the stream is still in that spot before you tap.</p>'+
      '<div class="row watchActions"><button class="secondary" id="forgetArea">Forget area</button>'+
      '<button class="primary" id="changeArea">Change area</button></div>'+behindHint();
    $('areaChannel').textContent=call.channel.name;
    $('forgetArea').onclick=()=>{
      close();
      if(storeArea(scope,channel,'')) {
        drawStreams();drawControls();
        notify('Saved area removed for this channel.');
      }
    };
    $('changeArea').onclick=()=>{
      if(scope===key() && channel===call?.channel?.id) beginMirror();
    };
  };
  $('mirrorExpand').onclick=()=>expandMirror(!player.classList.contains('expanded'));
  $('mirrorViewport').onclick=e=>{
    const expanded=player.classList.contains('expanded');
    const immersive=player.classList.contains('immersive');
    // A touch screen need not emit dblclick. Hold the first tap briefly so
    // the video doesn't jump underneath the second tap, especially on XL.
    if(!e.detail || player.dataset.state!=='live')return expandMirror(immersive || !expanded);
    if(pendingVideoTap!==null)return expandMirror(!immersive,!immersive);
    pendingVideoTap=setTimeout(()=>expandMirror(immersive || !expanded),290);
  };
  $('mirrorStop').onclick=()=>link.stopMirror();
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && player.classList.contains('expanded')) {
      e.preventDefault();
      expandMirror(false);
    }
  });
  // The provider supplies rendered key images, not private member records.
  // These slots only display the assigned images. They never send key events.
  function drawTiles() {
    const state=deck.getState(), area=$('tiles');
    const show=mode==='tiles' && state.ready && state.tiles;
    area.hidden=!show;
    if(!show) {area.replaceChildren();return;}
    for(let j=0;j<8;j++) {
      const name=j===0?'Channel':j===1?'Speaker':'Member '+(j-1);
      let cell=area.children[j];
      if(!cell) {
        cell=make('div','tile');
        cell.append(make('b','','Key '+(j+5)),make('span','',name));
        area.append(cell);
      }
      const src=state.icons[j+4], img=cell.querySelector('img');
      if(img && img.getAttribute('src')===src) continue;
      img?.remove();
      if(src) {
        const tile=new Image();
        tile.alt=name;tile.onerror=()=>tile.remove();tile.src=src;
        cell.append(tile);
      }
    }
  }
  function render() {
    syncSwipes();
    drawHeader();
    drawTiles();
    const empty=!server?.rooms.length;
    const showingFeed=feed.render(mode==='call'?call:null);
    $('empty').hidden=showingFeed || !empty || !$('tiles').hidden;
    document.querySelector('.workspace').classList.toggle('current',focused() && !empty);
    document.querySelector('.rooms').hidden=empty || focused();
    document.querySelector('.members').hidden=empty;
    $('streams').hidden=empty || !focused();
    if(empty) {
      $('roster').replaceChildren();$('streamList').replaceChildren();$('channels').replaceChildren();
      if(mode==='call') {
        if(showingFeed) {drawControls();return;}
        $('openSaved').hidden=true;
        $('emptyTitle').textContent=call?'Waiting for Discord':'Connecting to the companion';
        $('emptyBody').textContent=call?.message ? call.message+' Check your mic in Discord after a disconnect.' : 'Checking the local pairing key…';
        $('fix').textContent='Settings';
        drawControls();return;
      }
      const keys=mode==='controls', tiles=mode==='tiles';
      $('openSaved').hidden=!(source?.room && (status || server));
      if(tiles) {
        $('emptyTitle').textContent='Set up your call tiles';
        $('emptyBody').textContent='Select a dedicated virtual device in iCUE. Use the first row for controls and the next two rows for your voice roster.';
        $('fix').textContent='Key setup';
        drawControls();
        return;
      }
      $('emptyTitle').textContent=keys?'Add a voice roster':status?'Roster unavailable':server?'No public voice channels':'Connecting to Discord';
      $('emptyBody').textContent=keys?'Add a server ID to see its public rooms, or keep using the four controls below.':
        status || (server?'This server lists no voice channels visible to everyone.':'Reading the public server widget…');
      $('fix').textContent=keys?'Add server':'Settings';
    } else {
      if(focused()) drawStreams();else drawChannels();
      drawRoster();
    }
    drawControls();
  }
  function drawControls() {
    const target=$('controls'), state=deck.getState();
    const personal=mode==='call';
    const active=personal?[call?.mute||call?.deaf,call?.deaf,false,watching()]:[sim.muted||sim.deaf,sim.deaf,sim.share,sim.watch];
    const names=['Unmute','Undeafen','Stop sharing',personal?'Stop watching':'Close preview'];
    const onIcons=['mic-off','headphone-off','screen-share-off','x'];
    const hasStream=demo() && room()?.users.some(u=>u.stream);
    if(!target.children.length) {
      controls.forEach((text,i)=>{
        const key=make('button','action');
        key.onclick=()=>activate(i);
        target.append(key);
      });
    }
    [...target.children].forEach((btn,i)=>{
      const follow=!demo() && !personal && i===3;
      const on=!!((demo() || personal) && active[i]), hasIcon=!demo() && !personal && !follow && state.ready && state.icons[i];
      const needsSetup=!personal && !demo() && !follow && !state.ready;
      btn.disabled=personal && !call?.channel;
      btn.className='action'+(on?' on':'')+(i===3 && (hasStream||!demo())?' watch':'')+(needsSetup?' unsynced':'');
      if(demo() || (personal && i<2)) btn.setAttribute('aria-pressed',String(on)); else btn.removeAttribute('aria-pressed');
      const label=follow?'Follow my call':on?names[i]:personal && i===3 && savedArea()?'Watch saved area':controls[i];
      btn.title=demo()?label+' · Demo':personal || follow?label:state.ready?'Send key '+(i+1):state.status;
      const glyph=make('span','glyph'); glyph.innerHTML=icon(follow?'radio':on?onIcons[i]:buttons[i]);
      if(hasIcon) {
        const img=new Image(); img.alt=''; img.className='keyImage';
        img.onload=()=>glyph.replaceChildren(img); img.src=state.icons[i];
      }
      btn.replaceChildren(glyph,make('span','keyLabel',label));
      if(needsSetup) {
        const badge=make('span','setupDot'); badge.innerHTML=icon('settings');btn.append(badge);
      }
    });
    if($('deckStatus')) $('deckStatus').textContent=state.status;
  }
  function toggleDemo(i) {
    if(i===0) {
      if(sim.deaf) {sim.deaf=false;sim.muted=false;}
      else sim.muted=!sim.muted;
    }
    if(i===1) sim.deaf=!sim.deaf;
    if(i===2) { sim.share=!sim.share; notify(sim.share?'Demo sharing · No screen captured':'Demo sharing stopped'); }
    if(i===3) {
      if(!sim.watch && !room().users.some(u=>u.stream)) { notify('No stream here. Try Lounge.'); return; }
      sim.watch=!sim.watch;
    }
    if(focused()) drawStreams();
    drawRoster();drawControls();
  }
  async function localAction(action) {
    const previous=localKey;
    const result=await link.send(action);
    if(previous!==localKey || mode!=='call') return;
    if(!result) {
      const message=({share:'In Discord, choose Share Your Screen to pick a source.',call:'Open Discord Desktop and choose your active call.'})[action]||'Couldn’t change audio. Check Discord Desktop.';
      if(action==='call' && $('sheet').open && modalKind==='watch') close();
      notify(message);
    }
  }
  function activate(i) {
    if(demo()) {toggleDemo(i);return;}
    if(mode==='call') {
      if(!call?.channel) return;
      if(i<3) {localAction(['mute','deafen','share'][i]);return;}
      return showWatch();
    }
    if(i===3) return showSettings();
    if(!deck.getState().ready) {showKeys();return;}
    if(i===2) {
      const body=dialog('Screen sharing','share');
      body.innerHTML='<p>Send Stream Toggle to Discord? This can start broadcasting your configured screen or stop an active share.</p><div class="row"><button class="secondary" id="cancelShare">Cancel</button><button class="primary" id="allowShare">Send toggle</button></div>';
      $('cancelShare').onclick=close;
      $('allowShare').onclick=()=>{close();sendKey(2);};
      $('cancelShare').focus();
    } else sendKey(i);
  }
  function sendKey(i) {
    if(!demo() && deck.tap(i)) notify('Key '+(i+1)+' sent to Stream Deck');
    else notify('Key unavailable. Check your Stream Deck connection.');
  }
  function close(){ appearance.cancel();link.cancelPair();$('sheet').close(); }
  function dialog(title,kind) {
    cancelSwipe();
    appearance.cancel();
    link.cancelPair();
    $('notice').hidden=true;
    $('sheetTitle').textContent=title;
    $('appearanceSettings').hidden=kind!=='settings';
    $('dimVideo').hidden=kind!=='watch' || !call?.mirror;
    modalKind=kind;
    $('sheetBody').replaceChildren();
    if(!$('sheet').open) $('sheet').showModal();
    $('sheet').scrollTop=0;
    return $('sheetBody');
  }
  function showPairing() {
    const scope=key(), body=dialog('Pair with PC','pairing');
    body.innerHTML='<div class="pairCheck"><div id="pairInfo" aria-live="polite">'+
      '<div id="pairCode" hidden></div><p id="pairStatus">Looking for Discord Voice on this PC…</p></div>'+
      '<small id="pairTime" hidden>60 seconds left</small></div>'+
      '<div class="row pairActions"><button class="secondary" id="pairCancel">Cancel</button>'+
      '<button class="primary" id="pairRetry" hidden>Try again</button></div>';
    $('pairCancel').onclick=showSettings;
    $('pairRetry').onclick=showPairing;
    $('pairCancel').focus();
    const visible=()=>$('sheet').open && modalKind==='pairing' && key()===scope;
    link.pair({
      showCode(code) {
        if(!visible()) return link.cancelPair();
        $('pairCode').textContent=code;
        $('pairCode').hidden=$('pairTime').hidden=false;
        $('pairStatus').textContent='Open Discord Voice in the Windows tray. Approve the request only if both codes match.';
      },
      remaining(n) {
        if(!visible()) return link.cancelPair();
        $('pairTime').textContent=n+(n===1?' second left':' seconds left');
      },
      approved(value) {
        if(!visible()) return;
        const saved=save({pairedKey:value,view:'call',...(read().pairedKey!==value?{mirrorAreas:undefined}:{})});
        changeMode('call',value);
        notify(saved?'Paired with this PC':'Paired for this session. Storage is unavailable.');
      },
      failed(message) {
        if(!visible()) return;
        $('pairCode').hidden=$('pairTime').hidden=true;
        $('pairCode').textContent='';
        $('pairStatus').className='error';
        $('pairStatus').textContent=message;
        $('pairCancel').textContent='Back';
        $('pairRetry').hidden=false;
      }
    });
  }
  function showSettings() {
    const body=dialog('Widget settings','settings');
    const saved=read(), paired=link.valid(saved.pairedKey)?saved.pairedKey:'';
    body.innerHTML='<section class="follow"><div class="row followRow"><div><h3>Follow my call</h3><small id="followHint">Start Discord Voice on this PC.</small></div>'+
      '<button class="primary" id="pairPC">Pair with PC</button><button id="followSaved" class="primary" hidden>View call</button></div>'+
      '<div class="pairOptions"><details id="manualPair"><summary>Enter a key manually</summary>'+
      '<form id="pair"><div class="row"><input id="pairInput" type="password" aria-label="Local pairing key" spellcheck="false" autocomplete="off" placeholder="Local pairing key" maxlength="24" /><button class="secondary">Connect</button></div>'+
      '<p id="pairHelp">Use the 20-character key from Discord Voice for this session only.</p></form></details>'+
      '<button id="forgetPC" hidden>Forget this PC</button></div></section>'+
      '<form id="connect"><label for="serverInput">Browse a public server</label>'+
      '<div class="row"><input id="serverInput" type="text" autocomplete="off" spellcheck="false" maxlength="200" placeholder="Paste a channel link or server ID" /><button class="primary">Load</button></div>'+
      '<p id="help"></p></form><button id="keySetup" class="option">'+icon('audio-lines')+'<span><b>Voice &amp; stream keys</b><small id="deckStatus"></small></span>'+icon('chevron-right')+'</button>'+
      '<div class="row modes"><button class="secondary" id="tryDemo">Try demo</button><button class="secondary" id="onlyKeys">Controls only</button></div>';
    const input=$('serverInput');
    $('pairPC').onclick=showPairing;
    if(nativeKey || paired) {
      $('pairPC').hidden=true;
      $('followSaved').hidden=false;
      $('followHint').textContent=nativeKey?'Using the key set in iCUE.':'Paired with this PC.';
      $('followSaved').onclick=()=>{
        if(!nativeKey) save({view:'call'});
        if(mode==='call' && localKey===(nativeKey || paired)) close();
        else changeMode('call',nativeKey || paired);
      };
    }
    if(paired) {
      $('forgetPC').hidden=false;
      $('forgetPC').onclick=()=>{
        const disconnect=mode==='call' && !nativeKey && localKey===paired;
        if(!save({pairedKey:undefined,mirrorAreas:undefined,...(saved.view==='call'?{view:'demo'}:{})})) {
          $('followHint').textContent='Storage unavailable. Couldn’t remove the saved key.';
          return;
        }
        if(disconnect) changeMode('demo');
        else if(mode==='call') {link.stopMirror();render();}
        showSettings();
        if(!nativeKey) $('followHint').textContent='Pairing removed from this widget.';
      };
    }
    if(nativeKey) {
      $('pairInput').readOnly=true;
      $('pairInput').placeholder='Key set in iCUE';
      $('pairHelp').textContent='Edit or clear the local pairing key in iCUE.';
      $('manualPair').querySelector('summary').textContent='iCUE pairing key';
    }
    $('pair').onsubmit=e=>{
      e.preventDefault();
      const value=nativeKey || $('pairInput').value.trim().toLowerCase();
      if(!link.valid(value)) {
        $('pairHelp').className='error';$('pairHelp').textContent='Use the companion’s 20-character key. Never enter a Discord token.';
        return;
      }
      changeMode('call',value);
    };
    if(deck.getState().tiles) $('onlyKeys').textContent='Current call';
    input.value=nativeValue || read().input || '';
    if(nativeValue) {input.readOnly=true; input.title='Edit this field in iCUE.';}
    $('help').textContent=(nativeValue?'Edit the server in iCUE. ':'')+'Shows public voice rooms and up to 100 listed members. The server must have its widget enabled.';
    $('connect').onsubmit=e=>{
      e.preventDefault();
      const parsed=parseSource(input.value);
      if(!parsed) {
        $('help').className='error';$('help').textContent='Use a numeric server ID or a discord.com/channels link. Invite links won’t work.';
        input.focus();return;
      }
      const value=parsed.room?'https://discord.com/channels/'+parsed.guild+'/'+parsed.room:parsed.guild;
      save({input:nativeValue?'':value,view:'live'});
      changeMode('live',value);
    };
    $('deckStatus').textContent=deck.getState().status;
    $('keySetup').onclick=showKeys;
    $('tryDemo').onclick=()=>{save({view:'demo',input:'',room:null,guild:null});changeMode('demo');};
    $('onlyKeys').onclick=()=>{save({view:'controls',input:'',room:null,guild:null});changeMode(deck.getState().tiles?'tiles':'controls');};
    $('close').focus();
  }
  function showKeys() {
    const body=dialog('Voice & stream keys','keys');
    const expanded=deck.getState().tiles;
    body.innerHTML='<p id="deckStatus"></p><p>In iCUE, select a dedicated 4 × '+(expanded?'3':'1')+' virtual device. In Stream Deck, assign the first row from left to right.</p>'+
      '<ol><li>Discord · Mute</li><li>Discord · Deafen</li><li>Discord · Stream Toggle</li><li>Leave empty</li></ol>'+
      '<p>The fourth button opens Follow my call. Pair the Windows companion to watch a stream inside the widget.</p>'+
      (expanded?'<p>Use Voice Deck for the remaining keys. Assign Current Voice Channel, Speaker Spotlight and six Dynamic Member Slots. These tiles are read-only.</p>':'')+
      '<div class="row"><button class="secondary" id="backKeys">Back</button><button class="secondary" id="reconnect">Reconnect</button><button class="primary" id="pluginLink">Get plugin</button></div>';
    $('deckStatus').textContent=deck.getState().status;
    $('backKeys').onclick=showSettings;
    $('reconnect').hidden=!deck.getState().configured;
    $('reconnect').onclick=()=>{deck.reconnect();drawControls();};
    $('pluginLink').onclick=()=>openExternal('https://marketplace.elgato.com/product/discord-e3559f36-d31d-4529-ab1f-739955e2ac7a');
  }
  $('settings').onclick=$('mode').onclick=showSettings;
  $('appearanceSettings').onclick=()=>appearance.open(dialog('Background','appearance'));
  $('viewToggle').onclick=()=>{
    if(!demo()) return;
    focusDemo=!focusDemo;sim.watch=false;
    if(focusDemo) selected='lounge';
    $('roster').scrollTop=0;
    render();
  };
  $('fix').onclick=()=>mode==='tiles'?showKeys():showSettings();
  $('openSaved').onclick=()=>{if(source?.room) openExternal('https://discord.com/channels/'+source.guild+'/'+source.room);};
  $('refresh').onclick=refresh;
  $('jump').onclick=()=>{ if(source && validId(selected)) openExternal('https://discord.com/channels/'+source.guild+'/'+selected); };
  $('close').onclick=close;
  $('sheet').addEventListener('cancel',()=>{appearance.cancel();link.cancelPair();});
  $('sheet').addEventListener('close',()=>{if(!$('sheet').open){appearance.cancel();link.cancelPair();}});
  $('sheet').addEventListener('click',e=>{
    if(e.target===$('sheet')) {
      const r=e.target.getBoundingClientRect();
      if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close();
    }
  });
  window.addEventListener('deckchange',()=>{
    if($('sheet').open && modalKind==='share' && !deck.getState().ready) close();
    if(tileFrame) return;
    tileFrame=requestAnimationFrame(()=>{
      tileFrame=0;
      if(mode==='tiles') render();
      else { drawControls(); if(mode==='controls') drawHeader(); }
    });
  });
  function sync() {
    deck.sync();
    const newKey=typeof pairingCode==='string'?pairingCode.trim().toLowerCase():'';
    const newValue=typeof discordServer==='string'?discordServer.trim():'';
    const newDevice=typeof virtualDeviceId==='string'?virtualDeviceId:'';
    const expanded=deck.getState().tiles;
    const scope=key();
    // A new image must not reset pairing, voice, or a running stream preview.
    appearance.sync(scope,typeof backgroundImage==='undefined'?null:backgroundImage);
    // iCUE can switch between editor and device without changing a setting.
    if(!onDevice() && link.isDeviceMirror()) link.detachMirror();
    if(!onDevice() && preferences.disconnect()) refreshPreferences();
    if(initialized && scope===activeScope && newKey===nativeKey && newValue===lastNative && lastDevice===newDevice && lastTiles===expanded) return syncSwipes();
    const previouslyNative=scope===activeScope && !!lastNative;
    const changedSource=initialized && scope===activeScope &&
      ((newValue!==lastNative && !!newValue) || (newDevice!==lastDevice && !!newDevice) || expanded!==lastTiles);
    initialized=true; activeScope=scope; nativeKey=newKey; nativeValue=lastNative=newValue;lastDevice=newDevice;lastTiles=expanded;
    const saved=read();
    applyDim(saved.dimVideo===true);
    if(nativeKey) changeMode('call',nativeKey);
    else if(!changedSource && saved.view==='call' && link.valid(saved.pairedKey)) changeMode('call',saved.pairedKey);
    else if(expanded) changeMode('tiles');
    else if(nativeValue) changeMode('live',nativeValue);
    else if(!previouslyNative && saved.view==='live' && parseSource(saved.input)) changeMode('live',saved.input);
    else if(newDevice || saved.view==='controls') changeMode('controls');
    else changeMode('demo');
  }
  const events={onICUEInitialized:sync,onDataUpdated:sync};
  if(typeof icueEvents!=='undefined' && icueEvents) Object.assign(icueEvents,events);
  else {try { icueEvents=events; } catch { window.icueEvents=events; }}
  let suspended=false;
  function suspendPage() {
    suspended=true;
    clearTimeout(hiddenStop);
    stopNetwork();
    preferences.disconnect();
    link.stop();
  }
  function resumePage() {
    if(!suspended) return;
    suspended=false;
    if(source){earliest=0;refresh();}
    else if(localKey) changeMode('call',localKey);
  }
  window.addEventListener('pagehide',suspendPage);
  window.addEventListener('pageshow',resumePage);
  // iCUE can hide its editor web view while the physical display is still in
  // use. Page teardown, session expiry and call changes remain authoritative.
  // Allow a brief focus switch to the native picker in browser previews.
  let wasVisible=document.visibilityState==='visible';
  document.addEventListener('visibilitychange',()=>{
    const visible=document.visibilityState==='visible';
    const deviceView=onDevice();
    if(!visible) cancelSwipe();
    if(visible) clearTimeout(hiddenStop);
    else if(!deviceView && wasVisible && watching() && document.visibilityState==='hidden') {
      clearTimeout(hiddenStop);
      hiddenStop=setTimeout(()=>{if(!onDevice() && document.visibilityState==='hidden') link.detachMirror();},6000);
    }
    wasVisible=visible;
  });
  document.addEventListener('freeze',suspendPage);
  document.addEventListener('resume',resumePage);
  window.addEventListener('beforeunload',()=>link.detachMirror());
  if(typeof iCUE_initialized==='undefined' || iCUE_initialized) sync();
  else render();
})();
