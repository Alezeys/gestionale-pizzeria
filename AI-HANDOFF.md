# HANDOFF — Gestionale Pizzeria (per nuovo consulente AI)

Sei un Senior Full-Stack Engineer. Stai continuando un progetto già avviato da un altro consulente. Leggi tutto prima di toccare codice.

## Contesto business
Cliente: titolare di pizzeria italiana, **zero esperienza di codice**. Gestionale per pizzeria singola (takeaway + delivery), progettato per evolvere in franchising (multi-tenant via `restaurant_id` in ogni tabella).

## Stack
- Backend: Node.js + Express 5
- DB: SQLite (`better-sqlite3`), WAL mode, `pizzeria.db` locale o `/data/pizzeria.db` in produzione
- Frontend: HTML/CSS/JS puro, no framework, no build tools
- Sessioni: `express-session` + `better-sqlite3-session-store`
- Auth: `bcryptjs`
- Backup: `node-schedule` (giornaliero 03:00)
- Dev: GitHub Codespaces
- Deploy: Fly.io (regione `mxp` Milano, volume `/data`, 512MB)

## File critici
- `server.js` — backend principale (RIPARATO di recente)
- `db.js` — connessione DB (rispetta `DB_PATH`)
- `init-db.js` — bootstrap DB idempotente
- `schema.sql` — schema base
- `lib-helpers.js` — backup + log
- `backup-scheduler.js` — scheduler backup
- `public/*.html` + `public/js/*.js` — frontend
- `Dockerfile`, `fly.toml` — deploy

## Regole di lavoro (IMPORTANTISSIME)
1. Cliente non tecnico: NON dare pezzi di codice da incollare in punti specifici.
2. Dai SEMPRE comandi terminale completi che riscrivono interi file con `cat > file << 'EOF' ... EOF`.
3. Fai backup `.bak` prima di ogni patch, verifica con `node --check`, ripristina se fallisce.
4. Le patch con `node -e` o `node << EOF` hanno rotto `server.js` 2 volte. Preferisci riscrittura completa. Se devi patchare, dividi in blocchi piccoli (max 30 righe).
5. Il terminale di Codespaces "impasta" i paste > 50 righe. Dividi sempre in pezzi.
6. Avvia il server con `nohup node server.js > /tmp/server.log 2>&1 &` per non occupare il terminale.

## Cosa funziona (verificato)
- **DB**: 18 tabelle (`app_logs`, `backup_log`, `cash_shifts`, `categories`, `customers`, `drivers`, `ingredients`, `menu_items`, `order_item_modifiers`, `order_items`, `orders`, `payments`, `recipe_items`, `sessions`, `settings`, `users`, `webhook_events`, `whatsapp_messages`)
- **Auth**: login/logout/ruoli (`admin`, `cassa`, `cucina`, `fattorino`), home con card per ruolo
- **Menù**: CRUD piatti, categorie ordinabili, ricette con unità (g/ml/pz), margine lordo
- **Magazzino**: ingredienti con costo, scorte (kg/L UI, g/ml interni), soglia allarme, scarico automatico
- **Nuovo Ordine**: slot orari 15min con capienza e colori (verde/giallo/rosso), ricerca cliente live, personalizzazioni (extra/rimozioni con prezzo), telefono obbligatorio per consegne
- **Cucina**: 3 colonne, auto-refresh 5s, notifiche audio + flash + contatore titolo, badge orario
- **Cassa**: turni (apertura/chiusura + differenza), pagamenti (contanti/carta/satispay), rimborsi
- **Comande**: stazione stampa, layout termico 80mm
- **Clienti**: statistiche, badge "dormiente" >30gg, pulsante WhatsApp
- **Report**: incasso, food cost, margine %
- **Export CSV**: ordini + report 31gg
- **Utenti/Fattorini**: CRUD, ruoli, collegamento
- **Driver app**: vista mobile con Google Maps
- **Sicurezza**: bcrypt, sessioni su DB, ruoli per endpoint

## ⚠️ Cosa manca / da fare (roadmap)
1. **Reinserire `require('./backup-scheduler')` in cima a `server.js`** (attualmente manca, il backup automatico NON parte)
2. **Deploy su Fly.io**: `fly auth login`, `fly launch`, `fly volumes create pizzeria_data --size 1`, `fly deploy`
3. **Impostare `SESSION_SECRET`** come secret Fly: `fly secrets set SESSION_SECRET=...`
4. **Migrare dati al volume**: copiare `pizzeria.db` locale o rieseguire `init-db.js` + seed
5. **Test WhatsApp** (tabelle esistono, manca config Meta Business API)
6. **PWA**: sito installabile su telefono fattorino
7. **Cambio password `admin`** (oggi è `admin123`, da cambiare PRIMA del go-live)

## Come iniziare
1. Chiedi al cliente: `node --check server.js` e `cat /tmp/server.log`
2. Se il server non parte, ripristina la struttura standard (vedi `PROJECT-STATE.md`)
3. Verifica login `admin / admin123` dal browser
4. Procedi con la roadmap (parti dal punto 1: backup-scheduler)
