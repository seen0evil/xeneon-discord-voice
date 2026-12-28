'use strict';
// Opt-in native benchmark. The bridge and paired preview come from the browser suite.
const assert = require('node:assert/strict');
const path = require('node:path');
const {spawn} = require('node:child_process');
const run = require('../tests/integration/stream.cjs');

function openFixture() {
  const dir = path.resolve(__dirname, '../dist/benchmarks');
  const source = spawn(path.join(dir, 'FpsFixture.exe'), ['--synthetic-pipe'],
    {cwd:dir,windowsHide:true,stdio:['pipe','pipe','ignore'],shell:false});
  source.once('exit', code => console.log('Fixture exit', code));
  return source;
}

async function measure({p, el, errors, getSource, getHeldFrames}) {
  // The test child captures its own synthetic panel. Count unique decoded
  // sequence IDs in the actual widget canvas, after a brief warm-up.
  await el('#mirrorCanvas').evaluate(canvas=>{
    const ctx=canvas.getContext('2d',{alpha:false}),paint=ctx.drawImage.bind(ctx);
    const data=window.measurement={times:[],ids:[],gray:[]};
    ctx.drawImage=(...args)=>{
      paint(...args);
      if(canvas.width!==928 || canvas.height!==508)return;
      const now=performance.now();
      const line=ctx.getImageData(40,352,354,1).data;
      let id=0;
      for(let i=0;i<12;i++)if(line[i*32*4]<100)id|=1<<i;
      if(!data.gray.length) data.gray=Array.from({length:15},(_,i)=>ctx.getImageData(44+i*56,44,1,1).data[0]);
      if(!data.start)data.start=now;
      if(now-data.start>400 && now-data.start<4200){data.times.push(now);data.ids.push(id);}
    };
  });
  await el('#controls button').nth(3).click();
  await el('#mirrorPlayer[data-method=quick][data-state=live]').waitFor({timeout:10000});
  await p.waitForTimeout(4300);
  const {times,ids,gray}=await el('#mirrorCanvas').evaluate(()=>window.measurement);
  const fps=1000*(new Set(ids).size-1)/(times.at(-1)-times[0]);
  console.log('Native through loopback to widget canvas:',new Set(ids).size,'distinct /',times.length,'paints,',fps.toFixed(2),'fresh FPS. Gray ramp:',gray.join(','));
  assert.ok(fps>18 && fps<=31 && times.length>=70);
  assert.ok([0,16,64,128,192,216,224,232,240,244,248,250,252,254,255].every((v,i)=>Math.abs(gray[i]-v)<=3));
  assert.ok(getHeldFrames()>60);
  assert.deepEqual(errors,[]);
  await el('#mirrorPlayer').waitFor({state:'hidden',timeout:6000});
  assert.equal(getSource().exitCode,0);
}

run(process.argv[2], {openFixture, measure}).catch(err => {
  console.error(err);
  process.exitCode = 1;
});
