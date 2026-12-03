/* Marketing Stack Manager - no-build static SPA.
 * Transport: GET to GAS /exec with action + data (cross-origin safe). */
(function () {
  'use strict';

  var CFG = window.MSTACK_CONFIG || {};
  var API = CFG.API_URL || '';
  var app = document.getElementById('app');
  var modal = document.getElementById('modal');
  var modalCard = document.getElementById('modalCard');
  var toastEl = document.getElementById('toast');
  var toastTimer = null;

  /* Disable a button and show a spinner while an action runs; restore on done.
   * Guarantees visible feedback so nobody double-clicks a workflow button. */
  function withBusy(btn, fn) {
    if (!btn) { fn(function () {}); return; }
    var html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="ti ti-loader-2 spin"></i> Working...';
    var restore = function () { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } };
    try { fn(restore); } catch (e) { restore(); throw e; }
  }

  var S = {
    userId: localStorage.getItem('mstack_user_id') || '',
    adminKey: localStorage.getItem('mstack_admin_key') || '',
    profile: null, tools: [], stack: [], categories: [], roles: [], admin: null,
    view: 'dashboard', query: '', cat: 'ALL', status: 'ALL', init: false,
    dbId: ''
  };

  /* ---------- transport ---------- */
  function api(action, args, cb, errcb) {
    if (!API) {
      if (errcb) errcb(new Error('Backend URL not configured. Run deploy first.'));
      else showToast('Backend not configured', true);
      return;
    }
    var q = 'action=' + encodeURIComponent(action) +
            '&data=' + encodeURIComponent(JSON.stringify(args || {})) +
            '&_origin=' + encodeURIComponent(location.origin) +
            '&_cb=' + Date.now();
    var url = API + (API.indexOf('?') === -1 ? '?' : '&') + q;
    var attempts = 0;
    function go() {
      attempts++;
      fetch(url, { method: 'GET', cache: 'no-store' })
        .then(function (r) { return r.text(); })
        .then(function (t) {
          var res;
          try { res = JSON.parse(t); }
          catch (e) { throw new Error('Bad response from backend: ' + t.slice(0, 120)); }
          if (!res.ok) throw new Error(res.error || 'Request failed');
          cb(res.result);
        })
        .catch(function (e) {
          if (attempts < 2 && /Failed to fetch|NetworkError|Abort/i.test(String(e.message))) {
            setTimeout(go, 900); // GAS cold-start retry
          } else if (errcb) errcb(e);
          else showToast(e.message, true);
        });
    }
    go();
  }

  /* ---------- helpers ---------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return '$' + (Number(n) || 0).toLocaleString('en-US'); }
  function initials(name) {
    return String(name || '?').split(/\s+/).slice(0, 2).map(function (x) { return x[0] || ''; }).join('').toUpperCase();
  }
  function showToast(msg, isErr) {
    toastEl.textContent = msg;
    toastEl.className = 'toast' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.add('hidden'); }, 3800);
  }
  function statusBadge(st) {
    var s = String(st || 'ACTIVE').toLowerCase();
    return '<span class="badge ' + s + '">' + esc(s) + '</span>';
  }
  function toolById(id) {
    for (var i = 0; i < S.tools.length; i++) { if (S.tools[i].id === id) return S.tools[i]; }
    return null;
  }
  function prettyRole(r) {
    return String(r || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  }

  /* ---------- modal ---------- */
  function openModal(html) {
    modalCard.innerHTML = html;
    modal.classList.remove('hidden');
  }
  function closeModal() { modal.classList.add('hidden'); modalCard.innerHTML = ''; }
  modal.addEventListener('click', function (e) {
    if (e.target && e.target.getAttribute('data-close')) closeModal();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

  /* ---------- identity ---------- */
  var ROLE_LABELS = {
    CMO: 'CMO — Chief Marketing Officer',
    VP_MARKETING: 'VP Marketing',
    GROWTH_LEAD: 'Growth Lead',
    CONTENT_MARKETER: 'Content Marketer',
    SEO_SPECIALIST: 'SEO Specialist',
    PAID_ADS_MANAGER: 'Paid Ads Manager',
    EMAIL_MARKETER: 'Email Marketer',
    MARKETING_OPS: 'Marketing Ops',
    SOCIAL_MEDIA_MANAGER: 'Social Media Manager',
    PRODUCT_MARKETER: 'Product Marketer',
    BRAND_MANAGER: 'Brand Manager',
    MARKETING_ANALYST: 'Marketing Analyst',
    OTHER: 'Other (type your own)'
  };
  function roleLabel(code) { return ROLE_LABELS[code] || code; }

  function roleSelectHtml(selected) {
    var opts = (S.roles && S.roles.length ? S.roles : Object.keys(ROLE_LABELS)).map(function (r) {
      var sel = r === selected ? ' selected' : '';
      return '<option value="' + esc(r) + '"' + sel + '>' + esc(roleLabel(r)) + '</option>';
    }).join('');
    return '<select class="input" id="pfRole">' + opts + '</select>';
  }

  function ensureIdentity(cb) {
    if (S.profile) { cb(); return; }
    var authed = localStorage.getItem('mstack_user_id');
    if (!authed) { showAuthScreen(); return; }
    S.userId = authed;
    api('bootstrap', { userId: S.userId }, function (res) {
      S.tools = res.tools || [];
      S.stack = res.stack || [];
      S.categories = res.categories || [];
      S.roles = res.roles || [];
      S.dbId = res.dbSheetId || '';
      if (res.profile) { S.profile = res.profile; cb(); }
      else { localStorage.removeItem('mstack_user_id'); showAuthScreen(); }
    }, function () { showAuthScreen(); });
  }

  function logout() {
    localStorage.removeItem('mstack_user_id');
    S.userId = null; S.profile = null; S.stack = []; S.admin = null;
    showAuthScreen();
  }

  /* ---------- auth screen (sign in / create account) ---------- */
  function showAuthScreen() {
    document.getElementById('app').innerHTML =
      '<div class="auth-wrap">' +
        '<div class="auth-card">' +
          '<div class="reg-brand">' +
            '<img src="' + COMPANY.logo + '" alt="' + esc(COMPANY.short) + ' logo" class="reg-logo">' +
            '<div class="reg-brand-text"><div class="reg-org">' + esc(COMPANY.name) + '</div>' +
            '<div class="reg-tag">Marketing Stack Manager</div></div>' +
          '</div>' +
          '<div class="auth-tabs">' +
            '<button class="auth-tab is-on" id="tabIn">Sign in</button>' +
            '<button class="auth-tab" id="tabUp">Create account</button>' +
          '</div>' +
          '<div id="authBody"></div>' +
        '</div>' +
        '<p class="auth-foot">Your stack is stored on the MPVTL register. One account per person.</p>' +
      '</div>';
    var body = document.getElementById('authBody');
    function signIn() {
      body.innerHTML =
        '<div class="field-wrap"><label class="field">Email</label>' +
          '<input class="input" id="inEmail" type="email" placeholder="you@mpvtl.com" autocomplete="email"></div>' +
        '<div class="field-wrap"><label class="field">Password</label>' +
          '<input class="input" id="inPass" type="password" placeholder="Your password" autocomplete="current-password"></div>' +
        '<button class="btn btn-primary" id="inGo" style="width:100%">Sign in</button>' +
        '<div class="help" style="margin-top:12px">Existing account from before passwords? Your default password is <b>mpvtl2026</b> — sign in with it once and set your own anytime.</div>';
      document.getElementById('inGo').addEventListener('click', function () {
        var btn = this, email = document.getElementById('inEmail').value.trim(), pass = document.getElementById('inPass').value;
        if (!email || !pass) { showToast('Email and password are required', true); return; }
        withBusy(btn, function (restore) {
          api('login', { email: email, password: pass }, function (res) {
            S.userId = res.userId; S.profile = res;
            localStorage.setItem('mstack_user_id', S.userId);
            restore(); start();
          }, function (e) { restore(); showToast(e.message, true); });
        });
      });
    }
    function signUp() {
      body.innerHTML =
        '<div class="field-wrap"><label class="field">Full name</label>' +
          '<input class="input" id="upName" placeholder="e.g. Idris Adeleke"></div>' +
        '<div class="field-wrap"><label class="field">Email address</label>' +
          '<input class="input" id="upEmail" type="email" placeholder="you@company.com" autocomplete="email"></div>' +
        '<div class="field-wrap"><label class="field">Your role</label>' + roleSelectHtml('') +
          '<div class="help" id="roleHelp">Pick the closest match — choose Other to type your own title.</div></div>' +
        '<div class="field-wrap hidden" id="customWrap"><label class="field">Your role, in your words</label>' +
          '<input class="input" id="upCustom" placeholder="e.g. Brand Strategist / Content Lead" maxlength="80"></div>' +
        '<div class="field-wrap"><label class="field">Password</label>' +
          '<input class="input" id="upPass" type="password" placeholder="At least 6 characters" autocomplete="new-password"></div>' +
        '<button class="btn btn-primary" id="upGo" style="width:100%">Create my account</button>';
      var sel = document.getElementById('pfRole');
      sel.addEventListener('change', function () {
        document.getElementById('customWrap').classList.toggle('hidden', sel.value !== 'OTHER');
      });
      document.getElementById('upGo').addEventListener('click', function () {
        var btn = this;
        var payload = {
          name: document.getElementById('upName').value.trim(),
          email: document.getElementById('upEmail').value.trim(),
          role: sel.value,
          customRole: (document.getElementById('upCustom') || {}).value || '',
          password: document.getElementById('upPass').value,
          company: COMPANY.name
        };
        if (!payload.name || !payload.email || !payload.role || !payload.password) { showToast('All fields are required', true); return; }
        withBusy(btn, function (restore) {
          api('register', payload, function (res) {
            S.userId = res.userId; S.profile = res;
            localStorage.setItem('mstack_user_id', S.userId);
            restore(); start();
          }, function (e) { restore(); showToast(e.message, true); });
        });
      });
    }
    document.getElementById('tabIn').addEventListener('click', function () {
      this.classList.add('is-on'); document.getElementById('tabUp').classList.remove('is-on'); signIn();
    });
    document.getElementById('tabUp').addEventListener('click', function () {
      this.classList.add('is-on'); document.getElementById('tabIn').classList.remove('is-on');
      api('ping', {}, function () {}, function () {});
      S.roles = S.roles && S.roles.length ? S.roles : ['CMO','VP_MARKETING','GROWTH_LEAD','CONTENT_MARKETER','SEO_SPECIALIST','PAID_ADS_MANAGER','EMAIL_MARKETER','MARKETING_OPS','SOCIAL_MEDIA_MANAGER','PRODUCT_MARKETER','BRAND_MANAGER','MARKETING_ANALYST','OTHER'];
      signUp();
    });
    signIn();
  }

  var COMPANY = {
    name: 'MOA Professional Institute (MPVTL)',
    short: 'MPVTL',
    logo: 'assets/mpvtl-logo.png',
    site: 'https://moaetscandg.org.ng/'
  };

  function showProfileModal(after) {
    var p = S.profile || {};
    var afterOpen = function () {
      var sel = document.getElementById('pfRole');
      if (sel) sel.addEventListener('change', function () {
        var w = document.getElementById('pfCustomWrap');
        if (w) w.classList.toggle('hidden', sel.value !== 'OTHER');
      });
    };
    openModal(
      '<div class="reg-brand">' +
        '<img src="' + COMPANY.logo + '" alt="' + esc(COMPANY.short) + ' logo" class="reg-logo">' +
        '<div class="reg-brand-text"><div class="reg-org">' + esc(COMPANY.name) + '</div>' +
        '<div class="reg-tag">Marketing Stack Manager</div></div>' +
      '</div>' +
      '<div class="modal-head"><h2>Registration</h2>' +
      '<button class="icon-btn" data-close="1"><i class="ti ti-x"></i></button></div>' +
      '<p class="sub" style="margin-bottom:18px">Tell us who you are and what you do. Add your own role in your own words.</p>' +
      '<div class="field-wrap"><label class="field">Full name</label>' +
        '<input class="input" id="pfName" placeholder="e.g. Idris Adeleke" value="' + esc(p.name || '') + '"></div>' +
      '<div class="field-wrap"><label class="field">Email address</label>' +
        '<input class="input" id="pfEmail" type="email" placeholder="you@company.com" value="' + esc(p.email || '') + '"></div>' +
      '<div class="field-wrap"><label class="field">Your role</label>' +
        roleSelectHtml(p.role || '') +
        '<div class="help" id="pfRoleHelp">Pick the closest match — choose Other to type your own title.</div></div>' +
      '<div class="field-wrap' + (p.role === 'OTHER' ? '' : ' hidden') + '" id="pfCustomWrap"><label class="field">Your role, in your words</label>' +
        '<input class="input" id="pfCustom" placeholder="e.g. Brand Strategist / Content Lead" maxlength="80" value="' + esc(p.customRole || '') + '"></div>' +
      '<div class="field-wrap"><label class="field">Company</label>' +
        '<div class="locked-field"><img src="' + COMPANY.logo + '" alt="" class="lock-logo">' +
        '<span>' + esc(COMPANY.name) + '</span><i class="ti ti-lock"></i></div></div>' +
      '<div class="modal-foot"><button class="btn primary" id="pfSave"><i class="ti ti-check"></i> Complete registration</button></div>'
    );
    afterOpen();
    // modal-scoped query, never #app (skill: modal elements live in #modalCard)
    modalCard.querySelector('#pfSave').addEventListener('click', function () {
      var btn = this;
      var name = modalCard.querySelector('#pfName').value.trim();
      var email = modalCard.querySelector('#pfEmail').value.trim();
      var role = modalCard.querySelector('#pfRole').value;
      var customRole = (modalCard.querySelector('#pfCustom') || {}).value || '';
      if (!name || !email || !role) {
        showToast('Name, email and role are required', true);
        return;
      }
      if (role === 'OTHER' && !customRole.trim()) {
        showToast('Type your role to continue', true);
        return;
      }
      var payload = {
        userId: S.userId, name: name, email: email,
        company: COMPANY.name, role: role, customRole: customRole.trim(), adminKey: S.adminKey || undefined
      };
      withBusy(btn, function (restore) {
        api('saveProfile', payload, function (res) {
          S.profile = res;
          restore(); closeModal(); showToast('Registration complete');
          if (after) after();
        }, function (e) { restore(); showToast(e.message, true); });
      });
    });
  }

  /* ---------- shell ---------- */
  function renderShell() {
    var roleLabel = S.profile && S.profile.role ? S.profile.role : 'No role set';
    app.innerHTML =
      '<div class="shell">' +
        '<aside class="sidebar">' +
          '<a class="brand" href="' + COMPANY.site + '" target="_blank" rel="noopener">' +
            '<img src="' + COMPANY.logo + '" alt="' + esc(COMPANY.short) + '" class="brand-logo">' +
          '</a>' +
          '<div class="app-name">StackLedger</div>' +
          navItem('dashboard', 'ti-layout-dashboard', 'My Stack') +
          navItem('discover', 'ti-compass', 'Discover') +
          navItem('export', 'ti-file-export', 'Export') +
          navItem('admin', 'ti-shield-check', 'Admin') +
        '</aside>' +
        '<div class="main">' +
          '<header class="topbar">' +
            '<div class="crumb">Workspace <i class="ti ti-chevron-right crumb-sep"></i> <b>' + esc(viewTitle(S.view)) + '</b></div>' +
            '<div class="top-actions">' +
              '<span class="role-pill"><i class="ti ti-user-circle"></i> ' + esc(roleLabel) + '</span>' +
              '<button class="btn sm" id="btnProfile"><i class="ti ti-user"></i> ' + esc(S.profile ? S.profile.name.split(' ')[0] : 'Profile') + '</button>' +
              '<button class="btn sm" id="btnLogout" title="Sign out"><i class="ti ti-logout"></i></button>' +
            '</div>' +
          '</header>' +
          '<main class="content" id="view"></main>' +
        '</div>' +
      '</div>';
    Array.prototype.forEach.call(app.querySelectorAll('.nav-item'), function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-view')); });
    });
    app.querySelector('#btnLogout').addEventListener('click', logout);
    app.querySelector('#btnProfile').addEventListener('click', function () {
      var btn = this;
      withBusy(btn, function (restore) {
        api('bootstrap', { userId: S.userId }, function (res) {
          S.profile = res.profile || S.profile;
          restore(); showProfileModal(function () { renderShell(); draw(); });
        }, function (e) { restore(); showToast(e.message, true); });
      });
    });
  }
  function navItem(v, icon, label) {
    return '<button class="nav-item ' + (S.view === v ? 'active' : '') + '" data-view="' + v + '">' +
           '<i class="ti ti-' + icon + '"></i><span>' + label + '</span></button>';
  }
  function viewTitle(v) {
    return { dashboard: 'My Stack', discover: 'Discover', export: 'Export', admin: 'Admin' }[v] || 'My Stack';
  }
  function go(v) {
    S.view = v;
    renderShell();
    draw();
  }

  /* ---------- views ---------- */
  function draw() {
    var view = document.getElementById('view');
    if (!view) return;
    if (S.view === 'dashboard') drawDashboard(view);
    else if (S.view === 'discover') drawDiscover(view);
    else if (S.view === 'export') drawExport(view);
    else if (S.view === 'admin') drawAdmin(view);
  }

  function drawDashboard(view) {
    var total = S.stack.reduce(function (a, x) { return a + (Number(x.monthlyCost) || 0); }, 0);
    var seats = S.stack.reduce(function (a, x) { return a + (Number(x.seats) || 0); }, 0);
    // STABLE skeleton: search input is built ONCE here, never re-rendered on typing.
    view.innerHTML =
      '<div class="between"><div><h1>My Stack</h1><div class="sub">Every tool your team uses to do its work, in one place.</div></div>' +
      '<div class="row"><button class="btn" id="btnCustom"><i class="ti ti-plus"></i> Custom tool</button>' +
      '<button class="btn primary" id="btnAdd"><i class="ti ti-circle-plus"></i> Add tool</button></div></div>' +
      '<div class="stats">' +
        stat('Tools in stack', S.stack.length, '') +
        stat('Monthly spend', money(total), '') +
        stat('Total seats', seats, '') +
        stat('Categories', uniqCatCount(), '') +
      '</div>' +
      '<div class="card" style="padding:12px;margin-bottom:14px">' +
        '<div class="row" style="gap:8px">' +
          '<div style="flex:1;min-width:180px;position:relative">' +
            '<i class="ti ti-search" style="position:absolute;left:11px;top:10px;color:#9ca3af"></i>' +
            '<input class="input" id="dashSearch" placeholder="Search your stack..." style="padding-left:34px" value="' + esc(S.query) + '">' +
          '</div>' +
          '<select class="input" id="dashCat" style="width:auto;min-width:150px"></select>' +
          '<select class="input" id="dashStatus" style="width:auto;min-width:130px">' +
            opt('ALL', 'All statuses') + opt('ACTIVE', 'Active') + opt('EVALUATING', 'Evaluating') +
            opt('DEPRECATED', 'Deprecated') + opt('REPLACED', 'Replaced') +
          '</select>' +
          '<button class="btn sm" id="btnToggle"><i class="ti ti-layout-rows"></i> View</button>' +
        '</div>' +
      '</div>' +
      '<div id="dashResults"></div>';

    // wire stable controls
    var search = document.getElementById('dashSearch');
    search.addEventListener('input', function () { S.query = search.value; drawResults(); });
    var cat = document.getElementById('dashCat');
    var catOpts = ['ALL'].concat(S.categories.filter(function (c) {
      return S.stack.some(function (x) { var t = toolById(x.toolId); return t && t.category === c; });
    }));
    cat.innerHTML = catOpts.map(function (c) {
      return opt(c, c === 'ALL' ? 'All categories' : prettyRole(c));
    }).join('');
    cat.value = catOpts.indexOf(S.cat) >= 0 ? S.cat : 'ALL';
    S.cat = cat.value;
    cat.addEventListener('change', function () { S.cat = cat.value; drawResults(); });
    var st = document.getElementById('dashStatus');
    st.value = S.status;
    st.addEventListener('change', function () { S.status = st.value; drawResults(); });
    document.getElementById('btnToggle').addEventListener('click', function () {
      S.gridMode = !S.gridMode; drawResults();
    });
    document.getElementById('btnAdd').addEventListener('click', function () { showAddToolModal(); });
    document.getElementById('btnCustom').addEventListener('click', function () { showCustomToolModal(); });
    drawResults();
  }

  function opt(v, label) { return '<option value="' + esc(v) + '">' + esc(label) + '</option>'; }
  function stat(label, value, small) {
    return '<div class="stat"><div class="label">' + esc(label) + '</div><div class="value">' + esc(value) +
           (small ? ' <small>' + esc(small) + '</small>' : '') + '</div></div>';
  }
  function uniqCatCount() {
    var seen = {};
    S.stack.forEach(function (x) { var t = toolById(x.toolId); if (t) seen[t.category] = 1; });
    return Object.keys(seen).length;
  }

  function filteredStack() {
    var q = S.query.toLowerCase();
    return S.stack.filter(function (x) {
      var t = toolById(x.toolId);
      if (!t) return false;
      if (S.cat !== 'ALL' && t.category !== S.cat) return false;
      if (S.status !== 'ALL' && String(x.status) !== S.status) return false;
      if (q && (t.name + ' ' + t.category + ' ' + t.tags + ' ' + (x.notes || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function drawResults() {
    var host = document.getElementById('dashResults');
    if (!host) return;
    var rows = filteredStack();
    if (!rows.length) {
      host.innerHTML = '<div class="card empty"><i class="ti ti-stack-2"></i>' +
        (S.stack.length ? 'No tools match these filters.' : 'Your stack is empty. Add your first tool to get started.') + '</div>';
      return;
    }
    if (S.gridMode) {
      host.innerHTML = '<div class="grid">' + rows.map(tileHTML).join('') + '</div>';
    } else {
      host.innerHTML =
        '<div class="table-wrap"><table><thead><tr>' +
        '<th>Tool</th><th>Category</th><th>Status</th><th>Cost/mo</th><th>Seats</th><th>Notes</th><th></th>' +
        '</tr></thead><tbody>' + rows.map(rowHTML).join('') + '</tbody></table></div>';
    }
    wireStackRows(host);
  }

  function rowHTML(x) {
    var t = toolById(x.toolId);
    return '<tr data-id="' + esc(x.id) + '">' +
      '<td><div class="tool-cell"><div class="tool-logo">' + esc(initials(t.name)) + '</div>' +
        '<div><div class="tool-name">' + esc(t.name) + '</div><div class="tool-cat">' + esc(t.pricing) + '</div></div></div></td>' +
      '<td>' + esc(prettyRole(t.category)) + '</td>' +
      '<td>' + statusBadge(x.status) + '</td>' +
      '<td class="mono">' + money(x.monthlyCost) + '</td>' +
      '<td class="mono">' + esc(x.seats || 1) + '</td>' +
      '<td class="muted">' + esc((x.notes || '').slice(0, 40)) + '</td>' +
      '<td><button class="icon-btn" data-act="menu"><i class="ti ti-dots-vertical"></i></button></td>' +
      '</tr>';
  }

  function tileHTML(x) {
    var t = toolById(x.toolId);
    return '<div class="tile" data-id="' + esc(x.id) + '">' +
      '<div class="tile-top"><div style="display:flex;gap:10px;align-items:center">' +
        '<div class="tool-logo">' + esc(initials(t.name)) + '</div><div><div class="tile-title">' + esc(t.name) + '</div>' +
        '<div class="tile-meta">' + esc(prettyRole(t.category)) + '</div></div></div>' +
        '<button class="icon-btn" data-act="menu"><i class="ti ti-dots-vertical"></i></button></div>' +
      '<div class="row" style="gap:8px">' + statusBadge(x.status) +
        '<span class="mono muted">' + money(x.monthlyCost) + '/mo</span>' +
        '<span class="muted">' + esc(x.seats || 1) + ' seat' + (x.seats == 1 ? '' : 's') + '</span></div>' +
      '<div class="chips"><span class="chip">' + esc(t.pricing) + '</span>' +
        (t.integrations ? String(t.integrations).split(',').map(function (i) {
          return '<span class="chip">Composio: ' + esc(i) + '</span>';
        }).join('') : '') + '</div>' +
      '</div>';
  }

  function wireStackRows(host) {
    Array.prototype.forEach.call(host.querySelectorAll('[data-act="menu"]'), function (b) {
      b.addEventListener('click', function () {
        var id = b.closest('[data-id]').getAttribute('data-id');
        var x = S.stack.filter(function (v) { return v.id === id; })[0];
        if (x) showItemMenu(x);
      });
    });
  }

  function showItemMenu(x) {
    var t = toolById(x.toolId);
    openModal(
      '<div class="modal-head"><h2>' + esc(t.name) + '</h2><button class="icon-btn" data-close="1"><i class="ti ti-x"></i></button></div>' +
      '<div class="row" style="gap:8px;margin-bottom:16px">' + statusBadge(x.status) +
      '<span class="chip">' + esc(prettyRole(t.category)) + '</span></div>' +
      '<div id="editFields">' +
        '<div class="field-wrap"><label class="field">Status</label><select class="input" id="edStatus">' +
          ['ACTIVE','EVALUATING','DEPRECATED','REPLACED'].map(function (v) {
            return opt(v, prettyRole(v)) + (x.status === v ? '' : '');
          }).join('') + '</select></div>' +
        '<div class="row"><div style="flex:1"><label class="field">Monthly cost ($)</label>' +
          '<input class="input" id="edCost" type="number" min="0" value="' + Number(x.monthlyCost || 0) + '"></div>' +
          '<div style="flex:1"><label class="field">Seats</label>' +
          '<input class="input" id="edSeats" type="number" min="1" value="' + Number(x.seats || 1) + '"></div></div>' +
        '<div class="field-wrap" style="margin-top:14px"><label class="field">Notes</label>' +
          '<textarea class="input" id="edNotes" rows="3">' + esc(x.notes) + '</textarea></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn danger" id="edDelete"><i class="ti ti-trash"></i> Remove</button>' +
        '<button class="btn primary" id="edSave"><i class="ti ti-device-floppy"></i> Save changes</button>' +
      '</div>'
    );
    modalCard.querySelector('#edStatus').value = x.status;
    modalCard.querySelector('#edSave').addEventListener('click', function () {
      var btn = this;
      var payload = {
        id: x.id, userId: S.userId, status: modalCard.querySelector('#edStatus').value,
        monthlyCost: Number(modalCard.querySelector('#edCost').value) || 0,
        seats: Number(modalCard.querySelector('#edSeats').value) || 1,
        notes: modalCard.querySelector('#edNotes').value
      };
      withBusy(btn, function (restore) {
        api('updateStack', payload, function () {
          x.status = payload.status; x.monthlyCost = payload.monthlyCost;
          x.seats = payload.seats; x.notes = payload.notes;
          restore(); closeModal(); draw(); showToast('Saved');
        }, function (e) { restore(); showToast(e.message, true); });
      });
    });
    modalCard.querySelector('#edDelete').addEventListener('click', function () {
      var btn = this;
      withBusy(btn, function (restore) {
        api('removeStack', { id: x.id, userId: S.userId }, function () {
          S.stack = S.stack.filter(function (v) { return v.id !== x.id; });
          restore(); closeModal(); draw(); showToast('Removed from stack');
        }, function (e) { restore(); showToast(e.message, true); });
      });
    });
  }

  function showAddToolModal() {
    var notInStack = S.tools.filter(function (t) {
      return !S.stack.some(function (x) { return x.toolId === t.id; });
    });
    if (!notInStack.length) { showToast('All tools are already in your stack'); return; }
    openModal(
      '<div class="modal-head"><h2>Add a tool</h2><button class="icon-btn" data-close="1"><i class="ti ti-x"></i></button></div>' +
      '<div class="field-wrap"><input class="input" id="addSearch" placeholder="Type a tool name or category..."></div>' +
      '<div id="addList" style="max-height:340px;overflow:auto"></div>'
    );
    var input = modalCard.querySelector('#addSearch');
    function renderList() {
      var q = input.value.toLowerCase();
      var match = notInStack.filter(function (t) {
        return !q || (t.name + ' ' + t.category + ' ' + t.tags).toLowerCase().indexOf(q) >= 0;
      });
      var list = modalCard.querySelector('#addList');
      if (!match.length) { list.innerHTML = '<div class="empty">No tools found</div>'; return; }
      list.innerHTML = match.map(function (t) {
        return '<div class="row between" style="padding:9px 4px;border-bottom:1px solid var(--border)" data-tool="' + esc(t.id) + '">' +
          '<div style="display:flex;align-items:center;gap:10px"><div class="tool-logo">' + esc(initials(t.name)) + '</div>' +
          '<div><div style="font-weight:600">' + esc(t.name) + '</div>' +
          '<div class="tool-cat">' + esc(prettyRole(t.category)) + ' &middot; ' + esc(t.pricing) + '</div></div></div>' +
          '<button class="btn sm primary" data-add="' + esc(t.id) + '">Add</button></div>';
      }).join('');
      Array.prototype.forEach.call(list.querySelectorAll('[data-add]'), function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-add');
          withBusy(b, function (restore) {
            api('addToStack', { userId: S.userId, toolId: id, status: 'ACTIVE', seats: 1,
              monthlyCost: (notInStack.filter(function (t) { return t.id === id; })[0] || {}).price || 0 }, function (row) {
              S.stack.push(row);
              restore(); closeModal(); draw(); showToast('Tool added to your stack');
            }, function (e) { restore(); showToast(e.message, true); });
          });
        });
      });
    }
    input.addEventListener('input', renderList);
    renderList();
  }

  function showCustomToolModal() {
    openModal(
      '<div class="modal-head"><h2>Add a custom tool</h2><button class="icon-btn" data-close="1"><i class="ti ti-x"></i></button></div>' +
      '<div class="field-wrap"><label class="field">Tool name</label><input class="input" id="ctName" placeholder="e.g. Internal CRM"></div>' +
      '<div class="field-wrap"><label class="field">Category</label><select class="input" id="ctCat">' +
        S.categories.map(function (c) { return opt(c, prettyRole(c)); }).join('') + '</select></div>' +
      '<div class="row"><div style="flex:1"><label class="field">Website</label><input class="input" id="ctWeb"></div>' +
      '<div style="flex:1"><label class="field">Price / mo ($)</label><input class="input" id="ctPrice" type="number" min="0"></div></div>' +
      '<div class="modal-foot"><button class="btn primary" id="ctSave"><i class="ti ti-plus"></i> Add tool</button></div>'
    );
    modalCard.querySelector('#ctSave').addEventListener('click', function () {
      var btn = this;
      var name = modalCard.querySelector('#ctName').value.trim();
      if (!name) { showToast('Name required', true); return; }
      var payload = {
        name: name, category: modalCard.querySelector('#ctCat').value,
        website: modalCard.querySelector('#ctWeb').value.trim(),
        price: Number(modalCard.querySelector('#ctPrice').value) || 0
      };
      withBusy(btn, function (restore) {
        api('addCustomTool', payload, function (tool) {
          S.tools.push({ id: tool.id, slug: tool.slug, name: tool.name, category: tool.category,
            website: tool.website, pricing: tool.pricing, price: tool.price, tags: tool.tags,
            integrations: tool.integrations, verified: false });
          api('addToStack', { userId: S.userId, toolId: tool.id, status: 'ACTIVE', seats: 1,
            monthlyCost: tool.price || 0 }, function (row) {
            S.stack.push(row); restore(); closeModal(); draw(); showToast('Custom tool added');
          });
        }, function (e) { restore(); showToast(e.message, true); });
      });
    });
  }

  /* ---------- discover ---------- */
  function drawDiscover(view) {
    var role = S.profile ? S.profile.role : 'GROWTH_LEAD';
    var recommended = S.tools.filter(function (t) { return t.verified; });
    view.innerHTML =
      '<h1>Discover</h1><div class="sub">The marketing tool catalog. Add anything your team uses.</div>' +
      '<div class="card" style="margin:18px 0;padding:14px">' +
        '<div class="row"><div style="flex:1;position:relative">' +
          '<i class="ti ti-search" style="position:absolute;left:11px;top:10px;color:#9ca3af"></i>' +
          '<input class="input" id="discSearch" placeholder="Search 50+ marketing tools..." style="padding-left:34px"></div>' +
          '<select class="input" id="discCat" style="width:auto;min-width:190px">' +
            opt('ALL', 'All categories') + S.categories.map(function (c) { return opt(c, prettyRole(c)); }).join('') +
          '</select></div></div>' +
      '<div id="discResults"></div>';
    var search = document.getElementById('discSearch');
    var catSel = document.getElementById('discCat');
    function render() {
      var q = search.value.toLowerCase();
      var list = recommended.filter(function (t) {
        if (catSel.value !== 'ALL' && t.category !== catSel.value) return false;
        return !q || (t.name + ' ' + t.category + ' ' + t.tags).toLowerCase().indexOf(q) >= 0;
      });
      var host = document.getElementById('discResults');
      if (!list.length) { host.innerHTML = '<div class="card empty">No tools found</div>'; return; }
      host.innerHTML = '<div class="grid">' + list.map(function (t) {
        var added = S.stack.some(function (x) { return x.toolId === t.id; });
        return '<div class="tile">' +
          '<div class="tile-top"><div style="display:flex;gap:10px;align-items:center">' +
            '<div class="tool-logo">' + esc(initials(t.name)) + '</div><div><div class="tile-title">' + esc(t.name) + '</div>' +
            '<div class="tile-meta">' + esc(prettyRole(t.category)) + '</div></div></div></div>' +
          '<div class="muted" style="font-size:12px;min-height:32px">' + esc((t.tags || '').replace(/,/g, ' &middot; ')) + '</div>' +
          '<div class="chips"><span class="chip">' + esc(t.pricing) + '</span><span class="chip mono">' + money(t.price) + '/mo</span></div>' +
          '<button class="btn sm ' + (added ? '' : 'primary') + '" data-add-catalog="' + esc(t.id) + '" ' + (added ? 'disabled' : '') + '>' +
            '<i class="ti ti-' + (added ? 'check' : 'plus') + '"></i> ' + (added ? 'In your stack' : 'Add to stack') + '</button>' +
          '</div>';
      }).join('') + '</div>';
      Array.prototype.forEach.call(host.querySelectorAll('[data-add-catalog]'), function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-add-catalog');
          var tool = S.tools.filter(function (t) { return t.id === id; })[0] || {};
          withBusy(b, function (restore) {
            api('addToStack', { userId: S.userId, toolId: id, status: 'ACTIVE', seats: 1, monthlyCost: tool.price || 0 }, function (row) {
              S.stack.push(row); restore(); b.disabled = true;
              b.innerHTML = '<i class="ti ti-check"></i> In your stack'; showToast('Added to your stack');
            }, function (e) { restore(); showToast(e.message, true); });
          });
        });
      });
    }
    search.addEventListener('input', render);
    catSel.addEventListener('change', render);
    render();
  }

  /* ---------- export ---------- */
  function drawExport(view) {
    view.innerHTML =
      '<h1>Export</h1><div class="sub">Take your stack with you. Everything comes from the live Sheet.</div>' +
      '<div class="card" style="max-width:620px;margin-top:18px">' +
        '<div class="field-wrap"><label class="field">Format</label><select class="input" id="exFormat">' +
          opt('csv', 'CSV (Excel / Google Sheets)') + opt('json', 'JSON') + opt('md', 'Markdown table') +
        '</select></div>' +
        '<div class="field-wrap"><label class="field">Scope</label><select class="input" id="exScope">' +
          opt('all', 'Entire stack') + opt('active', 'Active tools only') +
        '</select></div>' +
        '<button class="btn primary" id="exGo"><i class="ti ti-download"></i> Generate export</button>' +
      '</div>' +
      '<div id="exOut" style="margin-top:16px"></div>';
    document.getElementById('exGo').addEventListener('click', function () {
      var fmt = document.getElementById('exFormat').value;
      var scope = document.getElementById('exScope').value;
      var rows = filteredStack().filter(function (x) { return scope === 'all' || x.status === 'ACTIVE'; });
      var text = buildExport(rows, fmt);
      document.getElementById('exOut').innerHTML =
        '<div class="card"><div class="between" style="margin-bottom:10px"><h2>Preview</h2>' +
        '<button class="btn sm" id="exCopy"><i class="ti ti-copy"></i> Copy</button></div>' +
        '<pre class="mono" style="white-space:pre-wrap;background:var(--surface-2);padding:14px;border-radius:8px;max-height:340px;overflow:auto">' + esc(text) + '</pre></div>';
      document.getElementById('exCopy').addEventListener('click', function () {
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { showToast('Copied'); });
        else showToast('Clipboard unavailable', true);
      });
    });
  }
  function buildExport(rows, fmt) {
    if (fmt === 'json') return JSON.stringify(rows.map(function (x) {
      var t = toolById(x.toolId);
      return { tool: t.name, category: t.category, status: x.status, monthlyCost: x.monthlyCost,
        seats: x.seats, notes: x.notes, renews: x.renewedAt };
    }), null, 2);
    var head = fmt === 'csv' ? 'Tool,Category,Status,Monthly Cost,Seats,Notes,Renewal' : '| Tool | Category | Status | Cost/mo | Seats | Notes |\n|---|---|---|---|---|---|';
    var lines = rows.map(function (x) {
      var t = toolById(x.toolId);
      if (fmt === 'csv') return [t.name, t.category, x.status, x.monthlyCost, x.seats,
        '"' + String(x.notes || '').replace(/"/g, '""') + '"', x.renewedAt || ''].join(',');
      return '| ' + [t.name, prettyRole(t.category), x.status, money(x.monthlyCost), x.seats, x.notes || '-'].join(' | ') + ' |';
    });
    return head + '\n' + lines.join('\n');
  }

  /* ---------- admin ---------- */
  function drawAdmin(view) {
    if (!S.adminKey) {
      view.innerHTML =
        '<h1>Admin</h1><div class="sub">Restricted area. Enter the administrator key to continue.</div>' +
        '<div class="card" style="max-width:480px;margin-top:18px">' +
          '<div class="field-wrap"><label class="field">Administrator key</label>' +
          '<input class="input" id="adKey" type="password" placeholder="Enter administrator key"></div>' +
          '<button class="btn primary" id="adUnlock"><i class="ti ti-lock-open"></i> Unlock admin</button>' +
        '</div>';
      document.getElementById('adUnlock').addEventListener('click', function () {
        var key = document.getElementById('adKey').value.trim();
        if (!key) { showToast('Enter the administrator key', true); return; }
        var btn = this;
        withBusy(btn, function (restore) {
          api('claimAdmin', { userId: S.userId, adminKey: key }, function (res) {
            S.adminKey = key;
            S.profile.role = res.role;
            S.profile.isAdmin = true;
            localStorage.setItem('mstack_admin_key', key);
            restore();
            showToast('Admin access granted');
            saveAndRedraw();
          }, function (e) { restore(); showToast(e.message, true); });
        });
      });
      return;
    }
    view.innerHTML = '<div class="boot"><i class="ti ti-loader-2 spin"></i> Loading all users and tools...</div>';
    api('adminData', { userId: S.userId, adminKey: S.adminKey }, function (d) {
      S.admin = d;
      renderAdmin(view, d);
    }, function (e) {
      view.innerHTML = '<div class="card empty"><i class="ti ti-lock"></i>' + esc(e.message) + '</div>';
    });
  }

  function saveAndRedraw() {
    api('bootstrap', { userId: S.userId }, function (res) {
      S.profile = res.profile || S.profile;
      S.stack = res.stack || [];
      S.tools = res.tools || [];
      renderShell();
      draw();
    });
  }

  function renderAdmin(view, d) {
    var st = d.stats;
    var OWNER_EMAIL = 'idris@moaetscandg.org.ng';
    var me = d.users.filter(function (u) { return u.id === S.userId || String(u.email || '').toLowerCase() === OWNER_EMAIL; })[0] || null;
    var others = d.users.filter(function (u) { return !me || u.id !== me.id; });
    var byRole = {};
    others.forEach(function (u) {
      if (!byRole[u.role]) byRole[u.role] = [];
      byRole[u.role].push(u);
    });
    view.innerHTML =
      '<div class="between"><div><h1>Admin overview</h1>' +
      '<div class="sub">All accounts and roles. Select any person to see their complete tool stack and monthly cost.</div></div>' +
      '<button class="btn" id="adRefresh"><i class="ti ti-refresh"></i> Refresh</button></div>' +
      '<div class="stats">' +
        stat('People', st.users, '') + stat('Roles', st.roles, '') +
        stat('Tools added', st.stackEntries, '') + stat('Monthly spend', money(st.totalMonthlySpend), '') +
      '</div>' +
      (me ? '<div class="you-block"><div class="you-head">Your account</div>' +
        accountRow(me, d, true) + '</div>' : '') +
      '<div class="admin-toolbar">' +
        '<i class="ti ti-search"></i>' +
        '<input class="input" id="adSearch" placeholder="Search people, roles, emails or tools...">' +
        '<span class="sub" id="adCount">' + others.length + ' other accounts</span>' +
      '</div>' +
      '<div id="adRoles">' + renderRoleBlocks(byRole, d, '') + '</div>';

    var search = document.getElementById('adSearch');
    search.addEventListener('input', function () {
      document.getElementById('adRoles').innerHTML = renderRoleBlocks(byRole, d, search.value.trim().toLowerCase());
      wireAccountRows(view, d);
    });
    wireAccountRows(view, d);
    document.getElementById('adRefresh').addEventListener('click', function () {
      var btn = this;
      withBusy(btn, function (restore) {
        api('adminData', { userId: S.userId, adminKey: S.adminKey }, function (data) {
          restore(); renderAdmin(view, data); showToast('Refreshed');
        }, function (e) { restore(); showToast(e.message, true); });
      });
    });
  }

  function renderRoleBlocks(byRole, d, q) {
    var names = Object.keys(byRole).sort();
    var html = '';
    var total = 0;
    names.forEach(function (role) {
      var users = byRole[role].filter(function (u) {
        if (!q) return true;
        var mine = d.stacks.filter(function (x) { return x.userId === u.id; });
        var hay = (u.name + ' ' + u.email + ' ' + u.role + ' ' + u.company + ' ' +
          mine.map(function (x) { return x.toolName; }).join(' ')).toLowerCase();
        return hay.indexOf(q) >= 0;
      });
      if (!users.length) return;
      total += users.length;
      var spend = users.reduce(function (a, u) {
        return a + d.stacks.filter(function (x) { return x.userId === u.id; })
          .reduce(function (b, x) { return b + x.monthlyCost; }, 0);
      }, 0);
      html += '<div class="role-block"><div class="role-head">' +
        '<h3>' + esc(role) + '</h3>' +
        '<div class="role-meta">' + users.length + ' account' + (users.length === 1 ? '' : 's') +
        ' &middot; ' + money(spend) + '/mo</div></div>' +
        users.map(function (u) { return accountRow(u, d, false); }).join('') + '</div>';
    });
    var countEl = document.getElementById('adCount');
    if (countEl) countEl.textContent = total + ' accounts' + (q ? ' found' : '');
    return html || '<div class="empty">No accounts match that search.</div>';
  }

  function accountRow(u, d, isYou) {
    var mine = d.stacks.filter(function (x) { return x.userId === u.id; });
    var cost = mine.reduce(function (a, x) { return a + x.monthlyCost; }, 0);
    var seats = mine.reduce(function (a, x) { return a + (Number(x.seats) || 0); }, 0);
    return '<div class="account-row" data-user="' + esc(u.id) + '">' +
      '<div><div class="who">' + esc(u.name) +
        (u.isAdmin ? ' <span class="plain-badge">Admin</span>' : '') +
        (isYou ? ' <span class="plain-badge">You</span>' : '') +
        '</div><div class="mail">' + esc(u.email) + '</div></div>' +
      '<div class="mail">' + esc(u.company) + '</div>' +
      '<div class="num">' + mine.length + ' tools</div>' +
      '<div class="num">' + money(cost) + '</div>' +
      '<div class="go"><i class="ti ti-chevron-right"></i></div></div>';
  }

  function wireAccountRows(root, d) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-user]'), function (row) {
      if (row._wired) return;
      row._wired = true;
      row.addEventListener('click', function () {
        var id = row.getAttribute('data-user');
        var u = d.users.filter(function (x) { return x.id === id; })[0];
        if (u) showPersonDetail(u, d);
      });
    });
  }

  function showPersonDetail(u, d) {
    var mine = d.stacks.filter(function (x) { return x.userId === u.id; })
      .sort(function (a, b) { return a.toolName.localeCompare(b.toolName); });
    var cost = mine.reduce(function (a, x) { return a + x.monthlyCost; }, 0);
    var seats = mine.reduce(function (a, x) { return a + (Number(x.seats) || 0); }, 0);
    openModal(
      '<div class="detail-head"><div class="between">' +
        '<div><h2>' + esc(u.name) + '</h2><div class="sub">' + esc(u.email) + '</div></div>' +
        '<button class="icon-btn" data-close="1"><i class="ti ti-x"></i></button></div></div>' +
      '<div class="detail-grid">' +
        '<div><span>Role</span><b>' + esc(u.role) + '</b></div>' +
        '<div><span>Company</span><b>' + esc(u.company) + '</b></div>' +
        '<div><span>Registered</span><b>' + esc((u.createdAt || '').slice(0, 10) || '-') + '</b></div>' +
        '<div><span>Account type</span><b>' + (u.isAdmin ? 'Administrator' : 'Member') + '</b></div>' +
        '<div><span>Tools</span><b>' + mine.length + '</b></div>' +
        '<div><span>Total seats</span><b>' + seats + '</b></div>' +
      '</div>' +
      '<h3 style="margin-bottom:8px">Tools and monthly cost</h3>' +
      (mine.length ? '<div class="table-wrap"><table><thead><tr>' +
        '<th>Tool</th><th>Category</th><th>Status</th><th>Cost/mo</th><th>Seats</th><th>Notes</th>' +
        '</tr></thead><tbody>' + mine.map(function (x) {
          return '<tr><td class="who">' + esc(x.toolName) + '</td><td>' + esc(prettyRole(x.category)) + '</td>' +
            '<td>' + esc(x.status) + '</td><td class="num">' + money(x.monthlyCost) + '</td>' +
            '<td class="num">' + esc(x.seats) + '</td><td>' + esc(x.notes || '-') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="empty">No tools added yet</div>') +
      '<div class="detail-total"><span>Total per month</span><span>' + money(cost) + '</span></div>' +
      '<div class="modal-foot">' +
        '<button class="btn danger" id="pdDelete"><i class="ti ti-trash"></i> Remove account</button>' +
        '<button class="btn" id="pdClose">Close</button></div>'
    );
    modalCard.querySelector('#pdClose').addEventListener('click', closeModal);
    modalCard.querySelector('#pdDelete').addEventListener('click', function () {
      var btn = this;
      if (btn.dataset.confirm !== '1') {
        btn.dataset.confirm = '1';
        btn.innerHTML = '<i class="ti ti-alert-triangle"></i> Confirm removal';
        showToast('Click again to permanently remove this account and its tools', true);
        return;
      }
      withBusy(btn, function (restore) {
        api('adminDeleteUser', {
          userId: u.id, adminUserId: S.userId, adminKey: S.adminKey, callerId: S.userId
        }, function () {
          restore(); closeModal(); showToast('Account removed');
          api('adminData', { userId: S.userId, adminKey: S.adminKey }, function (data) {
            renderAdmin(document.getElementById('view'), data);
          });
        }, function (e) { restore(); showToast(e.message, true); });
      });
    });
  }

  /* ---------- boot ---------- */
  function start() {
    if (!API) {
      app.innerHTML = '<div class="boot" style="color:#dc2626"><i class="ti ti-alert-triangle"></i> ' +
        'Backend not configured. Set API_URL in config.js after deployment.</div>';
      return;
    }
    api('ping', {}, function (res) {
      ensureIdentity(function () {
        S.init = true;
        renderShell();
        draw();
      });
    }, function (e) {
      app.innerHTML = '<div class="boot" style="color:#dc2626"><i class="ti ti-alert-triangle"></i> ' +
        'Cannot reach backend: ' + esc(e.message) + '</div>';
    });
  }

  start();
})();
