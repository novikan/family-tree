/* Древо · интерфейс: панель с карточками человека и брака, формы правки
   и добавления, летопись. Данные читаются из модели (App.data), правки
   уходят в хранилище (NS.store), оно само пересобирает древо. */
(function (root) {
  var NS = root.Drevo;
  var util = NS.util, esc = util.escapeHtml;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var App = function () { return NS.app; };
  var person = function (id) { return App().data.persons[id]; };

  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    return n + ' ' + (m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many);
  }
  var isF = function (p) { return p.sex === 'f'; };
  var displayName = function (p) { return p.unknown ? p.label : p.full; };

  function ageLine(p) {
    var b=p.dates.birth,d=p.dates.death;
    if(!b?.year || b.approx || (!p.alive && (!d?.year || d.approx))) return '';
    var now=new Date(),end=p.alive?now.getFullYear():d.year;
    var parts=s=> /^(\d\d?)\.(\d\d?)\.\d{4}$/.exec(s);
    var first=parts(b.text),last=p.alive?[0,now.getDate(),now.getMonth()+1]:parts(d.text);
    var age=end-b.year;
    if(first && last && (+last[2]*100 + +last[1]) < (+first[2]*100 + +first[1])) age--;
    return age>=0 ? (first&&last?'':'≈ ')+plural(age,'год','года','лет') : '';
  }
  var dirty=false;
  function canLeave() {
    if(dirty && !confirm('Закрыть карточку без сохранения изменений?')) return false;
    dirty=false;
    return true;
  }

  /* ——— Панель ——— */

  var stack = [], current = null;

  function openPanel(view, opts) {
    opts = opts || {};
    var panel = $('#panel');
    if (opts.push && current && !panel.hidden) stack.push(current);
    else if (!opts.keep) stack = [];
    current = view;
    var wasHidden = panel.hidden;
    panel.hidden = false;
    $('#app').classList.add('has-panel');
    render(!wasHidden && opts.keepScroll);
  }

  function render(keepScroll) {
    var body = $('#panelBody'), scroll = keepScroll ? body.scrollTop : 0;
    $('#panelBack').hidden = !stack.length;
    if (!current) return;
    if (current.type === 'person') renderPerson(body, current.id);
    else if (current.type === 'union') renderUnion(body, current.id);
    else if (current.type === 'form') renderForm(body, current);
    body.scrollTop = scroll;
    if (current.type === 'form' && root.innerWidth > 760) {
      var first = $('[data-autofocus]', body);
      if (first) setTimeout(function () { first.focus(); }, 60);
    }
  }

  function closePanel() {
    var panel = $('#panel');
    if (panel.hidden) return;
    panel.hidden = true;
    $('#app').classList.remove('has-panel');
    stack = [];
    current = null;
  }

  function back() {
    if (!canLeave()) return;
    if (!stack.length) return;
    var view = stack.pop();
    if (view.type === 'person' || view.type === 'union') {
      current = null;
      App().select({ type: view.type, id: view.id }, { keep: true });
      return;
    }
    current = view;
    render();
  }

  /* ——— Карточка человека ——— */

  function relRow(role, id, extra) {
    var p = person(id);
    return '<li><span class="rel-role">' + esc(role) + '</span>' +
      '<button type="button" class="rel-person" data-person="' + esc(id) + '">' + esc(displayName(p)) +
      (extra ? ' <span class="rel-years">' + esc(extra) + '</span>' : '') + '</button>' +
      '<span class="rel-years">' + esc(p.years || '') + '</span></li>';
  }

  function familyList(id, rel) {
    var rows = '';
    rel.parents.forEach(function (q) { rows += relRow(isF(person(q)) ? 'Мать' : 'Отец', q); });
    rel.spouses.forEach(function (s) {
      var q = person(s.id);
      rows += relRow(isF(q) ? (s.ex ? 'Бывшая жена' : 'Жена') : (s.ex ? 'Бывший муж' : 'Муж'), s.id);
    });
    rel.children.forEach(function (c) { rows += relRow(isF(person(c)) ? 'Дочь' : 'Сын', c); });
    rel.siblings.forEach(function (c) { rows += relRow(isF(person(c)) ? 'Сестра' : 'Брат', c); });
    return rows ? '<ul class="rel-list">' + rows + '</ul>' : '<p class="note" style="color:var(--ink-mute)">Родственники пока не указаны.</p>';
  }

  function medalHtml(p, size) {
    var cls = 'medal' + (p.alive ? '' : ' medal--dead');
    var st = size ? ' style="width:' + size + 'px;height:' + size + 'px"' : '';
    if (p.photo) return '<div class="' + cls + ' medal--photo"' + st + ' aria-hidden="true"><img src="' + esc(p.photo) + '" alt=""></div>';
    var ini = p.unknown ? '' : ((p.given || '').charAt(0) + (p.surname || '').charAt(0)).toUpperCase();
    return '<div class="' + cls + (ini ? '' : ' medal--unknown') + '"' + st + ' aria-hidden="true">' + (ini ? esc(ini) : '?') + '</div>';
  }

  function nameHtml(p) {
    if (!p.given) return esc(p.full || p.surname);
    return esc(p.given) + (p.patronymic ? ' <span class="pat">' + esc(p.patronymic) + '</span>' : '') + (p.surname ? '<br>' + esc(p.surname) : '');
  }

  function renderPerson(body, id) {
    var p = person(id);
    if (!p) return;
    if (p.unknown) {
      body.innerHTML = '<div class="card-head">' + medalHtml(p) + '<div><h2 class="card-name">' + esc(p.label) + '</h2>' +
        '<p class="card-sub">ДАННЫЕ НЕИЗВЕСТНЫ</p></div></div>' +
        '<section class="section"><p class="note">Сведения пока не найдены.</p></section>' +
        '<div class="card-actions"><button type="button" class="btn btn--primary" data-act="edit">Указать данные</button>' +
        '<button type="button" class="btn btn--ghost" data-act="delete">Удалить</button></div>';
      wireActions(body, id);
      return;
    }
    var rel = NS.model.relatives(App().data, id);
    var sub = [p.years, ageLine(p)].filter(Boolean).join(' · ');
    var maiden = p.maiden ? '<span class="maiden">' + (sub ? ' · ' : '') + 'урожд. ' + esc(p.maiden) + '</span>' : '';
    var html = '<div class="card-head">' + medalHtml(p) +
      '<div><h2 class="card-name">' + nameHtml(p) + '</h2>' +
      (sub || maiden ? '<p class="card-sub">' + esc(sub) + maiden + '</p>' : '') + '</div></div>';
    var tags = '';
    if (p.conf === 'doc') tags += '<span class="tag tag--doc">подтверждено документом</span>';
    else if (p.conf === 'fam') tags += '<span class="tag">по данным семьи</span>';
    if (p.war) tags += '<span class="tag tag--war">Великая Отечественная</span>';

    if (tags) html += '<div class="tags">' + tags + '</div>';
    if (!NS.readonly) html += '<div class="quick-actions"><button class="btn btn--primary" data-act="edit">Изменить</button><button class="btn" data-act="links">Управлять связями</button></div>';
    if (p.photo) html += '<figure class="card-photo" style="margin-left:0;margin-right:0"><img src="' + esc(p.photo) + '" alt="' + esc(p.full) + '"></figure>';

    var none = function (t) { return '<span class="none">' + t + '</span>'; };
    var b = p.dates.birth, d = p.dates.death;
    var life = '<section class="section"><h3 class="section__title">Жизнь</h3><dl class="facts">' +
      '<dt>Рождение</dt><dd>' + (b ? esc(b.text) : none('дата не указана')) + '</dd>' +
      (p.alive ? '' : '<dt>Смерть</dt><dd>' + (d ? esc(d.text) : none('дата не указана')) + '</dd>') +
      '<dt>Места</dt><dd>' + (p.place ? esc(p.place) : none('не указаны')) + '</dd></dl></section>';



    var fullParents = rel.parentUnion && rel.parentUnion.partners.length === 2 && rel.parents.length === 2;
    if (!document.body.classList.contains('readonly')) html += '<section class="section"><h3 class="section__title">Добавить родственника</h3><div class="add-grid">' +
      '<button type="button" class="btn btn--small" data-add="parent"' + (fullParents ? ' disabled title="Оба родителя уже указаны"' : '') + '>Родителя</button>' +
      '<button type="button" class="btn btn--small" data-add="spouse">' + (isF(p) ? 'Мужа' : 'Жену') + '</button>' +
      '<button type="button" class="btn btn--small" data-add="child">Ребёнка</button>' +
      '<button type="button" class="btn btn--small" data-add="sibling">Брата или сестру</button></div></section>';

    html += life + '<section class="section"><h3 class="section__title">Семья</h3>' + familyList(id, rel) + '</section>';
    if (p.note) html += '<section class="section"><h3 class="section__title">Заметка</h3><p class="note">' + esc(p.note) + '</p></section>';
    if (p.src) html += '<section class="section"><h3 class="section__title">Источники</h3><p class="src">' + esc(p.src) + '</p></section>';

    html += '<div class="card-actions">' +

      '<button type="button" class="btn btn--ghost" data-act="center">Показать на древе</button>' +
      '<button type="button" class="btn btn--ghost" data-act="delete">Удалить</button></div>';
    body.innerHTML = html;
    wireRelLinks(body);
    $$('[data-add]', body).forEach(function (btn) {
      btn.addEventListener('click', function () { startAdd(btn.getAttribute('data-add'), id); });
    });
    wireActions(body, id);
  }

  function wireActions(body, id) {
    var portrait=$('.card-photo img',body);
    if(portrait) portrait.onclick=()=>portrait.classList.toggle('expanded');
    var on = function (act, fn) { var b = $('[data-act="' + act + '"]', body); if (b) b.addEventListener('click', fn); };
    if(NS.readonly) return;
    on('links',function(){NS.forms.links(id);});
    on('edit', function () { openPanel({ type: 'form', mode: 'edit', personId: id }, { push: true }); });
    on('center', function () { App().focusPerson(id, { k: 1 }); });
    on('delete', function () { deletePerson(id); });
  }

  function wireRelLinks(body) {
    $$('[data-person]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        App().select({ type: 'person', id: b.getAttribute('data-person') }, { push: true, fly: true });
      });
    });
  }

  function deletePerson(id) {
    var p = person(id);
    App().confirm('Удалить «' + displayName(p) + '»?', 'Человек исчезнет из древа вместе со своими связями. Действие можно отменить.').then(function (ok) {
      if (!ok) return;
      App().select(null);
      NS.store.deletePerson(id);
      App().toast('Удалено: ' + displayName(p), { label: 'Отменить', run: App().undo });
    });
  }

  /* ——— Карточка брака ——— */

  function renderUnion(body, uid) {
    var u = App().data.unions[uid];
    if (!u) return;
    var real = u.partners.filter(function (q) { return !person(q).unknown; });
    var title = real.map(function (q) { var p = person(q); return p.given || p.full; }).join(' и ') || 'Семья';
    var married = u.partners.length === 2 && !u.parentsOnly;
    var parentsLabel = u.partners.length === 2 ? 'Родители' : 'Родитель';
    var html = '<div class="card-head" style="grid-template-columns:1fr"><div><h2 class="card-name">' + esc(title) + '</h2>' +
      '<p class="card-sub">' + (married ? (u.ex ? 'БРАК РАСТОРГНУТ' : 'БРАК') : parentsLabel.toUpperCase()) + ' · ' + esc(plural(u.children.length, 'ребёнок', 'ребёнка', 'детей')) + '</p></div></div>';
    html += '<section class="section"><h3 class="section__title">' + (married ? 'Супруги' : parentsLabel) + '</h3><ul class="rel-list">' +
      u.partners.map(function (q) {
        var p = person(q);
        var role = isF(p) ? (married ? 'Жена' : 'Мать') : (married ? 'Муж' : 'Отец');
        return relRow(p.unknown ? '—' : role, q);
      }).join('') + '</ul></section>';
    html += '<section class="section"><h3 class="section__title">Дети</h3>' +
      (u.children.length ? '<ul class="rel-list">' + u.children.map(function (c) { return relRow(isF(person(c)) ? 'Дочь' : 'Сын', c); }).join('') + '</ul>'
        : '<p class="note" style="color:var(--ink-mute)">Детей пока нет.</p>') + '</section>';
    if (NS.readonly) { body.innerHTML=html; wireRelLinks(body); return; }
    if (married) {
      html += '<section class="section"><label class="check"><input type="checkbox" id="unionEx"' + (u.ex ? ' checked' : '') + '> Брак расторгнут</label></section>';
    }
    html += '<div class="card-actions"><button type="button" class="btn" data-act="add-child">Добавить ребёнка</button></div>';
    body.innerHTML = html;
    wireRelLinks(body);
    var ex = $('#unionEx', body);
    if (ex) ex.addEventListener('change', function () { NS.store.setMarriage(u.partners[0], u.partners[1], ex.checked ? 'ex':'married'); });
    $('[data-act="add-child"]', body).addEventListener('click', function () {
      var anchor = real[0] || u.partners[0];
      startAdd('child', anchor, { otherParent: u.partners.filter(function (q) { return q !== anchor; })[0] || '' });
    });
  }

  /* ——— Форма ——— */

  var KIND_TITLE = { parent: 'Новый родитель', spouse: 'Супруг или супруга', child: 'Новый ребёнок', sibling: 'Брат или сестра' };

  function startAdd(kind, anchorId, opts) {
    openPanel({ type: 'form', mode: 'add', kind: kind, anchorId: anchorId, opts: opts || {} }, { push: !!anchorId });
  }

  function field(label, name, value, attrs) {
    return '<label class="field"><span class="field__label">' + esc(label) + '</span>' +
      '<input class="field__input" name="' + name + '" value="' + esc(value || '') + '"' + (attrs || '') + '></label>';
  }
  function options(name, list, value) {
    return '<div class="options">' + list.map(function (o) {
      return '<label class="option"><input type="radio" name="' + name + '" value="' + o[0] + '"' + (o[0] === value ? ' checked' : '') + '><span>' + esc(o[1]) + '</span></label>';
    }).join('') + '</div>';
  }

  /* Значения формы по человеку (или пустые для нового). */
  function formValues(view) {
    if (view.mode === 'edit') {
      var p = person(view.personId), raw = NS.store.P[view.personId];
      return {
        surname: p.surname, maiden: p.maiden, given: p.given, patronymic: p.patronymic,
        sex: p.sex || 'm', status: p.unknown ? 'dead' : (p.alive ? 'alive' : 'dead'),
        birth: p.dates.birth ? p.dates.birth.text : '', death: p.dates.death ? p.dates.death.text : '',
        place: raw.pl || '', photo: raw.img || '', note: raw.note || '', src: raw.src || '',
        conf: raw.conf === 'doc' ? 'doc' : 'fam', war: !!raw.war
      };
    }
    var a = view.anchorId ? person(view.anchorId) : null, sex = 'm', surname = '', patronymic = '';
    if (a && view.kind === 'spouse') sex = isF(a) ? 'm' : 'f';
    if (a && view.kind === 'parent') {
      var rel = NS.model.relatives(App().data, view.anchorId);
      sex = rel.parents.length && !isF(person(rel.parents[0])) ? 'f' : 'm';
      if (sex === 'm' && !isF(a)) surname = a.maiden ? '' : a.surname;
    }
    if (a && view.kind === 'sibling') {
      surname = a.maiden || a.surname;
      patronymic = a.patronymic;
    }
    if (a && view.kind === 'child') surname = a.surname;
    return { surname: surname, maiden: '', given: '', patronymic: patronymic, sex: sex, status: 'alive', birth: '', death: '', place: '', photo: '', note: '', src: '', conf: 'fam', war: false };
  }

  function renderForm(body, view) {
    var v = formValues(view), a = view.anchorId ? person(view.anchorId) : null;
    var title = view.mode === 'edit' ? 'Изменить данные' : view.kind ? KIND_TITLE[view.kind] : 'Новый человек';
    var lede = view.mode === 'add' && a ? 'Связь с человеком · ' + displayName(a) : view.mode === 'add' ? 'Укажите хотя бы имя или фамилию. Родных можно добавить из карточки.' : '';
    var other = '';
    if (view.kind === 'parent') {
      const rel=NS.model.relatives(App().data,a.id);
      const pu=rel.parentUnion;
      if(pu && pu.partners.some(q=>person(q).unknown)) {
        other='<p class="field__hint">Карточка заменит неизвестного родителя'+(pu.children.length>1?' для всех детей в этой ветви':'')+'.</p>';
      } else if(rel.parents.length) {
        other='<label class="check"><input type="checkbox" name="married"> Указать также брак родителей</label>';
        if(pu.children.length>1) {
          const names=pu.children.filter(q=>q!==a.id).map(q=>esc(displayName(person(q))));
          other+='<label class="check"><input type="checkbox" name="allChildren"> Добавить этого родителя и другим детям в ветви ('+names.join(', ')+')</label>';
        }
      }
    }
    if (view.mode === 'add' && view.kind === 'child' && a) {
      var spouses = NS.model.relatives(App().data, view.anchorId).spouses;
      var coParents = new Set(spouses.map(function (s) { return s.id; }));
      a.unions.forEach(function (uid) {
        var u = App().data.unions[uid];
        u.partners.forEach(function (q) {
          if (q !== a.id && (u.parentsOnly || person(q).unknown)) coParents.add(q);
        });
      });
      var opts = Array.from(coParents, function (q) { return [q, displayName(person(q))]; });
      var def = view.opts && view.opts.otherParent != null ? view.opts.otherParent : (opts[0] ? opts[0][0] : '');
      other = '<label class="field"><span class="field__label">Второй родитель</span><select class="field__select" name="otherParent">' +
        opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === def ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') +
        '<option value=""' + (def === '' ? ' selected' : '') + '>не указан</option></select></label>';
    }
    body.innerHTML = '<form class="form" novalidate>' +
      '<div><h2 class="form__title">' + esc(title) + '</h2>' + (lede ? '<p class="form__lede" style="margin-top:6px">' + esc(lede) + '</p>' : '') + '</div>' +
      '<p class="form-error" role="alert" hidden></p>' +
      '<div class="photo-edit"><div class="avatar"></div><button type="button" class="btn btn--small" id="photoPick">Выбрать фото</button><button type="button" class="btn btn--small btn--ghost" id="photoClear">Убрать</button><input id="photoFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden></div>' +
      '<div class="form__row">' + field('Имя', 'given', v.given, ' data-autofocus autocomplete="off"') + field('Отчество', 'patronymic', v.patronymic, ' autocomplete="off"') + '</div>' +
      '<div class="form__row">' + field('Фамилия', 'surname', v.surname, ' autocomplete="off"') + field('Девичья фамилия', 'maiden', v.maiden, ' autocomplete="off"') + '</div>' +
      '<fieldset class="field"><legend class="field__label">Пол</legend>' + options('sex', [['m', 'Мужской'], ['f', 'Женский']], v.sex) + '</fieldset>' +
      other +
      '<div class="form__group"><h3 class="form__group-title">Жизнь</h3>' +
      '<fieldset class="field"><legend class="field__label">Сейчас</legend>' + options('status', [['alive', 'Жив(а)'], ['dead', 'Умер(ла)']], v.status) + '</fieldset>' +
      '<div class="form__row">' + field('Дата рождения', 'birth', v.birth, ' placeholder="Дд.мм.гггг или год"') +
      '<span data-death>' + field('Дата смерти', 'death', v.death, ' placeholder="02.1944"') + '</span></div>' +
      field('Места', 'place', v.place, ' placeholder="Вязники → Курск"') +
      '<label class="check" data-death><input type="checkbox" name="war"' + (v.war ? ' checked' : '') + '> Погиб(ла) или пропал(а) в Великую Отечественную</label>' +
      '</div>' +
      '<div class="form__group"><h3 class="form__group-title">Сведения</h3>' +

      '<label class="field"><span class="field__label">Заметка</span><textarea class="field__textarea" name="note" rows="4">' + esc(v.note) + '</textarea></label>' +
      field('Источники', 'src', v.src, ' placeholder="ОБД «Мемориал», метрическая книга…"') +
      '<fieldset class="field"><legend class="field__label">Достоверность</legend>' + options('conf', [['fam', 'По данным семьи'], ['doc', 'Подтверждено документом']], v.conf) + '</fieldset>' +
      '</div>' +
      '<div class="form__actions"><button type="submit" class="btn btn--primary">' + (view.mode === 'edit' ? 'Сохранить' : 'Добавить') + '</button>' +
      '<button type="button" class="btn btn--ghost" data-act="cancel">Отмена</button></div></form>';

    var form = $('form', body);
    dirty=false;
    form.addEventListener('input',()=>{ dirty=true; });
    NS.forms.photo(form,v.photo,()=>{dirty=true;});
    var syncDeath = function () {
      var dead = form.status.value === 'dead';
      $$('[data-death]', form).forEach(function (el) { el.hidden = !dead; });
    };
    $$('input[name="status"]', form).forEach(function (r) { r.addEventListener('change', syncDeath); });
    syncDeath();
    $('[data-act="cancel"]', form).addEventListener('click', function () { if (stack.length) back(); else if(canLeave()) App().select(null); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      submitForm(form, view);
    });
  }

  function submitForm(form, view) {
    var val = function (n) { return (form[n] && form[n].value || '').trim(); };
    var err = $('.form-error', form);
    var given = val('given'), surname = val('surname');
    if (!given && !surname) {
      err.textContent = 'Укажите хотя бы имя или фамилию.';
      err.hidden = false;
      form.given.focus();
      return;
    }
    var dead = form.status.value === 'dead', war = form.war.checked && dead;
    var b = val('birth'), d = val('death'), maiden = val('maiden');
    if(!NS.forms.dates(form,b,dead?d:'')) return;
    var fields = {
      surname, given, maiden, patronymic:val('patronymic'),
      n: [surname || (given ? '-' : ''), maiden ? '(' + maiden + ')' : '', given, val('patronymic')].filter(Boolean).join(' '),
      g: form.sex.value,
      d: dead ? (b || '?') + ' — ' + (d || '?') + (war ? ' †' : '') : (b ? b + ' —' : '?'),
      alive: dead ? 0 : 1,
      pl: val('place'), img: form.portrait, note: val('note'), src: val('src'),
      conf: form.conf.value, war: war ? 1 : undefined
    };
    try {
      var id;
      if (view.mode === 'edit') {
        id = view.personId;
        NS.store.updatePerson(id, fields);
      } else if (view.kind) {
        var other = form.otherParent ? form.otherParent.value : undefined;
        id = NS.store.addRelative(view.kind, view.anchorId, fields, { otherParent: other, married:!!form.married?.checked, allChildren:!!form.allChildren?.checked });
      } else {
        id = NS.store.addStandalone(fields);
      }
      dirty=false;
      stack = [];
      current = null;
      App().select({ type: 'person', id: id }, {fly:true});
      App().toast(view.mode === 'edit' ? 'Карточка обновлена' : 'Новая карточка добавлена', { label: 'Отменить', run: App().undo });
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      err.scrollIntoView({block:'center'});
    }
  }

  NS.ui = {
    canLeave, hasChanges:()=>dirty,
    init: function () {
      $('#panelClose').addEventListener('click', function () { App().select(null); });
      $('#panelBack').addEventListener('click', back);
    },
    showSelection: function (sel, opts) {
      opts = opts || {};
      openPanel({ type: sel.type, id: sel.id }, { push: opts.push, keep: opts.keep, keepScroll: opts.keepScroll });
    },
    closePanel: closePanel,
    startAdd: startAdd,
    /* после правки: карточка показывает свежие данные, форма остаётся как есть */
    refresh: function () {
      if (!current || current.type === 'form') return;
      var exists = current.type === 'person' ? person(current.id) : App().data.unions[current.id];
      if (exists) render(true); else closePanel();
    }
  };

  /* ——— Летопись ——— */

  function dateValue(text, year) {
    var m = /(?:(\d{1,2})\.)?(\d{1,2})\.(\d{4})/.exec(text || '');
    if (m && +m[3] === year) return year + ((+m[2] - 1) + ((+m[1] || 1) - 1) / 31) / 12;
    return year + 0.5;
  }

  function buildEvents() {
    var data = App().data, events = [], undated = [];
    Object.keys(data.persons).forEach(function (id) {
      var p = data.persons[id];
      if (p.unknown) return;
      var b = p.dates.birth, d = p.dates.death, f = isF(p);
      if (b && b.year) {
        events.push({
          id: id, year: b.year, t: dateValue(b.text, b.year), approx: b.approx, kind: 0,
          line: (f ? 'Родилась ' : 'Родился ') + p.full,
          detail: [b.text !== String(b.year) ? b.text : '', p.place].filter(Boolean).join(' · ')
        });
      } else undated.push(p);
      if (d && d.year) {
        var age = ageLine(p);
        events.push({
          id: id, year: d.year, t: dateValue(d.text, d.year), approx: d.approx, kind: 1,
          line: (p.war ? (f ? 'Не вернулась с войны: ' : 'Не вернулся с войны: ') : (f ? 'Умерла ' : 'Умер ')) + p.full,
          detail: [d.text !== String(d.year) ? d.text : '', age].filter(Boolean).join(' · ')
        });
      }
    });
    events.sort(function (a, b) { return a.t - b.t || a.kind - b.kind; });
    return { events: events, undated: undated };
  }

  function eventBtn(id, line, detail) {
    return '<li><button type="button" class="chronicle__event" data-person="' + esc(id) + '">' +
      '<span class="chronicle__line">' + esc(line) + '</span>' +
      (detail ? '<span class="chronicle__detail">' + esc(detail) + '</span>' : '') + '</button></li>';
  }

  NS.chronicle = {
    refresh: function () {
      var box = $('#chronicleBody');
      if (!box || $('#chronicle').hidden) return;
      var r = buildEvents(), html = '', i = 0;
      while (i < r.events.length) {
        var y = r.events[i].year, group = [];
        while (i < r.events.length && r.events[i].year === y) group.push(r.events[i++]);
        var approx = group.every(function (e) { return e.approx; });
        html += '<div class="chronicle__group"><p class="chronicle__year">' + (approx ? '~' : '') + y + '</p><ul class="chronicle__events">' +
          group.map(function (e) { return eventBtn(e.id, e.line, (e.approx && !approx ? 'приблизительно · ' : '') + e.detail); }).join('') + '</ul></div>';
      }
      if (r.undated.length) {
        html += '<h3 class="chronicle__heading">Год рождения неизвестен</h3><div class="chronicle__group"><p class="chronicle__year"></p><ul class="chronicle__events">' +
          r.undated.map(function (p) { return eventBtn(p.id, p.full, [p.years, p.place].filter(Boolean).join(' · ')); }).join('') + '</ul></div>';
      }
      box.innerHTML = html;
      $$('[data-person]', box).forEach(function (b) {
        b.addEventListener('click', function () {
          App().setView('tree');
          App().select({ type: 'person', id: b.getAttribute('data-person') }, { fly: true });
        });
      });
    }
  };
})(window);
