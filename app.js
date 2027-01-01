'use strict';
(function () {
  var DASHBOARD_URL = (window.RBF_ERP_CONFIG && window.RBF_ERP_CONFIG.DASHBOARD_URL) || './business_dashboard.html';
  var PRODUCTION_URL = (window.RBF_ERP_CONFIG && window.RBF_ERP_CONFIG.PRODUCTION_URL) || '';

  var state = { view: 'dashboard' };

  // ---------- storage ----------
  var CLIENTS_KEY = 'rbf_ar_clients';
  var INVOICES_KEY = 'rbf_ar_invoices';

  function loadClients() { try { return JSON.parse(localStorage.getItem(CLIENTS_KEY) || '[]'); } catch (e) { return []; } }
  function saveClients(c) { localStorage.setItem(CLIENTS_KEY, JSON.stringify(c)); }
  function loadInvoices() { try { return JSON.parse(localStorage.getItem(INVOICES_KEY) || '[]'); } catch (e) { return []; } }
  function saveInvoices(i) { localStorage.setItem(INVOICES_KEY, JSON.stringify(i)); }

  function uid() { return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8); }

  function money(n) { return '$' + (Number(n) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  // ---------- toast ----------
  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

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
    if (view === 'ar') { renderAR(); }
    window.scrollTo(0, 0);
  }

  // ---------- AR: invoices ----------
  function invoiceTotal(inv) {
    var t = 0;
    (inv.items || []).forEach(function (it) { t += (Number(it.qty) || 0) * (Number(it.price) || 0); });
    return t;
  }

  function renderAR() {
    var invoices = loadInvoices().sort(function (a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
    var body = document.getElementById('ar-invoices-body');
    var empty = document.getElementById('ar-empty');
    var table = document.getElementById('ar-invoices-table');
    body.innerHTML = '';
    if (!invoices.length) {
      empty.classList.remove('hidden');
      table.classList.add('hidden');
    } else {
      empty.classList.add('hidden');
      table.classList.remove('hidden');
    }
    var openTotal = 0;
    invoices.forEach(function (inv) {
      var tot = invoiceTotal(inv);
      if (inv.status !== 'paid') openTotal += tot;
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td>' + escapeHtml(inv.number || '') + '</td>' +
        '<td>' + escapeHtml(inv.clientName || '') + '</td>' +
        '<td>' + escapeHtml(inv.issued || '') + '</td>' +
        '<td>' + escapeHtml(inv.due || '') + '</td>' +
        '<td class="num">' + money(tot) + '</td>' +
        '<td><span class="status-pill ' + (inv.status === 'paid' ? 'paid' : 'open') + '">' + (inv.status === 'paid' ? 'Paid' : 'Open') + '</span></td>' +
        '<td class="actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="' + inv.id + '">Edit</button> ' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle" data-id="' + inv.id + '">' + (inv.status === 'paid' ? 'Mark unpaid' : 'Mark paid') + '</button> ' +
          '<button type="button" class="btn btn-ghost btn-sm danger" data-action="delete" data-id="' + inv.id + '">Delete</button>' +
        '</td>';
      body.appendChild(tr);
    });
    // summary
    var summary = document.getElementById('ar-summary');
    var openCount = invoices.filter(function (i) { return i.status !== 'paid'; }).length;
    summary.innerHTML = '<div class="prod-kpis">' +
      '<div class="prod-card"><div class="label">Open invoices</div><div class="value">' + openCount + '</div></div>' +
      '<div class="prod-card"><div class="label">Open balance</div><div class="value">' + money(openTotal) + '</div></div>' +
      '<div class="prod-card"><div class="label">Total invoices</div><div class="value">' + invoices.length + '</div></div>' +
      '</div>';

    // wire action buttons
    body.querySelectorAll('button[data-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-id');
        var action = btn.getAttribute('data-action');
        if (action === 'edit') openInvoiceEditor(id);
        else if (action === 'toggle') togglePaid(id);
        else if (action === 'delete') deleteInvoice(id);
      });
    });
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function togglePaid(id) {
    var invoices = loadInvoices();
    var inv = invoices.find(function (i) { return i.id === id; });
    if (!inv) return;
    inv.status = (inv.status === 'paid') ? 'open' : 'paid';
    saveInvoices(invoices);
    renderAR();
    toast(inv.status === 'paid' ? 'Marked paid.' : 'Marked unpaid.');
  }

  function deleteInvoice(id) {
    if (!confirm('Delete this invoice?')) return;
    var invoices = loadInvoices().filter(function (i) { return i.id !== id; });
    saveInvoices(invoices);
    renderAR();
    toast('Invoice deleted.');
  }

  // ---------- invoice editor ----------
  var editingInvoiceId = null;

  function populateClientSelect(selectedId) {
    var sel = document.getElementById('inv-client');
    var clients = loadClients();
    sel.innerHTML = '';
    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '-- select client --';
    sel.appendChild(placeholder);
    clients.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      if (selectedId && c.id === selectedId) opt.selected = true;
      sel.appendChild(opt);
    });
    var addOpt = document.createElement('option');
    addOpt.value = '__new__';
    addOpt.textContent = '+ Add new client…';
    sel.appendChild(addOpt);
  }

  function onClientChange() {
    var sel = document.getElementById('inv-client');
    if (sel.value === '__new__') {
      openClientEditor(null);
      sel.value = '';
      return;
    }
    var clients = loadClients();
    var c = clients.find(function (x) { return x.id === sel.value; });
    if (c) {
      document.getElementById('inv-billing').value = c.billing || '';
      document.getElementById('inv-shipping').value = c.shipping || '';
    }
  }

  function openClientEditor() {
    document.getElementById('client-form').reset();
    document.getElementById('client-modal').classList.remove('hidden');
  }

  function closeClientEditor() {
    document.getElementById('client-modal').classList.add('hidden');
  }

  function openInvoiceEditor(id) {
    editingInvoiceId = id;
    var form = document.getElementById('ar-invoice-form');
    form.reset();
    var itemsBody = document.getElementById('inv-items-body');
    itemsBody.innerHTML = '';
    document.getElementById('inv-total').textContent = '$0.00';

    if (id) {
      var inv = loadInvoices().find(function (i) { return i.id === id; });
      if (inv) {
        document.getElementById('inv-number').value = inv.number || '';
        document.getElementById('inv-issued').value = inv.issued || '';
        document.getElementById('inv-due').value = inv.due || '';
        document.getElementById('inv-billing').value = inv.billing || '';
        document.getElementById('inv-shipping').value = inv.shipping || '';
        document.getElementById('inv-notes').value = inv.notes || '';
        document.getElementById('inv-terms').value = inv.terms || '';
        populateClientSelect(inv.clientId);
        (inv.items || []).forEach(function (it) { addItemRow(it.desc, it.qty, it.price); });
        recalcTotal();
      }
    } else {
      // new invoice
      var invoices = loadInvoices();
      var nextNum = invoices.length + 1;
      document.getElementById('inv-number').value = 'INV-' + String(nextNum).padStart(4, '0');
      var today = new Date().toISOString().slice(0, 10);
      document.getElementById('inv-issued').value = today;
      // due date +30 days
      var d = new Date(); d.setDate(d.getDate() + 30);
      document.getElementById('inv-due').value = d.toISOString().slice(0, 10);
      document.getElementById('inv-terms').value = 'Net 30. Payment due by the due date above.';
      populateClientSelect(null);
      addItemRow('', 1, 0);
    }
    document.getElementById('ar-modal').classList.remove('hidden');
  }

  function closeInvoiceEditor() {
    document.getElementById('ar-modal').classList.add('hidden');
    editingInvoiceId = null;
  }

  function addItemRow(desc, qty, price) {
    var tbody = document.getElementById('inv-items-body');
    var tr = document.createElement('tr');
    tr.innerHTML =
      '<td><input type="text" class="item-desc" value="' + escapeHtml(desc || '') + '" placeholder="Description"></td>' +
      '<td class="num"><input type="number" class="item-qty" min="0" step="1" value="' + (qty != null ? qty : 1) + '"></td>' +
      '<td class="num"><input type="number" class="item-price" min="0" step="0.01" value="' + (price != null ? price : 0) + '"></td>' +
      '<td class="num item-line">$0.00</td>' +
      '<td><button type="button" class="btn btn-ghost btn-sm danger item-remove">Remove</button></td>';
    tbody.appendChild(tr);
    tr.querySelectorAll('input').forEach(function (inp) {
      inp.addEventListener('input', recalcTotal);
    });
    tr.querySelector('.item-remove').addEventListener('click', function () {
      tr.remove();
      recalcTotal();
    });
    recalcTotal();
  }

  function recalcTotal() {
    var rows = document.querySelectorAll('#inv-items-body tr');
    var total = 0;
    rows.forEach(function (tr) {
      var qty = Number(tr.querySelector('.item-qty').value) || 0;
      var price = Number(tr.querySelector('.item-price').value) || 0;
      var line = qty * price;
      total += line;
      tr.querySelector('.item-line').textContent = money(line);
    });
    document.getElementById('inv-total').textContent = money(total);
  }

  function collectInvoice() {
    var items = [];
    document.querySelectorAll('#inv-items-body tr').forEach(function (tr) {
      items.push({
        desc: tr.querySelector('.item-desc').value.trim(),
        qty: Number(tr.querySelector('.item-qty').value) || 0,
        price: Number(tr.querySelector('.item-price').value) || 0
      });
    });
    var sel = document.getElementById('inv-client');
    var clientId = sel.value;
    var clientName = '';
    if (clientId && clientId !== '__new__') {
      var c = loadClients().find(function (x) { return x.id === clientId; });
      if (c) clientName = c.name;
    }
    return {
      id: editingInvoiceId || uid(),
      number: document.getElementById('inv-number').value.trim(),
      clientId: clientId === '__new__' ? '' : clientId,
      clientName: clientName,
      billing: document.getElementById('inv-billing').value.trim(),
      shipping: document.getElementById('inv-shipping').value.trim(),
      issued: document.getElementById('inv-issued').value,
      due: document.getElementById('inv-due').value,
      items: items,
      notes: document.getElementById('inv-notes').value.trim(),
      terms: document.getElementById('inv-terms').value.trim(),
      status: 'open',
      createdAt: new Date().toISOString()
    };
  }

  function saveInvoice(inv) {
    var invoices = loadInvoices();
    var idx = invoices.findIndex(function (i) { return i.id === inv.id; });
    if (idx >= 0) {
      // preserve status if editing
      inv.status = invoices[idx].status || inv.status;
      inv.createdAt = invoices[idx].createdAt || inv.createdAt;
      invoices[idx] = inv;
    } else {
      invoices.push(inv);
    }
    saveInvoices(invoices);
  }

  // ---------- client editor ----------
  function saveClient() {
    var name = document.getElementById('client-name').value.trim();
    if (!name) { toast('Client name required.'); return; }
    var client = {
      id: uid(),
      name: name,
      billing: document.getElementById('client-billing').value.trim(),
      shipping: document.getElementById('client-shipping').value.trim()
    };
    var clients = loadClients();
    clients.push(client);
    saveClients(clients);
    closeClientEditor();
    // refresh any open invoice editor's client list
    var sel = document.getElementById('inv-client');
    if (sel) {
      var prev = sel.value;
      populateClientSelect(client.id);
    }
    // fill addresses
    document.getElementById('inv-billing').value = client.billing;
    document.getElementById('inv-shipping').value = client.shipping;
    toast('Client saved.');
  }

  // ---------- init ----------
  document.addEventListener('DOMContentLoaded', function () {
    // tab clicks
    ['dashboard', 'production', 'ar'].forEach(function (name) {
      var btn = document.getElementById('tab-' + name);
      if (btn) btn.addEventListener('click', function () { setView(name); });
    });

    var rd = document.getElementById('refresh-dashboard');
    if (rd) rd.addEventListener('click', function () {
      var f = document.getElementById('dashboard-frame');
      if (f) { f.removeAttribute('src'); f.src = DASHBOARD_URL; }
    });

    // AR buttons
    var newInv = document.getElementById('ar-new-invoice');
    if (newInv) newInv.addEventListener('click', function () { openInvoiceEditor(null); });
    var newClient = document.getElementById('ar-new-client');
    if (newClient) newClient.addEventListener('click', function () { openClientEditor(); });

    var modalClose = document.getElementById('ar-modal-close');
    if (modalClose) modalClose.addEventListener('click', closeInvoiceEditor);
    var cancelBtn = document.getElementById('inv-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', closeInvoiceEditor);
    var addItem = document.getElementById('inv-add-item');
    if (addItem) addItem.addEventListener('click', function () { addItemRow('', 1, 0); });

    var clientClose = document.getElementById('client-modal-close');
    if (clientClose) clientClose.addEventListener('click', closeClientEditor);
    var clientCancel = document.getElementById('client-cancel');
    if (clientCancel) clientCancel.addEventListener('click', closeClientEditor);

    var invClient = document.getElementById('inv-client');
    if (invClient) invClient.addEventListener('change', onClientChange);

    var invForm = document.getElementById('ar-invoice-form');
    if (invForm) invForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var inv = collectInvoice();
      if (!inv.number) { toast('Invoice number required.'); return; }
      if (!inv.clientName && inv.clientId !== '__new__') { toast('Select a client.'); return; }
      saveInvoice(inv);
      closeInvoiceEditor();
      renderAR();
      toast('Invoice saved.');
    });

    var clientForm = document.getElementById('client-form');
    if (clientForm) clientForm.addEventListener('submit', function (e) {
      e.preventDefault();
      saveClient();
    });

    // click outside modal to close
    ['ar-modal', 'client-modal'].forEach(function (id) {
      var m = document.getElementById(id);
      if (m) m.addEventListener('click', function (e) { if (e.target === m) m.classList.add('hidden'); });
    });

    setView('dashboard');
  });
})();
