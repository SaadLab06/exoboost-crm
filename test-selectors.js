const lines = require('fs').readFileSync('public/app.js', 'utf8').split(/\r?\n/);
const COLL = /\.(forEach|map|filter|some|every|reduce|slice)\b/;
// $$( = querySelectorAll (collection), $( = querySelector (element unique)
const singleSel = /(^|[^$])\$\(/;
const dblSel = /\$\$\(/;

let bugs = 0, ok = 0;
lines.forEach((l, i) => {
  const usesColl = COLL.test(l) || /\.\.\.\s*\$\$?\(/.test(l);
  if (!usesColl) return;
  if (!singleSel.test(l) && !dblSel.test(l)) return;
  // une ligne qui appelle une methode de collection sur $( ... ) est un bug
  const m = l.match(/(\$\$?)\((?:[^()]|\([^()]*\))*\)\s*\.\s*(forEach|map|filter|some|every|reduce|slice)/);
  if (!m) return;
  if (m[1] === '$') { console.log(`  BUG  L${i + 1}: ${l.trim().slice(0, 110)}`); bugs++; }
  else { console.log(`  ok   L${i + 1}: ${l.trim().slice(0, 110)}`); ok++; }
});
console.log(`\n  ${bugs} bug(s), ${ok} correct(s)`);
process.exit(bugs ? 1 : 0);
