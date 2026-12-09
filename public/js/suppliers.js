let allSuppliers = [];
let settings = {};

async function initSuppliersPage() {
  settings = await loadAndApplySettings();
  document.getElementById('supplier-form').addEventListener('submit', saveSupplier);
  await loadSuppliers();
}

async function loadSuppliers() {
  try {
    allSuppliers = await API.get('/api/suppliers');
    renderSuppliers();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderSuppliers() {
  const c = document.getElementById('suppliers-list');
  if (allSuppliers.length === 0) { c.innerHTML = '<p style="color:#666;">Nessun fornitore. Aggiungine uno con il bottone sopra.</p>'; return; }
  c.innerHTML = allSuppliers.map(s => {
    const unpaidBadge = s.unpaid_count > 0 ? `<span class="badge-count badge-warn">${s.unpaid_count} da pagare</span>` : '';
    const paidBadge = s.invoice_count > 0 && s.unpaid_count === 0 ? `<span class="badge-count badge-ok">tutto pagato</span>` : '';
    return `<div class="supplier-row">
      <div class="info">
        <strong>${escapeHtml(s.name)}</strong>
        ${s.vat_number ? '<br><small style="color:#666;">P.IVA ' + escapeHtml(s.vat_number) + '</small>' : ''}
        ${s.phone || s.email ? '<br><small style="color:#666;">' + escapeHtml(s.phone || '') + (s.phone && s.email ? ' · ' : '') + escapeHtml(s.email || '') + '</small>' : ''}
        <br>${unpaidBadge}${paidBadge}
      </div>
      <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
        <button onclick="editSupplier(${s.id})" style="background:#1976d2; padding:0.4rem 0.7rem; font-size:0.85rem;">Modifica</button>
        <button onclick="deleteSupplier(${s.id}, '${escapeHtml(s.name)}')" style="background:#d32f2f; padding:0.4rem 0.7rem; font-size:0.85rem;">Elimina</button>
      </div>
    </div>`;
  }).join('');
}

function openForm() {
  document.getElementById('form-section').style.display = 'block';
  document.getElementById('form-title').textContent = '➕ Nuovo fornitore';
  resetFormFields();
  document.getElementById('sup-name').focus();
}

function closeForm() {
  document.getElementById('form-section').style.display = 'none';
  resetFormFields();
}

function resetFormFields() {
  document.getElementById('sup-id').value = '';
  document.getElementById('sup-name').value = '';
  document.getElementById('sup-vat').value = '';
  document.getElementById('sup-taxcode').value = '';
  document.getElementById('sup-address').value = '';
  document.getElementById('sup-phone').value = '';
  document.getElementById('sup-email').value = '';
  document.getElementById('sup-notes').value = '';
}

async function saveSupplier(e) {
  e.preventDefault();
  const id = document.getElementById('sup-id').value;
  const payload = {
    name: document.getElementById('sup-name').value.trim(),
    vat_number: document.getElementById('sup-vat').value.trim() || null,
    tax_code: document.getElementById('sup-taxcode').value.trim() || null,
    address: document.getElementById('sup-address').value.trim() || null,
    phone: document.getElementById('sup-phone').value.trim() || null,
    email: document.getElementById('sup-email').value.trim() || null,
    notes: document.getElementById('sup-notes').value.trim() || null
  };
  try {
    if (id) { await API.put(`/api/suppliers/${id}`, payload); showMessage('✅ Modificato.', 'success'); }
    else { await API.post('/api/suppliers', payload); showMessage('✅ Aggiunto.', 'success'); }
    closeForm();
    await loadSuppliers();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function editSupplier(id) {
  const s = allSuppliers.find(x => x.id === id);
  if (!s) return;
  document.getElementById('sup-id').value = s.id;
  document.getElementById('sup-name').value = s.name;
  document.getElementById('sup-vat').value = s.vat_number || '';
  document.getElementById('sup-taxcode').value = s.tax_code || '';
  document.getElementById('sup-address').value = s.address || '';
  document.getElementById('sup-phone').value = s.phone || '';
  document.getElementById('sup-email').value = s.email || '';
  document.getElementById('sup-notes').value = s.notes || '';
  document.getElementById('form-title').textContent = '✏️ Modifica fornitore';
  document.getElementById('form-section').style.display = 'block';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function deleteSupplier(id, name) {
  if (!confirm(`Eliminare il fornitore "${name}"?`)) return;
  try {
    await API._req('DELETE', `/api/suppliers/${id}`);
    showMessage('🗑️ Eliminato.', 'success');
    await loadSuppliers();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) {
  const box = document.getElementById('message-box');
  box.innerHTML = `<div class="message ${type}">${text}</div>`;
  setTimeout(() => { box.innerHTML = ''; }, 4000);
}
function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initSuppliersPage();
