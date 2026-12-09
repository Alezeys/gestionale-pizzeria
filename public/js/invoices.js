let suppliers = [];
let ingredients = [];
let invoices = [];
let currentItems = [];
let settings = {};

async function initInvoicesPage() {
  settings = await loadAndApplySettings();
  document.getElementById('invoice-form').addEventListener('submit', saveInvoice);
  try {
    suppliers = await API.get('/api/suppliers');
    ingredients = await API.get('/api/ingredients');
  } catch (e) { console.error(e); }
  const supSel = document.getElementById('inv-supplier');
  supSel.innerHTML = '<option value="">Scegli...</option>' + suppliers.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  const filterSel = document.getElementById('filter-supplier');
  filterSel.innerHTML = '<option value="">Tutti i fornitori</option>' + suppliers.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  addRow();
  await loadInvoices();
}

async function loadInvoices() {
  try {
    const supId = document.getElementById('filter-supplier').value;
    const paid = document.getElementById('filter-paid').value;
    const month = document.getElementById('filter-month').value;
    let url = '/api/invoices?';
    if (supId) url += `supplier_id=${supId}&`;
    if (paid !== '') url += `paid=${paid}&`;
    if (month) url += `month=${month}&`;
    invoices = await API.get(url);
    renderInvoices();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderInvoices() {
  const c = document.getElementById('invoices-list');
  if (invoices.length === 0) { c.innerHTML = '<p style="color:#666;">Nessuna fattura trovata.</p>'; return; }
  const valuta = settings.valuta || '€';
  c.innerHTML = invoices.map(inv => {
    const badge = inv.is_paid ? '<span class="badge badge-paid">✓ Pagata</span>' : '<span class="badge badge-unpaid">Da pagare</span>';
    const pdfBtn = inv.pdf_path ? `<a href="/api/invoices/${inv.id}/pdf" target="_blank" style="background:#9c27b0; padding:0.4rem 0.7rem; font-size:0.85rem; color:white; border-radius:var(--raggio); text-decoration:none;">PDF</a>` : '';
    const payBtn = inv.is_paid ? `<button onclick="togglePaid(${inv.id}, false)" style="background:#ff9800; padding:0.4rem 0.7rem; font-size:0.85rem;">Segna da pagare</button>` : `<button onclick="markPaid(${inv.id})" style="background:#2e7d32; padding:0.4rem 0.7rem; font-size:0.85rem;">Segna pagata</button>`;
    return `<div class="invoice-row">
      <div class="info">
        <strong>${escapeHtml(inv.supplier_name)}</strong> · N. ${escapeHtml(inv.invoice_number)} ${badge}
        <br><small style="color:#666;">Data ${formatDate(inv.invoice_date)}${inv.due_date ? ' · Scadenza ' + formatDate(inv.due_date) : ''}</small>
      </div>
      <div style="text-align:right;">
        <div style="font-weight:700; font-size:1.05rem;">${formatPrice(inv.total_cents, valuta)}</div>
        <div style="font-size:0.75rem; color:#666;">Imp. ${formatPrice(inv.total_imponibile_cents, valuta)} + IVA ${formatPrice(inv.total_iva_cents, valuta)}</div>
      </div>
      <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
        ${pdfBtn}
        ${payBtn}
        <button onclick="editInvoice(${inv.id})" style="background:#1976d2; padding:0.4rem 0.7rem; font-size:0.85rem;">Mod</button>
        <button onclick="deleteInvoice(${inv.id}, '${escapeHtml(inv.invoice_number)}')" style="background:#d32f2f; padding:0.4rem 0.7rem; font-size:0.85rem;">Elimina</button>
      </div>
    </div>`;
  }).join('');
}

function openForm() {
  document.getElementById('form-section').style.display = 'block';
  document.getElementById('form-title').textContent = '➕ Nuova fattura';
  document.getElementById('inv-id').value = '';
  document.getElementById('inv-number').value = '';
  document.getElementById('inv-date').value = new Date().toISOString().slice(0,10);
  document.getElementById('inv-due').value = '';
  document.getElementById('inv-supplier').value = '';
  document.getElementById('inv-pdf').value = '';
  document.getElementById('inv-notes').value = '';
  currentItems = [];
  document.getElementById('rows-container').innerHTML = '';
  addRow();
  updateTotal();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeForm() {
  document.getElementById('form-section').style.display = 'none';
}

function addRow(item) {
  const idx = currentItems.length;
  currentItems.push(item || { ingredient_id: '', description: '', quantity: '', unit: 'kg', unit_price_cents: '', iva_percent: 22 });
  renderRows();
}

function renderRows() {
  const c = document.getElementById('rows-container');
  const ingOpts = '<option value="">— non legato —</option>' + ingredients.map(i => `<option value="${i.id}">${escapeHtml(i.name)}</option>`).join('');
  c.innerHTML = currentItems.map((it, idx) => `
    <div class="row-item">
      <select onchange="updateRow(${idx}, 'ingredient_id', this.value)">${ingOpts.replace('value="' + it.ingredient_id + '"', 'value="' + it.ingredient_id + '" selected')}</select>
      <input type="text" placeholder="Descrizione" value="${escapeHtml(it.description || '')}" onchange="updateRow(${idx}, 'description', this.value)">
      <input type="number" step="0.01" placeholder="Q.tà" value="${it.quantity || ''}" onchange="updateRow(${idx}, 'quantity', this.value)">
      <select onchange="updateRow(${idx}, 'unit', this.value)">
        <option value="kg" ${it.unit === 'kg' ? 'selected' : ''}>kg</option>
        <option value="g" ${it.unit === 'g' ? 'selected' : ''}>g</option>
        <option value="L" ${it.unit === 'L' ? 'selected' : ''}>L</option>
        <option value="ml" ${it.unit === 'ml' ? 'selected' : ''}>ml</option>
        <option value="pz" ${it.unit === 'pz' ? 'selected' : ''}>pz</option>
      </select>
      <input type="number" step="0.01" placeholder="€ unità" value="${it.unit_price_cents ? (it.unit_price_cents/100).toFixed(2) : ''}" onchange="updateRow(${idx}, 'price_euro', this.value)">
      <select onchange="updateRow(${idx}, 'iva_percent', this.value)">
        <option value="22" ${it.iva_percent == 22 ? 'selected' : ''}>22%</option>
        <option value="10" ${it.iva_percent == 10 ? 'selected' : ''}>10%</option>
        <option value="4" ${it.iva_percent == 4 ? 'selected' : ''}>4%</option>
        <option value="0" ${it.iva_percent == 0 ? 'selected' : ''}>esente</option>
      </select>
      <button type="button" onclick="removeRow(${idx})" style="background:#d32f2f; padding:0.4rem 0.6rem; font-size:0.8rem;">✕</button>
    </div>
  `).join('');
}

function updateRow(idx, field, value) {
  if (field === 'price_euro') { currentItems[idx].unit_price_cents = Math.round(parseFloat(value) * 100) || 0; }
  else if (field === 'quantity') { currentItems[idx].quantity = parseFloat(value) || 0; }
  else if (field === 'iva_percent') { currentItems[idx].iva_percent = parseInt(value, 10) || 0; }
  else if (field === 'ingredient_id') { currentItems[idx].ingredient_id = value ? parseInt(value, 10) : null; }
  else { currentItems[idx][field] = value; }
  updateTotal();
}

function removeRow(idx) {
  if (currentItems.length === 1) { alert('Almeno una riga.'); return; }
  currentItems.splice(idx, 1);
  renderRows();
  updateTotal();
}

function updateTotal() {
  let imponibile = 0, iva = 0;
  for (const it of currentItems) {
    const imp = (it.quantity || 0) * (it.unit_price_cents || 0);
    imponibile += imp;
    iva += Math.round(imp * (it.iva_percent || 0) / 100);
  }
  document.getElementById('inv-total').textContent = formatPrice(Math.round(imponibile) + iva, settings.valuta || '€');
}

async function saveInvoice(e) {
  e.preventDefault();
  const id = document.getElementById('inv-id').value;
  const supplier_id = parseInt(document.getElementById('inv-supplier').value, 10);
  if (!supplier_id) return showMessage('❌ Scegli il fornitore.', 'error');
  const invoice_number = document.getElementById('inv-number').value.trim();
  const invoice_date = document.getElementById('inv-date').value;
  const due_date = document.getElementById('inv-due').value || null;
  const notes = document.getElementById('inv-notes').value.trim() || null;
  const items = currentItems.map(it => ({
    ingredient_id: it.ingredient_id || null,
    description: it.description || null,
    quantity: it.quantity || 0,
    unit: it.unit || 'kg',
    unit_price_cents: it.unit_price_cents || 0,
    iva_percent: it.iva_percent || 0
  })).filter(it => (it.quantity > 0 && it.unit_price_cents > 0) || it.ingredient_id);
  if (items.length === 0) return showMessage('❌ Almeno una riga con quantità e prezzo.', 'error');
  const payload = { supplier_id, invoice_number, invoice_date, due_date, items, notes };
  const fd = new FormData();
  fd.append('data', JSON.stringify(payload));
  const pdfFile = document.getElementById('inv-pdf').files[0];
  if (pdfFile) fd.append('pdf', pdfFile);
  try {
    const endpoint = id ? `/api/invoices/${id}` : '/api/invoices';
    const method = id ? 'PUT' : 'POST';
    const res = await fetch(endpoint, { method, body: fd, credentials: 'same-origin' });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Errore');
    showMessage(id ? '✅ Modificata.' : '✅ Creata.', 'success');
    closeForm();
    await loadInvoices();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function editInvoice(id) {
  try {
    const inv = await API.get(`/api/invoices/${id}`);
    document.getElementById('form-section').style.display = 'block';
    document.getElementById('form-title').textContent = '✏️ Modifica fattura';
    document.getElementById('inv-id').value = inv.id;
    document.getElementById('inv-supplier').value = inv.supplier_id;
    document.getElementById('inv-number').value = inv.invoice_number;
    document.getElementById('inv-date').value = inv.invoice_date;
    document.getElementById('inv-due').value = inv.due_date || '';
    document.getElementById('inv-notes').value = inv.notes || '';
    document.getElementById('inv-pdf').value = '';
    currentItems = inv.items.map(it => ({ ingredient_id: it.ingredient_id, description: it.description || '', quantity: it.quantity, unit: it.unit || 'kg', unit_price_cents: it.unit_price_cents, iva_percent: it.iva_percent }));
    renderRows();
    updateTotal();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function deleteInvoice(id, number) {
  if (!confirm(`Eliminare fattura N. ${number}? Le quantità verranno scaricate dal magazzino.`)) return;
  try { await API._req('DELETE', `/api/invoices/${id}`); showMessage('🗑️ Eliminata.', 'success'); await loadInvoices(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function markPaid(id) {
  const method = prompt('Metodo pagamento (contanti/bonifico/assegno/carta):', 'bonifico');
  if (!method) return;
  try { await API.patch(`/api/invoices/${id}/paid`, { is_paid: true, paid_method: method }); await loadInvoices(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function togglePaid(id, paid) {
  try { await API.patch(`/api/invoices/${id}/paid`, { is_paid: paid }); await loadInvoices(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function formatDate(d) { if (!d) return ''; const [y,m,dd] = d.split('-'); return `${dd}/${m}/${y}`; }
function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 5000); }
function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initInvoicesPage();
