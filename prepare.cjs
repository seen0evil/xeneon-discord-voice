const fs = require('fs');
const {readFileSync:read, writeFileSync:write, copyFileSync:copy} = fs;
process.chdir(__dirname);
const dest = 'widget/assets/';
const fonts = ['inter', 'plus-jakarta-sans'];
const icons = ['settings','x','volume-2','users','mic','mic-off','headphones','headphone-off','screen-share','screen-share-off','monitor-play','monitor','refresh-cw','chevron-right','external-link','arrow-left','check','radio','audio-lines','eye','circle-help','triangle-alert','square-arrow-out-up-right','play','pause','maximize-2','arrow-up-right','moon','info','tv-minimal-play','clapperboard','waves'];
const svg = {'send-behind':'<rect x="2" y="3" width="14" height="12" rx="2" /><path d="M19 9h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-1M6 6.5h6" />'};
for (const name of icons) {
  const p = 'node_modules/lucide-static/icons/'+name+'.svg';
  if (!fs.existsSync(p)) { console.log('Missing',name); continue; }
  svg[name] = read(p,'utf8').match(/<svg[^>]*>([\s\S]*?)<\/svg>/)[1].trim().replace(/\s+/g,' ');
}
svg.discord = read('node_modules/simple-icons/icons/discord.svg','utf8').match(/<path[^>]*>/)[0];
write('widget/icons.js','// Lucide (ISC) and the Discord mark from Simple Icons. See assets/licenses.txt.\nwindow.voiceSymbols = '+JSON.stringify(svg,null,1)+';\n');
const txt = ['Lucide and Simple Icons',...['lucide-static/LICENSE','simple-icons/LICENSE.md'].map(p=>read('node_modules/'+p,'utf8'))];
for (const name of fonts) {
  const base = 'node_modules/@fontsource-variable/'+name;
  copy(base+'/files/'+name+'-latin-wght-normal.woff2',dest+name+'.woff2');
  txt.push(name,read(base+'/LICENSE','utf8'));
}
write(dest+'licenses.txt',txt.join('\n\n'));
write(dest+'icon.svg','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect fill="#5755da" width="96" height="96" rx="22"/><g transform="translate(15 15) scale(2.75)" fill="white">'+svg.discord+'</g></svg>');
