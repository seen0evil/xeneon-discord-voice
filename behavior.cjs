'use strict';
// Offline browser tests. The HTML and assets are served from disk by Playwright.
// Every Discord and loopback request is intercepted. No helper is launched.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
const root = path.resolve(__dirname, 'widget');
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
async function main(){
  const browser = await chromium.launch({channel:'chrome',headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const ctx = await browser.newContext({viewport:{width:840,height:696},serviceWorkers:'block'});
    const errors = [], requests = [], replies = [], companion = [];
    let local = null, localStatus = 200;
    await ctx.addInitScript(installMocks);
    await ctx.route('**/*', async route => {
      const req = route.request(), u = new URL(req.url());
      if(u.origin==='https://local.invalid'){
        const file = path.resolve(root, '.'+u.pathname);
        if(file.startsWith(root+path.sep) && fs.existsSync(file)) return route.fulfill({path:file});
      }
      if(u.origin===bridge && local && /^\/(state|mute|deafen|call|watch|share)$/.test(u.pathname)){
        const headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'X-Voice-Key',
          'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Private-Network':'true'};
        if(req.method()==='OPTIONS') return route.fulfill({status:204,headers});
        companion.push({path:u.pathname,method:req.method(),headers:req.headers(),body:req.postData(),url:u.href});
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

    await click('#settings');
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
    await sent('/call',()=>click('#streamList .streamCard'));
    await tap(4);
    assert.match(await text('#sheetTitle'),/Watch/);
    await sent('/call',()=>click('#callOpen'));
    await sent('/watch',()=>click('#moveWindow'));
    assert.equal(await el('#sheet[open]').count(),0);
    assert.deepEqual(companion.filter(r=>r.method==='POST').map(r=>r.path),['/mute','/deafen','/share','/call','/call','/watch']);
    console.log('PASS personal pairing and active call, speaking and stream flags, mute/deafen, share, call and watch routes');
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
      assert.equal(r.method,r.path==='/state'?'GET':'POST');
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
    for (const i of [1,2,3,4]) {
      await tap(i);
      if(i===3) await click('#allowShare');
      await p.waitForFunction(i=>window.calls.length===i*2,i);
      assert.deepEqual((await calls()).slice(-2),[['test',i-1,true],['test',i-1,false]]);
    }
    await tap(3);
    await p.evaluate(()=>{window.plugins.Streamdeck.connectionStatus='Disconnected';window.icueEvents.onDataUpdated();});
    assert.equal(await el('#sheet[open]').count(),0);
    await tap(1);
    assert.equal(await el('#sheet[open] #keySetup').count(),0);
    assert.match(await text('#deckStatus'),/reconnect/i);
    await click('#backKeys'); await click('#tryDemo');
    await tap(1); await tap(2); await tap(3);
    assert.equal((await calls()).length,8);
    assert.deepEqual(errors,[]);
    console.log('PASS real deck.js with simulated iCUE provider, 4 press/release pairs, sharing confirmation, disconnect safety and demo isolation');
  } finally { await browser.close(); }
}
main().catch(err=>{ console.error(err);process.exitCode=1; });
