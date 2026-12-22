/* Древо · утилиты: математика, сглаживание, детерминированный генератор. */
(function (root) {
  var NS = root.Drevo = root.Drevo || {};
  var c1 = 1.70158, c3 = c1 + 1;
  NS.util = {
    clamp: function (v, a, b) { return v < a ? a : v > b ? b : v; },
    lerp: function (a, b, t) { return a + (b - a) * t; },
    bezierPoint: function (p0, p1, p2, p3, t) {
      var u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
    },
    bezierTangent: function (p0, p1, p2, p3, t) {
      var u = 1 - t;
      var x = 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);
      var y = 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y);
      var len = Math.sqrt(x * x + y * y) || 1;
      return { x: x / len, y: y / len };
    },
    parseHex: function (h) {
      h = h.replace('#', '');
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      var n = parseInt(h, 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    },
    mixHex: function (a, b, t) {
      var pa = NS.util.parseHex(a), pb = NS.util.parseHex(b), L = NS.util.lerp;
      return 'rgb(' + Math.round(L(pa[0], pb[0], t)) + ',' + Math.round(L(pa[1], pb[1], t)) + ',' + Math.round(L(pa[2], pb[2], t)) + ')';
    },
    now: function () { return (root.performance ? root.performance.now() : Date.now()) / 1000; },
    ease: {
      linear: function (t) { return t; },
      outCubic: function (t) { return 1 - Math.pow(1 - t, 3); },
      inOutCubic: function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
      inOutSine: function (t) { return -(Math.cos(Math.PI * t) - 1) / 2; },
      outBack: function (t) { return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
    },
    /* Один и тот же id всегда даёт одну и ту же последовательность —
       форма веток не «дышит» между перерисовками. */
    hash: function (s) {
      var h = 2166136261;
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      return h >>> 0;
    },
    rng: function (seed) {
      var a = typeof seed === 'string' ? NS.util.hash(seed) : seed >>> 0;
      return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        var t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    escapeHtml: function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
