/* Древо · модель. Переводит исходные P/UNIONS из блока drevo-data
   в persons/unions с разобранными именами, датами и связями. */
(function (root) {
  var NS = root.Drevo = root.Drevo || {};

  /* фамилия, девичья, имя, отчество */
  function parseName(full) {
    var s = String(full || '').trim(), maiden = '';
    var m = s.match(/\(([^)]+)\)/);
    if (m) { maiden = m[1].trim(); s = s.replace(m[0], ' '); }
    var parts = s.split(/\s+/).filter(Boolean);
    if (parts[0] === '-') parts[0] = '';
    return {
      surname: parts[0] || '',
      maiden: maiden,
      given: parts[1] || '',
      patronymic: parts.slice(2).join(' ')
    };
  }

  function parseSide(s) {
    s = String(s || '').replace('†', '').trim();
    if (!s || s === '?') return null;
    var y = s.match(/(\d{4})/);
    return {
      text: s,
      year: y ? +y[1] : null,
      approx: /ок\.|~|вер|\?|\//.test(s)
    };
  }

  /* Год, полная дата, приблизительная или неизвестная дата. */
  function parseDates(d) {
    var s = String(d || '').trim();
    var dagger = s.indexOf('†') >= 0;
    var parts = s.split(/\s+—\s*|\s*—\s+|—/);
    var hasDash = parts.length > 1;
    var right = hasDash ? String(parts[1] || '').replace('†', '').trim() : '';
    var death = hasDash ? parseSide(parts[1]) : null;
    return {
      birth: parseSide(parts[0]),
      death: death,
      openEnd: hasDash && !right,
      deathUnknown: hasDash && !!right && !(death && death.year),
      dagger: dagger,
      raw: s
    };
  }

  /* Жив ли человек: явная пометка, затем даты, затем поколение
     (старшие поколения без дат считаем ушедшими). */
  function isAlive(p, dt) {
    if (p.alive != null) return !!p.alive;
    if (dt.dagger || dt.death || dt.deathUnknown) return false;
    if (dt.openEnd) return true;
    if (dt.birth && dt.birth.year) return dt.birth.year > 1935;
    return p.gen <= 1;
  }

  function yearsText(dt) {
    var b = dt.birth, d = dt.death;
    var by = b && b.year ? (b.approx ? '~' : '') + b.year : '';
    var dy = d && d.year ? (d.approx ? '~' : '') + d.year : '';
    if (by && dy) return by + ' – ' + dy;
    if (by) return dt.dagger || dt.deathUnknown || d ? by + ' – ?' : 'р. ' + by;
    if (dy) return '? – ' + dy;
    return '';
  }

  function build(P, UNIONS) {
    var persons = {}, unions = {};
    Object.keys(P).forEach(function (id) {
      var p = P[id];
      var dt = parseDates(p.d);
      var nm = p.given != null ? p : p.u ? { surname: '', maiden: '', given: '', patronymic: '' } : parseName(p.n);
      persons[id] = {
        id: id,
        unknown: !!p.u,
        label: p.u ? (p.lbl || (id.slice(-2) === '_w' ? 'супруга' : 'супруг')) : null,
        full: (p.n || '').replace(/^-\s+/, ''),
        surname: nm.surname, maiden: nm.maiden, given: nm.given, patronymic: nm.patronymic,
        sex: p.g || (p.u && id.slice(-2) === '_w' ? 'f' : 'm'),
        gen: +p.gen,
        x0: +p.x || 0,
        dates: dt,
        years: yearsText(dt),
        alive: p.u ? false : isAlive(p, dt),
        place: p.pl || '',
        photo: p.img || '',
        note: p.note || '',
        src: p.src || '',
        conf: p.conf || 'unk',
        war: !!p.war,
        ego: !!p.ego,
        unions: [], parentUnion: null
      };
    });

    // id брака — по супругам: не меняется, когда соседние записи удаляются
    UNIONS.forEach(function (u, i) {
      if (!persons[u.a] || (u.b && !persons[u.b])) return;
      var id = 'u:' + u.a + '+' + (u.b || '');
      while (unions[id]) id += '*';
      var partners = u.b ? [u.a, u.b] : [u.a];
      unions[id] = {
        id: id,
        partners: partners,
        children: (u.kids || []).filter(function (k) { return persons[k]; }),
        ex: !!u.ex,
        parentsOnly: !!u.parentsOnly,
        single: !u.b,
        raw: i
      };
      partners.forEach(function (p) { persons[p].unions.push(id); });
      unions[id].children.forEach(function (c) { persons[c].parentUnion = id; });
    });

    /* Супруги, указанные только через sp, без записи в UNIONS — бездетный брак. */
    var married = function (a, b) {
      return persons[a].unions.some(function (u) { return unions[u].partners.indexOf(b) >= 0; });
    };
    Object.keys(P).forEach(function (a) {
      (P[a].sp || []).forEach(function (b) {
        if (!persons[b] || married(a, b)) return;
        var id = 'u:' + a + '+' + b;
        unions[id] = { id: id, partners: [a, b], children: [], ex: false, single: false, raw: null };
        persons[a].unions.push(id); persons[b].unions.push(id);
      });
    });

    // В старых сохранениях настройки показа берём из исходных данных.
    var defaults = root.P || {};
    Object.keys(persons).forEach(function (id) {
      var p = persons[id];
      if (p.parentUnion || p.unions.length) return;
      if (P[id].hideIfUnlinked || (defaults[id] && defaults[id].hideIfUnlinked)) delete persons[id];
    });

    var gens = Object.keys(persons).map(function (id) { return persons[id].gen; });
    return {
      persons: persons,
      unions: unions,
      minGen: gens.length ? Math.min.apply(null, gens) : 0,
      maxGen: gens.length ? Math.max.apply(null, gens) : 0
    };
  }

  /* Линия родства: все предки, все потомки и их супруги. Ключи — id людей
     и 'u:' + id брака. */
  function lineage(data, id) {
    var set = {}, stack = [id], seen = {};
    set[id] = 1;
    while (stack.length) {
      var cur = stack.pop(), pu = data.persons[cur].parentUnion;
      if (!pu) continue;
      set['u:' + pu] = 1;
      data.unions[pu].partners.forEach(function (p) { if (!set[p]) { set[p] = 1; stack.push(p); } });
    }
    stack = [id];
    while (stack.length) {
      cur = stack.pop();
      data.persons[cur].unions.forEach(function (uid) {
        var u = data.unions[uid];
        set['u:' + uid] = 1;
        u.partners.forEach(function (p) { set[p] = 1; });
        u.children.forEach(function (c) { if (!seen[c]) { seen[c] = set[c] = 1; stack.push(c); } });
      });
    }
    return set;
  }

  /* Ближайшая родня для карточки. */
  function relatives(data, id) {
    var p = data.persons[id], pu = p.parentUnion ? data.unions[p.parentUnion] : null;
    var real = function (q) { return !data.persons[q].unknown; };
    var rel = { parents: [], spouses: [], children: [], siblings: [], parentUnion: pu };
    if (pu) {
      rel.parents = pu.partners.filter(real);
      var siblings = new Set(pu.children);
      rel.parents.forEach(function (parent) {
        data.persons[parent].unions.forEach(function (uid) {
          data.unions[uid].children.forEach(function (child) { siblings.add(child); });
        });
      });
      siblings.delete(id);
      rel.siblings = Array.from(siblings);
    }
    p.unions.forEach(function (uid) {
      var u = data.unions[uid];
      if (!u.parentsOnly) {
        u.partners.forEach(function (q) { if (q !== id && real(q)) rel.spouses.push({ id: q, union: uid, ex: u.ex }); });
      }
      u.children.forEach(function (c) { if (rel.children.indexOf(c) < 0) rel.children.push(c); });
    });
    return rel;
  }

  NS.model = { build: build, lineage: lineage, relatives: relatives, parseName: parseName, parseDates: parseDates, yearsText: yearsText };
})(typeof window !== 'undefined' ? window : globalThis);
