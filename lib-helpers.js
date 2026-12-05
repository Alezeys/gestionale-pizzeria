// lib-helpers.js — Helper per backup, logging
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DB_FILE = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'pizzeria.db');
const BACKUPS_DIR = process.env.DB_PATH
  ? path.join(path.dirname(path.resolve(process.env.DB_PATH)), 'backups')
  : path.join(__dirname, 'backups');

function backupDatabase() {
  if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const dest = path.join(BACKUPS_DIR, `pizzeria-${timestamp}.db`);

  const db = new Database(DB_FILE);
  try {
    db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
    const size = fs.statSync(dest).size;
    db.prepare(`INSERT INTO backup_log (restaurant_id, file_path, file_size) VALUES (1, ?, ?)`).run(dest, size);
    const all = fs.readdirSync(BACKUPS_DIR).filter(f => f.startsWith('pizzeria-')).sort();
    while (all.length > 7) { const old = all.shift(); try { fs.unlinkSync(path.join(BACKUPS_DIR, old)); } catch (e) {} }
    return { path: dest, size };
  } finally {
    db.close();
  }
}

function log(db, level, category, message, details) {
  try {
    db.prepare(`INSERT INTO app_logs (restaurant_id, level, category, message, details) VALUES (1, ?, ?, ?, ?)`)
      .run(level, category, String(message).slice(0, 500), details ? JSON.stringify(details).slice(0, 2000) : null);
  } catch (e) { /* silenzioso */ }
}

module.exports = { backupDatabase, log };
