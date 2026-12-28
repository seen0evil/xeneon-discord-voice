const fs=require('node:fs');
process.chdir(__dirname);
const read=p=>fs.readFileSync('widget/'+p,'utf8');
function encoded(path) {
  const type=path.endsWith('.woff2')?'font/woff2':'image/png';
  return 'data:'+type+';base64,'+fs.readFileSync('widget/'+path).toString('base64');
}
const css=read('voice.css').replaceAll('url("assets/dusk.png")','none').replaceAll('url("assets/race.png")','none')
  .replace(/url\("(assets\/[^"]+\.woff2)"\)/g,(_,f)=>'url("'+encoded(f)+'")')+
  '\n#roster .watching,#streamList .watching,.streamCard.sampleVideo{background:linear-gradient(to top,#09091cf5 0%,transparent 41%),linear-gradient(#0f0f241c,#0f0f241c),url("'+encoded('assets/race.png')+'") center/cover}\n';
const inner=read('index.html').replace(/<link rel="icon".*?\/>/,'')
  .replace('src="assets/dusk.png"',()=>'src="'+encoded('assets/dusk.png')+'"')
  .replace(/<link rel="stylesheet".*?\/>/,()=>'<style>'+css+'</style>')
  .replace(/<script src="(.*?\.js)"><\/script>/g,(_,f)=>'<script>'+read(f)+'</script>')
  .replace('<title>tr(\'Discord Voice\')</title>','<title>Discord Voice</title>');
const shell=fs.readFileSync('shell.html','utf8')
  .replace('/*CONTENT*/',()=>JSON.stringify(inner).replace(/</g,'\\u003c'))
  .replace('/*LICENSES*/',()=>read('assets/licenses.txt').replace(/-->/g,'-- >'));
const output=process.argv[2]||'dist/Discord-Voice-Preview.html';
fs.mkdirSync(require('node:path').dirname(output),{recursive:true});
fs.writeFileSync(output,shell);
