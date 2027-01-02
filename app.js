'use strict';
(function () {
  var DASHBOARD_URL = (window.RBF_ERP_CONFIG && window.RBF_ERP_CONFIG.DASHBOARD_URL) || './business_dashboard.html';
  var PRODUCTION_URL = (window.RBF_ERP_CONFIG && window.RBF_ERP_CONFIG.PRODUCTION_URL) || '';

  // ---------- view switching ----------
  function setView(view) {
    state.view = view;
    ['dashboard', 'production', 'ar'].forEach(function (name) {
      var v = document.getElementById('view-' + name);
      if (v) v.classList.toggle('hidden', name !== view);
      var tab = document.getElementById('tab-' + name);
      if (tab) {
        tab.classList.toggle('active', name === view);
        if (name === view) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
      }
    });
    var main = document.querySelector('.app-main');
    if (main) main.classList.toggle('wide', view === 'dashboard' || view === 'ar');
    if (view === 'dashboard') {
      var f = document.getElementById('dashboard-frame');
      if (f && !f.getAttribute('src')) f.src = DASHBOARD_URL;
    }
    if (view === 'production') {
      var p = document.getElementById('production-frame');
      if (!PRODUCTION_URL) {
        if (p) { var wrap = p.parentNode; wrap.innerHTML = '<p class="muted">Set PRODUCTION_URL in config.js to embed the RBF daily production PWA.</p>'; }
      } else if (p && !p.getAttribute('src')) {
        p.src = PRODUCTION_URL;
      }
    }
    if (view === 'ar') { if (typeof window.renderAR === 'function') window.renderAR(); }
    window.scrollTo(0, 0);
  }

  var state = { view: 'dashboard' };

  // ---------- init ----------
  document.addEventListener('DOMContentLoaded', function () {
    ['dashboard', 'production', 'ar'].forEach(function (name) {
      var btn = document.getElementById('tab-' + name);
      if (btn) btn.addEventListener('click', function () { setView(name); });
    });

    var rd = document.getElementById('refresh-dashboard');
    if (rd) rd.addEventListener('click', function () {
      var f = document.getElementById('dashboard-frame');
      if (f) { f.removeAttribute('src'); f.src = DASHBOARD_URL; }
    });

    setView('dashboard');
  });
})();
