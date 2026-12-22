const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const zlib=require('node:zlib'),{execFileSync}=require('node:child_process');
const sharp=require('sharp');
process.chdir(__dirname);
const src='assets/';
const output='out/';
const read=f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');
const data=(file,type)=>'data:'+type+';base64,'+fs.readFileSync(file).toString('base64');
const web=f=>read('web/'+f);
const write=(file,contents)=>fs.writeFileSync(file,contents);
const test=process.argv.includes('--test');
fs.mkdirSync('out',{recursive:true});
const embed=s=>JSON.stringify(s).replaceAll('<','\\u003c');

function fonts(){
  const rules=read(src+'fonts/fonts.css').match(/@font-face\s*{[^}]+}/g);
  let result=rules.filter(r=>!r.includes('Marcellus') && !(/normal-var/.test(r)&&!/weight: 400/.test(r))).map(r=>r.includes('normal-var')?r.replace('weight: 400','weight: 300 700'):r).join('\n');
  for(const subset of ['cyrillic','latin']) result+="\n@font-face {font-family:Cormorant;font-weight:600;src:url('cormorant-garamond-600-normal-"+subset+".woff2');unicode-range:"+(subset==='cyrillic'?'U+0400-052F':'U+0000-00FF')+"}";
  return result.replace(/url\('(.+?\.woff2)'\)/g,(_,name)=>'url('+data(src+'fonts/'+name,'font/woff2')+')');
}
const css=fonts()+read(src+'css/drevo.css')+web('studio.css').replace('@@SPROUT@@',data('sprout.svg','image/svg+xml'));
function build(viewer) {
  let html=web('base.html'),isView=!viewer;
  html=html.replace('/*STYLE*/',()=>css.replace('@@OAK@@',isView?'data:,':data(src+'art/album.webp','image/webp')));
  if(!isView) html=html.replace('<!--HOME-->',()=>web('home.html')).replace('class="app" id="app"','class="app" id="app" hidden');
  let scripts=[read(src+'js/util.js'),web('model.js'),read(src+'js/layout.js'),web('scene.js'),web('render.js')];
  let ui=web('ui.js');
  if(isView) {
    scripts.push("Drevo.readonly=true; {const snap=JSON.parse(document.getElementById('payload').textContent);Drevo.preferences=snap.settings; Drevo.store={init(){},undo:[],title:snap.meta.title,data(){return Drevo.model.build(snap.P,snap.UNIONS);}};}");
    // Viewer has no persistence or editor widgets.
    ui=ui.slice(0,ui.indexOf('  function deletePerson('))+ui.slice(ui.indexOf('  /* ——— Карточка брака'));
    ui=ui.slice(0,ui.indexOf('  /* ——— Форма'))+ui.slice(ui.indexOf('  NS.ui = {')).replace('    startAdd: startAdd,','');
  } else scripts.push('Drevo.viewer='+embed(viewer)+';',web('store.js'),web('forms.js'),web('library.js'));
  scripts.push(ui,web('app.js'));
  if(test&&!isView) scripts.push(read('tests/native.js'));
  for(const code of scripts) new vm.Script(code);
  const inline=scripts.map(code=>'<script>\n'+code+'\n</script>').join('\n');
  return html.replace('<!--CODE-->',()=>(isView?'<script type="application/json" id="payload">@@SNAPSHOT@@</script>':'')+inline);
}
// Optional import from an existing, trusted local copy of the original project.
function family(folder) {
  const d={};vm.runInNewContext(read(path.join(folder,'js/data.js')),d);
  for(const p of Object.values(d.P)) if(p.img) {
    if(!/^photos\/[^/\\]+\.(png|jpe?g)$/i.test(p.img)) throw new Error('Проверьте путь к фото');
    p.img=data(path.join(folder,p.img),p.img.endsWith('.png')?'image/png':'image/jpeg');
  }
  const title='Семейное древо';
  const file=output+title+'.drevo.json';
  if(!fs.existsSync(file)) write(file,JSON.stringify({meta:{title,version:1},...d}));
  console.log('Local family file:',Object.keys(d.P).length,'records,',Object.values(d.P).filter(p=>p.img).length,'portraits');
}
async function compile(){
  const html=build(build(null));
  write('out/'+(test?'test':'editor')+'.html',html);
  const page=test?'out/test-page.gz':'out/page.gz';
  write(page,zlib.gzipSync(html,{level:9}));
  const icon=read('sprout.svg').replace('viewBox','width="256" height="256" viewBox').replace('<g ','<rect width="64" height="64" rx="14" fill="#faf6e9"/><g ');
  const png=await sharp(Buffer.from(icon)).png().toBuffer(), header=Buffer.alloc(22);
  header[2]=1;header[4]=1;header[10]=1;header[12]=32;
  header.writeUInt32LE(png.length,14);header[18]=22;
  write('out/app.ico',Buffer.concat([header,png]));
  const compiler=path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  const args=['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32icon:out/app.ico','/win32manifest:app.manifest',
    '/out:'+(test?'out/test.exe':output+'Семейное древо.exe'),
    '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/resource:'+page+',app',
    '/resource:sdk/wv/runtimes/win-x64/native/WebView2Loader.dll,loader',
    '/resource:sdk/wv/LICENSE.txt,WebView2.LICENSE','/resource:sdk/wv/NOTICE.txt,WebView2.NOTICE'];
  if(test) args.push('/define:TEST');
  for(const name of ['Core','WinForms']){
    const lib='Microsoft.Web.WebView2.'+name, file='sdk/wv/lib/net462/'+lib+'.dll';
    args.push('/r:'+file,'/resource:'+file+','+lib);
  }
  execFileSync(compiler,[...args,'Program.cs'],{stdio:'inherit'});
  if(!test && process.argv.includes('--family')) family(process.argv[process.argv.indexOf('--family')+1] || '../family-tree');
  if(test) await require('./tests/fixture.cjs').writeFixture();
  console.log('Built',test?'test':'editor',html.length);
}
compile().catch(err=>{console.error(err);process.exitCode=1;});
