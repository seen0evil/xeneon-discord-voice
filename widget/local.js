/* The pairing key belongs to the local companion. Discord credentials stay in its RPC process. */
window.callLink = (() => {
  const endpoint='http://127.0.0.1:48632/';
  const valid = str => /^[0-9a-f]{20}$/.test(str);
  let key='', generation=0, timer, busy=false, latest='', emit, current=null;
  let onChange=()=>{};
  function stop() {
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
    if(res.status===401 || res.status===403) return {connected:false,message:'Pairing key rejected. Check the key in the companion window.'};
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
  return Object.freeze({start,stop,send,valid});
})();
