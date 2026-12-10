let settings = {};
let allCustomers = [];

async function initCustomersPage() {
  settings = await loadAndApplySettings();
  await loadCustomers();
  
  document.getElementById('search').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    const filtered = allCustomers.filter(c => 
      (c.name || '').toLowerCase().includes(q) || 
      (c.phone || '').toLowerCase().includes(q)
    );
    renderCustomers(filtered);
  });
}

async function loadCustomers() {
  try {
    allCustomers = await API.get('/api/customers');
    renderCustomers(allCustomers);
  } catch (err) {
    document.getElementById('customers-list').innerHTML = `<p style="color:red; text-align:center;">❌ ${err.message}</p>`;
  }
}

function renderCustomers(customers) {
  const container = document.getElementById('customers-list');
  if (customers.length === 0) {
    container.innerHTML = '<p style="text-align:center; color:#666;">Nessun cliente trovato.</p>';
    return;
  }

  const now = new Date();

  container.innerHTML = customers.map(c => {
    const hasOrders = c.order_count > 0;
    let isDormant = false;
    let lastOrderText = 'Nessun ordine';

    if (hasOrders && c.last_order_date) {
      const lastDate = new Date(c.last_order_date);
      const diffTime = Math.abs(now - lastDate);
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      
      if (diffDays > 30) {
        isDormant = true;
        lastOrderText = `${diffDays} giorni fa`;
      } else if (diffDays === 0) {
        lastOrderText = 'Oggi';
      } else if (diffDays === 1) {
        lastOrderText = 'Ieri';
      } else {
        lastOrderText = `${diffDays} giorni fa`;
      }
    }

    const totalSpent = formatPrice(c.total_spent_cents, settings.valuta || '€');

    // Prepara il messaggio WhatsApp (solo per cellulari italiani)
    let waLink = '#';
    if (c.phone) {
      // Rimuove spazi, trattini, ecc. e mantiene solo i numeri
      let cleanPhone = c.phone.replace(/[^0-9]/g, '');
      // Se inizia con 3 (cellulare italiano), aggiunge il prefisso 39
      if (cleanPhone.startsWith('3')) {
        cleanPhone = '39' + cleanPhone;
      }
      
      const msg = encodeURIComponent(`Ciao ${c.name}! È da un po' che non ti vediamo. Ti va una buona pizza questo weekend? 🍕`);
      waLink = `https://wa.me/${cleanPhone}?text=${msg}`;
    }

    return `
      <div class="customer-card ${isDormant ? 'dormant' : ''}">
        <div class="customer-info">
          <h3>
            ${escapeHtml(c.name)}
            ${isDormant ? '<span class="badge-dormant">DORMIENTE</span>' : ''}
          </h3>
          <p>📞 ${escapeHtml(c.phone || 'Nessun telefono')} · 📍 ${escapeHtml(c.address || 'Nessun indirizzo')}</p>
        </div>
        
        <div class="customer-stats">
          <div class="stat-item">
            <span>Ordini</span>
            <strong>${c.order_count}</strong>
          </div>
          <div class="stat-item">
            <span>Totale Speso</span>
            <strong>${totalSpent}</strong>
          </div>
          <div class="stat-item">
            <span>Ultimo Ordine</span>
            <strong style="font-size:0.9rem; color:${isDormant ? '#d32f2f' : '#222'};">${lastOrderText}</strong>
          </div>
        </div>

        <div style="display:flex; gap:0.4rem; flex-wrap:wrap; align-items:center;">
          ${c.phone && cleanPhoneForWa(c.phone) ? `<a href="${waLink}" target="_blank" class="whatsapp-btn">💬 WhatsApp</a>` : ''}
          <button onclick="openLocationModal(${c.id})" style="background:#1976d2; padding:0.6rem 1rem; font-size:0.9rem;">📍 Posizione</button>
        </div>
      </div>
    `;
  }).join('');
}

function cleanPhoneForWa(phone) {
  const clean = phone.replace(/[^0-9]/g, '');
  return clean.startsWith('3') || clean.length > 9; 
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

initCustomersPage();

// ==== MAPPA POSIZIONE CLIENTE ====
let map = null;
let currentMarker = null;
let currentCustomerId = null;
let allZones = [];

async function openLocationModal(customerId) {
  currentCustomerId = customerId;
  const c = allCustomers.find(x => x.id === customerId);
  if (!c) return;
  document.getElementById('location-title').textContent = '📍 Posizione: ' + c.name;
  // Carica zone se non gia' caricate
  if (allZones.length === 0) {
    try { allZones = await API.get('/api/zones'); } catch(e) { allZones = []; }
  }
  const sel = document.getElementById('loc-zone');
  sel.innerHTML = '<option value="">Nessuna zona</option>' + allZones.map(z => '<option value="' + z.id + '">' + escapeHtml(z.name) + '</option>').join('');
  sel.value = c.zone_id || '';
  document.getElementById('location-modal').style.display = 'flex';
  // Init mappa dopo un attimo (perche' il modal deve essere visibile per calcolare dimensioni)
  setTimeout(() => initMapPicker(c.latitude, c.longitude), 100);
}

function initMapPicker(lat, lng) {
  if (map) { map.remove(); map = null; }
  const startLat = (lat !== null && lat !== undefined) ? lat : 37.6167;
  const startLng = (lng !== null && lng !== undefined) ? lng : 14.9833;
  const zoom = (lat !== null && lat !== undefined) ? 17 : 14;
  map = L.map('map-picker').setView([startLat, startLng], zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap'
  }).addTo(map);
  if (lat !== null && lng !== null && lat !== undefined && lng !== undefined) {
    currentMarker = L.marker([lat, lng]).addTo(map);
  }
  map.on('click', (e) => {
    if (currentMarker) currentMarker.setLatLng(e.latlng);
    else currentMarker = L.marker(e.latlng).addTo(map);
    updateCoordsText(e.latlng.lat, e.latlng.lng);
  });
  if (lat !== null && lng !== null && lat !== undefined && lng !== undefined) updateCoordsText(lat, lng);
  else document.getElementById('map-coords').textContent = 'Nessun pin. Clicca sulla mappa per impostarlo.';
}

function updateCoordsText(lat, lng) {
  document.getElementById('map-coords').textContent = 'Pin: ' + lat.toFixed(5) + ', ' + lng.toFixed(5);
}

function clearLocationPin() {
  if (currentMarker) { currentMarker.remove(); currentMarker = null; }
  document.getElementById('map-coords').textContent = 'Nessun pin. Clicca sulla mappa per impostarlo.';
}

function closeLocationModal() {
  document.getElementById('location-modal').style.display = 'none';
  if (map) { map.remove(); map = null; }
  currentMarker = null;
  currentCustomerId = null;
}

async function saveLocation() {
  if (!currentCustomerId) return;
  const zoneId = document.getElementById('loc-zone').value || null;
  const lat = currentMarker ? currentMarker.getLatLng().lat : null;
  const lng = currentMarker ? currentMarker.getLatLng().lng : null;
  try {
    await API.patch('/api/customers/' + currentCustomerId + '/location', { zone_id: zoneId, latitude: lat, longitude: lng });
    closeLocationModal();
    await loadCustomers();
    const box = document.getElementById('message-box');
    box.innerHTML = '<div class="message success">✅ Posizione salvata.</div>';
    setTimeout(() => { box.innerHTML = ''; }, 4000);
  } catch (err) { alert('❌ ' + err.message); }
}
