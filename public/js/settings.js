// Logica della pagina impostazioni.

const TOGGLE_KEYS = ['consegne_attive', 'asporto_attivo', 'al_tavolo_attivo'];

async function initSettingsPage() {
  const settings = await loadAndApplySettings();
  renderForm(settings);

  document.getElementById('settings-form').addEventListener('submit', handleSave);
}

function renderForm(settings) {
  for (const [key, value] of Object.entries(settings)) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (TOGGLE_KEYS.includes(key)) el.checked = value === '1';
    else                            el.value = value || '';
  }
}

async function handleSave(e) {
  e.preventDefault();
  const form = e.target;
  const data = {};

  for (const el of form.elements) {
    if (!el.name) continue;
    data[el.name] = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value;
  }

  try {
    await API.put('/api/settings', data);
    showMessage('✅ Impostazioni salvate!', 'success');
    applySettings(data); // applica subito i nuovi colori/nome senza ricaricare
  } catch (err) {
    showMessage('❌ ' + err.message, 'error');
  }
}

function showMessage(text, type) {
  const box = document.getElementById('message-box');
  box.innerHTML = `<div class="message ${type}">${text}</div>`;
  setTimeout(() => { box.innerHTML = ''; }, 4000);
}

initSettingsPage();
document.getElementById('password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const oldPw = document.getElementById('pw-old').value;
  const newPw = document.getElementById('pw-new').value;
  const confPw = document.getElementById('pw-confirm').value;
  if (newPw !== confPw) { showMessage('❌ Le password non coincidono.', 'error'); return; }
  if (newPw.length < 8) { showMessage('❌ La password deve avere almeno 8 caratteri.', 'error'); return; }
  try {
    await API.patch('/api/me/password', { old_password: oldPw, new_password: newPw });
    showMessage('✅ Password aggiornata!', 'success');
    document.getElementById('password-form').reset();
  } catch (err) {
    showMessage('❌ ' + err.message, 'error');
  }
});
