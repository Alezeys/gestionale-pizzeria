let settings = {};

const ALLERGEN_LABELS = { glutine: 'Glutine', latte: 'Latte', uova: 'Uova', pesce: 'Pesce', arachidi: 'Arachidi', soia: 'Soia', frutta_guscio: 'Frutta a guscio', sedano: 'Sedano', senape: 'Senape', sesamo: 'Sesamo', solfiti: 'Solfiti', lupini: 'Lupini', molluschi: 'Molluschi', crostacei: 'Crostacei' };
function allergensHtml(str, style) {
  if (!str || !str.trim()) return '';
  const items = str.split(';').map(s => s.trim()).filter(Boolean);
  if (items.length === 0) return '';
  const labels = items.map(a => ALLERGEN_LABELS[a] || a).join(', ');
  return `<div style="font-size:0.75rem;color:#d32f2f;${style||''}">⚠️ Allergeni: ${labels}</div>`;
}
let menuItems = [];
let customers = [];
let allIngredients = [];
let allCategories = [];
let timeSlots = [];
let selectedSlot = null;
let cart = [];
let orderType = 'asporto';
let activeCategoryId = null;

async function initNewOrder() {
  settings = await loadAndApplySettings();
  buildTypePicker();
  await loadCategories();
  await Promise.all([loadMenu(), loadCustomers(), loadIngredients(), loadTimeSlots()]);
  document.getElementById('customer-search').addEventListener('input', liveSearchCustomers);
  document.getElementById('nc-name').addEventListener('input', liveSearchNewCustomer);
  document.getElementById('nc-phone').addEventListener('input', liveSearchNewCustomer);
  document.getElementById('create-order-btn').addEventListener('click', createOrder);
  initDeliveryAutocomplete();
  // Ripeti ordine se URL contiene ?repeat=ID
  const params = new URLSearchParams(window.location.search);
  const repeatId = params.get('repeat');
  if (repeatId) {
    try { await applyRepeatOrder(parseInt(repeatId, 10)); }
    catch (err) { showMessage('❌ Impossibile caricare l\'ordine: ' + err.message, 'error'); }
  }
}

async function applyRepeatOrder(orderId) {
  const order = await API.get('/api/orders/' + orderId);
  if (!order) throw new Error('Ordine non trovato');
  // Mostra banner
  const banner = document.getElementById('repeat-banner');
  if (banner) {
    banner.innerHTML = '<strong>🔁 Stai ripetendo l\'ordine #' + order.id + '</strong><div style="font-size:0.9rem; margin-top:0.3rem;">Cliente, tipo e piatti sono già stati caricati. <strong>Seleziona un nuovo orario</strong> per completare.</div>';
    banner.style.display = 'block';
  }
  // Tipo ordine
  if (order.order_type) {
    orderType = order.order_type;
    const radio = document.querySelector('input[name="order-type"][value="' + order.order_type + '"]');
    if (radio) { radio.checked = true; }
    updateOrderTypeUI();
  }
  // Cliente
  if (order.customer_id) {
    const cust = customers.find(c => String(c.id) === String(order.customer_id));
    if (cust) selectCustomer(cust);
    else document.getElementById('customer-select').value = String(order.customer_id);
  }
  // Indirizzo
  if (order.delivery_address) {
    const addrEl = document.getElementById('delivery-address');
    if (addrEl) addrEl.value = order.delivery_address;
  }
  // Note
  if (order.notes) {
    const notesEl = document.getElementById('order-notes');
    if (notesEl) notesEl.value = order.notes;
  }
  // Piatti
  cart = [];
  for (const it of (order.items || [])) {
    const menuItem = menuItems.find(m => m.id === it.menu_item_id);
    if (!menuItem) continue;
    const secondMenuItem = it.second_menu_item_id ? menuItems.find(m => m.id === it.second_menu_item_id) : null;
    let sizePrice = menuItem.price_cents;
    if (menuItem.sizes && it.size) {
      const sz = menuItem.sizes.find(s => s.size === it.size);
      if (sz) sizePrice = sz.price_cents;
    }
    cart.push({
      cartId: 'c_' + Date.now() + Math.random().toString(36).substr(2, 5),
      menuItem,
      secondMenuItem: secondMenuItem || null,
      size: it.size || 'normale',
      sizePrice,
      quantity: it.quantity || 1,
      modifiers: (it.modifiers || []).map(m => ({ ingredient_id: m.ingredient_id, action: m.action, price_adjustment_cents: m.price_adjustment_cents, half: m.half || 'whole' })),
      notes: it.notes || ''
    });
  }
  renderCart();
  // Scroll all'avviso slot
  const slotSection = document.getElementById('slot-grid');
  if (slotSection) slotSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function loadTimeSlots() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const data = await API.get(`/api/time-slots?date=${today}`);
    timeSlots = data.slots;
    renderSlots();
  } catch (err) { console.error(err); }
}

function renderSlots() {
  const grid = document.getElementById('slot-grid');
  const info = document.getElementById('slot-info');
  if (!grid) return;
  if (timeSlots.length === 0) {
    grid.innerHTML = '<p style="color:#666;">Nessun orario disponibile. Controlla le Impostazioni.</p>';
    return;
  }
  const now = new Date(); const currentM = now.getHours() * 60 + now.getMinutes();
  grid.innerHTML = timeSlots.map(s => {
    const [h, m] = s.time.split(':').map(Number); const slotM = h * 60 + m;
    const isPast = slotM < currentM;
    const isSelected = selectedSlot && selectedSlot.time === s.time;
    let cls = isPast ? 'past' : s.color;
    if (isSelected) cls += ' selected';
    return `<button type="button" class="slot-btn ${cls}" ${isPast ? 'disabled' : ''} onclick="selectSlot('${s.time}')">
      <span class="time">${s.time}</span><span class="count">${s.occupied}/${s.capacity} 🍕</span>
    </button>`;
  }).join('');
  if (!selectedSlot) info.innerHTML = '<span style="color:#d32f2f;">⚠️ Seleziona un orario per continuare</span>';
  else {
    const s = timeSlots.find(x => x.time === selectedSlot.time);
    if (s) {
      let line = 'Orario selezionato: <strong>' + s.time + '</strong> · ' + s.available + ' pizze ancora disponibili su ' + s.capacity;
      if (s.overflow) line += ' · <span style="color:#d32f2f; font-weight:700;">⚠️ OVERFLOW</span>';
      info.innerHTML = line;
    }
  }
}

function selectSlot(time) {
  const slot = timeSlots.find(x => x.time === time);
  if (!slot) return;
  const pizzeInCarrello = cart.reduce((s, r) => s + r.quantity * ({baby:1,normale:1,maxi:2,teglia:3}[r.size] || 1), 0);
  if (slot.overflow) {
    const sugg = slot.suggested_slot ? '\n\n💡 Suggerito: ' + slot.suggested_slot + ' (fascia successiva con posti)' : '';
    const msg = '⚠️ ATTENZIONE\n\nQuesto slot è in OVERFLOW (' + slot.occupied + '/' + slot.capacity + ' pizze, oltre la capacità).\n' + sugg + '\n\nVuoi comunque procedere?';
    if (!confirm(msg)) return;
  } else if (pizzeInCarrello > 0 && pizzeInCarrello > slot.available) {
    const sugg = slot.suggested_slot ? '\n\n💡 Suggerito: ' + slot.suggested_slot : '';
    const msg = '⚠️ Attenzione\n\nNel carrello hai ' + pizzeInCarrello + ' unità pizza (pesate: baby/classica=1, maxi=2, teglia=3) ma in questo slot sono disponibili solo ' + slot.available + '.' + sugg + '\n\nVuoi comunque procedere?';
    if (!confirm(msg)) return;
  }
  selectedSlot = slot;
  renderSlots();
  updateNearbyBanner();
}

async function loadCategories() { try { allCategories = await API.get('/api/categories'); if (allCategories.length > 0) activeCategoryId = allCategories[0].id; renderCategoryFilters(); } catch(e){} }
async function loadIngredients() { try { allIngredients = await API.get('/api/ingredients'); } catch(e){} }
async function loadCustomers() {
  try {
    customers = await API.get('/api/customers');
    const sel = document.getElementById('customer-select');
    if (sel) {
      const prev = sel.value;
      sel.innerHTML = '<option value="">—</option>' + customers.map(c => '<option value="' + c.id + '">' + escapeHtml(c.name) + '</option>').join('');
      if (prev && customers.some(c => String(c.id) === String(prev))) sel.value = prev;
    }
  } catch(e){}
}

function buildTypePicker() {
  const container = document.getElementById('type-picker');
  const disponibili = [];
  if (settings.asporto_attivo === '1') disponibili.push({ value: 'asporto', label: '🏃 Asporto' });
  if (settings.consegne_attive === '1') disponibili.push({ value: 'consegna', label: '🛵 Consegna' });
  if (settings.al_tavolo_attivo === '1') disponibili.push({ value: 'al_tavolo', label: '🍽️ Al tavolo' });
  if (disponibili.length === 0) { container.innerHTML = '<p style="color:#d32f2f;">⚠️ Nessun servizio attivo.</p>'; return; }
  container.innerHTML = disponibili.map((d, i) => `<label><input type="radio" name="order-type" value="${d.value}" ${i === 0 ? 'checked' : ''}><span>${d.label}</span></label>`).join('');
  orderType = disponibili[0].value;
  container.querySelectorAll('input[name="order-type"]').forEach(r => r.addEventListener('change', e => { orderType = e.target.value; updateOrderTypeUI(); }));
  updateOrderTypeUI();
}

function updateOrderTypeUI() {
  const isConsegna = orderType === 'consegna';
  document.getElementById('address-section').style.display = isConsegna ? 'block' : 'none';
  document.getElementById('customer-section').style.display = (orderType === 'al_tavolo') ? 'none' : 'block';
  const ncAddrGroup = document.getElementById('nc-address-group');
  if (ncAddrGroup) ncAddrGroup.style.display = isConsegna ? 'block' : 'none';
}

async function loadMenu() { try { menuItems = await API.get('/api/menu'); renderMenu(); } catch (err) { showMessage('❌ ' + err.message, 'error'); } }

function renderCategoryFilters() {
  const container = document.getElementById('category-filters'); if (!container) return;
  let html = '';
  for (const cat of allCategories) html += `<button class="cat-btn ${activeCategoryId === cat.id ? 'active' : ''}" onclick="setCategory(${cat.id})">${escapeHtml(cat.name)}</button>`;
  html += `<button class="cat-btn ${activeCategoryId === null ? 'active' : ''}" onclick="setCategory(null)">Tutti</button>`;
  container.innerHTML = html;
}

function setCategory(id) { activeCategoryId = id; renderCategoryFilters(); renderMenu(); }

function renderMenu() {
  const grid = document.getElementById('menu-grid');
  let disponibili = menuItems.filter(m => m.is_available);
  if (activeCategoryId !== null) disponibili = disponibili.filter(m => m.category_id === activeCategoryId);
  if (disponibili.length === 0) { grid.innerHTML = '<p style="color:#666;">Nessun piatto in questa categoria.</p>'; return; }
  const halfBtn = '<button type="button" class="menu-tile" onclick="openHalfPicker()" style="background:linear-gradient(45deg,#e65100,#f57c00);color:white;font-weight:700;"><span class="nome">🍕 Metà e metà</span><span class="prezzo">Scegli 2 pizze</span></button>';
  grid.innerHTML = halfBtn + disponibili.map(m => {
    const sizes = m.sizes || [];
    const minPrice = sizes.length > 0 ? Math.min(...sizes.map(s => s.price_cents)) : m.price_cents;
    const priceLabel = sizes.length > 1 ? `da ${formatPrice(minPrice, settings.valuta || '€')}` : formatPrice(minPrice, settings.valuta || '€');
    return `<button type="button" class="menu-tile" onclick="addToCart(${m.id})"><span class="nome">${escapeHtml(m.name)}</span><span class="prezzo">${priceLabel}</span></button>`;
  }).join('');
}

function addToCart(id) {
  const item = menuItems.find(m => m.id === id); if (!item) return;
  const sizes = item.sizes || [];
  if (sizes.length > 1) { openSizePicker(id); return; }
  const size = sizes.length === 1 ? sizes[0].size : 'normale';
  const sizePrice = sizes.length === 1 ? sizes[0].price_cents : item.price_cents;
  cart.push({ cartId: 'c_' + Date.now() + Math.random().toString(36).substr(2, 5), menuItem: item, size, sizePrice, quantity: 1, modifiers: [], notes: '' });
  renderCart();
}

function openSizePicker(itemId) {
  const item = menuItems.find(m => m.id === itemId); if (!item) return;
  const sizes = item.sizes || [];
  const labels = { baby: 'Baby', normale: 'Normale', maxi: 'Maxi', teglia: 'Teglia' };
  const buttons = sizes.map(s => `<button type="button" onclick="selectSize(${itemId}, '${s.size}', ${s.price_cents})" style="display:flex;justify-content:space-between;align-items:center;width:100%;margin-bottom:0.5rem;padding:1rem;font-size:1rem;background:#1976d2;border:none;border-radius:6px;color:white;cursor:pointer;"><strong>${labels[s.size] || s.size}</strong><span>${formatPrice(s.price_cents, settings.valuta || '€')}</span></button>`).join('');
  const modal = document.createElement('div');
  modal.id = 'size-picker-modal';
  modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:2000;display:flex;align-items:center;justify-content:center;';
  modal.innerHTML = `<div style="background:white;padding:1.5rem;border-radius:8px;max-width:400px;width:90%;"><h3 style="margin-top:0;">Scegli il formato</h3><p style="color:#666;margin-top:0;font-weight:600;">${escapeHtml(item.name)}</p>${allergensHtml(item.allergens, 'margin-bottom:0.8rem;')}${buttons}<button type="button" onclick="closeSizePicker()" style="width:100%;padding:0.7rem;background:#999;border:none;border-radius:6px;color:white;cursor:pointer;">Annulla</button></div>`;
  document.body.appendChild(modal);
}

function selectSize(itemId, size, priceCents) {
  closeSizePicker();
  const item = menuItems.find(m => m.id === itemId); if (!item) return;
  cart.push({ cartId: 'c_' + Date.now() + Math.random().toString(36).substr(2, 5), menuItem: item, size, sizePrice: priceCents, quantity: 1, modifiers: [], notes: '' });
  renderCart();
}

function closeSizePicker() {
  const m = document.getElementById('size-picker-modal');
  if (m) m.remove();
}

function changeQty(cartId, delta) { const row = cart.find(r => r.cartId === cartId); if (!row) return; row.quantity += delta; if (row.quantity <= 0) cart = cart.filter(r => r.cartId !== cartId); renderCart(); }
function roundUp50(c) { return Math.ceil(c / 50) * 50; }

function getRowPrice(row) {
  // Half: ricalcola la media ceil con i modifier (coerente col backend)
  if (row.secondMenuItem) {
    const szA = (row.menuItem.sizes || []).find(s => s.size === row.size);
    const szB = (row.secondMenuItem.sizes || []).find(s => s.size === row.size);
    if (!szA || !szB) return row.sizePrice || 0;
    let priceA = szA.price_cents;
    let priceB = szB.price_cents;
    for (const m of row.modifiers) {
      if (m.action !== 'add') continue;
      if (m.half === 'first') priceA += m.price_adjustment_cents;
      else if (m.half === 'second') priceB += m.price_adjustment_cents;
      else priceA += m.price_adjustment_cents, priceB += m.price_adjustment_cents;
    }
    return roundUp50((priceA + priceB) / 2);
  }
  let p = row.sizePrice || row.menuItem.price_cents;
  for (const m of row.modifiers) p += m.price_adjustment_cents;
  return roundUp50(p);
}
function cartTotalCents() { return cart.reduce((s, r) => s + getRowPrice(r) * r.quantity, 0); }

function renderCart() {
  const container = document.getElementById('cart-items');
  const totalEl = document.getElementById('cart-total');
  const emptyEl = document.getElementById('cart-empty');
  if (cart.length === 0) { container.innerHTML = ''; totalEl.style.display = 'none'; emptyEl.style.display = 'block'; return; }
  emptyEl.style.display = 'none'; totalEl.style.display = 'flex';
  container.innerHTML = cart.map(r => {
    const price = getRowPrice(r); const hasMods = r.modifiers.length > 0;
    return `<div class="cart-row" style="flex-wrap: wrap;">
      <div style="flex: 1; min-width: 120px;">
        <div class="nome" style="font-weight:600; font-size:0.9rem;">${r.secondMenuItem ? '½ ' + escapeHtml(r.menuItem.name) + ' + ½ ' + escapeHtml(r.secondMenuItem.name) : escapeHtml(r.menuItem.name)}${r.size && r.size !== 'normale' ? ' <span style="color:#1976d2;font-size:0.8rem;">(' + ({baby:'Baby',maxi:'Maxi',teglia:'Teglia'}[r.size] || r.size) + ')</span>' : ''}</div>
        <div style="font-size:0.8rem; color:#666;">${formatPrice(price, settings.valuta || '€')} × ${r.quantity}</div>
        <div style="font-size:0.75rem; color:${hasMods ? '#9c27b0' : '#1976d2'}; cursor:pointer;" onclick="openCustomize('${r.cartId}')">✏️ ${hasMods ? 'Personalizzata' : 'Personalizza'}</div>
      </div>
      <div style="display:flex; align-items:center; gap:0.2rem;">
        <button class="qty-btn" onclick="changeQty('${r.cartId}', -1)">−</button>
        <span style="font-weight:600; min-width:1.2rem; text-align:center;">${r.quantity}</span>
        <button class="qty-btn" onclick="changeQty('${r.cartId}', +1)">+</button>
      </div>
    </div>`;
  }).join('');
  document.getElementById('cart-total-value').textContent = formatPrice(cartTotalCents(), settings.valuta || '€');
}

let currentCartRowId = null; let currentRecipe = [];

let currentHalfRecipes = null;

async function openCustomize(cartId) {
  const row = cart.find(r => r.cartId === cartId); if (!row) return;
  currentCartRowId = cartId;
  currentHalfRecipes = null;
  if (row.secondMenuItem) {
    try {
      const [rA, rB] = await Promise.all([API.get(`/api/menu/${row.menuItem.id}/recipe`), API.get(`/api/menu/${row.secondMenuItem.id}/recipe`)]);
      currentHalfRecipes = { first: rA, second: rB };
      currentRecipe = rA;
    } catch(e) { currentHalfRecipes = { first: [], second: [] }; currentRecipe = []; }
    document.getElementById('customize-title').textContent = `Personalizza: ½ ${row.menuItem.name} + ½ ${row.secondMenuItem.name}`;
  } else {
    try { currentRecipe = await API.get(`/api/menu/${row.menuItem.id}/recipe`); } catch(e) { currentRecipe = []; }
    document.getElementById('customize-title').textContent = `Personalizza: ${row.menuItem.name}`;
  }
  document.getElementById('customize-modal').style.display = 'flex';
  renderCustomizeOptions(row);
}

function renderHalfSection(title, recipe, modifiers, halfKey, borderColor) {
  const selected = [];
  const others = [];
  for (const ing of allIngredients) {
    const inRecipe = recipe.find(r => r.ingredient_id === ing.id);
    const mod = modifiers.find(m => m.ingredient_id === ing.id && m.half === halfKey);
    const isChecked = inRecipe ? (!mod || mod.action !== 'remove') : (!!mod && mod.action === 'add');
    const html = `<label style="display:flex; align-items:center; gap:0.5rem; cursor:pointer; padding:0.4rem; border:1px solid #eee; border-radius:4px; background:${isChecked ? '#f3f8ff' : 'white'};">
      <input type="checkbox" data-id="${ing.id}" data-base="${inRecipe ? 'true' : 'false'}" data-half="${halfKey}" ${isChecked ? 'checked' : ''} style="width:18px; height:18px;">
      <span style="font-size:0.9rem;">${escapeHtml(ing.name)} ${inRecipe ? '<span style="color:#666; font-size:0.75rem;">(Base)</span>' : '<span style="color:#2e7d32; font-weight:600; font-size:0.75rem;">(+1,00 €)</span>'}</span>
    </label>`;
    if (inRecipe || isChecked) selected.push(html);
    else others.push(html);
  }
  let out = '<div style="margin-bottom:1rem; padding:0.7rem; border-left:4px solid ' + borderColor + '; background:#fafafa; border-radius:4px;">';
  out += '<div style="font-weight:700; color:' + borderColor + '; margin-bottom:0.5rem; font-size:0.9rem;">' + title + '</div>';
  if (selected.length > 0) {
    out += '<div style="font-size:0.7rem; font-weight:700; color:#1976d2; text-transform:uppercase; margin-bottom:0.3rem;">✓ Ingredienti</div>';
    out += selected.join('');
  }
  if (others.length > 0) {
    out += '<div style="font-size:0.7rem; font-weight:700; color:#666; text-transform:uppercase; margin-top:0.7rem; margin-bottom:0.3rem;">+ Extra (1,00 € = 2,00 € totale pizza)</div>';
    out += others.join('');
  }
  out += '</div>';
  return out;
}

function renderCustomizeOptions(row) {
  const container = document.getElementById('customize-ingredients');
  if (row.secondMenuItem && currentHalfRecipes) {
    container.innerHTML = renderHalfSection('PRIMA METÀ: ' + row.menuItem.name, currentHalfRecipes.first, row.modifiers, 'first', '#1976d2')
                       + renderHalfSection('SECONDA METÀ: ' + row.secondMenuItem.name, currentHalfRecipes.second, row.modifiers, 'second', '#e65100');
    return;
  }
  const selected = [];
  const others = [];
  for (const ing of allIngredients) {
    const inRecipe = currentRecipe.find(r => r.ingredient_id === ing.id);
    const mod = row.modifiers.find(m => m.ingredient_id === ing.id);
    const isChecked = inRecipe ? (!mod || mod.action !== 'remove') : (!!mod && mod.action === 'add');
    const html = `<label style="display:flex; align-items:center; gap:0.5rem; cursor:pointer; padding:0.5rem; border:1px solid #eee; border-radius:4px; background:${isChecked ? '#f3f8ff' : 'white'};">
      <input type="checkbox" data-id="${ing.id}" data-base="${inRecipe ? 'true' : 'false'}" data-half="whole" ${isChecked ? 'checked' : ''} style="width:20px; height:20px;">
      <span>${escapeHtml(ing.name)} ${inRecipe ? '<span style="color:#666; font-size:0.8rem;">(Base)</span>' : '<span style="color:#2e7d32; font-weight:600; font-size:0.8rem;">(+1,00 €)</span>'}</span>
    </label>`;
    if (inRecipe || isChecked) selected.push(html);
    else others.push(html);
  }
  let out = '';
  if (selected.length > 0) {
    out += '<div style="font-size:0.8rem; font-weight:700; color:#1976d2; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:0.4rem;">✓ Ingredienti della pizza</div>';
    out += selected.join('');
  }
  if (others.length > 0) {
    out += '<div style="font-size:0.8rem; font-weight:700; color:#666; text-transform:uppercase; letter-spacing:0.5px; margin-top:1rem; margin-bottom:0.4rem;">+ Aggiungi extra (1,00 €)</div>';
    out += others.join('');
  }
  container.innerHTML = out;
}

function saveCustomization() {
  const row = cart.find(r => r.cartId === currentCartRowId); if (!row) return;
  const cbs = document.querySelectorAll('#customize-ingredients input[type="checkbox"]');
  const newMods = [];
  const halfPrice = row.secondMenuItem ? 100 : 100; // prezzo pieno, il backend dimezza per half? No, backend ora somma al pieno. Quindi half add = 100 al prezzo pieno della pizza, poi media.
  for (const cb of cbs) {
    const ingId = parseInt(cb.dataset.id, 10);
    const isBase = cb.dataset.base === 'true';
    const half = cb.dataset.half || 'whole';
    if (isBase && !cb.checked) newMods.push({ ingredient_id: ingId, action: 'remove', price_adjustment_cents: 0, half });
    else if (!isBase && cb.checked) newMods.push({ ingredient_id: ingId, action: 'add', price_adjustment_cents: halfPrice, half });
  }
  row.modifiers = newMods; renderCart(); closeCustomize();
}
function closeCustomize() { document.getElementById('customize-modal').style.display = 'none'; }

function liveSearchCustomers(e) {
  const q = e.target.value.toLowerCase().trim();
  const container = document.getElementById('customer-results');
  if (!q) { container.innerHTML = ''; return; }
  const matches = customers.filter(c => (c.name || '').toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q)).slice(0, 5);
  if (matches.length === 0) { container.innerHTML = '<p style="color:#666; font-size:0.85rem; padding:0.3rem;">Nessun cliente trovato.</p>'; return; }
  container.innerHTML = matches.map(c => `<div onclick="selectCustomerById(${c.id})" style="background:white; border:1px solid var(--colore-bordo); border-radius:6px; padding:0.6rem; margin-bottom:0.3rem; cursor:pointer;"><strong>${escapeHtml(c.name)}</strong>${c.phone ? ' · ' + escapeHtml(c.phone) : ''}${c.address ? '<br><small style="color:#666;">' + escapeHtml(c.address) + '</small>' : ''}</div>`).join('');
}

function liveSearchNewCustomer() {
  const nameQ = document.getElementById('nc-name').value.trim().toLowerCase();
  const phoneQ = document.getElementById('nc-phone').value.trim().toLowerCase();
  const container = document.getElementById('nc-live-results');
  if (!nameQ && !phoneQ) { container.innerHTML = ''; return; }
  const matches = customers.filter(c => {
    const n = nameQ && (c.name || '').toLowerCase().includes(nameQ);
    const p = phoneQ && (c.phone || '').toLowerCase().includes(phoneQ);
    return n || p;
  }).slice(0, 3);
  if (matches.length === 0) { container.innerHTML = ''; return; }
  container.innerHTML = `<div style="background:#fff3e0; border:1px solid #ff9800; border-radius:4px; padding:0.5rem; margin-top:0.3rem; margin-bottom:0.5rem;"><div style="font-size:0.85rem; font-weight:600; color:#e65100; margin-bottom:0.3rem;">⚠️ Clienti simili:</div>${matches.map(c => `<div onclick="selectCustomerById(${c.id})" style="background:white; border:1px solid #eee; padding:0.4rem; border-radius:4px; margin-bottom:0.2rem; cursor:pointer; font-size:0.85rem; display:flex; justify-content:space-between;"><span><strong>${escapeHtml(c.name)}</strong> ${c.phone ? '· ' + escapeHtml(c.phone) : ''}</span><span style="color:#1976d2; font-weight:600;">Usa</span></div>`).join('')}</div>`;
}

function selectCustomerById(id) { const c = customers.find(x => x.id === id); if (c) selectCustomer(c); }

function selectCustomer(c) {
  document.getElementById('customer-select').value = c.id;
  if (c.address && orderType === 'consegna') document.getElementById('delivery-address').value = c.address;
  document.getElementById('selected-badge').innerHTML = `✅ Cliente: <strong>${escapeHtml(c.name)}</strong>${c.phone ? ' · ' + escapeHtml(c.phone) : ''} <button type="button" onclick="clearSelectedCustomer()" style="margin-left:0.5rem; background:#999; padding:0.25rem 0.7rem; font-size:0.8rem; border-radius:4px; border:none; color:white; cursor:pointer;">Cambia</button>`;
  document.getElementById('selected-badge').style.display = 'block';
  document.getElementById('customer-picker').style.display = 'none';
  if (c.latitude != null && c.longitude != null) { _deliveryCoords = { lat: c.latitude, lng: c.longitude }; }
  else { _deliveryCoords = null; }
  updateSlotSuggestion();
  updateNearbyBanner();
}

function clearSelectedCustomer() {
  document.getElementById('customer-select').value = '';
  document.getElementById('selected-badge').style.display = 'none';
  document.getElementById('customer-picker').style.display = 'block';
  document.getElementById('nc-name').value = ''; document.getElementById('nc-phone').value = ''; document.getElementById('nc-address').value = '';
  document.getElementById('nc-live-results').innerHTML = ''; document.getElementById('customer-search').value = ''; document.getElementById('customer-results').innerHTML = '';
  _deliveryCoords = null;
  updateSlotSuggestion();
  updateNearbyBanner();
}

async function saveOrSelectCustomer() {
  const name = document.getElementById('nc-name').value.trim();
  const phone = document.getElementById('nc-phone').value.trim();
  const address = document.getElementById('nc-address').value.trim();
  if (!name) { showMessage('❌ Il nome è obbligatorio.', 'error'); return; }
  if (orderType === 'consegna' && !phone) { showMessage('❌ Per una consegna il telefono è obbligatorio.', 'error'); return; }
  if (phone) {
    const clean = phone.replace(/[^0-9]/g, '');
    const match = customers.find(c => { const cp = (c.phone || '').replace(/[^0-9]/g, ''); return cp && cp === clean; });
    if (match) { selectCustomer(match); showMessage(`✅ Usato cliente esistente: ${match.name}`, 'success'); return; }
  }
  try { const c = await API.post('/api/customers', { name, phone, address }); await loadCustomers(); selectCustomer(c); showMessage(`✅ Cliente creato.`, 'success'); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function createOrder() {
  if (cart.length === 0) return showMessage('❌ Aggiungi almeno un piatto.', 'error');

  // BLOCCO 3B: per le consegne il cliente DEVE avere un telefono
  if (orderType === 'consegna') {
    let customerId = document.getElementById('customer-select').value;
    let hasPhone = false;
    if (customerId) {
      const c = customers.find(x => String(x.id) === String(customerId));
      if (c && c.phone && c.phone.trim()) hasPhone = true;
    }
    // Auto-salva il cliente se l'utente ha compilato nome + telefono ma non ha cliccato Salva
    if (!hasPhone) {
      const ncNameEl = document.getElementById('nc-name');
      const ncPhoneEl = document.getElementById('nc-phone');
      const ncName = ncNameEl ? ncNameEl.value.trim() : '';
      const ncPhone = ncPhoneEl ? ncPhoneEl.value.trim() : '';
      if (ncName && ncPhone) {
        await saveOrSelectCustomer();
        customerId = document.getElementById('customer-select').value;
        if (customerId) {
          const c2 = customers.find(x => String(x.id) === String(customerId));
          if (c2 && c2.phone && c2.phone.trim()) hasPhone = true;
        }
      }
    }
    if (!hasPhone) {
      let hint = 'Seleziona un cliente con telefono dalla lista, oppure compila nome e telefono in "Aggiungi nuovo cliente" e clicca Salva.';
      if (customerId) {
        const c3 = customers.find(x => String(x.id) === String(customerId));
        if (c3 && (!c3.phone || !c3.phone.trim())) {
          hint = 'Il cliente selezionato non ha un telefono salvato. Vai in Clienti e aggiungi il telefono, oppure seleziona un altro cliente.';
        }
      }
      return showMessage('❌ Per una consegna serve un cliente con telefono. ' + hint, 'error');
    }
  }
  if (!selectedSlot) return showMessage('❌ Seleziona un orario per l\'ordine.', 'error');
  const customer_id = document.getElementById('customer-select').value || null;
  const delivery_address = document.getElementById('delivery-address').value.trim() || null;
  const notes = document.getElementById('order-notes').value.trim() || null;
  if (orderType === 'consegna' && !delivery_address && !customer_id) return showMessage('❌ Per una consegna serve l\'indirizzo.', 'error');
  const payload = { customer_id: customer_id ? parseInt(customer_id, 10) : null, order_type: orderType, delivery_address, notes, scheduled_for: selectedSlot.scheduled_for, delivery_lat: _deliveryCoords ? _deliveryCoords.lat : null, delivery_lng: _deliveryCoords ? _deliveryCoords.lng : null, items: cart.map(r => ({ menu_item_id: r.menuItem.id, second_menu_item_id: r.secondMenuItem ? r.secondMenuItem.id : null, size: r.size || 'normale', quantity: r.quantity, notes: r.notes || null, modifiers: r.modifiers })) };
  try {
    const created = await API.post('/api/orders', payload);
    showMessage(`✅ Ordine #${created.id} per le ${selectedSlot.time}! Totale: ${formatPrice(created.total_cents, settings.valuta || '€')}`, 'success');
    cart = []; renderCart(); selectedSlot = null;
    document.getElementById('order-notes').value = ''; document.getElementById('delivery-address').value = '';
    clearSelectedCustomer();
    await loadTimeSlots();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 6000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initNewOrder();

// ---- METÀ E METÀ ----
let halfPickerState = { size: 'normale', first: null, second: null };

function openHalfPicker() {
  halfPickerState = { size: 'normale', first: null, second: null, activeSlot: 'first', categoryId: null };
  const modal = document.createElement('div');
  modal.id = 'half-picker-modal';
  modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:3000;display:flex;align-items:center;justify-content:center;padding:0.5rem;';
  modal.innerHTML = '<div id="half-picker-content" style="background:white;border-radius:8px;max-width:600px;width:100%;max-height:95vh;display:flex;flex-direction:column;"></div>';
  document.body.appendChild(modal);
  renderHalfPicker();
}

function halfSetSlot(slot) {
  halfPickerState.activeSlot = slot;
  renderHalfPicker();
}

function halfSetCategory(catId) {
  halfPickerState.categoryId = catId;
  renderHalfPicker();
}

function halfSetSize(size) {
  halfPickerState.size = size;
  renderHalfPicker();
}

function halfPickPizza(id) {
  if (halfPickerState.activeSlot === 'first') {
    halfPickerState.first = id;
    if (!halfPickerState.second) halfPickerState.activeSlot = 'second';
  } else {
    halfPickerState.second = id;
  }
  renderHalfPicker();
}

function halfClearSlot(slot) {
  halfPickerState[slot] = null;
  halfPickerState.activeSlot = slot;
  renderHalfPicker();
}

function halfPriceFor(menuItemId, size) {
  const m = menuItems.find(x => x.id === menuItemId);
  if (!m) return null;
  const sz = (m.sizes || []).find(s => s.size === size);
  return sz ? sz.price_cents : null;
}

function halfCalcPrice() {
  const { size, first, second } = halfPickerState;
  if (!first || !second) return null;
  const szA = halfPriceFor(first, size);
  const szB = halfPriceFor(second, size);
  if (szA === null || szB === null) return null;
  return roundUp50((szA + szB) / 2);
}

function renderHalfPicker() {
  const container = document.getElementById('half-picker-content');
  if (!container) return;
  const pizze = menuItems.filter(m => m.is_available && (m.sizes || []).length > 1);
  const catIds = [];
  for (const p of pizze) if (p.category_id && catIds.indexOf(p.category_id) === -1) catIds.push(p.category_id);
  const cats = allCategories.filter(c => catIds.indexOf(c.id) !== -1);
  if (!halfPickerState.categoryId && cats.length > 0) halfPickerState.categoryId = cats[0].id;
  const filteredPizze = pizze.filter(p => p.category_id === halfPickerState.categoryId);
  const first = halfPickerState.first ? menuItems.find(m => m.id === halfPickerState.first) : null;
  const second = halfPickerState.second ? menuItems.find(m => m.id === halfPickerState.second) : null;
  const sizeLabels = { baby: 'Baby', normale: 'Normale', maxi: 'Maxi', teglia: 'Teglia' };
  const firstPrice = first ? halfPriceFor(first.id, halfPickerState.size) : null;
  const secondPrice = second ? halfPriceFor(second.id, halfPickerState.size) : null;
  const total = halfCalcPrice();
  const totalHtml = total !== null ? 'Totale: ' + formatPrice(total, settings.valuta || '€') : 'Seleziona due pizze';
  const cur = settings.valuta || '€';

  let sizeBtns = '';
  for (const s of ['baby','normale','maxi','teglia']) {
    const active = halfPickerState.size === s;
    sizeBtns += '<button type="button" onclick="halfSetSize(\'' + s + '\')" style="flex:1;padding:0.5rem;border:1px solid ' + (active ? '#e65100' : '#ddd') + ';background:' + (active ? '#e65100' : 'white') + ';color:' + (active ? 'white' : '#333') + ';border-radius:4px;cursor:pointer;font-weight:600;font-size:0.85rem;">' + sizeLabels[s] + '</button>';
  }

  const slot1Active = halfPickerState.activeSlot === 'first';
  const slot2Active = halfPickerState.activeSlot === 'second';
  const slot1Html = first ? escapeHtml(first.name) + (firstPrice !== null ? ' · ' + formatPrice(firstPrice, cur) : '') : '<span style="color:#999;font-weight:400;">Tocca per scegliere</span>';
  const slot2Html = second ? escapeHtml(second.name) + (secondPrice !== null ? ' · ' + formatPrice(secondPrice, cur) : '') : '<span style="color:#999;font-weight:400;">Tocca per scegliere</span>';

  let catBtns = '';
  for (const cat of cats) {
    const active = halfPickerState.categoryId === cat.id;
    catBtns += '<button type="button" onclick="halfSetCategory(' + cat.id + ')" style="white-space:nowrap;padding:0.4rem 0.8rem;border:1px solid ' + (active ? '#e65100' : '#ddd') + ';background:' + (active ? '#e65100' : 'white') + ';color:' + (active ? 'white' : '#333') + ';border-radius:16px;cursor:pointer;font-size:0.8rem;font-weight:600;">' + escapeHtml(cat.name) + '</button>';
  }

  let pizzaBtns = '';
  for (const p of filteredPizze) {
    const price = halfPriceFor(p.id, halfPickerState.size);
    const inFirst = halfPickerState.first === p.id;
    const inSecond = halfPickerState.second === p.id;
    const highlighted = inFirst || inSecond;
    const bg = highlighted ? '#fff3e0' : 'white';
    const border = highlighted ? '#e65100' : '#ddd';
    const priceHtml = price !== null ? '<div style="font-size:0.75rem;color:#666;font-weight:400;margin-top:0.2rem;">' + formatPrice(price, cur) + '</div>' : '';
    pizzaBtns += '<button type="button" onclick="halfPickPizza(' + p.id + ')" style="padding:0.6rem;border:1px solid ' + border + ';background:' + bg + ';border-radius:6px;cursor:pointer;text-align:left;font-size:0.85rem;font-weight:600;color:#333;">' + escapeHtml(p.name) + priceHtml + '</button>';
  }

  const canConfirm = total !== null;
  const btnBg = canConfirm ? '#e65100' : '#ccc';
  const disabled = canConfirm ? '' : 'disabled';

  container.innerHTML =
    '<div style="padding:1rem 1.2rem 0.6rem 1.2rem;border-bottom:1px solid #eee;display:flex;justify-content:space-between;align-items:center;">' +
      '<h3 style="margin:0;">🍕 Metà e metà</h3>' +
      '<button type="button" onclick="closeHalfPicker()" style="background:none;border:none;font-size:1.5rem;cursor:pointer;color:#666;padding:0;">×</button>' +
    '</div>' +
    '<div style="overflow-y:auto;flex:1;padding:0.8rem 1.2rem;">' +
      '<label style="font-weight:600;font-size:0.85rem;color:#444;">Formato</label>' +
      '<div style="display:flex;gap:0.3rem;margin-bottom:0.8rem;margin-top:0.2rem;">' + sizeBtns + '</div>' +
      '<div style="display:flex;gap:0.4rem;margin-bottom:0.8rem;">' +
        '<div onclick="halfSetSlot(\'first\')" style="flex:1;padding:0.6rem;border:2px solid ' + (slot1Active ? '#e65100' : '#ddd') + ';border-radius:6px;cursor:pointer;background:' + (slot1Active ? '#fff3e0' : 'white') + ';min-height:55px;">' +
          '<div style="font-size:0.7rem;font-weight:700;color:#666;text-transform:uppercase;margin-bottom:0.2rem;">Prima metà</div>' +
          '<div style="font-weight:600;font-size:0.9rem;">' + slot1Html + '</div>' +
        '</div>' +
        '<div onclick="halfSetSlot(\'second\')" style="flex:1;padding:0.6rem;border:2px solid ' + (slot2Active ? '#e65100' : '#ddd') + ';border-radius:6px;cursor:pointer;background:' + (slot2Active ? '#fff3e0' : 'white') + ';min-height:55px;">' +
          '<div style="font-size:0.7rem;font-weight:700;color:#666;text-transform:uppercase;margin-bottom:0.2rem;">Seconda metà</div>' +
          '<div style="font-weight:600;font-size:0.9rem;">' + slot2Html + '</div>' +
        '</div>' +
      '</div>' +
      '<div style="font-size:0.75rem;font-weight:700;color:#666;text-transform:uppercase;margin-bottom:0.3rem;">Categorie</div>' +
      '<div style="display:flex;gap:0.3rem;overflow-x:auto;padding-bottom:0.4rem;margin-bottom:0.6rem;">' + catBtns + '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:0.4rem;">' + pizzaBtns + '</div>' +
    '</div>' +
    '<div style="padding:0.8rem 1.2rem;border-top:1px solid #eee;background:white;border-radius:0 0 8px 8px;">' +
      '<div style="font-size:1.1rem;font-weight:700;text-align:center;margin-bottom:0.6rem;color:' + (canConfirm ? '#e65100' : '#666') + ';">' + totalHtml + '</div>' +
      '<div style="display:flex;gap:0.5rem;">' +
        '<button type="button" onclick="closeHalfPicker()" style="background:#999;flex:1;padding:0.7rem;border:none;border-radius:4px;color:white;cursor:pointer;">Annulla</button>' +
        '<button type="button" onclick="confirmHalfOrder()" style="background:' + btnBg + ';flex:2;padding:0.7rem;border:none;border-radius:4px;color:white;cursor:pointer;font-weight:600;" ' + disabled + '>Aggiungi al carrello</button>' +
      '</div>' +
    '</div>';
}

function closeHalfPicker() {
  const m = document.getElementById('half-picker-modal');
  if (m) m.remove();
}

function confirmHalfOrder() {
  const size = halfPickerState.size;
  const firstId = halfPickerState.first;
  const secondId = halfPickerState.second;
  if (!firstId || !secondId) return alert('Seleziona due pizze.');
  const first = menuItems.find(m => m.id === firstId);
  const second = menuItems.find(m => m.id === secondId);
  const szA = (first.sizes||[]).find(s => s.size === size);
  const szB = (second.sizes||[]).find(s => s.size === size);
  if (!szA || !szB) return alert('Formato non disponibile per entrambe.');
  const total = Math.ceil((szA.price_cents + szB.price_cents) / 2);
  cart.push({ cartId: 'c_' + Date.now() + Math.random().toString(36).substr(2, 5), menuItem: first, secondMenuItem: second, size: size, sizePrice: total, quantity: 1, modifiers: [], notes: '' });
  closeHalfPicker();
  renderCart();
}

// ==== SUGGERIMENTO SLOT BASATO SU ZONA ====
let _suggestionTimer = null;

function updateSlotSuggestion() {
  if (_suggestionTimer) clearTimeout(_suggestionTimer);
  _suggestionTimer = setTimeout(_doUpdateSlotSuggestion, 300);
}

async function _doUpdateSlotSuggestion() {
  const el = document.getElementById('slot-suggestion');
  if (!el) return;
  if (orderType !== 'consegna') { el.style.display = 'none'; return; }
  const cid = document.getElementById('customer-select').value;
  if (!cid) { el.style.display = 'none'; return; }
  const customer = customers.find(c => String(c.id) === String(cid));
  if (!customer || !customer.zone_id) { el.style.display = 'none'; return; }
  try {
    const today = new Date().toISOString().slice(0, 10);
    const data = await API.get('/api/orders/nearby?date=' + today + '&zone_id=' + customer.zone_id);
    if (!data || data.total_orders === 0 || !data.suggested_slot) { el.style.display = 'none'; return; }
    const otherSlots = data.by_slot.filter(b => b.slot !== data.suggested_slot);
    let html = '<div style="background:#fff3e0; border-left:4px solid #ff9800; padding:0.8rem 1rem; border-radius:4px; font-size:0.9rem;">';
    html += '<div style="font-weight:700; color:#e65100; margin-bottom:0.3rem;">📦 Suggerimento zona</div>';
    html += '<div>Nella stessa zona ci sono già <strong>' + data.suggested_count + ' ordini</strong> alle <strong>' + data.suggested_slot + '</strong>.';
    if (otherSlots.length > 0) {
      const othersStr = otherSlots.map(b => b.slot + ' (' + b.count + ')').join(', ');
      html += ' Altri slot: ' + othersStr + '.';
    }
    html += '</div>';
    html += '<button type="button" onclick="applySuggestedSlot(\'' + data.suggested_slot + '\')" style="margin-top:0.5rem; background:#e65100; padding:0.4rem 0.9rem; font-size:0.85rem;">Usa ' + data.suggested_slot + '</button>';
    html += '</div>';
    el.innerHTML = html;
    el.style.display = 'block';
  } catch (err) { el.style.display = 'none'; }
}

function applySuggestedSlot(time) {
  const slot = timeSlots.find(x => x.time === time);
  if (!slot) { showMessage('⚠️ Slot ' + time + ' non più disponibile.', 'error'); return; }
  selectSlot(time);
}

// ==== GEO / AUTOCOMPLETE ====
let _acTimer = null;
let _deliveryCoords = null;

function initDeliveryAutocomplete() {
  console.log('[DBG] initDeliveryAutocomplete');
  const inp = document.getElementById('delivery-address');
  if (!inp) return;
  const wrap = document.getElementById('delivery-address-wrap');
  const box = document.getElementById('delivery-address-suggestions');
  if (!box) return;
  inp.addEventListener('input', (e) => {
    _deliveryCoords = null;
    const q = e.target.value.trim();
    if (_acTimer) clearTimeout(_acTimer);
    if (q.length < 3) { box.innerHTML = ''; box.style.display = 'none'; return; }
    _acTimer = setTimeout(() => _doAutocomplete(q), 350);
  });
  inp.addEventListener('blur', () => {
    setTimeout(async () => {
      const q = inp.value.trim();
      if (!q || _deliveryCoords) return;
      try {
        const r = await API.get('/api/geo/search?q=' + encodeURIComponent(q) + '&limit=1');
        if (r && r.results && r.results.length > 0) { _deliveryCoords = { lat: r.results[0].lat, lng: r.results[0].lng }; updateNearbyBanner(); }
      } catch(e) {}
    }, 200);
  });
  document.addEventListener('click', (e) => {
    if (wrap && !wrap.contains(e.target)) { box.innerHTML = ''; box.style.display = 'none'; }
  });
}

async function _doAutocomplete(q) {
  const box = document.getElementById('delivery-address-suggestions');
  try {
    const r = await API.get('/api/geo/search?q=' + encodeURIComponent(q) + '&limit=6');
    if (!r || !r.results || r.results.length === 0) { box.innerHTML = ''; box.style.display = 'none'; return; }
    window._lastAcResults = r.results;
    box.innerHTML = r.results.map((p, i) => '<div onclick="selectDeliveryAddress(' + i + ')" style="padding:0.5rem; border-bottom:1px solid #eee; cursor:pointer; font-size:0.9rem;">' + escapeHtml(p.label) + '</div>').join('');
    box.style.display = 'block';
  } catch(e) { box.style.display = 'none'; }
}

function selectDeliveryAddress(idx) {
  const results = window._lastAcResults;
  if (!results || !results[idx]) return;
  const p = results[idx];
  document.getElementById('delivery-address').value = p.label;
  _deliveryCoords = { lat: p.lat, lng: p.lng };
  console.log('[DBG] selectDeliveryAddress', p.label, _deliveryCoords);
  const box = document.getElementById('delivery-address-suggestions');
  box.innerHTML = ''; box.style.display = 'none';
  updateNearbyBanner();
}

async function updateNearbyBanner() {
  console.log('[DBG] updateNearbyBanner called, orderType=', orderType, '_deliveryCoords=', _deliveryCoords, 'selectedSlot=', selectedSlot ? selectedSlot.time : null);
  const banner = document.getElementById('nearby-banner');
  if (!banner) return;
  if (orderType !== 'consegna') { banner.style.display = 'none'; return; }

  // Auto-geocode: se mancano le coordinate, prova a geocodificare l'indirizzo digitato
  if (!_deliveryCoords) {
    const addrEl = document.getElementById('delivery-address');
    const addr = addrEl ? addrEl.value.trim() : '';
    if (addr && addr.length >= 5) {
      try {
        const r = await API.get('/api/geo/search?q=' + encodeURIComponent(addr) + '&limit=1');
        if (r && r.results && r.results.length > 0) {
          _deliveryCoords = { lat: r.results[0].lat, lng: r.results[0].lng };
        }
      } catch(e) {}
    }
  }
  if (!_deliveryCoords) { banner.style.display = 'none'; return; }

  const slotDate = selectedSlot ? selectedSlot.scheduled_for.substring(0, 10) : new Date().toISOString().slice(0, 10);
  console.log('[nearby] coords=', _deliveryCoords, 'selectedSlot=', selectedSlot ? selectedSlot.time : 'null', 'date=', slotDate);

  if (selectedSlot) {
    try {
      const data = await API.get('/api/orders/nearby-coords?lat=' + _deliveryCoords.lat + '&lng=' + _deliveryCoords.lng + '&date=' + slotDate + '&slot=' + selectedSlot.time + '&radius=800');
      if (!data || !data.orders || data.orders.length === 0) { banner.style.display = 'none'; return; }
      const count = data.orders.length;
      const closest = data.orders[0];
      banner.innerHTML = '<div style="background:#e3f2fd; border-left:4px solid #1976d2; padding:0.8rem 1rem; border-radius:4px; font-size:0.9rem;"><div style="font-weight:700; color:#1565c0; margin-bottom:0.3rem;">📍 ' + count + ' consegne vicine in questa fascia (' + selectedSlot.time + ')</div><div>Il più vicino: <strong>' + escapeHtml(closest.customer || closest.address) + '</strong> a ' + closest.distance_m + 'm. Puoi abbinarle allo stesso fattorino.</div></div>';
      banner.style.display = 'block';
    } catch(e) { banner.style.display = 'none'; }
    return;
  }

  try {
    const data = await API.get('/api/orders/suggest-slot?lat=' + _deliveryCoords.lat + '&lng=' + _deliveryCoords.lng + '&date=' + slotDate + '&radius=1500');
    console.log('[nearby] suggest-slot response=', data);
    if (!data || !data.suggested_slot) { banner.style.display = 'none'; return; }
    const slot = data.suggested_slot;
    const cnt = data.suggested_count;
    const dist = data.suggested_avg_distance_m;
    const distTxt = dist !== null ? ' (media ' + dist + 'm)' : '';
    banner.innerHTML = '<div style="background:#e8f5e9; border-left:4px solid #2e7d32; padding:0.8rem 1rem; border-radius:4px; font-size:0.9rem;"><div style="font-weight:700; color:#2e7d32; margin-bottom:0.3rem;">🎯 Fascia suggerita: ' + slot + '</div><div>Ci sono già <strong>' + cnt + ' consegne</strong> nella stessa zona' + distTxt + '. Usare la stessa fascia rende il giro del fattorino più efficiente.</div><button type="button" onclick="applySuggestedSlot(\'' + slot + '\')" style="margin-top:0.5rem; background:#2e7d32; padding:0.5rem 1rem; font-size:0.85rem;">Usa ' + slot + '</button></div>';
    banner.style.display = 'block';
  } catch(e) { console.log('[nearby] errore', e); banner.style.display = 'none'; }
}
