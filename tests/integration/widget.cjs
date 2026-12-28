'use strict';
// Offline browser tests. The HTML and assets are served from disk by Playwright.
// Every Discord and loopback request is intercepted. No helper is launched.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
const root = path.resolve(__dirname, '../../widget');
const url = 'https://local.invalid/index.html';
const guild = '123456789012345678', chat = '223456789012345678', idle = '323456789012345678';
const bridge = 'http://127.0.0.1:48632', pairing = '0123456789abcdeffedc';
const callSample = () => ({
  connected:true, mute:false,deaf:false,
  channel:{id:chat,name:'Squad room',guildId:guild,users:[
    {name:'Me',self:true},
    {name:'Nico',speaking:true,stream:true,avatar:'https://evil.invalid/x'},
    {name:'<img onerror=bad()>',mute:true,speaking:true}
  ]}
});
const fixture = {
  id:guild,name:'Test server',presence_count:140,
  channels:[{id:idle,name:'Quiet',position:2},{id:chat,name:'Call',position:1}],
  members:[
    {username:'Sky',channel_id:chat,self_mute:true,avatar_url:'https://evil.invalid/x'},
    {username:'<img onerror=bad()>',channel_id:chat,self_deaf:true,self_stream:true},
    {username:'Unlisted',channel_id:'423456789012345678'},
    {username:'Outside'}
  ]
};
function installMocks() {
  window.uniqueId = 'fixture-a';
  window.opened = [];
  window.open = link => window.opened.push(link);
  window.mockDeck = () => {
    window.calls = [];
    window.connections = [];
    window.iCUE = {isPreview:false};
    window.uniqueId = 'test';
    window.virtualDeviceId = 'fake-device';
    window.pluginStreamdeck_initialized = true;
    window.plugins = {Streamdeck:{
      connectionStatus:'DeviceOpened',
      connectStreamDeck:(...args) => window.connections.push(args),
      disconnectStreamDeck:() => {},
      sendKeyPress:(...args) => window.calls.push(args)
    }};
    window.icueEvents.onDataUpdated();
  };
}
async function checkDemoLayouts(page) {
  const sizes = [[840,344],[840,696],[1688,696],[2536,696],[2560,720],
    [696,416],[696,840],[696,1688],[696,2536]];
  await page.evaluate(() => document.fonts.ready);
  for (const [width,height] of sizes) {
    await page.setViewportSize({width,height});
    const overflow = await page.evaluate(() => {
      const elements = document.querySelectorAll('#channels,#roster,.person,.channel,.action,.keyLabel,.identity,.workspace,#panel');
      // Channel and member lists can scroll vertically on the smaller panels.
      return [...elements].filter(el => el.scrollWidth > el.clientWidth + 2 ||
        (!el.matches('.list') && el.scrollHeight > el.clientHeight + 2))
        .map(el => el.id || el.className);
    });
    assert.deepEqual(overflow, [], `Overflow at ${width} × ${height}: ${overflow}`);
    if (width === 840) {
      await page.locator('#settings').click();
      await page.locator('#sheet[open] #close').click();
      const controls = page.locator('#controls button');
      await controls.nth(1).click();
      await controls.nth(3).click();
      await page.locator('#streamList .watching').waitFor();
      await controls.nth(3).click();
      await controls.nth(1).click();
    }
  }
  await page.setViewportSize({width:840,height:696});
}
// Drive Chromium's real touch pipeline so native scrolling, pointer cancellation
// and compatibility clicks are covered. All page commands end at the mock bridge.
async function checkPageSwipes(ctx, state, companion, errors) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  page.on('pageerror', err=>errors.push(err.message));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const touch = (type,touchPoints) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  async function drag(selector,dx=0,dy=0,endAtCenter=false) {
    const box = await page.locator(selector).boundingBox();
    const x = box.x+box.width/2-(endAtCenter?dx:0), y = box.y+box.height/2;
    await touch('touchStart',[{x,y}]);
    if(dx || dy) for(let n=1;n<=5;n++) await touch('touchMove',[{x:x+dx*n/5,y:y+dy*n/5}]);
    await touch('touchEnd',[]);
  }
  async function sent(path,selector,dx,...args) {
    const done = page.waitForEvent('requestfinished',r=>r.url()===bridge+path);
    await drag(selector,dx,...args);
    await done;
    assert.equal(await page.locator('#notice:visible').textContent(),dx>0?'Previous page':'Next page');
  }
  await page.setViewportSize({width:2536,height:696});
  await page.goto(url);
  await page.evaluate(k=>{
    window.iCUE={isPreview:false};window.pairingCode=k;window.icueEvents.onDataUpdated();
  },pairing);
  await page.locator('#mode:text-is("In call")').waitFor();
  await drag('.banner',-200); // Companion has not opted in.
  state.pageSwipes=true;state.channel=null;
  await page.clock.fastForward(1000);
  await page.locator('#mode:text-is("Ready")').waitFor();
  await drag('#settings');
  await page.locator('#sheet[open]').waitFor();
  await drag('#sheetTitle',-200);
  await drag('#close');
  await page.locator('#sheet').waitFor({state:'hidden'});
  // Earlier companions only understand previous and next page commands.
  await sent('/page/previous','.banner',200);
  await drag('.banner',-200); // Cooldown.
  await page.clock.fastForward(1000);
  await sent('/page/next','.banner',-200);
  state.swipeDirections=true;
  state.channel=callSample().channel;
  state.channel.users.push(...Array.from({length:12},(_,i)=>({name:'Guest '+i})));
  await page.clock.fastForward(1000);
  await page.locator('#mode:text-is("In call")').waitFor();
  await sent('/swipe/right','.banner',200);
  await page.clock.fastForward(1000);
  await sent('/swipe/left','.banner',-200);
  await page.clock.fastForward(1000);
  await drag('.banner',-22);
  await drag('.banner',30,155);
  await drag('#controls button:first-child',-200);
  // Start in the footer's left padding and release over Mute without pressing it.
  await sent('/swipe/right','#controls button:first-child',160,0,true);
  await page.clock.fastForward(1000);
  await sent('/swipe/left','#roster',-200);
  await page.clock.fastForward(1000);
  await drag('#roster',10,-140);
  await page.waitForFunction(()=>document.querySelector('#roster').scrollTop>0);
  await page.setViewportSize({width:840,height:696});
  await sent('/swipe/right','.banner',200);
  await page.clock.fastForward(1000);
  assert.equal(await page.locator('#notice').isVisible(),false);
  // Switching editor/device does not change any widget settings or call state.
  for(const host of [{isPreview:true},null,{isPreview:false}]) {
    const enabled=await page.evaluate(value=>{
      window.iCUE=value;window.icueEvents.onDataUpdated();
      return document.querySelector('#panel').classList.contains('pageSwipes');
    },host);
    assert.equal(enabled,host?.isPreview===false);
    if(!enabled) await drag('.banner',-200);
  }
  await page.evaluate(()=>{
    const panel=document.querySelector('#panel');
    panel.setPointerCapture=()=>{delete panel.setPointerCapture;throw new DOMException('Contact ended','NotFoundError');};
  });
  await drag('.banner',-200);
  // Losing the original target's implicit capture must not cancel panel capture.
  await page.evaluate(()=>{
    document.querySelector('#panel').addEventListener('pointerdown',e=>{
      e.target.dispatchEvent(new PointerEvent('lostpointercapture',{pointerId:e.pointerId,bubbles:true}));
    },{once:true});
  });
  await sent('/swipe/right','#server',160);
  await page.close();
  const actions=companion.filter(r=>r.path!=='/state');
  assert.deepEqual(actions.map(r=>r.path),['/page/previous','/page/next','/swipe/right','/swipe/left',
    '/swipe/right','/swipe/left','/swipe/right','/swipe/right']);
  assert.ok(actions.every(r=>r.method==='POST' && r.headers['x-voice-key']===pairing && !r.body && r.url===bridge+r.path));
  assert.deepEqual(errors,[]);
  console.log('PASS paired EDGE background swipe directions, legacy page commands, idle, controls, cooldown, dialogs, roster scrolling and preview isolation');
}
async function main(){
  const browser = await chromium.launch({channel:'chrome',headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const ctx = await browser.newContext({viewport:{width:840,height:696},serviceWorkers:'block'});
    const errors = [], requests = [], replies = [], companion = [], pairRequests = [], pairReplies = [];
    let local = null, localStatus = 200;
    await ctx.addInitScript(installMocks);
    await ctx.route('**/*', async route => {
      const req = route.request(), u = new URL(req.url());
      if(u.origin==='https://local.invalid'){
        const file = path.resolve(root, '.'+u.pathname);
        if(file.startsWith(root+path.sep) && fs.existsSync(file)) return route.fulfill({path:file});
      }
      if(u.origin===bridge && u.pathname==='/pair/cancel'){
        return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'X-Voice-Request','Access-Control-Allow-Methods':'POST, OPTIONS'}});
      }
      if(u.origin===bridge && u.pathname==='/pair'){
        const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'X-Voice-Request',
          'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Private-Network':'true'};
        if(req.method()==='OPTIONS') return route.fulfill({status:204,headers});
        pairRequests.push({url:u.href,headers:req.headers(),method:req.method(),body:req.postData()});
        const [status,json]=pairReplies.shift() || [202,{code:'012345'}];
        return route.fulfill({status,json,headers});
      }
      if(u.origin===bridge && local && /^\/(state|mute|deafen|call|watch|watch\/stop|frame|share|page\/previous|page\/next|swipe\/right|swipe\/left)$/.test(u.pathname)){
        const headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'X-Voice-Key, X-Mirror-Id',
          'Access-Control-Expose-Headers':'X-Mirror-State',
          'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Private-Network':'true'};
        if(req.method()==='OPTIONS') return route.fulfill({status:204,headers});
        companion.push({path:u.pathname,method:req.method(),headers:req.headers(),body:req.postData(),url:u.href});
        if(u.pathname.startsWith('/page/') || u.pathname.startsWith('/swipe/')) return route.fulfill({status:204,headers});
        if(u.pathname==='/frame') return route.fulfill({status:204,headers:{...headers,'X-Mirror-State':'choosing'}});
        if(u.pathname==='/watch') return route.fulfill({status:200,json:{status:'choosing'},headers});
        if(u.pathname==='/watch/stop') return route.fulfill({status:200,json:{status:'stopped'},headers});
        if(u.pathname==='/mute') local.mute=!local.mute;
        if(u.pathname==='/deafen') local.deaf=!local.deaf;
        return route.fulfill({status:localStatus, json:local, headers});
      }
      if(u.href==='https://discord.com/api/guilds/'+guild+'/widget.json' && replies.length){
        requests.push({url:u.href,method:req.method(),headers:req.headers()});
        const [status,json] = replies.shift();
        return route.fulfill({status,json,headers:{'Access-Control-Allow-Origin':'*'}});
      }
      errors.push('Unexpected request: '+u.href);
      await route.abort();
    });
    const p = await ctx.newPage();
    await p.clock.install();
    p.setDefaultTimeout(4000);
    p.on('pageerror', err=>errors.push(err.message));
    const el = selector => p.locator(selector);
    const click = selector => el(selector).evaluate(e => e.click());
    const text = selector => el(selector).textContent();
    const tap = i => click('#controls button:nth-child('+i+')');
    const pressed = () => el('#controls button').evaluateAll(keys=>keys.map(k=>k.getAttribute('aria-pressed')));
    const mode = value => p.waitForFunction(value => document.querySelector('#mode').textContent===value,value);
    const submit = async value => {
      await click('#settings');
      await el('#serverInput').fill(value);
      await click('#connect button');
    };
    const load = async (value,status,json) => {
      replies.push([status,json]);
      await submit(value);
      await p.waitForFunction(()=>document.querySelector('#mode').textContent!=='Syncing');
      assert.equal(replies.length,0);
    };
    await p.goto(url);
    assert.deepEqual(errors,[]);
    await mode('Demo');
    await checkDemoLayouts(p);
    assert.equal(await text('#roomTitle'),'In this call');
    assert.equal(await text('#server'),'Lounge');
    assert.equal(await text('#viewToggle'),'Channels');
    assert.equal(await el('.rooms[hidden]').count(),1);
    assert.equal(await el('#streamList .streamCard').count(),1);
    await click('#streamList .streamCard');
    assert.equal(await el('#streamList .watching').count(),1);
    await click('#streamList .watching');
    assert.equal(await el('#roster .person').count(),4);
    assert.equal(await el('.wave').count(),1);
    await tap(1); await tap(2); await tap(2);
    assert.deepEqual(await pressed(),['true','false','false','false']);
    await tap(1); await tap(2);
    assert.deepEqual(await pressed(),['true','true','false','false']);
    await tap(1); await tap(3);
    assert.deepEqual(await pressed(),['false','false','true','false']);
    assert.match(await text('#notice'),/No screen captured/);
    assert.equal(await text('#streamHead'),'Streams · 2');
    await tap(4); assert.equal(await el('#streamList .watching').count(),1);
    await click('#streamList .watching');
    await click('#viewToggle');
    assert.equal(await text('#roomTitle'),'Lounge · 4');
    assert.equal(await text('#viewToggle'),'Current call');
    await tap(4); await click('#channels button:nth-child(2)');
    assert.equal(await text('#roomTitle'),'Co-op · 2');
    assert.equal(await el('.watching').count(),0);
    await tap(4); assert.match(await text('#notice'),/No stream/);
    await click('#channels button:last-child');
    assert.match(await text('.quiet'),/Nobody/);
    await click('#viewToggle');
    assert.equal(await text('#server'),'Lounge');
    assert.equal(await el('#roster .person').count(),4);
    await click('#mode'); await click('#onlyKeys');
    await mode('Keys'); await tap(1);
    assert.match(await text('#sheetTitle'),/Voice & stream keys/);
    await click('#backKeys'); await click('#tryDemo');
    assert.deepEqual(await pressed(),['false','false','false','false']);
    assert.equal(requests.length,0);
    console.log('PASS demo, local toggles, channel selection, controls-only and setup');

    for(const input of ['https://discord.gg/invite','https://evil.discord.com/channels/'+guild+'/'+chat,'000123']){
      await submit(input);
      assert.ok(await el('#sheet[open] #help.error').count());
      await click('#close');
    }
    assert.equal(requests.length,0);
    await load('https://canary.discord.com/channels/'+guild+'/'+idle+'/812345678912345678?test',200,fixture);
    await mode('Public');
    assert.equal(await text('#roomTitle'),'Quiet · 0');
    assert.equal(await text('#server'),'Test server');
    assert.equal(await text('#online'),'140 online');
    assert.match(await text('#inVoice'),/2 shown in voice/);
    assert.match(await text('.quiet'),/No members listed/);
    await click('#channels button:first-child');
    assert.equal(await text('#roomTitle'),'Call · 2');
    assert.deepEqual(await el('#roster .truncate').allTextContents(),['Sky','<img onerror=bad()>']);
    assert.equal(await el('#roster img').count(),0);
    assert.equal(await el('#roster .muted').count(),2);
    assert.equal(await el('#roster .live').count(),1);
    await click('#jump');
    assert.deepEqual(await p.evaluate(()=>window.opened),['https://discord.com/channels/'+guild+'/'+chat]);
    await click('#refresh');
    assert.match(await text('#notice'),/Please wait/);
    assert.equal(requests.length,1);
    assert.equal(requests[0].method,'GET');
    for(const key of ['authorization','cookie','referer']) assert.equal(requests[0].headers[key],undefined);
    replies.push([503,{}]);
    await p.clock.fastForward(31000);
    await mode('Stale');
    assert.match(await text('#online'),/Last update/);
    assert.equal(await text('#roomTitle'),'Call · 2');
    replies.push([200,{...fixture,presence_count:141}]);
    await p.clock.fastForward(31000);
    await mode('Public');
    assert.equal(await text('#online'),'141 online');
    assert.equal(await text('#roomTitle'),'Call · 2');
    await load(guild,200,{...fixture,channels:[],members:[]});
    assert.equal(await text('#emptyTitle'),'No public voice channels');
    assert.equal(await el('.rooms[hidden]').count(),1);
    console.log('PASS ID and channel parsing, safe member rendering, counts, links, empty rooms and no public channels');

    await load(guild,403,{code:50004}); await mode('Offline');
    assert.match(await text('#emptyBody'),/disabled/);
    await load(guild,429,{retry_after:84});
    assert.match(await text('#emptyBody'),/84s/);
    const count = requests.length;
    await p.clock.fastForward(83000);
    assert.equal(requests.length,count);
    replies.push([200,fixture]);
    await p.clock.fastForward(2000); await mode('Public');
    assert.equal(requests.length,count+1);
    await load(guild,503,{});
    assert.match(await text('#emptyBody'),/unavailable/);
    await load(guild,200,{...fixture,id:chat});
    assert.equal(await text('#mode'),'Offline');
    assert.equal(await el('.members[hidden]').count(),1);
    await click('#fix'); await click('#tryDemo'); await p.reload(); await mode('Demo');
    console.log('PASS stale recovery, disabled, retry_after, unavailable and invalid payloads, demo reset and persistence');

    // Pairing is user initiated. Closing the sheet cancels pending approval.
    assert.equal(pairRequests.length,0);
    await click('#settings');
    assert.equal(await el('#pairInput').isVisible(),false);
    assert.equal(await el('#pairPC').isVisible(),true);
    assert.equal(pairRequests.length,0);
    const seeCode = () => p.waitForFunction(()=>document.getElementById('pairCode')?.textContent==='012345');
    const failure = () => el('#pairRetry').waitFor({state:'visible'});
    await click('#pairPC'); await seeCode();
    assert.match(await text('#pairStatus'),/both codes match/);
    await click('#pairCancel');
    await p.clock.fastForward(9000);
    assert.equal(pairRequests.length,1);
    await click('#pairPC');await seeCode();await click('#close');
    await p.clock.fastForward(9000);assert.equal(pairRequests.length,2);
    await click('#settings');await click('#pairPC');await seeCode();
    await p.keyboard.press('Escape');
    await p.clock.fastForward(9000);assert.equal(pairRequests.length,3);
    await click('#settings');await click('#pairPC');await seeCode();
    await p.clock.fastForward(61000);await failure();
    assert.match(await text('#pairStatus'),/expired/);
    const expiredCount=pairRequests.length;
    await p.clock.fastForward(10000); assert.equal(pairRequests.length,expiredCount);
    for(const [status,json,reason] of [[403,{},/declined/],[409,{},/Another request/],
      [202,{code:'01234z'},/verify/],[200,{key:pairing},/verify/]]) {
      pairReplies.push([status,json]);
      await click('#pairRetry'); await failure();
      assert.match(await text('#pairStatus'),reason);
    }
    await click('#pairRetry');await seeCode();
    pairReplies.push([202,{code:'123456'}]);await p.clock.fastForward(1600);await failure();
    assert.match(await text('#pairStatus'),/code changed/);
    await click('#pairRetry');await seeCode();
    pairReplies.push([200,{key:'invalid'}]);await p.clock.fastForward(1600);await failure();
    assert.match(await text('#pairStatus'),/verify/);
    assert.equal(companion.length,0);
    assert.equal(await p.evaluate(k=>JSON.stringify(localStorage).includes(k),pairing),false);
    console.log('PASS explicit pairing, Cancel, Close, Escape, timeout, rejection, busy, invalid or changed codes and invalid approval');

    local=callSample();
    await click('#pairRetry');await seeCode();
    const first=pairRequests.at(-1).headers['x-voice-request'];
    pairReplies.push([200,{key:pairing}]);
    await p.clock.fastForward(1600);await mode('In call');
    assert.equal(pairRequests.at(-1).headers['x-voice-request'],first);
    assert.ok(!pairRequests.slice(0,-2).some(r=>r.headers['x-voice-request']===first));
    for(const r of pairRequests) {
      assert.equal(r.method,'POST');assert.equal(r.url,bridge+'/pair');assert.ok(!r.body);
      assert.match(r.headers['x-voice-request'],/^[0-9a-f]{32}$/);
      for(const h of ['x-voice-key','authorization','cookie','referer']) assert.equal(r.headers[h],undefined);
    }
    assert.equal(await el('#sheet[open]').count(),0);
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('local.lawrence.discordvoice.v1.fixture-a')).pairedKey),pairing);
    const attempts=pairRequests.length;
    await p.reload();await mode('In call');
    await p.evaluate(()=>{window.uniqueId='fixture-b';window.icueEvents.onDataUpdated();});
    await mode('Demo');
    await click('#settings');assert.equal(await el('#pairPC').isVisible(),true);await click('#close');
    await p.evaluate(()=>{window.uniqueId='fixture-a';window.icueEvents.onDataUpdated();});
    await mode('In call');
    await click('#settings');await click('#tryDemo');await mode('Demo');
    await click('#settings');await click('#followSaved');await mode('In call');
    await click('#settings');await click('#forgetPC');await mode('Demo');
    assert.equal(await el('#pairPC').isVisible(),true);
    assert.equal(await p.evaluate(k=>JSON.stringify(localStorage).includes(k),pairing),false);
    await p.reload();await mode('Demo');
    const beforeIdle=companion.length;
    await p.clock.fastForward(61000);
    assert.equal(pairRequests.length,attempts); assert.equal(companion.length,beforeIdle);
    assert.ok(companion.every(r=>r.path==='/state' && r.headers['x-voice-key']===pairing));
    companion.length=0;
    console.log('PASS one approved request ID, no extra credentials or body, per-widget restore, saved follow, forget and idle');

    await click('#settings');await click('#manualPair summary');
    assert.equal(await el('#pairInput').getAttribute('type'),'password');
    await el('#pairInput').fill('invalid');
    await click('#pair button');
    assert.equal(await el('#pairHelp.error').count(),1);
    assert.equal(companion.length,0);
    assert.deepEqual(errors,[]);
    local = callSample();
    await el('#pairInput').fill(pairing.toUpperCase());
    await click('#pair button');
    await mode('In call');
    assert.equal(await text('#server'),'Squad room');
    assert.equal((await text('#inVoice')).trim(),'3 in voice');
    assert.equal(await el('#roster .person').count(),3);
    assert.equal(await el('#roster .you').count(),1);
    assert.equal(await el('#roster .wave').count(),1);
    assert.equal(await el('#roster .muted').count(),1);
    assert.equal(await el('#roster img').count(),0);
    assert.equal(await el('#viewToggle[hidden]').count(),1);
    assert.deepEqual(await el('#streamList .streamLabel .truncate').allTextContents(),['Nico']);
    assert.equal(await p.evaluate(k=>JSON.stringify(localStorage).includes(k),pairing),false);
    const sent = async (path,action) => {
      const finished = p.waitForEvent('requestfinished',r=>r.url()===bridge+path && r.method()==='POST');
      await action(); await finished;
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
    };
    await sent('/mute',()=>tap(1));
    assert.deepEqual(await pressed(),['true','false',null,null]);
    await sent('/deafen',()=>tap(2));
    assert.deepEqual(await pressed(),['true','true',null,null]);
    await sent('/share',()=>tap(3));
    await click('#streamList .streamCard');
    assert.match(await text('#sheetTitle'),/Update companion/);
    assert.equal(await el('#chooseSource').count(),0);
    await click('#dismissWatch');
    assert.equal(companion.filter(r=>r.path==='/watch').length,0);
    local.mirror=true;
    await p.clock.fastForward(1300);
    await click('#streamList .streamCard');
    assert.match(await text('#sheetTitle'),/Watch/);
    await sent('/call',()=>click('#callOpen'));
    await sent('/watch',()=>click('#chooseSource'));
    assert.equal(await el('#sheet[open]').count(),0);
    await el('#mirrorPlayer[data-state=choosing]').waitFor();
    await sent('/watch/stop',()=>tap(4));
    assert.deepEqual(companion.filter(r=>r.method==='POST').map(r=>r.path),['/mute','/deafen','/share','/call','/watch','/watch/stop']);
    const session=companion.find(r=>r.path==='/watch').headers['x-mirror-id'];
    assert.match(session,/^[0-9a-f]{32}$/);
    assert.equal(await el('#mirrorPlayer[hidden]').count(),1);
    for(const r of companion)if(['/frame','/watch','/watch/stop'].includes(r.path)){
      assert.equal(r.headers['x-mirror-id'],session);
      assert.ok(!r.url.includes(session));
    }
    assert.ok(!await p.evaluate(id=>JSON.stringify(localStorage).includes(id),session));
    console.log('PASS active call controls, legacy companion protection, stream choice and stop, session privacy');
    await tap(4);
    local.channel = {id:idle,name:'Second room',users:[{self:true,name:'Me'}]};
    await p.clock.fastForward(1000);
    await p.waitForFunction(()=>document.querySelector('#server').textContent==='Second room');
    assert.equal(await el('#sheet[open]').count(),0);
    assert.equal(await el('#roster .person').count(),1);
    assert.equal(await el('#streamList .live').count(),0);
    assert.equal(await el('#streamList .emptyStream').count(),1);
    local.channel = null;
    await p.clock.fastForward(1000); await mode('Ready');
    assert.equal(await el('#roster .person').count(),0);
    assert.equal(await el('#controls button:disabled').count(),4);
    await tap(1); await tap(4);
    assert.equal(companion.filter(r=>r.method==='POST').length,6);
    local = {connected:false,message:'Mock desktop closed'};
    await p.clock.fastForward(1000); await mode('Offline');
    assert.match(await text('#emptyBody'),/Mock desktop closed/);
    localStatus = 401;
    await p.clock.fastForward(4100);
    await p.waitForFunction(()=>document.querySelector('#emptyBody').textContent.includes('rejected'));
    localStatus = 503;
    await p.clock.fastForward(4100);
    await p.waitForFunction(()=>document.querySelector('#emptyBody').textContent.includes('Start Discord Voice'));
    localStatus = 200; local = callSample();
    await p.clock.fastForward(4100); await mode('In call');
    await click('#mode'); await click('#tryDemo'); await mode('Demo');
    const lastCount = companion.length;
    await p.clock.fastForward(20000);
    assert.equal(companion.length,lastCount);
    await p.evaluate(k=>{window.pairingCode=k;window.icueEvents.onDataUpdated();},pairing);
    await mode('In call');
    await click('#settings'); assert.equal(await el('#pairInput').isEditable(),false);
    await click('#close');
    await p.evaluate(()=>{window.pairingCode='';window.icueEvents.onDataUpdated();});
    await mode('Demo');
    for (const r of companion) {
      assert.equal(r.method,['/state','/frame'].includes(r.path)?'GET':'POST');
      assert.equal(r.url,bridge+r.path);
      assert.equal(r.headers['x-voice-key'],pairing);
      assert.ok(!r.body);
      for(const key of ['authorization','cookie','referer']) assert.equal(r.headers[key],undefined);
    }
    local=null;
    await p.clock.fastForward(20000);
    assert.deepEqual(errors,[]);
    console.log('PASS room switch, unjoin, denial, offline recovery, native pairing, polling stop, and no key sent when unpaired');

    await p.evaluate(()=>window.mockDeck());
    await mode('Keys');
    const calls = () => p.evaluate(()=>window.calls);
    assert.deepEqual(await p.evaluate(()=>window.connections),[['test','fake-device',4,1]]);
    assert.deepEqual(await calls(),[]);
    await tap(3); assert.equal(await p.evaluate(()=>document.activeElement.id),'cancelShare');
    await click('#cancelShare'); assert.deepEqual(await calls(),[]);
    for (const i of [1,2,3]) {
      await tap(i);
      if(i===3) await click('#allowShare');
      await p.waitForFunction(i=>window.calls.length===i*2,i);
      assert.deepEqual((await calls()).slice(-2),[['test',i-1,true],['test',i-1,false]]);
    }
    await tap(4); assert.equal(await el('#sheet[open]').count(),1);await click('#close');
    assert.equal((await calls()).length,6);
    await tap(3);
    await p.evaluate(()=>{window.plugins.Streamdeck.connectionStatus='Disconnected';window.icueEvents.onDataUpdated();});
    assert.equal(await el('#sheet[open]').count(),0);
    await tap(1);
    assert.equal(await el('#sheet[open] #keySetup').count(),0);
    assert.match(await text('#deckStatus'),/reconnect/i);
    await click('#backKeys'); await click('#tryDemo');
    await tap(1); await tap(2); await tap(3);
    assert.equal((await calls()).length,6);
    assert.deepEqual(errors,[]);
    console.log('PASS deck.js, three press/release pairs, no fourth key, sharing confirmation, disconnect safety and demo isolation');

    companion.length=0;
    local=callSample();
    await checkPageSwipes(ctx,local,companion,errors);
  } finally { await browser.close(); }
}
main().catch(err=>{ console.error(err);process.exitCode=1; });
