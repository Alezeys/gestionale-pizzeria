const API = {
  async _req(method, path, body) {
    const opts = { method, headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(path, opts);
    
    // GESTIONE SESSIONE SCADUTA / NON LOGGATO
    if (r.status === 401 && !path.includes('/api/login')) {
      window.location.href = '/login.html';
      throw new Error('Sessione scaduta');
    }

    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      throw new Error(err.error || `${method} ${path} → ${r.status}`);
    }
    return r.json();
  },
  get:   (p)    => API._req('GET', p),
  post:  (p, b) => API._req('POST', p, b),
  put:   (p, b) => API._req('PUT', p, b),
  patch: (p, b) => API._req('PATCH', p, b),
};

function applySettings(settings) {
  const root = document.documentElement;
  if (settings.colore_principale) root.style.setProperty('--colore-principale', settings.colore_principale);
  if (settings.colore_secondario) root.style.setProperty('--colore-secondario', settings.colore_secondario);
  if (settings.colore_testo)      root.style.setProperty('--colore-testo', settings.colore_testo);
  const nomeEl = document.getElementById('nome-pizzeria');
  if (nomeEl && settings.nome_pizzeria) nomeEl.textContent = settings.nome_pizzeria;
  const footerEl = document.getElementById('messaggio-footer');
  if (footerEl && settings.messaggio_pie_pagina) footerEl.textContent = settings.messaggio_pie_pagina;
  document.title = (settings.nome_pizzeria || 'Gestionale Pizzeria') + ' · Gestionale';
}

async function loadAndApplySettings() {
  try {
    const settings = await API.get('/api/settings');
    applySettings(settings);
    return settings;
  } catch (err) {
    console.error('Errore impostazioni:', err);
    return {};
  }
}

function formatPrice(cents, valuta = '€') {
  return (cents / 100).toFixed(2).replace('.', ',') + ' ' + valuta;
}