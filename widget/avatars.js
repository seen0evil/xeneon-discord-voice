// Small, original pixel portraits for the offline room.
window.pixelPortrait = (() => {
  const sprites = [
    // Orange fox
    ['#ffce84','#f2803c','#ffac44','#fff7d7','#9e3e34','#432335','#f3837a',[
    '..bb........bb..','..bcb......bcb..','..bebb....bbeb..','..bedbbbbbbdeb..',
    '..bbccccccccbb..','..bccccccccccb..','.bbccddccddccbb.','.bccbbccccbbccb.',
    '.bcceecbbceeccb.','bbddeecccceededb','bbdddddeedddddbb','.bbddddffddddbb.',
    '..bbddddddddbb..','....bbddddbb....','....bccddccb....','...bbccddccbb...']],
    // Blue-haired headset
    ['#8ba3ff','#282348','#4c50b2','#8dcbfc','#ffdbbd','#e78881','#d3faff',[
    '......bbbb......','....bbccccbb....','...bcdddddccb...','..bcddcddddccb..',
    '..bccdccddcccb..','.bcccdcccdccccb.','.bccecbeccceccb.','bbceeeeeceeeecbb',
    'bdceebeeeebeecdb','bdceebeeeebeecdb','bdceffeeeeffecdb','bbbeeebbbbeeebbb',
    '..bcbeeeeeebcb..','...bcbbggbbcb...','..bbcggbbggcbb..','.bbccggbbggccbb.']],
    // Mint frog
    ['#79ded7','#143e43','#53ad79','#a0e677','#fffbd7','#ff927c','#284754',[
    '................','................','...bbb....bbb...','..bdddb..bdddb..',
    '..bedebbbbedeb..','..bebedddbebeb..','.bddddddddddddb.','.bcddddddddddcb.',
    'bddddbddddbddddb','bdffddddddddffdb','bcddddbbbbddddcb','.bceeeeeeeeeecb.',
    '..bbeeeeeeeebb..','...bcddddddcb...','..bgcceeeeccgb..','..bggggggggggb..']],
    // Lilac cat
    ['#d2abff','#423064','#8060c7','#bc97fb','#fff2ff','#fe91c8','#6a54b4',[
    '................','..bb........bb..','..bdb......bdb..','..bfdbbbbbbdfb..',
    '..bfdddcddcdfb..','.bcddddcddcddcb.','.bcddddddddddcb.','.bddddddddddddb.',
    '.bdeebdddbeeddb.','.bdeebdddbeeddb.','bccffddeeddffccb','.bcddeebeeeddcb.',
    '..bcdeeeeeedcb..','...bbccccccbb...','....bffffffb....','...bcdeeeedcb...']],
    // Lunar astronaut
    ['#ec95aa','#262243','#b2b2e6','#f8f5fd','#6759a8','#ff936c','#ffdc8a',[
    '.....bbbbbb.....','....bddddddb....','...bdddccdddb...','..bdddccccddcb..',
    '..bdcbbbbbbdcb..','.bdcbggfefebdcb.','.bdcbgfeeefbdcb.','bbdcbeeeeeebdcbb',
    'bcdcbeeeeeebdccb','bcdccbbbbbbcdccb','.bbdccccccccdbb.','...bddddddddb...',
    '....bbccccbb....','...bdcbbbbcdb...','..bddcffffcddb..','..bdccbbbbccdb..']],
    // Sleepy cloud
    ['#94b9e4','#3b355d','#a7c4ff','#ffffff','#c9e5ff','#ffa8bf','#ffcf6d',[
    '................','..........gg....','.........gg..g..','.....bbbb.gg.g..',
    '....bddddb.gg...','...bddddddb.....','...bddddddbbb...','.bbddddddddddb..',
    'bdddddddddddddb.','bddbddbddbddbdb.','bdddbbddddbbddb.','beffdddddddffeb.',
    '.bceeeeddeeeecb.','..bbbbbbbbbbbb..','................','................']]
  ];
  const built = sprites.map(spec=>{
    const colors=spec.slice(0,-1), rows=spec.at(-1), paths={};
    rows.forEach((row,y)=>Array.from(row).forEach((c,x)=>{
      if (c!=='.') paths[c]=(paths[c]||'')+'M'+x+' '+y+'h1v1h-1z';
    }));
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="'+colors[0]+'" d="M0 0h16v16H0z"/>'+
      Object.entries(paths).map(([c,d])=>'<path fill="'+colors[c.charCodeAt(0)-97]+'" d="'+d+'"/>').join('')+'</svg>';
  });
  return i=>built[i%built.length];
})();
