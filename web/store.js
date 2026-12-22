/* Формат P/UNIONS совместим с резервными копиями исходного древа.
   Внутри редактора все связи живут в UNIONS. Снимки делят строки фотографий. */
(() => {
  const NS = window.Drevo;
  const fail = message => { throw new Error(message); };
  const idOk = id => typeof id === 'string' && /^[a-z0-9_-]{1,100}$/i.test(id) && !(id in Object.prototype);
  const pair = (u,a,b) => u.a === a && u.b === b || u.a === b && u.b === a;
  const includes = (u,id) => u.a === id || u.b === id;
  const same = (a,b) => a.length===b.length && a.every(x => b.includes(x));
  const parents = u => u ? [u.a,u.b].filter(Boolean) : [];
  const uid = () => 'p' + crypto.randomUUID().replaceAll('-','');
  const snapshot = () => ({
    P: Object.fromEntries(Object.entries(S.P).map(([id,p])=>[id,{...p}])),
    U: S.U.map(u=>({...u,kids:u.kids.slice()})), title:S.title
  });

  // При соединении разных семей сдвигаем поколения всей присоединяемой ветви.
  function generations(P,U) {
    const edges = new Map(Object.keys(P).map(id => [id,[]]));
    function connect(a,b,diff) {
      edges.get(a).push([b,diff]);
      edges.get(b).push([a,-diff]);
    }
    const kids = new Set(), pairs = new Set();
    for (const u of U) {
      if (!edges.has(u.a) || (u.b && !edges.has(u.b)) || u.a===u.b) fail('Проверьте, кто указан в паре.');
      if (u.b) {
        const key = [u.a,u.b].sort().join('+');
        if (pairs.has(key)) fail('Такая пара уже есть.');
        pairs.add(key);
        connect(u.a,u.b,0);
      }
      for (const child of u.kids) {
        if (!edges.has(child)) fail('В связи указан неизвестный ребёнок.');
        if (kids.has(child)) fail('Родители уже указаны. Сначала измените прежнюю связь.');
        kids.add(child);
        connect(u.a,child,-1);
      }
    }
    const assigned = new Map();
    for (const start of edges.keys()) {
      if (assigned.has(start)) continue;
      assigned.set(start, Number.isInteger(P[start].gen) && Math.abs(P[start].gen)<1000 ? P[start].gen : 0);
      const queue = [start];
      while (queue.length) {
        const a = queue.pop(), gen = assigned.get(a);
        for (const [b,d] of edges.get(a)) {
          if (!assigned.has(b)) { assigned.set(b,gen+d); queue.push(b); }
          else if (assigned.get(b)!==gen+d) fail('Связь противоречит поколениям. Проверьте уже указанных родителей и супругов.');
        }
      }
    }
    assigned.forEach((g,id)=>{P[id].gen=g;});
  }

  function normalize(doc) {
    if (!doc || !doc.P || typeof doc.P!=='object' || Array.isArray(doc.P) || !Array.isArray(doc.UNIONS))
      fail('Выберите резервную копию JSON с людьми и связями (P и UNIONS).');
    const P={}, U=[], missing=[];
    for (const [id,p] of Object.entries(doc.P)) {
      if (!idOk(id) || !p || typeof p!=='object' || (!p.u && (typeof p.n!=='string' || !p.n.trim()))) fail('Некорректная запись человека.');
      const clean={};
      for (const k of ['n','d','g','pl','note','src','conf','lbl','img','given','surname','patronymic','maiden']) {
        if (p[k] != null) {
          if (typeof p[k]!=='string') fail('Проверьте данные человека в файле.');
          clean[k]=p[k];
        }
      }
      for (const k of ['u','alive','war','ego','hideIfUnlinked','placeholder']) if (p[k]!=null) clean[k]=p[k]?1:0;
      for (const k of ['gen','x']) clean[k]=Number.isFinite(p[k]) ? p[k] : 0;
      if (clean.img && !/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/i.test(clean.img)) {
        missing.push([id,clean.img.split(/[\\/]/).pop()]);
        delete clean.img;
      }
      P[id]=clean;
    }
    for (const u of doc.UNIONS) {
      if (!u || !idOk(u.a) || (u.b && !idOk(u.b)) || !Array.isArray(u.kids)) fail('В файле есть некорректная семейная связь.');
      U.push({a:u.a, b:u.b||undefined, kids:u.kids.slice(), ex:!!u.ex, parentsOnly:!!u.parentsOnly});
    }
    for (const [id,p] of Object.entries(doc.P)) {
      if (p.sp!=null && !Array.isArray(p.sp)) fail('Проверьте список супругов.');
      for (const b of p.sp||[]) if (!U.some(u=>pair(u,id,b))) U.push({a:id,b,kids:[]});
    }
    generations(P,U);
    const title = String(doc.meta?.title || doc.title || '').trim().slice(0,100);
    return {P,U,title,missing};
  }

  function tidy() {
    S.U=S.U.filter(u=>u.b || !S.P[u.a]?.placeholder || u.kids.length>1);
    S.U=S.U.filter(u=>u.a && (u.kids.length || (u.b && !u.parentsOnly)));
    const used=new Set(S.U.flatMap(u=>parents(u).concat(u.kids)));
    for (const [id,p] of Object.entries(S.P)) if (p.u && !used.has(id)) delete S.P[id];
    generations(S.P,S.U);
  }

  function family(a,b,parentsOnly=false) {
    let u=S.U.find(u=>b ? pair(u,a,b) : u.a===a && !u.b);
    if (!u) { u={a,b:b||undefined,kids:[],parentsOnly:!!b && parentsOnly}; S.U.push(u); }
    return u;
  }
  function parentOf(id) { return S.U.find(u=>u.kids.includes(id)); }
  function setParents(child,ps,married=false) {
    const prev=parentOf(child);
    if (prev) prev.kids=prev.kids.filter(id=>id!==child);
    if (ps.length) {
      const next=family(ps[0],ps[1],!married);
      if (married) next.parentsOnly=false;
      next.kids.push(child);
    }
  }
  function addParent(child,id,married,allChildren=false) {
    const prev=parentOf(child), real=parents(prev).filter(q=>!S.P[q].u);
    if (real.includes(id)) fail('Этот родитель уже указан.');
    if (real.length>=2) fail('Уже указаны оба родителя.');
    // Братья и сёстры, созданные до добавления родителей, остаются вместе.
    const unknown=parents(prev).find(q=>S.P[q].u);
    const group=prev && (allChildren || unknown) ? prev.kids.slice() : [child];
    if (unknown && !S.P[unknown].placeholder) {
      // Заменяем неизвестного родителя во всех его связях, сохраняя статус брака.
      for (const u of S.U) {
        if (u.a===unknown) u.a=id;
        if (u.b===unknown) u.b=id;
        u.kids=u.kids.map(k=>k===unknown?id:k);
      }
    } else for (const kid of group) setParents(kid,real.concat(id),married);
  }
  function siblingGroup(child){
    const id=uid();
    S.P[id]={u:1,placeholder:1,gen:S.P[child].gen+1,x:S.P[child].x,lbl:'родители неизвестны'};
    return id;
  }
  function link(kind,a,b,opts={}) {
    if (!S.P[a] || !S.P[b] || a===b) fail('Выберите другого человека.');
    if (kind==='spouse') {
      const existing=S.U.find(u=>pair(u,a,b));
      if (existing && !existing.parentsOnly) fail('Этот брак уже указан.');
      family(a,b).parentsOnly=false;
    } else if (kind==='parent') addParent(a,b,opts.married,opts.allChildren);
    else if (kind==='child') {
      if (opts.otherParent) {
        const list=parents(parentOf(b)).filter(q=>!S.P[q].u);
        if (list.some(q=>![a,opts.otherParent].includes(q))) fail('У ребёнка указан другой родитель.');
        if (same(list,[a,opts.otherParent])) fail('Эти родители уже указаны.');
        setParents(b,[a,opts.otherParent]);
      } else addParent(b,a,false);
    } else if (kind==='sibling') {
      let left=parentOf(a), right=parentOf(b);
      if (left && right && (left===right || parents(left).some(x=>parents(right).includes(x)))) fail('Родство уже указано.');
      if (left && right) fail('У обоих уже есть родители. Укажите общего родителя через карточку.');
      if (!left && !right) {
        const id=siblingGroup(a);
        left=family(id); left.kids.push(a);
      }
      (left||right).kids.push(left?b:a);
    } else fail('Выберите вид родства.');
  }

  const S=NS.store={
    P:{},U:[],title:'',undo:[],storageOk:true,normalize,
    init(){},
    data(){return NS.model.build(this.P,this.U);},
    open(project){
      this.P=project.P; this.U=project.U; this.title=project.title; this.undo=[];
      this.onChange?.(true);
    },
    commit(label,change){
      const before=snapshot();
      try { change(); tidy(); }
      catch(err){ Object.assign(this,before); throw err; }
      this.undo.push({...before,label});
      if(this.undo.length>40) this.undo.shift();
      this.onChange(false);
      NS.library.save();
    },
    undoLast(){
      const snap=this.undo.pop();
      if (!snap) return;
      this.P=snap.P; this.U=snap.U; this.title=snap.title;
      this.onChange(false); NS.library.save();
      return snap.label;
    },
    rename(title){this.commit('Изменено название',()=>{this.title=title;});},
    addStandalone(fields){return this.addRelative(null,null,fields);},
    addRelative(kind,a,fields,opts){
      const id=uid(),p=this.P[a];
      this.commit('Добавлен человек',()=>{
        this.P[id]={...fields,gen:p?p.gen+({parent:1,child:-1}[kind]||0):0,
          x:p?p.x+({parent:-1,child:0,spouse:1,sibling:2}[kind]):Math.max(0,...Object.values(this.P).map(q=>q.x))+160};
        if(kind) link(kind,a,id,opts);
      });
      return id;
    },
    link(kind,a,b,opts){this.commit('Добавлена связь',()=>link(kind,a,b,opts));},
    unlinkParent(child,id){
      this.commit('Изменены родители',()=>setParents(child,parents(parentOf(child)).filter(q=>q!==id && !this.P[q].u)));
    },
    setMarriage(a,b,status) {
      this.commit('Изменён брак',()=>{
        const u=family(a,b);
        u.ex=status==='ex'; u.parentsOnly=status==='parents';
      });
    },
    updatePerson(id,fields){
      this.commit('Изменены данные',()=>{
        Object.assign(this.P[id],fields);
        delete this.P[id].u; delete this.P[id].lbl;
      });
    },
    deletePerson(id){
      this.commit('Удалён человек',()=>{
        const wasUnknown=this.P[id].u;
        delete this.P[id];
        for (const u of this.U) {
          u.kids=u.kids.filter(q=>q!==id);
          if(includes(u,id)){
            u.a=u.a===id?u.b:u.a; delete u.b; u.ex=u.parentsOnly=false;
            if(!u.a && !wasUnknown && u.kids.length>1) u.a=siblingGroup(u.kids[0]);
          }
        }
      });
    },
    serialize(){
      const count=Object.values(this.data().persons).filter(p=>!p.unknown).length;
      const meta={title:this.title,version:1,count,modified:Date.now()};
      return '{"meta":'+JSON.stringify(meta)+',\n"P":'+JSON.stringify(this.P)+',"UNIONS":'+JSON.stringify(this.U)+'}';
    }
  };
})();
