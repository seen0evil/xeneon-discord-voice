const { test } = require('node:test');
const assert = require('node:assert/strict');
const { frame, bind, mediaTransform, oriented, mediaView } = require('../../widget/crop.js');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' should equal ' + b);

test('the iCUE crop follows the image center, including a half turn and a narrower panel', () => {
  const transform=mediaTransform({baseWidth:400,baseHeight:100,scale:1,positionX:-100,positionY:-50,angle:180});
  const source=oriented(800,400,transform);
  const view=mediaView(source,transform,2400,600);
  near(view.x,.375);near(view.y,.25);near(view.z,2);
  const full=frame(source.width,source.height,2400,600,view);
  near(full.x,.125);near(full.y,.125);near(full.w,.5);near(full.h,.25);
  const panel=mediaView(source,transform,600,600);
  near(panel.x,view.x);near(panel.y,view.y);near(panel.z,4);
});

test('native rotation swaps the crop axes and keeps off-center selections at different scales', () => {
  const media={baseWidth:400,baseHeight:200,scale:2,positionX:-600,positionY:-240,angle:-90};
  const t=mediaTransform(media),image=oriented(800,400,t);
  near(image.width,400);near(image.height,800);
  assert.equal(image.angle,270);
  const view=mediaView(image,t,800,400);
  near(view.x,.5);near(view.y,.4625);near(view.z,2);
  assert.deepEqual(view,mediaView(image,t,400,200));
  assert.equal(mediaTransform({scale:1}),null);
  assert.equal(mediaView(image,mediaTransform({angle:90}),800,400),null);
});

test('a centered crop covers its destination and always stays inside the original', () => {
  assert.deepEqual(frame(400, 200, 100, 100), { x:.25, y:0, w:.5, h:1 });
  for (const [iw, ih] of [[4000, 500], [60, 2000], [200, 200], [24, 12]]) {
    for (const [tw, th] of [[710.08, 696], [2536, 696], [840, 99.76], [696, 2536]]) {
      for (const z of [.25, 1, 2.7, 5, 10]) {
        const { x, y, w, h } = frame(iw, ih, tw, th, { x:-2, y:4, z });
        assert.equal(x, 0);
        near(y + h, 1);
        assert.ok(w > 0 && w <= 1 && h > 0 && h <= 1);
        near((w * iw) / (h * ih), tw / th);
        near(Math.max(w, h), 1 / Math.max(1, Math.min(5, z)));
      }
    }
  }
});

test('hidden targets wait for layout and invalid settings use defaults', () => {
  assert.equal(frame(400, 200, 0, 100), null);
  assert.equal(frame(NaN, 200, 100, 100), null);
  assert.deepEqual(frame(200, 400, 100, 100, { x:'bad', y:NaN, z:Infinity }), frame(200, 400, 100, 100));
});

// 400 by 200 source, offset from the surrounding editor, with a square target.
function editor() {
  const button = new EventTarget(), screen = new EventTarget();
  let view = { x:.5, y:.5, z:2 }, captured;
  function current() { return frame(400, 200, 100, 100, view); }
  button.getBoundingClientRect = () => ({ left:50, top:10, width:400, height:200 });
  button.ownerDocument = { defaultView:screen };
  button.setPointerCapture = id => { captured = id; };
  button.hasPointerCapture = id => captured === id;
  button.releasePointerCapture = () => { captured = null; };
  const box = { getBoundingClientRect() {
    const { x, y, w, h } = current(), left = 50 + 400*x, top = 10 + 200*y;
    return { left, top, width:400*w, height:200*h, right:left + 400*w, bottom:top + 200*h };
  }};
  const dispose = bind(button, box, current, v => { view = v; });
  const send = (type, props) => button.dispatchEvent(Object.assign(new Event(type, { cancelable:true }), props));
  const pointer = (type, clientX, clientY, pointerId=1) => send('pointer' + type,
    { clientX, clientY, pointerId, isPrimary:true, button:0, pointerType:'touch' });
  return { pointer, send, dispose, current, screen, view:() => view, captured:() => captured };
}

test('moving is bounded, lost contact rolls back and disposing releases capture', () => {
  const e = editor(), initial = e.current();
  e.pointer('down', 250, 110);
  e.pointer('move', 70, 30, 2);
  assert.deepEqual(e.current(), initial);
  e.pointer('move', 900, -30);
  assert.deepEqual(e.current(), { x:.75, y:0, w:.25, h:.5 });
  e.pointer('cancel');
  assert.deepEqual(e.current(), initial);
  e.pointer('down', 250, 110);
  e.pointer('move', 230, 95);
  e.screen.dispatchEvent(new Event('blur'));
  assert.deepEqual(e.current(), initial);
  e.pointer('down', 250, 110);
  e.pointer('move', 300, 115);
  e.send('lostpointercapture', { pointerId:1 });
  assert.deepEqual(e.current(), initial);
  e.pointer('down', 250, 110);
  e.dispose();
  assert.equal(e.captured(), null);
  e.pointer('down', 60, 20);
  assert.deepEqual(e.current(), initial);
});

test('each corner resizes about the opposite corner without changing the aspect ratio', () => {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const e = editor();
    e.pointer('down', 250 + sx*45, 110 + sy*45);
    e.pointer('move', 250 + sx*20, 110 + sy*20);
    e.pointer('up');
    const r = e.current();
    near(400*r.w, 75);
    near(200*r.h, 75);
    near(400*r.x + (sx < 0 ? 75 : 0), 200 - sx*50);
    near(200*r.y + (sy < 0 ? 75 : 0), 100 - sy*50);
    e.dispose();
  }
});

test('outside taps recenter, drags select an area, and keyboard controls nudge and zoom', () => {
  const e = editor();
  e.pointer('down', 100, 60);
  e.pointer('up');
  assert.deepEqual(e.current(), { x:0, y:0, w:.25, h:.5 });
  e.pointer('down', 250, 110);
  e.pointer('move', 330, 170);
  e.pointer('up');
  const crop = e.current();
  near(crop.x, .5); near(crop.y, .5);
  near(crop.w, .2); near(crop.h, .4);
  assert.equal(e.send('keydown', { key:'ArrowLeft', shiftKey:true }), false);
  near(e.view().x, .5);
  e.send('keydown', { key:'ArrowUp' });
  near(e.view().y, .69);
  e.send('keydown', { key:'+' });
  near(e.view().z, 2.6);
  e.send('keydown', { key:'-' });
  near(e.view().z, 2.5);
  assert.equal(e.send('keydown', { key:'Escape' }), true);
  e.dispose();
});
