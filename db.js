// db.js — Connessione unica e condivisa al database.
// In locale usa ./pizzeria.db; in produzione (Render) usa DB_PATH da env.
const path = require('path');
const Database = require('better-sqlite3');

const DB_FILE = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'pizzeria.db');

// Assicura che la cartella esista (utile su Render dove DB_PATH=/data/pizzeria.db)
const fs = require('fs');
const dir = path.dirname(DB_FILE);
if (!fs.existsSync(dir)) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* silenzioso */ }
}

const db = new Database(DB_FILE);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL'); // WAL migliora concorrenza e crash-safety

console.log(`[db] Database: ${DB_FILE}`);

module.exports = db;
