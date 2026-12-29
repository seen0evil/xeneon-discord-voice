'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const {createBridge}=require('../../local/bridge.cjs');
const dist=path.resolve(__dirname,'../../dist');

async function run(preview=path.join(dist,'Discord-Voice-Preview.html')) {
  const key=randomBytes(10).toString('hex'),errors=[];
  const people=[{id:'223456789012345678',name:'Ada'},{id:'323456789012345678',name:'Ben'}];
  const guilds=[{id:'423456789012345678',name:'North'},{id:'523456789012345678',name:'South'}];
  const rooms=guilds.map((g,i)=>({id:'62345678901234567'+i,guildId:g.id,name:g.name+' Hall',users:[people[i]]}));
  const app=createBridge({key,clientId:'123456789012345678',async connect({onUpdate}){
    onUpdate({channel:{...rooms[0],users:people}});
    return {
      feed:ids=>({status:'ready',guilds,rooms:rooms.filter(r=>ids.includes(r.guildId))}),
      async leave(){onUpdate({channel:null});},async join(){throw Error('Unexpected join');},close(){}
    };
  }});
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
  try {
    app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
    await app.start();
    const url=pathToFileURL(path.join(dist,'tests/preferences.html')).href;
    const built=fs.readFileSync(preview,'utf8');
    assert.ok(built.includes('127.0.0.1:48632'));
    const body=built.replaceAll('127.0.0.1:48632','127.0.0.1:'+app.server.address().port);
    async function slot(i) {
      // Separate storage partitions rule out localStorage events as the transport.
      const context=await browser.newContext({reducedMotion:'reduce'});
      const page=await context.newPage();
      page.setDefaultTimeout(6000);
      page.on('pageerror',e=>errors.push(e.message));
      const legacy={starredPeople:[people[i].id],preferredServers:[guilds[i].id]};
      if(i===0) legacy.mirrorAreas=[{channel:rooms[0].id,token:randomBytes(64).toString('base64')}];
      await page.addInitScript(({id,key,legacy})=>{
        window.iCUE={isPreview:false};window.uniqueId=id;window.pairingCode=key;
        const name='local.lawrence.discordvoice.v1.'+id;
        if(location.protocol==='file:' && !sessionStorage.getItem('seeded')) {
          localStorage.setItem(name,JSON.stringify(legacy));
          sessionStorage.setItem('seeded','1');
        }
      },{id:'edge-'+i,key,legacy});
      await page.route(url,route=>route.fulfill({contentType:'text/html',body}));
      const el=s=>page.frameLocator('iframe').locator(s);
      const star=(name,on)=>el('#roster [aria-label="Star '+name+'"][aria-pressed="'+on+'"]');
      await page.goto(url);
      await star(people[i].name,true).waitFor();
      return {page,el,star};
    }
    const one=await slot(0),two=await slot(1);
    await one.star('Ben',true).waitFor();
    await two.star('Ada',true).waitFor();
    await one.star('Ada',true).click();
    await two.star('Ada',false).click();
    await one.star('Ada',true).waitFor();

    await one.el('#areaOptions').click();
    await one.el('#dimVideo[aria-pressed=false]').click();
    await one.el('#close').click();
    await two.el('#mirrorCanvas.dimVideo').waitFor({state:'attached'});
    await two.el('#controls [title="Watch saved area"]').waitFor();
    await two.el('#areaOptions').click();
    await two.el('#forgetArea').click();
    await one.el('#controls [title="Watch stream"]').waitFor();
    await one.el('#settings').click();
    await one.el('#appearanceSettings').click();
    await one.el('#fullBackground').click();
    await one.el('#saveBackground').click();
    await two.el('#panel.fullBackdrop').waitFor();

    // The second page still has its original star when the first page removes it.
    // Returning must not import that stale entry a second time.
    await two.page.goto('about:blank');
    await one.star('Ben',true).click();
    await two.page.goto(url);
    await two.star('Ben',false).waitFor();
    await two.el('#panel.fullBackdrop').waitFor();
    await two.el('#mirrorCanvas.dimVideo').waitFor({state:'attached'});
    await one.page.reload();
    await one.star('Ada',true).waitFor();
    await one.star('Ben',false).waitFor();

    await one.el('#leaveVoice').click();
    for(const view of [one,two]) {
      await view.el('.feedDetails').nth(1).waitFor();
      assert.deepEqual(await view.el('.feedHeading b').allTextContents(),['North Hall','South Hall']);
      assert.equal(await view.el('#inVoice').textContent(),'1 starred');
    }
    await two.el('#feedServers').click();
    await two.el('.serverChoice[title="North"][aria-pressed=true]').click();
    await two.el('.serverActions .primary').click();
    await one.el('#serverCount:text-is("1")').waitFor();
    await one.el('.feedDetails').nth(1).waitFor({state:'hidden'});
    await one.el('.feedHeading b:text-is("South Hall")').waitFor();
    assert.deepEqual(await one.el('.feedHeading b').allTextContents(),['South Hall']);
    assert.deepEqual(errors,[]);
    console.log('PASS paired EDGE preferences across isolated pages, legacy merge, star edits, reload, dimming, saved areas, backdrop and live server selection');
  } finally {await browser.close();app.close();}
}
run(process.argv[2]).catch(err=>{console.error(err);process.exitCode=1;});
