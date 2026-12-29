'use strict';
const {chromium}=require('playwright-core'), assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const {createBridge}=require('../../local/bridge.cjs');
const fs=require('node:fs');
const {once,EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {randomBytes}=require('node:crypto');
const root=path.resolve(__dirname,'../..');

async function checkLayouts(page, target, inspect) {
  const sizes = page.locator('.sizes button');
  for (const orientation of ['landscape', 'portrait']) {
    for (const size of [0,1,2,3]) {
      await sizes.nth(size).click();
      const issues = await target.evaluate(inspect);
      assert.deepEqual(issues, [], JSON.stringify({orientation,size,issues}));
    }
    await page.locator('#rotate').click();
  }
  await sizes.nth(1).click();
}

async function run(preview=path.join(root,'dist/Discord-Voice-Preview.html'), benchmark) {
  const key=randomBytes(10).toString('hex');
  const actions=[];
  const fixture={channel:{id:'223456789012345678',name:'The Library',users:[
    {id:'723456789012345678',name:'Pip',speaking:true},{name:'Marmalade',mute:true},{name:'Poppy',stream:true},{name:'Me',self:true}
  ]},mute:false,deaf:false};
  let publish, prompt, source;
  const areaToken=randomBytes(384).toString('base64');
  const guardHeaders=[],detectHeaders=[],behindRequests=[];
  let heldFrames=0;
  const app=createBridge({key,clientId:'123456789012345678',emit:e=>{if(e.type==='pair')prompt=e;if(benchmark && e.type==='mirror')console.log('Synthetic mirror',e.state);},
    openMirror(useArea,detect,quick){
      if(benchmark) {
        if(!quick || source) throw Error('Only one synthetic quick source is allowed');
        source=benchmark.openFixture();
        return source;
      }
      source=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),stopped:false,useArea,detect,quick,kill(){this.stopped=true;}});
      const owner=source;
      owner.stdin.once('finish',()=>{owner.stopped=true;owner.emit('close');});
      return source;
    },connect:async({onUpdate})=>{
    onUpdate(fixture);publish=onUpdate;
    return {toggleMute:async()=>{fixture.mute=!fixture.mute;onUpdate(fixture);},toggleDeaf:async()=>{fixture.deaf=!fixture.deaf;onUpdate(fixture);},close(){}};
  },runHelper:async(file,args)=>{actions.push([path.basename(file),args]);return 0;}});
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
  try {
    app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
    await app.start();
    const c=await browser.newContext({viewport:{width:1250,height:820},reducedMotion:'reduce'});
    const p=await c.newPage();
    const errors=[];
    p.setDefaultTimeout(5000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{
      if(!r.url().startsWith('http://127.0.0.1:'))return;
      if(r.url().includes(areaToken)||r.url().includes(key))errors.push('Private data in URL');
      if(r.headers()['x-mirror-area'])guardHeaders.push([new URL(r.url()).pathname,r.method()]);
      if(r.headers()['x-mirror-mode'])detectHeaders.push([new URL(r.url()).pathname,r.method(),r.headers()['x-mirror-mode']]);
      if(r.headers()['x-mirror-wait']){
        if(!r.url().endsWith('/frame') || r.method()!=='GET' || r.headers()['x-mirror-wait']!=='1')errors.push('Wrong wait header');
        heldFrames++;
      }
      if(r.url().endsWith('/watch/behind'))behindRequests.push([r.method(),!!r.headers()['x-mirror-id'],r.headers()['x-voice-key']===key,r.postData()]);
    });
    const built=fs.readFileSync(preview,'utf8');
    assert.ok(built.includes('127.0.0.1:48632'));
    // Keep a file origin for pairing and reloads, without creating a copy on disk.
    const url=pathToFileURL(path.join(root,'dist/tests/stream.html')).href;
    const body=built.replaceAll('127.0.0.1:48632','127.0.0.1:'+app.server.address().port);
    await p.route(url, route=>route.fulfill({contentType:'text/html',body}));
    await p.goto(url);
    const f=p.frameLocator('iframe'), el=s=>f.locator(s);
    await el('#viewToggle').waitFor();
    const sizes=await el('.streamCard').evaluate(async el=>{
      const bg=getComputedStyle(el).backgroundImage;
      const image=new Image();image.src=bg.match(/url\("(.+)"\)/)?.[1]||'';
      await image.decode();await document.fonts.ready;return [image.naturalWidth,image.naturalHeight];
    });
    assert.ok(sizes[0]>800 && sizes[1]>400);
    await el('#viewToggle').click();await el('.channel').nth(1).click();
    assert.equal(await el('#roomTitle').textContent(),'Co-op · 2');
    await el('#viewToggle').click();
    await el('#settings').click();await el('#pairPC').click();await el('#pairCode').waitFor();
    assert.equal(await el('#pairCode').textContent(),prompt.code);
    app.decide(prompt.id,true);
    await f.getByText('The Library',{exact:true}).waitFor();
    await p.reload();
    await f.getByText('The Library',{exact:true}).waitFor();
    if (benchmark) {
      return await benchmark.measure({p, el, errors, getSource:()=>source, getHeldFrames:()=>heldFrames});
    }
    await el('#controls button').nth(0).click();await f.getByText('Unmute',{exact:true}).waitFor();
    await el('#controls button').nth(1).click();await f.getByText('Undeafen',{exact:true}).waitFor();
    await el('#controls button').nth(2).click();await p.waitForTimeout(230);
    assert.deepEqual(actions,[['CallWindow.exe',['--share']]]);
    // Use two different generated test images and the built-in demo artwork.
    const [a,b,art]=await el('.streamCard').evaluate(async (_,url)=>{
      const image=new Image();
      image.src=url;
      await image.decode();
      const c=document.createElement('canvas');c.width=960;c.height=540;
      const g=c.getContext('2d');
      return ['#ff0000','#00ff00','art'].map(color=>{
        if(color==='art')g.drawImage(image,0,0,960,540);
        else {g.fillStyle=color;g.fillRect(0,0,960,540);}
        return c.toDataURL('image/jpeg',.94).split(',')[1];
      });
    },'data:image/png;base64,'+fs.readFileSync(path.join(root,'widget/assets/race.png')).toString('base64'));
    const start=async(how='manual')=>{
      const old=source;
      if(how==='manual') {
        await el('#areaOptions').click();
        await el('#chooseSource').click();
      } else if(how==='change') {
        await el('#areaOptions').click();
        await el('#changeArea').click();
      } else {
        if(how==='tile' || how==='quickTile')await el('#streamList .streamCard').first().click();
        else await el('#controls button').nth(3).click();
      }
      for(let i=0;i<40 && old===source;i++)await p.waitForTimeout(50);
      assert.notEqual(source,old);
      assert.ok(source.useArea);
      assert.equal(source.quick,!['manual','change'].includes(how));
      if(source.quick)await el('#mirrorPlayer[data-method=quick][data-state=matching]').waitFor();
      const input=source.stdin.read().toString().trim().split(' ');
      assert.equal(input[0],'AREA');
      assert.match(input[1],/^[a-f0-9]{64}$/);
      assert.equal(input[2],['saved','tile'].includes(how)?areaToken:'new');
      assert.equal(await el('#sheet[open]').count(),0);
      if(!source.quick){
        source.stdout.write('PICKING\n');
        await el('#mirrorPlayer[data-state=choosing]').waitFor();
      }
    };
    const send=jpeg=>source.stdout.write('LIVE '+jpeg+'\r\n');
    const player=el('#mirrorPlayer'), canvas=el('#mirrorCanvas');
    const live=async()=>await el('#mirrorPlayer[data-state=live]').waitFor();
    const color=async (channel,target=canvas)=>{
      for(let i=0;i<35;i++){
        if(await target.evaluate((el,chan)=>el.width===960 && el.getContext('2d').getImageData(20,20,1,1).data[chan]>240,channel))return;
        await p.waitForTimeout(50);
      }
      throw Error('Expected new canvas pixel on channel '+channel);
    };
    async function find() {
      const old=source;
      await el('#areaOptions').click();
      await el('#findStream').waitFor();
      await el('#findStream').click();
      await el('#mirrorPlayer[data-method=detect][data-state=matching]').waitFor();
      for(let i=0;i<40 && old===source;i++)await p.waitForTimeout(50);
      assert.notEqual(source,old);
      assert.equal(source.detect,true);
      assert.equal(source.useArea,false);
      assert.equal(source.stdin.read(),null);
    }
    await el('#areaOptions').click();
    assert.equal(await el('#dimVideo').getAttribute('aria-pressed'),'false');
    await el('#dimVideo').click();
    await el('#close').click();
    await p.reload();
    await f.getByText('The Library',{exact:true}).waitFor();
    assert.equal(source,undefined);
    await start('quick');
    send(art);await live();
    assert.ok(await canvas.evaluate(c=>c.classList.contains('dimVideo') && getComputedStyle(c).filter!=='none'));
    await stop();
    // Simulate separate iCUE slots, including overlap during a page transition
    // and an outgoing web view being destroyed and recreated on the way back.
    async function edgePage(id,isPreview=false) {
      const page=await c.newPage();
      page.setDefaultTimeout(5000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(({key,id,isPreview})=>{
        window.iCUE={isPreview};window.uniqueId=id;window.pairingCode=key;
      },{key,id,isPreview});
      await page.route(url,route=>route.fulfill({contentType:'text/html',body}));
      const slot=page.frameLocator('iframe');
      const open=async()=>{
        await page.goto(url);
        await slot.getByText('The Library',{exact:true}).waitFor();
      };
      await open();
      return {page,open,el:s=>slot.locator(s),color:channel=>color(channel,slot.locator('#mirrorCanvas'))};
    }
    const previous=source;
    const two=await edgePage('page-2'), one=await edgePage('page-1');
    assert.equal(source,previous);
    const started=two.page.waitForResponse(r=>r.url().endsWith('/watch') && r.request().method()==='POST');
    await two.el('#controls button').nth(3).click();
    assert.equal((await started).status(),200);
    const shared=source;
    assert.notEqual(shared,previous);
    send(a);
    await Promise.all([two.color(0),one.color(0)]);
    // A profile change while watching must not replace the players or source.
    await two.el('#roster [aria-label="Star Pip"]').click();
    await one.el('#roster [aria-label="Star Pip"][aria-pressed=true]').waitFor();
    await one.color(0);
    await two.page.goto('about:blank');
    send(b);await one.color(1);
    const editor=await edgePage('page-2',true);
    await two.open();
    await two.color(1);
    send(a);await Promise.all([two.color(0),one.color(0)]);
    // A suspended slot must discard its old pixels and resume with fresh video.
    const firstCanvas=one.el('#mirrorCanvas');
    assert.equal(await firstCanvas.evaluate(c=>{
      document.dispatchEvent(new Event('freeze'));
      return c.width;
    }),1);
    send(b);await two.color(1);
    await firstCanvas.evaluate(()=>document.dispatchEvent(new Event('resume')));
    await one.color(1);
    assert.equal(shared.stopped,false);
    assert.equal(await player.isVisible(),false,'Standalone preview must not follow a device stream');
    assert.equal(await editor.el('#mirrorPlayer').isVisible(),false,'Editor must not follow a device stream');
    await editor.page.close();
    // iCUE can reuse a slot when switching into and out of the editor.
    const setPreview=value=>firstCanvas.evaluate((c,preview)=>{
      window.iCUE.isPreview=preview;
      window.icueEvents.onDataUpdated();
      return c.width;
    },value);
    assert.equal(await setPreview(true),1);
    send(a);await two.color(0);
    await setPreview(false);await one.color(0);
    await two.el('#mirrorStop').click();
    for(const slot of [one,two]){
      await slot.el('#mirrorPlayer').waitFor({state:'hidden'});
      assert.equal(await slot.el('#mirrorCanvas').evaluate(c=>c.width),1);
      await slot.page.close();
    }
    assert.equal(shared.stopped,true);
    assert.equal(source,shared);
    console.log('PASS one stream across paired EDGE pages 2 → 1 → 2, freeze/resume, preview isolation and shared Stop');
    await el('#areaOptions').click();
    assert.equal(await el('#dimVideo').getAttribute('aria-pressed'),'true');
    await el('#dimVideo').click();await el('#close').click();
    await start('quickTile');
    source.stdout.write('PICKING\n');
    await el('#mirrorPlayer[data-state=choosing]').waitFor();
    source.stdout.write('END cancelled\n');
    await player.waitFor({state:'hidden'});
    await find();
    assert.equal(await el('#mirrorBehind').isVisible(),false);
    send(a);await live();await color(0);
    await el('#mirrorBehind').waitFor();
    const behind=async (title)=>{
      const b=el('#mirrorBehind');
      assert.equal(await b.getAttribute('aria-label'),title);
      const pipe=source.stdin;
      const ready=once(pipe,'readable');
      const ack=p.waitForResponse(r=>r.url().endsWith('/watch/behind') && r.request().method()==='POST');
      await b.click();
      await ready;
      assert.equal(pipe.read().toString(),'BEHIND\n');
      source.stdout.write('BEHIND ok\n');
      assert.equal((await ack).status(),200);
      await p.waitForTimeout(100);
    };
    await behind('Send behind');
    source.stdout.write('WAITING\n');
    await el('#mirrorPlayer[data-state=searching]').waitFor();
    assert.equal(await canvas.evaluate(el=>el.width),1);
    send(b);await live();await color(1);
    source.stdout.write('PAUSED\n');
    await el('#mirrorPlayer[data-state=paused]').waitFor();
    await behind('Restore behind');
    source.stdout.write('WAITING\n');
    await el('#mirrorPlayer[data-state=searching]').waitFor();
    send(a);await live();await color(0);
    // A damaged frame followed by a good one must recover in this session.
    source.stdout.write('LIVE '+Buffer.from([255,216,0,0,255,217]).toString('base64')+'\n');
    await el('#mirrorPlayer[data-state=searching]').waitFor();
    send(b);await live();await color(1);
    assert.equal(source.stopped,false);
    assert.deepEqual(behindRequests,[['POST',true,true,null],['POST',true,true,null]]);
    source.stdout.write('END changed\n');
    await player.waitFor({state:'hidden'});
    assert.equal(await canvas.evaluate(el=>el.width),1);
    await el('#areaOptions').waitFor();
    await start();
    source.stdout.write('AREA '+areaToken+'\n');
    send(a);await live();await color(0);
    await canvas.evaluate(el=>{window.firstCanvas=el;});
    fixture.channel.users[0].speaking=false;
    fixture.channel.users[2].speaking=true;
    publish(fixture);
    await p.waitForTimeout(980);
    assert.ok(await canvas.evaluate(el=>window.firstCanvas===el));
    send(b);await color(1);
    source.stdout.write('PAUSED\n');
    await el('#mirrorPlayer[data-state=paused]').waitFor();
    send(art);await live();
    await el('#mirrorExpand').click();await el('#mirrorPlayer.expanded').waitFor();
    await canvas.click();await el('#mirrorPlayer.expanded').waitFor({state:'hidden'});
    await canvas.dblclick();
    await el('#mirrorPlayer.expanded.immersive').waitFor();
    assert.ok(!await el('#mirrorTools').isVisible());
    await canvas.click();
    await el('#mirrorTools').waitFor();
    await el('#mirrorPlayer.expanded:not(.immersive)').waitFor();
    await p.keyboard.press('Escape');
    await el('#mirrorPlayer.expanded').waitFor({state:'hidden'});
    // The interaction checks above can outlast the widget's quiet-source timeout.
    send(a);await color(0);
    const tick=setInterval(()=>send(art),145);
    try {
      await checkLayouts(p, player, container=>{
        const errors=[];
        for(const e of container.querySelectorAll('canvas,button')){
          const r=e.getBoundingClientRect();
          if(r.width<1 || r.height<1 || r.left<0 || r.top<0 || r.right>innerWidth+1 || r.bottom>innerHeight+1)
            errors.push([e.id,r.toJSON()]);
        }
        return errors;
      });
    }finally{clearInterval(tick);}
    async function stop(){
      await el('#mirrorStop').click();await player.waitFor({state:'hidden'});
      for(let i=0;i<25 && !source.stopped;i++)await p.waitForTimeout(25);
      assert.equal(source.stopped,true);
    }
    await stop();
    await el('#areaOptions').waitFor();
    await find();send(b);await live();await color(1);await stop();
    await el('#areaOptions').waitFor();
    assert.ok(await el('body').evaluate((e,token)=>JSON.stringify(localStorage).includes(token),areaToken));
    // Reload simulates opening iCUE next time. Joining should not start capture.
    await p.reload();
    await f.getByText('The Library',{exact:true}).waitFor();
    await el('#areaOptions').waitFor();
    assert.ok(source.stopped);
    assert.equal(await el('body').evaluate((e,token)=>e.outerHTML.includes(token),areaToken),false);
    await checkLayouts(p, el('body'), ()=>{
      const a=document.getElementById('areaOptions').getBoundingClientRect();
      const h=document.getElementById('streamHead').getBoundingClientRect();
      const bad=[...document.querySelectorAll('#areaOptions,.action,.keyLabel')].filter(e=>e.offsetWidth && (e.scrollWidth>e.clientWidth+2||e.scrollHeight>e.clientHeight+2)).map(e=>e.id||e.className);
      if(a.width<1 || a.right>innerWidth+1 || h.right>a.left+1 || a.top<0) bad.push('heading');
      return bad;
    });
    await start('saved');send(art);await live();await stop();
    await start('tile');source.stdout.write('PICKING\n');
    await el('#mirrorPlayer[data-state=choosing]').waitFor();
    source.stdout.write('END cancelled\n');await player.waitFor({state:'hidden'});
    await el('#areaOptions').waitFor();
    await start('change');
    source.stdout.write('AREA clear\n');
    send(b);await live();await stop();
    await el('#areaOptions').waitFor();
    assert.ok(!await el('body').evaluate((e,token)=>JSON.stringify(localStorage).includes(token),areaToken));
    await start();source.stdout.write('AREA '+areaToken+'\n');send(a);await live();await stop();
    await el('#areaOptions').click();
    await el('#forgetArea').click();
    await el('#areaOptions').waitFor();
    assert.ok(!await el('body').evaluate((e,token)=>JSON.stringify(localStorage).includes(token),areaToken));
    // Discord frequently omits the optional stream flag. Playback still works.
    fixture.channel.users[2].stream=false;publish(fixture);
    await el('#streamList .emptyStream').waitFor();
    await find();
    source.stdout.write('END notfound\n');
    await player.waitFor({state:'hidden'});
    await el('#areaOptions').waitFor();
    assert.equal(source.stopped,true);
    await start();source.stdout.write('AREA '+areaToken+'\n');send(art);await live();await stop();
    await start('saved');send(art);await live();
    fixture.channel.name='Test switch';fixture.channel.id='323456789012345678';publish(fixture);
    // Revocation and EOF are synchronous. The child finishes cleanup on
    // the following event-loop turn, after the parked window can be restored.
    assert.equal(source.stdin.writableEnded,true);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(source.stopped,true);
    await f.getByText('Test switch',{exact:true}).waitFor();
    await player.waitFor({state:'hidden'});
    await el('#areaOptions').waitFor();
    const before=source;await el('#areaOptions').click();
    await el('#chooseSource').waitFor();
    assert.equal(source,before);await el('#close').click();
    assert.equal(guardHeaders.length,9);
    assert.deepEqual(detectHeaders.filter(r=>r[2]==='detect'),Array(3).fill(['/watch','POST','detect']));
    assert.deepEqual(detectHeaders.filter(r=>r[2]==='quick'),Array(5).fill(['/watch','POST','quick']));
    assert.ok(heldFrames>20);
    assert.ok(guardHeaders.every(([url,verb])=>url==='/watch' && verb==='POST'));
    fixture.channel=null;publish(fixture);
    await el('#voiceFeed').waitFor();
    await f.getByText('In voice now',{exact:true}).first().waitFor();
    assert.equal(await el('#controls button:disabled').count(),4);
    assert.deepEqual(errors,[]);
    console.log('PASS preview, pairing, audio, share, detected / manual / saved video, send and restore behind, loss, recovery after missed detection and malformed frames, pause, expand, 8 sizes, channel switch and disconnect');
  } finally {await browser.close();app.close();}
}

module.exports = run;
if (require.main === module) {
  run(process.argv[2]).catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
