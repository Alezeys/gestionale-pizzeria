let settings = {};
let ingredients = [];

// Funzioni di conversione per l'interfaccia
function toDisplayUnit(value, unit) {
  if (unit === 'g' || unit === 'ml') {
    const converted = value / 1000;
    return converted.toFixed(2).replace('.', ',');
  }
  return value;
}

function toBaseUnit(value, unit) {
  const parsed = parseFloat(String(value).replace(',', '.'));
  if (isNaN(parsed)) return 0;
  if (unit === 'g' || unit === 'ml') {
    return Math.round(parsed * 1000);
  }
  return Math.round(parsed);
}

function getDisplayUnit(unit) {
  if (unit === 'g') return 'kg';
  if (unit === 'ml') return 'L';
  return 'pz';
}

async function initWarehouse() {
  settings = await loadAndApplySettings();
  await loadIngredients();
  document.getElementById('ingredient-form').addEventListener('submit', handleSave);
  document.getElementById('cancel-btn').addEventListener('click', resetForm);
}

async function loadIngredients() {
  try {
    ingredients = await API.get('/api/ingredients');
    renderIngredients();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderIngredients() {
  const container = document.getElementById('ingredients-list');
  if (ingredients.length === 0) {
    container.innerHTML = '<p style="color:#666; padding:1rem 0;">Nessun ingrediente in magazzino.</p>';
    return;
  }

  container.innerHTML = ingredients.map(i => {
    const costEuro = (i.cost_per_unit_cents / 100).toFixed(2).replace('.', ',');
    const unitLabel = { g: 'al kg', ml: 'al litro', pz: 'a pezzo' }[i.unit] || i.unit;
    
    const isLow = i.stock_quantity <= i.low_stock_threshold;
    
    // Convertiamo i grammi/ml in kg/L per la visualizzazione
    const displayStock = toDisplayUnit(i.stock_quantity, i.unit);
    const displayThreshold = toDisplayUnit(i.low_stock_threshold, i.unit);
    const displayUnit = getDisplayUnit(i.unit);
    
    return `
      <div class="table-row">
        <span><strong>${escapeHtml(i.name)}</strong></span>
        <span>${costEuro} € <small style="color:#666">${unitLabel}</small></span>
        <span>${displayUnit}</span>
        <span class="${isLow ? 'low-stock' : ''}">
          ${displayStock} ${displayUnit}
          ${isLow ? `<br><small style="font-size:0.7rem;">⚠️ Sotto scorta (min: ${displayThreshold} ${displayUnit})</small>` : ''}
        </span>
        <span style="font-weight:${i.yield_percent < 100 ? '600' : '400'}; color:${i.yield_percent < 100 ? '#e65100' : '#666'};" title="Resa ${i.yield_percent || 100}% · Prep ${i.prep_time_min || 1}min · Compl. ${i.prep_complexity || 1}/5">${i.yield_percent || 100}%</span>
        <span style="display:flex; gap:0.3rem;">
          <button onclick="addStock(${i.id}, '${escapeHtml(i.name)}', '${i.unit}')" style="background:#2e7d32; padding:0.3rem 0.6rem; font-size:0.8rem;">Carica</button>
          <button onclick="editIngredient(${i.id})" style="background:#1976d2; padding:0.3rem 0.6rem; font-size:0.8rem;">Mod</button>
          <button onclick="deleteIngredient(${i.id})" style="background:#d32f2f; padding:0.3rem 0.6rem; font-size:0.8rem;">Elimina</button>
        </span>
      </div>
    `;
  }).join('');
}

async function handleSave(e) {
  e.preventDefault();
  const id = document.getElementById('ing-id').value;
  const name = document.getElementById('ing-name').value.trim();
  const unit = document.getElementById('ing-unit').value;
  const costEuro = parseFloat(document.getElementById('ing-cost').value.replace(',', '.'));
  
  // Prendiamo i valori inseriti (in kg/L) e li convertiamo in grammi/ml
  const stockInput = document.getElementById('ing-stock').value;
  const thresholdInput = document.getElementById('ing-threshold').value;
  
  const baseStock = toBaseUnit(stockInput, unit);
  const baseThreshold = toBaseUnit(thresholdInput, unit);

  if (isNaN(costEuro) || costEuro < 0) return showMessage('❌ Costo non valido.', 'error');

  const yieldInput = parseInt(document.getElementById('ing-yield').value, 10);
  const yieldPercent = (yieldInput >= 1 && yieldInput <= 100) ? yieldInput : 100;
  const prepTimeInput = parseInt(document.getElementById('ing-prep-time').value, 10);
  const prepTimeMin = (prepTimeInput >= 1 && prepTimeInput <= 9999) ? prepTimeInput : 1;
  const complexityInput = parseInt(document.getElementById('ing-complexity').value, 10);
  const complexity = (complexityInput >= 1 && complexityInput <= 5) ? complexityInput : 1;
  const payload = { 
    name, 
    unit, 
    cost_per_unit_cents: Math.round(costEuro * 100), 
    stock_quantity: baseStock, 
    low_stock_threshold: baseThreshold,
    yield_percent: yieldPercent,
    prep_time_min: prepTimeMin,
    prep_complexity: complexity
  };

  try {
    if (id) { await API.put(`/api/ingredients/${id}`, payload); showMessage('✅ Modificato.', 'success'); }
    else { await API.post('/api/ingredients', payload); showMessage('✅ Aggiunto.', 'success'); }
    resetForm(); await loadIngredients();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function editIngredient(id) {
  const ing = ingredients.find(i => i.id === id);
  if (!ing) return;
  
  document.getElementById('ing-id').value = ing.id; 
  document.getElementById('ing-name').value = ing.name; 
  document.getElementById('ing-unit').value = ing.unit; 
  document.getElementById('ing-cost').value = (ing.cost_per_unit_cents / 100).toFixed(2).replace('.', ',');
  
  // Convertiamo i grammi in kg per mostrarli nel form
  document.getElementById('ing-stock').value = toDisplayUnit(ing.stock_quantity, ing.unit); 
  document.getElementById('ing-threshold').value = toDisplayUnit(ing.low_stock_threshold, ing.unit); 
  document.getElementById('ing-yield').value = ing.yield_percent || 100;
  document.getElementById('ing-prep-time').value = ing.prep_time_min || 1;
  document.getElementById('ing-complexity').value = ing.prep_complexity || 1;
  
  document.getElementById('form-title').textContent = '✏️ Modifica ingrediente'; 
  document.getElementById('submit-btn').textContent = 'Salva modifiche'; 
  document.getElementById('cancel-btn').style.display = 'inline-block';
}

function resetForm() {
  document.getElementById('ingredient-form').reset(); 
  document.getElementById('ing-yield').value = 100;
  document.getElementById('ing-prep-time').value = 1;
  document.getElementById('ing-complexity').value = 1;
  document.getElementById('ing-id').value = ''; 
  document.getElementById('form-title').textContent = '➕ Aggiungi un ingrediente'; 
  document.getElementById('submit-btn').textContent = 'Aggiungi ingrediente'; 
  document.getElementById('cancel-btn').style.display = 'none';
}

async function addStock(id, name, unit) {
  const displayUnit = getDisplayUnit(unit);
  const input = prompt(`Quanto ${name} vuoi caricare? (in ${displayUnit})`);
  if (!input) return;
  
  // Convertiamo il valore inserito dall'utente (kg/L) in grammi/ml
  const baseQty = toBaseUnit(input, unit);
  if (baseQty <= 0) return alert('Inserisci una quantità valida.');
  
  try {
    await API.post(`/api/ingredients/${id}/stock`, { quantity: baseQty });
    showMessage(`✅ Caricati ${input} ${displayUnit} di ${name}.`, 'success');
    await loadIngredients();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function deleteIngredient(id) {
  if (!confirm('Eliminare questo ingrediente?')) return;
  try { await API._req('DELETE', `/api/ingredients/${id}`); await loadIngredients(); showMessage('🗑️ Eliminato.', 'success'); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 4000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initWarehouse();