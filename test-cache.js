// Self-check du cache memoire : lecture, TTL, remplacement de ligne, purge.
// Horloge injectee, donc le TTL se teste sans attendre.
const assert = require('assert');
const { creerCache } = require('./cache');

let t = 0;
const c = creerCache({ ttlMs: 1000, now: () => t });

// vide au depart
assert.equal(c.lire('LOCATIONS'), null);

// pose puis lecture
const l1 = { id: 'rec1', 'N° commande': '1018' };
const l2 = { id: 'rec2', 'N° commande': '1017' };
c.poser('LOCATIONS', [l1, l2]);
assert.deepEqual(c.lire('LOCATIONS'), [l1, l2]);

// TTL : encore bon juste avant, perime pile a l'echeance
t = 999; assert.equal(c.lire('LOCATIONS').length, 2);
t = 1000; assert.equal(c.lire('LOCATIONS'), null, 'le TTL doit expirer a l echeance');

// remplacement d'une ligne existante, sans relecture
t = 0;
c.poser('LOCATIONS', [{ ...l1 }, { ...l2 }]);
c.majLigne('LOCATIONS', { id: 'rec1', 'N° commande': '1018', 'Étape': '3. Envoyée' });
const apres = c.lire('LOCATIONS');
assert.equal(apres.length, 2, 'une mise a jour ne doit pas ajouter de ligne');
assert.equal(apres.find(l => l.id === 'rec1')['Étape'], '3. Envoyée');
assert.equal(apres.find(l => l.id === 'rec2')['N° commande'], '1017', 'les autres lignes ne bougent pas');

// creation : la ligne est ajoutee
c.majLigne('LOCATIONS', { id: 'rec3', 'N° commande': '1019' });
assert.equal(c.lire('LOCATIONS').length, 3);

// une ligne sans id, ou une table absente du cache, ne cassent rien
c.majLigne('LOCATIONS', null);
c.majLigne('LOCATIONS', { pasDId: true });
c.majLigne('TABLE_JAMAIS_LUE', { id: 'recX' });
assert.equal(c.lire('LOCATIONS').length, 3);
assert.equal(c.lire('TABLE_JAMAIS_LUE'), null, 'majLigne ne doit pas creer une table de nulle part');

// purge ciblee
c.poser('CLIENTS', [{ id: 'recC' }]);
c.vider('LOCATIONS');
assert.equal(c.lire('LOCATIONS'), null);
assert.equal(c.lire('CLIENTS').length, 1, 'vider() ne doit toucher que les cles nommees');

// purge totale
c.poser('LOCATIONS', [l1]);
c.vider();
assert.equal(c.lire('LOCATIONS'), null);
assert.equal(c.lire('CLIENTS'), null);

// etat lisible pour le diagnostic
t = 0; c.poser('FLOTTE', [l1, l2]); t = 250;
assert.deepEqual(c.etat(), [{ cle: 'FLOTTE', lignes: 2, ageMs: 250 }]);

console.log('cache OK');
