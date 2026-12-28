/* The pairing key belongs to the local companion. Discord credentials stay in its RPC process. */
window.callLink = (() => {
  const endpoint='http://127.0.0.1:48632/';
  const valid = str => typeof str==='string' && /^[0-9a-f]{20}$/.test(str);
  let key='', generation=0, timer, busy=false, latest='', emit, current=null;
  let onChange=()=>{};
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
  function stop() {
    cancelPair();
    ++generation;
    key=''; clearTimeout(timer); busy=false; current=null; latest=''; emit=null;
  }
  function clean(data) {
    if(data?.connected!==true) return {connected:false,message:String(data?.message||'Allow the connection in Discord Desktop.').slice(0,180)};
    const ch=data.channel;
    if(!ch) return {connected:true,channel:null,mute:!!data.mute,deaf:!!data.deaf};
    if(!Array.isArray(ch.users)) throw new Error('Unexpected call data');
    return {connected:true,mute:!!data.mute,deaf:!!data.deaf,channel:{
      id:String(ch.id||''),name:String(ch.name||'Voice call').slice(0,100),
      users:ch.users.map(u=>({
        name:String(u.name||'Member').slice(0,100),self:!!u.self,
        mute:!!u.mute,deaf:!!u.deaf,stream:!!u.stream,speaking:!!u.speaking,
        avatar:/^https:\/\/cdn\.discordapp\.com\/(?:avatars|embed\/avatars)\//.test(u.avatar)?u.avatar:null
      }))
    }};
  }
  function publish(data) {
    const json=JSON.stringify(data);
    if(latest!==json) {latest=json;current=data;onChange(data);}
  }
  async function hit(path) {
    const res=await fetch(endpoint+path,{method:path==='state'?'GET':'POST',
      headers:{'X-Voice-Key':key},credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(path==='state'?3000:8500)});
    if(res.status===401 || res.status===403) return {connected:false,message:'Pairing key rejected. Open Settings to pair again or check your iCUE key.'};
    if(!res.ok) throw new Error('Companion unavailable');
    return clean(await res.json());
  }
  async function poll() {
    const id=generation, ticket=emit={};
    if(!key || busy) return;
    try {
      const data=await hit('state');
      if(id===generation && emit===ticket) publish(data);
    } catch {
      if(id===generation && emit===ticket) publish({connected:false,message:'Start Discord Voice on this PC and allow local access in iCUE.'});
    } finally {
      if(id===generation && emit===ticket) timer=setTimeout(poll,current?.connected?800:4000);
    }
  }
  function start(value,callback) {
    stop();onChange=callback;
    if(!valid(value)) return publish({connected:false,message:'Check the 20-character key shown in the companion.'});
    key=value;poll();
  }
  async function send(action) {
    if(!['mute','deafen','share','watch','call'].includes(action) || !key || busy || !current?.channel) return false;
    const id=generation;
    clearTimeout(timer);emit=null;busy=true;
    try {
      const data=await hit(action);
      if(id!==generation) return false;
      publish(data);return data.connected===true;
    } catch {return false;}
    finally {if(id===generation) {busy=false;timer=setTimeout(poll,200);}}
  }
  return Object.freeze({start,stop,send,valid,pair,cancelPair});
})();
