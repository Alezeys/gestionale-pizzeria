let settings = {};

async function initDriver() {
  settings = await loadAndApplySettings();
  const me = await API.get('/api/me');
  if (!me.authenticated || me.user.role !== 'fattorino') { window.location.href = '/login.html'; return; }
  document.getElementById('user-info').textContent = `👤 ${me.user.name}`;
  await loadOrders();
  setInterval(loadOrders, 15000);
}

async function loadOrders() {
  try {
    const orders = await API.get('/api/driver/orders');
    renderOrders(orders);
  } catch (err) { console.error(err); }
}

function buildMapsUrl(address) {
  // Google Maps Directions API v1 (link pubblico, gratis, no key)
  // destination = indirizzo; l'app/browser calcola la strada più veloce
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(address);
}

function renderOrders(orders) {
  const container = document.getElementById('orders-list');
  if (orders.length === 0) {
    container.innerHTML = '<p style="text-align:center; color:#666; padding:2rem;">Nessuna consegna al momento.</p>';
    return;
  }
  container.innerHTML = orders.map(o => {
    const items = o.items.map(i => `<div>${i.quantity}× ${escapeHtml(i.menu_item_name)}${i.size && i.size !== 'normale' ? ' <strong>(' + ({baby:'Baby',maxi:'Maxi',teglia:'Teglia'}[i.size] || i.size) + ')</strong>' : ''}</div>`).join('');
    const hasAddress = o.delivery_address && o.delivery_address.trim() !== '';
    const mapsUrl = hasAddress ? buildMapsUrl(o.delivery_address) : null;
    return `
      <div class="driver-order">
        <div class="driver-order-header">
          <span>Ordine #${o.id}</span>
          <span>${formatPrice(o.total_cents, settings.valuta || '€')}</span>
        </div>
        <div class="driver-address">
          📍 <strong>Indirizzo:</strong> ${escapeHtml(o.delivery_address || 'Ritiro in pizzeria')}<br>
          ${o.customer_name ? `👤 ${escapeHtml(o.customer_name)}` : ''}
        </div>
        ${mapsUrl ? `
          <a href="${mapsUrl}" target="_blank" rel="noopener" class="maps-btn"
             style="display:block; text-align:center; background:#1976d2; color:white; text-decoration:none;
                    padding:0.8rem; border-radius:var(--raggio); font-weight:700; margin-bottom:0.8rem; font-size:1rem;">
            🗺️ Apri in Google Maps
          </a>
        ` : ''}
        <div style="font-size:0.9rem; color:#444; margin-bottom:0.8rem;">${items}</div>
        <div class="driver-actions">
          ${o.status === 'pronto' ? `<button onclick="updateStatus(${o.id}, 'in_consegna')" style="background:#ff9800;">Inizia Consegna</button>` : ''}
          ${o.status === 'in_consegna' ? `<button onclick="updateStatus(${o.id}, 'completato')" style="background:#2e7d32;">Segna come Consegnato</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

async function updateStatus(id, status) {
  try {
    await API.patch(`/api/driver/orders/${id}/status`, { status });
    await loadOrders();
    showMessage('✅ Stato aggiornato.', 'success');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function logout() { try { await API.post('/api/logout'); window.location.href = '/login.html'; } catch (err) { console.error(err); } }
function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 3000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initDriver();
