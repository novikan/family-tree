/* Древо · сцена: подписи, ряды, узлы браков, стволы, ветви, земля.
   Все размеры — в мировых координатах; рисует их render. */
(function (root) {
  var NS = root.Drevo = root.Drevo || {};
  var util = NS.util;

  var SERIF = '"Source Serif 4", "Source Serif Pro", Georgia, "Times New Roman", serif';
  var SANS = '"IBM Plex Sans", "Helvetica Neue", Arial, sans-serif';
  var MONO = '"IBM Plex Mono", "SFMono-Regular", Menlo, Consolas, monospace';

  var G = {
    R: 21,
    plateGap: 9,
    mergeH: 36,
    branchZone: 94,
    attachGap: 5,
    groundDepth: 96,
    minNode: 104,
    maxNode: 176,
    platePad: 18
  };

  var STYLE = {
    name: { font: '500 16px ' + SERIF, size: 16, lh: 20, color: 'ink' },
    patronymic: { font: '400 13.5px ' + SERIF, size: 13.5, lh: 17, color: 'mute' },
    namePat: { font: '400 14px ' + SERIF, size: 14, color: 'mute' },
    surname: { font: '500 10px ' + SANS, size: 10, lh: 15, color: 'ink2', track: 1.3, upper: true },
    maiden: { font: '400 10.5px ' + SANS, size: 10.5, lh: 14, color: 'mute' },
    years: { font: '400 10.5px ' + MONO, size: 10.5, lh: 15, color: 'mute', track: 0.3 },
    place: { font: '400 10.5px ' + SANS, size: 10.5, lh: 14, color: 'mute' },
    unknown: { font: 'italic 400 14px ' + SERIF, size: 14, lh: 19, color: 'mute' }
  };

  function textWidth(measure, st, text) {
    var w = measure(st.font, text);
    if (st.track) w += st.track * Math.max(0, text.length - 1);
    return w;
  }

  function fitText(measure, st, text, maxW) {
    if (textWidth(measure, st, text) <= maxW) return text;
    var lo = 0, hi = text.length;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (textWidth(measure, st, text.slice(0, mid) + '…') <= maxW) lo = mid; else hi = mid - 1;
    }
    return text.slice(0, Math.max(1, lo)).replace(/\s+$/, '') + '…';
  }

  function shortPlace(place) { return String(place || '').split(/,|→/)[0].trim(); }

  function plateLines(person, settings, measure) {
    var lines = [];
    var maxText = G.maxNode - G.platePad;
    var push = function (kind, text, extra) {
      var st = STYLE[kind];
      var t = st.upper ? text.toUpperCase() : text;
      var line = Object.assign({ kind: kind, text: fitText(measure, st, t, maxText) }, extra || {});
      line.w = textWidth(measure, st, line.text);
      lines.push(line);
      return line;
    };
    if (person.unknown) {
      push('unknown', person.label);
      return stack(lines);
    }
    var given = person.given, sur = person.surname;
    var pat = settings.showPatronymic ? person.patronymic : '';
    if (given) {
      var wBoth = pat ? measure(STYLE.name.font, given + ' ') + measure(STYLE.namePat.font, pat) : 0;
      if (pat && wBoth <= maxText - 6) lines.push({ kind: 'name', text: given, pat: pat, w: wBoth });
      else { push('name', given); if (pat) push('patronymic', pat); }
      if (sur) push('surname', sur);
    } else if (sur) {
      push('name', sur);
    } else {
      push('unknown', 'Имя неизвестно');
    }
    if (person.maiden && person.maiden.toLowerCase() !== sur.toLowerCase()) push('maiden', 'урожд. ' + person.maiden);
    if (settings.showYears && person.years) push('years', person.years);
    if (settings.showPlaces && person.place) {
      var pl = shortPlace(person.place);
      if (pl) push('place', pl);
    }
    return stack(lines);
  }

  function stack(lines) {
    var h = 0;
    lines.forEach(function (ln) {
      var st = STYLE[ln.kind];
      ln.y = h + st.lh * 0.78;
      h += st.lh;
    });
    return { lines: lines, h: h };
  }

  /* Сколько у человека кровных потомков — толщина ветвей. */
  function massOf(data) {
    var memo = {};
    Object.keys(data.persons).forEach(function (id) {
      var seen = {}, st = [id], n = 0;
      while (st.length) {
        var x = st.pop();
        data.persons[x].unions.forEach(function (uid) {
          data.unions[uid].children.forEach(function (c) { if (!seen[c]) { seen[c] = 1; n++; st.push(c); } });
        });
      }
      memo[id] = n;
    });
    return memo;
  }

  function branchWidth(mass) { return util.clamp(1.7 + 1.18 * Math.sqrt(mass + 1), 2.2, 13); }

  function initials(p) {
    if (p.unknown) return '';
    return ((p.given || '').charAt(0) + (p.surname || '').charAt(0)).toUpperCase();
  }

  /* Листья вдоль ветви: место, сторона, размер, оттенок, задержка роста. */
  function makeLeaves(id, len, width, opts) {
    var r = util.rng(id);
    var count = util.clamp(Math.round(len / (opts.spacing || 34)), opts.min != null ? opts.min : 1, opts.max || 8);
    var leaves = [];
    var side = r() < 0.5 ? -1 : 1;
    var from = opts.from != null ? opts.from : 0.2, to = opts.to != null ? opts.to : 0.9;
    for (var i = 0; i < count; i++) {
      var t = from + (to - from) * ((i + 0.5) / count) + (r() - 0.5) * 0.08;
      leaves.push({
        t: util.clamp(t, 0.05, 0.97),
        side: side,
        size: (opts.size || 9) * (0.72 + r() * 0.55) * (0.85 + Math.min(width, 10) * 0.03),
        angle: (32 + r() * 30) * Math.PI / 180,
        tone: Math.floor(r() * 5),
        curl: (r() - 0.5) * 0.5,
        delay: r() * 0.25
      });
      side = -side;
      if (r() < 0.22) side = -side;
    }
    return leaves;
  }

  /* Боковые веточки с пучком листьев на конце. */
  function makeTwigs(id, len, width) {
    var r = util.rng('tw:' + id);
    var count = len < 70 ? 0 : Math.min(3, Math.floor(len / 85) + (r() < 0.5 ? 0 : 1));
    var twigs = [];
    var side = r() < 0.5 ? -1 : 1;
    for (var i = 0; i < count; i++) {
      var t = 0.24 + (0.62 - 0.24) * ((i + 0.5) / Math.max(1, count)) + (r() - 0.5) * 0.08;
      var leaves = [], n = 3 + Math.floor(r() * 3);
      for (var j = 0; j < n; j++) {
        leaves.push({
          spread: (j / (n - 1 || 1) - 0.5) * 1.9 + (r() - 0.5) * 0.3,
          size: 8 + r() * 5,
          tone: Math.floor(r() * 5),
          along: j === 0 && r() < 0.7 ? 0.55 : 1
        });
      }
      twigs.push({
        t: util.clamp(t, 0.15, 0.7),
        side: side,
        angle: (38 + r() * 26) * Math.PI / 180,
        len: 20 + r() * 18 + Math.min(width, 8) * 1.2,
        bend: 0.25 + r() * 0.35,
        w: Math.max(0.9, width * 0.32),
        leaves: leaves
      });
      side = -side;
    }
    return twigs;
  }

  function makeRoots(seed, width) {
    var r = util.rng(seed);
    var n = 3 + Math.floor(r() * 3);
    var roots = [];
    for (var i = 0; i < n; i++) {
      var dir = (i / (n - 1 || 1)) * 2 - 1 + (r() - 0.5) * 0.35;
      roots.push({
        dx: dir * (26 + r() * 46 + width * 2.2),
        dy: 22 + r() * 38,
        bend: (r() - 0.5) * 18,
        w: Math.max(1, width * (0.28 + r() * 0.3))
      });
    }
    return roots;
  }

  function approxLen(c) {
    var len = 0, prev = c.p0;
    for (var i = 1; i <= 12; i++) {
      var pt = util.bezierPoint(c.p0, c.p1, c.p2, c.p3, i / 12);
      len += Math.hypot(pt.x - prev.x, pt.y - prev.y);
      prev = pt;
    }
    return len;
  }

  function build(data, opts) {
    opts = opts || {};
    var settings = Object.assign({ showPatronymic: true, showYears: true, showPlaces: false }, opts.settings || {});
    var measure = opts.measure || function (font, text) {
      var m = /(\d+(?:\.\d+)?)px/.exec(font);
      return text.length * (m ? +m[1] : 14) * 0.56;
    };
    var mass = massOf(data);

    var nodes = {};
    Object.keys(data.persons).forEach(function (id) {
      var person = data.persons[id];
      var plate = plateLines(person, settings, measure);
      var w = person.unknown ? 84 : G.minNode;
      plate.lines.forEach(function (ln) { w = Math.max(w, ln.w + G.platePad); });
      nodes[id] = {
        id: id, person: person, plate: plate, w: Math.min(G.maxNode, Math.ceil(w)), r: person.unknown ? 15 : G.R,
        dead: !person.alive, unknown: person.unknown, mass: mass[id], hasParents: !!person.parentUnion,
        initials: initials(person), photo: person.photo,
        x: 0, y: 0, row: 0, comp: 0
      };
    });

    var L = NS.layout.compute(data, { width: function (id) { return nodes[id].w; }, orderSweeps: Object.keys(nodes).length>200?0:10, main: opts.main, mainAxis: opts.mainAxis });

    // высота рядов — по самым высоким подписям
    var plateH = [];
    Object.keys(nodes).forEach(function (id) {
      var r = L.persons[id].row;
      plateH[r] = Math.max(plateH[r] || 0, nodes[id].plate.h);
    });
    var rowY = [0];
    for (var r = 1; r < L.nRows; r++) {
      rowY[r] = rowY[r - 1] - (G.R + G.mergeH + G.branchZone + G.attachGap + (plateH[r] || 0) + G.plateGap + G.R);
    }
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id], lp = L.persons[id];
      n.x = lp.x; n.row = lp.row; n.y = rowY[lp.row]; n.comp = lp.comp;
    });

    /* «Своя семья» — кровная линия: дети связаны с отцом (или с единственным
       известным родителем). Старший ряд рода считаем внутри неё, а не во всём
       связном дереве: иначе углубление одной линии лишает земли основателей прочих фамилий. Пришедшая в род
       жена кровной линии не имеет — растёт от брака либо разделяет ствол
       с мужем-основателем. */
    var lineAdj = {};
    Object.keys(nodes).forEach(function (id) { lineAdj[id] = []; });
    Object.keys(data.unions).forEach(function (uid) {
      var u = data.unions[uid];
      var male = u.partners.filter(function (p) { return data.persons[p].sex !== 'f'; })[0] || u.partners[0];
      if (male) u.children.forEach(function (c) { lineAdj[male].push(c); lineAdj[c].push(male); });
    });
    var lineMinRow = {}, lineSize = {}, lcomp = {}, lc = 0;
    Object.keys(nodes).forEach(function (id) {
      if (lcomp[id] != null) return;
      var st = [id], mr = Infinity, sz = 0;
      lcomp[id] = lc;
      while (st.length) {
        var x = st.pop();
        mr = Math.min(mr, nodes[x].row); sz++;
        lineAdj[x].forEach(function (y) { if (lcomp[y] == null) { lcomp[y] = lc; st.push(y); } });
      }
      lineMinRow[lc] = mr; lineSize[lc] = sz; lc++;
    });
    var lineRowOf = function (id) { return lineMinRow[lcomp[id]]; };
    var partnerHasParents = function (id) {
      return nodes[id].person.unions.some(function (uid) {
        var u = data.unions[uid];
        return u.partners.some(function (p) { return p !== id && nodes[p] && nodes[p].hasParents; });
      });
    };
    var isBloodFounder = function (id) {
      var n = nodes[id];
      return !n.hasParents && !n.unknown && lineSize[lcomp[id]] > 1 && n.row - lineRowOf(id) <= 1 && !partnerHasParents(id);
    };

    var knots = {}, stems = [], branches = [], groundStems = [];
    Object.keys(data.unions).forEach(function (uid) {
      var u = data.unions[uid];
      var kMass = 0;
      u.children.forEach(function (c) { kMass += (mass[c] || 0) + 1; });
      var top = Math.min.apply(null, u.partners.map(function (p) { return nodes[p].y; }));
      knots[uid] = {
        id: uid, x: L.unions[uid].x, y: top - G.R - G.mergeH,
        partners: u.partners.slice(), children: u.children.slice(), mass: kMass,
        hasTwo: u.partners.length === 2 && !u.parentsOnly, ex: u.ex
      };
      var sw = util.clamp(1.4 + 0.95 * Math.sqrt(kMass + 1), 1.8, 10);
      u.partners.forEach(function (p) {
        var own = nodes[p].hasParents || nodes[p].row === lineRowOf(p);
        stems.push({
          id: 's:' + uid + ':' + p, union: uid, person: p, phantom: nodes[p].unknown,
          w0: sw * (own ? 1 : 0.78), w1: sw * 0.86
        });
      });
      u.children.forEach(function (c) {
        var bw = branchWidth(mass[c] || 0);
        branches.push({ id: 'b:' + uid + ':' + c, union: uid, child: c, w0: bw, w1: Math.max(1.4, bw * 0.52) });
      });
    });

    // основатели двух верхних рядов своей семьи растут из земли
    var isGroundFounder = function (id) {
      var n = nodes[id];
      if (n.hasParents || n.unknown) return false;
      if (isBloodFounder(id) || n.row === L.compMinRow[n.comp]) return true;
      // пришедшая в род жена разделяет ствол с мужем-основателем
      return n.person.unions.some(function (uid) {
        var u = data.unions[uid];
        if (u.partners.length !== 2) return false;
        var other = u.partners[0] === id ? u.partners[1] : u.partners[0];
        return nodes[other] && isBloodFounder(other);
      });
    };
    var lowestPlate = 0;
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id];
      if (isGroundFounder(id)) lowestPlate = Math.max(lowestPlate, n.y + G.R + G.plateGap + n.plate.h + G.attachGap);
    });
    var groundY = lowestPlate + G.groundDepth;
    Object.keys(nodes).forEach(function (id) {
      if (!isGroundFounder(id)) return;
      var n = nodes[id], rnd = util.rng('g:' + id);
      var tw = util.clamp(2.6 + 1.25 * Math.sqrt(n.mass + 1), 3, 15);
      var jitter = (rnd() - 0.5) * 26;
      // супруги-основатели выходят из земли одним стволом
      n.person.unions.some(function (uid) {
        var u = data.unions[uid];
        if (u.partners.length !== 2) return false;
        var other = u.partners[0] === id ? u.partners[1] : u.partners[0];
        if (!isGroundFounder(other) && !nodes[other].unknown) return false;
        var center = (nodes[other].x + n.x) / 2;
        jitter = (center - n.x) * 0.86 + (n.x < center ? -3 : 3);
        return true;
      });
      groundStems.push({
        id: 'g:' + id, person: id, w0: tw, w1: Math.max(1.8, tw * 0.62), jitter: jitter,
        roots: makeRoots('r:' + id, tw)
      });
    });

    // молодые побеги: живые без детей и бездетные пары, где кто-то жив
    var sprouts = [];
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id];
      if (n.dead || n.unknown) return;
      var us = n.person.unions.map(function (uid) { return data.unions[uid]; });
      if (us.some(function (u) { return u.children.length; })) return;
      if (!us.some(function (u) { return u.partners.length === 2; })) sprouts.push({ id: 'sp:' + id, person: id, union: null });
    });
    Object.keys(knots).forEach(function (uid) {
      var kn = knots[uid];
      if (kn.children.length || !kn.hasTwo) return;
      if (kn.partners.some(function (p) { return !nodes[p].dead && !nodes[p].unknown; })) sprouts.push({ id: 'sp:' + uid, person: null, union: uid });
    });

    var scene = {
      nodes: nodes, knots: knots, stems: stems, branches: branches, groundStems: groundStems, sprouts: sprouts,
      groundY: groundY, rowY: rowY, nRows: L.nRows, layout: L, settings: settings, G: G, STYLE: STYLE
    };
    // листья зависят от длины ветви — считаем по готовой геометрии
    var geo = geometry(scene);
    branches.forEach(function (b) {
      var len = approxLen(geo.branch(b));
      b.leaves = makeLeaves(b.id, len, b.w0, { spacing: 23, max: 12, from: 0.12, to: 0.93, size: 11 });
      b.twigs = makeTwigs(b.id, len, b.w0);
    });
    groundStems.forEach(function (gs) {
      var len = approxLen(geo.ground(gs));
      gs.leaves = makeLeaves(gs.id, len, gs.w0, { spacing: 24, max: 6, from: 0.3, to: 0.92, size: 11 });
      gs.twigs = makeTwigs(gs.id, len * 0.8, gs.w0);
    });
    stems.forEach(function (s) {
      s.leaves = s.phantom ? [] : makeLeaves(s.id, 44, s.w0, { spacing: 22, min: 1, max: 2, from: 0.35, to: 0.75, size: 8.5 });
    });
    // крупные имена для обзора издалека
    var rows = {};
    Object.keys(nodes).forEach(function (id) {
      nodes[id].overview = overviewLabel(nodes[id].person, measure);
      (rows[nodes[id].row] = rows[nodes[id].row] || []).push(nodes[id]);
    });
    scene.overview = {
      rows: Object.keys(rows).map(function (r) { return rows[r].sort(function (a, b) { return a.x - b.x; }); }),
      cache: {}
    };
    scene.overview.fit = overviewFit(scene);
    scene.bounds = computeBounds(scene);
    return scene;
  }

  /* Имена для обзора: все одного размера и на одной линии. Размер один на
     всё древо — самый крупный, при котором соседние имена в ряду
     расходятся, сдвинувшись от своих медальонов не дальше OV.shift.
     Ширины — в долях размера шрифта, раскладка считается один раз. */
  var OV = { min: 10, max: 34, gap: 0.6, pad: 0.2, shift: 26, wrap: 6, line: 1.08 };

  function overviewFont(italic, size) { return (italic ? 'italic 400 ' : '500 ') + size + 'px ' + SERIF; }

  function overviewLabel(person, measure) {
    var text = person.unknown ? person.label : (person.given || person.surname || person.patronymic);
    var italic = person.unknown || !text;
    if (!text) text = 'Имя неизвестно';
    var em = function (t) { return measure(overviewFont(italic, 16), t) / 16; };
    var lines = [text], a = em(text);
    if (!italic && a > OV.wrap) {
      var re = /[\s-]+/g, m;
      while ((m = re.exec(text))) {
        var head = text.slice(0, m.index) + (m[0] === '-' ? '-' : '');
        var tail = text.slice(m.index + m[0].length);
        if (!head.replace('-', '') || !tail) continue;
        var w = Math.max(em(head), em(tail));
        if (w < a) { a = w; lines = [head, tail]; }
      }
    }
    return { lines: lines, italic: italic, a: a };
  }

  /* Сдвиги подписей для размера size: в каждом ряду — ближайшая
     к медальонам расстановка без наложений (PAVA). */
  function overviewOffsets(scene, size) {
    var key = size.toFixed(2), ov = scene.overview;
    if (ov.cache[key]) return ov.cache[key];
    var out = { dx: {}, max: 0 };
    ov.rows.forEach(function (row) {
      var xs = NS.layout.pava(row.map(function (n, i) {
        return { t: n.x, s: i ? size * ((row[i - 1].overview.a + n.overview.a) / 2 + OV.gap) : 0, w: 1 };
      }));
      row.forEach(function (n, i) {
        var d = xs[i] - n.x;
        out.dx[n.id] = d;
        out.max = Math.max(out.max, Math.abs(d));
      });
    });
    if (Object.keys(ov.cache).length > 64) ov.cache = {};
    ov.cache[key] = out;
    return out;
  }

  function overviewFit(scene) {
    var probe = function (s) { return overviewOffsets(scene, s).max <= OV.shift; };
    if (probe(OV.max)) return OV.max;
    var lo = OV.min, hi = OV.max;
    for (var i = 0; i < 18; i++) {
      var mid = (lo + hi) / 2;
      if (probe(mid)) lo = mid; else hi = mid;
    }
    scene.overview.cache = {};
    return Math.floor(lo * 4) / 4;
  }

  function nodeBox(scene, id) {
    var n = scene.nodes[id];
    return { x0: n.x - n.w / 2, y0: n.y - n.r - 8, x1: n.x + n.w / 2, y1: n.y + G.R + G.plateGap + n.plate.h };
  }

  function computeBounds(scene) {
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    var grow = function (x0, y0, x1, y1) {
      b.x0 = Math.min(b.x0, x0); b.y0 = Math.min(b.y0, y0);
      b.x1 = Math.max(b.x1, x1); b.y1 = Math.max(b.y1, y1);
    };
    Object.keys(scene.nodes).forEach(function (id) { var bx = nodeBox(scene, id); grow(bx.x0, bx.y0 - 38, bx.x1, bx.y1); });
    Object.keys(scene.knots).forEach(function (uid) { var k = scene.knots[uid]; grow(k.x - 20, k.y - 30, k.x + 20, k.y + 10); });
    if (scene.groundStems.length) grow(b.x0, b.y0, b.x1, scene.groundY + 70);
    if (!isFinite(b.x0)) b = { x0: -200, y0: -200, x1: 200, y1: 200 };
    return b;
  }

  /* Кривые ветвей по текущим позициям узлов. pos(id) может вернуть
     промежуточные координаты во время перестройки. */
  function geometry(scene, pos) {
    var nodes = scene.nodes, knots = scene.knots;
    var P = pos || function (id) { var n = nodes[id]; return { x: n.x, y: n.y }; };
    var K = function (uid) {
      var k = knots[uid];
      if (!pos) return { x: k.x, y: k.y };
      var xs = 0, top = Infinity;
      k.partners.forEach(function (p) { var q = P(p); xs += q.x; top = Math.min(top, q.y); });
      return { x: xs / k.partners.length, y: top - G.R - G.mergeH };
    };
    function attach(id) {
      var n = nodes[id], q = P(id);
      return { x: q.x, y: q.y + G.R + G.plateGap + n.plate.h + G.attachGap };
    }
    return {
      knot: K,
      node: P,
      attach: attach,
      branch: function (b) {
        var p0 = K(b.union), p3 = attach(b.child);
        var k = Math.max(Math.abs(p0.y - p3.y) * 0.52, 42);
        return { p0: p0, p1: { x: p0.x, y: p0.y - k }, p2: { x: p3.x, y: p3.y + k }, p3: p3 };
      },
      stem: function (s) {
        var p3 = K(s.union), n = nodes[s.person], q = P(s.person);
        var p0 = { x: q.x, y: q.y - n.r };
        var h = Math.max(8, p0.y - p3.y);
        return {
          p0: p0,
          p1: { x: p0.x, y: p0.y - h * 0.62 },
          p2: { x: p3.x + (p0.x - p3.x) * 0.2, y: p3.y + h * 0.2 },
          p3: p3
        };
      },
      ground: function (gs) {
        var p3 = attach(gs.person);
        var p0 = { x: p3.x + gs.jitter, y: scene.groundY };
        var h = p0.y - p3.y;
        return { p0: p0, p1: { x: p0.x, y: p0.y - h * 0.45 }, p2: { x: p3.x, y: p3.y + h * 0.4 }, p3: p3 };
      }
    };
  }

  /* Порядок роста для вступительной анимации: от земли вверх, ряд за рядом.
     Люди без родителей в древе (супруги «со стороны») распускаются вместе
     со своей парой или со своим поколением, а не раньше. */
  function growthSchedule(scene) {
    var sched = {};
    var set = function (id, start, dur) { sched[id] = { start: start, dur: dur }; };
    var nodes = scene.nodes;
    var T = { ground: 0.75, bloom: 0.4, stem: 0.45, knot: 0.3, branch: 0.7, text: 0.45 };
    var minX = scene.bounds.x0, spanX = Math.max(1, scene.bounds.x1 - scene.bounds.x0);
    var bloom = {}, ground = {}, rows = {}, spouses = {}, knotsByRow = {};
    scene.groundStems.forEach(function (g) { ground[g.person] = g; });
    Object.keys(nodes).forEach(function (id) { (rows[nodes[id].row] = rows[nodes[id].row] || []).push(id); });
    Object.keys(scene.knots).forEach(function (uid) {
      var k = scene.knots[uid];
      var r = Math.max.apply(null, k.partners.map(function (p) { return nodes[p].row; }));
      (knotsByRow[r] = knotsByRow[r] || []).push(uid);
      k.partners.forEach(function (p) {
        spouses[p] = (spouses[p] || []).concat(k.partners.filter(function (q) { return q !== p; }));
      });
    });
    function bloomAt(id, start) {
      set('n:' + id, start, T.bloom);
      set('t:' + id, start + T.bloom * 0.6, T.text);
      bloom[id] = start + T.bloom;
    }
    var prevRowEnd = 0;
    for (var r = 0; r < scene.nRows; r++) {
      var ids = (rows[r] || []).slice().sort(function (a, b) { return nodes[a].x - nodes[b].x; });
      // основатели: ствол из земли, волна слева направо
      ids.forEach(function (id) {
        if (!ground[id]) return;
        var start = ((nodes[id].x - minX) / spanX) * 0.35;
        set(ground[id].id, start, T.ground);
        bloomAt(id, start + T.ground * 0.85);
      });
      var known = ids.filter(function (id) { return bloom[id] != null; }).map(function (id) { return bloom[id] - T.bloom; });
      var base = known.length ? Math.min.apply(null, known) : prevRowEnd;
      ids.forEach(function (id) {
        if (bloom[id] != null) return;
        var st = (spouses[id] || []).filter(function (q) { return bloom[q] != null; }).map(function (q) { return bloom[q] - T.bloom; });
        bloomAt(id, st.length ? Math.max.apply(null, st) + 0.1 : base);
      });
      var rowEnd = prevRowEnd;
      ids.forEach(function (id) { rowEnd = Math.max(rowEnd, bloom[id]); });
      // стебли супругов сходятся в узел, из узла веером — ветви к детям
      (knotsByRow[r] || []).forEach(function (uid) {
        var k = scene.knots[uid];
        var t = Math.max.apply(null, k.partners.map(function (p) { return bloom[p] != null ? bloom[p] : base; }));
        k.partners.forEach(function (p) { set('s:' + uid + ':' + p, t, T.stem); });
        set('k:' + uid, t + T.stem * 0.8, T.knot);
        var kt = t + T.stem * 0.8 + T.knot * 0.5;
        k.children.slice().sort(function (a, b) { return nodes[a].x - nodes[b].x; }).forEach(function (c, i) {
          var s0 = kt + i * 0.05;
          set('b:' + uid + ':' + c, s0, T.branch);
          if (bloom[c] == null) bloomAt(c, s0 + T.branch * 0.88);
        });
      });
      prevRowEnd = rowEnd;
    }
    scene.sprouts.forEach(function (sp) {
      var t = sp.person ? (bloom[sp.person] || 0) : (sched['k:' + sp.union] ? sched['k:' + sp.union].start + T.knot : 0);
      set(sp.id, t, 0.6);
    });
    // весь рост укладывается в несколько секунд, сколько бы ни было поколений
    var total = 0, maxTotal = 5.2;
    Object.keys(sched).forEach(function (id) { total = Math.max(total, sched[id].start + sched[id].dur); });
    if (total > maxTotal) {
      var f = maxTotal / total;
      Object.keys(sched).forEach(function (id) { sched[id].start *= f; sched[id].dur *= Math.max(f, 0.6); });
      total = maxTotal;
    }
    return { map: sched, total: total };
  }

  NS.scene = {
    build: build, geometry: geometry, nodeBox: nodeBox, growthSchedule: growthSchedule,
    overviewOffsets: overviewOffsets, overviewFont: overviewFont,
    OV: OV, STYLE: STYLE, G: G, SERIF: SERIF, SANS: SANS, MONO: MONO
  };
})(typeof window !== 'undefined' ? window : globalThis);
