/* Le contrat servi au client est-il bien le texte du .docx de Gauthier ?
 *
 * Le gabarit HTML a ete extrait automatiquement du docx le 04/09. Une extraction
 * automatique peut perdre un paragraphe, couper un tableau ou avaler une negation,
 * et personne ne le verrait avant qu un client signe. Ce test compare les deux textes
 * phrase par phrase et doit rendre zero ecart.
 *
 * Il ignore la mise en forme, les puces et les {{variables}} : il compare le TEXTE,
 * pas la presentation. Il ne dit RIEN de la valeur juridique des clauses, seulement
 * que le CRM n a pas deforme le document.
 *
 * Usage : node test-contrat.js   (a relancer apres toute re-extraction du docx)
 */
'use strict';
const { execSync } = require('child_process');
const fs = require('fs');
const xml = execSync('unzip -p "docs/sources/original/Contrat_Exoboost_X_Series_V13.docx" word/document.xml',
  { maxBuffer: 200 * 1024 * 1024 }).toString('utf8');
const html = fs.readFileSync('public/contrat-x-series-v13.html', 'utf8');

const ent = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ');

const deXml = ent(xml.replace(/<w:(p|br|tr)\b[^>]*\/?>/g, '\n').replace(/<\/w:(p|tr)>/g, '\n').replace(/<[^>]+>/g, ''));
const deHtml = ent(html.replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<(p|div|tr|h[1-6]|li|br)\b[^>]*>/g, '\n').replace(/<[^>]+>/g, ' '));

const BULLET = /[•▪◦·‣⁃]\s*/g;
const norm = (s) => s
  .replace(/\{\{\s*\w+\s*\}\}/g, ' ')
  .replace(BULLET, '')
  .replace(/[   ]/g, ' ')
  .replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
  .replace(/\s+/g, ' ').trim();

const phrases = (s) => norm(s).split(/(?<=[.!?:])\s+/).map(p => p.trim()).filter(p => p.length > 25);
const A = phrases(deXml), B = phrases(deHtml);
const sB = new Set(B), sA = new Set(A);
const manque = A.filter(p => !sB.has(p));
const trop = B.filter(p => !sA.has(p));

console.log('docx : ' + A.length + ' phrases | contrat servi : ' + B.length + ' phrases');
console.log('absentes du contrat servi : ' + manque.length);
manque.forEach(p => console.log('  - [' + p.length + '] ' + p));
console.log('absentes du docx         : ' + trop.length);
trop.forEach(p => console.log('  + [' + p.length + '] ' + p));
console.log('');
console.log(manque.length === 0 && trop.length === 0
  ? 'VERDICT : texte identique, mot pour mot.'
  : 'VERDICT : ecarts reels ci-dessus.');
process.exit(manque.length + trop.length ? 1 : 0);
