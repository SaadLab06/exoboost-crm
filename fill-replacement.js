/* Valeur remplacement des 13 lignes FLOTTE depuis les prix de vente Shopify (lus le 25/08,
 * scope read_products). Proposition a confirmer par Lukas : le build plan notait que le prix
 * d'achat existe mais n'est pas ce chiffre — la valeur de remplacement est le prix de vente
 * au neuf. N'ecrase jamais une valeur deja saisie. Simulation par defaut, --apply ecrit. */
'use strict';
require('dotenv').config();
const AT=`https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID||'app7tXpjXMPS5vRni'}`;
const H={Authorization:`Bearer ${process.env.AIRTABLE_API_KEY}`,'Content-Type':'application/json'};
const APPLY=process.argv.includes('--apply');
const PRIX = {
  'Go 1':799,'Go 2':799,'Pro 1':999,'Pro 2':999,'Carbon 1':1399,'Carbon 2':1399,
  'Ultra 1':1899,'Ultra 2':1899,
  'Aeroflex Kit Nylon':80,'Aeroflex Kit Aquatex':110,
  'Batterie Anti-Cold':139,'Batterie Standard':119,'Charging Hub 4 ports':69,
};
(async()=>{
  const r=await fetch(`${AT}/FLOTTE?pageSize=100`,{headers:H});
  const b=await r.json(); if(!r.ok) throw new Error(JSON.stringify(b));
  for(const rec of b.records){
    const nom=rec.fields['Nom'], prix=PRIX[nom];
    if(prix===undefined){console.log(nom.padEnd(24)+' -> pas de prix connu, ignore');continue;}
    if(rec.fields['Valeur remplacement']!=null){console.log(nom.padEnd(24)+' -> deja saisi ('+rec.fields['Valeur remplacement']+'), intouche');continue;}
    console.log(nom.padEnd(24)+' -> '+prix+' €'+(APPLY?'':' (simule)'));
    if(APPLY){
      const p=await fetch(`${AT}/FLOTTE/${rec.id}`,{method:'PATCH',headers:H,body:JSON.stringify({fields:{'Valeur remplacement':prix}})});
      if(!p.ok) throw new Error(JSON.stringify(await p.json()));
      await new Promise(x=>setTimeout(x,250));
    }
  }
  console.log(APPLY?'OK, ecrit.':'Relancer avec --apply.');
})().catch(e=>{console.error('ERREUR',e.message);process.exit(1)});
