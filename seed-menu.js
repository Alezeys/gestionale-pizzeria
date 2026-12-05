// seed-menu.js
// Inserisce alcuni piatti di esempio. Sicuro: se il menu
// non è vuoto, si ferma senza duplicare nulla.

const db = require('./db');

const count = db.prepare('SELECT COUNT(*) AS c FROM menu_items').get().c;
if (count > 0) {
  console.log(`⚠️  Il menu contiene già ${count} piatti. Nessun inserimento.`);
  db.close();
  return;
}

const items = [
  { name: 'Margherita',       description: 'Pomodoro, mozzarella, basilico',            price_cents:  650, category: 'Pizze' },
  { name: 'Marinara',         description: 'Pomodoro, aglio, origano',                  price_cents:  550, category: 'Pizze' },
  { name: 'Diavola',          description: 'Pomodoro, mozzarella, salame piccante',     price_cents:  750, category: 'Pizze' },
  { name: 'Quattro Formaggi', description: 'Mozzarella, gorgonzola, fontina, parmigiano', price_cents: 850, category: 'Pizze' },
  { name: 'Coca-Cola 33cl',   description: 'Lattina',                                   price_cents:  300, category: 'Bevande' },
  { name: 'Acqua 50cl',       description: 'Bottiglietta',                              price_cents:  150, category: 'Bevande' },
  { name: 'Tiramisù',         description: 'Dolce della casa',                          price_cents:  450, category: 'Dolci' },
];

const insert = db.prepare(`
  INSERT INTO menu_items (name, description, price_cents, category, restaurant_id)
  VALUES (?, ?, ?, ?, 1)
`);

for (const it of items) {
  insert.run(it.name, it.description, it.price_cents, it.category);
}

console.log(`✅ Inseriti ${items.length} piatti nel menu.`);
db.close();