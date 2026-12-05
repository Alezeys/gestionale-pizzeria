// migrate-categories.js
// Migrazione una tantum: aggiunge category_id a menu_items (se manca)
// e trasferisce i vecchi valori testuali nella nuova tabella categories.

const path = require('path');
const Database = require('better-sqlite3');

const db = new Database(path.join(__dirname, 'pizzeria.db'));
db.pragma('foreign_keys = ON');

// 1. Che colonne ha menu_items adesso?
const cols = db.prepare(`PRAGMA table_info(menu_items)`).all();
const hasCategoryId  = cols.some(c => c.name === 'category_id');
const hasOldCategory = cols.some(c => c.name === 'category');

console.log('📋 Colonne attuali di menu_items:');
console.log('   ' + cols.map(c => c.name).join(', '));
console.log('');

// 2. Se manca category_id, la aggiungiamo
if (!hasCategoryId) {
  console.log('➕ Aggiungo la colonna category_id a menu_items...');
  db.exec(`ALTER TABLE menu_items ADD COLUMN category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL`);
  console.log('✅ Colonna aggiunta.');
} else {
  console.log('✅ La colonna category_id esiste già.');
}

// 3. Se c'è ancora la vecchia colonna di testo, migriamo i dati
if (hasOldCategory) {
  console.log('');
  console.log('🔄 Migro i valori dalla vecchia colonna "category" a categories...');
  const oldCats = db.prepare(`SELECT DISTINCT category FROM menu_items WHERE category IS NOT NULL AND category != ''`).all();
  
  const insertCat = db.prepare(`INSERT OR IGNORE INTO categories (restaurant_id, name) VALUES (1, ?)`);
  const getCat    = db.prepare(`SELECT id FROM categories WHERE restaurant_id = 1 AND name = ?`);
  const updateItem = db.prepare(`UPDATE menu_items SET category_id = ? WHERE category = ?`);

  const migrate = db.transaction(() => {
    for (const row of oldCats) {
      insertCat.run(row.category);
      const cat = getCat.get(row.category);
      if (cat) updateItem.run(cat.id, row.category);
    }
  });
  migrate();
  console.log(`✅ Migrate ${oldCats.length} categorie: ${oldCats.map(r => r.category).join(', ')}`);
}

// 4. Report finale
console.log('');
const count = db.prepare(`SELECT COUNT(*) AS c FROM menu_items`).get().c;
const catCount = db.prepare(`SELECT COUNT(*) AS c FROM categories`).get().c;
console.log(`📊 Piatti in database: ${count}`);
console.log(`📊 Categorie in database: ${catCount}`);

const sample = db.prepare(`SELECT name, category_id FROM menu_items LIMIT 5`).all();
if (sample.length) {
  console.log('');
  console.log('👀 Anteprima piatti:');
  for (const r of sample) console.log(`   - ${r.name} (category_id: ${r.category_id ?? 'NULL'})`);
}

db.close();
console.log('');
console.log('🎉 Migrazione completata. Ora puoi riavviare il server.');