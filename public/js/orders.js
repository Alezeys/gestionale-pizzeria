let settings = {};
let drivers = [];
let currentOrders = [];

async function initOrdersPage() {
  settings = await loadAndApplySettings();
  await loadDrivers();
  await loadOrders();
  document.getElementById('filter-status').addEventListener('change', loadOrders);
}

async function loadDrivers() { try { drivers = await API.get('/api/drivers?active=1'); } catch (err) { console.error(err); } }

async function loadOrders() {
  const status = document.getElementById('filter-status').value;
  const url = status ? `/api/orders?status=${status}` : '/api/orders';
  try { currentOrders = await API.get(url); renderOrders(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderOrders() {
  const container = document.getElementById('orders-list');
  if (currentOrders.length === 0) { container.innerHTML = '<p style="text-align:center; color:#666; padding:2rem;">Nessun ordine trovato.</p>'; return; }
  container.innerHTML = currentOrders.map(o => renderOrderCard(o)).join('');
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
  const schedBadge = order.scheduled_for ? `<span style="background:#1976d2; color:white; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.75rem; font-weight:700; margin-left:0.4rem;">⏰ ${order.scheduled_for.substring(11,16)}</span>` : '';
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
        ${canCancel ? `<button onclick="cancelOrder(${order.id})" style="margin-top:0.8rem; width:100%; background:#c62828; padding:0.5rem; font-size:0.85rem;">🗑️ Annulla ordine</button>` : ''}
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
