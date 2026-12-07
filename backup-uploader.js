// backup-uploader.js — Cifratura AES-256-GCM + upload su Backblaze B2 (S3-compat).
// Design: se le credenziali B2 mancano, NON fallisce: ritorna { skipped: true }.
// Il backup locale in /data/backups/ resta valido in ogni caso.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { backupDatabase } = require('./lib-helpers');

const ENV = process.env;

function b2Config() {
  const { B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET, B2_ENDPOINT, BACKUP_PASSPHRASE } = ENV;
  if (!B2_KEY_ID || !B2_APPLICATION_KEY || !B2_BUCKET || !B2_ENDPOINT || !BACKUP_PASSPHRASE) return null;
  return {
    keyId: B2_KEY_ID,
    appKey: B2_APPLICATION_KEY,
    bucket: B2_BUCKET,
    endpoint: B2_ENDPOINT.startsWith('http') ? B2_ENDPOINT : 'https://' + B2_ENDPOINT,
    passphrase: BACKUP_PASSPHRASE
  };
}

// AES-256-GCM con salt+IV random. Formato: [salt 32B][iv 12B][authTag 16B][ciphertext]
function encryptFile(plainPath, passphrase, outPath) {
  const plaintext = fs.readFileSync(plainPath);
  const salt = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  fs.writeFileSync(outPath, Buffer.concat([salt, iv, authTag, ciphertext]));
  return outPath;
}

function decryptFile(encPath, passphrase, outPath) {
  const buf = fs.readFileSync(encPath);
  const salt = buf.subarray(0, 32);
  const iv = buf.subarray(32, 44);
  const authTag = buf.subarray(44, 60);
  const ciphertext = buf.subarray(60);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  fs.writeFileSync(outPath, plain);
  return outPath;
}

async function uploadToB2(localEncPath, remoteKey, cfg) {
  const client = new S3Client({
    endpoint: cfg.endpoint,
    region: 'auto',
    forcePathStyle: true,
    credentials: { accessKeyId: cfg.keyId, secretAccessKey: cfg.appKey }
  });
  await client.send(new PutObjectCommand({
    Bucket: cfg.bucket,
    Key: remoteKey,
    Body: fs.createReadStream(localEncPath),
    ContentType: 'application/octet-stream'
  }));
}

async function backupAndUpload() {
  const local = backupDatabase();
  const cfg = b2Config();
  if (!cfg) {
    console.log('[backup-b2] SKIP: credenziali B2 non configurate (backup locale OK: ' + local.path + ')');
    return { local, uploaded: false, skipped: true };
  }

  const baseName = path.basename(local.path);
  const datePart = new Date().toISOString().slice(0, 10);
  const remoteKey = `backups/${datePart}/${baseName}.enc`;
  const tmpEnc = path.join('/tmp', baseName + '.enc');

  try {
    encryptFile(local.path, cfg.passphrase, tmpEnc);
    await uploadToB2(tmpEnc, remoteKey, cfg);
    console.log(`[backup-b2] OK: ${remoteKey} (${(fs.statSync(tmpEnc).size/1024).toFixed(1)} KB)`);
    return { local, uploaded: true, remoteKey };
  } catch (e) {
    console.error('[backup-b2] ERRORE:', e.message);
    return { local, uploaded: false, error: e.message };
  } finally {
    try { if (fs.existsSync(tmpEnc)) fs.unlinkSync(tmpEnc); } catch (_) {}
  }
}

module.exports = { backupAndUpload, encryptFile, decryptFile };

// CLI: node backup-uploader.js                -> backup + upload
// CLI: node backup-uploader.js decrypt <in> <out>  -> decifra (per restore)
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] === 'decrypt') {
    const pass = process.env.BACKUP_PASSPHRASE;
    if (!pass) { console.error('BACKUP_PASSPHRASE mancante'); process.exit(1); }
    decryptFile(args[1], pass, args[2]);
    console.log('Decifrato:', args[2]);
    process.exit(0);
  }
  backupAndUpload().then(r => {
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.uploaded || r.skipped ? 0 : 1);
  });
}
