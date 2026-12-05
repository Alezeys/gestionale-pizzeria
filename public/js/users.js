async function initUsers() {
  await loadAndApplySettings();
  await loadDrivers();
  await loadUsers();
  document.getElementById('user-form').addEventListener('submit', handleCreateUser);
  document.getElementById('u-role').addEventListener('change', (e) => {
    document.getElementById('driver-select-group').style.display = e.target.value === 'fattorino' ? 'block' : 'none';
  });
}

async function loadDrivers() {
  try {
    const drivers = await API.get('/api/drivers');
    const sel = document.getElementById('u-driver');
    sel.innerHTML = '<option value="">Scegli...</option>' + drivers.map(d => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('');
  } catch (err) { console.error(err); }
}

async function loadUsers() {
  try {
    const users = await API.get('/api/users');
    const container = document.getElementById('users-list');
    const roleLabels = { admin: 'Titolare', cassa: 'Cassa', cucina: 'Cucina', fattorino: 'Fattorino' };
    if (users.length === 0) { container.innerHTML = '<p style="color:#666;">Nessun utente trovato.</p>'; return; }
    container.innerHTML = users.map(u => `
      <div class="user-row">
        <div>
          <strong>${escapeHtml(u.name)}</strong> <span style="color:#666; font-size:0.85rem;">(@${escapeHtml(u.username)})</span><br>
          <span class="role-badge role-${u.role}">${roleLabels[u.role] || u.role}</span>
          ${u.driver_name ? `<span style="font-size:0.85rem; color:#666;"> → ${escapeHtml(u.driver_name)}</span>` : ''}
        </div>
        <div>
          <button onclick="deleteUser(${u.id}, '${escapeHtml(u.name)}')" style="background:#d32f2f; padding:0.4rem 0.8rem; font-size:0.85rem;">Elimina</button>
        </div>
      </div>
    `).join('');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function handleCreateUser(e) {
  e.preventDefault();
  const payload = {
    name: document.getElementById('u-name').value.trim(),
    username: document.getElementById('u-username').value.trim(),
    password: document.getElementById('u-password').value,
    role: document.getElementById('u-role').value,
    driver_id: document.getElementById('u-driver').value || null
  };
  try {
    await API.post('/api/users', payload);
    showMessage('✅ Utente creato con successo!', 'success');
    document.getElementById('user-form').reset();
    document.getElementById('driver-select-group').style.display = 'none';
    await loadUsers();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function deleteUser(id, name) {
  if (!confirm(`Eliminare l'utente "${name}"?`)) return;
  try { await API._req('DELETE', `/api/users/${id}`); showMessage('🗑️ Utente eliminato.', 'success'); await loadUsers(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 4000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initUsers();
