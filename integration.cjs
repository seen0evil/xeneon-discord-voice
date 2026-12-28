'use strict';
const {chromium}=require('playwright-core'), assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const {createBridge}=require('./local/bridge.cjs');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const key=randomBytes(10).toString('hex');
process.chdir(__dirname);
(async()=>{
  const actions=[];
  const fixture={channel:{id:'223456789012345678',name:'The Library',users:[
    {name:'Pip',speaking:true},{name:'Marmalade',mute:true},{name:'Poppy',stream:true},{name:'Me',self:true}
  ]},mute:false,deaf:false};
  let publish, prompt;
  const app=createBridge({key,clientId:'123456789012345678',emit:e=>{if(e.type==='pair')prompt=e;},connect:async({onUpdate})=>{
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
    await el('#controls button').nth(3).click();await el('#moveWindow').click();await p.waitForTimeout(230);
    assert.deepEqual(actions,[['CallWindow.exe',['--share']],['StreamWindow.exe',[]]]);
    fixture.channel.name='Test switch';fixture.channel.id='323456789012345678';publish(fixture);
    await f.getByText('Test switch',{exact:true}).waitFor();
    fixture.channel=null;publish(fixture);
    await f.getByText('Join a voice channel',{exact:true}).waitFor();
    assert.equal(await el('#controls button:disabled').count(),4);
    assert.deepEqual(errors,[]);
    console.log('PASS packaged preview and real loopback with a simulated call, mobile controls, share and window routing, channel switch and disconnect');
  } finally {await browser.close();app.close();}
})().catch(err=>{console.error(err.message);process.exitCode=1});
