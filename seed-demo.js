// seed-demo.js
// Inserisce 2 clienti e 2 fattorini di prova, solo se le tabelle sono vuote.
const db = require('./db');

const clienti = [
  { name: 'Luca Bianchi', phone: '3331112233', address: 'Via Roma 10, Milano' },
  { name: 'Anna Verdi',   phone: '3334445566', address: 'Corso Italia 25, Milano' },
];

const fattorini = [
  { name: 'Marco Rossi',  phone: '3401112233' },
  { name: 'Giulia Neri',  phone: '3404445566' },
];

const cCount = db.prepare('SELECT COUNT(*) AS c FROM customers').get().c;
if (cCount === 0) {
  const ins = db.prepare('INSERT INTO customers (restaurant_id, name, phone, address) VALUES (1, ?, ?, ?)');
  for (const c of clienti) ins.run(c.name, c.phone, c.address);
  console.log(`✅ Inseriti ${clienti.length} clienti.`);
} else {
  console.log(`⚠️  Clienti già presenti (${cCount}), nessun inserimento.`);
}

const dCount = db.prepare('SELECT COUNT(*) AS c FROM drivers').get().c;
if (dCount === 0) {
  const ins = db.prepare('INSERT INTO drivers (restaurant_id, name, phone) VALUES (1, ?, ?)');
  for (const d of fattorini) ins.run(d.name, d.phone);
  console.log(`✅ Inseriti ${fattorini.length} fattorini.`);
} else {
  console.log(`⚠️  Fattorini già presenti (${dCount}), nessun inserimento.`);
}

db.close();