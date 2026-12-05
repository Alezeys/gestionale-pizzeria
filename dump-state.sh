#!/bin/bash
OUT="PROJECT-STATE.md"
echo "# STATO ATTUALE PROGETTO GESTIONALE PIZZERIA" > $OUT
echo "" >> $OUT
echo "- Generato: $(date)" >> $OUT
echo "- Node: $(node --version 2>/dev/null)" >> $OUT
echo "" >> $OUT

echo "## STRUTTURA FILE" >> $OUT
echo '```' >> $OUT
find . -type f \( -name "*.js" -o -name "*.html" -o -name "*.css" -o -name "*.sql" -o -name "*.json" -o -name "*.toml" -o -name "Dockerfile" \) -not -path "./node_modules/*" -not -path "./.git/*" -not -name "package-lock.json" -not -name "*.bak" | sort >> $OUT
echo '```' >> $OUT
echo "" >> $OUT

echo "## CONTENUTO FILE" >> $OUT
for f in $(find . -type f \( -name "*.js" -o -name "*.html" -o -name "*.css" -o -name "*.sql" -o -name "package.json" -o -name "*.toml" -o -name "Dockerfile" \) -not -path "./node_modules/*" -not -path "./.git/*" -not -name "package-lock.json" -not -name "*.bak" -not -name "dump-state.sh" | sort); do
  echo "### FILE: ${f#./}" >> $OUT
  echo '```' >> $OUT
  cat "$f" >> $OUT
  echo '```' >> $OUT
  echo "" >> $OUT
done

echo "## DATABASE" >> $OUT
if [ -f "pizzeria.db" ]; then
  node -e '
  const db=require("better-sqlite3")("pizzeria.db");
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type=\"table\" AND name NOT LIKE \"sqlite_%\" ORDER BY name").all();
  for(const t of tables){
    const cols=db.prepare("PRAGMA table_info("+t.name+")").all();
    const c=db.prepare("SELECT COUNT(*) AS c FROM "+t.name).get().c;
    console.log("### Tabella "+t.name+" ("+c+" righe)");
    console.log("| Colonna | Tipo |");
    console.log("|---|---|");
    for(const col of cols) console.log("| "+col.name+" | "+col.type+" |");
    console.log("");
  }' >> $OUT 2>&1
fi

echo ""
echo "✅ $OUT generato ($(wc -l < $OUT) righe, $(du -h $OUT | cut -f1))"
echo "👉 Scarica: tasto destro su $OUT → Download"
