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

        ${c.phone && cleanPhoneForWa(c.phone) ? `
          <div>
            <a href="${waLink}" target="_blank" class="whatsapp-btn">
              💬 WhatsApp
            </a>
          </div>
        ` : ''}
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