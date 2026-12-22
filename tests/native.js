window.addEventListener('load',async()=>{
  const send=msg=>chrome.webview.postMessage('test\ntest\n\n'+msg);
  const check=(v,m)=>{if(!v)throw Error(m);};
  const $=s=>document.querySelector(s);
  async function until(fn){for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,80));} throw Error('timeout '+fn.toString()+' '+$('#toasts').innerText);}
  try{
    await until(()=>document.body.dataset.ready);
    $('#example').click();
    await until(()=>$('#saveState').textContent.includes('Сохранено'));
    check(Object.keys(Drevo.app.scene.nodes).length===8,'scene');
    const title='Проверка '+Date.now();
    Drevo.store.rename('Промежуточное название');
    await until(()=>$('#saveState').textContent.includes('Сохранено'));
    Drevo.store.rename(title);
    await until(()=>$('#saveState').textContent.includes('Сохранено'));
    $('#homeButton').click();
    await until(()=>!$('#home').hidden);
    check($('#catalog .open-project').innerText.includes(title),'list');
    $('#catalog .open-project').click();
    await until(()=>$('#home').hidden);
    check(Drevo.store.title===title,'reload');
    check(Drevo.store.U.length===3,'links');
    $('#homeButton').click();
    await until(()=>!$('#home').hidden);
    if($('#neighbors .open-project')) {
      $('#neighbors .open-project').click();
      await until(()=>$('#home').hidden && $('#saveState').textContent.includes('Сохранено'));
      check(Object.values(Drevo.app.data.persons).filter(p=>p.photo).length===64,'native photo load');
      for (const format of ['html','json','png']) {
        $('#exportTree').click();
        $('[data-format='+format+']').click();
        await until(()=>!$('#exportDialog').open);
      }
      $('#homeButton').click();
      await until(()=>!$('#home').hidden);
      $('#catalog .open-project').click();
      await until(()=>$('#home').hidden);
      check(Object.values(Drevo.app.data.persons).filter(p=>p.photo).length===64,'native photo reload');
    }
    send('OK | EXE WebView2 offline local save, backup, list, family, export and reload');
  }catch(e){send('FAIL '+e.stack);}
});
