// The slot owns its pairing and mode. Paired EDGE pages share one profile
// through the companion, even when iCUE gives them separate browser storage.
'use strict';
window.createVoicePreferences=({key,link,validId,notify,changed})=>{
  let profile=null;
  function slot() {
    try { return JSON.parse(localStorage.getItem(key())) || {}; } catch { return {}; }
  }
  function saveSlot(props) {
    try { localStorage.setItem(key(),JSON.stringify({...slot(),...props})); return true; }
    catch { notify('Storage unavailable. Changes last until the widget closes.'); return false; }
  }
  // Project both legacy and received data. Never copy credentials, filenames,
  // roster entries, or other per-slot fields into the shared profile.
  function project(data) {
    const out={};
    for(const [name,limit] of [['preferredServers',8],['starredPeople',1000]]) {
      if(Array.isArray(data[name])) out[name]=[...new Set(data[name].filter(validId))].slice(0,limit);
    }
    if(typeof data.dimVideo==='boolean') out.dimVideo=data.dimVideo;
    if(Array.isArray(data.mirrorAreas)) {
      out.mirrorAreas=[];
      for(const item of data.mirrorAreas) {
        if(validId(item?.channel) && link.validArea(item.token) && !out.mirrorAreas.some(a=>a.channel===item.channel)) {
          out.mirrorAreas.push({channel:item.channel,token:item.token});
          if(out.mirrorAreas.length===10) break;
        }
      }
    }
    const a=data.appearance;
    const tag=s=>typeof s==='string' && /^local-[0-9a-z]{1,7}$/.test(s);
    if(a && (a.image==='original' || tag(a.image))) {
      const view=v=>v && [v.x,v.y,v.z].every(Number.isFinite) &&
        v.x>=0 && v.x<=1 && v.y>=0 && v.y<=1 && v.z>=1 && v.z<=100?{x:v.x,y:v.y,z:v.z}:null;
      out.appearance={image:a.image,full:a.full===true,dim:Number.isInteger(a.dim)?Math.max(0,Math.min(80,a.dim)):0,
        panelView:view(a.panelView),fullView:view(a.fullView)};
      if(a.image==='original' && tag(a.originalFor)) out.appearance.originalFor=a.originalFor;
    }
    return out;
  }
  function read() {
    return profile && profile.scope===key()?profile.values:slot();
  }
  // Serialize edits from this page. An older read cannot undo a tap made
  // while it was in flight. Other pages' edits arrive in the next snapshot.
  async function exchange(p) {
    if(p.busy) return;
    p.busy=true;
    const edit=p.queue[0] || p.migration;
    try {
      const result=await link.preferences(edit);
      if(p!==profile || p.scope!==key()) return;
      if(edit?.import) {
        p.migration=null;
        saveSlot({preferencesMigrated:true});
      } else if(edit) p.queue.shift();
      if(!p.queue.length) {
        p.revision=result.revision;
        p.values=project(result.values);
        p.warned=false;
        changed();
      }
    } catch {
      if(p!==profile || p.scope!==key()) return;
      if(!p.warned) notify('Couldn’t sync settings. Check Discord Voice on this PC.');
      p.warned=true;
      p.revision='';
      // Retry the idempotent migration on a later poll. Re-read the
      // companion after a lost edit response to avoid replaying stale taps.
      if(edit && !edit.import) p.queue.shift();
    } finally {
      p.busy=false;
      if(p===profile && p.scope===key() && p.queue.length) exchange(p);
    }
  }
  function sync(revision,pairedKey) {
    if(!revision) {
      if(disconnect()) changed();
      return;
    }
    if(!profile) {
      const saved=slot();
      const migrate=!saved.preferencesMigrated && (!saved.pairedKey || saved.pairedKey===pairedKey);
      const legacy=migrate?project(saved):{};
      profile={scope:key(),revision:'',values:{...legacy},queue:[],
        migration:Object.keys(legacy).length?{import:legacy}:null};
    }
    if(profile.migration || profile.revision!==revision) return exchange(profile);
  }
  function save(props,edit=props) {
    if(!profile) return saveSlot(props);
    if(profile.scope!==key()) return false;
    Object.assign(profile.values,props);
    profile.queue.push(edit);
    exchange(profile);
    return true;
  }
  function disconnect() {
    const wasShared=!!profile;
    profile=null;
    return wasShared;
  }
  return {slot,saveSlot,read,save,sync,disconnect};
};
