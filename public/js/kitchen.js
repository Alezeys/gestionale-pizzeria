let settings = {};
let refreshInterval;
let lastNewCount = -1;
let audioEnabled = true;
let audioCtx = null;
let allOrders = [];

let currentKitchenView = 'orders';

async function initKitchen() {
  settings = await loadAndApplySettings();
  await loadOrders();
  document.getElementById('prep-date').value = new Date().toISOString().slice(0, 10);
  refreshInterval = setInterval(loadOrders, 5000);
  document.addEventListener('click', () => { if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch(e) {} } }, { once: true });
}

function setKitchenView(v) {
  currentKitchenView = v;
  document.getElementById('view-orders').style.display = v === 'orders' ? 'block' : 'none';
  document.getElementById('view-prep').style.display = v === 'prep' ? 'block' : 'none';
  document.getElementById('tab-orders').classList.toggle('active', v === 'orders');
  document.getElementById('tab-prep').classList.toggle('active', v === 'prep');
  if (v === 'prep') loadPrepTasks();
}

function playNewOrderSound() {
  if (!audioEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    [0, 0.3].forEach(d => { const o = audioCtx.createOscillator(); const g = audioCtx.createGain(); o.connect(g); g.connect(audioCtx.destination); o.frequency.value = 880; o.type = 'sine'; g.gain.setValueAtTime(0.3, audioCtx.currentTime + d); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + d + 0.2); o.start(audioCtx.currentTime + d); o.stop(audioCtx.currentTime + d + 0.2); });
  } catch (e) { console.error(e); }
}

function flashScreen() { document.body.style.transition = 'background 0.4s'; document.body.style.background = '#fff3e0'; setTimeout(() => { document.body.style.background = ''; }, 1000); }
function toggleAudio() { audioEnabled = !audioEnabled; const b = document.getElementById('audio-toggle'); if (b) b.textContent = audioEnabled ? '🔔 Audio ON' : '🔕 Audio OFF'; }

async function loadOrders() {
  try {
    allOrders = await API.get('/api/kitchen/orders');
    const newCount = allOrders.filter(o => o.status === 'nuovo').length;
    if (lastNewCount !== -1 && newCount > lastNewCount) { playNewOrderSound(); flashScreen(); }
    lastNewCount = newCount;
    document.title = newCount > 0 ? `(${newCount}) 🔴 NUOVI · Cucina` : '🍳 Cucina';
    renderOrders(allOrders);
  } catch (err) { console.error(err); }
}

function renderOrders(orders) {
  const cNew = document.getElementById('col-new'); const cPrep = document.getElementById('col-preparing'); const cReady = document.getElementById('col-ready');
  const bySt = { nuovo: [], in_preparazione: [], pronto: [] };
  for (const o of orders) if (bySt[o.status]) bySt[o.status].push(o);
  cNew.innerHTML = bySt.nuovo.length === 0 ? '<div class="empty-col">Nessun ordine da preparare</div>' : bySt.nuovo.map(o => renderCard(o)).join('');
  cPrep.innerHTML = bySt.in_preparazione.length === 0 ? '<div class="empty-col">Nessun ordine in preparazione</div>' : bySt.in_preparazione.map(o => renderCard(o)).join('');
  cReady.innerHTML = bySt.pronto.length === 0 ? '<div class="empty-col">Nessun ordine pronto</div>' : bySt.pronto.map(o => renderCard(o)).join('');
}

function scheduledBadge(order) {
  if (!order.scheduled_for) return '';
  const dateStr = order.scheduled_for.substring(0, 10); const timeStr = order.scheduled_for.substring(11, 16);
  const [y, mo, d] = dateStr.split('-').map(Number); const [h, mi] = timeStr.split(':').map(Number);
  const schedDt = new Date(y, mo - 1, d, h, mi);
  const now = new Date(); const diffMin = Math.floor((schedDt - now) / 60000);
  const today = new Date().toISOString().substring(0, 10);
  let label = timeStr; let bg = '#1976d2';
  if (dateStr !== today) { label = `${d}/${mo} ${timeStr}`; }
  else if (diffMin < 0) { label = `${timeStr} (${Math.abs(diffMin)}min fa)`; bg = '#c62828'; }
  else if (diffMin < 15) { label = `${timeStr} (tra ${diffMin}min)`; bg = '#e65100'; }
  return `<span style="background:${bg}; color:white; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.75rem; font-weight:700;">⏰ ${label}</span>`;
}

function renderCard(order) {
  const t = new Date(order.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const typeLabel = { asporto: '🏃 Asporto', consegna: '🛵 Consegna', al_tavolo: '🍽️ Al tavolo' }[order.order_type] || order.order_type;
  let cardCls = ''; let actionBtn = '';
  if (order.status === 'nuovo') actionBtn = `<button onclick="changeStatus(${order.id}, 'in_preparazione')" style="background: #ff9800;">Inizia preparazione</button>`;
  else if (order.status === 'in_preparazione') { cardCls = 'preparing'; actionBtn = `<button onclick="changeStatus(${order.id}, 'pronto')" style="background: #2e7d32;">Segna come Pronto</button>`; }
  else if (order.status === 'pronto') { cardCls = 'ready'; actionBtn = `<button onclick="changeStatus(${order.id}, 'completato')" style="background: #1976d2;">Completato</button>`; }
  const itemsHtml = order.items.map(i => {
    let modsHtml = '';
    if (i.modifiers && i.modifiers.length > 0) modsHtml = '<div style="margin-left:1.5rem; margin-top:0.2rem;">' + i.modifiers.map(m => m.action === 'add' ? `<div style="color:#2e7d32; font-weight:700; font-size:0.9rem;">+ EXTRA ${escapeHtml(m.ingredient_name)}</div>` : m.action === 'remove' ? `<div style="color:#d32f2f; font-weight:700; font-size:0.9rem;">- SENZA ${escapeHtml(m.ingredient_name)}</div>` : '').join('') + '</div>';
    return `<div class="item-row" style="flex-direction: column; align-items: flex-start; padding: 0.5rem 0; border-bottom: 1px dashed #eee;"><div style="display:flex; justify-content:space-between; width:100%;"><span style="font-size:1rem;"><span class="item-qty">${i.quantity}×</span> ${escapeHtml(i.menu_item_name)}${i.size && i.size !== 'normale' ? ' <span style="color:#1976d2;font-weight:600;font-size:0.85rem;">(' + ({baby:'Baby',maxi:'Maxi',teglia:'Teglia'}[i.size] || i.size) + ')</span>' : ''}</span>${i.notes ? `<span style="color:#d32f2f; font-size:0.85rem; font-style:italic;">(${escapeHtml(i.notes)})</span>` : ''}</div>${modsHtml}</div>`;
  }).join('');
  return `<div class="order-card ${cardCls}">
    <div class="order-header"><span>Ordine #${order.id} ${scheduledBadge(order)}</span><span>${t}</span></div>
    <div class="order-meta">${typeLabel} ${order.customer_name ? '· ' + escapeHtml(order.customer_name) : ''}${order.notes ? `<br><strong>Note:</strong> ${escapeHtml(order.notes)}` : ''}</div>
    <div class="order-items">${itemsHtml}</div>
    <div class="actions">${actionBtn}<button class="print-btn" onclick="printTicketById(${order.id})" title="Stampa">🖨️</button></div>
  </div>`;
}

async function changeStatus(orderId, newStatus) { try { await API.patch(`/api/orders/${orderId}/status`, { status: newStatus }); await loadOrders(); } catch (err) { alert(err.message); } }

const TICKET_CSS = `@page { margin: 8mm; } * { box-sizing: border-box; } body { background: #fff; } .ticket { font-family: 'Courier New', Consolas, monospace; font-size: 13px; max-width: 320px; margin: 0 auto; padding: 8px; color: #000; page-break-after: always; } .ticket:last-child { page-break-after: auto; } .ticket h1 { font-size: 18px; text-align: center; margin: 0 0 6px; border-bottom: 2px solid #000; padding-bottom: 6px; letter-spacing: 1px; } .ticket .meta { text-align: center; margin-bottom: 10px; font-size: 11px; line-height: 1.5; } .ticket .meta strong { font-size: 13px; } .ticket .items { border-top: 1px dashed #000; padding-top: 6px; } .ticket .item { padding: 5px 0; border-bottom: 1px dotted #666; font-size: 13px; } .ticket .item .qty { font-weight: bold; font-size: 14px; } .ticket .item .note { font-style: italic; font-size: 11px; } .ticket .mods { margin-left: 18px; margin-top: 3px; font-weight: bold; font-size: 12px; } .ticket .notes-box { margin-top: 10px; padding: 6px; border: 2px solid #000; font-weight: bold; font-size: 12px; } .ticket .footer { text-align: center; margin-top: 12px; border-top: 2px solid #000; padding-top: 6px; font-size: 10px; } .no-print { text-align: center; padding: 10px; background: #f0f0f0; margin-bottom: 10px; border-radius: 4px; } .no-print button { padding: 8px 14px; font-size: 14px; cursor: pointer; margin: 0 3px; border: 1px solid #ccc; border-radius: 4px; background: #fff; } @media print { .no-print { display: none !important; } .ticket { max-width: none; } }`;

function generateTicketBody(order) {
  const time = new Date(order.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const dateStr = new Date(order.created_at).toLocaleDateString('it-IT');
  const typeLabel = { asporto: 'ASPORTO', consegna: 'CONSEGNA', al_tavolo: 'AL TAVOLO' }[order.order_type] || order.order_type;
  const schedLine = order.scheduled_for ? `<br>⏰ <strong>PER LE ${order.scheduled_for.substring(11, 16)}</strong>` : '';
  const itemsHtml = order.items.map(i => {
    let mHtml = '';
    if (i.modifiers && i.modifiers.length > 0) mHtml = '<div class="mods">' + i.modifiers.map(m => m.action === 'add' ? `+ EXTRA ${escapeHtml(m.ingredient_name)}` : m.action === 'remove' ? `- SENZA ${escapeHtml(m.ingredient_name)}` : '').join('<br>') + '</div>';
    const nHtml = i.notes ? ` <span class="note">(${escapeHtml(i.notes)})</span>` : '';
    return `<div class="item"><span class="qty">${i.quantity}×</span> ${escapeHtml(i.menu_item_name)}${i.size && i.size !== 'normale' ? ' <span style="color:#1976d2;font-weight:600;">(' + ({baby:'Baby',maxi:'Maxi',teglia:'Teglia'}[i.size] || i.size) + ')</span>' : ''}${nHtml}${mHtml}</div>`;
  }).join('');
  return `<h1>🍕 ORDINE #${order.id}</h1><div class="meta">${dateStr} · ore ${time}${schedLine}<br><strong>${typeLabel}</strong>${order.customer_name ? '<br>👤 ' + escapeHtml(order.customer_name) : ''}${order.delivery_address ? '<br>📍 ' + escapeHtml(order.delivery_address) : ''}</div><div class="items">${itemsHtml}</div>${order.notes ? '<div class="notes-box">⚠️ NOTE: ' + escapeHtml(order.notes) + '</div>' : ''}<div class="footer">— Comanda #${order.id} —</div>`;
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

function printTicketById(id) { const o = allOrders.find(x => x.id === id); if (o) printTickets([o], `Comanda #${o.id}`); }
function printAllNew() { const n = allOrders.filter(o => o.status === 'nuovo'); if (n.length === 0) { alert('Nessun ordine nuovo.'); return; } printTickets(n, `${n.length} comande nuove`); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initKitchen();

// ==== PREPARAZIONE CUCINA ====
let prepTasks = [];

async function loadPrepTasks() {
  const date = document.getElementById('prep-date').value || new Date().toISOString().slice(0, 10);
  try {
    const data = await API.get('/api/prep-tasks?date=' + date);
    prepTasks = data.tasks || [];
    renderPrepTasks();
    updatePrepBadge();
  } catch (err) {
    document.getElementById('prep-list').innerHTML = '<p style="color:#d32f2f;">❌ ' + escapeHtml(err.message) + '</p>';
  }
}

async function regeneratePrep() {
  const date = document.getElementById('prep-date').value || new Date().toISOString().slice(0, 10);
  try {
    const r = await API.post('/api/prep-tasks/generate', { date });
    showMessage('✅ ' + r.created + ' nuovi, ' + r.updated + ' aggiornati.', 'success');
    await loadPrepTasks();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function updatePrepBadge() {
  const urgenti = prepTasks.filter(t => t.priority === 'urgente' && t.status === 'da_fare').length;
  const badge = document.getElementById('prep-count');
  if (urgenti > 0) { badge.textContent = urgenti; badge.style.display = 'inline-block'; }
  else badge.style.display = 'none';
}

function renderPrepTasks() {
  const container = document.getElementById('prep-list');
  const progress = document.getElementById('prep-progress-bar');
  const summary = document.getElementById('prep-summary');
  const done = prepTasks.filter(t => t.status === 'fatto' || t.status === 'saltato').length;
  const total = prepTasks.length;
  summary.textContent = total > 0 ? done + ' / ' + total + ' completati' : '';
  if (total > 0) { progress.style.display = 'block'; progress.firstElementChild.style.width = Math.round(done / total * 100) + '%'; }
  else progress.style.display = 'none';
  if (total === 0) { container.innerHTML = '<p style="color:#666;">Nessun task per questa data. Clicca "Rigenera lista".</p>'; return; }
  const urgenti = prepTasks.filter(t => t.priority === 'urgente');
  const alte = prepTasks.filter(t => t.priority === 'alta');
  const normali = prepTasks.filter(t => t.priority === 'normale');
  function section(title, color, arr) {
    if (arr.length === 0) return '';
    return '<div class="prep-section-title" style="color:' + color + ';">' + title + ' (' + arr.length + ')</div>' + arr.map(renderPrepTask).join('');
  }
  container.innerHTML = section('🔴 Urgente', '#c62828', urgenti) + section('🟡 Alta priorità', '#f57c00', alte) + section('🟢 Normale', '#2e7d32', normali);
}

function renderPrepTask(t) {
  const isDone = t.status === 'fatto' || t.status === 'saltato';
  const stars = '★'.repeat(t.complexity) + '☆'.repeat(5 - t.complexity);
  const statusLabel = { da_fare: '', in_corso: 'IN CORSO', fatto: '✓ FATTO', saltato: 'SALTATO' }[t.status] || '';
  const statusBadge = statusLabel ? '<span style="background:#1976d2;color:white;padding:0.15rem 0.4rem;border-radius:4px;font-size:0.7rem;font-weight:700;margin-left:0.4rem;">' + statusLabel + '</span>' : '';
  let actions = '';
  if (t.status === 'da_fare') actions = '<button onclick="setPrepStatus(' + t.id + ', \'in_corso\')" style="background:#ff9800;padding:0.5rem 0.9rem;font-size:0.85rem;">Inizia</button><button onclick="setPrepStatus(' + t.id + ', \'fatto\')" style="background:#2e7d32;padding:0.5rem 0.9rem;font-size:0.85rem;">Fatto</button>';
  else if (t.status === 'in_corso') actions = '<button onclick="setPrepStatus(' + t.id + ', \'fatto\')" style="background:#2e7d32;padding:0.5rem 0.9rem;font-size:0.85rem;">Fatto</button><button onclick="setPrepStatus(' + t.id + ', \'da_fare\')" style="background:#999;padding:0.5rem 0.9rem;font-size:0.85rem;">Annulla</button>';
  else if (t.status === 'fatto') actions = '<button onclick="setPrepStatus(' + t.id + ', \'da_fare\')" style="background:#999;padding:0.5rem 0.9rem;font-size:0.85rem;">Riapri</button>';
  else if (t.status === 'saltato') actions = '<button onclick="setPrepStatus(' + t.id + ', \'da_fare\')" style="background:#999;padding:0.5rem 0.9rem;font-size:0.85rem;">Riprendi</button>';
  return '<div class="prep-task ' + t.priority + (isDone ? ' fatto' : '') + '"><div class="info"><div class="name">' + escapeHtml(t.ingredient_name) + statusBadge + '</div><div class="meta">⏱ ' + t.prep_time_min + 'min · Complessità ' + stars + ' · Stock: ' + Math.round(t.stock_quantity) + ' ' + t.unit + '</div></div><div class="qty">' + Math.round(t.quantity_to_prep) + ' ' + t.unit + '</div><div style="display:flex;gap:0.3rem;">' + actions + '</div></div>';
}

async function setPrepStatus(id, status) {
  try {
    await API.patch('/api/prep-tasks/' + id, { status });
    await loadPrepTasks();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

// ==== PUSH NOTIFICATIONS ====
async function togglePushNotifications() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    alert('Il browser non supporta le notifiche push. Usa Chrome/Edge/Firefox aggiornato.');
    return;
  }
  const perm = Notification.permission;
  if (perm === 'denied') {
    alert('Notifiche bloccate dal browser. Apri le impostazioni del sito e riabilita le notifiche.');
    return;
  }
  if (perm !== 'granted') {
    const p = await Notification.requestPermission();
    if (p !== 'granted') { alert('Permesso negato. La cucina non ricevera notifiche.'); return; }
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      await API.post('/api/push/unsubscribe', { endpoint: existing.endpoint });
      await existing.unsubscribe();
      showMessage('🔕 Notifiche disattivate.', 'success');
      updatePushBtn(false);
      return;
    }
    const keyResp = await API.get('/api/push/public-key');
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyResp.publicKey)
    });
    const json = sub.toJSON();
    await API.post('/api/push/subscribe', { subscription: json });
    showMessage('🔔 Notifiche attive su questo dispositivo.', 'success');
    updatePushBtn(true);
  } catch (err) {
    console.error('[push] subscribe err', err);
    alert('Errore attivazione: ' + err.message);
  }
}

function updatePushBtn(active) {
  const btn = document.getElementById('push-toggle-btn');
  if (!btn) return;
  btn.textContent = active ? '🔕 Disattiva notifiche' : '🔔 Attiva notifiche';
  btn.style.background = active ? 'rgba(46,125,50,0.4)' : 'rgba(255,255,255,0.2)';
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; ++i) arr[i] = raw.charCodeAt(i);
  return arr;
}

async function checkPushStatus() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    updatePushBtn(!!sub);
  } catch (e) {}
}

// All'avvio: verifica se gia iscritto
setTimeout(checkPushStatus, 1000);
