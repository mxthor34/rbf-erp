'use strict';
(function () {
  var DASHBOARD_URL = (window.RBF_ERP_CONFIG && window.RBF_ERP_CONFIG.DASHBOARD_URL) || './business_dashboard.html';
  var PRODUCTION_URL = (window.RBF_ERP_CONFIG && window.RBF_ERP_CONFIG.PRODUCTION_URL) || '';

  var state = { view: 'dashboard' };
  var els = {};

  function setView(view) {
    state.view = view;
    ['dashboard', 'production'].forEach(function (name) {
      document.getElementById('view-' + name).classList.toggle('hidden', name !== view);
      var tab = document.getElementById('tab-' + name);
      tab.classList.toggle('active', name === view);
      if (name === view) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
    });
    if (view === 'dashboard') {
      var f = document.getElementById('dashboard-frame');
      if (f && !f.getAttribute('src')) f.src = DASHBOARD_URL;
    }
    var main = document.querySelector('.app-main');
    if (main) main.classList.toggle('wide', view === 'dashboard');
    if (view === 'production') {
      var p = document.getElementById('production-frame');
      if (!PRODUCTION_URL) {
        var wrap = p.parentNode;
        wrap.innerHTML = '<p class="muted">Set PRODUCTION_URL in config.js to embed the RBF daily production PWA.</p>';
      } else if (p && !p.getAttribute('src')) {
        p.src = PRODUCTION_URL;
      }
    }
    window.scrollTo(0, 0);
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('tab-dashboard').addEventListener('click', function () { setView('dashboard'); });
    document.getElementById('tab-production').addEventListener('click', function () { setView('production'); });
    document.getElementById('refresh-dashboard').addEventListener('click', function () {
      var f = document.getElementById('dashboard-frame');
      if (f) { f.removeAttribute('src'); f.src = DASHBOARD_URL; }
    });
    setView('dashboard');
  });
})();