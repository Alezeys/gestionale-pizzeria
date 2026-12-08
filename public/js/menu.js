let currentSettings = {};

const ALLERGEN_LABELS = { glutine: 'Glutine', latte: 'Latte', uova: 'Uova', pesce: 'Pesce', arachidi: 'Arachidi', soia: 'Soia', frutta_guscio: 'Frutta a guscio', sedano: 'Sedano', senape: 'Senape', sesamo: 'Sesamo', solfiti: 'Solfiti', lupini: 'Lupini', molluschi: 'Molluschi', crostacei: 'Crostacei' };
function allergensHtml(str, style) {
  if (!str || !str.trim()) return '';
  const items = str.split(';').map(s => s.trim()).filter(Boolean);
  if (items.length === 0) return '';
  const labels = items.map(a => ALLERGEN_LABELS[a] || a).join(', ');
  return `<div style="font-size:0.75rem;color:#d32f2f;${style||''}">⚠️ Allergeni: ${labels}</div>`;
}
let allItems = [];
let allIngredients = [];
let allCategories = [];

async function initMenuPage() {
  currentSettings = await loadAndApplySettings();
  await Promise.all([loadCategories(), loadIngredients(), loadMenu()]);
  document.getElementById('item-form').addEventListener('submit', handleSave);
  document.getElementById('cancel-btn').addEventListener('click', resetForm);
}

async function loadCategories() { try { allCategories = await API.get('/api/categories'); renderCategorySelect(); } catch(e){} }
function renderCategorySelect() {
  const sel = document.getElementById('category'); const cur = sel.value;
  sel.innerHTML = '<option value="">Scegli categoria...</option>' + allCategories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  if (cur && allCategories.some(c => String(c.id) === cur)) sel.value = cur;
}

async function loadIngredients() { try { allIngredients = await API.get('/api/ingredients'); } catch(e){} }
async function loadMenu() {
  try { allItems = await API.get('/api/menu'); renderMenu(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderMenu() {
  const container = document.getElementById('menu-list');
  if (allItems.length === 0) { container.innerHTML = '<p style="text-align:center; color:#666;">Nessun piatto.</p>'; return; }
  const byCategory = {};
  for (const it of allItems) { const catName = it.category_name || 'Senza Categoria'; (byCategory[catName] = byCategory[catName] || []).push(it); }
  let html = '';
  for (const [cat, items] of Object.entries(byCategory)) {
    html += `<div class="section"><h2>${escapeHtml(cat)}</h2>`;
    for (const it of items) {
      const sizesArr = it.sizes || [];
      const labels = { baby: 'Baby', normale: 'Normale', maxi: 'Maxi', teglia: 'Teglia' };
      const prezzo = sizesArr.length > 0
        ? sizesArr.map(s => `<div style="font-size:0.8rem; white-space:nowrap;"><span style="color:#666;">${labels[s.size] || s.size}:</span> ${formatPrice(s.price_cents, currentSettings.valuta || '€')}</div>`).join('')
        : formatPrice(it.price_cents, currentSettings.valuta || '€');
      const esaurito = !it.is_available;
      html += `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:0.7rem 0; border-bottom:1px solid var(--colore-bordo); gap:0.5rem; flex-wrap:wrap;">
          <div style="flex:1; min-width:180px;">
            <strong>${escapeHtml(it.name)}</strong>
            ${esaurito ? '<span style="background:#ffebee; color:#d32f2f; padding:0.1rem 0.4rem; border-radius:4px; font-size:0.75rem; margin-left:0.4rem;">ESAURITO</span>' : ''}
            <div style="color:#666; font-size:0.88rem;">${escapeHtml(it.description || '')}</div>
            ${allergensHtml(it.allergens)}
          </div>
          <div style="font-weight:600;">${prezzo}</div>
          <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
            <button onclick="openRecipe(${it.id})" style="background:#9c27b0; padding:0.4rem 0.7rem; font-size:0.85rem;">Ricetta</button>
            <button onclick="toggleAvailability(${it.id}, ${it.is_available})" style="background:${esaurito ? '#2e7d32' : '#ff9800'}; padding:0.4rem 0.7rem; font-size:0.85rem;">${esaurito ? 'Riattiva' : 'Esaurito'}</button>
            <button onclick="editItem(${it.id})" style="background:#1976d2; padding:0.4rem 0.7rem; font-size:0.85rem;">Modifica</button>
            <button onclick="deleteItem(${it.id})" style="background:#d32f2f; padding:0.4rem 0.7rem; font-size:0.85rem;">Elimina</button>
          </div>
        </div>`;
    }
    html += '</div>';
  }
  container.innerHTML = html;
}

async function handleSave(e) {
  e.preventDefault();
  const id = document.getElementById('item-id').value;
  const parseEuro = (elId) => { const v = document.getElementById(elId).value.trim(); if (!v) return null; const n = parseFloat(v.replace(',', '.')); return isNaN(n) ? null : Math.round(n * 100); };
  const pNormale = parseEuro('price-normale');
  if (pNormale === null) return showMessage('❌ Prezzo normale non valido.', 'error');
  const pBaby = parseEuro('price-baby');
  const pMaxi = parseEuro('price-maxi');
  const pTeglia = parseEuro('price-teglia');
  const payload = { name: document.getElementById('name').value.trim(), description: document.getElementById('description').value.trim(), price_cents: pNormale, category_id: parseInt(document.getElementById('category').value, 10) || null };
  try {
    let itemId;
    if (id) { await API.put(`/api/menu/${id}`, payload); itemId = parseInt(id, 10); showMessage('✅ Modificato.', 'success'); }
    else { const created = await API.post('/api/menu', payload); itemId = created.id; showMessage('✅ Aggiunto.', 'success'); }
    const sizes = { normale: pNormale };
    if (pBaby !== null) sizes.baby = pBaby;
    if (pMaxi !== null) sizes.maxi = pMaxi;
    if (pTeglia !== null) sizes.teglia = pTeglia;
    await API.put(`/api/menu/${itemId}/sizes`, { sizes });
    resetForm(); await loadMenu();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function editItem(id) {
  const it = allItems.find(x => x.id === id); if (!it) return;
  const sizePrice = (s) => { const z = (it.sizes || []).find(x => x.size === s); return z ? (z.price_cents / 100).toFixed(2).replace('.', ',') : ''; };
  document.getElementById('item-id').value = it.id; document.getElementById('name').value = it.name; document.getElementById('description').value = it.description || ''; document.getElementById('category').value = it.category_id || '';
  document.getElementById('price-normale').value = sizePrice('normale') || (it.price_cents / 100).toFixed(2).replace('.', ',');
  document.getElementById('price-baby').value = sizePrice('baby');
  document.getElementById('price-maxi').value = sizePrice('maxi');
  document.getElementById('price-teglia').value = sizePrice('teglia');
  document.getElementById('form-title').textContent = '✏️ Modifica piatto'; document.getElementById('submit-btn').textContent = 'Salva'; document.getElementById('cancel-btn').style.display = 'inline-block'; window.scrollTo({ top: 0, behavior: 'smooth' });
}
function resetForm() { document.getElementById('item-form').reset(); document.getElementById('item-id').value = ''; document.getElementById('form-title').textContent = '➕ Aggiungi un piatto'; document.getElementById('submit-btn').textContent = 'Aggiungi piatto'; document.getElementById('cancel-btn').style.display = 'none'; }
async function toggleAvailability(id, cur) { await API.patch(`/api/menu/${id}/availability`, { is_available: !cur }); await loadMenu(); }
async function deleteItem(id) { if (!confirm('Eliminare questo piatto?')) return; try { await API._req('DELETE', `/api/menu/${id}`); await loadMenu(); } catch (err) { showMessage('❌ ' + err.message, 'error'); } }

// ------------------------------------------------------------
// RICETTE (CON UNITÀ DI MISURA)
// ------------------------------------------------------------
let currentRecipeItem = null; let currentRecipeData = [];

async function openRecipe(menuItemId) {
  const item = allItems.find(x => x.id === menuItemId); if (!item) return;
  currentRecipeItem = item;
  document.getElementById('recipe-title').textContent = `Ricetta: ${item.name}`;
  document.getElementById('recipe-modal').style.display = 'flex';
  try { currentRecipeData = await API.get(`/api/menu/${menuItemId}/recipe`); renderRecipe(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderRecipe() {
  const container = document.getElementById('recipe-body');
  let totalCostCents = 0;
  const rows = currentRecipeData.map(r => {
    const itemCost = Math.round((r.quantity / 1000) * r.cost_per_unit_cents);
    totalCostCents += itemCost;
    return `<div style="display:flex; justify-content:space-between; padding:0.5rem 0; border-bottom:1px solid #eee;">
        <span><strong>${escapeHtml(r.name)}</strong>: ${r.quantity} ${r.unit}</span>
        <span>${formatPrice(itemCost, currentSettings.valuta || '€')} <button onclick="removeIngredientFromRecipe(${r.ingredient_id})" style="background:#d32f2f; padding:0.2rem 0.5rem; font-size:0.7rem; margin-left:0.5rem;">X</button></span>
      </div>`;
  }).join('');

  const salePrice = currentRecipeItem.price_cents; const margin = salePrice - totalCostCents;
  
  // Genera le opzioni per la select (mostrando il nome e l'unità)
  const options = allIngredients.map(i => `<option value="${i.id}" data-unit="${i.unit}">${escapeHtml(i.name)} (${(i.cost_per_unit_cents/100).toFixed(2)}€/${i.unit === 'g' ? 'kg' : i.unit === 'ml' ? 'litro' : 'pz'})</option>`).join('');

  container.innerHTML = `
    ${rows || '<p style="color:#666;">Nessun ingrediente in questa ricetta.</p>'}
    <div style="margin-top:1rem; background:#fafafa; padding:1rem; border-radius:8px;">
      <div style="display:flex; justify-content:space-between; margin-bottom:0.5rem;"><strong>Costo Ingredienti:</strong> <span style="color:#d32f2f;">${formatPrice(totalCostCents, currentSettings.valuta || '€')}</span></div>
      <div style="display:flex; justify-content:space-between; margin-bottom:0.5rem;"><strong>Prezzo di Vendita:</strong> <span style="color:#1976d2;">${formatPrice(salePrice, currentSettings.valuta || '€')}</span></div>
      <div style="display:flex; justify-content:space-between; border-top:2px solid #ddd; padding-top:0.5rem; font-size:1.1rem;"><strong>Margine Lordo:</strong> <strong style="color:${margin >= 0 ? '#2e7d32' : '#d32f2f'};">${formatPrice(margin, currentSettings.valuta || '€')} (${salePrice > 0 ? Math.round((margin / salePrice) * 100) : 0}%)</strong></div>
    </div>
    <div style="margin-top:1.5rem;">
      <label style="font-weight:600; font-size:0.9rem;">Aggiungi ingrediente:</label>
      <div style="display:flex; gap:0.5rem; margin-top:0.3rem;">
        <select id="new-ing-select" style="flex:2; padding:0.5rem; border:1px solid #ccc; border-radius:4px;" onchange="updateUnitLabel()">
          <option value="">Scegli...</option>${options}
        </select>
        <input type="number" id="new-ing-qty" placeholder="Qtà" style="flex:1; padding:0.5rem; border:1px solid #ccc; border-radius:4px; width:60px;">
        <span id="unit-label" style="display:flex; align-items:center; font-weight:700; color:var(--colore-principale);">-</span>
        <button type="button" onclick="addIngredientToRecipe()" style="background:#2e7d32; padding:0.5rem 1rem;">Aggiungi</button>
      </div>
    </div>
    <button type="button" onclick="saveRecipe()" style="width:100%; margin-top:1rem; background:var(--colore-principale);">💾 Salva Ricetta</button>
  `;
}

function updateUnitLabel() {
  const sel = document.getElementById('new-ing-select');
  const opt = sel.options[sel.selectedIndex];
  const unitLabel = document.getElementById('unit-label');
  if (opt.value) {
    unitLabel.textContent = opt.dataset.unit; // es. 'g', 'ml', 'pz'
  } else {
    unitLabel.textContent = '-';
  }
}

function addIngredientToRecipe() {
  const sel = document.getElementById('new-ing-select'); const qty = document.getElementById('new-ing-qty');
  const ingId = parseInt(sel.value, 10); const quantity = parseInt(qty.value, 10);
  if (!ingId || !quantity || quantity <= 0) return showMessage('Quantità non valida.', 'error');
  const ing = allIngredients.find(i => i.id === ingId); if (!ing) return;
  const existing = currentRecipeData.find(r => r.ingredient_id === ingId);
  if (existing) existing.quantity += quantity;
  else currentRecipeData.push({ ingredient_id: ingId, name: ing.name, unit: ing.unit, quantity, cost_per_unit_cents: ing.cost_per_unit_cents });
  renderRecipe(); qty.value = ''; sel.value = ''; document.getElementById('unit-label').textContent = '-';
}

function removeIngredientFromRecipe(ingId) { currentRecipeData = currentRecipeData.filter(r => r.ingredient_id !== ingId); renderRecipe(); }
async function saveRecipe() { await API.post(`/api/menu/${currentRecipeItem.id}/recipe`, { items: currentRecipeData.map(r => ({ ingredient_id: r.ingredient_id, quantity: r.quantity })) }); showMessage('✅ Ricetta salvata!', 'success'); closeRecipe(); }
function closeRecipe() { document.getElementById('recipe-modal').style.display = 'none'; }

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 5000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initMenuPage();
// ------------------------------------------------------------
// GESTIONE CATEGORIE (modale)
// ------------------------------------------------------------
function openCategoryModal() {
  document.getElementById('category-modal').style.display = 'flex';
  document.getElementById('new-cat-name').value = '';
  renderCategoriesModal();
}

function closeCategoryModal() {
  document.getElementById('category-modal').style.display = 'none';
}

function renderCategoriesModal() {
  const container = document.getElementById('categories-list');
  if (!container) return;
  if (allCategories.length === 0) {
    container.innerHTML = '<p style="color:#666; font-size:0.9rem;">Nessuna categoria. Creane una qui sopra.</p>';
    return;
  }
  container.innerHTML = allCategories.map(c => `
    <div style="display:flex; justify-content:space-between; align-items:center; padding:0.5rem; background:#fafafa; border:1px solid #eee; border-radius:4px; gap:0.4rem;">
      <span style="flex:1; font-weight:600;">${escapeHtml(c.name)}</span>
      <button type="button" onclick="editCategory(${c.id})" style="background:#1976d2; padding:0.3rem 0.6rem; font-size:0.8rem;">Modifica</button>
      <button type="button" onclick="deleteCategory(${c.id})" style="background:#d32f2f; padding:0.3rem 0.6rem; font-size:0.8rem;">Elimina</button>
    </div>
  `).join('');
}

async function saveCategory() {
  const input = document.getElementById('new-cat-name');
  const name = input.value.trim();
  if (!name) { showMessage('❌ Il nome della categoria è obbligatorio.', 'error'); return; }
  try {
    await API.post('/api/categories', { name });
    input.value = '';
    await loadCategories();
    renderCategoriesModal();
    showMessage('✅ Categoria aggiunta.', 'success');
  } catch (err) {
    showMessage('❌ ' + err.message, 'error');
  }
}

async function editCategory(id) {
  const cat = allCategories.find(c => c.id === id);
  if (!cat) return;
  const newName = prompt('Nuovo nome categoria:', cat.name);
  if (newName === null) return;
  const trimmed = newName.trim();
  if (!trimmed) { showMessage('❌ Nome vuoto.', 'error'); return; }
  try {
    await API.put('/api/categories/' + id, { name: trimmed });
    await loadCategories();
    renderCategoriesModal();
    showMessage('✅ Categoria modificata.', 'success');
  } catch (err) {
    showMessage('❌ ' + err.message, 'error');
  }
}

async function deleteCategory(id) {
  if (!confirm('Eliminare questa categoria? I piatti collegati resteranno senza categoria.')) return;
  try {
    await API._req('DELETE', '/api/categories/' + id);
    await loadCategories();
    renderCategoriesModal();
    await loadMenu();
    showMessage('🗑️ Categoria eliminata.', 'success');
  } catch (err) {
    showMessage('❌ ' + err.message, 'error');
  }
}
