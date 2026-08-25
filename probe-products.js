// Lecture seule : quels scopes le jeton porte, et les prix produits pour les valeurs de remplacement.
'use strict';
require('dotenv').config();
const SHOP='exoskeletonworld', V=process.env.SHOPIFY_API_VERSION||'2026-07';
(async()=>{
  const tr=await fetch(`https://${SHOP}.myshopify.com/admin/oauth/access_token`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant_type:'client_credentials',client_id:process.env.SHOPIFY_CLIENT_ID,client_secret:process.env.SHOPIFY_CLIENT_SECRET})});
  const tb=await tr.json();
  console.log('SCOPES:', tb.scope || '(non renvoyes)');
  const t=tb.access_token;
  const q=`{ products(first: 30) { nodes { title status
    variants(first: 20) { nodes { id title price } } } } }`;
  const r=await fetch(`https://${SHOP}.myshopify.com/admin/api/${V}/graphql.json`,{method:'POST',headers:{'Content-Type':'application/json','X-Shopify-Access-Token':t},body:JSON.stringify({query:q})});
  const b=await r.json();
  if(b.errors){console.log('ERREUR API:',JSON.stringify(b.errors).slice(0,300));return;}
  for(const p of b.data.products.nodes){
    console.log('== '+p.title+' ['+p.status+']');
    for(const v of p.variants.nodes) console.log('   '+(v.title||'').padEnd(34)+v.price.padStart(9)+'  '+v.id.replace('gid://shopify/ProductVariant/',''));
  }
})().catch(e=>console.error('ERR',e.message));
