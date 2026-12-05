let drivers = [];

async function initDrivers() {
  await loadAndApplySettings();
  await loadDrivers();
  document.getElementById('driver-form').addEventListener('submit', handleSave);
}

async function loadDrivers() {
  try {
    drivers = await API.get('/api/drivers');
    renderDrivers();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderDrivers() {
  const container = document.getElementById('drivers-list');
  if (drivers.length === 0) {
    container.innerHTML = '<p style="color:#666;">Nessun fattorino registrato. Aggiungine uno qui sopra!</p>';
    return;
  }
  container.innerHTML = drivers.map(d => `
    <div class="driver-row ${d.is_active ? '' : 'inactive'}">
      <div>
        <strong>${escapeHtml(d.name)}</strong>
        <span class="status-badge ${d.is_active ? 'status-active' : 'status-inactive'}">${d.is_active ? 'Attivo' : 'Disattivato'}</span><br>
        <span style="color:#666; font-size:0.9rem;">${d.phone ? '📞 ' + escapeHtml(d.phone) : 'Nessun telefono'}</span>
      </div>
      <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
        <button onclick="toggleActive(${d.id}, ${d.is_active})" style="background:${d.is_active ? '#ff9800' : '#2e7d32'}; padding:0.4rem 0.8rem; font-size:0.85rem;">
          ${d.is_active ? 'Disattiva' : 'Riattiva'}
        </button>
        <button onclick="editDriver(${d.id})" style="background:#1976d2; padding:0.4rem 0.8rem; font-size:0.85rem;">Modifica</button>
        <button onclick="deleteDriver(${d.id})" style="background:#d32f2f; padding:0.4rem 0.8rem; font-size:0.85rem;">Elimina</button>
      </div>
    </div>
  `).join('');
}

async function handleSave(e) {
  e.preventDefault();
  const id = document.getElementById('d-id').value;
  const name = document.getElementById('d-name').value.trim();
  const phone = document.getElementById('d-phone').value.trim();
  if (!name) { showMessage('❌ Il nome è obbligatorio.', 'error'); return; }
  try {
    if (id) { await API.put(`/api/drivers/${id}`, { name, phone }); showMessage('✅ Fattorino modificato.', 'success'); }
    else { await API.post('/api/drivers', { name, phone }); showMessage('✅ Fattorino aggiunto.', 'success'); }
    resetForm();
    await loadDrivers();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function editDriver(id) {
  const d = drivers.find(x => x.id === id);
  if (!d) return;
  document.getElementById('d-id').value = d.id;
  document.getElementById('d-name').value = d.name;
  document.getElementById('d-phone').value = d.phone || '';
  document.getElementById('form-title').textContent = '✏️ Modifica fattorino';
  document.getElementById('d-submit').textContent = 'Salva Modifiche';
  document.getElementById('d-cancel').style.display = 'inline-block';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetForm() {
  document.getElementById('driver-form').reset();
  document.getElementById('d-id').value = '';
  document.getElementById('form-title').textContent = '➕ Aggiungi un fattorino';
  document.getElementById('d-submit').textContent = 'Aggiungi Fattorino';
  document.getElementById('d-cancel').style.display = 'none';
}

async function toggleActive(id, current) {
  try {
    await API.patch(`/api/drivers/${id}/active`, { is_active: !current });
    await loadDrivers();
    showMessage(current ? '🔕 Fattorino disattivato.' : '🔔 Fattorino riattivato.', 'success');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function deleteDriver(id) {
  if (!confirm('Eliminare questo fattorino? Se ha già consegnato ordini, non sarà possibile: in quel caso disattivalo.')) return;
  try {
    await API._req('DELETE', `/api/drivers/${id}`);
    await loadDrivers();
    showMessage('🗑️ Fattorino eliminato.', 'success');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 4000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initDrivers();
