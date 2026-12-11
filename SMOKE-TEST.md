# Smoke Test — Gestionale Pizzeria
Fai questi 14 test in ordine. Per ognuno: ✅ se funziona, ❌ se non funziona (scrivi cosa).
Tempo totale: ~30 minuti. Usa la produzione vera: https://pizzaplanet-belpasso.fly.dev/

## 1. Menu
- [ ] Crea una categoria "Test Smoke"
- [ ] Crea un piatto "Pizza Test" in quella categoria con i 4 prezzi (baby/normale/maxi/teglia)
- [ ] Vai in Ricetta → aggiungi almeno 2 ingredienti → vedi il margine calcolato
- [ ] Elimina il piatto (deve archiviarlo, non errore)

## 2. Magazzino
- [ ] Crea un ingrediente "Ingrediente Test" con costo e resa 85%
- [ ] Carica stock di 5kg
- [ ] Vedi la resa "85%" nella lista

## 3. Nuovo Ordine (asporto)
- [ ] Crea un ordine di asporto per stasera, slot futuro
- [ ] Aggiungi "Pizza Test" formato Maxi
- [ ] Totale ordine deve essere prezzo Maxi (non Normale)
- [ ] Conferma → ordine creato

## 4. Nuovo Ordine (metà e metà)
- [ ] Crea un ordine di asporto
- [ ] Clicca "Metà e metà" → scegli 2 pizze e formato
- [ ] Prezzo mostrato = media delle 2, arrotondata per eccesso
- [ ] Aggiungi → nel carrello scrive "½ A + ½ B (formato)"
- [ ] Click "Personalizza" → vedi 2 sezioni (prima metà / seconda metà)
- [ ] Aggiungi extra solo alla prima metà → prezzo aumenta di ~0,50€
- [ ] Conferma → ordine creato

## 5. Cucina
- [ ] Vai in Cucina → vedi l'ordine appena creato
- [ ] L'ordine mostra "Pizza Test (Maxi)" e "½ Margherita + ½ Americana"
- [ ] Click "Inizia" → stato diventa "in preparazione"
- [ ] Click "Pronto" → stato diventa "pronto"
- [ ] Click "Completato" → ordine sparisce dalla cucina

## 6. Cassa
- [ ] Apri Cassa → turno già aperto o apri turno
- [ ] Incassa un ordine in contanti → vedi il totale aggiornato
- [ ] Chiudi turno → report con totale incassato

## 7. Comande
- [ ] Apri Comande → vedi gli ordini in preparazione/pronti
- [ ] Click "Stampa" su un ordine → PDF si apre con "Pizza Test (Maxi)" e allergeni
- [ ] Stampa di gruppo → più ordini in un PDF

## 8. Ordini (storico)
- [ ] Apri Ordini → vedi gli ordini di oggi
- [ ] Filtra per "asporto" → lista filtrata
- [ ] Click "Esporta CSV" → scarica file
- [ ] Apri l'ordine metà-metà → vedi "1× ½ Margherita + ½ Americana"

## 9. Report
- [ ] Apri Report → data di oggi
- [ ] Vedi stats (incasso, costo cibo, margine, ordini)
- [ ] Sezione "Spese e fatture del mese" → deve mostrare "Nessuna fattura" o le fatture
- [ ] Sezione "Margine per piatto" → vedi le pizze ordinate ordinate dal più redditizio

## 10. Clienti
- [ ] Apri Clienti → vedi i clienti creati
- [ ] Search funziona
- [ ] Click su cliente → dettaglio ordini

## 11. Fattorini
- [ ] Apri Fattorini → crea "Fattorino Test" con telefono
- [ ] Modifica → cambia telefono
- [ ] (Non ancora testato: mappa) — salta per ora

## 12. Fornitori
- [ ] Apri Fornitori → crea "Fornitore Test" con P.IVA e telefono
- [ ] Modifica → cambia note
- [ ] Vedi il contatore "0 da pagare"

## 13. Fatture
- [ ] Apri Fatture → click "Nuova fattura"
- [ ] Seleziona Fornitore Test
- [ ] Numero "TEST-001", data oggi
- [ ] Aggiungi riga: ingrediente Mozzarella, quantità 10, unità kg, prezzo 8.00, IVA 10%
- [ ] Vedi totale 88,00€ in basso
- [ ] Salva → compare nella lista con badge "Da pagare"
- [ ] Vai in Magazzino → Mozzarella stock aumentato di 10000g
- [ ] Torna in Fatture → click "Segna pagata" → prompt "bonifico" → badge "✓ Pagata"
- [ ] Click "PDF" → se hai caricato un PDF, si scarica

## 14. Cambio password
- [ ] Vai in Impostazioni (in fondo)
- [ ] Sezione "🔐 Cambia la tua password"
- [ ] Compila password attuale + nuova + conferma
- [ ] Salva → messaggio "✅ Password aggiornata"
- [ ] Esci e rientra con la nuova password

---

**Dopo i test**: scrivi per ogni ❌ cosa non ha funzionato, con screenshot se possibile.
**Pulizia**: cancella "Test Smoke" (categoria + piatto), "Ingrediente Test", "Fattorino Test", "Fornitore Test", fattura TEST-001.
