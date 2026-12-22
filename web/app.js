/* Древо · приложение: данные → сцена → кадр, камера и управление.
   Кадры рисуются в requestAnimationFrame, только когда идёт анимация
   или что-то изменилось (App.dirty). */
(function (root) {
  var NS = root.Drevo;
  var util = NS.util, now = util.now;
  var $ = function (s) { return document.querySelector(s); };
  var reducedMotion = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var App = NS.app = {
    data: null, scene: null, settings: null, renderer: null,
    reveal: new NS.render.RevealState({}, 1),
    anim: { cam: null, inertia: null, revealT0: null, transition: null, hl: null },
    selection: null, lineage: null, mainLineage: null, hlAmount: 0, showLineage: true,
    dirty: true
  };

  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    return n + ' ' + (m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many);
  }

  /* ——— Сцена и анимация роста ——— */

  function elementIds(scene) {
    var ids = {};
    Object.keys(scene.nodes).forEach(function (id) { ids['n:' + id] = 1; ids['t:' + id] = 1; });
    Object.keys(scene.knots).forEach(function (id) { ids['k:' + id] = 1; });
    [scene.stems, scene.branches, scene.groundStems, scene.sprouts].forEach(function (list) {
      list.forEach(function (e) { ids[e.id] = 1; });
    });
    return ids;
  }

  function currentPositions() {
    var pos = {}, s = App.scene, tr = App.anim.transition;
    if (s) Object.keys(s.nodes).forEach(function (id) { pos[id] = tr ? tr.pos(id) : { x: s.nodes[id].x, y: s.nodes[id].y }; });
    return pos;
  }

  /* opts.intro — древо прорастает с нуля; иначе люди плавно переезжают
     на новые места, а новое прорастает в естественном порядке. */
  function rebuild(opts) {
    opts = opts || {};
    var prev = App.scene;
    var prevPos = prev ? currentPositions() : null;
    var prevIds = prev ? elementIds(prev) : null;
    App.scene = NS.scene.build(App.data, { measure: NS.render.measure, settings: App.settings, main: App.mainLineage, mainAxis: root.DREVO_MAIN });
    App.renderer.scene = App.scene;
    if (opts.intro && !reducedMotion) {
      App.reveal = new NS.render.RevealState(NS.scene.growthSchedule(App.scene).map, 1);
      App.anim.revealT0 = now() + 0.25;
      App.reveal.t = -0.25;
      App.anim.transition = null;
    } else if (prev && opts.animate !== false && !reducedMotion) {
      startTransition(prevPos, prevIds);
    } else {
      App.reveal = new NS.render.RevealState({}, 1);
      App.anim.revealT0 = null;
      App.anim.transition = null;
    }
    App.dirty = true;
  }

  function startTransition(from, prevIds) {
    var s = App.scene, t0 = now(), dur = 0.8;
    var pos = function (id) {
      var n = s.nodes[id], f = from[id];
      if (!f) return { x: n.x, y: n.y };
      var e = util.ease.inOutCubic(util.clamp((now() - t0) / dur, 0, 1));
      return { x: f.x + (n.x - f.x) * e, y: f.y + (n.y - f.y) * e };
    };
    App.anim.transition = { t0: t0, dur: dur, pos: pos };
    var g = NS.scene.growthSchedule(s).map;
    var fresh = Object.keys(elementIds(s)).filter(function (id) { return !prevIds[id]; });
    var map = {};
    if (fresh.length) {
      var minStart = Infinity;
      fresh.forEach(function (id) { if (g[id]) minStart = Math.min(minStart, g[id].start); });
      if (!isFinite(minStart)) minStart = 0;
      fresh.forEach(function (id) {
        var e = g[id] || { start: minStart, dur: 0.5 };
        map[id] = { start: 0.45 + (e.start - minStart) * 1.25, dur: Math.max(0.35, e.dur * 1.3) };
      });
    }
    App.reveal = new NS.render.RevealState(map, 1);
    App.reveal.t = 0;
    App.anim.revealT0 = now();
  }

  function regrow() {
    select(null);
    fitAll(true);
    rebuild({ intro: true });
  }

  /* ——— Камера ——— */

  /* Траектория ван Вейка — Нуйя: на длинных перелётах камера плавно
     отъезжает и снова приближается. */
  function interpolateZoom(p0, p1) {
    var rho = Math.SQRT2, rho2 = 2, rho4 = 4;
    var ux0 = p0[0], uy0 = p0[1], w0 = p0[2], ux1 = p1[0], uy1 = p1[1], w1 = p1[2];
    var dx = ux1 - ux0, dy = uy1 - uy0, d2 = dx * dx + dy * dy, i, S;
    var cosh = function (x) { return ((x = Math.exp(x)) + 1 / x) / 2; };
    var sinh = function (x) { return ((x = Math.exp(x)) - 1 / x) / 2; };
    var tanh = function (x) { return ((x = Math.exp(2 * x)) - 1) / (x + 1); };
    if (d2 < 1e-12) {
      S = Math.log(w1 / w0) / rho;
      i = function (t) { return [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(rho * t * S)]; };
    } else {
      var d1 = Math.sqrt(d2);
      var b0 = (w1 * w1 - w0 * w0 + rho4 * d2) / (2 * w0 * rho2 * d1);
      var b1 = (w1 * w1 - w0 * w0 - rho4 * d2) / (2 * w1 * rho2 * d1);
      var r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
      var r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
      S = (r1 - r0) / rho;
      i = function (t) {
        var s = t * S, coshr0 = cosh(r0);
        var u = w0 / (rho2 * d1) * (coshr0 * tanh(rho * s + r0) - sinh(r0));
        return [ux0 + u * dx, uy0 + u * dy, w0 * coshr0 / cosh(rho * s + r0)];
      };
    }
    i.duration = Math.abs(S) * 1000 * rho / Math.SQRT2;
    return i;
  }

  /* Открытая панель закрывает часть сцены: справа на широком экране,
     снизу на узком. Камера центрирует в оставшейся части. */
  function insets() {
    var ins = { right: 0, bottom: 0 }, panel = $('#panel');
    if (panel && !panel.hidden) {
      if (root.innerWidth <= 760) ins.bottom = panel.getBoundingClientRect().height || root.innerHeight * 0.72;
      else ins.right = panel.getBoundingClientRect().width || 440;
    }
    return ins;
  }

  function camForPoint(wx, wy, k, ins) {
    var r = App.renderer;
    ins = ins || insets();
    var sx = (r.w - ins.right) / 2, sy = (r.h - ins.bottom) / 2;
    return { x: wx - (sx - r.w / 2) / k, y: wy - (sy - r.h / 2) / k, k: k };
  }

  function fitCam(bounds, pad, ins) {
    var r = App.renderer;
    ins = ins || insets();
    pad = pad == null ? 48 : pad;
    var bw = Math.max(1, bounds.x1 - bounds.x0), bh = Math.max(1, bounds.y1 - bounds.y0);
    var k = util.clamp(Math.min((r.w - ins.right - pad * 2) / bw, (r.h - ins.bottom - pad * 2) / bh), 0.001, 1.65);
    return camForPoint((bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2, k, ins);
  }

  function flyTo(target, opts) {
    opts = opts || {};
    var r = App.renderer, from = r.cam, W = r.w;
    App.anim.inertia = null;
    if (reducedMotion || opts.instant) {
      r.cam = { x: target.x, y: target.y, k: target.k };
      App.anim.cam = null;
      App.dirty = true;
      return;
    }
    var i = interpolateZoom([from.x, from.y, W / from.k], [target.x, target.y, W / target.k]);
    var dur = opts.duration || util.clamp(i.duration / 1000 * 0.85, 0.45, 1.7);
    App.anim.cam = { i: i, t0: now(), dur: dur, W: W, ease: opts.ease || util.ease.inOutCubic };
  }

  function stepCamera(t) {
    var a = App.anim.cam;
    if (!a) return false;
    var p = util.clamp((t - a.t0) / a.dur, 0, 1);
    var v = a.i(a.ease(p));
    App.renderer.cam = { x: v[0], y: v[1], k: a.W / v[2] };
    if (p >= 1) {
      if (overviewCamera === a) overviewCamera = App.renderer.cam;
      App.anim.cam = null;
    }
    return true;
  }

  function zoomLimits() {
    var fit = App.scene ? fitCam(App.scene.bounds, 30, { right: 0, bottom: 0 }).k : 0.3;
    return { min: Math.min(0.12, fit * 0.6), max: 2.6 };
  }

  /* Масштаб вокруг точки экрана: точка под курсором остаётся на месте. */
  function zoomAt(sx, sy, factor, animate) {
    var r = App.renderer, lim = zoomLimits();
    var k2 = util.clamp(r.cam.k * factor, lim.min, lim.max);
    var w = r.screenToWorld(sx, sy);
    var target = { x: w.x - (sx - r.w / 2) / k2, y: w.y - (sy - r.h / 2) / k2, k: k2 };
    if (animate) flyTo(target, { duration: 0.35, ease: util.ease.outCubic });
    else { r.cam = target; App.anim.cam = null; App.dirty = true; }
  }

  // Ручное перемещение и зум заменяют объект камеры, снимая автоподгонку.
  var overviewCamera = null;
  function fitAll(animate) {
    if (!App.scene) return;
    var target = fitCam(App.scene.bounds, 44);
    flyTo(target, { instant: !animate });
    overviewCamera = App.anim.cam || App.renderer.cam;
  }

  function resizeView() {
    var r = App.renderer;
    if (!r.canvas.clientWidth || !r.canvas.clientHeight || !r.resize()) return;
    if (overviewCamera === (App.anim.cam || r.cam)) fitAll(false);
    else if (App.selection) ensureVisible(App.selection);
    App.dirty = true;
  }

  function focusPerson(id, opts) {
    var n = App.scene && App.scene.nodes[id];
    if (!n) return;
    var k = Math.min(Math.max(App.renderer.cam.k, (opts && opts.k) || 0.85), 1.25);
    flyTo(camForPoint(n.x, n.y + 30, k), opts);
  }

  function selectionPoint(sel) {
    if (!App.scene || !sel) return null;
    return sel.type === 'person' ? App.scene.nodes[sel.id] : App.scene.knots[sel.id];
  }

  /* Если выбранное под панелью или у края — сдвигаем камеру, не меняя масштаба. */
  function ensureVisible(sel) {
    var pt = selectionPoint(sel);
    if (!pt) return;
    var r = App.renderer, ins = insets(), s = r.worldToScreen(pt.x, pt.y), m = 56;
    if (!(s.x > m && s.x < r.w - ins.right - m && s.y > m && s.y < r.h - ins.bottom - m)) {
      flyTo(camForPoint(pt.x, pt.y + 30, r.cam.k), { duration: 0.6 });
    }
  }

  /* Подсветка линии родства: всё остальное плавно приглушается. */
  function setLineageFor(id) {
    var on = !!(id && App.showLineage && App.data.persons[id]);
    if (on) App.lineage = NS.model.lineage(App.data, id);
    App.anim.hl = { from: App.hlAmount, to: on ? 1 : 0, t0: now(), dur: 0.35 };
    App.dirty = true;
  }
  /* Постоянная «главная» ветвь — объединение линий
     родства людей из root.DREVO_MAIN — остальные ветви приглушены всегда. */
  function buildMainLineage() {
    App.mainLineage = null;
    var ids = root.DREVO_MAIN;
    if (!ids || !ids.length || !App.data) return;
    var merged = {};
    ids.forEach(function (pid) {
      if (!App.data.persons[pid]) return;
      var set = NS.model.lineage(App.data, pid);
      for (var k in set) merged[k] = 1;
    });
    App.mainLineage = merged;
  }
  function alphaOf(key) {
    if (!App.lineage || App.hlAmount <= 0) return 1;
    var hit = key.charAt(0) === 'p' ? App.lineage[key.slice(2)] : App.lineage[key];
    return hit ? 1 : 1 - 0.7 * App.hlAmount;
  }
  /* Главная ветвь: не прячет остальных, а выделяется золотым акцентом. */
  function mainOf(key) {
    if (!App.mainLineage) return false;
    return !!(key.charAt(0) === 'p' ? App.mainLineage[key.slice(2)] : App.mainLineage[key]);
  }

  /* sel — {type: 'person' | 'union', id} или null. opts.fly — перелёт к выбранному,
     opts.push — карточка открывается поверх прежней (кнопка «Назад»). */
  function select(sel, opts) {
    opts = opts || {};
    if (!NS.ui.canLeave()) return;
    App.selection = sel;
    App.renderer.selected = sel && sel.type === 'person' ? sel.id : null;
    setLineageFor(sel && sel.type === 'person' ? sel.id : null);
    if (sel) NS.ui.showSelection(sel, opts); else NS.ui.closePanel();
    if (sel && opts.fly && sel.type === 'person') focusPerson(sel.id, { k: 1 });
    else if (sel) ensureVisible(sel);
    App.dirty = true;
  }

  /* #focus=p1&k=1.1 — открыть древо на человеке; #person=p1 — ещё и с карточкой. */
  function camFromHash() {
    var q = {};
    String(root.location.hash || '').replace(/^#/, '').split('&').forEach(function (kv) {
      var p = kv.split('='); if (p[0]) q[p[0]] = decodeURIComponent(p[1] || '');
    });
    var id = q.person || q.focus, n = id && Object.hasOwn(App.scene.nodes,id) && App.scene.nodes[id];
    if (!n) return false;
    if (q.person) {
      App.selection = { type: 'person', id: id };
      App.renderer.selected = id;
      setLineageFor(id);
      NS.ui.showSelection(App.selection);
    }
    App.renderer.cam = camForPoint(n.x, n.y + 30, util.clamp(+q.k || 1, 0.1, 2.6));
    App.dirty = true;
    return true;
  }

  /* ——— Главный цикл ——— */

  var lastT = null;
  function frame() {
    var t = now();
    var dt = lastT == null ? 0 : Math.min(0.05, t - lastT);
    lastT = t;
    var animating = stepCamera(t);
    if (App.anim.revealT0 != null) {
      App.reveal.t = t - App.anim.revealT0;
      if (App.reveal.t > 0 && App.reveal.done()) App.anim.revealT0 = null;
      animating = true;
    }
    if (App.anim.transition) {
      if (t - App.anim.transition.t0 >= App.anim.transition.dur) App.anim.transition = null;
      animating = true;
    }
    if (App.anim.hl) {
      var h = App.anim.hl, hp = util.clamp((t - h.t0) / h.dur, 0, 1);
      App.hlAmount = h.from + (h.to - h.from) * util.ease.outCubic(hp);
      if (hp >= 1) { App.anim.hl = null; if (h.to === 0) App.lineage = null; }
      animating = true;
    }
    // летопись закрывает древо: анимации идут, кадры не рисуются
    if (App.view === 'chronicle' || $('#app').hidden) return;
    if (App.anim.inertia) {
      var iv = App.anim.inertia, r = App.renderer;
      r.cam = { x: r.cam.x - iv.vx * dt / r.cam.k, y: r.cam.y - iv.vy * dt / r.cam.k, k: r.cam.k };
      var decay = Math.exp(-dt * 4.2);
      iv.vx *= decay; iv.vy *= decay;
      if (Math.hypot(iv.vx, iv.vy) < 12) App.anim.inertia = null;
      animating = true;
    }
    if (animating || App.dirty) {
      App.dirty = false;
      App.renderer.draw(App.reveal, { pos: App.anim.transition ? App.anim.transition.pos : null, alpha: alphaOf, main: mainOf });
    }
  }

  /* Ошибка в одном кадре не должна останавливать цикл навсегда. */
  var loopErrors = 0;
  function loop() {
    try { frame(); } catch (e) { if (loopErrors++ < 5 && root.console) root.console.error(e); }
    root.requestAnimationFrame(loop);
  }

  /* ——— Мышь, пальцы, клавиатура ——— */

  function bindCanvas() {
    var canvas = App.renderer.canvas;
    var pointers = new Map();
    var drag = null, pinch = null, samples = [];

    canvas.addEventListener('pointerdown', function (e) {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      App.anim.cam = null;
      App.anim.inertia = null;
      if (pointers.size === 1) {
        drag = { x: e.offsetX, y: e.offsetY, cam: Object.assign({}, App.renderer.cam), moved: false };
        samples = [{ x: e.offsetX, y: e.offsetY, t: now() }];
      } else if (pointers.size === 2) {
        var pts = Array.from(pointers.values());
        pinch = {
          d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
          c: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
          cam: Object.assign({}, App.renderer.cam)
        };
        drag = null;
      }
    });

    canvas.addEventListener('pointermove', function (e) {
      var r = App.renderer;
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (pinch && pointers.size === 2) {
        // щипок: масштаб по расстоянию между пальцами, сдвиг — по их центру
        var pts = Array.from(pointers.values());
        var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        var c = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        var lim = zoomLimits();
        var k = util.clamp(pinch.cam.k * d / Math.max(10, pinch.d), lim.min, lim.max);
        var wx = (pinch.c.x - r.w / 2) / pinch.cam.k + pinch.cam.x;
        var wy = (pinch.c.y - r.h / 2) / pinch.cam.k + pinch.cam.y;
        r.cam = { x: wx - (c.x - r.w / 2) / k, y: wy - (c.y - r.h / 2) / k, k: k };
        App.dirty = true;
        return;
      }
      if (drag) {
        var dx = e.offsetX - drag.x, dy = e.offsetY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > 5) {
          drag.moved = true;
          canvas.classList.add('is-dragging');
          updateTip(null);
        }
        if (drag.moved) {
          r.cam = { x: drag.cam.x - dx / r.cam.k, y: drag.cam.y - dy / r.cam.k, k: r.cam.k };
          samples.push({ x: e.offsetX, y: e.offsetY, t: now() });
          if (samples.length > 6) samples.shift();
          App.dirty = true;
        }
        return;
      }
      var hit = r.hit(e.offsetX, e.offsetY, App.reveal);
      var key = hit ? hit.type + hit.id : '';
      var prevKey = r.hover ? r.hover.type + r.hover.id : '';
      if (key !== prevKey) {
        r.hover = hit;
        canvas.classList.toggle('is-pointing', !!hit);
        App.dirty = true;
      }
      updateTip(e.pointerType === 'mouse' ? hit : null, e.offsetX, e.offsetY);
    });

    function end(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      canvas.classList.remove('is-dragging');
      if (pinch) {
        if (pointers.size < 2) pinch = null;
        if (pointers.size === 1) {
          var p = Array.from(pointers.values())[0];
          drag = { x: p.x, y: p.y, cam: Object.assign({}, App.renderer.cam), moved: true };
        }
        return;
      }
      if (!drag) return;
      if (!drag.moved && e.type === 'pointerup') {
        var hit = App.renderer.hit(e.offsetX, e.offsetY, App.reveal);
        if (hit || App.selection) select(hit);
      } else if (drag.moved && samples.length > 1 && !reducedMotion) {
        // бросок: скорость по последним точкам, если палец не замер перед отпусканием
        var a = samples[0], b = samples[samples.length - 1];
        var dt = Math.max(0.016, b.t - a.t);
        if (now() - b.t < 0.08) {
          var vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt, v = Math.hypot(vx, vy), cap = 4000;
          if (v > cap) { vx *= cap / v; vy *= cap / v; }
          App.anim.inertia = { vx: vx, vy: vy };
        }
      }
      drag = null;
    }
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', function () {
      if (App.renderer.hover) { App.renderer.hover = null; App.dirty = true; }
      updateTip(null);
    });

    // колесо и щипок тачпада (ctrl) — масштаб к курсору; горизонтальная прокрутка тачпада — сдвиг
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      updateTip(null);
      App.anim.cam = null;
      App.anim.inertia = null;
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        var speed = e.ctrlKey ? 0.012 : e.deltaMode === 1 ? 0.05 : 0.0016;
        zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * speed), false);
      } else {
        var r = App.renderer;
        r.cam = { x: r.cam.x + e.deltaX / r.cam.k, y: r.cam.y + e.deltaY / r.cam.k, k: r.cam.k };
        App.dirty = true;
      }
    }, { passive: false });

    canvas.addEventListener('dblclick', function (e) {
      var hit = App.renderer.hit(e.offsetX, e.offsetY, App.reveal);
      if (hit && hit.type === 'person') { focusPerson(hit.id, { k: 1.1 }); return; }
      zoomAt(e.offsetX, e.offsetY, 1.8, true);
    });

    canvas.tabIndex = 0;
    canvas.addEventListener('keydown', function (e) {
      var r = App.renderer, step = 80 / r.cam.k, handled = true;
      switch (e.key) {
        case 'ArrowLeft': r.cam = { x: r.cam.x - step, y: r.cam.y, k: r.cam.k }; break;
        case 'ArrowRight': r.cam = { x: r.cam.x + step, y: r.cam.y, k: r.cam.k }; break;
        case 'ArrowUp': r.cam = { x: r.cam.x, y: r.cam.y - step, k: r.cam.k }; break;
        case 'ArrowDown': r.cam = { x: r.cam.x, y: r.cam.y + step, k: r.cam.k }; break;
        case '+': case '=': zoomAt(r.w / 2, r.h / 2, 1.25, true); break;
        case '-': case '_': zoomAt(r.w / 2, r.h / 2, 0.8, true); break;
        case '0': fitAll(true); break;
        case 'Escape': select(null); break;
        default: handled = false;
      }
      if (handled) { e.preventDefault(); App.dirty = true; }
    });
  }

  /* Издалека подписи сокращены — полное имя и годы показываем при наведении. */
  function updateTip(hit, sx, sy) {
    var tip = $('#tip'), r = App.renderer, esc = util.escapeHtml;
    if (!hit || r.cam.k >= 0.6) { tip.hidden = true; return; }
    var name, meta;
    if (hit.type === 'person') {
      var p = App.data.persons[hit.id];
      name = p.unknown ? p.label : p.full;
      meta = [p.years, p.place].filter(Boolean).join(' · ');
    } else {
      var u = App.data.unions[hit.id];
      name = u.partners.map(function (q) { var pp = App.data.persons[q]; return pp.unknown ? pp.label : (pp.given + ' ' + (pp.maiden || pp.surname)).trim(); }).join(' и ');
      meta = u.parentsOnly || u.single ? 'родители' : u.ex ? 'брак расторгнут' : 'брак';
    }
    tip.innerHTML = '<p class="tip__name">' + esc(name) + '</p>' + (meta ? '<p class="tip__meta">' + esc(meta) + '</p>' : '');
    tip.hidden = false;
    var w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(4, Math.min(sx, r.w - w - 24)) + 'px';
    tip.style.top = util.clamp(sy, h / 2 + 8, r.h - h / 2 - 8) + 'px';
  }

  /* ——— Поиск ——— */

  function bindSearch() {
    var input = $('#search'), list = $('#searchResults'), items = [], active = -1;
    var norm = function (s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); };
    function render() {
      list.innerHTML = '';
      if (!items.length) {
        list.innerHTML = '<li class="empty-row">Никого не нашли</li>';
      } else {
        items.forEach(function (p, i) {
          var li = document.createElement('li'), b = document.createElement('button');
          b.type = 'button';
          b.setAttribute('aria-selected', String(i === active));
          b.innerHTML = '<span>' + util.escapeHtml(p.full) + '</span><span class="years">' + util.escapeHtml(p.years) + '</span>';
          b.addEventListener('mousedown', function (e) { e.preventDefault(); pick(p.id); });
          li.appendChild(b);
          list.appendChild(li);
        });
      }
      list.hidden = false;
    }
    function pick(id) {
      input.value = '';
      list.hidden = true;
      input.blur();
      if (!NS.ui.canLeave()) return;
      setView('tree');
      select({ type: 'person', id: id }, { fly: true });
    }
    input.addEventListener('input', function () {
      var q = norm(input.value).trim();
      if (!q) { list.hidden = true; return; }
      var words = q.split(/\s+/);
      items = Object.keys(App.data.persons).map(function (id) { return App.data.persons[id]; })
        .filter(function (p) { return !p.unknown && words.every(function (w) { return norm(p.full).indexOf(w) >= 0; }); })
        .slice(0, 12);
      active = items.length ? 0 : -1;
      render();
    });
    input.addEventListener('keydown', function (e) {
      if (list.hidden || !items.length) return;
      if (e.key === 'ArrowDown') { active = (active + 1) % items.length; render(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { active = (active - 1 + items.length) % items.length; render(); e.preventDefault(); }
      else if (e.key === 'Enter' && active >= 0) { pick(items[active].id); e.preventDefault(); }
      else if (e.key === 'Escape') { list.hidden = true; }
    });
    input.addEventListener('blur', function () { list.hidden = true; });
  }

  /* ——— Уведомления ——— */

  function toast(text, action) {
    var box = $('#toasts'), el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = '<span>' + util.escapeHtml(text) + '</span>';
    if (action) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = action.label;
      b.addEventListener('click', function () { el.remove(); action.run(); });
      el.appendChild(b);
    }
    box.replaceChildren(el);
    setTimeout(function () { el.remove(); }, action ? 6000 : 3200);
  }

  function confirmAsk(title, text, okLabel) {
    var dlg = $('#confirmDialog');
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = text || '';
    $('#confirmOk').textContent = okLabel || 'Удалить';
    return new Promise(function (resolve) {
      var done = function (ok) { dlg.onsubmit = dlg.oncancel = dlg.onclose = null; resolve(ok); };
      dlg.onsubmit = function (e) { done(!!(e.submitter && e.submitter.value === 'ok')); };
      dlg.oncancel = function () { done(false); };
      dlg.onclose = function () { done(dlg.returnValue === 'ok'); };
      dlg.returnValue = '';
      dlg.showModal();
    });
  }

  /* ——— Данные изменились ——— */

  function updateMeta() {
    var ids = Object.keys(App.data.persons).filter(function (id) { return !App.data.persons[id].unknown; });
    var gens = ids.length ? App.data.maxGen - App.data.minGen + 1 : 0;
    $('#treeTitle').textContent = NS.store.title;
    document.title = NS.store.title || 'Семейное древо';
    $('#empty').hidden = !!Object.keys(App.data.persons).length;
    $('#exportTree').disabled = !ids.length;
    $('#app').classList.toggle('empty-tree', !ids.length);
    $('#treeMeta').textContent = (plural(ids.length, 'человек', 'человека', 'человек') + ' · ' + plural(gens, 'поколение', 'поколения', 'поколений')).toUpperCase();
    var undo = $('#menuUndo');
    undo.disabled = !NS.store.undo.length;
    undo.textContent = NS.store.undo.length ? 'Отменить: ' + NS.store.undo[NS.store.undo.length - 1].label.toLowerCase() : 'Отменить последнее действие';
  }

  function onDataChange(fresh) {
    if (fresh) {
      $('#toasts').replaceChildren();
      select(null);
      setView('tree');
      NS.render.clearPhotos();
      App.scene=null;
      App.renderer.resize();
      App.renderer.hover=null;
      $('#search').value='';
      $('#searchResults').hidden=true;
    }
    App.data = NS.store.data();
    buildMainLineage();
    rebuild({animate:!fresh});
    updateMeta();
    if (fresh || !App.selection) fitAll(false);
    var sel = App.selection;
    var alive = sel && (sel.type === 'person' ? App.data.persons[sel.id] : App.data.unions[sel.id]);
    if (sel && !alive) select(null);
    else if (sel && sel.type === 'person') setLineageFor(sel.id);
    NS.ui.refresh();
    NS.chronicle.refresh();
  }

  function undo() {
    if (document.body.classList.contains('readonly') || !NS.ui.canLeave()) return;
    select(null);
    var label = NS.store.undoLast();
    if (label) toast('Отменено: ' + label.toLowerCase());
  }

  /* ——— Меню, вкладки, файлы ——— */

  function bindMenu() {
    var btn = $('#btnMenu'), list = $('#menuList');
    var close = function () { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      list.hidden = !list.hidden;
      btn.setAttribute('aria-expanded', String(!list.hidden));
    });
    document.addEventListener('click', function (e) { if (!list.hidden && !$('#menu').contains(e.target)) close(); });
    [['#optPatronymic', 'showPatronymic'], ['#optYears', 'showYears'], ['#optPlaces', 'showPlaces']].forEach(function (o) {
      var el = $(o[0]);
      el.checked = App.settings[o[1]];
      el.addEventListener('change', function () { App.settings[o[1]] = el.checked; rebuild(); });
    });
    $('#optLineage').addEventListener('change', function (e) {
      App.showLineage = e.target.checked;
      setLineageFor(App.selection && App.selection.type === 'person' ? App.selection.id : null);
    });
    $('#menuUndo').addEventListener('click',function(){close();undo();});
    $('#rename').addEventListener('click',function(){close();if (!NS.readonly) NS.library.rename();});
  }

  function setView(view) {
    App.view = view;
    $('#tabTree').setAttribute('aria-selected', String(view === 'tree'));
    $('#tabChronicle').setAttribute('aria-selected', String(view === 'chronicle'));
    $('#tabTree').tabIndex = view === 'tree' ? 0 : -1;
    $('#tabChronicle').tabIndex = view === 'chronicle' ? 0 : -1;
    $('#chronicle').hidden = view !== 'chronicle';
    $('#app').classList.toggle('is-chronicle', view === 'chronicle');
    if (view === 'chronicle') NS.chronicle.refresh();
    App.dirty = true;
  }

  function init() {
    if (NS.readonly) document.body.classList.add('readonly');
    NS.store.init();
    NS.store.onChange = onDataChange;
    App.data = NS.store.data();
    buildMainLineage();
    App.view = 'tree';
    App.settings = NS.preferences || { showPatronymic: true, showYears: true, showPlaces: false };
    App.renderer = new NS.render.Renderer($('#tree'));
    App.renderer.onPhoto = function () { App.dirty = true; };
    updateMeta();
    bindMenu();
    bindSearch();
    bindCanvas();
    NS.ui.init();
    $('#tabTree').addEventListener('click', function () { setView('tree'); });
    $('#tabChronicle').addEventListener('click', function () { if(NS.ui.canLeave()){select(null);setView('chronicle');} });
    $('#btnAdd').addEventListener('click', function () { if(!NS.readonly && NS.ui.canLeave()){ select(null); setView('tree'); NS.ui.startAdd(null, null); } });
    document.addEventListener('keydown', function (e) {
      if (document.querySelector('dialog[open]') || $('#app').hidden) return;
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); }
      if (e.key === 'Escape' && !typing && !$('#confirmDialog').open && !$('#panel').hidden) select(null);
    });
    App.renderer.resize();
    root.addEventListener('resize', resizeView);
    if (root.ResizeObserver) new root.ResizeObserver(resizeView).observe(App.renderer.canvas);
    $('#zoomIn').addEventListener('click', function () { zoomAt(App.renderer.w / 2, App.renderer.h / 2, 1.4, true); });
    $('#zoomOut').addEventListener('click', function () { zoomAt(App.renderer.w / 2, App.renderer.h / 2, 1 / 1.4, true); });
    $('#zoomFit').addEventListener('click', function () { fitAll(true); });
    $('#regrow').addEventListener('click', regrow);
    NS.render.withFonts(function () {
      if (!NS.readonly) { NS.library.init(); return; }
      rebuild({animate:false});
      if (!camFromHash()) fitAll(false);
      if (/(^#|&)view=chronicle/.test(root.location.hash)) setView('chronicle');
    });
    loop();
  }

  Object.assign(App, {
    flyTo: flyTo, focusPerson: focusPerson, fitAll: fitAll, zoomAt: zoomAt, select: select,
    setView: setView, toast: toast, confirm: confirmAsk, undo: undo, ensureVisible: ensureVisible
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
