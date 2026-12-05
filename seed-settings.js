// seed-settings.js
// Inserisce le impostazioni di default. Sicuro da rilanciare:
// INSERT OR IGNORE non tocca i valori già presenti.

const db = require('./db');

const defaults = [
  // --- Identità della pizzeria ---
  ['nome_pizzeria',        'Da Mario'],
  ['telefono_pizzeria',    ''],
  ['indirizzo_pizzeria',   ''],
  ['messaggio_pie_pagina', 'Grazie e a presto! 🍕'],

  // --- Colori (codici esadecimali) ---
  ['colore_principale',    '#d32f2f'],  // rosso
  ['colore_secondario',    '#ffffff'],  // bianco
  ['colore_testo',         '#222222'],  // grigio scuro

  // --- Interruttori (1 = attivo, 0 = disattivo) ---
  ['consegne_attive',      '1'],
  ['asporto_attivo',       '1'],
  ['al_tavolo_attivo',     '0'],

  // --- Valuta ---
  ['valuta',               '€'],
];

const insert = db.prepare(`
  INSERT OR IGNORE INTO settings (restaurant_id, key, value)
  VALUES (1, ?, ?)
`);

let added = 0;
for (const [key, value] of defaults) {
  const info = insert.run(key, value);
  if (info.changes > 0) added++;
}

const total = db.prepare('SELECT COUNT(*) AS c FROM settings WHERE restaurant_id = 1').get().c;
console.log(`✅ Aggiunte ${added} impostazioni nuove. Totale in archivio: ${total}.`);
db.close();