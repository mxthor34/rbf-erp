'use strict';
(function () {
  var CFG = window.RBF_ERP_CONFIG || {};
  var SB_URL = (CFG.SUPABASE_URL || '').replace(/\/+$/, '');
  var SB_KEY = CFG.SUPABASE_ANON_KEY || '';
  var SB_SCHEMA = CFG.SUPABASE_SCHEMA || 'public';
  var CLIENTS_KEY = 'rbf_ar_clients';
  var INVOICES_KEY = 'rbf_ar_invoices';

  function sbHeaders(extra) {
    var h = {
      'apikey': SB_KEY,
      'Authorization': 'Bearer ' + SB_KEY,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Accept-Profile': SB_SCHEMA,
      'Content-Profile': SB_SCHEMA
    };
    if (extra) { for (var k in extra) h[k] = extra[k]; }
    return h;
  }

  function hasSupabase() { return !!(SB_URL && SB_KEY); }

  function money(n) { return '$' + (Number(n) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  function uid() { return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8); }
  function invoiceTotal(inv) {
    var t = 0; (inv.items || []).forEach(function (it) { t += (Number(it.qty)||0)*(Number(it.price)||0); }); return t;
  }

  // ---------- storage layer: Supabase with localStorage fallback ----------
  var useLocal = false; // flipped to true if Supabase is unavailable

  async function sbFetch(path, opts) {
    opts = opts || {};
    var res = await fetch(SB_URL + '/rest/v1/' + path, {
      method: opts.method || 'GET',
      headers: sbHeaders(opts.headers || {}),
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    if (!res.ok) {
      var txt = await res.text();
      throw new Error('Supabase ' + res.status + ': ' + txt);
    }
    if (res.status === 204) return null;
    var ct = res.headers.get('content-type') || '';
    if (ct.indexOf('json') >= 0) return await res.json();
    return await res.text();
  }

  function lsLoad(key) { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { return []; } }
  function lsSave(key, v) { localStorage.setItem(key, JSON.stringify(v)); }

  // Clients
  async function loadClients() {
    if (hasSupabase() && !useLocal) {
      try {
        var data = await sbFetch('ar_clients?select=*&order=created_at.desc');
        return (data || []).map(function (c) { return { id: c.id, name: c.name, billing: c.billing, shipping: c.shipping }; });
      } catch (e) {
        console.warn('Supabase clients load failed, falling back to localStorage:', e.message);
        useLocal = true;
      }
    }
    return lsLoad(CLIENTS_KEY);
  }

  async function saveClient(client) {
    if (hasSupabase() && !useLocal) {
      try {
        var body = { name: client.name, billing: client.billing, shipping: client.shipping };
        if (client.id && client.id.indexOf('id_') !== 0) body.id = client.id;
        var data = await sbFetch('ar_clients', { method: 'POST', body: body, headers: { 'Prefer': 'return=representation' } });
        if (Array.isArray(data) && data[0]) client.id = data[0].id;
        return client;
      } catch (e) {
        console.warn('Supabase client save failed, falling back:', e.message);
        useLocal = true;
      }
    }
    var clients = lsLoad(CLIENTS_KEY);
    if (!client.id) client.id = uid();
    clients.push(client);
    lsSave(CLIENTS_KEY, clients);
    return client;
  }

  // Invoices
  async function loadInvoices() {
    if (hasSupabase() && !useLocal) {
      try {
        var data = await sbFetch('ar_invoices?select=*,ar_invoice_items(*)&order=created_at.desc');
        return (data || []).map(function (inv) {
          var items = (inv.ar_invoice_items || []).sort(function (a, b) { return (a.position || 0) - (b.position || 0); }).map(function (it) {
            return { desc: it.description, qty: Number(it.qty), price: Number(it.price) };
          });
          return {
            id: inv.id,
            number: inv.number,
            clientId: inv.client_id,
            clientName: inv.client_name,
            billing: inv.billing,
            shipping: inv.shipping,
            issued: inv.issued,
            due: inv.due,
            notes: inv.notes,
            terms: inv.terms,
            status: inv.status,
            createdAt: inv.created_at,
            items: items
          };
        });
      } catch (e) {
        console.warn('Supabase invoices load failed, falling back to localStorage:', e.message);
        useLocal = true;
      }
    }
    return lsLoad(INVOICES_KEY);
  }

  async function saveInvoice(inv) {
    if (hasSupabase() && !useLocal) {
      try {
        var isNew = !inv.id || inv.id.indexOf('id_') === 0;
        var body = {
          number: inv.number,
          client_id: inv.clientId || null,
          client_name: inv.clientName,
          billing: inv.billing,
          shipping: inv.shipping,
          issued: inv.issued || null,
          due: inv.due || null,
          notes: inv.notes,
          terms: inv.terms,
          status: inv.status || 'open'
        };
        var saved;
        if (isNew) {
          var data = await sbFetch('ar_invoices', { method: 'POST', body: body, headers: { 'Prefer': 'return=representation' } });
          saved = Array.isArray(data) ? data[0] : data;
        } else {
          var data2 = await sbFetch('ar_invoices?id=eq.' + encodeURIComponent(inv.id), { method: 'PATCH', body: body, headers: { 'Prefer': 'return=representation' } });
          saved = Array.isArray(data2) ? data2[0] : data2;
        }
        if (saved && saved.id) inv.id = saved.id;
        // replace items: delete existing, insert new
        if (!isNew) {
          await sbFetch('ar_invoice_items?invoice_id=eq.' + encodeURIComponent(inv.id), { method: 'DELETE' });
        }
        var itemRows = (inv.items || []).map(function (it, i) {
          return { invoice_id: inv.id, description: it.desc, qty: it.qty, price: it.price, position: i };
        });
        if (itemRows.length) {
          await sbFetch('ar_invoice_items', { method: 'POST', body: itemRows });
        }
        return inv;
      } catch (e) {
        console.warn('Supabase invoice save failed, falling back:', e.message);
        useLocal = true;
      }
    }
    // localStorage path
    var invoices = lsLoad(INVOICES_KEY);
    if (!inv.id) inv.id = uid();
    var idx = invoices.findIndex(function (i) { return i.id === inv.id; });
    if (idx >= 0) {
      inv.status = invoices[idx].status || inv.status;
      inv.createdAt = invoices[idx].createdAt || inv.createdAt;
      invoices[idx] = inv;
    } else {
      if (!inv.createdAt) inv.createdAt = new Date().toISOString();
      invoices.push(inv);
    }
    lsSave(INVOICES_KEY, invoices);
    return inv;
  }

  async function deleteInvoice(id) {
    if (hasSupabase() && !useLocal) {
      try {
        await sbFetch('ar_invoices?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
        return;
      } catch (e) {
        console.warn('Supabase delete failed, falling back:', e.message);
        useLocal = true;
      }
    }
    var invoices = lsLoad(INVOICES_KEY).filter(function (i) { return i.id !== id; });
    lsSave(INVOICES_KEY, invoices);
  }

  async function togglePaid(id) {
    if (hasSupabase() && !useLocal) {
      try {
        // fetch current status
        var data = await sbFetch('ar_invoices?id=eq.' + encodeURIComponent(id) + '&select=status');
        var cur = (Array.isArray(data) && data[0]) ? data[0].status : 'open';
        var newStatus = (cur === 'paid') ? 'open' : 'paid';
        await sbFetch('ar_invoices?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: { status: newStatus } });
        return newStatus;
      } catch (e) {
        console.warn('Supabase toggle failed, falling back:', e.message);
        useLocal = true;
      }
    }
    var invoices = lsLoad(INVOICES_KEY);
    var inv = invoices.find(function (i) { return i.id === id; });
    if (!inv) return;
    inv.status = (inv.status === 'paid') ? 'open' : 'paid';
    lsSave(INVOICES_KEY, invoices);
    return inv.status;
  }

  // ---------- UI ----------
  var editingInvoiceId = null;

  function el(id) { return document.getElementById(id); }

  async function renderAR() {
    var invoices = await loadInvoices();
    invoices.sort(function (a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
    var body = el('ar-invoices-body');
    var empty = el('ar-empty');
    var table = document.getElementById('ar-invoices-table');
    if (!body) return;
    body.innerHTML = '';
    if (!invoices.length) {
      if (empty) empty.classList.remove('hidden');
      if (table) table.classList.add('hidden');
    } else {
      if (empty) empty.classList.add('hidden');
      if (table) table.classList.remove('hidden');
    }
    var openTotal = 0;
    invoices.forEach(function (inv) {
      var tot = invoiceTotal(inv);
      if (inv.status !== 'paid') openTotal += tot;
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td>' + esc(inv.number || '') + '</td>' +
        '<td>' + esc(inv.clientName || '') + '</td>' +
        '<td>' + esc(inv.issued || '') + '</td>' +
        '<td>' + esc(inv.due || '') + '</td>' +
        '<td class="num">' + money(tot) + '</td>' +
        '<td><span class="status-pill ' + (inv.status === 'paid' ? 'paid' : 'open') + '">' + (inv.status === 'paid' ? 'Paid' : 'Open') + '</span></td>' +
        '<td class="actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="' + inv.id + '">Edit</button> ' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle" data-id="' + inv.id + '">Toggle</button> ' +
          '<button type="button" class="btn btn-ghost btn-sm danger" data-action="delete" data-id="' + inv.id + '">Delete</button>' +
        '</td>';
      body.appendChild(tr);
    });
    var summary = el('ar-summary');
    if (summary) {
      var openCount = invoices.filter(function (i) { return i.status !== 'paid'; }).length;
      summary.innerHTML = '<div class="prod-kpis">' +
        '<div class="prod-card"><div class="label">Open invoices</div><div class="value">' + openCount + '</div></div>' +
        '<div class="prod-card"><div class="label">Open balance</div><div class="value">' + money(openTotal) + '</div></div>' +
        '<div class="prod-card"><div class="label">Total invoices</div><div class="value">' + invoices.length + '</div></div>' +
        '</div>';
    }
    body.querySelectorAll('button[data-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-id');
        var action = btn.getAttribute('data-action');
        if (action === 'edit') openInvoiceEditor(id);
        else if (action === 'toggle') { togglePaid(id).then(function () { renderAR(); toast('Updated.'); }); }
        else if (action === 'delete') { deleteInvoice(id).then(function () { renderAR(); toast('Deleted.'); }); }
      });
    });
  }

  async function populateClientSelect(selectedId) {
    var sel = el('inv-client');
    if (!sel) return;
    var clients = await loadClients();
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
    var sel = el('inv-client');
    if (!sel) return;
    if (sel.value === '__new__') {
      openClientEditor();
      sel.value = '';
      return;
    }
    loadClients().then(function (clients) {
      var c = clients.find(function (x) { return x.id === sel.value; });
      if (c) {
        if (el('inv-billing')) el('inv-billing').value = c.billing || '';
        if (el('inv-shipping')) el('inv-shipping').value = c.shipping || '';
      }
    });
  }

  function openClientEditor() {
    var form = el('client-form');
    if (form) form.reset();
    var m = el('client-modal');
    if (m) m.classList.remove('hidden');
  }

  function closeClientEditor() {
    var m = el('client-modal');
    if (m) m.classList.add('hidden');
  }

  async function openInvoiceEditor(id) {
    editingInvoiceId = id;
    var form = el('ar-invoice-form');
    if (form) form.reset();
    var itemsBody = el('inv-items-body');
    if (itemsBody) itemsBody.innerHTML = '';
    var totalEl = el('inv-total');
    if (totalEl) totalEl.textContent = '$0.00';

    if (id) {
      var invoices = await loadInvoices();
      var inv = invoices.find(function (i) { return i.id === id; });
      if (inv) {
        if (el('inv-number')) el('inv-number').value = inv.number || '';
        if (el('inv-issued')) el('inv-issued').value = inv.issued || '';
        if (el('inv-due')) el('inv-due').value = inv.due || '';
        if (el('inv-billing')) el('inv-billing').value = inv.billing || '';
        if (el('inv-shipping')) el('inv-shipping').value = inv.shipping || '';
        if (el('inv-notes')) el('inv-notes').value = inv.notes || '';
        if (el('inv-terms')) el('inv-terms').value = inv.terms || '';
        await populateClientSelect(inv.clientId);
        (inv.items || []).forEach(function (it) { addItemRow(it.desc, it.qty, it.price); });
        recalcTotal();
      }
    } else {
      var invoices2 = await loadInvoices();
      var nextNum = invoices2.length + 1;
      if (el('inv-number')) el('inv-number').value = 'INV-' + String(nextNum).padStart(4, '0');
      var today = new Date().toISOString().slice(0, 10);
      if (el('inv-issued')) el('inv-issued').value = today;
      var d = new Date(); d.setDate(d.getDate() + 30);
      if (el('inv-due')) el('inv-due').value = d.toISOString().slice(0, 10);
      if (el('inv-terms')) el('inv-terms').value = 'Net 30. Payment due by the due date above.';
      await populateClientSelect(null);
      addItemRow('', 1, 0);
    }
    var modal = el('ar-modal');
    if (modal) modal.classList.remove('hidden');
  }

  function closeInvoiceEditor() {
    var modal = el('ar-modal');
    if (modal) modal.classList.add('hidden');
    editingInvoiceId = null;
  }

  function addItemRow(desc, qty, price) {
    var tbody = el('inv-items-body');
    if (!tbody) return;
    var tr = document.createElement('tr');
    tr.innerHTML =
      '<td><input type="text" class="item-desc" value="' + esc(desc || '') + '" placeholder="Description"></td>' +
      '<td class="num"><input type="number" class="item-qty" min="0" step="1" value="' + (qty != null ? qty : 1) + '"></td>' +
      '<td class="num"><input type="number" class="item-price" min="0" step="0.01" value="' + (price != null ? price : 0) + '"></td>' +
      '<td class="num item-line">$0.00</td>' +
      '<td><button type="button" class="btn btn-ghost btn-sm danger item-remove">Remove</button></td>';
    tbody.appendChild(tr);
    tr.querySelectorAll('input').forEach(function (inp) { inp.addEventListener('input', recalcTotal); });
    var rm = tr.querySelector('.item-remove');
    if (rm) rm.addEventListener('click', function () { tr.remove(); recalcTotal(); });
    recalcTotal();
  }

  function recalcTotal() {
    var tbody = el('inv-items-body');
    if (!tbody) return;
    var rows = tbody.querySelectorAll('tr');
    var total = 0;
    rows.forEach(function (tr) {
      var qty = Number(tr.querySelector('.item-qty').value) || 0;
      var price = Number(tr.querySelector('.item-price').value) || 0;
      var line = qty * price;
      total += line;
      var lineEl = tr.querySelector('.item-line');
      if (lineEl) lineEl.textContent = money(line);
    });
    var tot = el('inv-total');
    if (tot) tot.textContent = money(total);
  }

  function collectInvoice() {
    var items = [];
    var tbody = el('inv-items-body');
    if (tbody) {
      tbody.querySelectorAll('tr').forEach(function (tr) {
        items.push({
          desc: tr.querySelector('.item-desc').value.trim(),
          qty: Number(tr.querySelector('.item-qty').value) || 0,
          price: Number(tr.querySelector('.item-price').value) || 0
        });
      });
    }
    var sel = el('inv-client');
    var clientId = sel ? sel.value : '';
    var clientName = '';
    if (clientId && clientId !== '__new__') {
      // find name from loaded clients (sync not available; store id only, name fetched on render)
      clientName = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : '';
      if (clientName === '+ Add new client…' || clientName === '-- select client --') clientName = '';
    }
    return {
      id: editingInvoiceId,
      number: el('inv-number') ? el('inv-number').value.trim() : '',
      clientId: clientId === '__new__' ? '' : clientId,
      clientName: clientName,
      billing: el('inv-billing') ? el('inv-billing').value.trim() : '',
      shipping: el('inv-shipping') ? el('inv-shipping').value.trim() : '',
      issued: el('inv-issued') ? el('inv-issued').value : '',
      due: el('inv-due') ? el('inv-due').value : '',
      items: items,
      notes: el('inv-notes') ? el('inv-notes').value.trim() : '',
      terms: el('inv-terms') ? el('inv-terms').value.trim() : '',
      status: 'open',
      createdAt: new Date().toISOString()
    };
  }

  async function saveInvoice(inv) {
    var isNew = !inv.id;
    if (isNew) inv.id = null;
    var saved = await saveInvoiceRemote(inv);
    return saved;
  }

  async function saveInvoiceRemote(inv) {
    if (hasSupabase() && !useLocal) {
      try {
        var body = {
          number: inv.number,
          client_id: inv.clientId || null,
          client_name: inv.clientName,
          billing: inv.billing,
          shipping: inv.shipping,
          issued: inv.issued || null,
          due: inv.due || null,
          notes: inv.notes,
          terms: inv.terms,
          status: inv.status || 'open'
        };
        var saved;
        if (!inv.id) {
          var data = await sbFetch('ar_invoices', { method: 'POST', body: body, headers: { 'Prefer': 'return=representation' } });
          saved = Array.isArray(data) ? data[0] : data;
        } else {
          var data2 = await sbFetch('ar_invoices?id=eq.' + encodeURIComponent(inv.id), { method: 'PATCH', body: body, headers: { 'Prefer': 'return=representation' } });
          saved = Array.isArray(data2) ? data2[0] : data2;
        }
        if (saved && saved.id) inv.id = saved.id;
        // replace items
        if (inv.id) {
          try { await sbFetch('ar_invoice_items?invoice_id=eq.' + encodeURIComponent(inv.id), { method: 'DELETE' }); } catch (e) {}
          var itemRows = (inv.items || []).map(function (it, i) {
            return { invoice_id: inv.id, description: it.desc, qty: it.qty, price: it.price, position: i };
          });
          if (itemRows.length) {
            await sbFetch('ar_invoice_items', { method: 'POST', body: itemRows });
          }
        }
        return inv;
      } catch (e) {
        console.warn('Supabase invoice save failed, falling back to localStorage:', e.message);
        useLocal = true;
      }
    }
    // localStorage fallback
    var invoices = lsLoad(INVOICES_KEY);
    if (!inv.id) inv.id = uid();
    var idx = invoices.findIndex(function (i) { return i.id === inv.id; });
    if (idx >= 0) {
      inv.status = invoices[idx].status || inv.status;
      inv.createdAt = invoices[idx].createdAt || inv.createdAt;
      invoices[idx] = inv;
    } else {
      if (!inv.createdAt) inv.createdAt = new Date().toISOString();
      invoices.push(inv);
    }
    lsSave(INVOICES_KEY, invoices);
    return inv;
  }

  async function deleteInvoiceRemote(id) {
    if (hasSupabase() && !useLocal) {
      try {
        await sbFetch('ar_invoices?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
        return;
      } catch (e) {
        console.warn('Supabase delete failed, falling back:', e.message);
        useLocal = true;
      }
    }
    var invoices = lsLoad(INVOICES_KEY).filter(function (i) { return i.id !== id; });
    lsSave(INVOICES_KEY, invoices);
  }

  async function togglePaidRemote(id) {
    if (hasSupabase() && !useLocal) {
      try {
        var data = await sbFetch('ar_invoices?id=eq.' + encodeURIComponent(id) + '&select=status');
        var cur = (Array.isArray(data) && data[0]) ? data[0].status : 'open';
        var newStatus = (cur === 'paid') ? 'open' : 'paid';
        await sbFetch('ar_invoices?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: { status: newStatus } });
        return newStatus;
      } catch (e) {
        console.warn('Supabase toggle failed, falling back:', e.message);
        useLocal = true;
      }
    }
    var invoices = lsLoad(INVOICES_KEY);
    var inv = invoices.find(function (i) { return i.id === id; });
    if (!inv) return;
    inv.status = (inv.status === 'paid') ? 'open' : 'paid';
    lsSave(INVOICES_KEY, invoices);
    return inv.status;
  }

  async function saveClientRemote(client) {
    if (hasSupabase() && !useLocal) {
      try {
        var body = { name: client.name, billing: client.billing, shipping: client.shipping };
        var data = await sbFetch('ar_clients', { method: 'POST', body: body, headers: { 'Prefer': 'return=representation' } });
        if (Array.isArray(data) && data[0]) client.id = data[0].id;
        return client;
      } catch (e) {
        console.warn('Supabase client save failed, falling back:', e.message);
        useLocal = true;
      }
    }
    if (!client.id) client.id = uid();
    var clients = lsLoad(CLIENTS_KEY);
    clients.push(client);
    lsSave(CLIENTS_KEY, clients);
    return client;
  }

  // ---------- UI ----------
  var editingInvoiceId = null;

  function el(id) { return document.getElementById(id); }

  async function renderAR() {
    var invoices = await loadInvoices();
    invoices.sort(function (a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
    var body = el('ar-invoices-body');
    var empty = el('ar-empty');
    var table = document.getElementById('ar-invoices-table');
    if (!body) return;
    body.innerHTML = '';
    if (!invoices.length) {
      if (empty) empty.classList.remove('hidden');
      if (table) table.classList.add('hidden');
    } else {
      if (empty) empty.classList.add('hidden');
      if (table) table.classList.remove('hidden');
    }
    var openTotal = 0;
    invoices.forEach(function (inv) {
      var tot = invoiceTotal(inv);
      if (inv.status !== 'paid') openTotal += tot;
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td>' + esc(inv.number || '') + '</td>' +
        '<td>' + esc(inv.clientName || '') + '</td>' +
        '<td>' + esc(inv.issued || '') + '</td>' +
        '<td>' + esc(inv.due || '') + '</td>' +
        '<td class="num">' + money(tot) + '</td>' +
        '<td><span class="status-pill ' + (inv.status === 'paid' ? 'paid' : 'open') + '">' + (inv.status === 'paid' ? 'Paid' : 'Open') + '</span></td>' +
        '<td class="actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="' + inv.id + '">Edit</button> ' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle" data-id="' + inv.id + '">Toggle</button> ' +
          '<button type="button" class="btn btn-ghost btn-sm danger" data-action="delete" data-id="' + inv.id + '">Delete</button>' +
        '</td>';
      body.appendChild(tr);
    });
    var summary = el('ar-summary');
    if (summary) {
      var openCount = invoices.filter(function (i) { return i.status !== 'paid'; }).length;
      summary.innerHTML = '<div class="prod-kpis">' +
        '<div class="prod-card"><div class="label">Open invoices</div><div class="value">' + openCount + '</div></div>' +
        '<div class="prod-card"><div class="label">Open balance</div><div class="value">' + money(openTotal) + '</div></div>' +
        '<div class="prod-card"><div class="label">Total invoices</div><div class="value">' + invoices.length + '</div></div>' +
        '</div>';
    }
    body.querySelectorAll('button[data-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-id');
        var action = btn.getAttribute('data-action');
        if (action === 'edit') openInvoiceEditor(id);
        else if (action === 'toggle') { togglePaidRemote(id).then(function () { renderAR(); toast('Updated.'); }); }
        else if (action === 'delete') { deleteInvoiceRemote(id).then(function () { renderAR(); toast('Deleted.'); }); }
      });
    });
  }

  async function populateClientSelect(selectedId) {
    var sel = el('inv-client');
    if (!sel) return;
    var clients = await loadClients();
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
    var sel = el('inv-client');
    if (!sel) return;
    if (sel.value === '__new__') {
      openClientEditor();
      sel.value = '';
      return;
    }
    loadClients().then(function (clients) {
      var c = clients.find(function (x) { return x.id === sel.value; });
      if (c) {
        if (el('inv-billing')) el('inv-billing').value = c.billing || '';
        if (el('inv-shipping')) el('inv-shipping').value = c.shipping || '';
      }
    });
  }

  function openClientEditor() {
    var form = el('client-form');
    if (form) form.reset();
    var m = el('client-modal');
    if (m) m.classList.remove('hidden');
  }

  function closeClientEditor() {
    var m = el('client-modal');
    if (m) m.classList.add('hidden');
  }

  async function openInvoiceEditor(id) {
    editingInvoiceId = id;
    var form = el('ar-invoice-form');
    if (form) form.reset();
    var itemsBody = el('inv-items-body');
    if (itemsBody) itemsBody.innerHTML = '';
    var totalEl = el('inv-total');
    if (totalEl) totalEl.textContent = '$0.00';

    if (id) {
      var invoices = await loadInvoices();
      var inv = invoices.find(function (i) { return i.id === id; });
      if (inv) {
        if (el('inv-number')) el('inv-number').value = inv.number || '';
        if (el('inv-issued')) el('inv-issued').value = inv.issued || '';
        if (el('inv-due')) el('inv-due').value = inv.due || '';
        if (el('inv-billing')) el('inv-billing').value = inv.billing || '';
        if (el('inv-shipping')) el('inv-shipping').value = inv.shipping || '';
        if (el('inv-notes')) el('inv-notes').value = inv.notes || '';
        if (el('inv-terms')) el('inv-terms').value = inv.terms || '';
        await populateClientSelect(inv.clientId);
        (inv.items || []).forEach(function (it) { addItemRow(it.desc, it.qty, it.price); });
        recalcTotal();
      }
    } else {
      var invoices2 = await loadInvoices();
      var nextNum = invoices2.length + 1;
      if (el('inv-number')) el('inv-number').value = 'INV-' + String(nextNum).padStart(4, '0');
      var today = new Date().toISOString().slice(0, 10);
      if (el('inv-issued')) el('inv-issued').value = today;
      var d = new Date(); d.setDate(d.getDate() + 30);
      if (el('inv-due')) el('inv-due').value = d.toISOString().slice(0, 10);
      if (el('inv-terms')) el('inv-terms').value = 'Net 30. Payment due by the due date above.';
      await populateClientSelect(null);
      addItemRow('', 1, 0);
    }
    var modal = el('ar-modal');
    if (modal) modal.classList.remove('hidden');
  }

  function closeInvoiceEditor() {
    var modal = el('ar-modal');
    if (modal) modal.classList.add('hidden');
    editingInvoiceId = null;
  }

  function addItemRow(desc, qty, price) {
    var tbody = el('inv-items-body');
    if (!tbody) return;
    var tr = document.createElement('tr');
    tr.innerHTML =
      '<td><input type="text" class="item-desc" value="' + esc(desc || '') + '" placeholder="Description"></td>' +
      '<td class="num"><input type="number" class="item-qty" min="0" step="1" value="' + (qty != null ? qty : 1) + '"></td>' +
      '<td class="num"><input type="number" class="item-price" min="0" step="0.01" value="' + (price != null ? price : 0) + '"></td>' +
      '<td class="num item-line">$0.00</td>' +
      '<td><button type="button" class="btn btn-ghost btn-sm danger item-remove">Remove</button></td>';
    tbody.appendChild(tr);
    tr.querySelectorAll('input').forEach(function (inp) { inp.addEventListener('input', recalcTotal); });
    var rm = tr.querySelector('.item-remove');
    if (rm) rm.addEventListener('click', function () { tr.remove(); recalcTotal(); });
    recalcTotal();
  }

  function recalcTotal() {
    var tbody = el('inv-items-body');
    if (!tbody) return;
    var rows = tbody.querySelectorAll('tr');
    var total = 0;
    rows.forEach(function (tr) {
      var qty = Number(tr.querySelector('.item-qty').value) || 0;
      var price = Number(tr.querySelector('.item-price').value) || 0;
      var line = qty * price;
      total += line;
      var lineEl = tr.querySelector('.item-line');
      if (lineEl) lineEl.textContent = money(line);
    });
    var tot = el('inv-total');
    if (tot) tot.textContent = money(total);
  }

  function collectInvoice() {
    var items = [];
    var tbody = el('inv-items-body');
    if (tbody) {
      tbody.querySelectorAll('tr').forEach(function (tr) {
        items.push({
          desc: tr.querySelector('.item-desc').value.trim(),
          qty: Number(tr.querySelector('.item-qty').value) || 0,
          price: Number(tr.querySelector('.item-price').value) || 0
        });
      });
    }
    var sel = el('inv-client');
    var clientId = sel ? sel.value : '';
    var clientName = '';
    if (clientId && clientId !== '__new__') {
      var selectedText = (sel.selectedIndex >= 0) ? sel.options[sel.selectedIndex].text : '';
      if (selectedText && selectedText !== '+ Add new client…' && selectedText !== '-- select client --') clientName = selectedText;
    }
    return {
      id: editingInvoiceId,
      number: el('inv-number') ? el('inv-number').value.trim() : '',
      clientId: clientId === '__new__' ? '' : clientId,
      clientName: clientName,
      billing: el('inv-billing') ? el('inv-billing').value.trim() : '',
      shipping: el('inv-shipping') ? el('inv-shipping').value.trim() : '',
      issued: el('inv-issued') ? el('inv-issued').value : '',
      due: el('inv-due') ? el('inv-due').value : '',
      items: items,
      notes: el('inv-notes') ? el('inv-notes').value.trim() : '',
      terms: el('inv-terms') ? el('inv-terms').value.trim() : '',
      status: 'open',
      createdAt: new Date().toISOString()
    };
  }

  async function saveClient() {
    var name = el('client-name') ? el('client-name').value.trim() : '';
    if (!name) { toast('Client name required.'); return; }
    var client = {
      id: null,
      name: name,
      billing: el('client-billing') ? el('client-billing').value.trim() : '',
      shipping: el('client-shipping') ? el('client-shipping').value.trim() : ''
    };
    var saved = await saveClientRemote(client);
    closeClientEditor();
    await populateClientSelect(saved.id);
    if (el('inv-billing')) el('inv-billing').value = saved.billing || '';
    if (el('inv-shipping')) el('inv-shipping').value = saved.shipping || '';
    toast('Client saved.');
  }

  // ---------- wiring ----------
  window.renderAR = function () { renderAR(); };

  document.addEventListener('DOMContentLoaded', function () {
    var newInv = el('ar-new-invoice');
    if (newInv) newInv.addEventListener('click', function () { openInvoiceEditor(null); });
    var newClient = el('ar-new-client');
    if (newClient) newClient.addEventListener('click', function () { openClientEditor(); });

    var modalClose = el('ar-modal-close');
    if (modalClose) modalClose.addEventListener('click', closeInvoiceEditor);
    var cancelBtn = el('inv-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', closeInvoiceEditor);
    var addItem = el('inv-add-item');
    if (addItem) addItem.addEventListener('click', function () { addItemRow('', 1, 0); });

    var clientClose = el('client-modal-close');
    if (clientClose) clientClose.addEventListener('click', closeClientEditor);
    var clientCancel = el('client-cancel');
    if (clientCancel) clientCancel.addEventListener('click', closeClientEditor);

    var invClient = el('inv-client');
    if (invClient) invClient.addEventListener('change', onClientChange);

    var invForm = el('ar-invoice-form');
    if (invForm) invForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var inv = collectInvoice();
      if (!inv.number) { toast('Invoice number required.'); return; }
      saveInvoice(inv).then(function () {
        closeInvoiceEditor();
        renderAR();
        toast('Invoice saved.');
      }).catch(function (err) { toast('Save failed: ' + err.message); });
    });

    var clientForm = el('client-form');
    if (clientForm) clientForm.addEventListener('submit', function (e) {
      e.preventDefault();
      saveClient();
    });

    var arModal = el('ar-modal');
    if (arModal) arModal.addEventListener('click', function (e) { if (e.target === arModal) closeInvoiceEditor(); });
    var clientModal = el('client-modal');
    if (clientModal) clientModal.addEventListener('click', function (e) { if (e.target === clientModal) closeClientEditor(); });
  });
})();
