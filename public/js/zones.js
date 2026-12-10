let allZones = [];

async function initZonesPage() {
  await loadAndApplySettings();
  document.getElementById('zone-form').addEventListener('submit', saveZone);
  await loadZones();
}

async function loadZones() {
  try { allZones = await API.get('/api/zones'); renderZones(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderZones() {
  const c = document.getElementById('zones-list');
  if (allZones.length === 0) { c.innerHTML = '<p style="color:#666;">Nessuna zona. Creane una con il bottone sopra.</p>'; return; }
  c.innerHTML = allZones.map(z => {
    const note = z.notes ? '<br><small style="color:#666;">' + escapeHtml(z.notes) + '</small>' : '';
    return '<div class="zone-row"><div style="flex:1;min-width:180px;"><span class="zone-color" style="background:' + escapeHtml(z.color) + ';"></span><strong>' + escapeHtml(z.name) + '</strong>' + note + '<br><small style="color:#666;">' + z.customer_count + ' clienti · ' + z.order_count_30d + ' ordini (30gg)</small></div><div style="display:flex;gap:0.3rem;"><button onclick="editZone(' + z.id + ')" style="background:#1976d2;padding:0.4rem 0.7rem;font-size:0.85rem;">Modifica</button><button onclick="deleteZone(' + z.id + ', \'' + escapeHtml(z.name) + '\')" style="background:#d32f2f;padding:0.4rem 0.7rem;font-size:0.85rem;">Elimina</button></div></div>';
  }).join('');
}

function openForm() { document.getElementById('form-section').style.display = 'block'; document.getElementById('form-title').textContent = '➕ Nuova zona'; resetForm(); document.getElementById('z-name').focus(); }
function closeForm() { document.getElementById('form-section').style.display = 'none'; resetForm(); }
function resetForm() { document.getElementById('zone-id').value = ''; document.getElementById('z-name').value = ''; document.getElementById('z-color').value = '#1976d2'; document.getElementById('z-notes').value = ''; }

async function saveZone(e) {
  e.preventDefault();
  const id = document.getElementById('zone-id').value;
  const payload = { name: document.getElementById('z-name').value.trim(), color: document.getElementById('z-color').value, notes: document.getElementById('z-notes').value.trim() || null };
  try {
    if (id) { await API.put('/api/zones/' + id, payload); showMessage('✅ Modificata.', 'success'); }
    else { await API.post('/api/zones', payload); showMessage('✅ Aggiunta.', 'success'); }
    closeForm(); await loadZones();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function editZone(id) {
  const z = allZones.find(x => x.id === id); if (!z) return;
  document.getElementById('zone-id').value = z.id;
  document.getElementById('z-name').value = z.name;
  document.getElementById('z-color').value = z.color;
  document.getElementById('z-notes').value = z.notes || '';
  document.getElementById('form-title').textContent = '✏️ Modifica zona';
  document.getElementById('form-section').style.display = 'block';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function deleteZone(id, name) {
  if (!confirm('Eliminare la zona "' + name + '"?')) return;
  try { await API._req('DELETE', '/api/zones/' + id); showMessage('🗑️ Eliminata.', 'success'); await loadZones(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = '<div class="message ' + type + '">' + text + '</div>'; setTimeout(function() { box.innerHTML = ''; }, 4000); }
function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }

initZonesPage();
