let settings = {};
let orders = [];
let currentShift = null;

async function initCassa() {
  settings = await loadAndApplySettings();
  await Promise.all([loadShift(), loadOrders()]);
  setInterval(loadOrders, 10000);
  setInterval(loadShift, 15000);
}

async function loadShift() {
  try { currentShift = await API.get('/api/cassa/shift'); renderShift(); } catch (err) { console.error(err); }
}

async function loadOrders() {
  try { orders = await API.get('/api/cassa/orders'); renderOrders(); } catch (err) { console.error(err); }
}

function renderOrders() {
  const container = document.getElementById('orders-cassa');
  const now = new Date();
  const daIncassare = orders.filter(o => o.payment_status === 'non_pagato' && o.status !== 'annullato');
  const pagati = orders.filter(o => {
    if (o.payment_status !== 'pagato') return false;
    // Se completato, mostra solo se creato nelle ultime 24h
    if (o.status === 'completato') {
      const created = new Date(o.created_at + 'Z');
      return (now - created) < 24 * 60 * 60 * 1000;
    }
    return true;
  });

  if (daIncassare.length === 0 && pagati.length === 0) {
    container.innerHTML = '<p style="color:#666; text-align:center; padding:2rem;">Nessun ordine attivo al momento.</p>';
    return;
  }
  let html = '';
  if (daIncassare.length > 0) {
    html += '<h3 style="font-size:1rem; color:#ff9800; margin-bottom:0.5rem;">Da incassare</h3>';
    html += daIncassare.map(o => renderCassaCard(o)).join('');
  }
  if (pagati.length > 0) {
    html += '<h3 style="font-size:1rem; color:#2e7d32; margin:1rem 0 0.5rem;">Incassati (ultime 24h)</h3>';
    html += pagati.map(o => renderCassaCard(o)).join('');
  }
  container.innerHTML = html;
}

function renderCassaCard(o) {
  const time = new Date(o.created_at + 'Z').toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const isPagato = o.payment_status === 'pagato';
  return `
    <div class="order-cassa-card ${isPagato ? 'pagato' : ''}">
      <div class="order-header-cassa">
        <span>Ordine #${o.id} · ${time}</span>
        <span>${formatPrice(o.total_cents, settings.valuta || '€')}</span>
      </div>
      <div style="font-size:0.85rem; color:#666;">
        ${o.customer_name ? escapeHtml(o.customer_name) : 'Cliente occasionale'} · ${o.order_type}
        ${isPagato ? '<span style="color:#2e7d32; font-weight:700;"> ✅ PAGATO</span>' : ''}
      </div>
      ${!isPagato ? `
        <div class="pay-buttons">
          <button class="contanti" onclick="pay(${o.id}, 'contanti')">💵 Contanti</button>
          <button class="carta" onclick="pay(${o.id}, 'carta')">💳 Carta</button>
          <button class="satispay" onclick="pay(${o.id}, 'satispay')">📱 Satispay</button>
        </div>
      ` : `
        <div style="margin-top:0.7rem;">
          <button onclick="refundOrder(${o.id})" style="width:100%; background:#c62828; padding:0.5rem; font-size:0.85rem;">↩️ Rimborsa</button>
        </div>
      `}
    </div>
  `;
}

async function pay(orderId, method) {
  if (!currentShift || currentShift.status !== 'aperto') {
    showMessage('❌ Devi prima aprire un turno di cassa.', 'error'); return;
  }
  try {
    await API.post(`/api/cassa/pay/${orderId}`, { method });
    showMessage('✅ Pagamento registrato.', 'success');
    await Promise.all([loadOrders(), loadShift()]);
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function refundOrder(orderId) {
  if (!currentShift || currentShift.status !== 'aperto') {
    showMessage('❌ Devi prima aprire un turno di cassa.', 'error'); return;
  }
  const reason = prompt('Motivo del rimborso (opzionale):');
  if (reason === null) return;
  if (!confirm('Confermi il rimborso completo di questo ordine?')) return;
  try {
    const r = await API.post(`/api/cassa/refund/${orderId}`, { reason });
    showMessage(`✅ Rimborso registrato: ${formatPrice(r.refunded_cents, settings.valuta || '€')} via ${r.method}.`, 'success');
    await Promise.all([loadOrders(), loadShift()]);
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderShift() {
  const container = document.getElementById('shift-content');
  if (!currentShift || currentShift.status !== 'aperto') {
    container.innerHTML = `
      <div class="shift-status chiuso">🔴 Nessun turno aperto</div>
      <p style="font-size:0.9rem; color:#666;">Apri un turno per iniziare a incassare.</p>
      <button onclick="openShift()" style="width:100%;">🔓 Apri turno</button>
    `;
    return;
  }
  const incassato = currentShift.total_incassato_cents || 0;
  const contanti = currentShift.totale_contanti_cents || 0;
  const atteso = (currentShift.opening_float_cents || 0) + contanti;
  container.innerHTML = `
    <div class="shift-status aperto">🟢 Turno aperto dalle ${currentShift.opened_at.substring(11,16)}</div>
    <div class="summary-row"><span>Fondo iniziale</span><span>${formatPrice(currentShift.opening_float_cents, '€')}</span></div>
    <div class="summary-row"><span>Incassato totale</span><span>${formatPrice(incassato, '€')}</span></div>
    <div class="summary-row"><span>di cui contanti</span><span>${formatPrice(contanti, '€')}</span></div>
    <div class="summary-row total"><span>Contanti attesi in cassa</span><span>${formatPrice(atteso, '€')}</span></div>
    <button onclick="closeShift()" style="width:100%; margin-top:0.8rem; background:#c62828;">🔒 Chiudi turno</button>
  `;
}

async function openShift() {
  const input = prompt('Quanto fondo cassa hai all\'apertura? (es. 100,00)');
  if (input === null) return;
  const euro = parseFloat(input.replace(',', '.'));
  if (isNaN(euro) || euro < 0) return alert('Importo non valido.');
  try {
    await API.post('/api/cassa/shift/open', { opening_float_cents: Math.round(euro * 100) });
    await loadShift();
    showMessage('✅ Turno aperto.', 'success');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function closeShift() {
  const input = prompt('Quanto contante hai DAVVERO in cassa ora? (es. 350,00)');
  if (input === null) return;
  const euro = parseFloat(input.replace(',', '.'));
  if (isNaN(euro) || euro < 0) return alert('Importo non valido.');
  if (!confirm('Confermi la chiusura del turno?')) return;
  try {
    const result = await API.post('/api/cassa/shift/close', { declared_cash_cents: Math.round(euro * 100) });
    const diff = result.difference_cents;
    const msg = diff === 0 ? '✅ Conti perfetti! Differenza: 0 €.' : (diff > 0 ? `⚠️ Hai ${formatPrice(diff, '€')} in PIÙ del previsto.` : `⚠️ Ti mancano ${formatPrice(Math.abs(diff), '€')}.`);
    showMessage(msg, diff === 0 ? 'success' : 'error');
    await loadShift();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 6000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initCassa();
