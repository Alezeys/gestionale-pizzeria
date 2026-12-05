const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'pizzeria.db');

const db = new Database(DB_FILE);
const newPassword = crypto.randomBytes(12).toString('base64url').substring(0, 16);
const hash = bcrypt.hashSync(newPassword, 10);
const r = db.prepare("UPDATE users SET password_hash = ? WHERE username = 'admin'").run(hash);
if (r.changes === 0) { console.error('❌ admin non trovato in ' + DB_FILE); process.exit(1); }
db.prepare("DELETE FROM sessions").run();

console.log('');
console.log('============================================');
console.log('  PASSWORD ADMIN AGGIORNATA');
console.log('  DB: ' + DB_FILE);
console.log('============================================');
console.log('  Username: admin');
console.log('  Password: ' + newPassword);
console.log('============================================');
db.close();
