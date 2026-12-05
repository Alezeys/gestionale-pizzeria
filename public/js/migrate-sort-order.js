const path = require('path');
const Database = require('better-sqlite3');
const db = new Database(path.join(__dirname, 'pizzeria.db'));

const cols = db.prepare("PRAGMA table_info(categories)").all();
if (!cols.some(c => c.name === 'sort_order')) {
  console.log("🛠️ Aggiunta della colonna 'sort_order'...");
  db.exec("ALTER TABLE categories ADD COLUMN sort_order INTEGER DEFAULT 0");
  
  const cats = db.prepare("SELECT id, name FROM categories").all();
  const update = db.prepare("UPDATE categories SET sort_order = ? WHERE id = ?");
  let order = 0;

  // Mettiamo "Pizze" per prima
  const pizze = cats.find(c => c.name.toLowerCase().includes('pizze'));
  if (pizze) update.run(order++, pizze.id);

  // Poi tutte le altre in ordine alfabetico (che è l'ordine attuale)
  for (const c of cats) {
    if (!pizze || c.id !== pizze.id) update.run(order++, c.id);
  }
  console.log("✅ Colonna aggiunta e categorie ordinate. 'Pizze' è la prima.");
} else {
  console.log("✅ La colonna 'sort_order' esiste già.");
}
db.close();