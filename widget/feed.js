// Personal voice activity only. Roster data stays in memory. Preferences
// contain Discord IDs only and can change while this page stays open.
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const starIcon='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="m12 2 3.08 6.46 7.1 1.05-5.1 4.96 1.2 7.04-6.28-3.34-6.28 3.34 1.2-7.04-5.1-4.96 7.1-1.05Z"/></svg>';
  const maxServers=8;

  window.createVoiceFeed=({link,read,save,dialog,close,notify,make,icon,avatar,validId})=>{
    const feed=$('voiceFeed'), list=$('voiceRooms'), leave=$('leaveVoice');
    const all=$('allChannels'), starred=$('starredChannels'), servers=$('feedServers');
    let preferred=[], stars=new Set(), onlyStars=false, expanded='', current=null, pending=null;
    starred.insertAdjacentHTML('afterbegin',starIcon);
    function refresh() {
      const saved=read();
      const ids=value=>Array.isArray(value)?[...new Set(value.filter(validId))]:[];
      preferred=ids(saved.preferredServers).slice(0,maxServers);
      stars=new Set(ids(saved.starredPeople));
      link.setServers(preferred);
    }
    function connect() {
      expanded='';onlyStars=false;list.scrollTop=0;
      refresh();
    }
    function filter(on) {
      onlyStars=on;expanded='';list.scrollTop=0;
      draw();
    }
    all.onclick=()=>filter(false);
    starred.onclick=()=>filter(true);

    function pickServers() {
      const guilds=current?.feed?.guilds;
      if(!guilds?.length) return;
      const draft=new Set(preferred.filter(id=>guilds.some(g=>g.id===id)));
      const body=dialog('Preferred servers','servers');
      const picker=make('div','serverPicker');
      const description=make('p','','Choose up to '+maxServers+' servers to check when you’re out of a call.');
      const options=make('div','list serverOptions');
      const count=make('span');
      count.setAttribute('role','status');
      const cancel=make('button','secondary','Cancel'), apply=make('button','primary','Save');
      const actions=make('div','row serverActions');
      actions.append(count,cancel,apply);
      const update=()=>{
        count.textContent=draft.size+' of '+maxServers+' selected';
        for(const button of options.children) {
          const on=draft.has(button.dataset.guild);
          button.setAttribute('aria-pressed',String(on));
          button.disabled=!on && draft.size>=maxServers;
        }
      };
      for(const guild of [...guilds].sort((a,b)=>Number(draft.has(b.id))-Number(draft.has(a.id)))) {
        const button=make('button','serverChoice');
        button.dataset.guild=guild.id;
        const check=make('span');
        check.innerHTML=icon('check');
        button.append(check,make('span','truncate',guild.name));
        button.title=guild.name;
        button.onclick=()=>{
          if(draft.has(guild.id)) draft.delete(guild.id);
          else if(draft.size<maxServers) draft.add(guild.id);
          update();
        };
        options.append(button);
      }
      update();
      picker.append(description,options,actions);
      body.append(picker);
      cancel.onclick=close;
      apply.onclick=()=>{
        close();
        if(preferred.length===draft.size && preferred.every(id=>draft.has(id)))return;
        preferred=[...draft];
        save({preferredServers:preferred});
        current={...current,feed:{status:'loading',guilds,rooms:[]}};
        filter(false);
        link.setServers(preferred);
      };
    }
    servers.onclick=pickServers;

    function star(user,withName=false) {
      const button=make('button',withName?'starPerson feedPerson':'starPerson');
      if(withName) {
        button.append(avatar(user),make('span','truncate',user.name));
        if(user.stream)button.append(make('span','live','Live'));
      }
      button.insertAdjacentHTML('beforeend',starIcon);
      button.setAttribute('aria-label','Star '+user.name);
      button.setAttribute('aria-pressed',String(stars.has(user.id)));
      button.onclick=()=>{
        if(stars.has(user.id)) stars.delete(user.id);
        else stars.add(user.id);
        save({starredPeople:[...stars]},{starredPeople:{id:user.id,starred:stars.has(user.id)}});
        button.setAttribute('aria-pressed',String(stars.has(user.id)));
        if(!feed.hidden)draw();
      };
      return button;
    }

    // Keep a successful request pending until Discord reports the new channel.
    // Never turn a missing response into another join or disconnect command.
    function finish() {
      clearTimeout(pending?.timer);
      pending=null;
    }
    async function select(action,id) {
      if(pending || !current?.canSelectVoice) return;
      const request=pending={action,id};
      $('notice').hidden=true;
      render(current);
      const ok=await link[action](id).catch(()=>false);
      if(pending!==request)return;
      const failed=()=>{
        finish();
        render(current);
        notify(action==='join'?'Couldn’t join. The channel may be full or restricted.':'Couldn’t leave the call. Check Discord Desktop.');
      };
      if(!ok)return failed();
      request.timer=setTimeout(failed,8000);
    }
    function channelRow(room,guild) {
      const users=[...room.users].sort((a,b)=>Number(stars.has(b.id))-Number(stars.has(a.id)));
      const article=make('article'), row=make('div','feedRow');
      const show=make('button','feedDetails'), open=expanded===room.id;
      show.setAttribute('aria-expanded',String(open));
      show.setAttribute('aria-label','People in '+room.name+' on '+guild);
      const group=make('span','feedFaces');
      for(const user of users.slice(0,3)) {
        const face=make('span','feedFace');
        face.append(avatar(user));
        if(stars.has(user.id))face.insertAdjacentHTML('beforeend',starIcon);
        group.append(face);
      }
      const copy=make('span','feedCopy');
      const heading=make('span','feedHeading');
      heading.append(make('b','truncate',room.name));
      if(users.some(u=>u.stream))heading.append(make('span','live','Live'));
      const names=users.slice(0,2).map(u=>u.name).join(', ')+(users.length>2?' +'+(users.length-2):'');
      copy.append(heading,make('span','truncate',guild+' · '+names));
      show.append(group,copy);
      show.insertAdjacentHTML('beforeend',icon('chevron-right'));
      show.onclick=()=>{
        expanded=open?'':room.id;
        draw();
        list.querySelector('[aria-expanded=true]')?.closest('article').scrollIntoView({block:'nearest'});
      };
      row.append(show);
      if(current.canSelectVoice) {
        const join=make('button','primary joinVoice',pending?.id===room.id?'Joining…':'Join');
        join.disabled=!!pending;
        join.setAttribute('aria-label','Join '+room.name+' on '+guild);
        join.onclick=()=>select('join',room.id);
        row.append(join);
      }
      article.append(row);
      if(open) {
        const people=make('div','feedPeople');
        for(const user of users)people.append(star(user,true));
        article.append(people);
      }
      return article;
    }

    function message(title,text,choose=false) {
      const state=make('div','feedState');
      const copy=make('div');
      copy.append(make('h3','',title),make('p','',text));
      state.append(copy);
      if(choose) {
        const button=make('button','primary','Choose servers');
        button.onclick=pickServers;
        state.append(button);
      }
      list.append(state);
    }
    function draw() {
      const {feed:data}=current;
      const guilds=new Map(data?.guilds.map(g=>[g.id,g.name]));
      const fav=room=>room.users.some(u=>stars.has(u.id));
      const rooms=(data?.rooms||[]).filter(r=>preferred.includes(r.guildId) && r.users.length && (!onlyStars || fav(r)))
        .sort((a,b)=>Number(fav(b))-Number(fav(a)));
      $('server').textContent=onlyStars?'Starred in voice':'In voice now';
      $('server').title=$('server').textContent;
      $('online').className='available';
      $('online').textContent=!data?'Discord connected':data.status==='loading'?'Checking Discord…':
        data.status==='unavailable'?'Activity unavailable':!preferred.length?'Discord connected':
        rooms.length+' active channel'+(rooms.length===1?'':'s');
      $('inVoice').textContent=rooms.length?rooms.reduce((n,r)=>n+r.users.filter(u=>stars.has(u.id)).length,0)+' starred':'';
      all.setAttribute('aria-pressed',String(!onlyStars));
      starred.setAttribute('aria-pressed',String(onlyStars));
      $('serverCount').textContent=preferred.length||'';
      servers.disabled=!guilds.size || !!pending;
      const scroll=list.scrollTop;
      list.replaceChildren();
      if(!data && !current.canSelectVoice) {
        message('Update Discord Voice on your PC','Install the companion with voice activity to see occupied channels here.');
      } else if(!data || (!rooms.length && data.status==='loading')) {
        message(preferred.length?'Checking voice channels…':'Finding your servers…','Discord Desktop is refreshing your list.');
      } else if(guilds.size && !preferred.some(id=>guilds.has(id))) {
        message('Find people in voice','Choose which Discord servers to show here.',true);
      } else if(data.status==='unavailable') {
        message('Voice activity unavailable','Check your connection in Discord Desktop. The widget will try again.');
      } else if(!guilds.size) {
        message('No servers available','Discord Desktop hasn’t supplied any servers for this account.');
      } else if(!rooms.length && data.status==='partial') {
        message('Some channels are unavailable','No matching activity in the channels Discord could check.');
      } else if(!rooms.length) {
        if(onlyStars)message('No starred people in voice','Open a channel under All channels and tap a name to star it.');
        else message('Nobody in voice right now','Occupied channels from your preferred servers will appear here.');
      } else {
        if(data.status==='partial')list.append(make('div','feedWarning','Some channels are unavailable.'));
        for(const room of rooms)list.append(channelRow(room,guilds.get(room.guildId)||'Discord'));
      }
      list.scrollTop=scroll;
    }
    function render(call) {
      current=call;
      const idle=!!call?.connected && !call.channel;
      if(pending && (!call?.connected || (pending.action==='join'?!idle:call.channel?.id!==pending.id)))finish();
      leave.hidden=!call?.channel || !call.canSelectVoice;
      leave.disabled=!!pending;
      leave.textContent=pending?.action==='leave'?'Leaving…':'Leave call';
      leave.onclick=leave.hidden?null:()=>select('leave',call.channel.id);
      feed.hidden=!idle;
      if(idle)draw();
      else {
        expanded='';
        list.replaceChildren();
        if($('sheet').open && $('sheetBody').querySelector('.serverPicker'))close();
      }
      return idle;
    }
    return {connect,refresh,render,star};
  };
})();
