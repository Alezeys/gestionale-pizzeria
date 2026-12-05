# HANDOFF — Gestionale Pizzeria (Pizza Planet)

Continui un progetto avviato. Leggi tutto prima di toccare codice.

## Contesto business
Cliente: titolare pizzeria italiana, zero esperienza di codice. Gestionale pizzeria singola (takeaway+delivery), multi-tenant ready via `restaurant_id`.

## Stack
- Node.js 22 + Express 5
- SQLite `better-sqlite3` 13, WAL mode
- Frontend HTML/CSS/JS puro, no build
- Sessioni `express-session` + `better-sqlite3-session-store`
- Auth `bcryptjs`
- Backup `node-schedule` (03:00 ogni giorno)
- Dev: Codespaces (Node v24.22.2)
- Prod: Fly.io app `pizzaplanet-belpasso`, region `ams`, https://pizzaplanet-belpasso.fly.dev/

## Cosa è STATO FATTO (verificato in produzione)
1. `require('./backup-scheduler')` reinserito in `server.js` riga 7. Scheduler attivo.
2. `lib-helpers.js` riscritto per rispettare `process.env.DB_PATH`. Backup in `/data/backups/`.
3. `change-admin-password.js` riscritto per DB_PATH.
4. `Dockerfile` riscritto: `FROM node:22-slim` + `apt-get install python3 make g++ ca-certificates` (better-sqlite3 13 richiede Node>=22 e compilazione nativa).
5. `fly.toml` riscritto: `[build] dockerfile="Dockerfile"`, region `ams` (mxp non esiste più), `auto_stop_machines="off"`.
6. App Fly creata, volume `pizzeria_data` 1GB, SESSION_SECRET impostato, carta di credito aggiunta (sblocco trial 5min).
7. DB inizializzato, admin creato con password generata (nel password manager cliente — NON chiederla).
8. `public/js/menu.js` esteso: aggiunte `openCategoryModal`, `closeCategoryModal`, `renderCategoriesModal`, `saveCategory`, `editCategory`, `deleteCategory` (bug "categorie non creabili" risolto).
9. Tutti i `public/js/*.js` verificati sintatticamente, nessun troncamento.

## STATO PRODUZIONE
- Macchina `started`, region `ams`
- DB `/data/pizzeria.db` (volume persistente), 18 tabelle
- Backup manuale testato OK. Backup automatico attivo 03:00.
- Dati: 1 categoria "Antipasti", 1 piatto "Bruschetta" 5€, 0 ordini
- DB locale ha 10 piatti/3 categorie/10 ordini demo — NON migrati in prod

## BUG APERTO CRITICO (fix per primo)
`POST /api/orders` restituisce 500: `ReferenceError: TIPI_VALIDI is not defined` a `server.js:141`.
Endpoint inizia riga 138. Variabile mai dichiarata (pattern del bug categorie: codice perso in patch precedenti).

Fix probabile (prima di riga 138):
`const TIPI_VALIDI = ['asporto', 'consegna', 'al_tavolo'];`

PRIMA del fix: `sed -n '138,200p' server.js` per vedere l'intero endpoint e capire come usa TIPI_VALIDI (potrebbe servire anche `STATI_VALIDI`).

Dopo fix: node --check server.js, deploy, smoke test completo.

## SMOKE TEST 14 PUNTI (rieseguire dopo fix TIPI_VALIDI)
1. Menu -> crea categoria
2. Menu -> crea piatto in categoria
3. Menu -> ricetta + margine
4. Magazzino -> crea ingrediente
5. Nuovo Ordine -> asporto, slot futuro, 1 piatto  [FALLISCE per TIPI_VALIDI]
6. Cucina -> Inizia/Pronto/Completato
7. Cassa -> turno + incasso contanti + chiusura
8. Comande -> stampa singola
9. Ordini -> storico + CSV
10. Report -> data oggi
11. Clienti -> pagina (vuota)
12. Fattorini -> crea
13. Utenti -> crea utente cassa
14. Logout -> login cassa -> card cassa

## ROADMAP RESIDUA
1. Fix TIPI_VALIDI (sopra) - BLOCCA tutto
2. Smoke test 14 punti
3. Decisione A (produzione pulita) vs B (migrare demo) - chiedere cliente
4. PWA: manifest.json + service-worker.js + icon.svg + link HTML
5. WhatsApp: tabelle esistono, servono credenziali Meta Business API
6. PATCH /api/users/:id/password (cambio password da UI)
7. Dominio custom (opzionale)

## COMANDI UTILI
- Stato: `flyctl status -a pizzaplanet-belpasso`
- Log: `flyctl logs -a pizzaplanet-belpasso`
- SSH: `flyctl ssh console -a pizzaplanet-belpasso`
- Deploy: `flyctl deploy -a pizzaplanet-belpasso`
- Backup manuale: `flyctl ssh console -C "node -e \"require('./lib-helpers').backupDatabase()\"" -a pizzaplanet-belpasso`

## REGOLE (dal HANDOFF originale)
1. Cliente non tecnico: comandi completi `cat > file << 'EOF'`, mai pezzi da incollare a mano.
2. Backup `.bak` prima di ogni patch, `node --check` dopo, ripristina se fallisce.
3. MAI patch con `node -e` (ha rotto server.js 2 volte, menu.js 1 volta).
4. Codespaces impasta paste > 50 righe. Dividi in pezzi.
5. Server locale: `nohup node server.js > /tmp/server.log 2>&1 &`
6. Non cancellare `change-admin-password.js`, `init-db.js`, `lib-helpers.js`.
7. Volume Fly `/data` persistente: non redeploy con fly.toml senza `[mounts]` o `DB_PATH=/data/pizzeria.db`.

## CREDENZIALI
- Fly: pizzaplanet.belpasso@gmail.com
- Admin: admin / password nel password manager cliente
- App: pizzaplanet-belpasso (ams)

## COME INIZIARE
1. `flyctl status -a pizzaplanet-belpasso` -> verifica `started`
2. `sed -n '138,200p' server.js` -> capisci contesto TIPI_VALIDI
3. Fix + deploy + test ordine
4. Smoke test 14 punti
5. Roadmap (PWA, WhatsApp)

NON ricominciare da zero. NON rifare deploy init-db.js. NON toccare password admin.
