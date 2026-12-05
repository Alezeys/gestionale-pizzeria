const { backupAndUpload } = require('./backup-uploader');
const schedule = require('node-schedule');

// Backup ogni giorno alle 03:00 (ora locale del server)
// 1. backup locale in /data/backups/
// 2. se B2 configurato: cifra AES-256-GCM e carica su B2
schedule.scheduleJob('0 3 * * *', async () => {
  try {
    const r = await backupAndUpload();
    if (r.uploaded)     console.log('[backup] OK locale+B2: ' + r.remoteKey);
    else if (r.skipped) console.log('[backup] OK locale (B2 non configurato)');
    else                console.error('[backup] locale OK ma B2 fallito: ' + r.error);
  } catch (e) {
    console.error('[backup] ERRORE:', e.message);
  }
});

console.log('📅 Scheduler backup attivo (ogni giorno alle 03:00, locale + B2 se configurato).');
