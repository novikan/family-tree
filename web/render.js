/* Древо · отрисовка на canvas. Камера {x, y, k}: центр экрана в мировых
   координатах и масштаб. Всё древо рисуется в мировых координатах. */
(function (root) {
  var NS = root.Drevo = root.Drevo || {};
  var util = NS.util, sceneMod = NS.scene;

  var C = {
    paper: '#F0EAD9', paperSoft: '#FBF8F4', ink: '#1F2420', ink2: '#2C322B', mute: '#5A5C50',
    green: '#4C5A3F', bronze: '#8B6A3F', deep: '#3F4A34', wood: '#2A2F26', gold: '#B8894B',
    leafAlive: ['#4C5A3F', '#5A6944', '#6A7A51', '#7B8A5C', '#54633E'],
    leafDead: ['#8B6A3F', '#98764A', '#A68456', '#7D5F38', '#B28F5F'],
    sprout: ['#6C8150', '#7F9460']
  };
  var TAU = Math.PI * 2;

  /* Состояние роста: id → {start, dur}; чего нет в карте — выросло (def = 1). */
  function RevealState(map, def) {
    this.map = map || {};
    this.def = def == null ? 1 : def;
    this.t = 0;
  }
  RevealState.prototype.p = function (id) {
    var e = this.map[id];
    if (!e) return this.def;
    if (this.t <= e.start) return 0;
    if (this.t >= e.start + e.dur) return 1;
    return (this.t - e.start) / e.dur;
  };
  RevealState.prototype.status = function (node) { return node.dead ? 1 : 0; };
  RevealState.prototype.done = function () {
    for (var k in this.map) { if (this.map[k].start + this.map[k].dur > this.t) return false; }
    return true;
  };

  /* Бумага: шум и волокна один раз в небольшую текстуру. */
  var paperTexture = null;
  function getPaperTexture() {
    if (paperTexture) return paperTexture;
    var c = document.createElement('canvas');
    c.width = c.height = 320;
    var x = c.getContext('2d');
    var img = x.createImageData(320, 320);
    var r = util.rng(7);
    for (var i = 0; i < img.data.length; i += 4) {
      var v = r(), dark = v < 0.5;
      img.data[i] = dark ? 70 : 255;
      img.data[i + 1] = dark ? 58 : 250;
      img.data[i + 2] = dark ? 40 : 238;
      img.data[i + 3] = Math.floor(Math.abs(v - 0.5) * 2 * 22);
    }
    x.putImageData(img, 0, 0);
    x.globalAlpha = 0.05;
    x.strokeStyle = '#5a4a30';
    for (var f = 0; f < 90; f++) {
      x.lineWidth = 0.4 + r() * 0.6;
      x.beginPath();
      var sx = r() * 320, sy = r() * 320, a = r() * TAU, l = 6 + r() * 26;
      x.moveTo(sx, sy);
      x.quadraticCurveTo(sx + Math.cos(a + 0.6) * l * 0.5, sy + Math.sin(a + 0.6) * l * 0.5, sx + Math.cos(a) * l, sy + Math.sin(a) * l);
      x.stroke();
    }
    paperTexture = c;
    return c;
  }

  function drawPaper(x, W, H, scale) {
    x.fillStyle = C.paper;
    x.fillRect(0, 0, W, H);
    x.save();
    x.scale(scale, scale);
    x.fillStyle = x.createPattern(getPaperTexture(), 'repeat');
    x.fillRect(0, 0, W / scale, H / scale);
    x.restore();
    var g = x.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(240,234,217,0)');
    g.addColorStop(1, 'rgba(120,100,70,0.16)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  }

  /* Фото в медальонах: грузятся один раз, по готовности — перерисовка. */
  var photos = {};
  function photo(src, onload) {
    if (!src) return null;
    var p = photos[src];
    if (!p) {
      p = photos[src] = { img: new Image(), ok: false };
      p.img.onload = function () { p.ok = true; if (onload) onload(); };
      p.img.src = src;
    }
    return p.ok ? p.img : null;
  }

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.w = 1; this.h = 1;
    this.cam = { x: 0, y: 0, k: 1 };
    this.scene = null;
    this.bg = null;
    this.hover = null;
    this.selected = null;
    this.tracking = 'letterSpacing' in this.ctx;
    this.onPhoto = null;
  }

  Renderer.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    var w = Math.max(1, Math.round(rect.width)), h = Math.max(1, Math.round(rect.height));
    if (w === this.w && h === this.h && dpr === this.dpr && this.bg) return false;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.bg = null;
    return true;
  };

  Renderer.prototype.screenToWorld = function (sx, sy) {
    return { x: (sx - this.w / 2) / this.cam.k + this.cam.x, y: (sy - this.h / 2) / this.cam.k + this.cam.y };
  };
  Renderer.prototype.worldToScreen = function (wx, wy) {
    return { x: (wx - this.cam.x) * this.cam.k + this.w / 2, y: (wy - this.cam.y) * this.cam.k + this.h / 2 };
  };

  Renderer.prototype.fitView = function (bounds, pad) {
    pad = pad == null ? 60 : pad;
    var bw = bounds.x1 - bounds.x0, bh = bounds.y1 - bounds.y0;
    var k = Math.min(Math.max(80, this.w - pad * 2) / bw, Math.max(80, this.h - pad * 2) / bh);
    return { x: (bounds.x0 + bounds.x1) / 2, y: (bounds.y0 + bounds.y1) / 2, k: util.clamp(k, 0.06, 1.25) };
  };

  Renderer.prototype.draw = function (state, extra) {
    if (!this.bg) {
      this.bg = document.createElement('canvas');
      this.bg.width = this.canvas.width; this.bg.height = this.canvas.height;
      drawPaper(this.bg.getContext('2d'), this.bg.width, this.bg.height, this.dpr);
    }
    var ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bg, 0, 0);
    if (!this.scene) return;
    drawTree(ctx, this.scene, { cx: this.cam.x, cy: this.cam.y, k: this.cam.k, w: this.w, h: this.h, scale: this.dpr }, state, {
      hover: this.hover, selected: this.selected, tracking: this.tracking, onPhoto: this.onPhoto,
      pos: extra && extra.pos, alpha: extra && extra.alpha, main: extra && extra.main
    });
  };

  function arcLut(c) {
    var lut = [0], prev = c.p0, len = 0;
    for (var i = 1; i <= 16; i++) {
      var pt = util.bezierPoint(c.p0, c.p1, c.p2, c.p3, i / 16);
      len += Math.hypot(pt.x - prev.x, pt.y - prev.y);
      lut.push(len);
      prev = pt;
    }
    return lut;
  }

  function tAtFraction(lut, f) {
    var total = lut[lut.length - 1];
    if (total <= 0) return f;
    var target = f * total;
    for (var i = 1; i < lut.length; i++) {
      if (lut[i] >= target) {
        var seg = lut[i] - lut[i - 1];
        return (i - 1 + (seg > 0 ? (target - lut[i - 1]) / seg : 0)) / (lut.length - 1);
      }
    }
    return 1;
  }

  /* Сужающаяся ветвь с лёгким «рукописным» изгибом. prog — доля длины. */
  function taper(ctx, c, w0, w1, prog, seed, thicken) {
    if (prog <= 0.001) return null;
    var lut = arcLut(c);
    var tEnd = prog >= 1 ? 1 : tAtFraction(lut, prog);
    var total = lut[lut.length - 1];
    var r = util.rng(seed);
    var amp = Math.min(3.2, total * 0.018) * (0.5 + r());
    var freq = 0.7 + r() * 0.9, ph = r();
    var grow = thicken ? 0.4 + 0.6 * Math.min(1, prog * 1.15) : 1;
    var N = Math.max(8, Math.min(26, Math.round(total / 9)));
    var left = [], right = [], centers = [], widths = [];
    for (var i = 0; i <= N; i++) {
      var t = tEnd * (i / N);
      var pt = util.bezierPoint(c.p0, c.p1, c.p2, c.p3, t);
      var tg = util.bezierTangent(c.p0, c.p1, c.p2, c.p3, t);
      var nx = -tg.y, ny = tg.x;
      var off = amp * Math.sin((t * freq + ph) * TAU) * Math.sin(Math.PI * t);
      var cx = pt.x + nx * off, cy = pt.y + ny * off;
      var w = (w0 + (w1 - w0) * Math.pow(t, 0.85)) * grow;
      if (prog < 1) w *= 1 - 0.35 * Math.pow(i / N, 6);
      centers.push({ x: cx, y: cy, nx: nx, ny: ny, tx: tg.x, ty: tg.y });
      widths.push(w);
      left.push({ x: cx + nx * w / 2, y: cy + ny * w / 2 });
      right.push({ x: cx - nx * w / 2, y: cy - ny * w / 2 });
    }
    ctx.beginPath();
    ctx.moveTo(left[0].x, left[0].y);
    for (i = 1; i <= N; i++) ctx.lineTo(left[i].x, left[i].y);
    var end = centers[N], ang = Math.atan2(end.ty, end.tx);
    ctx.arc(end.x, end.y, widths[N] / 2, ang + Math.PI / 2, ang - Math.PI / 2, true);
    for (i = N; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
    ctx.closePath();
    ctx.fill();
    return { centers: centers, widths: widths };
  }

  /* Блик вдоль толстой ветви. */
  function highlight(ctx, geo, w0, alpha) {
    if (!geo || w0 < 4.2) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.strokeStyle = 'rgba(251,248,244,0.34)';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.6, w0 * 0.1);
    ctx.beginPath();
    var stop = Math.floor(geo.centers.length * 0.82);
    for (var i = 1; i < stop; i++) {
      var c = geo.centers[i], w = geo.widths[i];
      var x = c.x + c.nx * w * 0.2, y = c.y + c.ny * w * 0.2;
      if (i === 1) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  var leafColorCache = {};
  function leafColor(tone, status) {
    if (status <= 0.001) return C.leafAlive[tone];
    if (status >= 0.999) return C.leafDead[tone];
    var q = Math.round(status * 20), key = tone + ':' + q;
    if (!leafColorCache[key]) leafColorCache[key] = util.mixHex(C.leafAlive[tone], C.leafDead[tone], q / 20);
    return leafColorCache[key];
  }

  function drawLeaf(ctx, x, y, angle, size, color, detail) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(size, size);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(0.22, -0.36, 0.68, -0.4, 1.05, 0);
    ctx.bezierCurveTo(0.68, 0.4, 0.22, 0.36, 0, 0);
    ctx.fill();
    if (detail) {
      ctx.strokeStyle = 'rgba(251,248,244,0.35)';
      ctx.lineWidth = 0.055;
      ctx.beginPath();
      ctx.moveTo(0.06, 0);
      ctx.lineTo(0.86, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawLeaves(ctx, c, leaves, prog, status, baseWidth, detail, leafScale) {
    if (!leaves || !leaves.length || prog <= 0) return;
    for (var i = 0; i < leaves.length; i++) {
      var lf = leaves[i];
      var lp = (prog - lf.t) / 0.22 - lf.delay;
      if (lp <= 0) continue;
      var s = util.ease.outBack(Math.min(1, lp));
      var pt = util.bezierPoint(c.p0, c.p1, c.p2, c.p3, lf.t);
      var tg = util.bezierTangent(c.p0, c.p1, c.p2, c.p3, lf.t);
      var ang = Math.atan2(tg.y, tg.x) + lf.side * lf.angle + lf.curl * 0.3;
      var off = baseWidth * 0.3;
      drawLeaf(ctx, pt.x - tg.y * off * lf.side, pt.y + tg.x * off * lf.side, ang, lf.size * s * leafScale, leafColor(lf.tone, status), detail);
    }
  }

  function drawTwigs(ctx, c, twigs, prog, status, baseWidth, detail, leafScale, seed) {
    if (!twigs || !twigs.length || prog <= 0) return;
    for (var i = 0; i < twigs.length; i++) {
      var tw = twigs[i];
      var gp = (prog - tw.t) / 0.3;
      if (gp <= 0) continue;
      gp = Math.min(1, gp);
      var pt = util.bezierPoint(c.p0, c.p1, c.p2, c.p3, tw.t);
      var tg = util.bezierTangent(c.p0, c.p1, c.p2, c.p3, tw.t);
      var ang = Math.atan2(tg.y, tg.x) + tw.side * tw.angle;
      var dx = Math.cos(ang), dy = Math.sin(ang);
      var bend = ang - tw.side * tw.bend;
      var off = baseWidth * 0.3;
      var b0 = { x: pt.x - tg.y * off * tw.side, y: pt.y + tg.x * off * tw.side };
      var p3 = { x: b0.x + dx * tw.len, y: b0.y + dy * tw.len };
      var tc = {
        p0: b0,
        p1: { x: b0.x + dx * tw.len * 0.4, y: b0.y + dy * tw.len * 0.4 },
        p2: { x: p3.x - Math.cos(bend) * tw.len * 0.3, y: p3.y - Math.sin(bend) * tw.len * 0.3 },
        p3: p3
      };
      ctx.fillStyle = C.wood;
      var ga = ctx.globalAlpha;
      ctx.globalAlpha = ga * 0.9;
      taper(ctx, tc, tw.w, 0.55, util.ease.outCubic(gp), seed + ':' + i, false);
      ctx.globalAlpha = ga;
      if (gp < 0.35) continue;
      var lp = util.ease.outBack((gp - 0.35) / 0.65);
      var endT = util.ease.outCubic(gp);
      for (var j = 0; j < tw.leaves.length; j++) {
        var lf = tw.leaves[j], tt = Math.min(endT, lf.along);
        var at = util.bezierPoint(tc.p0, tc.p1, tc.p2, tc.p3, tt);
        var la = util.bezierTangent(tc.p0, tc.p1, tc.p2, tc.p3, tt);
        drawLeaf(ctx, at.x, at.y, Math.atan2(la.y, la.x) + lf.spread, lf.size * lp * leafScale, leafColor(lf.tone, status), detail);
      }
    }
  }

  function drawRoots(ctx, gx, gy, roots, prog) {
    if (prog <= 0) return;
    var rp = Math.min(1, prog / 0.45);
    for (var i = 0; i < roots.length; i++) {
      var rt = roots[i];
      var c = {
        p0: { x: gx, y: gy - 2 },
        p1: { x: gx + rt.dx * 0.15, y: gy + rt.dy * 0.35 },
        p2: { x: gx + rt.dx * 0.6 + rt.bend, y: gy + rt.dy * 0.8 },
        p3: { x: gx + rt.dx, y: gy + rt.dy }
      };
      taper(ctx, c, rt.w, 0.5, util.ease.outCubic(rp), 'root' + i + gx.toFixed(1), false);
    }
  }

  function fillTracked(ctx, text, x, y, track, tracking) {
    if (track && tracking) {
      ctx.letterSpacing = track + 'px';
      // при трекинге центр смещается на половину последнего интервала
      ctx.fillText(text, x + track / 2, y);
      ctx.letterSpacing = '0px';
    } else {
      ctx.fillText(text, x, y);
    }
  }

  function colorOf(name) { return name === 'ink' ? C.ink : name === 'ink2' ? C.ink2 : C.mute; }

  // Измеряем подписи после загрузки обоих наборов символов, включая пробелы.
  function withFonts(start) {
    if (!document.fonts || !document.fonts.load) return start();
    var fonts = [sceneMod.STYLE.name, sceneMod.STYLE.namePat, sceneMod.STYLE.unknown,
      sceneMod.STYLE.surname, sceneMod.STYLE.maiden, sceneMod.STYLE.years];
    var timer = setTimeout(ready, 1500);
    function ready() {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
      start();
    }
    Promise.all(fonts.map(function (st) {
      return document.fonts.load(st.font, 'Аа 0').catch(function () {});
    })).then(ready);
  }

  var measureCache = {};
  function measureNow(ctx, font, text) {
    var key = font + '|' + text, v = measureCache[key];
    if (v == null) {
      var prev = ctx.font;
      ctx.font = font;
      v = measureCache[key] = ctx.measureText(text).width;
      ctx.font = prev;
    }
    return v;
  }
  var measureCanvas = null;
  function measure(font, text) {
    if (!measureCanvas) measureCanvas = document.createElement('canvas').getContext('2d');
    return measureNow(measureCanvas, font, text);
  }

  /* Всё древо в мировых координатах. */
  function drawTree(ctx, scene, view, state, o) {
    o = o || {};
    var k = view.k, S = view.scale || 1;
    ctx.save();
    ctx.setTransform(S * k, 0, 0, S * k, S * (view.w / 2 - view.cx * k), S * (view.h / 2 - view.cy * k));
    var geo = sceneMod.geometry(scene, o.pos || null);
    var G = scene.G;
    var vx0 = view.cx - view.w / 2 / k - 200, vx1 = view.cx + view.w / 2 / k + 200;
    var vy0 = view.cy - view.h / 2 / k - 260, vy1 = view.cy + view.h / 2 / k + 260;
    var visible = function (x0, y0, x1, y1) { return x1 >= vx0 && x0 <= vx1 && y1 >= vy0 && y0 <= vy1; };
    var detail = k > 0.55;
    var leafScale = util.clamp(0.62 / k, 1, 1.45);

    // земля
    if (scene.groundStems.length) {
      var groundProg = 0;
      scene.groundStems.forEach(function (gs) { groundProg = Math.max(groundProg, state.p(gs.id)); });
      if (groundProg > 0) drawGround(ctx, scene, scene.bounds, Math.min(1, groundProg * 1.6));
    }

    var A = o.alpha || function () { return 1; };
    var M = o.main || function () { return false; };

    /* Золотая жилка вдоль ветви главной линии. */
    function goldSheen(geo) {
      if (!geo) return;
      ctx.save();
      ctx.globalAlpha *= 0.6;
      ctx.strokeStyle = C.gold;
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      var cs = geo.centers;
      for (var i = 1; i < cs.length; i++) {
        var c = cs[i], w = geo.widths[i];
        var x = c.x - c.nx * w * 0.16, y = c.y - c.ny * w * 0.16;
        if (i === 1) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // корни и стволы из земли
    scene.groundStems.forEach(function (gs) {
      var p = state.p(gs.id);
      if (p <= 0) return;
      var c = geo.ground(gs);
      if (!visible(Math.min(c.p0.x, c.p3.x) - 80, c.p3.y, Math.max(c.p0.x, c.p3.x) + 80, c.p0.y + 80)) return;
      var a = A('p:' + gs.person);
      ctx.globalAlpha = 0.9 * a;
      ctx.fillStyle = C.wood;
      drawRoots(ctx, c.p0.x, c.p0.y, gs.roots, p);
      var g = taper(ctx, c, gs.w0, gs.w1, util.ease.inOutSine(p), gs.id, true);
      highlight(ctx, g, gs.w0, a);
      ctx.globalAlpha = a;
      if (M('p:' + gs.person)) goldSheen(g);
      var gst = state.status(scene.nodes[gs.person]);
      drawTwigs(ctx, c, gs.twigs, p, gst, gs.w0, detail, leafScale, gs.id);
      drawLeaves(ctx, c, gs.leaves, p, gst, gs.w0, detail, leafScale);
    });

    // стебли супругов к узлу
    scene.stems.forEach(function (s) {
      var p = state.p(s.id);
      if (p <= 0) return;
      var c = geo.stem(s);
      if (!visible(Math.min(c.p0.x, c.p3.x) - 20, c.p3.y - 20, Math.max(c.p0.x, c.p3.x) + 20, c.p0.y + 20)) return;
      var a = A('u:' + s.union);
      if (s.phantom) {
        ctx.save();
        ctx.globalAlpha = 0.5 * a;
        ctx.strokeStyle = C.mute;
        ctx.setLineDash([3, 4]);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        var t1 = util.ease.outCubic(p);
        for (var i = 0; i <= 14; i++) {
          var pt = util.bezierPoint(c.p0, c.p1, c.p2, c.p3, t1 * i / 14);
          if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
        ctx.restore();
        return;
      }
      ctx.globalAlpha = 0.92 * a;
      ctx.fillStyle = C.wood;
      var g2 = taper(ctx, c, s.w0, s.w1, util.ease.inOutSine(p), s.id, true);
      highlight(ctx, g2, s.w0, a);
      ctx.globalAlpha = a;
      if (M('u:' + s.union)) goldSheen(g2);
      drawLeaves(ctx, c, s.leaves, p, state.status(scene.nodes[s.person]), s.w0, detail, leafScale);
    });

    // ветви к детям
    scene.branches.forEach(function (br) {
      var p = state.p(br.id);
      if (p <= 0) return;
      var c = geo.branch(br);
      if (!visible(Math.min(c.p0.x, c.p3.x) - 30, Math.min(c.p0.y, c.p3.y) - 30, Math.max(c.p0.x, c.p3.x) + 30, Math.max(c.p0.y, c.p3.y) + 30)) return;
      var a = Math.min(A('u:' + br.union), A('p:' + br.child));
      ctx.globalAlpha = 0.92 * a;
      ctx.fillStyle = C.wood;
      var g3 = taper(ctx, c, br.w0, br.w1, util.ease.inOutSine(p), br.id, true);
      highlight(ctx, g3, br.w0, a);
      ctx.globalAlpha = a;
      if (M('u:' + br.union) && M('p:' + br.child)) goldSheen(g3);
      var bst = state.status(scene.nodes[br.child]);
      drawTwigs(ctx, c, br.twigs, p, bst, br.w0, detail, leafScale, br.id);
      drawLeaves(ctx, c, br.leaves, p, bst, br.w0, detail, leafScale);
    });

    // молодые побеги
    scene.sprouts.forEach(function (sp) {
      var p = state.p(sp.id);
      if (p <= 0) return;
      var base;
      if (sp.person) { var q = geo.node(sp.person); base = { x: q.x, y: q.y - scene.nodes[sp.person].r }; }
      else base = geo.knot(sp.union);
      if (!visible(base.x - 30, base.y - 40, base.x + 30, base.y)) return;
      ctx.globalAlpha = sp.person ? A('p:' + sp.person) : A('u:' + sp.union);
      drawSprout(ctx, base.x, base.y, util.ease.outCubic(p), sp.id);
      ctx.globalAlpha = 1;
    });

    // свадебные узлы
    Object.keys(scene.knots).forEach(function (uid) {
      var kn = scene.knots[uid];
      var p = state.p('k:' + uid);
      if (p <= 0) return;
      var q = geo.knot(uid);
      if (!visible(q.x - 30, q.y - 30, q.x + 60, q.y + 30)) return;
      drawKnot(ctx, q.x, q.y, kn, p, o.hover && o.hover.type === 'union' && o.hover.id === uid, A('u:' + uid), M('u:' + uid));
    });

    // люди: вблизи — полные подписи; издалека — крупные имена одного
    // размера, пока они на экране не мельче пяти пикселей
    var ovSize = Math.min(util.clamp(9.5 / k, 16, sceneMod.OV.max), scene.overview.fit);
    var textMode = o.print || k * 16 >= 9.2 ? 'full' : k * 16 >= 3.6 || ovSize * k >= 5 ? 'compact' : 'none';
    var overview = textMode === 'compact' ? { size: ovSize, dx: sceneMod.overviewOffsets(scene, ovSize).dx } : null;
    Object.keys(scene.nodes).forEach(function (id) {
      var n = scene.nodes[id];
      var bloom = state.p('n:' + id);
      if (bloom <= 0) return;
      var q = geo.node(id);
      if (!visible(q.x - n.w / 2, q.y - G.R - 10, q.x + n.w / 2, q.y + G.R + G.plateGap + n.plate.h + 10)) return;
      var hov = o.hover && o.hover.type === 'person' && o.hover.id === id;
      drawNode(ctx, scene, n, q.x, q.y, bloom, state.p('t:' + id), state.status(n), textMode, overview, hov, o.selected === id, o.tracking, o.print ? 1 : k, o.onPhoto, A('p:' + id), M('p:' + id));
    });

    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawGround(ctx, scene, b, p) {
    var gy = scene.groundY;
    var x0 = b.x0 - 420, x1 = b.x1 + 420;
    ctx.save();
    ctx.globalAlpha = p;
    var cx = (b.x0 + b.x1) / 2, half = (x1 - x0) / 2;
    ctx.save();
    ctx.translate(cx, gy - 2);
    ctx.scale(half / 200, 1);
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, 200);
    g.addColorStop(0, 'rgba(90,72,48,0.16)');
    g.addColorStop(0.7, 'rgba(90,72,48,0.07)');
    g.addColorStop(1, 'rgba(90,72,48,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.rect(-200, 0, 400, 200);
    ctx.fill();
    ctx.restore();
    var r = util.rng(11);
    var lg = ctx.createLinearGradient(x0, 0, x1, 0);
    lg.addColorStop(0, 'rgba(31,36,32,0)');
    lg.addColorStop(0.2, 'rgba(31,36,32,1)');
    lg.addColorStop(0.8, 'rgba(31,36,32,1)');
    lg.addColorStop(1, 'rgba(31,36,32,0)');
    ctx.strokeStyle = lg;
    ctx.globalAlpha = 0.42 * p;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    var step = 26;
    ctx.moveTo(x0, gy);
    for (var x = x0; x <= x1; x += step) {
      ctx.quadraticCurveTo(x + step / 2, gy + (r() - 0.5) * 3.2, x + step, gy + (r() - 0.5) * 1.5);
    }
    ctx.stroke();
    // трава у стволов
    ctx.globalAlpha = 0.5 * p;
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = C.deep;
    scene.groundStems.forEach(function (gs) {
      var gx = scene.nodes[gs.person].x + gs.jitter;
      var rr = util.rng('grass' + gs.id);
      for (var i = 0; i < 12; i++) {
        var bx = gx + (rr() - 0.5) * 120;
        if (Math.abs(bx - gx) < gs.w0) continue;
        var h = 4 + rr() * 9;
        ctx.beginPath();
        ctx.moveTo(bx, gy);
        ctx.quadraticCurveTo(bx + (rr() - 0.5) * 3, gy - h * 0.6, bx + (rr() - 0.5) * 6, gy - h);
        ctx.stroke();
      }
    });
    ctx.restore();
  }

  function drawSprout(ctx, x, y, p, seed) {
    var r = util.rng(seed);
    var h = 15 + r() * 6;
    var lean = (r() - 0.5) * 8;
    ctx.save();
    ctx.strokeStyle = C.wood;
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x, y - h * 0.6 * p, x + lean * p, y - h * p);
    ctx.stroke();
    if (p > 0.35) {
      var lp = util.ease.outBack((p - 0.35) / 0.65);
      drawLeaf(ctx, x + lean * p, y - h * p, -Math.PI / 2 - 0.9, 9 * lp, C.sprout[0], true);
      drawLeaf(ctx, x + lean * p, y - h * p, -Math.PI / 2 + 0.8, 8 * lp, C.sprout[1], true);
    }
    ctx.restore();
  }

  /* Брак — пятилепестковый цветок с бронзовой серединкой. */
  function drawKnot(ctx, x, y, kn, p, hov, a, main) {
    var s = util.ease.outBack(Math.min(1, p));
    ctx.save();
    ctx.globalAlpha = Math.min(1, p * 2) * (kn.ex ? 0.55 : 1) * (a == null ? 1 : a);
    ctx.translate(x, y);
    if (kn.hasTwo) {
      ctx.scale(s, s);
      if (hov) {
        ctx.fillStyle = 'rgba(139,106,63,0.16)';
        ctx.beginPath(); ctx.arc(0, 0, 15, 0, TAU); ctx.fill();
      }
      if (main) {
        ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, TAU);
        ctx.lineWidth = 1.1; ctx.strokeStyle = C.gold; ctx.stroke();
      }
      for (var i = 0; i < 5; i++) {
        ctx.save();
        ctx.rotate(-Math.PI / 2 + i * TAU / 5);
        ctx.beginPath();
        ctx.ellipse(5.4, 0, 4.6, 3.1, 0, 0, TAU);
        ctx.fillStyle = C.paperSoft;
        ctx.fill();
        ctx.lineWidth = 0.9;
        ctx.strokeStyle = 'rgba(31,36,32,0.72)';
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 2.7, 0, TAU);
      ctx.fillStyle = C.bronze;
      ctx.fill();
    } else {
      ctx.fillStyle = C.mute;
      ctx.beginPath();
      ctx.arc(0, 0, 2.6 * s, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawNode(ctx, scene, n, x, y, bloom, tp, status, textMode, overview, hov, sel, tracking, k, onPhoto, a, main) {
    var G = scene.G, ST = scene.STYLE;
    var s = util.ease.outBack(Math.min(1, bloom));
    var R = n.r;
    ctx.save();

    // подпись
    if (textMode === 'compact' && tp > 0) {
      var lab = n.overview, size = overview.size, OV = sceneMod.OV;
      var top = y + G.R + G.plateGap;
      var lx = x + (overview.dx[n.id] || 0);
      var step = size * OV.line;
      var bw = lab.a * size + 2 * OV.pad * size;
      ctx.globalAlpha = a * Math.min(1, tp * 1.4);
      ctx.font = sceneMod.overviewFont(lab.italic, size.toFixed(2));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = 'rgba(240,234,217,0.8)';
      ctx.fillRect(lx - bw / 2, top - 2, bw, size * 1.28 + step * (lab.lines.length - 1));
      ctx.fillStyle = lab.italic ? C.mute : C.ink;
      lab.lines.forEach(function (line, i) { ctx.fillText(line, lx, top + size * 0.98 + step * i); });
      ctx.globalAlpha = a;
    }
    if (textMode === 'full' && tp > 0) {
      var plateTop = y + G.R + G.plateGap;
      var lift = (1 - util.ease.outCubic(tp)) * 6;
      ctx.globalAlpha = a * Math.min(1, tp * 1.4);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      n.plate.lines.forEach(function (ln) {
        var st = ST[ln.kind];
        var ly = plateTop + ln.y + lift;
        if (ln.kind === 'name' && ln.pat) {
          var w1 = measureNow(ctx, st.font, ln.text + ' ');
          var w2 = measureNow(ctx, ST.namePat.font, ln.pat);
          var sx = x - (w1 + w2) / 2;
          ctx.textAlign = 'left';
          ctx.font = st.font; ctx.fillStyle = C.ink;
          ctx.fillText(ln.text + ' ', sx, ly);
          ctx.font = ST.namePat.font; ctx.fillStyle = C.mute;
          ctx.fillText(ln.pat, sx + w1, ly);
          ctx.textAlign = 'center';
          return;
        }
        ctx.font = st.font;
        ctx.fillStyle = colorOf(st.color);
        fillTracked(ctx, ln.text, x, ly, st.track, tracking);
      });
      ctx.globalAlpha = a;
    }

    // медальон
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.globalAlpha = a * Math.min(1, bloom * 1.8);
    if (n.unknown) {
      ctx.globalAlpha *= 0.7;
      ctx.strokeStyle = C.mute;
      ctx.setLineDash([2.5, 3.5]);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.fillStyle = 'rgba(251,248,244,0.6)';
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = C.mute;
      ctx.font = 'italic 400 14px ' + sceneMod.SERIF;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 1);
      ctx.restore();
      return;
    }
    /* главная ветвь: тёплый ореол и золотое кольцо вокруг медальона */
    if (main) {
      ctx.beginPath();
      ctx.arc(0, 0, R + 10, 0, TAU);
      ctx.fillStyle = 'rgba(184,137,75,0.11)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, R + 5, 0, TAU);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = C.gold;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, R + 7.6, 0, TAU);
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = 'rgba(184,137,75,0.6)';
      ctx.stroke();
    }
    if (sel || hov) {
      ctx.beginPath();
      ctx.arc(0, 0, R + (main ? (sel ? 10.5 : 8.8) : (sel ? 6 : 4.5)), 0, TAU);
      ctx.lineWidth = sel ? 2.2 : 1.4;
      ctx.strokeStyle = sel ? C.green : 'rgba(31,36,32,0.35)';
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.fillStyle = C.paperSoft;
    ctx.fill();
    ctx.lineWidth = 1.35;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
    var img = k * R > 2 ? photo(n.photo, onPhoto) : null;
    var ir = R - 3.8;
    if (img) {
      // фото как object-fit: cover, лицо обычно в верхней трети
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, ir, 0, TAU);
      ctx.clip();
      var side = Math.min(img.naturalWidth, img.naturalHeight);
      var sx0 = (img.naturalWidth - side) / 2;
      var sy0 = Math.max(0, Math.min(img.naturalHeight - side, (img.naturalHeight - side) * 0.2));
      ctx.drawImage(img, sx0, sy0, side, side, -ir, -ir, ir * 2, ir * 2);
      ctx.restore();
    } else if (n.initials) {
      ctx.fillStyle = C.ink;
      ctx.font = '500 ' + (n.initials.length > 1 ? 14.5 : 16) + 'px ' + sceneMod.SERIF;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n.initials, 0, 1);
    }
    ctx.beginPath();
    ctx.arc(0, 0, ir, 0, TAU);
    ctx.lineWidth = img ? 1.6 : 1.2;
    ctx.strokeStyle = status <= 0 ? C.green : status >= 1 ? C.bronze : util.mixHex(C.green, C.bronze, status);
    ctx.stroke();
    ctx.restore();
  }

  /* Попадание курсора: человек (медальон и подпись) или свадебный узел. */
  Renderer.prototype.hit = function (sx, sy, state) {
    if (!this.scene) return null;
    var w = this.screenToWorld(sx, sy);
    var scene = this.scene;
    var tol = Math.max(0, 6 / this.cam.k);
    var ids = Object.keys(scene.knots);
    for (var i = 0; i < ids.length; i++) {
      var kn = scene.knots[ids[i]];
      if (!kn.hasTwo || (state && state.p('k:' + kn.id) <= 0)) continue;
      if (Math.hypot(w.x - kn.x, w.y - kn.y) <= 11 + tol) return { type: 'union', id: kn.id };
    }
    var nids = Object.keys(scene.nodes);
    for (i = 0; i < nids.length; i++) {
      var n = scene.nodes[nids[i]];
      if (state && state.p('n:' + n.id) <= 0) continue;
      if (Math.hypot(w.x - n.x, w.y - n.y) <= n.r + tol) return { type: 'person', id: n.id };
      var bx = sceneMod.nodeBox(scene, n.id);
      if (w.x >= bx.x0 && w.x <= bx.x1 && w.y >= bx.y0 && w.y <= bx.y1) return { type: 'person', id: n.id };
    }
    return null;
  };

  async function preparePhotos(scene) {
    var urls = new Set(Object.values(scene.nodes).map(n=>n.photo).filter(Boolean));
    await Promise.all(Array.from(urls, async url => {
      photo(url);
      var p = photos[url];
      await p.img.decode();
      p.ok = true;
    }));
  }
  NS.render = { preparePhotos, clearPhotos: function(){photos={};}, Renderer: Renderer, RevealState: RevealState, drawTree: drawTree, drawLeaf: drawLeaf, measure: measure, withFonts: withFonts, colors: C };
})(typeof window !== 'undefined' ? window : globalThis);
