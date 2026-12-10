async function initHome() {
  await loadAndApplySettings();
  try {
    const me = await API.get('/api/me');
    if (!me.authenticated) { window.location.href = '/login.html'; return; }
    const roleLabel = { admin: 'Titolare', cassa: 'Cassa', cucina: 'Cucina', fattorino: 'Fattorino' }[me.user.role] || me.user.role;
    document.getElementById('user-info').textContent = `👤 ${me.user.name} (${roleLabel})`;
    if (me.user.role === 'cucina') { window.location.href = '/kitchen.html'; return; }
    if (me.user.role === 'fattorino') { window.location.href = '/driver.html'; return; }
    renderCards(me.user.role);
    // Banner sicurezza se password di default
    if (me.user.username === 'admin') {
      const banner = document.createElement('div');
      banner.style.cssText = 'background:#fff3e0; border-left:4px solid #ff9800; padding:1rem; margin-bottom:1rem; border-radius:8px; font-size:0.95rem;';
      banner.innerHTML = '⚠️ <strong>Sicurezza:</strong> stai usando l\'utente <code>admin</code> con password di default. <a href="/users.html" style="color:#e65100; font-weight:700;">Cambiala subito</a> prima di esporre il server a Internet.';
      document.querySelector('main').prepend(banner);
    }
  } catch (err) { console.error(err); }
}

function renderCards(role) {
  const container = document.getElementById('home-cards');
  let html = '';
  if (role === 'admin' || role === 'cassa') {
    html += `<a href="/new-order.html" class="card"><span class="card-icon">📝</span><h2>Nuovo ordine</h2><p>Inserisci un ordine</p></a>`;
    html += `<a href="/cassa.html" class="card"><span class="card-icon">💰</span><h2>Cassa</h2><p>Incassa e chiudi turno</p></a>`;
    html += `<a href="/comande.html" class="card"><span class="card-icon">🖨️</span><h2>Stazione Comande</h2><p>Stampa le comande</p></a>`;
    html += `<a href="/orders.html" class="card"><span class="card-icon">📋</span><h2>Ordini</h2><p>Storico e fattorini</p></a>`;
  }
  html += `<a href="/kitchen.html" class="card"><span class="card-icon">🍳</span><h2>Cucina</h2><p>Ordini da preparare</p></a>`;
  if (role === 'admin' || role === 'cassa') {
    html += `<a href="/customers.html" class="card"><span class="card-icon">👥</span><h2>Clienti</h2><p>Fidelizzazione</p></a>`;
  }
  if (role === 'admin') {
    html += `<a href="/drivers.html" class="card"><span class="card-icon">🛵</span><h2>Fattorini</h2><p>Gestisci il team consegne</p></a>`;
    html += `<a href="/menu.html" class="card"><span class="card-icon">🍕</span><h2>Menù</h2><p>Piatti e prezzi</p></a>`;
    html += `<a href="/warehouse.html" class="card"><span class="card-icon">📦</span><h2>Magazzino</h2><p>Ingredienti e scorte</p></a>`;
    html += `<a href="/report.html" class="card"><span class="card-icon">📊</span><h2>Report</h2><p>Incassi e margini</p></a>`;
    html += `<a href="/zones.html" class="card"><span class="card-icon">🗺️</span><h2>Zone</h2><p>Raggruppa clienti per zona</p></a>`;
    html += `<a href="/suppliers.html" class="card"><span class="card-icon">🏭</span><h2>Fornitori</h2><p>Fornitori e fatture</p></a>`;
    html += `<a href="/users.html" class="card"><span class="card-icon">🔐</span><h2>Utenti</h2><p>Gestisci accessi</p></a>`;
    html += `<a href="/settings.html" class="card"><span class="card-icon">⚙️</span><h2>Impostazioni</h2><p>Colori e preferenze</p></a>`;
  }
  container.innerHTML = html;
}

async function logout() {
  try { await API.post('/api/logout'); window.location.href = '/login.html'; } catch (err) { console.error(err); }
}

initHome();
