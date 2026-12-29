// iCUE supplies the local image. Only the layout, dimming and normalized
// crop coordinates belong in widget storage. Never send artwork to the bridge.
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const crop=window.voiceCrop;
  const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));

  function selectedPath(path) {
    if(typeof path!=='string' || !path || /[\x00-\x1f]/.test(path)) return '';
    if(/^assets\/[\w.-]+\.(?:png|jpe?g)$/i.test(path)) return path;
    // Support both Windows paths and the file URLs produced by media-selector.
    // Do not resolve network shares, web addresses or arbitrary relative URLs.
    try {
      if(/^[a-z]:[\\/]/i.test(path)) {
        path='file:///'+path.replaceAll('\\','/').split('/').map((s,i)=>i?encodeURIComponent(s):s).join('/');
      }
      const u=new URL(path);
      if(u.protocol!=='file:' || u.host || !/^\/[a-z]:\//i.test(u.pathname) ||
         !/\.(?:png|jpe?g)$/i.test(u.pathname))return '';
      return u.href;
    } catch {return '';}
  }
  function imageTag(path) {
    // Distinguish selections without copying personal paths into localStorage.
    let n=0;
    for(let i=0;i<path.length;i++)n=(Math.imul(31,n)+path.charCodeAt(i))|0;
    return 'local-'+(n>>>0).toString(36);
  }
  function validView(view) {
    if(!view || ![view.x,view.y,view.z].every(Number.isFinite))return null;
    return {x:clamp(view.x,0,1),y:clamp(view.y,0,1),z:clamp(view.z,1,100)};
  }
  function settings(data,tag) {
    const match=data?.image===tag;
    return {
      image:tag,full:data?.full===true,
      dim:Number.isInteger(data?.dim)?clamp(data.dim,0,80):0,
      panelView:match?validView(data.panelView):null,
      fullView:match?validView(data.fullView):null
    };
  }

  window.createAppearance=({read,save,close,notify})=>{
    const panel=$('panel'),banner=panel.querySelector('.banner'),art=$('backgroundArt');
    const stock=art.getAttribute('src');
    const builtin={src:stock,tag:'original'};
    let scope,selection,nativeImage,chosen=builtin,applied=settings(null,builtin.tag);
    let editor=null,revision=0,failed=false,invalidPath=false,refreshPending=false;
    const target=s=>s.full?panel:banner;
    const viewKey=s=>s.full?'fullView':'panelView';
    const current=()=>editor?.state||applied;
    function release(image) {
      if(image.temporary)URL.revokeObjectURL(image.src);
    }
    function showImage(el,src) {
      if(el.getAttribute('src')!==src)el.src=src;
    }
    // Position the original image center inside the rotated selection. CSS
    // does the rotation without re-encoding the file or reading its pixels.
    function position(el,source,frame,dim) {
      Object.assign(el.style,{
        width:100*source.xScale/frame.w+'%', height:100*source.yScale/frame.h+'%',
        left:100*(.5-frame.x)/frame.w+'%', top:100*(.5-frame.y)/frame.h+'%',
        transform:'translate(-50%,-50%) rotate('+source.angle+'deg)',
        opacity:String(1-dim/100)
      });
    }
    function paint() {
      const s=current(),image=editor?.image||chosen,area=target(s);
      panel.classList.toggle('fullBackdrop',s.full);
      if(art.parentElement!==area)area.prepend(art);
      showImage(art,image.src);
      if(!art.complete || !art.naturalWidth)return;
      const source=crop.oriented(art.naturalWidth,art.naturalHeight,image.transform);
      const {width:iw,height:ih}=source;
      const bounds=area.getBoundingClientRect();
      const native=crop.mediaView(source,image.transform,bounds.width,bounds.height);
      const view=s[viewKey(s)]||native;
      const limit=Math.max(5,Math.ceil(native?.z||1),Math.ceil(view?.z||1));
      const frame=crop.frame(iw,ih,bounds.width,bounds.height,view,limit);
      if(!frame)return;
      // Retain the original artwork's responsive focal point until adjusted.
      if(!view && image===builtin && !s.full) {
        const style=getComputedStyle(banner);
        frame.x=(1-frame.w)*parseFloat(style.backgroundPositionX)/100;
        frame.y=(1-frame.h)*parseFloat(style.backgroundPositionY)/100;
      }
      position(art,source,frame,s.dim);
      if(!editor)return;
      editor.frame=frame;
      editor.limit=limit;
      const well=$('photoWell'),fit=Math.min(well.clientWidth/iw,well.clientHeight/ih);
      const photo=$('cropPhoto'),box=$('cropBox'),preview=$('cropPreview');
      photo.style.width=iw*fit+'px';photo.style.height=ih*fit+'px';
      showImage($('cropSource'),image.src);
      position($('cropSource'),source,{x:0,y:0,w:1,h:1},0);
      showImage(preview.firstElementChild,image.src);
      preview.style.setProperty('--crop-aspect',String(bounds.width/bounds.height));
      position(preview.firstElementChild,source,frame,s.dim);
      Object.assign(box.style,{left:100*frame.x+'%',top:100*frame.y+'%',width:100*frame.w+'%',height:100*frame.h+'%'});
      box.classList.toggle('thin',Math.min(iw*frame.w,ih*frame.h)*fit<26);
      $('cropSize').textContent=Math.max(1,Math.round(iw*frame.w))+' × '+Math.max(1,Math.round(ih*frame.h))+' px';
      $('panelBackground').setAttribute('aria-pressed',String(!s.full));
      $('fullBackground').setAttribute('aria-pressed',String(s.full));
      $('backgroundZoom').max=100*limit;
      $('backgroundZoom').value=Math.round(100*(view?.z||1));
      $('zoomValue').textContent=(view?.z||1).toFixed(2)+'×';
      $('backgroundDim').value=s.dim;
      $('dimValue').textContent=s.dim+'%';
      $('originalBackground').hidden=image===builtin && (!selection || failed);
      $('originalBackground').textContent=image===builtin?'Use iCUE image':'Use original landscape';
    }
    art.addEventListener('load',paint);
    art.addEventListener('error',()=>{
      // A selected file may have moved since the widget last opened. An
      // interrupted request for an older selection must not clear its replacement.
      if(!art.complete || art.naturalWidth || art.getAttribute('src')!==selection)return;
      failed=true;
      chosen=builtin;
      applied=settings(applied,builtin.tag);
      if(editor) {
        editor.image=builtin;
        Object.assign(editor.state,settings(editor.state,builtin.tag));
        $('backgroundHint').textContent='Image unavailable. Choose another PNG or JPEG in iCUE.';
      } else notify('Image unavailable. Select a PNG or JPEG in iCUE.');
      paint();
    });
    const sizes=new ResizeObserver(paint);
    sizes.observe(panel);sizes.observe(banner);

    function cancel() {
      if(!editor)return;
      const old=editor;
      editor=null;
      ++revision;
      sizes.unobserve($('photoWell'));
      old.detach();
      $('appearanceEditor').remove();
      if(old.image!==chosen)release(old.image);
      if(refreshPending) refresh();
      else paint();
    }
    function sync(id,media) {
      const src=selectedPath(media?.pathToAsset);
      const invalid=!!media?.pathToAsset&&!src;
      // Same-file pan, zoom and rotation arrive through onDataUpdated too.
      // A saved manual frame is relative to that exact source orientation.
      const transform=src?crop.mediaTransform(media):null;
      const tag=src?imageTag(src+(transform?JSON.stringify(transform):'')):null;
      if(id===scope && selection===src && nativeImage?.tag===tag && invalidPath===invalid)return;
      if(editor)close();
      scope=id;selection=src;
      nativeImage={src,tag,transform};
      failed=invalidPath=invalid;
      release(chosen);
      refresh();
    }
    function refresh() {
      // A change on another page must not discard an unfinished crop here.
      refreshPending=!!editor;
      if(editor || !nativeImage) return;
      const saved=read().appearance;
      // Set the selection before decoding, so opening or cancelling the
      // editor during a load keeps the image and its saved crop together.
      chosen=selection && !failed && saved?.originalFor!==nativeImage.tag?nativeImage:builtin;
      applied=settings(saved,chosen.tag);
      paint();
    }
    function open(body) {
      body.append($('appearanceTemplate').content.cloneNode(true));
      const state={...applied};
      const file=$('backgroundFile'),hint=$('backgroundHint'),apply=$('saveBackground');
      const standalone=typeof iCUE==='undefined' && typeof iCUE_initialized==='undefined';
      file.hidden=!standalone;
      hint.textContent=standalone?'For this preview only.':
        failed?'Image unavailable. Choose another PNG or JPEG in iCUE.':
        selection?'Image selected in iCUE.':'Choose an image in iCUE under Appearance.';
      hint.hidden=!!chosen.temporary;
      const edit=editor={image:chosen,state,frame:null};
      const setView=view=>{
        state[viewKey(state)]=view;
        paint();
      };
      edit.detach=crop.bind($('cropPhoto'),$('cropBox'),()=>edit.frame,setView,()=>edit.limit);
      sizes.observe($('photoWell'));
      $('panelBackground').onclick=()=>{state.full=false;paint();};
      $('fullBackground').onclick=()=>{state.full=true;paint();};
      $('fitBackground').onclick=()=>setView(null);
      $('backgroundZoom').oninput=e=>{
        const f=edit.frame;
        if(f)setView({x:f.x+f.w/2,y:f.y+f.h/2,z:e.target.valueAsNumber/100});
      };
      $('backgroundDim').oninput=e=>{state.dim=e.target.valueAsNumber;paint();};
      function select(image) {
        if(edit.image!==chosen)release(edit.image);
        edit.image=image;
        const frames=settings(image.temporary?null:applied,image.tag);
        state.image=image.tag;
        state.panelView=frames.panelView;state.fullView=frames.fullView;
        edit.frame=null;
        paint();
      }
      $('originalBackground').onclick=()=>{
        ++revision;file.value='';
        apply.disabled=false;
        hint.hidden=false;
        if(standalone)hint.textContent='For this preview only.';
        select(edit.image===builtin && selection?nativeImage:builtin);
      };
      file.onchange=async()=>{
        const f=file.files[0];
        if(!standalone||!f)return;
        const ticket=++revision;
        apply.disabled=true;
        let src='';
        try {
          if(!['image/png','image/jpeg'].includes(f.type)||f.size>20*1024*1024)throw Error();
          src=URL.createObjectURL(f);
          const img=new Image();img.src=src;
          await img.decode();
          if(ticket!==revision || edit!==editor){URL.revokeObjectURL(src);return;}
          select({src,tag:'preview',temporary:true});
          hint.hidden=true;
        } catch {
          if(src)URL.revokeObjectURL(src);
          if(ticket===revision){file.value='';hint.hidden=false;hint.textContent='Choose a PNG or JPEG up to 20 MB.';}
        } finally {
          if(ticket===revision)apply.disabled=false;
        }
      };
      $('cancelBackground').onclick=close;
      apply.onclick=()=>{
        if(editor!==edit)return;
        if(chosen!==edit.image)release(chosen);
        chosen=edit.image;
        applied=state;
        const data=chosen.temporary?settings(state,builtin.tag):{...state};
        if(chosen===builtin && selection)data.originalFor=nativeImage.tag;
        save({appearance:data});
        close();
      };
      paint();
    }
    return {sync,refresh,open,cancel};
  };
})();
