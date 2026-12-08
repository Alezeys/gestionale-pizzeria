let settings = {};
let allOrders = [];

const TICKET_CSS = `
  @page { margin: 8mm; }
  * { box-sizing: border-box; }
  body { background: #fff; }
  .ticket { font-family: 'Courier New', Consolas, monospace; font-size: 13px; max-width: 320px; margin: 0 auto; padding: 8px; color: #000; page-break-after: always; }
  .ticket:last-child { page-break-after: auto; }
  .ticket h1 { font-size: 18px; text-align: center; margin: 0 0 6px; border-bottom: 2px solid #000; padding-bottom: 6px; letter-spacing: 1px; }
  .ticket .meta { text-align: center; margin-bottom: 10px; font-size: 11px; line-height: 1.5; }
  .ticket .meta strong { font-size: 13px; }
  .ticket .items { border-top: 1px dashed #000; padding-top: 6px; }
  .ticket .item { padding: 5px 0; border-bottom: 1px dotted #666; font-size: 13px; }
  .ticket .item .qty { font-weight: bold; font-size: 14px; }
  .ticket .item .note { font-style: italic; font-size: 11px; }
  .ticket .mods { margin-left: 18px; margin-top: 3px; font-weight: bold; font-size: 12px; }
  .ticket .notes-box { margin-top: 10px; padding: 6px; border: 2px solid #000; font-weight: bold; font-size: 12px; }
  .ticket .footer { text-align: center; margin-top: 12px; border-top: 2px solid #000; padding-top: 6px; font-size: 10px; }
  .no-print { text-align: center; padding: 10px; background: #f0f0f0; margin-bottom: 10px; border-radius: 4px; }
  .no-print button { padding: 8px 14px; font-size: 14px; cursor: pointer; margin: 0 3px; border: 1px solid #ccc; border-radius: 4px; background: #fff; }
  @media print { .no-print { display: none !important; } .ticket { max-width: none; } }
`;

async function initComande() {
  settings = await loadAndApplySettings();
  document.getElementById('filter-status').addEventListener('change', loadOrders);
  await loadOrders();
}

async function loadOrders() {
  const status = document.getElementById('filter-status').value;
  const url = status ? `/api/orders?status=${status}` : '/api/orders';
  try {
    allOrders = await API.get(url);
    renderOrders();
  } catch (err) {
    document.getElementById('comande-list').innerHTML = `<p style="color:red;">❌ ${err.message}</p>`;
  }
}

function renderOrders() {
  const container = document.getElementById('comande-list');
  const counter = document.getElementById('counter');
  counter.textContent = `(${allOrders.length} ordini)`;

  if (allOrders.length === 0) {
    container.innerHTML = '<p style="text-align:center; color:#666; padding:2rem;">Nessun ordine da stampare con questo filtro.</p>';
    return;
  }

  container.innerHTML = allOrders.map(o => {
    const time = new Date(o.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const date = new Date(o.created_at).toLocaleDateString('it-IT');
    const typeLabel = { asporto: '🏃 Asporto', consegna: '🛵 Consegna', al_tavolo: '🍽️ Al tavolo' }[o.order_type] || o.order_type;
    const statusLabel = { nuovo: 'NUOVO', in_preparazione: 'IN PREP.', pronto: 'PRONTO', completato: 'COMPLETATO' }[o.status] || o.status;
    const schedBadge = o.scheduled_for ? ` · ⏰ ${o.scheduled_for.substring(11,16)}` : '';
    return `
      <div class="comanda-row ${o.status}">
        <div class="comanda-info">
          <h3>Ordine #${o.id}
            <span class="comanda-badge badge-${o.status}">${statusLabel}</span>
          </h3>
          <p>${date} · ${time}${schedBadge} · ${typeLabel}${o.customer_name ? ' · ' + escapeHtml(o.customer_name) : ''}</p>
          <p>${o.items.length} piatti · ${o.items.reduce((s, i) => s + i.quantity, 0)} pezzi</p>
        </div>
        <div class="comanda-actions">
          <button onclick="printSingle(${o.id})">🖨️ Stampa</button>
        </div>
      </div>
    `;
  }).join('');
}

function generateTicketBody(order) {
  const time = new Date(order.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const dateStr = new Date(order.created_at).toLocaleDateString('it-IT');
  const typeLabel = { asporto: 'ASPORTO', consegna: 'CONSEGNA', al_tavolo: 'AL TAVOLO' }[order.order_type] || order.order_type;
  const schedLine = order.scheduled_for ? `<br>⏰ <strong>PER LE ${order.scheduled_for.substring(11, 16)}</strong>` : '';

  const itemsHtml = order.items.map(i => {
    let mHtml = '';
    if (i.modifiers && i.modifiers.length > 0) {
      mHtml = '<div class="mods">' + i.modifiers.map(m =>
        m.action === 'add' ? `+ EXTRA ${escapeHtml(m.ingredient_name)}` :
        m.action === 'remove' ? `- SENZA ${escapeHtml(m.ingredient_name)}` : ''
      ).join('<br>') + '</div>';
    }
    const nHtml = i.notes ? ` <span class="note">(${escapeHtml(i.notes)})</span>` : '';
    return `<div class="item"><span class="qty">${i.quantity}×</span> ${escapeHtml(i.menu_item_name)}${i.size && i.size !== 'normale' ? ' <span style="font-weight:600;">(' + ({baby:'Baby',maxi:'Maxi',teglia:'Teglia'}[i.size] || i.size) + ')</span>' : ''}${nHtml}${mHtml}</div>`;
  }).join('');

  return `<h1>🍕 ORDINE #${order.id}</h1>
    <div class="meta">
      ${dateStr} · ore ${time}${schedLine}<br>
      <strong>${typeLabel}</strong>
      ${order.customer_name ? '<br>👤 ' + escapeHtml(order.customer_name) : ''}
      ${order.delivery_address ? '<br>📍 ' + escapeHtml(order.delivery_address) : ''}
    </div>
    <div class="items">${itemsHtml}</div>
    ${order.notes ? '<div class="notes-box">⚠️ NOTE: ' + escapeHtml(order.notes) + '</div>' : ''}
    <div class="footer">— Comanda #${order.id} —</div>`;
}

function printTickets(orders, title) {
  if (orders.length === 0) { alert('Nessun ordine da stampare.'); return; }
  const win = window.open('', '_blank', 'width=450,height=750');
  if (!win) { alert('Consenti i popup per questo sito.'); return; }
  const ticketsHtml = orders.map(o => `<div class="ticket">${generateTicketBody(o)}</div>`).join('');
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${title}</title><style>${TICKET_CSS}</style></head><body><div class="no-print"><button onclick="window.print()">🖨️ Stampa</button><button onclick="window.close()">✕ Chiudi</button></div>${ticketsHtml}</body></html>`);
  win.document.close();
  setTimeout(() => { win.focus(); win.print(); }, 500);
}

function printSingle(id) {
  const o = allOrders.find(x => x.id === id);
  if (o) printTickets([o], `Comanda #${o.id}`);
}

function printAll() {
  if (allOrders.length === 0) { alert('Nessun ordine da stampare.'); return; }
  printTickets(allOrders, `${allOrders.length} comande`);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

initComande();
