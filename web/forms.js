(() => {
  const D=window.Drevo, S=D.store, esc=D.util.escapeHtml;
  const $=s=>document.querySelector(s);

  function dates(form,b,d) {
    // Полные даты проверяем по календарю. Оставляем свободную запись для архивных дат.
    const parse=(s,field)=>{
      const m=/^(?:(?:(\d{1,2})\.)?(\d{1,2})\.)?(\d{4})$/.exec(s);
      if(!m) {
        if (/^[\d.]+$/.test(s)) throw [field,'Укажите год, месяц и год или полную дату через точки.'];
        return null;
      }
      const [,day,month,year]=m;
      const date=new Date(+year,+(month||1)-1,+(day||1));
      if (date.getFullYear()!==+year || (month && date.getMonth()!==+month-1) || (day && date.getDate()!==+day))
        throw [field,'Проверьте число, месяц и год. Такой даты нет.'];
      if(date>Date.now()) throw [field,'Эта дата ещё не наступила.'];
      return [+year,+(month||0),+(day||0)];
    };
    try {
      const first=parse(b,form.birth), last=parse(d,form.death);
      if(first&&last) for(let i=0;i<3 && first[i] && last[i];i++){
        if(last[i]<first[i]) throw [form.death,'Дата смерти раньше даты рождения.'];
        if(last[i]>first[i]) break;
      }
      return true;
    } catch([input,message]) {
      input.setCustomValidity(message); input.reportValidity();
      input.addEventListener('input',()=>input.setCustomValidity(''),{once:true});
      return false;
    }
  }

  function photo(form,initial,changed){
    const file=$('#photoFile'), pick=$('#photoPick'), clear=$('#photoClear');
    function preview(src) {
      form.portrait=src;
      clear.hidden=!src;
      pick.textContent=src?'Заменить фото':'Выбрать фото';
      const box=$('.avatar');
      box.replaceChildren();
      if(src){const img=new Image(); img.src=src; box.append(img);}
    }
    preview(initial);
    pick.onclick=()=>file.click();
    clear.onclick=()=>{preview('');changed();};
    file.onchange=async()=>{
      const f=file.files[0];file.value='';
      if(!f) return;
      const url=URL.createObjectURL(f);
      try {
        const image=new Image(); image.src=url;
        await image.decode();
        if (!form.isConnected) return;
        const dlg=$('#crop'), canvas=$('#portrait'), ctx=canvas.getContext('2d'), scale=$('#scale');
        const w=image.naturalWidth,h=image.naturalHeight, base=Math.min(w,h);
        let x=w/2,y=h/2,size=base,drag=null;
        scale.value=1;
        function draw() {
          size=base/+scale.value;
          x=Math.max(size/2,Math.min(w-size/2,x));
          y=Math.max(size/2,Math.min(h-size/2,y));
          ctx.fillStyle='#fffcf5';ctx.fillRect(0,0,640,640);
          ctx.drawImage(image,x-size/2,y-size/2,size,size,0,0,640,640);
        }
        canvas.onpointerdown=e=>{
          canvas.setPointerCapture(e.pointerId);
          drag=[e.clientX,e.clientY,x,y];
        };
        canvas.onpointermove=e=>{
          if(!drag) return;
          x=drag[2]-(e.clientX-drag[0])*size/canvas.clientWidth;
          y=drag[3]-(e.clientY-drag[1])*size/canvas.clientWidth;
          draw();
        };
        canvas.onlostpointercapture=()=>{drag=null;};
        scale.oninput=draw;
        dlg.returnValue='';dlg.showModal();draw();
        await new Promise(resolve=>dlg.onclose=resolve);
        if(dlg.returnValue==='ok') {preview(canvas.toDataURL('image/jpeg',.91)); changed();}
        canvas.onpointermove=canvas.onpointerdown=scale.oninput=null;
      } catch { D.app.toast('Не получилось открыть фото. Выберите JPG, PNG или WebP.'); }
      finally { URL.revokeObjectURL(url); }
    };
  }

  function links(id) {
    const data=D.app.data, p=data.persons[id], rel=D.model.relatives(data,id);
    const dlg=$('#links'), form=$('#linkForm'), rows=$('#currentLinks'), current=$('#linkError');
    const name=q=>data.persons[q].full || data.persons[q].label;
    current.hidden=true;
    $('#linkName').textContent=p.full;
    rows.replaceChildren();
    function row(q,label,action,run){
      const el=document.createElement('div');
      el.innerHTML='<span><small>'+esc(label)+'</small>'+esc(name(q))+'</span><button type="button" class="btn btn--small">'+esc(action)+'</button>';
      el.lastElementChild.onclick=run;
      rows.append(el);
    }
    function unlink(child,parent) {
      if(!confirm('Убрать связь родителя и ребёнка?\n'+name(parent)+' и '+name(child)+' останутся в древе.')) return;
      S.unlinkParent(child,parent); dlg.close();
    }
    for (const q of rel.parents) row(q,'Родитель','Убрать связь',()=>unlink(id,q));
    if (rel.parentUnion && !rel.parents.length && rel.siblings.length) {
      const group=rel.parentUnion.partners[0];
      row(group,'Братья и сёстры','Отделить карточку',()=>{
        if(confirm('Убрать связь с братьями и сёстрами по неизвестному родителю?')) {
          S.unlinkParent(id,group); dlg.close();
        }
      });
    }
    for (const q of rel.children) row(q,'Ребёнок','Убрать связь',()=>unlink(q,id));
    for(const uid of p.unions) {
      const u=data.unions[uid], q=u.partners.find(q=>q!==id);
      if(!q || data.persons[q].unknown) continue;
      const el=document.createElement('div');
      el.innerHTML='<span><small>Пара</small>'+esc(name(q))+'</span><select class="field__select" aria-label="Статус пары">'+
        '<option value="married">В браке</option><option value="ex">Брак расторгнут</option><option value="parents">'+
        (u.children.length?'Только родители':'Убрать брак')+'</option></select>';
      const sel=el.lastElementChild;
      sel.value=u.parentsOnly?'parents':u.ex?'ex':'married';
      sel.onchange=()=>{ S.setMarriage(id,q,sel.value); dlg.close(); };
      rows.append(el);
    }
    const candidates=Object.values(data.persons).filter(q=>!q.unknown && q.id!==id).sort((a,b)=>a.full.localeCompare(b.full,'ru'));
    const select=form.relative;
    select.replaceChildren(new Option('Выберите человека',''));
    for(const q of candidates) select.add(new Option([q.full,q.years].filter(Boolean).join(' · '),q.id));
    $('#chooseLink').hidden=!candidates.length;
    $('#linkEmpty').hidden=!!candidates.length;
    form.kind.value='parent';
    form.onsubmit=e=>{
      e.preventDefault();
      try {
        S.link(form.kind.value,id,select.value);
        dlg.close();D.app.toast('Связь добавлена');
      } catch(error) {current.textContent=error.message; current.hidden=false;}
    };
    dlg.showModal();
  }
  D.forms={photo,dates,links};
})();
