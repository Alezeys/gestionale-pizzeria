let settings = {};

async function initReportPage() {
  settings = await loadAndApplySettings();
  const dateInput = document.getElementById('report-date');
  dateInput.value = new Date().toISOString().split('T')[0];
  dateInput.addEventListener('change', loadReport);
  await loadReport();
}

async function loadReport() {
  const date = document.getElementById('report-date').value;
  if (!date) return;
  try {
    const [salesData, paymentsData, marginData] = await Promise.all([
      API.get(`/api/reports/sales?date=${date}`),
      API.get(`/api/reports/payments?date=${date}`).catch(() => null),
      API.get(`/api/reports/margin?date=${date}`).catch(() => null)
    ]);
    renderReport(salesData);
    if (paymentsData) renderPayments(paymentsData);
    if (marginData) renderMargin(marginData);
  } catch (err) { console.error(err); alert('Errore nel caricamento.'); }
}

function renderReport(data) {
  const valuta = settings.valuta || '€';
  document.getElementById('stat-revenue').textContent = formatPrice(data.summary.total_revenue_cents, valuta);
  document.getElementById('stat-cost').textContent = formatPrice(data.summary.total_food_cost_cents, valuta);
  document.getElementById('stat-margin').textContent = formatPrice(data.summary.gross_margin_cents, valuta);
  document.getElementById('stat-margin-percent').textContent = `(${data.summary.margin_percent}% di guadagno)`;
  document.getElementById('stat-orders').textContent = data.summary.order_count;
  const topItemsContainer = document.getElementById('top-items-list');
  if (data.top_items.length === 0) topItemsContainer.innerHTML = '<p style="color:#666;">Nessun dato.</p>';
  else topItemsContainer.innerHTML = data.top_items.map(item => `<div class="list-row"><span><strong>${item.total_qty}×</strong> ${escapeHtml(item.name)}</span><span style="font-weight:600;">${formatPrice(item.total_revenue_cents, valuta)}</span></div>`).join('');
  const byTypeContainer = document.getElementById('by-type-list');
  if (data.by_type.length === 0) byTypeContainer.innerHTML = '<p style="color:#666;">Nessun dato.</p>';
  else {
    const typeLabels = { asporto: '🏃 Asporto', consegna: '🛵 Consegna', al_tavolo: '🍽️ Al tavolo' };
    byTypeContainer.innerHTML = data.by_type.map(t => `<div class="list-row"><span class="type-badge">${typeLabels[t.order_type] || t.order_type}</span><span>${t.count} ordini</span><span style="font-weight:600;">${formatPrice(t.revenue_cents, valuta)}</span></div>`).join('');
  }
}

// ============================================================
// SEZIONE PAGAMENTI (aggiunta dinamicamente dopo il report vendite)
// ============================================================
function renderPayments(data) {
  const valuta = settings.valuta || '€';
  // Cerca o crea il contenitore della sezione pagamenti
  let section = document.getElementById('payments-section');
  if (!section) {
    const main = document.querySelector('main');
    if (!main) return;
    section = document.createElement('div');
    section.id = 'payments-section';
    section.className = 'section';
    section.style.marginTop = '1.5rem';
    main.appendChild(section);
  }

  const m = data.summary.by_method;
  const methodCard = (label, icon, obj, color) => `
    <div style="background:${color.bg}; padding:1rem; border-radius:8px; border-left:4px solid ${color.border};">
      <div style="font-size:0.85rem; color:#666;">${icon} ${label}</div>
      <div style="font-size:1.3rem; font-weight:700; color:${color.border};">${formatPrice(obj.amount, valuta)}</div>
      <div style="font-size:0.8rem; color:#666;">${obj.count} pagamenti</div>
    </div>`;

  const shiftsRows = data.shifts.length === 0
    ? '<tr><td colspan="6" style="text-align:center; color:#666; padding:1rem;">Nessun turno registrato oggi.</td></tr>'
    : data.shifts.map(s => {
        const openT = s.opened_at ? s.opened_at.substring(11, 16) : '—';
        const closeT = s.closed_at ? s.closed_at.substring(11, 16) : '🟢 aperto';
        const diff = s.difference_cents;
        const diffHtml = diff == null ? '—' :
          diff === 0 ? '<span style="color:#2e7d32; font-weight:700;">0 €</span>' :
          diff > 0 ? `<span style="color:#1976d2; font-weight:700;">+${formatPrice(diff, valuta)}</span>` :
          `<span style="color:#c62828; font-weight:700;">${formatPrice(diff, valuta)}</span>`;
        return `<tr style="border-bottom:1px solid #eee;">
          <td style="padding:0.5rem;">${openT}–${closeT}</td>
          <td style="padding:0.5rem; text-align:right;">${formatPrice(s.opening_float_cents || 0, valuta)}</td>
          <td style="padding:0.5rem; text-align:right;">${s.declared_cash_cents != null ? formatPrice(s.declared_cash_cents, valuta) : '—'}</td>
          <td style="padding:0.5rem; text-align:right;">${s.expected_cash_cents != null ? formatPrice(s.expected_cash_cents, valuta) : '—'}</td>
          <td style="padding:0.5rem; text-align:right;">${diffHtml}</td>
          <td style="padding:0.5rem; text-align:center;">${s.status === 'aperto' ? '🟢' : '✅'}</td>
        </tr>`;
      }).join('');

  const cashierRows = data.by_cashier.length === 0 ? '' : `
    <h3 style="font-size:1rem; margin-top:1.5rem; margin-bottom:0.5rem;">Incassi per cassiere</h3>
    <div style="background:#fafafa; border-radius:6px; padding:0.5rem 1rem;">
      ${data.by_cashier.map(c => `<div style="display:flex; justify-content:space-between; padding:0.4rem 0; border-bottom:1px solid #eee;"><span>👤 ${escapeHtml(c.name)}</span><span><strong>${formatPrice(c.total_cents, valuta)}</strong> <span style="color:#666; font-size:0.85rem;">(${c.count} pag.)</span></span></div>`).join('')}
    </div>`;

  section.innerHTML = `
    <h2>💰 Pagamenti del giorno</h2>
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:0.8rem; margin-bottom:1rem;">
      <div style="background:#e8f5e9; padding:1rem; border-radius:8px; border-left:4px solid #2e7d32;">
        <div style="font-size:0.85rem; color:#666;">Totale incassato</div>
        <div style="font-size:1.6rem; font-weight:700; color:#2e7d32;">${formatPrice(data.summary.total_cents, valuta)}</div>
        <div style="font-size:0.8rem; color:#666;">${data.summary.count} pagamenti</div>
      </div>
      ${methodCard('Contanti', '💵', m.contanti, { bg: '#e8f5e9', border: '#2e7d32' })}
      ${methodCard('Carta', '💳', m.carta, { bg: '#e3f2fd', border: '#1976d2' })}
      ${methodCard('Satispay', '📱', m.satispay, { bg: '#ffebee', border: '#d32f2f' })}
    </div>

    <h3 style="font-size:1rem; margin-top:1rem; margin-bottom:0.5rem;">Turni di cassa</h3>
    <table style="width:100%; border-collapse:collapse; font-size:0.9rem; background:#fafafa; border-radius:6px; overflow:hidden;">
      <thead>
        <tr style="background:#eee; text-align:left;">
          <th style="padding:0.5rem;">Orario</th>
          <th style="padding:0.5rem; text-align:right;">Fondo</th>
          <th style="padding:0.5rem; text-align:right;">Dichiarato</th>
          <th style="padding:0.5rem; text-align:right;">Atteso</th>
          <th style="padding:0.5rem; text-align:right;">Differenza</th>
          <th style="padding:0.5rem; text-align:center;">Stato</th>
        </tr>
      </thead>
      <tbody>${shiftsRows}</tbody>
    </table>

    ${cashierRows}

    <button onclick="exportPaymentsCSV()" style="margin-top:1.5rem; background:#1976d2;">📥 Esporta pagamenti CSV</button>
  `;
}

function exportPaymentsCSV() {
  const date = document.getElementById('report-date').value;
  window.location.href = '/api/export/payments.csv' + (date ? '?date=' + date : '');
}

function exportOrdersCSV() {
  const date = document.getElementById('report-date').value;
  window.location.href = '/api/export/orders.csv' + (date ? '?date=' + date : '');
}
function exportReportCSV() {
  window.location.href = '/api/export/reports.csv';
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initReportPage();

function renderMargin(data) {
  const valuta = settings.valuta || '€';
  const container = document.getElementById('margin-list');
  if (!container) return;
  if (!data.items || data.items.length === 0) { container.innerHTML = '<p style="color:#666;">Nessun dato.</p>'; return; }
  const rows = data.items.map(it => {
    const marginColor = it.margin_cents >= 0 ? '#2e7d32' : '#d32f2f';
    const barWidth = Math.min(100, Math.abs(it.margin_percent));
    const barColor = it.margin_percent >= 50 ? '#2e7d32' : it.margin_percent >= 30 ? '#f57c00' : '#d32f2f';
    return `<div class="list-row" style="flex-wrap:wrap;align-items:flex-start;">
      <div style="flex:1;min-width:180px;">
        <div style="font-weight:600;">${escapeHtml(it.name)}</div>
        <div style="font-size:0.8rem;color:#666;">${it.qty}× · Ricavo ${formatPrice(it.revenue_cents, valuta)} · Costo ${formatPrice(it.food_cost_cents, valuta)}</div>
        <div style="background:#eee;border-radius:4px;height:6px;margin-top:0.3rem;overflow:hidden;"><div style="background:${barColor};height:100%;width:${barWidth}%;"></div></div>
      </div>
      <div style="text-align:right;min-width:100px;">
        <div style="font-weight:700;color:${marginColor};">${formatPrice(it.margin_cents, valuta)}</div>
        <div style="font-size:0.8rem;color:${marginColor};">${it.margin_percent}%</div>
      </div>
    </div>`;
  }).join('');
  container.innerHTML = rows;
}
