// Liten hjälp för att göra exakta textersättningar i filer: node tools/patch.cjs <patchfil.cjs>
// Patchfilen exporterar [[fil, gammal text, ny text], ...]. Avbryter om någon gammal text inte hittas exakt en gång.
const fs = require('fs');
const path = require('path');
const list = require(path.resolve(process.argv[2]));
const files = new Map();
for (const [file, from, to] of list) {
  const s = files.has(file) ? files.get(file) : fs.readFileSync(file, 'utf8');
  const n = s.split(from).length - 1;
  if (n !== 1) { console.error(`${file}: hittade texten ${n} gånger:\n${from.slice(0, 200)}`); process.exit(1); }
  files.set(file, s.replace(from, () => to));
}
for (const [file, s] of files) fs.writeFileSync(file, s);
console.log(`Ändrade ${list.length} ställen i ${files.size} filer.`);
