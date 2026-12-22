/* Древо · раскладка.
   Древо растёт вверх: старшее поколение внизу (ряд 0), младшее вверху.
   1. Супруги одного поколения собираются в блок и стоят рядом.
   2. Порядок блоков в ряду: начальный — по x из исходных данных, затем
      перестановки блоков и разворот пар, пока уменьшается число
      пересечений ветвей.
   3. Координаты: учитываем связи с родителями и детьми одновременно,
      отдавая больший вес длинным ветвям. Изотоническая регрессия (PAVA)
      сохраняет минимальные зазоры между блоками. */
(function (root) {
  var NS = root.Drevo = root.Drevo || {};

  var DEFAULTS = {
    spouseGap: 16,
    siblingGap: 18,
    familyGap: 34,
    componentGap: 50,
    nodeWidth: 140,
    orderSweeps: 10,
    placeIterations: 48,
    mainGap: 26,       /* зазор между соседними главными блоками */
    mainPull: 5,       /* вес тяги главного блока к общей оси ветви */
    mainOrderW: 3      /* штраф за чужой блок между главными в ряду */
  };

  /* Изотоническая регрессия с минимальными расстояниями между центрами. */
  function pava(items) {
    var n = items.length;
    if (!n) return [];
    var c = new Array(n);
    c[0] = 0;
    for (var i = 1; i < n; i++) c[i] = c[i - 1] + items[i].s;
    var blocks = [];
    for (i = 0; i < n; i++) {
      var w = items[i].w, wt = w * (items[i].t - c[i]), cnt = 1;
      while (blocks.length && blocks[blocks.length - 1].v > wt / w) {
        var p = blocks.pop();
        w += p.w; wt += p.wt; cnt += p.n;
      }
      blocks.push({ w: w, wt: wt, n: cnt, v: wt / w });
    }
    var out = new Array(n), k = 0;
    for (var b = 0; b < blocks.length; b++) {
      for (var j = 0; j < blocks[b].n; j++, k++) out[k] = blocks[b].v + c[k];
    }
    return out;
  }

  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }

  function compute(data, options) {
    var opts = Object.assign({}, DEFAULTS, options || {});
    var persons = data.persons, unions = data.unions;
    var ids = Object.keys(persons);
    var width = opts.width || function () { return opts.nodeWidth; };
    var rowOf = function (id) { return data.maxGen - persons[id].gen; };
    var nRows = data.maxGen - data.minGen + 1;

    /* компоненты связности: отдельные семьи растут каждая из своей земли */
    var comp = {}, compMinRow = {}, cid = 0;
    ids.forEach(function (id) {
      if (comp[id] != null) return;
      var stack = [id], minR = Infinity;
      comp[id] = cid;
      while (stack.length) {
        var x = stack.pop(), nb = [];
        minR = Math.min(minR, rowOf(x));
        persons[x].unions.forEach(function (u) { nb = nb.concat(unions[u].partners, unions[u].children); });
        if (persons[x].parentUnion) nb = nb.concat(unions[persons[x].parentUnion].partners);
        nb.forEach(function (y) { if (comp[y] == null) { comp[y] = cid; stack.push(y); } });
      }
      compMinRow[cid++] = minR;
    });

    /* блоки супругов */
    var uf = {};
    var find = function (x) { while (uf[x] !== x) { uf[x] = uf[uf[x]]; x = uf[x]; } return x; };
    ids.forEach(function (id) { uf[id] = id; });
    var spouseAdj = {};
    ids.forEach(function (id) { spouseAdj[id] = []; });
    Object.keys(unions).forEach(function (uid) {
      var p = unions[uid].partners;
      if (p.length === 2 && rowOf(p[0]) === rowOf(p[1])) {
        uf[find(p[0])] = find(p[1]);
        spouseAdj[p[0]].push(p[1]); spouseAdj[p[1]].push(p[0]);
      }
    });
    var groups = {};
    ids.forEach(function (id) { (groups[find(id)] = groups[find(id)] || []).push(id); });

    var blockOf = {};
    var rows = [];
    for (var r = 0; r < nRows; r++) rows.push([]);
    Object.keys(groups).forEach(function (g, bi) {
      var ms = groups[g];
      var byX = function (a, b) { return persons[a].x0 - persons[b].x0; };
      var chain = ms.slice().sort(byX);
      var ends = ms.filter(function (m) { return spouseAdj[m].length <= 1; }).sort(byX);
      var isPath = ms.every(function (m) { return spouseAdj[m].length <= 2; }) && ends.length >= 1;
      if (ms.length > 2 && isPath) {
        chain = [ends[0]];
        var seen = {}; seen[ends[0]] = 1;
        for (var cur = ends[0]; ;) {
          var nx = spouseAdj[cur].filter(function (y) { return !seen[y]; })[0];
          if (!nx) break;
          seen[nx] = 1; chain.push(nx); cur = nx;
        }
      }
      var b = { id: 'b' + bi, row: rowOf(ms[0]), members: chain, off: {}, w: 0, x: 0, comp: comp[ms[0]] };
      b.x0 = mean(chain.map(function (m) { return persons[m].x0; }));
      chain.forEach(function (m) { blockOf[m] = b; });
      rows[b.row].push(b);
    });
    rows.forEach(function (row) { row.sort(function (a, b) { return a.x0 - b.x0; }); });

    /* Главная ветвь. Блоки, содержащие людей из
       opts.main, ставятся подряд и притягиваются к общей оси. */
    var MAIN = opts.main || null;
    var mainOf = function (b) { return !!MAIN && b.members.some(function (m) { return MAIN[m]; }); };
    /* чужих блоков между первым и последним главным блоком ряда */
    var wedge = function (row) {
      var lo = -1, hi = -1, n = 0;
      for (var i = 0; i < row.length; i++) {
        if (mainOf(row[i])) { if (lo < 0) lo = i; hi = i; n++; }
      }
      return lo < 0 ? 0 : hi - lo + 1 - n;
    };

    /* рёбра «узел брака в ряду r → ребёнок в ряду r+1» */
    var edges = rows.map(function () { return []; });
    Object.keys(unions).forEach(function (uid) {
      var u = unions[uid];
      var kr = Math.max.apply(null, u.partners.map(rowOf));
      u.children.forEach(function (c) { if (rowOf(c) === kr + 1) edges[kr].push({ u: uid, c: c }); });
    });

    /* ——— порядок ——— */
    var pos = rows.map(function () { return {}; });
    function index(r) {
      var p = pos[r] = {}, i = 0;
      rows[r].forEach(function (b) { b.members.forEach(function (m) { p[m] = i++; }); });
    }
    function parentRank(uid) {
      var ps = unions[uid].partners, sum = 0;
      for (var i = 0; i < ps.length; i++) sum += pos[rowOf(ps[i])][ps[i]];
      return sum / ps.length;
    }
    function cost(r) {
      if (r < 0 || r >= nRows - 1) return 0;
      var E = edges[r], pc = pos[r + 1], pts = [];
      for (var i = 0; i < E.length; i++) {
        pts.push([parentRank(E[i].u), pc[E[i].c]]);
      }
      var x = 0, spread = 0, groups = {};
      // братья и сёстры стоят вместе: чужие между ними — штраф
      for (i = 0; i < E.length; i++) {
        var g = groups[E[i].u] = groups[E[i].u] || { lo: Infinity, hi: -Infinity, n: 0 };
        g.lo = Math.min(g.lo, pc[E[i].c]); g.hi = Math.max(g.hi, pc[E[i].c]); g.n++;
      }
      Object.keys(groups).forEach(function (u) { var g = groups[u]; x += 0.3 * (g.hi - g.lo + 1 - g.n); });
      for (i = 0; i < pts.length; i++) {
        spread += Math.abs(pts[i][0] - pts[i][1]);
        for (var j = i + 1; j < pts.length; j++) {
          if ((pts[i][0] - pts[j][0]) * (pts[i][1] - pts[j][1]) < 0) x++;
        }
      }
      if (MAIN) x += opts.mainOrderW * (wedge(rows[r]) + wedge(rows[r + 1]));
      return x + spread * 0.01;
    }
    var local = function (r) { return cost(r - 1) + cost(r); };
    for (r = 0; r < nRows; r++) index(r);

    function improveRow(r) {
      var row = rows[r], improved = false;
      var best = local(r);
      for (var i = 0; i < row.length; i++) {
        var b = row[i];
        if (b.members.length > 1) {
          b.members.reverse(); index(r);
          var c = local(r);
          if (c < best - 1e-9) { best = c; improved = true; } else { b.members.reverse(); index(r); }
        }
        var from = row.indexOf(b), bestJ = from;
        row.splice(from, 1);
        for (var j = 0; j <= row.length; j++) {
          row.splice(j, 0, b); index(r);
          var cj = local(r);
          if (cj < best - 1e-9) { best = cj; bestJ = j; }
          row.splice(j, 1);
        }
        row.splice(bestJ, 0, b); index(r);
        if (bestJ !== from) improved = true;
      }
      return improved;
    }
    function hillClimb() {
      for (var sweep = 0; sweep < opts.orderSweeps; sweep++) {
        var any = false;
        for (var r = 0; r < nRows; r++) any = improveRow(r) || any;
        for (r = nRows - 1; r >= 0; r--) any = improveRow(r) || any;
        if (!any) break;
      }
    }
    function total() { var s = 0; for (var r = 0; r < nRows - 1; r++) s += cost(r); return s; }
    function snapshot() { return rows.map(function (row) { return row.map(function (b) { return { b: b, m: b.members.slice() }; }); }); }
    function restore(s) {
      s.forEach(function (row, r) {
        rows[r] = row.map(function (e) { e.b.members = e.m.slice(); return e.b; });
        index(r);
      });
    }

    /* Барицентры: место узла родителей в ряду ниже или детей в ряду выше,
       в долях длины ряда — у рядов разная длина. */
    var norm = function (m) { var r = rowOf(m); return pos[r][m] / Math.max(1, rows[r].reduce(function (s, b) { return s + b.members.length; }, 0) - 1); };
    var memberBary = function (m, dir) {
      var v = [];
      if (dir < 0) {
        var pu = persons[m].parentUnion;
        if (pu && unions[pu].partners.length) v.push(mean(unions[pu].partners.map(norm)));
      } else {
        persons[m].unions.forEach(function (uid) { unions[uid].children.forEach(function (c) { v.push(norm(c)); }); });
      }
      return v.length ? mean(v) : null;
    };
    function sortRow(r, dir) {
      var keyed = rows[r].map(function (b, i) {
        var vals = b.members.map(function (m) { return memberBary(m, dir); });
        var known = vals.filter(function (v) { return v != null; });
        if (b.members.length === 2 && vals[0] != null && vals[1] != null && vals[0] > vals[1]) b.members.reverse();
        return { b: b, k: known.length ? mean(known) : norm(b.members[0]), i: i };
      });
      keyed.sort(function (a, b) { return a.k - b.k || a.i - b.i; });
      rows[r] = keyed.map(function (e) { return e.b; });
      index(r);
    }

    var best = null, bestCost = Infinity;
    var consider = function () { var c = total(); if (c < bestCost - 1e-9) { bestCost = c; best = snapshot(); } };
    var start = snapshot();
    hillClimb(); consider();
    [1, -1].forEach(function (first) {
      restore(start);
      for (var it = 0; it < 24; it++) {
        var r;
        if (first > 0) { for (r = 1; r < nRows; r++) sortRow(r, -1); for (r = nRows - 2; r >= 0; r--) sortRow(r, 1); }
        else { for (r = nRows - 2; r >= 0; r--) sortRow(r, 1); for (r = 1; r < nRows; r++) sortRow(r, -1); }
        consider();
      }
      restore(best);
      hillClimb(); consider();
    });
    restore(best);
    var crossings = 0;
    for (r = 0; r < nRows - 1; r++) {
      var E = edges[r];
      for (var i = 0; i < E.length; i++) for (var j = i + 1; j < E.length; j++) {
        var ki = parentRank(E[i].u);
        var kj = parentRank(E[j].u);
        if ((ki - kj) * (pos[r + 1][E[i].c] - pos[r + 1][E[j].c]) < 0) crossings++;
      }
    }

    /* ——— координаты ——— */
    var x = {};
    rows.forEach(function (row) {
      row.forEach(function (b) {
        var cur = 0;
        b.members.forEach(function (m, i) {
          var w = width(m);
          b.off[m] = cur + w / 2;
          cur += w + (i < b.members.length - 1 ? opts.spouseGap : 0);
        });
        b.w = cur;
        b.members.forEach(function (m) { b.off[m] -= cur / 2; });
      });
    });
    function gap(a, b) {
      var bothMain = mainOf(a) && mainOf(b);
      if (a.comp !== b.comp) return bothMain ? opts.mainGap : opts.componentGap;
      var pa = {};
      a.members.forEach(function (m) { if (persons[m].parentUnion) pa[persons[m].parentUnion] = 1; });
      var sib = b.members.some(function (m) { return pa[persons[m].parentUnion]; });
      return sib ? opts.siblingGap : bothMain ? opts.mainGap : opts.familyGap;
    }
    rows.forEach(function (row) {
      if (!row.length) return;
      var cur = 0;
      row.forEach(function (b, i) {
        b.sep = i ? row[i - 1].w / 2 + gap(row[i - 1], b) + b.w / 2 : 0;
        cur += b.sep;
        b.x = cur;
      });
      var center = (cur + (row[row.length - 1].w - row[0].w) / 2) / 2;
      row.forEach(function (b) {
        b.x -= center;
        b.packedX = b.x;
        b.branches = [];
      });
    });
    function sync(row) {
      row.forEach(function (b) { b.members.forEach(function (m) { x[m] = b.x + b.off[m]; }); });
    }
    var knotX = function (uid) { return mean(unions[uid].partners.map(function (p) { return x[p]; })); };
    var longBranch = Math.max(1, opts.nodeWidth * 4);
    var compactPull = 0.1;  // слабая тяга к компактной упаковке ряда
    Object.keys(unions).forEach(function (uid) {
      var u = unions[uid];
      u.children.forEach(function (child) {
        // Сдвиг блока ребёнка меняет весь пролёт, сдвиг одного родителя — его долю.
        var coefficients = new Map([[blockOf[child], 1]]);
        u.partners.forEach(function (parent) {
          var block = blockOf[parent];
          coefficients.set(block, (coefficients.get(block) || 0) - 1 / u.partners.length);
        });
        coefficients.forEach(function (coefficient, block) {
          if (coefficient) block.branches.push({ uid: uid, child: child, coefficient: coefficient });
        });
      });
    });
    function solve(row) {
      if (!row.length) return;
      var items = row.map(function (b) {
        var w = compactPull, target = w * b.packedX;
        b.branches.forEach(function (branch) {
          var dx = x[branch.child] - knotX(branch.uid);
          var weight = branch.coefficient * branch.coefficient * (1 + Math.abs(dx) / longBranch);
          target += weight * (b.x - dx / branch.coefficient);
          w += weight;
        });
        if (mainOf(b) && mainAxis != null) {
          target += mainAxis * opts.mainPull;
          w += opts.mainPull;
        }
        return { t: target / w, w: w, s: b.sep };
      });
      var out = pava(items);
      row.forEach(function (b, i) { b.x = out[i]; });
      sync(row);
    }
    rows.forEach(sync);
    /* ось главной ветви — среднее положение её блоков в стартовой упаковке */
    var mainAxis = null;
    if (MAIN) {
      var sx = 0, sn = 0;
      rows.forEach(function (row) { row.forEach(function (b) { if (mainOf(b)) { sx += b.x; sn++; } }); });
      if (sn) mainAxis = sx / sn;
    }
    for (var it = 0; it < opts.placeIterations; it++) {
      for (r = 0; r < nRows; r++) solve(rows[r]);
      for (r = nRows - 1; r >= 0; r--) solve(rows[r]);
    }

    /* Главная ветвь — строгая вертикальная колонна: в каждом ряду
       полоса главных блоков центрируется на оси (ось — союз из
       opts.mainAxis, иначе среднее всех главных блоков). Ряд
       сдвигается целиком — порядок и зазоры сохраняются. */
    if (MAIN) {
      var ax = null, axIds = opts.mainAxis || [];
      var xs = axIds.map(function (id) { return x[id]; }).filter(function (v) { return v != null; });
      if (xs.length) ax = mean(xs);
      else if (mainAxis != null) ax = mainAxis;
      if (ax != null) {
        rows.forEach(function (row) {
          var ms = row.filter(function (b) { return mainOf(b); });
          if (!ms.length) return;
          var lo = Infinity, hi = -Infinity;
          ms.forEach(function (b) { lo = Math.min(lo, b.x - b.w / 2); hi = Math.max(hi, b.x + b.w / 2); });
          var dx = ax - (lo + hi) / 2;
          row.forEach(function (b) { b.x += dx; });
          sync(row);
        });
      }
    }

    var minX = Infinity;
    ids.forEach(function (id) { minX = Math.min(minX, x[id] - width(id) / 2); });
    var out = { persons: {}, unions: {}, rows: rows, compMinRow: compMinRow, crossings: crossings, nRows: nRows };
    ids.forEach(function (id) { out.persons[id] = { x: x[id] - minX, row: rowOf(id), comp: comp[id] }; });
    Object.keys(unions).forEach(function (uid) { out.unions[uid] = { x: knotX(uid) - minX }; });
    return out;
  }

  NS.layout = { compute: compute, pava: pava, DEFAULTS: DEFAULTS };
})(typeof window !== 'undefined' ? window : globalThis);
