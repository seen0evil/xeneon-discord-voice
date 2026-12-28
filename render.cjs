const {chromium} = require('playwright-core');
const path = require('path'), {pathToFileURL} = require('url');
process.chdir(__dirname);
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 try {
 const page=await b.newPage({reducedMotion:'reduce',viewport:{width:840,height:696}});
 page.setDefaultTimeout(3000);
 page.on('pageerror',e=>console.error(e));
 await page.goto(pathToFileURL(path.resolve('widget/index.html')).href);
 await page.evaluate(()=>document.fonts.ready);
 for(let [id,width,height] of [['m',840,696],['s',840,344],['l',1688,696],['xl',2536,696],['screen',2560,720],['vs',696,416],['vm',696,840],['vl',696,1688],['vxl',696,2536]]){
   await page.setViewportSize({width,height});
   await page.screenshot({path:id+'.png'});
   console.log(id,await page.evaluate(()=>[...document.querySelectorAll('#channels,#roster,.person,.channel,.action,.keyLabel,.identity,.workspace,#panel')].filter(el=>el.clientWidth+2<el.scrollWidth||el.clientHeight+2<el.scrollHeight).map(el=>[el.id||el.className,el.clientWidth,el.scrollWidth,el.clientHeight,el.scrollHeight])));
 }
 for(let [id,width,height] of [['m',840,696],['s',840,344]]){
   await page.setViewportSize({width,height});
   await page.locator('#settings').click();
   await page.screenshot({path:id+'setup.png'});
   await page.locator('#close').click();
   await page.locator('#controls button').nth(1).click();
   await page.locator('#controls button').nth(3).click();
   await page.screenshot({path:id+'watch.png'});
   await page.locator('#controls button').nth(3).click();
   await page.locator('#controls button').nth(1).click();
 }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
