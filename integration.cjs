'use strict';
const {chromium}=require('playwright-core'), assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const {createBridge}=require('./local/bridge.cjs');
const {once,EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {randomBytes}=require('node:crypto');
const key=randomBytes(10).toString('hex');
process.chdir(__dirname);
(async()=>{
  const actions=[];
  const fixture={channel:{id:'223456789012345678',name:'The Library',users:[
    {name:'Pip',speaking:true},{name:'Marmalade',mute:true},{name:'Poppy',stream:true},{name:'Me',self:true}
  ]},mute:false,deaf:false};
  let publish, prompt, source;
  const app=createBridge({key,clientId:'123456789012345678',emit:e=>{if(e.type==='pair')prompt=e;},
    openMirror(){
      source=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),stopped:false,kill(){this.stopped=true;}});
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
    p.on('pageerror',e=>errors.push(e.message));p.on('console',msg=>{if(msg.type()==='error') console.log(msg.text().slice(0,180));});
    const fs=require('node:fs');
    const built=fs.readFileSync(process.argv[2]||'../outputs/Discord-Voice-Preview.html','utf8');
    assert.ok(built.includes('127.0.0.1:48632'));
    fs.writeFileSync('qa-preview.html',built.replaceAll('127.0.0.1:48632','127.0.0.1:'+app.server.address().port));
    await p.goto(pathToFileURL(path.resolve('qa-preview.html')).href);
    const f=p.frameLocator('iframe'), el=s=>f.locator(s);
    await el('#viewToggle').waitFor();
    const sizes=await el('.streamCard').evaluate(async el=>{
      const bg=getComputedStyle(el).backgroundImage;
      const image=new Image();image.src=bg.match(/url\("(.+)"\)/)?.[1]||'';
      await image.decode();await document.fonts.ready;return [image.naturalWidth,image.naturalHeight];
    });
    assert.ok(sizes[0]>800 && sizes[1]>400);
    await p.waitForTimeout(280);
    await p.screenshot({path:'preview.png'});
    await el('#viewToggle').click();await el('.channel').nth(1).click();
    assert.equal(await el('#roomTitle').textContent(),'Co-op · 2');
    await el('#viewToggle').click();
    for(const i of [0,1,2,3]) await p.locator('.sizes button').nth(i).click();
    await p.locator('#rotate').click();await p.locator('#rotate').click();
    await p.locator('.sizes button').nth(1).click();
    await el('#settings').click();await el('#pairPC').click();await el('#pairCode').waitFor();
    assert.equal(await el('#pairCode').textContent(),prompt.code);
    await p.screenshot({path:'pairing.png'});
    app.decide(prompt.id,true);
    await f.getByText('The Library',{exact:true}).waitFor();
    await p.reload();
    await f.getByText('The Library',{exact:true}).waitFor();
    await p.screenshot({path:'follow.png'});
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
    },'data:image/png;base64,'+fs.readFileSync('widget/assets/race.png').toString('base64'));
    const start=async()=>{
      const old=source;
      await el('#controls button').nth(3).click();
      await el('#chooseSource').click();
      await el('#mirrorPlayer[data-state=choosing]').waitFor();
      for(let i=0;i<40 && old===source;i++)await p.waitForTimeout(50);
      assert.notEqual(source,old);
    };
    const send=jpeg=>source.stdout.write('LIVE '+jpeg+'\r\n');
    const player=el('#mirrorPlayer'), canvas=el('#mirrorCanvas');
    const live=async()=>await el('#mirrorPlayer[data-state=live]').waitFor();
    const color=async channel=>{
      for(let i=0;i<35;i++){
        if(await canvas.evaluate((el,chan)=>el.width===960 && el.getContext('2d').getImageData(20,20,1,1).data[chan]>240,channel))return;
        await p.waitForTimeout(50);
      }
      throw Error('Expected new canvas pixel on channel '+channel);
    };
    await start();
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
    await p.waitForTimeout(200);
    await p.locator('iframe').screenshot({path:'inside.png'});
    await el('#mirrorExpand').click();await el('#mirrorPlayer.expanded').waitFor();
    await p.locator('iframe').screenshot({path:'expanded.png'});
    await canvas.click();await el('#mirrorPlayer.expanded').waitFor({state:'hidden'});
    const tick=setInterval(()=>send(art),145);
    try {
      for(const turn of [0,1]){
        for(const size of [0,1,2,3]){
          await p.locator('.sizes button').nth(size).click();
          await p.waitForTimeout(65);
          const issues=await player.evaluate(container=>{
            const errors=[];
            for(const e of container.querySelectorAll('canvas,button')){
              const r=e.getBoundingClientRect();
              if(r.width<1 || r.height<1 || r.left<0 || r.top<0 || r.right>innerWidth+1 || r.bottom>innerHeight+1)
                errors.push([e.id,r.toJSON()]);
            }
            return errors;
          });
          assert.deepEqual(issues,[],JSON.stringify({turn,size,issues}));
          if(size===0)await p.locator('iframe').screenshot({path:turn?'inside-vs.png':'inside-s.png'});
        }
        await p.locator('#rotate').click();
      }
      await p.locator('.sizes button').nth(1).click();
    }finally{clearInterval(tick);}
    await el('#mirrorStop').click();await player.waitFor({state:'hidden'});await p.waitForTimeout(200);
    assert.equal(source.stopped,true);
    // Discord frequently omits the optional stream flag. Playback still works.
    fixture.channel.users[2].stream=false;publish(fixture);
    await el('#streamList .emptyStream').waitFor();
    await start();send(art);await live();
    await p.waitForTimeout(200);
    await p.locator('iframe').screenshot({path:'inside-no-flag.png'});
    fixture.channel.name='Test switch';fixture.channel.id='323456789012345678';publish(fixture);
    assert.equal(source.stopped,true);
    await f.getByText('Test switch',{exact:true}).waitFor();
    await player.waitFor({state:'hidden'});
    fixture.channel=null;publish(fixture);
    await f.getByText('Join a voice channel',{exact:true}).waitFor();
    assert.equal(await el('#controls button:disabled').count(),4);
    assert.deepEqual(errors,[]);
    console.log('PASS preview, pairing, audio, share, changing JPEG pixels, pause/resume, expand, 8 sizes, stop, absent stream flags, call switch and disconnect');
  } finally {await browser.close();app.close();}
})().catch(err=>{console.error(err.message);process.exitCode=1});
