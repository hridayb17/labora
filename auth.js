// Labora accounts — sign up / log in / log out + cross-device sync.
//
// How sync works (documented choice):
//   * Logged in: every local save is pushed to the server (debounced 1s).
//     The server copy is per-account, so logging in on another device
//     pulls the same Notebook, Calendar, XP, profile and projects.
//   * On login: if the server has data, the SERVER copy wins and replaces
//     this browser's local copy. Exception: if the server has never had
//     data for this account and this browser does have data, the local
//     copy is uploaded once instead of being wiped.
//   * Logged out / offline: everything still works from localStorage in
//     this browser only (the v1 behaviour). A failed sync never blocks
//     saving locally; it retries on the next save or login.
// No demo/fake accounts: sign-up creates a real account on the server.
(function () {
  var user = null;          // { id, email, name } when logged in
  var syncTimer = null;
  var syncing = false;
  var applying = false;     // true while applyServerState() is running

  function isEmptyState(s) {
    return !s || (s.xp === 0 && !(s.notes || []).length && !(s.events || []).length &&
      !(s.projects || []).length && !(s.profile && s.profile.name));
  }

  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    opts.credentials = 'same-origin';
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) {
        if (!r.ok) throw new Error((body && body.error) || ('Request failed (' + r.status + ')'));
        return body;
      });
    });
  }

  // ---- sync --------------------------------------------------------------
  var pendingSync = false; // a save that arrived while a sync was in flight
  function scheduleSync() {
    if (!user || applying) return;
    if (syncing) { pendingSync = true; return; }
    clearTimeout(syncTimer);
    syncTimer = setTimeout(pushState, 1000);
  }

  function pushState() {
    if (!user || applying) return;
    syncing = true;
    return api('/api/data', { method: 'PUT', body: JSON.stringify({ data: window.Labora.state }) })
      .catch(function (e) {
        // Offline or session expired: keep the local copy, retry later.
        if (String(e.message).indexOf('not logged in') !== -1 || String(e.message).indexOf('session expired') !== -1) setUser(null);
        else setSyncNote('Could not sync just now — saved in this browser, will retry.');
      })
      .finally(function () {
        syncing = false;
        if (pendingSync && user && !applying) { pendingSync = false; scheduleSync(); }
      });
  }

  function pullState() {
    if (!user) return Promise.resolve();
    return api('/api/data').then(function (res) {
      if (!res.data) {
        // Server has nothing yet: upload this browser's data if it has any.
        if (!isEmptyState(window.Labora.state)) return pushState();
        return;
      }
      // Server wins on conflict.
      applying = true;
      try { window.Labora.applyServerState(res.data); } finally { applying = false; }
      setSyncNote('Synced from your account.');
    }).catch(function () { setSyncNote('Could not load your synced data — showing this browser’s copy.'); })
      // Courses live in their own store (/api/courses, server-wins too):
      // pull them after the main state so a login brings both.
      .then(function () {
        if (window.LaboraCourses && window.LaboraCourses.refreshFromServer) {
          return window.LaboraCourses.refreshFromServer().catch(function () {});
        }
      })
      // Custom labs live in their own store too (/api/custom-labs).
      .then(function () {
        if (window.LaboraBuilder && window.LaboraBuilder.refreshFromServer) {
          return window.LaboraBuilder.refreshFromServer().catch(function () {});
        }
      });
  }

  // ---- UI ------------------------------------------------------------------
  function setSyncNote(msg) {
    var el = document.getElementById('sync-note');
    if (el) el.textContent = msg || '';
  }

  function renderAccount() {
    var area = document.getElementById('account-area');
    if (!area) return;
    if (user) {
      area.innerHTML = '';
      var who = document.createElement('span');
      who.className = 'account-who';
      who.textContent = 'Logged in as ' + user.email;
      var btn = document.createElement('button');
      btn.className = 'btn btn-small';
      btn.type = 'button';
      btn.textContent = 'Account';
      btn.addEventListener('click', openModal);
      area.appendChild(who);
      area.appendChild(btn);
    } else {
      area.innerHTML = '';
      var loginBtn = document.createElement('button');
      loginBtn.className = 'btn btn-small';
      loginBtn.type = 'button';
      loginBtn.textContent = 'Log in / Sign up';
      loginBtn.addEventListener('click', openModal);
      area.appendChild(loginBtn);
    }
    renderModalBody();
  }

  function renderModalBody() {
    var body = document.getElementById('auth-body');
    if (!body) return;
    if (user) {
      body.innerHTML =
        '<p><strong>' + escapeHtml(user.email) + '</strong>' + (user.name ? ' · ' + escapeHtml(user.name) : '') + '</p>' +
        '<p class="muted">Your Notebook, Calendar, XP, profile and projects sync to this account and follow you to any device.</p>' +
        '<p class="muted" id="sync-note"></p>' +
        '<div class="row"><button class="btn" id="auth-logout" type="button">Log out</button>' +
        '<button class="btn" id="auth-delete" type="button">Delete my account</button></div>' +
        '<p class="muted">Logging out keeps a copy in this browser. Deleting your account permanently removes it and all synced data from the server.</p>';
      document.getElementById('auth-logout').addEventListener('click', logout);
      document.getElementById('auth-delete').addEventListener('click', deleteAccount);
    } else {
      body.innerHTML =
        '<p class="muted">Create an account to sync your Notebook, Calendar, XP and profile across devices. Logged out, everything is saved only in this browser.</p>' +
        '<div class="row" role="tablist"><button class="btn" id="auth-tab-login" type="button">Log in</button>' +
        '<button class="btn" id="auth-tab-signup" type="button">Sign up</button></div>' +
        '<form id="auth-form" class="form-stack">' +
        '<label for="auth-name">Name (sign up only)</label><input id="auth-name" type="text" autocomplete="name" maxlength="100">' +
        '<label for="auth-email">Email</label><input id="auth-email" type="email" autocomplete="email" required>' +
        '<label for="auth-password">Password (at least 8 characters)</label><input id="auth-password" type="password" autocomplete="current-password" required minlength="8">' +
        '<p class="muted" id="auth-error" role="alert"></p>' +
        '<button class="btn primary" id="auth-submit" type="submit">Log in</button></form>';
      var mode = 'login';
      var submitBtn = document.getElementById('auth-submit');
      var nameInput = document.getElementById('auth-name');
      nameInput.disabled = true;
      document.getElementById('auth-tab-login').addEventListener('click', function () {
        mode = 'login'; submitBtn.textContent = 'Log in'; nameInput.disabled = true;
      });
      document.getElementById('auth-tab-signup').addEventListener('click', function () {
        mode = 'signup'; submitBtn.textContent = 'Create account'; nameInput.disabled = false;
      });
      document.getElementById('auth-form').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var email = document.getElementById('auth-email').value;
        var password = document.getElementById('auth-password').value;
        var name = document.getElementById('auth-name').value;
        var errEl = document.getElementById('auth-error');
        errEl.textContent = '';
        submitBtn.disabled = true;
        var path = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
        var payload = mode === 'signup'
          ? { email: email, password: password, name: name }
          : { email: email, password: password };
        api(path, { method: 'POST', body: JSON.stringify(payload) })
          .then(function (res) {
            setUser(res.user);
            return pullState();
          })
          .then(function () {
            closeModal();
            window.Labora.toast(user ? 'Welcome back — your data is synced.' : 'Logged in.');
          })
          .catch(function (e) { errEl.textContent = e.message; })
          .finally(function () { submitBtn.disabled = false; });
      });
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function openModal() { var m = document.getElementById('auth-modal'); if (m) { renderModalBody(); m.style.display = 'flex'; } }
  function closeModal() { var m = document.getElementById('auth-modal'); if (m) m.style.display = 'none'; }

  function setUser(u) { user = u; renderAccount(); }

  function logout() {
    api('/api/auth/logout', { method: 'POST', body: '{}' }).catch(function () {});
    setUser(null);
    closeModal();
    window.Labora.toast('Logged out — your data stays saved in this browser.');
  }

  function deleteAccount() {
    // In-app two-step confirm (replaces the native confirm() dialog):
    // first click arms it, second click within 5 s deletes.
    var btn = document.getElementById('auth-delete');
    if (!btn || !btn.dataset.armed) {
      if (btn) {
        btn.dataset.armed = '1';
        btn.textContent = 'Click again to confirm delete';
        setTimeout(function () { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Delete my account'; } }, 5000);
      }
      setSyncNote('This permanently removes your account and all synced data from the server. A copy stays in this browser. Click the button again to confirm.');
      return;
    }
    api('/api/auth/account', { method: 'DELETE' })
      .then(function () { setUser(null); closeModal(); window.Labora.toast('Account deleted.'); })
      .catch(function (e) { setSyncNote(e.message); });
  }

  function init() {
    var closeBtn = document.getElementById('auth-close');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    var modal = document.getElementById('auth-modal');
    if (modal) modal.addEventListener('click', function (ev) { if (ev.target === modal) closeModal(); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeModal(); });
    renderAccount();
    api('/api/auth/me')
      .then(function (res) { setUser(res.user); return pullState(); })
      .catch(function () { setUser(null); /* not logged in — local-only mode */ });
  }

  window.LaboraAuth = {
    init: init, scheduleSync: scheduleSync, pullState: pullState,
    get user() { return user; },
    get _applying() { return applying; },
    set _applying(v) { applying = v; },
  };
  document.addEventListener('DOMContentLoaded', init);
})();
