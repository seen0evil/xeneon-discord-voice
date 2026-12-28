// Crops use fractions of the original image, independent of the editor's size.
(() => {
  'use strict';
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
  const maxZoom = 5;

  function frame(iw, ih, tw, th, view, limit = maxZoom) {
    if (![iw, ih, tw, th].every(n => Number.isFinite(n) && n > 0)) return null;
    const ratio = (tw / th) / (iw / ih);
    const z = clamp(finite(view?.z, 1), 1, limit);
    const w = Math.min(1, ratio) / z, h = Math.min(1, 1 / ratio) / z;
    const x = clamp(finite(view?.x, .5) - w / 2, 0, 1 - w);
    const y = clamp(finite(view?.y, .5) - h / 2, 0, 1 - h);
    return { x, y, w, h };
  }

  // iCUE positions the unrotated image's top-left corner in a reference
  // rectangle, then rotates about its center. Keep the editor in the rotated
  // coordinate system so dragging right always means right on the display.
  function mediaTransform(media) {
    const value = key => finite(media?.[key], 0);
    const angle = ((value('angle') % 360) + 360) % 360;
    const width = value('baseWidth'), height = value('baseHeight'), scale = value('scale');
    if (!(width > 0 && height > 0 && scale > 0)) return angle ? {angle} : null;
    return {angle, width, height, scale, left:value('positionX'), top:value('positionY')};
  }
  function oriented(iw, ih, transform) {
    const angle = transform?.angle || 0;
    const rad = angle * Math.PI / 180;
    const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
    const width = iw * cos + ih * sin, height = ih * cos + iw * sin;
    return {width, height, angle, xScale:iw/width, yScale:ih/height};
  }
  function mediaView(image, transform, tw, th) {
    if (!transform?.scale || !(tw > 0 && th > 0)) return null;
    const {width, height, scale, left, top} = transform;
    const w = image.width * scale, h = image.height * scale;
    // Full backdrop matches the iCUE rectangle. A differently shaped panel
    // takes the central portion of that rectangle, without stretching it.
    const fit = Math.max(tw / width, th / height);
    return {
      x: .5 + (width / 2 - left - w * image.xScale / 2) / w,
      y: .5 + (height / 2 - top - h * image.yScale / 2) / h,
      z: clamp(fit / Math.max(tw / w, th / h), 1, 100)
    };
  }

  // At 1x the largest possible crop spans one entire image dimension.
  function selection(rect) {
    const { x, y, w, h } = rect;
    const z = 1 / Math.max(w, h);
    return { x: x + w / 2, y: y + h / 2, z, baseW: w * z, baseH: h * z };
  }

  function bind(button, box, getFrame, onChange, zoomLimit = () => maxZoom) {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let drag = null;

    function place(view, x, y, z) {
      z = clamp(z, 1, zoomLimit());
      const hw = view.baseW / (2 * z), hh = view.baseH / (2 * z);
      onChange({ x: clamp(x, hw, 1 - hw), y: clamp(y, hh, 1 - hh), z });
    }
    function finish(cancel) {
      if (!drag) return;
      const { id, view } = drag;
      drag = null;
      if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
      if (cancel) place(view, view.x, view.y, view.z);
    }
    function start(e) {
      if (drag || !e.isPrimary || e.button !== 0) return;
      const crop = getFrame(), image = button.getBoundingClientRect();
      if (!crop || !image.width || !image.height) return;
      const bounds = box.getBoundingClientRect();
      const x = (e.clientX - image.left) / image.width, y = (e.clientY - image.top) / image.height;
      const view = selection(crop);
      const sx = x < view.x ? -1 : 1, sy = y < view.y ? -1 : 1;
      const radius = e.pointerType === 'touch' ? 23 : 14;
      // Reserve the middle for moving, even on a very thin panoramic crop.
      const resize = Math.abs(e.clientX - (sx < 0 ? bounds.left : bounds.right)) <= Math.min(radius, bounds.width / 3) &&
                     Math.abs(e.clientY - (sy < 0 ? bounds.top : bounds.bottom)) <= Math.min(radius, bounds.height / 3);
      const inside = Math.abs(x - view.x) <= crop.w / 2 && Math.abs(y - view.y) <= crop.h / 2;
      try { button.setPointerCapture(e.pointerId); } catch { return; }
      e.stopPropagation();
      drag = { id: e.pointerId, image, view, x, y, sx, sy, resize, inside };
      if (!resize && !inside) place(view, x, y, view.z);
    }
    function move(e) {
      if (drag?.id !== e.pointerId) return;
      e.stopPropagation();
      const { image, view, x, y, resize, inside } = drag;
      const dx = (e.clientX - image.left) / image.width - x;
      const dy = (e.clientY - image.top) / image.height - y;
      if (!resize && inside) return place(view, view.x + dx, view.y + dy, view.z);
      const px = dx * image.width, py = dy * image.height;
      if (!resize && Math.hypot(px, py) < 6) return;
      const sx = resize ? drag.sx : Math.sign(dx) || 1, sy = resize ? drag.sy : Math.sign(dy) || 1;
      const { baseW, baseH } = view;
      // Keep the opposite corner anchored. Project the drag onto the diagonal
      // in display pixels so tall and wide images resize at the same speed.
      const ax = resize ? view.x - sx * baseW / (2 * view.z) : x;
      const ay = resize ? view.y - sy * baseH / (2 * view.z) : y;
      const w = baseW * image.width, h = baseH * image.height;
      const requested = resize ? 1 / view.z + (sx * px * w + sy * py * h) / (w * w + h * h)
                               : Math.max(Math.abs(dx) / baseW, Math.abs(dy) / baseH);
      const limit = Math.min(1, (sx > 0 ? 1 - ax : ax) / baseW, (sy > 0 ? 1 - ay : ay) / baseH);
      const size = clamp(requested, 1 / zoomLimit(), limit);
      place(view, ax + sx * size * baseW / 2, ay + sy * size * baseH / 2, 1 / size);
    }
    function key(e) {
      if (drag || e.ctrlKey || e.metaKey || e.altKey) return;
      const crop = getFrame();
      if (!crop) return;
      const view = selection(crop), step = e.shiftKey ? .1 : .01;
      let { x, y, z } = view;
      switch (e.key) {
        case 'ArrowLeft': x -= step; break;
        case 'ArrowRight': x += step; break;
        case 'ArrowUp': y -= step; break;
        case 'ArrowDown': y += step; break;
        case '+': case '=': z += .1; break;
        case '-': z -= .1; break;
        default: return;
      }
      e.preventDefault();
      e.stopPropagation();
      place(view, x, y, z);
    }
    button.addEventListener('pointerdown', start, options);
    button.addEventListener('pointermove', move, options);
    button.addEventListener('keydown', key, options);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, e => {
        // The original child can lose implicit capture when the button takes it.
        if (drag?.id !== e.pointerId || (type === 'lostpointercapture' && e.target !== button)) return;
        e.stopPropagation();
        finish(type !== 'pointerup');
      }, options);
    }
    button.ownerDocument.defaultView.addEventListener('blur', () => finish(true), options);
    return () => { listeners.abort(); finish(false); };
  }

  const api = Object.freeze({ frame, bind, mediaTransform, oriented, mediaView });
  if (typeof window !== 'undefined') window.voiceCrop = api;
  else module.exports = api;
})();
