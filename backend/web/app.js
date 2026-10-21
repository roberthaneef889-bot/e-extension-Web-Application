(function () {
  'use strict';
  const $app = document.getElementById('app');
  let session = load('session', null);
  let view = 'auth';
  let flash = '';
  let supTab = 'submitted';

  const FIELDS = [
    ['location', 'Location (village / site)', 0],
    ['activities', 'Activities performed today', 5],
    ['skills_gained', 'Skills or knowledge gained', 3],
    ['challenges', 'Challenges faced', 3],
    ['solutions', 'How the challenges were solved', 3],
    ['general_comments', 'Additional comments', 2]
  ];
  const LABELS = { draft: 'Draft', submitted: 'Sent', approved: 'Approved', rejected: 'Needs correction' };

  // ---------- helpers ----------
  function load(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function drop(k) { try { localStorage.removeItem(k); } catch (e) {} }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const key = n => n + ':' + (session ? session.email : '');
  const getQ = () => load(key('queue'), []);
  const setQ = q => save(key('queue'), q);
  const $ = id => document.getElementById(id);
  function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function snip(s) { s = s || ''; return s.length > 120 ? s.slice(0, 120) + '...' : s; }

  async function api(method, path, body) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    let res;
    try {
      res = await fetch(path, {
        method: method,
        headers: Object.assign({ 'Content-Type': 'application/json' }, session ? { Authorization: 'Bearer ' + session.token } : {}),
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl.signal
      });
    } catch (e) {
      clearTimeout(timer);
      return { offline: true, error: 'No connection to the server.' };
    }
    clearTimeout(timer);
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (res.status === 401 && session) { logout(true); return { error: 'Session expired' }; }
    if (!res.ok) {
      let d = data && data.detail;
      if (Array.isArray(d)) d = 'Please check your input: ' + d[0].msg;
      return { error: d || 'Something went wrong', status: res.status };
    }
    return { data: data };
  }

  // ---------- page frame ----------
  function bannerHTML() {
    let h = '';
    if (!navigator.onLine) h += '<div class="notice warn">No internet. Your work is saved on this phone and will be sent when the signal returns.</div>';
    const n = session ? getQ().length : 0;
    if (n) h += '<div class="notice">' + n + ' report(s) waiting to be sent.</div>';
    if (flash) { h += '<div class="notice">' + esc(flash) + '</div>'; flash = ''; }
    return h;
  }
  function refreshBanner() { const b = $('banner'); if (b) b.innerHTML = bannerHTML(); }
  function shell(inner) {
    $app.innerHTML =
      '<header><div class="brand">e-Extension</div>' +
      (session ? '<div class="who">' + esc(session.name) + '</div><button class="link" id="logout">Log out</button>' : '') +
      '</header><div id="banner">' + bannerHTML() + '</div><main>' + inner + '</main>';
    if ($('logout')) $('logout').onclick = () => logout();
  }

  // ---------- login / register ----------
  function inp(id, label, type, val) {
    return '<label for="' + id + '">' + label + '</label><input id="' + id + '" type="' + type + '" value="' + esc(val || '') +
      '"' + (type === 'email' ? ' autocapitalize="none" autocomplete="email"' : '') + ' required>';
  }
  function authView(mode, err) {
    view = 'auth';
    mode = mode || 'login';
    const reg = mode === 'register';
    shell(
      '<h2>' + (reg ? 'Create account' : 'Log in') + '</h2><form id="f">' +
      (reg ? inp('name', 'Full name', 'text') : '') +
      inp('email', 'Email', 'email') +
      inp('password', 'Password (6 or more characters)', 'password') +
      (reg ? inp('registration_number', 'Registration number', 'text') + inp('program', 'Program (e.g. Computer Science)', 'text') + inp('year', 'Year of study', 'number', '2') : '') +
      '<p class="error" id="err">' + esc(err || '') + '</p>' +
      '<button class="btn primary" id="go">' + (reg ? 'Create account' : 'Log in') + '</button></form>' +
      '<button class="btn" id="swap">' + (reg ? 'I already have an account' : 'Create a new account') + '</button>'
    );
    $('swap').onclick = () => authView(reg ? 'login' : 'register');
    $('f').onsubmit = async e => {
      e.preventDefault();
      const v = id => $(id).value.trim();
      const body = reg
        ? { name: v('name'), email: v('email'), password: $('password').value, registration_number: v('registration_number'), program: v('program'), year: parseInt(v('year'), 10) || 2 }
        : { email: v('email'), password: $('password').value };
      $('go').disabled = true; $('go').textContent = 'Please wait...';
      const res = await api('POST', reg ? '/register' : '/login', body);
      if (res.error) { $('err').textContent = res.error; $('go').disabled = false; $('go').textContent = reg ? 'Create account' : 'Log in'; return; }
      session = { token: res.data.token, name: res.data.name, role: res.data.role, email: body.email.toLowerCase() };
      save('session', session);
      render();
    };
  }

  function logout(expired) {
    const n = session ? getQ().length : 0;
    if (!expired && n && !confirm(n + ' report(s) are not sent yet. They stay on this phone until you log in again with signal. Log out anyway?')) return;
    if (session) drop(key('cache'));
    session = null; drop('session');
    authView('login', expired ? 'Your session expired. Please log in again.' : '');
  }

  // ---------- offline queue ----------
  async function sendItem(it) {
    const res = it.op === 'create' ? await api('POST', '/reports', it.body) : await api('PUT', '/reports/' + it.reportId, it.body);
    if (res.error) return res;
    if (it.submit) {
      const s = await api('POST', '/reports/' + res.data.id + '/submit');
      if (s.error) { it.op = 'update'; it.reportId = res.data.id; it.key = 'upd:' + res.data.id; return s; }
    }
    return res;
  }
  let flushing = false;
  async function flushQueue() {
    if (flushing || !session || session.role !== 'student') return 0;
    flushing = true;
    let done = 0;
    const q = getQ(), rest = [];
    for (let i = 0; i < q.length; i++) {
      const it = q[i];
      if (it.error) { rest.push(it); continue; }
      const r = await sendItem(it);
      if (r.offline) { rest.push.apply(rest, q.slice(i)); break; }
      if (r.error) { it.error = r.error; rest.push(it); continue; }
      done++;
    }
    setQ(rest);
    flushing = false;
    return done;
  }
  function removeKeys(keys) { setQ(getQ().filter(i => keys.indexOf(i.key) === -1)); }
  function upsert(item, origKey) { const q = getQ().filter(i => i.key !== item.key && i.key !== origKey); q.push(item); setQ(q); }

  async function saveReport(ctx, body, submit) {
    let item, origKey = null;
    if (ctx.pen) { item = Object.assign({}, ctx.pen, { body: body, submit: submit }); delete item.error; origKey = ctx.pen.key; }
    else if (ctx.rep) item = { key: 'upd:' + ctx.rep.id, op: 'update', reportId: ctx.rep.id, body: body, submit: submit };
    else item = { key: 'new:' + body.report_date, op: 'create', body: body, submit: submit };
    const startKey = item.key, wasCreate = item.op === 'create';
    const r = await sendItem(item);
    if (r.offline) { upsert(item, origKey); return { queued: true }; }
    if (r.error) {
      if (wasCreate && item.op === 'update') { removeKeys([startKey, origKey]); return { error: 'Saved as a draft, but could not submit: ' + r.error }; }
      return { error: r.error };
    }
    removeKeys([startKey, origKey]);
    return { ok: true };
  }

  // ---------- student screens ----------
  function card(r, attr) {
    const fb = r.feedback && r.feedback.length ? r.feedback[r.feedback.length - 1].comment : '';
    return '<div class="card" ' + attr + '><div class="row"><b>' + esc(r.report_date) + '</b><span class="badge ' + esc(r.status) + '">' + esc(LABELS[r.status] || r.status) + '</span></div><p>' + esc(snip(r.activities)) + '</p>' +
      (fb ? '<p class="fb">Supervisor: ' + esc(fb) + '</p>' : '') + '</div>';
  }
  function drawHome(reports, state, msg) {
    if (view !== 'home') return;
    const q = getQ();
    const pendIds = q.filter(i => i.op === 'update').map(i => i.reportId);
    const shown = reports.filter(r => pendIds.indexOf(r.id) === -1);
    let h = '<h2>My reports</h2><button class="btn primary" id="new">+ New daily report</button>';
    if (state === 'loading') h += '<p class="muted">Loading...</p>';
    if (state === 'offline') h += '<p class="muted">No connection. Showing the reports saved on this phone.</p>';
    if (state === 'error') h += '<p class="error">' + esc(msg) + '</p>';
    q.forEach((it, i) => {
      h += '<div class="card" data-pending="' + i + '"><div class="row"><b>' + esc(it.body.report_date) + '</b><span class="badge waiting">Waiting to send</span></div><p>' + esc(snip(it.body.activities)) + '</p>' +
        (it.error ? '<p class="error">Could not send: ' + esc(it.error) + ' (tap to fix)</p>' : '') + '</div>';
    });
    shown.forEach(r => { h += card(r, 'data-report="' + r.id + '"'); });
    if (!shown.length && !q.length && state !== 'loading') h += '<p class="muted">No reports yet. Tap the blue button to write your first one.</p>';
    shell(h);
    $('new').onclick = () => studentForm({});
    document.querySelectorAll('[data-pending]').forEach(el => { el.onclick = () => studentForm({ pen: q[+el.dataset.pending] }); });
    document.querySelectorAll('[data-report]').forEach(el => { el.onclick = () => studentForm({ rep: reports.find(r => String(r.id) === el.dataset.report) }); });
  }
  async function studentHome() {
    view = 'home';
    const cached = load(key('cache'), null);
    drawHome(cached || [], cached ? '' : 'loading');
    const res = await api('GET', '/reports');
    if (res.data) { save(key('cache'), res.data); drawHome(res.data, ''); }
    else if (res.offline) drawHome(cached || [], 'offline');
    else if (res.error) drawHome(cached || [], 'error', res.error);
    flushQueue().then(n => { if (n && view === 'home') studentHome(); else refreshBanner(); });
  }

  function studentForm(ctx) {
    view = 'form';
    const rep = ctx.rep, pen = ctx.pen;
    const data = pen ? pen.body : (rep || {});
    const editable = !rep || ['draft', 'rejected'].indexOf(rep.status) !== -1;
    const isNew = !rep && !(pen && pen.op === 'update');
    const date = data.report_date || today();
    const fb = rep && rep.feedback ? rep.feedback : [];
    let h = '<button class="btn" id="back">&larr; Back</button><h2>' + (isNew ? 'New report' : 'Report') + (rep ? ' (' + esc(LABELS[rep.status] || rep.status) + ')' : '') + '</h2>';
    fb.forEach(f => { h += '<p class="fb">Supervisor: ' + esc(f.comment) + '</p>'; });
    h += '<label for="date">Date</label><input id="date" type="date" value="' + esc(date) + '" max="' + today() + '"' + (isNew ? '' : ' disabled') + '>';
    FIELDS.forEach(f => {
      const k = f[0], label = f[1], rows = f[2], v = esc(data[k] || ''), ro = editable ? '' : ' readonly';
      h += '<label for="' + k + '">' + label + '</label>' +
        (rows ? '<textarea id="' + k + '" rows="' + rows + '"' + ro + '>' + v + '</textarea>' : '<input id="' + k + '" type="text" value="' + v + '"' + ro + '>');
    });
    h += '<p class="error" id="err"></p>';
    if (editable) h += '<button class="btn" id="draft">Save draft</button><button class="btn primary" id="submit">Submit report</button>';
    else h += '<p class="muted">This report was sent and cannot be changed unless your supervisor asks for a correction.</p>';
    shell(h);
    $('back').onclick = studentHome;
    if (!editable) return;
    async function doSave(submit) {
      const body = { report_date: isNew ? $('date').value : date };
      FIELDS.forEach(f => { body[f[0]] = $(f[0]).value; });
      if (!body.report_date) { $('err').textContent = 'Please choose a date.'; return; }
      if (submit && !body.activities.trim()) { $('err').textContent = 'Write your activities before submitting.'; return; }
      $('draft').disabled = true; $('submit').disabled = true;
      const r = await saveReport({ rep: rep, pen: pen }, body, submit);
      if (r.error) { $('err').textContent = r.error; $('draft').disabled = false; $('submit').disabled = false; return; }
      flash = r.queued ? 'Saved on this phone. It will be sent when you have signal.' : (submit ? 'Report submitted.' : 'Draft saved.');
      studentHome();
    }
    $('draft').onclick = () => doSave(false);
    $('submit').onclick = () => { if (confirm('Submit this report? You cannot change it afterwards unless your supervisor asks for a correction.')) doSave(true); };
  }

  // ---------- supervisor screens ----------
  const TABS = [['submitted', 'To review'], ['approved', 'Approved'], ['rejected', 'Sent back']];
  const fv = (label, val) => val ? '<b>' + label + '</b><div class="field-text">' + esc(val) + '</div>' : '';
  function supCard(r) {
    let h = '<div class="card"><div class="row"><b>' + esc(r.student_name) + '</b><span>' + esc(r.report_date) + '</span></div>' +
      fv('Location', r.location) + fv('Activities', r.activities) + fv('Skills gained', r.skills_gained) +
      fv('Challenges', r.challenges) + fv('Solutions', r.solutions) + fv('Comments', r.general_comments);
    (r.feedback || []).forEach(f => { h += '<p class="fb">Supervisor: ' + esc(f.comment) + '</p>'; });
    if (supTab === 'submitted') {
      h += '<label for="c-' + r.id + '">Your comment</label><textarea id="c-' + r.id + '" rows="2"></textarea>' +
        '<button class="btn good" data-act="approve" data-id="' + r.id + '">Approve</button>' +
        '<button class="btn bad" data-act="reject" data-id="' + r.id + '">Send back for correction</button>';
    }
    return h + '</div>';
  }
  async function supervisorHome() {
    view = 'sup';
    const tabs = '<div class="tabs">' + TABS.map(t => '<button data-tab="' + t[0] + '" class="' + (t[0] === supTab ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>';
    function bindTabs() { document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => { supTab = b.dataset.tab; supervisorHome(); }; }); }
    shell(tabs + '<p class="muted">Loading...</p>'); bindTabs();
    const res = await api('GET', '/supervisor/reports?status=' + supTab);
    if (view !== 'sup') return;
    let body;
    if (res.error) body = '<p class="error">' + esc(res.error) + '</p><button class="btn" id="retry">Try again</button>';
    else if (!res.data.length) body = '<p class="muted">No reports here.</p>';
    else body = res.data.map(supCard).join('');
    shell(tabs + body); bindTabs();
    if ($('retry')) $('retry').onclick = supervisorHome;
    document.querySelectorAll('[data-act]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.id, act = b.dataset.act, comment = $('c-' + id).value;
        if (act === 'reject' && !comment.trim()) { alert('Please explain what must be corrected.'); return; }
        b.disabled = true;
        const r = await api('POST', '/reports/' + id + '/' + act, { comment: comment });
        if (r.error) { alert(r.error); b.disabled = false; return; }
        flash = act === 'approve' ? 'Report approved.' : 'Report sent back to the student.';
        supervisorHome();
      };
    });
  }

  // ---------- start ----------
  function render() {
    if (!session) authView('login');
    else if (session.role === 'student') studentHome();
    else supervisorHome();
  }
  window.addEventListener('offline', refreshBanner);
  window.addEventListener('online', () => {
    refreshBanner();
    if (session && session.role === 'student') flushQueue().then(n => { if (n && view === 'home') studentHome(); else refreshBanner(); });
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
  render();
})();
