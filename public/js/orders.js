let settings = {};
let drivers = [];
let currentOrders = [];

let currentView = 'single';

async function initOrdersPage() {
  settings = await loadAndApplySettings();
  await loadDrivers();
  await loadOrders();
  document.getElementById('filter-status').addEventListener('change', loadOrders);
}

function setView(v) {
  currentView = v;
  document.getElementById('single-view').style.display = v === 'single' ? 'block' : 'none';
  document.getElementById('grouped-view').style.display = v === 'grouped' ? 'block' : 'none';
  const tabS = document.getElementById('tab-single');
  const tabG = document.getElementById('tab-grouped');
  tabS.style.background = v === 'single' ? '#1976d2' : '#999';
  tabG.style.background = v === 'grouped' ? '#1976d2' : '#999';
  if (v === 'grouped') loadGrouped();
}

async function loadDrivers() { try { drivers = await API.get('/api/drivers?active=1'); } catch (err) { console.error(err); } }

async function loadOrders() {
  const status = document.getElementById('filter-status').value;
  const url = status ? `/api/orders?status=${status}` : '/api/orders';
  try { currentOrders = await API.get(url); renderOrders(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

let _overflowCache = {}; // { 'YYYY-MM-DD': { 'HH:MM': { occupied, capacity, overflow } } }

async function preloadOverflowForOrders() {
  const dates = new Set();
  for (const o of currentOrders) {
    if (o.scheduled_for && o.status !== 'annullato' && o.status !== 'completato') {
      dates.add(o.scheduled_for.substring(0, 10));
    }
  }
  for (const d of dates) {
    if (_overflowCache[d]) continue;
    try {
      const data = await API.get('/api/time-slots?date=' + d);
      _overflowCache[d] = {};
      for (const s of (data.slots || [])) {
        _overflowCache[d][s.time] = { occupied: s.occupied, capacity: s.capacity, overflow: s.overflow };
      }
    } catch (e) { /* silenzioso */ }
  }
}

function renderOrders() {
  const container = document.getElementById('orders-list');
  if (currentOrders.length === 0) { container.innerHTML = '<p style="text-align:center; color:#666; padding:2rem;">Nessun ordine trovato.</p>'; return; }
  preloadOverflowForOrders().then(() => {
    container.innerHTML = currentOrders.map(o => renderOrderCard(o)).join('');
  }).catch(() => {
    container.innerHTML = currentOrders.map(o => renderOrderCard(o)).join('');
  });
}

function paymentBadge(order) {
  if (order.payment_status === 'pagato') return '<span style="background:#e8f5e9; color:#2e7d32; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.7rem; font-weight:700; margin-left:0.4rem;">✅ PAGATO</span>';
  if (order.payment_status === 'rimborsato') return '<span style="background:#eee; color:#666; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.7rem; font-weight:700; margin-left:0.4rem;">↩️ RIMBORSATO</span>';
  if (order.status === 'annullato') return '<span style="background:#eee; color:#666; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.7rem; font-weight:700; margin-left:0.4rem;">🗑️ ANNULLATO</span>';
  return '<span style="background:#fff3e0; color:#e65100; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.7rem; font-weight:700; margin-left:0.4rem;">⏳ DA INCASSARE</span>';
}

function renderOrderCard(order) {
  const date = new Date(order.created_at);
  const timeStr = date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }) + ' ' + date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const typeLabels = { asporto: '🏃 Asporto', consegna: '🛵 Consegna', al_tavolo: '🍽️ Al tavolo' };
  const typeLabel = typeLabels[order.order_type] || order.order_type;
  const itemsHtml = order.items.map(i => `<div class="item-line"><span><strong>${i.quantity}×</strong> ${escapeHtml(i.menu_item_name)}${i.size && i.size !== 'normale' ? ' <span style="color:#1976d2;font-size:0.85rem;">(' + ({baby:'Baby',maxi:'Maxi',teglia:'Teglia'}[i.size] || i.size) + ')</span>' : ''}</span><span>${formatPrice(i.unit_price_cents * i.quantity, settings.valuta || '€')}</span></div>`).join('');
  let driverHtml = '';
  if (order.order_type === 'consegna') {
    if (order.status === 'completato' || order.status === 'annullato') {
      driverHtml = `<div style="font-size:0.85rem; color:#666;">Fattorino: <strong>${order.driver_name ? escapeHtml(order.driver_name) : 'Nessuno'}</strong></div>`;
    } else {
      const options = drivers.map(d => `<option value="${d.id}" ${order.driver_id === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('');
      driverHtml = `<div style="margin-top: 0.8rem;"><label style="font-size:0.85rem; font-weight:600; display:block; margin-bottom:0.2rem;">Assegna fattorino:</label><select class="driver-select" onchange="assignDriver(${order.id}, this.value)"><option value="">— Da assegnare —</option>${options}</select></div>`;
    }
  }
  let schedBadge = order.scheduled_for ? `<span style="background:#1976d2; color:white; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.75rem; font-weight:700; margin-left:0.4rem;">⏰ ${order.scheduled_for.substring(11,16)}</span>` : '';
  if (order.scheduled_for && order.status !== 'annullato' && order.status !== 'completato') {
    const d = order.scheduled_for.substring(0, 10);
    const t = order.scheduled_for.substring(11, 16);
    const ov = _overflowCache[d] && _overflowCache[d][t];
    if (ov && ov.overflow) {
      schedBadge += ` <span style="background:#c62828; color:white; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.75rem; font-weight:700; margin-left:0.2rem;">⚠️ OVERFLOW (${ov.occupied}/${ov.capacity})</span>`;
    }
  }
  const payBadge = paymentBadge(order);
  const canCancel = order.status !== 'annullato' && order.payment_status !== 'pagato' && order.payment_status !== 'rimborsato';
  return `<div class="order-item ${order.status}">
    <div class="order-header">
      <div>
        <h3 class="order-title">Ordine #${order.id} <span class="badge ${order.status}">${order.status.replace('_', ' ')}</span> ${payBadge} ${schedBadge}</h3>
        <div class="order-time">${timeStr} · ${typeLabel} ${order.customer_name ? '· ' + escapeHtml(order.customer_name) : ''}</div>
      </div>
      <div class="order-total">${formatPrice(order.total_cents, settings.valuta || '€')}</div>
    </div>
    <div class="order-body">
      <div class="items-list">
        ${itemsHtml}
        ${order.notes ? `<div style="margin-top:0.5rem; color:#d32f2f; font-size:0.85rem;"><strong>Note:</strong> ${escapeHtml(order.notes)}</div>` : ''}
        ${order.delivery_address ? `<div style="margin-top:0.5rem; font-size:0.85rem; color:#666;"><strong>Indirizzo:</strong> ${escapeHtml(order.delivery_address)}</div>` : ''}
      </div>
      <div class="order-sidebar">
        ${driverHtml}
        <button onclick="repeatOrder(${order.id})" style="margin-top:0.8rem; width:100%; background:#1976d2; padding:0.5rem; font-size:0.85rem;">🔁 Ripeti ordine</button>
        ${canCancel ? `<button onclick="cancelOrder(${order.id})" style="margin-top:0.5rem; width:100%; background:#c62828; padding:0.5rem; font-size:0.85rem;">🗑️ Annulla ordine</button>` : ''}
      </div>
    </div>
  </div>`;
}

async function cancelOrder(orderId) {
  const reason = prompt('Motivo dell\'annullamento (opzionale):');
  if (reason === null) return;
  if (!confirm('Confermi l\'annullamento? L\'ordine non sarà più visibile in cucina.')) return;
  try {
    await API.post(`/api/orders/${orderId}/cancel`, { reason });
    showMessage('🗑️ Ordine annullato.', 'success');
    await loadOrders();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function assignDriver(orderId, driverId) {
  const payloadId = driverId ? parseInt(driverId, 10) : null;
  try { await API.patch(`/api/orders/${orderId}/driver`, { driver_id: payloadId }); showMessage(payloadId ? '✅ Fattorino assegnato.' : '🔄 Fattorino rimosso.', 'success'); await loadOrders(); } catch (err) { showMessage('❌ ' + err.message, 'error'); await loadOrders(); }
}

function exportOrdersCSV() { window.location.href = '/api/export/orders.csv'; }

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 4000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initOrdersPage();

// ==== VISTA RAGGRUPPATA ====
let groupedMap = null;

async function loadGrouped() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const data = await API.get('/api/orders/groupable?date=' + today);
    renderGrouped(data);
  } catch (err) {
    document.getElementById('grouped-list').innerHTML = '<p style="color:#d32f2f; text-align:center;">❌ ' + escapeHtml(err.message) + '</p>';
  }
}

function renderGrouped(data) {
  const c = document.getElementById('grouped-list');
  const groups = data.groups || [];
  if (groups.length === 0) {
    c.innerHTML = '<p style="text-align:center; color:#666; padding:2rem;">Nessun ordine di consegna pronto o in consegna per oggi.</p>';
    document.getElementById('grouped-map-wrap').style.display = 'none';
    return;
  }
  const driverOpts = drivers.map(d => '<option value="' + d.id + '">' + escapeHtml(d.name) + '</option>').join('');
  c.innerHTML = groups.map((g, i) => {
    const ordersHtml = g.orders.map(o => {
      const driverLabel = o.driver_name ? '<span style="color:#2e7d32;">→ ' + escapeHtml(o.driver_name) + '</span>' : '<span style="color:#c62828;">Non assegnato</span>';
      return '<div style="display:flex; justify-content:space-between; padding:0.3rem 0; border-bottom:1px dashed #eee; font-size:0.88rem;"><span><strong>#' + o.id + '</strong> ' + escapeHtml(o.customer || '') + '<br><small style="color:#666;">' + escapeHtml(o.address || '') + '</small></span><span style="text-align:right;">' + driverLabel + '</span></div>';
    }).join('');
    return '<div style="background:white; border-left:5px solid ' + escapeHtml(g.zone_color) + '; padding:1rem; border-radius:var(--raggio); box-shadow:var(--ombra); margin-bottom:1rem;">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.6rem; flex-wrap:wrap; gap:0.5rem;">' +
        '<div><strong style="font-size:1.05rem;">' + escapeHtml(g.zone_name) + '</strong> · ⏰ ' + escapeHtml(g.slot) + ' <span style="background:#e3f2fd; color:#1565c0; padding:0.15rem 0.5rem; border-radius:10px; font-size:0.75rem; font-weight:700; margin-left:0.3rem;">' + g.count + ' ordini</span></div>' +
      '</div>' +
      '<div style="margin-bottom:0.7rem;">' + ordersHtml + '</div>' +
      (g.unassigned > 0 ?
        '<div style="display:flex; gap:0.4rem; align-items:center;"><select id="group-driver-' + i + '" style="flex:1; padding:0.5rem; border:1px solid #ccc; border-radius:4px; font-size:0.9rem;"><option value="">Scegli fattorino...</option>' + driverOpts + '</select><button onclick="assignGroup(' + i + ')" style="background:#2e7d32; padding:0.5rem 1rem; font-size:0.9rem;">Assegna gruppo</button></div>'
        : '<div style="font-size:0.85rem; color:#2e7d32; font-weight:600;">✅ Tutti assegnati</div>') +
    '</div>';
  }).join('');
  window._currentGroups = groups;
  renderGroupedMap(groups);
}

async function assignGroup(idx) {
  const g = window._currentGroups[idx];
  if (!g) return;
  const sel = document.getElementById('group-driver-' + idx);
  const driverId = parseInt(sel.value, 10);
  if (!driverId) { alert('Scegli un fattorino.'); return; }
  const unassigned = g.orders.filter(o => !o.driver_id);
  if (!confirm('Assegnare ' + unassigned.length + ' ordini al fattorino selezionato?')) return;
  try {
    for (const o of unassigned) {
      await API.patch('/api/orders/' + o.id + '/driver', { driver_id: driverId });
    }
    showMessage('✅ ' + unassigned.length + ' ordini assegnati.', 'success');
    await loadGrouped();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderGroupedMap(groups) {
  const wrap = document.getElementById('grouped-map-wrap');
  const allOrders = [];
  for (const g of groups) {
    for (const o of g.orders) {
      if (o.lat != null && o.lng != null) allOrders.push({ ...o, zone_color: g.zone_color });
    }
  }
  if (allOrders.length === 0) { wrap.style.display = 'none'; return; }
  wrap.style.display = 'block';
  if (groupedMap) { groupedMap.remove(); groupedMap = null; }
  groupedMap = L.map('grouped-map').setView([37.6167, 14.9833], 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(groupedMap);
  const bounds = [];
  for (const o of allOrders) {
    const icon = L.divIcon({
      className: 'grouped-marker',
      html: '<div style="background:' + o.zone_color + '; width:28px; height:28px; border-radius:50%; border:3px solid white; box-shadow:0 2px 6px rgba(0,0,0,0.4); display:flex; align-items:center; justify-content:center; color:white; font-weight:700; font-size:0.7rem;">' + o.id + '</div>',
      iconSize: [28, 28], iconAnchor: [14, 14]
    });
    L.marker([o.lat, o.lng], { icon: icon }).addTo(groupedMap).bindPopup('<strong>Ordine #' + o.id + '</strong><br>' + escapeHtml(o.customer || '') + '<br><small>' + escapeHtml(o.address || '') + '</small>');
    bounds.push([o.lat, o.lng]);
  }
  if (bounds.length > 0) groupedMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
}

// ==== RIPETI ORDINE ====
function repeatOrder(orderId) {
  window.location.href = '/new-order.html?repeat=' + orderId;
}
