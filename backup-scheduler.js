const { backupDatabase } = require('./lib-helpers');
const schedule = require('node-schedule');

// Backup ogni giorno alle 03:00 (ora locale del server)
schedule.scheduleJob('0 3 * * *', () => {
  try {
    const r = backupDatabase();
    console.log(`[backup] OK: ${r.path} (${(r.size/1024).toFixed(1)} KB)`);
  } catch (e) {
    console.error('[backup] ERRORE:', e.message);
  }
});

console.log('📅 Scheduler backup attivo (ogni giorno alle 03:00).');
