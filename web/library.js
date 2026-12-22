(() => {
  const D=window.Drevo, S=D.store, esc=D.util.escapeHtml;
  const $=s=>document.querySelector(s);
  const bridge=window.chrome?.webview;
  const pending=new Map();
  let current, dirty=false, writing=null, db, serial=0;
  let exportBusy=false;
  async function closeWindow() {
    if(exportBusy) return;
    if(D.ui.hasChanges() && !confirm('Закрыть приложение без сохранения изменений в открытой карточке?')) return;
    if(writing) await writing;
    if(dirty && !confirm('Древо не сохранено на диске. Выйти и потерять последние изменения?')) return;
    call('exit');
  }
  if(bridge) bridge.addEventListener('message',e=>{
    if(e.data==='close'){closeWindow();return;}
    const str=e.data,i=str.indexOf('\n'),j=str.indexOf('\n',i+1),id=str.slice(0,i);
    const handler=pending.get(id);
    if(!handler) return;
    pending.delete(id);
    if(str.slice(i+1,j)==='ok') handler.resolve(str.slice(j+1));
    else handler.reject(new Error(str.slice(j+1)));
  });
  async function call(op,id='',body='') {
    if(!bridge) return browser(op,id,body);
    return new Promise((resolve,reject)=>{
      const key=String(++serial);
      pending.set(key,{resolve,reject});
      bridge.postMessage([key,op,id,body].join('\n'));
    });
  }

  // Самостоятельная HTML-версия для браузера. EXE хранит файлы напрямую через Windows.
  async function browser(op,key,body) {
    if(op==='ready') return;
    if(['html','json','png'].includes(op)){
      const a=document.createElement('a');
      const blob=op==='png'?new Blob([Uint8Array.from(atob(body),c=>c.charCodeAt(0))],{type:'image/png'}):
        new Blob([body],{type:op==='html'?'text/html':'application/json'});
      a.href=URL.createObjectURL(blob);a.download=key+'.'+op;
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),20000);
      return 'ok';
    }
    if(!db) db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('drevo-editor-v1',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('trees',{keyPath:'id'});
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('trees',op==='archive'||op==='save'?'readwrite':'readonly');
      const store=tx.objectStore('trees');
      let request;
      if(op==='list') request=store.getAll();
      if(op==='load') request=store.get(key);
      if(op==='save') request=store.put({id:key,body});
      if(op==='archive') request=store.delete(key);
      tx.oncomplete=()=>{
        if(op==='list') resolve(request.result.map(row=>row.id+'\t'+row.body.slice(0,row.body.indexOf('\n'))).join('\n'));
        else resolve(request?.result?.body);
      };
      tx.onabort=()=>reject(tx.error||new Error('Нет доступа к хранилищу.'));
    });
  }

  function status(text,error=false) {
    $('#saveState').textContent=text;
    $('#saveState').classList.toggle('error',error);
  }
  function save() {
    dirty=true;
    if(writing) return writing;
    status('Сохраняем…');
    writing=Promise.resolve().then(async()=>{
      while(dirty){
        dirty=false;
        await call('save',current,S.serialize());
      }
      status(bridge?'Сохранено на компьютере':'Сохранено в браузере');
    }).catch(err=>{
      dirty=true;
      status('Не сохранено · Повторить',true);
      D.app.toast('Ошибка сохранения. '+err.message+' Выгрузите копию JSON.');
    }).finally(()=>{writing=null;});
    return writing;
  }
  async function open(project,id) {
    current=id||crypto.randomUUID();
    $('#app').hidden=false;$('#home').hidden=true;
    $('#menuList').hidden=true;
    $('#chronicle').scrollTop=0;
    S.open(project);
    if(!id) await save();
    else status(bridge?'Сохранено на компьютере':'Сохранено в браузере');
  }
  function count(n) {
    return n+' '+(n%10>=2 && n%10<=4 && !(n%100>=12 && n%100<=14)?'человека':'человек');
  }
  function row(item,isFile) {
    const el=document.createElement('div');
    el.className='project';
    const comment=isFile?'Открыть файл как новое древо':count(item.count)+'   ·   '+new Date(item.modified).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'});
    el.innerHTML='<button class="open-project"><span class="monogram">'+esc(item.title[0]||'Д')+'</span><span class="project-name">'+esc(item.title)+'<small>'+esc(comment)+'</small></span><span class="arrow">→</span></button>';
    el.querySelector('button').onclick=guard(async()=>{
      if(isFile) return importTree(await call('nearby',item.id.slice(4)),item.title);
      try {
        const p=S.normalize(JSON.parse(await call('load',item.id)));
        await open(p,item.id);
      } catch(err) {
        if(!bridge || !confirm('Не удалось открыть древо. Загрузить предыдущую версию в отдельный проект?')) throw err;
        const p=S.normalize(JSON.parse(await call('recover',item.id)));
        p.title+=' (восстановлено)';
        await open(p);
      }
    });
    if(!isFile) {
      const archive=document.createElement('button');
      archive.className='archive';archive.title=bridge?'Переместить в архив':'Удалить древо';
      archive.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 4h18v5H3zM5 9v11h14V9M10 13h4"/></svg>';
      archive.onclick=guard(async()=>{
        if(!await D.app.confirm((bridge?'В архив':'Удалить')+' «'+item.title+'»?',bridge?'Копия останется в папке Archive. Её можно открыть через «Из файла».':'Древо исчезнет из этого браузера. Убедитесь, что у вас есть копия.',bridge?'В архив':'Удалить')) return;
        await call('archive',item.id);await list();
      });
      el.append(archive);
    }
    $(isFile?'#neighbors':'#catalog').append(el);
  }
  async function list(){
    const items=[],files=[];
    const result=await call('list');
    for(const line of result.split('\n').filter(Boolean)) {
      const i=line.indexOf('\t'),id=line.slice(0,i),header=line.slice(i+1);
      if(id.startsWith('file')) {files.push({id,title:header.replace(/\.drevo\.json$/i,'')});continue;}
      try {items.push({...JSON.parse(header.slice(0,-1)+'}').meta,id});}
      catch {items.push({id,title:'Повреждённая запись',count:0,modified:0});}
    }
    $('#catalog').replaceChildren(); $('#neighbors').replaceChildren();
    $('#noProjects').hidden=!!(items.length||files.length);
    items.sort((a,b)=>b.modified-a.modified).forEach(item=>row(item,false));
    if(files.length){
      $('#neighbors').innerHTML='<div class="field__label">Рядом с программой</div>';
      files.forEach(item=>row(item,true));
    }
  }
  async function home(){
    if(!D.ui.canLeave()) return;
    if(writing) await writing;
    if(dirty){await save();if(dirty) return;}
    await list();
    D.app.select(null);
    $('#toasts').replaceChildren();
    current=null;$('#app').hidden=true;$('#home').hidden=false;
    document.title='Семейное древо';
    D.render.clearPhotos();
  }
  function naming(rename=false){
    const dlg=$('#nameDialog'),input=$('#newName');
    $('#nameHeading').textContent=rename?'Переименовать древо':'Новое древо';
    $('#nameOk').textContent=rename?'Сохранить':'Создать';
    input.value=rename?S.title:'';
    input.oninput=()=>input.setCustomValidity('');
    input.setCustomValidity('');
    $('#nameForm').onsubmit=guard(async e=>{
      e.preventDefault();
      const title=input.value.trim();
      if(!title){input.setCustomValidity('Введите название.');input.reportValidity();return;}
      dlg.close();
      if(rename) S.rename(title);
      else {
        await open({P:{},U:[],title});
        $('#btnAdd').click();
      }
    });
    dlg.showModal();input.select();
  }
  async function importTree(text,title){
    let doc;
    try {doc=JSON.parse(text.replace(/^\uFEFF/,''));}
    catch {throw new Error('Файл не читается. Выберите резервную копию JSON.');}
    const p=S.normalize(doc);
    p.title=p.title || title.replace(/(\.drevo)?\.json$/i,'') || 'Семейное древо';
    if(p.missing.length && !confirm('В файле есть ссылки на отдельные фотографии ('+p.missing.length+'). Их нет внутри копии. Открыть древо без этих снимков?')) return;
    await open(p);
  }
  function sample() {
    const P={};
    const names=['Орлов Пётр','Орлова Нина','Соколов Виктор','Соколова Анна','Орлов Михаил','Орлова (Соколова) Ирина','Орлова Алиса','Орлов Алексей'];
    names.forEach((n,i)=>{P['p'+i]={n,x:i,g:[1,3,5,6].includes(i)?'f':'m',gen:i<4?2:i<6?1:0,d:['1936 — 2013','1939 — 2022','1937 — 2019','1941 —','1967 —','1970 —','1994 —','1998 —'][i]};});
    return open({title:'Семья Орловых · пример', P, U:[{a:'p0',b:'p1',kids:['p4']},{a:'p2',b:'p3',kids:['p5']},{a:'p4',b:'p5',kids:['p6','p7']}]});
  }
  async function png() {
    const scene=D.app.scene,b=scene.bounds;
    await D.render.preparePhotos(scene);
    const w=Math.max(620,b.x1-b.x0+150),h=b.y1-b.y0+190;
    const k=Math.min(4,12000/w,12000/h,Math.sqrt(42000000/(w*h)));
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(w*k);canvas.height=Math.ceil(h*k);
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#f7f3e7';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    const view={cx:(b.x0+b.x1)/2,cy:(b.y0+b.y1)/2-36,k,w:canvas.width,h:canvas.height};
    D.render.drawTree(ctx,scene,view,new D.render.RevealState({},1),{tracking:'letterSpacing' in ctx,print:true});
    ctx.setTransform(1,0,0,1,0,0);
    ctx.strokeStyle='#937a4e';ctx.lineWidth=k;
    ctx.strokeRect(17*k,17*k,canvas.width-34*k,canvas.height-34*k);
    ctx.fillStyle='#37452e';ctx.textAlign='center';
    ctx.font='500 '+(k*Math.min(50,w/20))+'px "Source Serif 4"';
    ctx.fillText(S.title,canvas.width/2,76*k,canvas.width-100*k);
    const data=canvas.toDataURL('image/png').split(',')[1];
    canvas.width=canvas.height=1;
    if(!data) throw new Error('Для изображения не хватило памяти. Сохраните HTML.');
    return data;
  }
  async function exportFile(format){
    if(exportBusy) return;
    const dlg=$('#exportDialog'),error=$('#exportError');
    const buttons=dlg.querySelectorAll('button');
    try {
      exportBusy=true; buttons.forEach(b=>b.disabled=true);
      error.hidden=true;
      const name=S.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,80).trim()||'Древо';
      let content;
      if(format==='png') content=await png();
      else if(format==='html') {
        const payload=JSON.stringify({...JSON.parse(S.serialize()),settings:D.app.settings}).replaceAll('<','\\u003c');
        content=D.viewer.replace('@@SNAPSHOT@@',()=>payload);
      } else content=S.serialize();
      const ok=await call(format,name+(format==='json'?'.drevo':''),content);
      if(ok){dlg.close();D.app.toast(bridge?'Файл сохранён':'Файл передан в загрузки');}
    } catch(err){error.textContent='Не удалось выгрузить древо. '+err.message;error.hidden=false;}
    finally {exportBusy=false;buttons.forEach(b=>b.disabled=false);}
  }
  function guard(fn) {
    return async function(e){
      try {await fn(e);}
      catch(err){D.app.toast('Не удалось выполнить действие. '+err.message);}
    };
  }
  async function init(){
    document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
    $('#storageHint').textContent=bridge?'Данные и фотографии хранятся на этом компьютере':'Данные хранятся в этом браузере. Выгружайте резервные копии JSON.';
    $('#folder').hidden=!bridge;$('#folder').onclick=guard(()=>call('folder'));
    $('#homeButton').onclick=guard(home);$('#create').onclick=()=>naming();
    $('#helpButton').onclick=()=>$('#help').showModal();
    $('#example').onclick=guard(sample);$('#import').onclick=()=>$('#importFile').click();
    $('#first').onclick=()=>$('#btnAdd').click();
    $('#saveState').onclick=()=>{if(dirty) save();};
    $('#importFile').onchange=guard(async e=>{
      const file=e.target.files[0];e.target.value='';
      if(file) await importTree(await file.text(),file.name);
    });
    $('#exportTree').onclick=()=>{
      if(D.ui.hasChanges()){D.app.toast('Сначала сохраните изменения в карточке.'); return;}
      $('#exportError').hidden=true;$('#exportDialog').showModal();
    };
    document.querySelectorAll('[data-format]').forEach(b=>b.onclick=()=>exportFile(b.dataset.format));
    if(!bridge) window.addEventListener('beforeunload',e=>{
      if(dirty || writing || D.ui.hasChanges()){e.preventDefault();e.returnValue='';}
    });
    await call('ready');
    await guard(list)();
    document.title='Семейное древо';
    document.body.dataset.ready='true';
  }
  D.library={init,save,rename:()=>naming(true)};
})();
