/* Entrenamiento guiado: lógica de conteo y revisión de técnica a partir de puntos del cuerpo (pose).
   Es independiente de la cámara: recibe 33 puntos {x,y,visibility} normalizados (formato MediaPipe).
   También incluye un generador de movimiento simulado para probar sin cámara. */
(function (root) {
  'use strict';
  var LM = { ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28 };
  var VIS = 0.45;
  var CONN = [[11, 13], [13, 15], [12, 14], [14, 16], [11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];

  function ang(a, b, c) {
    var v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
    var m = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
    if (!m) return NaN;
    return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / m))) * 180 / Math.PI;
  }
  function pick(lm, w, h) {
    var sc = function (s) { return ['s', 'e', 'w', 'h', 'k', 'a'].reduce(function (t, k) { return t + ((lm[LM[s + k]] || {}).visibility || 0); }, 0); };
    var sd = sc('l') >= sc('r') ? 'l' : 'r';
    var g = function (k) {
      var p = lm[LM[sd + k]];
      return p && (p.visibility == null || p.visibility >= VIS) ? { x: p.x * w, y: p.y * h } : null;
    };
    return { sd: sd, s: g('s'), e: g('e'), w: g('w'), h: g('h'), k: g('k'), a: g('a') };
  }
  function sm(st, k, v) {
    st.sm = st.sm || {};
    var p = st.sm[k];
    return (st.sm[k] = (p == null || isNaN(p)) ? v : p * 0.3 + v * 0.7);
  }
  function hipDir(p) {
    var dx = p.a.x - p.s.x;
    if (Math.abs(dx) < 1) return 'sag';
    var ly = p.s.y + (p.h.x - p.s.x) * (p.a.y - p.s.y) / dx;
    return p.h.y > ly ? 'sag' : 'pike';
  }
  function horizontal(p) { return Math.abs(p.s.y - p.a.y) < Math.abs(p.s.x - p.a.x) * 0.7; }
  var HIPMSG = { sag: 'Sube la cadera, cuerpo recto', pike: 'Baja la cadera, cuerpo recto' };

  /* ---------- Flexiones ---------- */
  function flex() {
    var st = { phase: 'up', reps: 0, minE: 180, minB: 180, dir: 'sag', tD: 0, lv: '' };
    return {
      kind: 'rep', st: st,
      step: function (lm, w, h, t) {
        var p = pick(lm, w, h);
        if (!(p.s && p.e && p.w && p.h && p.a)) return { ok: false, msg: 'Que se vea tu cuerpo completo, de lado' };
        if (!horizontal(p)) return { ok: false, msg: 'Colócate en posición de plancha, de lado a la cámara' };
        var E = sm(st, 'e', ang(p.s, p.e, p.w)), B = sm(st, 'b', ang(p.s, p.h, p.a)), ev = null, live = null;
        if (st.phase === 'up') {
          if (E < 150) { st.phase = 'down'; st.minE = E; st.minB = B; st.dir = hipDir(p); st.tD = t; st.lv = ''; }
        } else {
          if (E < st.minE) st.minE = E;
          if (B < st.minB) { st.minB = B; st.dir = hipDir(p); }
          if (B < 160 && !st.lv) { st.lv = HIPMSG[hipDir(p)]; live = st.lv; }
          if (E >= 150) {
            st.phase = 'up';
            if (t - st.tD >= 350) {
              var issues = [];
              if (st.minE > 100) issues.push('Baja más, lleva el pecho al suelo');
              if (st.minB < 160) issues.push(HIPMSG[st.dir]);
              st.reps++;
              ev = { n: st.reps, good: !issues.length, issues: issues, minE: Math.round(st.minE), minB: Math.round(st.minB) };
            }
          }
        }
        return { ok: true, E: E, B: B, phase: st.phase, ev: ev, live: live };
      }
    };
  }

  /* ---------- Sentadillas ---------- */
  function sent() {
    var st = { phase: 'up', reps: 0, minK: 180, maxL: 0, tD: 0, lv: '' };
    return {
      kind: 'rep', st: st,
      step: function (lm, w, h, t) {
        var p = pick(lm, w, h);
        if (!(p.s && p.h && p.k && p.a)) return { ok: false, msg: 'Que se vea tu cuerpo completo, de lado' };
        var K = sm(st, 'k', ang(p.h, p.k, p.a));
        var L = sm(st, 'l', Math.abs(Math.atan2(p.s.x - p.h.x, p.h.y - p.s.y)) * 180 / Math.PI), ev = null, live = null;
        if (st.phase === 'up') {
          if (K < 155) { st.phase = 'down'; st.minK = K; st.maxL = L; st.tD = t; st.lv = ''; }
        } else {
          if (K < st.minK) st.minK = K;
          if (L > st.maxL) st.maxL = L;
          if (L > 45 && !st.lv) { st.lv = 'Mantén el pecho erguido'; live = st.lv; }
          if (K >= 158) {
            st.phase = 'up';
            if (t - st.tD >= 400) {
              var issues = [];
              if (st.minK > 100) issues.push('Baja más, hasta que el muslo quede paralelo');
              if (st.maxL > 45) issues.push('Mantén el pecho erguido');
              st.reps++;
              ev = { n: st.reps, good: !issues.length, issues: issues, minE: Math.round(st.minK), minB: Math.round(st.maxL) };
            }
          }
        }
        return { ok: true, E: K, B: L, phase: st.phase, ev: ev, live: live };
      }
    };
  }

  /* ---------- Plancha (isométrica) ---------- */
  function plan() {
    var st = { hold: 0, total: 0, last: null, tick: 0 };
    return {
      kind: 'hold', st: st,
      step: function (lm, w, h, t) {
        var dt = st.last == null ? 0 : Math.min(250, t - st.last) / 1000;
        st.last = t;
        var p = pick(lm, w, h);
        if (!(p.s && p.h && p.a)) return { ok: false, msg: 'Que se vea tu cuerpo completo, de lado' };
        if (!horizontal(p)) return { ok: false, msg: 'Colócate en posición de plancha, de lado a la cámara' };
        var B = sm(st, 'b', ang(p.s, p.h, p.a)), good = B >= 163;
        st.total += dt;
        if (good) st.hold += dt;
        var ev = null, tk = Math.floor(st.hold / 10) * 10;
        if (tk > st.tick) { st.tick = tk; ev = { tick: tk }; }
        return { ok: true, B: B, good: good, hold: st.hold, ev: ev, msg: good ? 'Buen cuerpo, aguanta' : HIPMSG[hipDir(p)] };
      }
    };
  }

  function make(ex) { return ex === 'sent' ? sent() : ex === 'plan' ? plan() : flex(); }

  /* ---------- Movimiento simulado (modo demostración, sin cámara) ---------- */
  var DW = 480, DH = 640;
  function blank() { var a = []; for (var i = 0; i < 33; i++) a.push({ x: 0, y: 0, visibility: 0 }); return a; }
  function setSide(lm, pts) {
    var map = { s: [11, 12], e: [13, 14], w: [15, 16], h: [23, 24], k: [25, 26], a: [27, 28] };
    Object.keys(pts).forEach(function (k) {
      lm[map[k][0]] = { x: pts[k].x / DW, y: pts[k].y / DH, visibility: 0.99 };
      lm[map[k][1]] = { x: pts[k].x / DW, y: pts[k].y / DH, visibility: 0.3 };
    });
    return lm;
  }
  function demo(ex, t) {
    var lm = blank(), r, ph, d, kind;
    if (ex === 'sent') {
      var T = 3; r = Math.floor(t / T); ph = (t % T) / T; d = (1 - Math.cos(2 * Math.PI * ph)) / 2;
      kind = r % 5 === 3 ? 'shallow' : r % 5 === 4 ? 'lean' : 'good';
      var Dmin = kind === 'shallow' ? 234 : 199, D = 270 - (270 - Dmin) * d, sx = 0.45 * (270 - D);
      var A = { x: 240, y: 560 }, H = { x: A.x - sx, y: A.y - Math.sqrt(Math.max(0, D * D - sx * sx)) };
      var vx = H.x - A.x, vy = H.y - A.y, len = Math.hypot(vx, vy), off = Math.sqrt(Math.max(0, 135 * 135 - len * len / 4));
      var K = { x: (A.x + H.x) / 2 + (-vy / len) * off, y: (A.y + H.y) / 2 + (vx / len) * off };
      var lean = 0.12 + (kind === 'lean' ? 0.95 : 0.25) * d;
      var S = { x: H.x + 150 * Math.sin(lean), y: H.y - 150 * Math.cos(lean) };
      return setSide(lm, { s: S, e: { x: S.x + 20, y: S.y + 70 }, w: { x: S.x + 70, y: S.y + 60 }, h: H, k: K, a: A });
    }
    if (ex === 'plan') {
      var m = t % 14, sagp = m < 8 ? 0 : m < 11 ? 55 : 0;
      var S2 = { x: 380, y: 380 }, A2 = { x: 100, y: 440 };
      return setSide(lm, { s: S2, e: { x: 380, y: 430 }, w: { x: 410, y: 440 }, h: { x: S2.x + (A2.x - S2.x) * 0.55, y: S2.y + (A2.y - S2.y) * 0.55 + sagp }, k: { x: S2.x + (A2.x - S2.x) * 0.8, y: S2.y + (A2.y - S2.y) * 0.8 + sagp * 0.5 }, a: A2 });
    }
    var T2 = 2.4; r = Math.floor(t / T2); ph = (t % T2) / T2; d = (1 - Math.cos(2 * Math.PI * ph)) / 2;
    kind = r % 5 === 3 ? 'shallow' : r % 5 === 4 ? 'sag' : 'good';
    var Dm = kind === 'shallow' ? 168 : 128, Dd = 188 - (188 - Dm) * d, sag = kind === 'sag' ? 55 * d : 0;
    var W = { x: 380, y: 440 }, S3 = { x: 380, y: 440 - Dd }, A3 = { x: 100, y: 440 };
    var mid = { x: (S3.x + W.x) / 2, y: (S3.y + W.y) / 2 }, ho = Math.sqrt(Math.max(0, 95 * 95 - Dd * Dd / 4));
    return setSide(lm, { s: S3, e: { x: mid.x - ho, y: mid.y }, w: W, h: { x: S3.x + (A3.x - S3.x) * 0.55, y: S3.y + (A3.y - S3.y) * 0.55 + sag }, k: { x: S3.x + (A3.x - S3.x) * 0.8, y: S3.y + (A3.y - S3.y) * 0.8 + sag * 0.5 }, a: A3 });
  }

  var API = { make: make, demo: demo, CONN: CONN, DW: DW, DH: DH, ang: ang };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.GU = API;
})(typeof window !== 'undefined' ? window : this);
