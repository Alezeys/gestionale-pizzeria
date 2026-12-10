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
    renderDriverMap(orders);
  } catch (err) { console.error(err); }
}

function buildMapsUrl(address, lat, lng) {
  // Preferisci coordinate se disponibili (più precise dell'indirizzo)
  const dest = (lat != null && lng != null) ? (lat + ',' + lng) : address;
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(dest);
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
    const mapsUrl = (hasAddress || (o.delivery_lat != null && o.delivery_lng != null)) ? buildMapsUrl(o.delivery_address || '', o.delivery_lat, o.delivery_lng) : null;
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

// ==== MAPPA FATTORINO ====
let driverMap = null;
let driverMarkers = [];

function renderDriverMap(orders) {
  const wrap = document.getElementById('driver-map-wrap');
  if (!wrap) return;
  const withCoords = orders.filter(o => o.delivery_lat != null && o.delivery_lng != null);
  if (withCoords.length === 0) {
    wrap.style.display = 'none';
    return;
  }
  wrap.style.display = 'block';

  if (driverMap) {
    driverMap.eachLayer(layer => { if (layer instanceof L.Marker) driverMap.removeLayer(layer); });
  } else {
    // Centro su Belpasso
    driverMap = L.map('driver-map').setView([37.6167, 14.9833], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap'
    }).addTo(driverMap);
  }

  const bounds = [];
  for (const o of withCoords) {
    const color = o.status === 'in_consegna' ? '#2e7d32' : '#ff9800';
    const icon = L.divIcon({
      className: 'custom-marker',
      html: '<div style="background:' + color + '; width:30px; height:30px; border-radius:50% 50% 50% 0; transform:rotate(-45deg); border:3px solid white; box-shadow:0 2px 6px rgba(0,0,0,0.4); display:flex; align-items:center; justify-content:center;"><span style="transform:rotate(45deg); color:white; font-weight:700; font-size:0.75rem;">' + o.id + '</span></div>',
      iconSize: [30, 30],
      iconAnchor: [15, 30]
    });
    const mapsUrl = buildMapsUrl(o.delivery_address || '', o.delivery_lat, o.delivery_lng);
    const popupHtml = '<div style="font-size:0.9rem;"><strong>Ordine #' + o.id + '</strong><br>' + escapeHtml(o.customer_name || '') + '<br><small style="color:#666;">' + escapeHtml(o.delivery_address || '') + '</small><br><a href="' + mapsUrl + '" target="_blank" rel="noopener" style="display:inline-block; margin-top:0.4rem; background:#1976d2; color:white; text-decoration:none; padding:0.4rem 0.7rem; border-radius:4px; font-size:0.85rem; font-weight:600;">🗺️ Naviga</a></div>';
    L.marker([o.delivery_lat, o.delivery_lng], { icon: icon }).addTo(driverMap).bindPopup(popupHtml);
    bounds.push([o.delivery_lat, o.delivery_lng]);
  }
  if (bounds.length > 0) driverMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
}
