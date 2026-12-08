const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const CSV_FILE = process.argv[2] || 'menu-data.csv';
const db = new Database(DB_FILE);

// Costi stimati €/kg (o /pz per uova)
const COSTI = {
  'Pomodoro': 2, 'Mozzarella': 8, 'Mozzarella di Bufala': 12, 'Provola Affumicata': 10,
  'Gorgonzola': 12, 'Grana Padano': 15, 'Prosciutto Cotto': 12, 'Prosciutto Crudo': 20,
  'Carciofini': 8, 'Funghi Champignon': 6, 'Funghi Porcini': 25, 'Olive': 6,
  'Würstel': 8, 'Patatine': 3, 'Salame Piccante': 12, 'Cipolletta': 2,
  'Cipolla Rossa Caramellata': 3, 'Peperoncino': 10, 'Olio EVO': 10, 'Basilico': 20,
  'Uovo': 5, 'Melanzane Fritte': 4, 'Ricotta Salata': 12, 'Crema di Pistacchio': 30,
  'Mortadella': 15, 'Granella di Pistacchio': 40, 'Rucola': 10, 'Tonno': 20,
  'Bresaola': 30, 'Ciliegino': 4, 'Crema di Zucca': 8, 'Patate al Forno': 2,
  'Speck': 18, 'Mandorle': 15, 'Rosmarino': 20, 'Salsiccia': 10, 'Peperoni Fritti': 6,
  'Noci': 12, 'Pesto di Basilico': 15, 'Salmone': 25, 'Zucchine Grigliate': 3,
  'Melanzane Grigliate': 3, 'Peperoni Grigliati': 5, 'Friarielli': 8,
  'Scorza di Limone': 5, 'Pere': 3, 'Miele': 10, 'Acciughe': 15, 'Spinaci': 4,
  'Nutella': 10, 'Zucchero a Velo': 5, 'Passata di Pomodoro': 2, 'Bocconcini di Mozzarella Fiordilatte': 9,
  'Maionese': 5, 'Ketchup': 4, 'Basilico Fresco': 20, 'Frittelle': 5
};
// Quantità standard per pizza normale (grammi; per Uovo è pezzi)
const QTY = {
  'Pomodoro': 80, 'Mozzarella': 100, 'Mozzarella di Bufala': 100, 'Provola Affumicata': 50,
  'Gorgonzola': 50, 'Grana Padano': 30, 'Prosciutto Cotto': 60, 'Prosciutto Crudo': 60,
  'Carciofini': 40, 'Funghi Champignon': 50, 'Funghi Porcini': 30, 'Olive': 30,
  'Würstel': 50, 'Patatine': 50, 'Salame Piccante': 50, 'Cipolletta': 30,
  'Cipolla Rossa Caramellata': 40, 'Peperoncino': 5, 'Olio EVO': 10, 'Basilico': 5,
  'Uovo': 1, 'Melanzane Fritte': 60, 'Ricotta Salata': 40, 'Crema di Pistacchio': 40,
  'Mortadella': 50, 'Granella di Pistacchio': 10, 'Rucola': 20, 'Tonno': 50,
  'Bresaola': 50, 'Ciliegino': 60, 'Crema di Zucca': 80, 'Patate al Forno': 80,
  'Speck': 50, 'Mandorle': 20, 'Rosmarino': 2, 'Salsiccia': 60, 'Peperoni Fritti': 50,
  'Noci': 20, 'Pesto di Basilico': 50, 'Salmone': 50, 'Zucchine Grigliate': 50,
  'Melanzane Grigliate': 50, 'Peperoni Grigliati': 50, 'Friarielli': 60,
  'Scorza di Limone': 2, 'Pere': 50, 'Miele': 15, 'Acciughe': 30, 'Spinaci': 60,
  'Nutella': 60, 'Zucchero a Velo': 5, 'Passata di Pomodoro': 80, 'Bocconcini di Mozzarella Fiordilatte': 100,
  'Maionese': 20, 'Ketchup': 20, 'Basilico Fresco': 5, 'Frittelle': 100
};

function getOrCreateIngredient(name) {
  const ex = db.prepare('SELECT id FROM ingredients WHERE restaurant_id = 1 AND name = ?').get(name);
  if (ex) return ex.id;
  const unit = name === 'Uovo' ? 'pz' : 'g';
  const costEuro = COSTI[name] || 10;
  const costCents = name === 'Uovo' ? Math.round(costEuro * 100) : Math.round(costEuro * 100);
  const i = db.prepare(`INSERT INTO ingredients (restaurant_id, name, unit, cost_per_unit_cents, low_stock_threshold, yield_percent) VALUES (1, ?, ?, ?, 1000, 100)`).run(name, unit, costCents);
  console.log(`   + ingrediente: ${name} (${unit}, ${costEuro}€/${unit === 'pz' ? 'pz' : 'kg'})`);
  return i.lastInsertRowid;
}

function getOrCreateCategory(name) {
  if (!name) return null;
  const ex = db.prepare('SELECT id FROM categories WHERE restaurant_id = 1 AND name = ?').get(name);
  if (ex) return ex.id;
  const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories').get().m;
  const i = db.prepare('INSERT INTO categories (restaurant_id, name, sort_order) VALUES (1, ?, ?)').run(name, max + 1);
  console.log(`   + categoria: ${name}`);
  return i.lastInsertRowid;
}

function upsertMenuItem(name, description, categoryId, priceCents) {
  const ex = db.prepare('SELECT id FROM menu_items WHERE restaurant_id = 1 AND name = ?').get(name);
  if (ex) {
    db.prepare('UPDATE menu_items SET description = ?, category_id = ?, price_cents = ?, is_available = 1, is_archived = 0 WHERE id = ?').run(description, categoryId, priceCents, ex.id);
    return ex.id;
  }
  const i = db.prepare(`INSERT INTO menu_items (restaurant_id, name, description, category_id, price_cents) VALUES (1, ?, ?, ?, ?)`).run(name, description, categoryId, priceCents);
  return i.lastInsertRowid;
}

function upsertSize(menuItemId, size, priceCents) {
  const ex = db.prepare('SELECT id FROM menu_item_sizes WHERE menu_item_id = ? AND size = ?').get(menuItemId, size);
  if (ex) db.prepare('UPDATE menu_item_sizes SET price_cents = ? WHERE id = ?').run(priceCents, ex.id);
  else db.prepare('INSERT INTO menu_item_sizes (restaurant_id, menu_item_id, size, price_cents) VALUES (1, ?, ?, ?)').run(menuItemId, size, priceCents);
}

function upsertRecipe(menuItemId, ingredientsStr) {
  db.prepare('DELETE FROM recipe_items WHERE menu_item_id = ?').run(menuItemId);
  if (!ingredientsStr || ingredientsStr.trim() === '') return;
  const ins = db.prepare('INSERT INTO recipe_items (restaurant_id, menu_item_id, ingredient_id, quantity) VALUES (1, ?, ?, ?)');
  const parts = ingredientsStr.split(';').map(s => s.trim()).filter(Boolean);
  for (const p of parts) {
    const [nameRaw, qtyRaw] = p.split(':').map(s => s.trim());
    if (!nameRaw) continue;
    const ingId = getOrCreateIngredient(nameRaw);
    const qty = parseFloat(qtyRaw) || QTY[nameRaw] || 50;
    ins.run(menuItemId, ingId, Math.round(qty));
  }
}

// Parser CSV semplice (gestisce virgole tra virgolette)
function parseCSVLine(line) {
  const out = []; let cur = ''; let inQ = false;
  for (const ch of line) {
    if (ch === '"') { inQ = !inQ; continue; }
    if (ch === ',' && !inQ) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

(async () => {
  if (!fs.existsSync(CSV_FILE)) { console.error('File non trovato:', CSV_FILE); process.exit(1); }
  const lines = fs.readFileSync(CSV_FILE, 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#'));
  const header = parseCSVLine(lines[0]);
  console.log('Header:', header.join('|'));
  let count = 0;
  for (const line of lines.slice(1)) {
    const row = parseCSVLine(line);
    if (row.length < 7) continue;
    const [catName, name, descr, pBaby, pNormale, pMaxi, pTeglia, allergStr, ingStr] = row;
    const pn = Math.round(parseFloat(pNormale) * 100);
    if (isNaN(pn)) { console.error('Prezzo normale non valido per', name); continue; }
    console.log(`\n> ${name}`);
    const catId = catName ? getOrCreateCategory(catName) : null;
    const itemId = upsertMenuItem(name, descr || null, catId, pn);
    // Formati: se maxi o teglia sono presenti => pizza multi-formato. Altrimenti solo normale.
    upsertSize(itemId, 'normale', pn);
    const isMulti = pMaxi || pTeglia;
    if (isMulti) {
      const pb = pBaby ? Math.round(parseFloat(pBaby) * 100) : Math.round(pn / 2);
      if (!isNaN(pb)) upsertSize(itemId, 'baby', pb);
      if (pMaxi) { const pm = Math.round(parseFloat(pMaxi) * 100); if (!isNaN(pm)) upsertSize(itemId, 'maxi', pm); }
      if (pTeglia) { const pt = Math.round(parseFloat(pTeglia) * 100); if (!isNaN(pt)) upsertSize(itemId, 'teglia', pt); }
    }
    // Allergeni
    if (allergStr && allergStr.trim()) {
      try {
        db.prepare('UPDATE menu_items SET allergens = ? WHERE id = ?').run(allergStr, itemId);
      } catch (e) { console.log('   (allergeni: colonna non esiste, skip)'); }
    }
    // Ricetta
    if (ingStr && ingStr.trim()) upsertRecipe(itemId, ingStr);
    count++;
  }
  console.log(`\n✅ Import completato: ${count} piatti`);
  db.close();
})();
