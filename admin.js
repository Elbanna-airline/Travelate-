(function () {
  var ADMIN = 'm.elbanna@tawasul-eg.com';
  window.QA_MANAGERS = [ADMIN, 'k.alaadine@tawasul-eg.com'];
  var CFG = window.QA_CONFIG || { url: 'https://itcqzqopurxhbxfnppra.supabase.co', key: 'sb_publishable_61ALXJsxW3-bYwESltkmpA_QG4_Mmxu' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function rpc(name, body) {
    return fetch(CFG.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + CFG.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.text().then(function (t) { if (!r.ok) { var m = t; try { m = JSON.parse(t).message; } catch (e) {} throw new Error(m || 'Request failed'); } return t ? JSON.parse(t) : null; }); });
  }
  function token() { try { return localStorage.getItem('tq.token') || sessionStorage.getItem('tq.token'); } catch (e) { return null; } }
  window.qaAdmin = {
    login: function (email, password) { return rpc('qa_login', { p_email: email, p_password: password }).then(function (t) { try { localStorage.setItem('tq.token', t); } catch (e) {} }); },
    setUser: function (email, password, canEdit) {
      if (!token()) return Promise.reject(new Error('Sign out and sign in again, then retry.'));
      return rpc('qa_admin_user', { p_token: token(), p_email: email, p_password: password, p_can_edit: !!canEdit });
    }
  };
  if (!window.TEAM_AGENTS) return;
  function api(action, data) {
    return fetch('/api/departments', { method: action ? 'POST' : 'GET', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: action ? JSON.stringify({ action: action, data: data }) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Request failed'); return j; }); });
  }
  function apply(j) {
    var sales = j.staff.filter(function (p) { return p.dept === 'Sales'; });
    var agents = sales.filter(function (p) { return p.title === 'Agent'; }).map(function (p) { return p.name; });
    if (agents.length) window.TEAM_AGENTS.splice.apply(window.TEAM_AGENTS, [0, window.TEAM_AGENTS.length].concat(agents));
    window.SALES_LEADERS = sales.filter(function (p) { return p.title === 'Team Leader'; }).map(function (p) { return p.name; });
    return j;
  }
  var box, btn, loadedFor;
  function panel(j) {
    var sales = j.staff.filter(function (p) { return p.dept === 'Sales'; });
    var row = function (t, k, id) { return '<div style="display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px solid #e5ecea"><span>' + esc(t) + '</span><button data-del="' + k + '" data-id="' + esc(id) + '" class="button button-secondary">Delete</button></div>'; };
    box.innerHTML = '<div style="background:#fff;border-radius:14px;max-width:640px;width:94%;max-height:88vh;overflow:auto;padding:20px"><div style="display:flex;justify-content:space-between"><h2 style="margin:0">Sales team and users</h2><button id="qx" class="button button-secondary">Close</button></div>' +
      '<h3>Add employee or team leader</h3><input id="qn" placeholder="Full name"> <select id="qt"><option>Agent</option><option>Team Leader</option></select> <button id="qa" class="button button-primary">Add</button>' +
      sales.map(function (p) { return row(p.name + ' · ' + p.title, 'staff', p.id); }).join('') +
      '<h3>Portal users</h3><input id="qe" type="email" placeholder="Email"> <input id="qp" type="password" placeholder="Password (10+)"> <select id="qr"><option>Quality Supervisor</option><option>Team Leader</option><option>Supervisor</option><option>Manager</option></select> <select id="qc"><option value="1">Can audit</option><option value="0">View only</option></select> <button id="qu" class="button button-primary">Create or reset</button>' +
      j.users.map(function (u) { return row(u.email + ' · ' + u.role + (u.canAudit ? ' · auditor' : ''), 'user', u.email); }).join('') + '<p style="color:#667">Built-in accounts are managed in the code.</p></div>';
    var v = function (id) { return document.getElementById(id).value; };
    var run = function (p) { p.then(function (x) { apply(x); panel(x); }).catch(function (e) { alert(e.message); }); };
    document.getElementById('qx').onclick = function () { box.style.display = 'none'; };
    document.getElementById('qa').onclick = function () { run(api('save-staff', { name: v('qn'), dept: 'Sales', title: v('qt') })); };
    document.getElementById('qu').onclick = function () { var e = v('qe').trim().toLowerCase(), pw = v('qp'); run(window.qaAdmin.setUser(e, pw, v('qc') === '1').then(function () { return api('save-user', { email: e, password: pw, role: v('qr'), canAudit: v('qc') === '1' }); })); };
    box.querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () {
      if (!confirm('Delete?')) return;
      var id = b.dataset.id;
      run(b.dataset.del === 'user' ? window.qaAdmin.setUser(id, null, false).then(function () { return api('delete-user', { email: id }); }) : api('delete-staff', { id: id }));
    }; });
  }
  function tick() {
    var u = window.tqUser && window.tqUser.email;
    if (!u) return;
    if (loadedFor !== u) { loadedFor = u; api().then(apply).catch(function () {}); }
    if (window.QA_MANAGERS.indexOf(u) >= 0 && !btn) {
      box = document.createElement('div'); box.style.cssText = 'display:none;position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);align-items:center;justify-content:center';
      btn = document.createElement('button'); btn.textContent = 'Manage team & users'; btn.className = 'button button-primary'; btn.style.cssText = 'position:fixed;right:16px;bottom:64px;z-index:99999';
      btn.onclick = function () { api().then(function (j) { apply(j); box.style.display = 'flex'; panel(j); }).catch(function (e) { alert(e.message); }); };
      document.body.appendChild(box); document.body.appendChild(btn);
    }
    if (btn) btn.style.display = window.QA_MANAGERS.indexOf(u) >= 0 ? '' : 'none';
  }
  setInterval(tick, 1200);
})();
