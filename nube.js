/* Cuentas reales y datos compartidos (Supabase).
   - Cada cliente guarda su documento "datos"; el entrenador guarda el "plan" de cada cliente. Así nadie pisa lo del otro.
   - Mensajes, avisos, reservas y pagos son filas sueltas. Si no hay internet esperan en una cola.
   - La app avisa con NB.cambio() cuando algo pudo cambiar; NB.sync() envía y luego trae lo nuevo. */
(function () {
  'use strict';
  const C = window.FITNESS_CFG || {}, URL_ = (C.url || '').replace(/\/+$/, '');
  const NB = window.NB = { on: !!(URL_ && C.key), listo: false, ocupado: false };
  const LS = { ses: 'fitness-ses', cola: 'fitness-cola' };
  const lee = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const pone = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  NB.id = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));
  if (!NB.on) { NB.cambio = () => {}; return; }

  /* ---------- Conexión ---------- */
  let ses = lee(LS.ses, null), cola = lee(LS.cola, []), refresco = null;
  NB.sesion = () => ses;
  const err = (st, msg, code) => Object.assign(new Error(msg || 'error'), { st, code: code || '' });
  async function pide(ruta, op, conToken) {
    const h = Object.assign({ apikey: C.key, 'Content-Type': 'application/json' }, op.headers || {});
    if (conToken) h.Authorization = 'Bearer ' + await token();
    let r;
    try { r = await fetch(URL_ + ruta, { method: op.method || 'GET', headers: h, body: op.body === undefined ? undefined : JSON.stringify(op.body) }); }
    catch (e) { throw err(0, 'red'); }
    const t = await r.text(); let j = null;
    try { j = t ? JSON.parse(t) : null; } catch (e) {}
    if (!r.ok) throw err(r.status, (j && (j.message || j.msg || j.error_description || j.error)) || '', j && (j.error_code || j.code));
    return j;
  }
  function guardaSes(j) {
    ses = { at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, uid: j.user.id };
    pone(LS.ses, ses);
  }
  async function token() {
    if (!ses) throw err(401, 'sesion');
    if (ses.exp - 60000 > Date.now()) return ses.at;
    if (!refresco) refresco = pide('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: ses.rt } })
      .then(guardaSes, e => { if (e.st >= 400 && e.st < 500 && e.st !== 429) { cierra('Tu sesión venció. Ingresa otra vez.'); } throw e; })
      .finally(() => { refresco = null; });
    await refresco;
    return ses.at;
  }
  NB.token = token;
  const db = (m, ruta, body, prefer) => pide('/rest/v1/' + ruta, { method: m, body, headers: prefer ? { Prefer: prefer } : {} }, true);

  /* ---------- Ingreso ---------- */
  function cierra(msg) {
    ses = null; cola = []; pone(LS.ses, null); pone(LS.cola, null); NB.listo = false; D = {}; imgs = {};
    S = def(); S.err = msg || ''; save(); render();
  }
  NB.entrar = async (correo, clave) => {
    guardaSes(await pide('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: correo, password: clave } }));
  };
  NB.crear = async (correo, clave, codigo, nombre) => {
    const j = await pide('/auth/v1/signup', { method: 'POST', body: { email: correo, password: clave, data: { codigo, nombre } } });
    if (!j || !j.access_token) throw err(0, 'confirma');
    guardaSes(j);
  };
  NB.textoError = (e, alta) => {
    const m = (e.message || '') + ' ' + e.code;
    if (m.includes('confirma') || m.includes('email_not_confirmed')) return 'Revisa tu correo y confirma tu cuenta antes de ingresar.';
    if (e.st === 0) return 'No hay conexión. Revisa tu internet e intenta otra vez.';
    if (e.st === 429) return 'Demasiados intentos. Espera unos minutos.';
    if (/already|user_exists/i.test(m)) return 'Ese correo ya tiene una cuenta. Ingresa con tu contraseña.';
    if (/weak_password|password/i.test(m) && alta) return 'Elige una contraseña más larga, de al menos 8 caracteres.';
    if (/email/i.test(m) && alta) return 'Revisa el correo: parece que no es válido.';
    if (alta && /codigo_invalido|Database error/.test(m)) return 'El código no es válido o ya se usó. Pídele uno nuevo a tu entrenador.';
    if (e.st === 400) return 'Correo o contraseña incorrectos.';
    return 'No se pudo completar. Intenta otra vez en un momento.';
  };
  NB.salir = async () => {
    await NB.sync();
    if (cola.length || sucioDatos() || sucioPlan() || sucioAj()) { S.toast = 'Hay cambios sin enviar. Conéctate a internet antes de salir.'; render(); return; }
    try { await pide('/auth/v1/logout?scope=local', { method: 'POST' }, true); } catch (e) {}
    cierra('');
  };

  /* ---------- Cola de envíos ---------- */
  NB.envia = (m, ruta, body, extra) => { cola.push({ m, ruta, body, extra }); pone(LS.cola, cola); NB.cambio(); };
  async function vacia() {
    while (cola.length) {
      const q = cola[0];
      try { await db(q.m, q.ruta, q.body, 'return=minimal'); }
      catch (e) {
        if (e.st === 0 || e.st === 401 || e.st === 429 || e.st >= 500) throw e;
        if (q.extra === 'reserva') S.toast = 'Ese horario acaba de ocuparse. Elige otro.';
        else if (e.st !== 409) { S.toast = 'Un cambio no se pudo guardar.'; console.warn('nube', q.m, q.ruta, e.st, e.message); }
        hayCambio = true;
      }
      cola.shift(); pone(LS.cola, cola);
    }
  }

  /* ---------- Documentos ---------- */
  let D = {}, imgs = {}, hayCambio = false;
  const hash = o => { const s = JSON.stringify(o); let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return s.length + ':' + h; };
  const PLAN0 = () => ['Desayuno', 'Almuerzo', 'Snack', 'Cena'].map(k => ({ k, x: 'Por definir', kc: 0 }));
  const docDatos = () => ({
    routine: S.routine, weights: S.weights, hist: S.hist, records: S.records, streak: S.streak, lastDay: S.lastDay, guLog: S.guLog || [],
    nu: { day: S.nu.day, done: S.nu.done, water: S.nu.water, ex: S.nu.ex || [] }, ev: { rows: S.ev.rows, photos: S.ev.photos }, badges: S.badges || [], av: S.avatars.c
  });
  const docPlan = () => ({ rutina: S.rut || null, comidas: S.nu.plan, meta: S.nu.meta, objetivo: S.ev.goal, nota: S.ev.note });
  const docAj = () => ({ cfg: S.cfg, privado: { templates: S.templates, av: S.avatars.t } });
  function aplica(datos, plan, cli) {
    const d = datos || {}, p = plan || {}, nu = d.nu || {}, ev = d.ev || {};
    S.rut = p.rutina || null;
    S.routine = d.routine || { name: 'Sin rutina todavía', items: [], v: 0 };
    if (S.rut && S.rut.v !== S.routine.v) S.routine = { name: S.rut.name, v: S.rut.v, items: S.rut.items.map(i => Object.assign({}, i, { done: 0 })) };
    S.weights = d.weights || []; S.hist = d.hist || []; S.records = d.records || {}; S.streak = d.streak || 0; S.lastDay = d.lastDay || '';
    S.guLog = d.guLog || []; S.badges = d.badges || [];
    S.nu = { day: nu.day || iso(0), done: nu.done || [], water: nu.water || 0, ex: nu.ex || [], plan: p.comidas || PLAN0(), meta: p.meta || 8 };
    S.ev = { goal: p.objetivo || cli.goal || '', note: p.nota || '', rows: ev.rows || [], photos: ev.photos || [] };
    S.avatars.c = d.av || { img: 'avatar-02' };
  }
  const sy = () => S.sy || (S.sy = { vd: -1, hd: '', hp: '', ha: '' });
  const esC = () => S.auth === 'c', esT = () => S.auth === 't', yo = () => S.clients[S.cur || 0];
  const sucioDatos = () => esC() && NB.listo && sy().vd >= 0 && hash(docDatos()) !== sy().hd;
  const sucioPlan = () => esT() && NB.listo && S.cur != null && yo() && hash(docPlan()) !== sy().hp;
  const sucioAj = () => esT() && NB.listo && sy().ha !== '' && hash(docAj()) !== sy().ha;

  async function sube() {
    if (sucioDatos()) {
      const doc = docDatos(), h = hash(doc);
      const r = await db('PATCH', `cliente_datos?cliente_id=eq.${yo().id}&version=eq.${sy().vd}&select=version`, { datos: doc }, 'return=representation');
      if (r && r[0]) { sy().vd = r[0].version; sy().hd = h; if (D[yo().id]) { D[yo().id].vd = r[0].version; D[yo().id].datos = JSON.parse(JSON.stringify(doc)); } } else sy().vd = -2; // otro dispositivo guardó antes: se trae lo suyo
    }
    if (sucioPlan()) {
      const c = yo(), doc = docPlan(), h = hash(doc);
      const r = await db('PATCH', `cliente_plan?cliente_id=eq.${c.id}&select=version`, { plan: doc }, 'return=representation');
      if (r && r[0] && D[c.id]) { D[c.id].plan = JSON.parse(JSON.stringify(doc)); D[c.id].vp = r[0].version; }
      if (yo() === c) sy().hp = h;
    }
    if (sucioAj()) {
      const doc = docAj(), h = hash(doc);
      await db('PATCH', 'ajustes?id=eq.1', doc, 'return=minimal'); sy().ha = h;
    }
  }

  /* ---------- Traer lo nuevo ---------- */
  const dias = f => Math.round((new Date(f + 'T12:00:00') - new Date(iso(0) + 'T12:00:00')) / 864e5);
  const fila = c => { const pay = dias(c.vence); return { id: c.id, n: c.nombre, goal: c.objetivo, plan: c.plan, amt: +c.monto, vence: c.vence, pay, paid: pay > 3, method: c.metodo, codigo: c.codigo, cuenta: !!c.user_id, days: null, rc: null, av: null }; };
  const aviso = a => ({ i: a.id, t: a.titulo, x: a.texto, k: a.tipo, r: a.leido, w: Date.parse(a.creado) });
  const pon = (k, v) => { if (JSON.stringify(S[k]) !== JSON.stringify(v)) { S[k] = v; hayCambio = true; } };
  function ponReservas(R) {
    const B = [], V = {}, Q = {};
    R.forEach(r => { const k = r.dia + '|' + r.hora; B.push(k); if (r.es_virtual) V[k] = true; const c = S.clients.find(x => x.id === r.cliente_id); Q[k] = c ? c.n : ''; });
    pon('bookings', B); pon('virtual', V); pon('quien', Q);
  }
  async function trae() {
    const rol = esT() ? 't' : 'c', hoy = iso(0);
    const base = [
      db('GET', 'clientes?activo=is.true&order=creado'),
      db('GET', `reservas?dia=gte.${hoy}&order=dia,hora`),
      db('GET', `mensajes?order=creado.desc&limit=${rol === 't' ? 500 : 150}`),
      db('GET', `avisos?para=eq.${rol}&order=creado.desc&limit=30`),
      db('GET', 'comprobantes?estado=eq.pendiente&select=id,cliente_id,metodo,archivo'),
      db('GET', 'cliente_datos?select=cliente_id,version'),
      db('GET', 'cliente_plan?select=cliente_id,version')
    ];
    if (rol === 't') base.push(db('GET', 'ajustes?select=cfg,privado'), db('GET', `pagos?dia=gte.${iso(200)}&select=monto,dia`));
    else base.push(db('POST', 'rpc/datos_entrenador', {}), db('POST', 'rpc/horas_ocupadas', {}));
    const [cl, re, ms, av, co, vd, vp, x1, x2] = await Promise.all(base);
    if (!ses) return;
    if (rol === 'c' && !cl.length) { cierra('Tu cuenta está desactivada. Habla con tu entrenador.'); return; }
    // Documentos que cambiaron
    const faltaD = vd.filter(v => !D[v.cliente_id] || D[v.cliente_id].vd !== v.version).map(v => v.cliente_id);
    const faltaP = vp.filter(v => !D[v.cliente_id] || D[v.cliente_id].vp !== v.version).map(v => v.cliente_id);
    const faltaI = co.filter(r => imgs[r.id] === undefined).map(r => r.id);
    const [dd, dp, di] = await Promise.all([
      faltaD.length ? db('GET', `cliente_datos?cliente_id=in.(${faltaD})`) : [],
      faltaP.length ? db('GET', `cliente_plan?cliente_id=in.(${faltaP})`) : [],
      faltaI.length ? db('GET', `comprobantes?id=in.(${faltaI})&select=id,img`) : []
    ]);
    if (!ses) return;
    // La persona pudo tocar algo mientras llegaban los datos: eso todavía está en la cola y se envía en la próxima vuelta.
    if (cola.length) { NB.cambio(); return false; }
    dd.forEach(r => { D[r.cliente_id] = Object.assign(D[r.cliente_id] || {}, { datos: r.datos, vd: r.version }); });
    dp.forEach(r => { D[r.cliente_id] = Object.assign(D[r.cliente_id] || {}, { plan: r.plan, vp: r.version }); });
    di.forEach(r => { imgs[r.id] = r.img; });
    const selId = S.sel != null && S.clients[S.sel] ? S.clients[S.sel].id : null, curId = S.cur != null && S.clients[S.cur] ? S.clients[S.cur].id : null;
    pon('clients', cl.map(c => {
      const f = fila(c), d = (D[c.id] && D[c.id].datos) || {}, r = co.find(x => x.cliente_id === c.id);
      if (d.hist && d.hist[0]) f.days = Math.max(0, -dias(d.hist[0].d));
      if (d.av) f.av = d.av;
      if (r) f.rc = { file: r.archivo, m: r.metodo, img: imgs[r.id] || '' };
      return f;
    }));
    const idx = id => { const i = S.clients.findIndex(c => c.id === id); return i < 0 ? null : i; };
    if (selId) S.sel = idx(selId);
    if (rol === 't') S.cur = curId ? idx(curId) : null; else S.cur = 0;
    ponReservas(re);
    pon('msgs', ms.reverse().map(m => ({ c: m.cliente_id, f: m.de, x: m.texto })));
    pon('nt', Object.assign({ c: [], t: [] }, { [rol]: av.map(aviso) }));
    if (rol === 'c') {
      pon('cfg', Object.assign(def().cfg, x1 || {}));
      pon('ocup', x2.map(r => r.dia + '|' + r.hora));
      const c = S.clients[0], d = D[c.id] || {};
      if (d.vd !== sy().vd) { aplica(d.datos, d.plan, c); sy().vd = d.vd; sy().hd = d.datos && d.datos.nu ? hash(docDatos()) : ''; hayCambio = true; }
      else if (faltaP.length) { const m = docDatos(); aplica(m, d.plan, c); hayCambio = true; }
    } else {
      const a = x1[0] || {}, pr = a.privado || {};
      if (sy().ha === '' || hash(docAj()) === sy().ha) {
        const antes = sy().ha;
        S.cfg = Object.assign(def().cfg, a.cfg || {}); if (pr.templates) S.templates = pr.templates; if (pr.av) S.avatars.t = pr.av;
        sy().ha = hash(docAj()); if (antes !== sy().ha) hayCambio = true;
      }
      const mes = {}; x2.forEach(p => { const k = p.dia.slice(0, 7); mes[k] = (mes[k] || 0) + +p.monto; }); pon('mes', mes);
      if (S.cur != null) { const id = yo().id; if (faltaD.includes(id) || faltaP.includes(id)) { if (!sucioPlan()) carga(); hayCambio = true; } }
    }
    NB.chat();
    return true;
  }
  function carga() { const c = yo(), d = D[c.id] || {}; aplica(JSON.parse(JSON.stringify(d.datos || {})), JSON.parse(JSON.stringify(d.plan || {})), c); sy().hp = hash(docPlan()); }
  NB.chat = () => { const c = S.cur != null && yo(); S.chat = c ? (S.msgs || []).filter(m => m.c === c.id) : []; };
  /* El entrenador abre a un cliente: se muestran sus datos. Antes se envía lo pendiente del anterior. */
  NB.abre = i => {
    if (S.cur === i) return;
    if (sucioPlan()) { const c = yo(), doc = docPlan(); NB.envia('PATCH', `cliente_plan?cliente_id=eq.${c.id}`, { plan: doc }); if (D[c.id]) { D[c.id].plan = JSON.parse(JSON.stringify(doc)); } }
    S.cur = i; if (i != null) carga(); NB.chat();
  };

  /* ---------- Ciclo ---------- */
  const escribiendo = () => {
    const a = document.activeElement;
    return (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || S.cele || S.payOpen != null || ['gu', 'ev', 'nc', 'aj'].includes(S.tab) || (S.auth === 't' && (S.tab === 'nu' || S.tab === 'ru' || S.sel != null));
  };
  let timer = 0, activo = null, otra = false;
  NB.cambio = () => { clearTimeout(timer); timer = setTimeout(NB.sync, 900); };
  NB.sync = () => {
    if (activo) { otra = true; return activo; }
    activo = (async () => {
      if (!ses) return;
      try {
        if (!S.auth) {
          const p = await db('GET', `perfiles?id=eq.${ses.uid}`);
          if (!p.length) { cierra('No encontramos tu cuenta. Habla con tu entrenador.'); return; }
          S.auth = S.role = p[0].rol; S.nombre = p[0].nombre; S.cur = S.auth === 'c' ? 0 : null; hayCambio = true;
        }
        await vacia(); await sube(); const ok = await trae();
        if (!ses) return;
        if (ok && !NB.listo) { NB.listo = true; hayCambio = true; }
        if (NB.sinRed) { NB.sinRed = false; hayCambio = true; }
      } catch (e) {
        if (!ses) return;
        if (e.st === 0) { if (!NB.sinRed) { NB.sinRed = true; hayCambio = true; } } else console.warn('nube', e.st, e.message);
      }
      if (S.toast || (hayCambio && !escribiendo())) { hayCambio = false; render(); }
      else if (hayCambio && S.tab === 'ch') { const m = document.getElementById('msgs'); if (m) { m.innerHTML = burbujas(); document.getElementById('main').scrollTop = 1e6; } }
    })().finally(() => { activo = null; if (otra) { otra = false; NB.cambio(); } });
    return activo;
  };
  setInterval(() => { if (ses && !document.hidden) NB.sync(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (ses) NB.sync(); });
  window.addEventListener('online', () => { if (ses) NB.sync(); });

  /* ---------- Acciones del entrenador que necesitan respuesta ---------- */
  NB.guardaCliente = async (id, c) => {
    const f = { nombre: c.nombre, objetivo: c.objetivo, plan: c.plan, monto: c.monto, vence: c.vence };
    const r = id ? await db('PATCH', 'clientes?id=eq.' + id, f, 'return=representation') : await db('POST', 'clientes', f, 'return=representation');
    await NB.sync(); return r[0];
  };
  NB.archiva = async id => { await db('PATCH', 'clientes?id=eq.' + id, { activo: false }, 'return=minimal'); S.sel = null; S.cur = null; await NB.sync(); };
})();
