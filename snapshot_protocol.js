/* HC-MOBILE-SNAPSHOT v1, independent of transport. No calculations in JS. */
(function(root){'use strict';
 const MAX_BYTES=10*1024*1024, periods={weekly:7,biweekly:14,monthly:30};
 const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
 const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(v)))),b=>b.toString(16).padStart(2,'0')).join('');
 const must=(condition,msg='La instantánea está dañada o tiene un formato incompatible.')=>{if(!condition)throw Error(msg);};
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const fields=(v,n)=>must(obj(v)&&Object.keys(v).sort().join(' ')===n.split(' ').sort().join(' '));
 const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 const text=(s,n,nullable=false,nonempty=false)=>nullable&&s===null||typeof s==='string'&&[...s].length<=n&&(!nonempty||!!s.trim())&&!/[\uD800-\uDFFF]/u.test(s);
 const qty=v=>v===null||typeof v==='string'&&/^\d{1,40}(?:\.\d{1,40})?$/.test(v);
 const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
 const timeOK=s=>typeof s==='string'&&s.length<=40&&/(?:Z|[+-]\d\d:\d\d)$/.test(s)&&!isNaN(Date.parse(s));
 function validateRations(mask,count){must(typeof mask==="string"&&mask.length===Math.ceil(count/4)&&!/[^0-9a-f]/.test(mask)&&(! (count%4)||parseInt(mask.at(-1),16)<2**(count%4)));return mask;}
 function validateRationsV4(mask,count){must(typeof mask==="string"&&mask.length===count&&!/[^0-9a]/.test(mask));return mask;}
 function validateRationsUsed(mask,count){must(typeof mask==="string"&&mask.length===Math.ceil(count/2)&&! /[^0-9a-f]/.test(mask)&&[...mask].every(c=>{const v=parseInt(c,16);return (v&3)!==3&&(v>>2)!==3;})&&(!(count%2)||parseInt(mask.at(-1),16)<4));return mask;}
 const logical=p=>({format:p.format,schema_version:p.schema_version,catalog_version:p.catalog_version,plan:p.plan,recipes:p.recipes,pantry:p.pantry,shopping:Object.fromEntries(Object.entries(p.shopping).filter(([k])=>k!=='created_at')),shopping_presentation:p.shopping_presentation});
 const allowed=new Set('p div span b strong i em u br ol ul li h1 h2 h3 h4 h5 h6 pre'.split(' '));
 const alignment=/^(left|right|center|justify)$/;
 function cssOK(k,v){switch(k){
  case 'font-size':return /^(?:\d+(?:\.\d+)?)pt$/.test(v)&&parseFloat(v)>=10&&parseFloat(v)<=28;
  case 'font-weight':return /^(normal|bold|[1-9]00)$/.test(v);
  case 'font-style':return /^(normal|italic|oblique)$/.test(v);
  case 'text-decoration':return /^(none|underline)$/.test(v);
  case 'text-align':return alignment.test(v);
  case 'white-space':return /^(pre|pre-wrap|normal)$/.test(v);
  case 'list-style-type':return /^(disc|circle|square|decimal|lower-alpha|upper-alpha|lower-roman|upper-roman)$/.test(v);
  case '-qt-list-indent':case '-qt-block-indent':return /^[0-9]$/.test(v);
  case '-qt-paragraph-type':return v==='empty';
  case 'margin-top':case 'margin-bottom':case 'margin-left':case 'margin-right':case 'text-indent':return /^0(?:px|pt)?$/.test(v);
  default:return false;
 }}
 // Only the canonical passive HTML emitted by Windows. Never feed untrusted HTML to innerHTML.
 function htmlTokens(s){
  const tokens=[], stack=[];let pos=0;const re=/<\/?[a-z][a-z0-9]*(?: [a-z]+="[^"<>]*")*>|[^<]+/gy;
  while(pos<s.length){re.lastIndex=pos;const match=re.exec(s);must(match&&match.index===pos,'Preparación HTML no admitida.');const token=match[0];pos=re.lastIndex;
   if(token[0]!=='<'){must(!/&(?!(?:amp|lt|gt|quot|#x27);)/.test(token),'Texto HTML no admitido.');tokens.push({text:token.replace(/&(amp|lt|gt|quot|#x27);/g,(_,v)=>({amp:'&',lt:'<',gt:'>',quot:'"','#x27':"'"})[v])});continue;}
   const m=/^<(\/?)([a-z][a-z0-9]*)(.*?)>$/.exec(token),tag=m[2];must(allowed.has(tag),'Etiqueta HTML no admitida.');
   if(m[1]){must(!m[3]&&stack.pop()===tag,'HTML no equilibrado.');tokens.push({end:tag});continue;}
   const attrs={},attr=/ ([a-z]+)="([^"<>]*)"/gy;let aPos=0;while(aPos<m[3].length){attr.lastIndex=aPos;const a=attr.exec(m[3]);must(a&&!(a[1] in attrs));aPos=attr.lastIndex;const [,k,v]=a;
    if(k==='style'){must(v&&v.split(';').every(x=>{const parts=x.split(':');return parts.length===2&&cssOK(...parts);}));}
    else if(k==='align')must(alignment.test(v));else if(k==='start')must(tag==='ol'&&/^\d{1,5}$/.test(v));else if(k==='type')must(['ol','ul'].includes(tag)&&/^(disc|circle|square|1|a|A|i|I)$/.test(v));else must(false,'Atributo HTML no admitido.');attrs[k]=v;
   }
   tokens.push({tag,attrs});if(tag!=='br')stack.push(tag);
  }
  must(stack.length===0,'HTML no equilibrado.');return tokens;
 }
 function renderNote(parent,note){parent.replaceChildren();if(note.format==='plain'){parent.textContent=note.content||'Sin preparación guardada';return;}if(!note.content){parent.textContent='Sin preparación guardada';return;}
  const tokens=htmlTokens(note.content),stack=[parent];for(const t of tokens){if(t.text!==undefined){stack.at(-1).append(document.createTextNode(t.text));continue;}if(t.end){stack.pop();continue;}const e=document.createElement(t.tag);for(const [k,v] of Object.entries(t.attrs)){if(k==='style'){for(const rule of v.split(';')){const [key,value]=rule.split(':');if(!key.startsWith('-qt-'))e.style.setProperty(key,value);}}else if(k==='align')e.style.textAlign=v;else e.setAttribute(k,v);}stack.at(-1).append(e);if(t.tag!=='br')stack.push(e);}
 }
 async function validate(p,validateLegacy){
  fields(p,'format schema_version catalog_version source captured_at plan recipes pantry shopping shopping_presentation snapshot_id integrity');must(p.format==='HC-MOBILE-SNAPSHOT'&&p.schema_version===1&&Number.isInteger(p.catalog_version)&&p.catalog_version>=1&&p.catalog_version<=999,'Versión de datos incompatible.');
  fields(p.source,'id label');must(hex(p.source.id)&&text(p.source.label,100,false,true)&&timeOK(p.captured_at)&&hex(p.snapshot_id)&&hex(p.integrity));
  const plan=p.plan;fields(plan,'plan_id period_type start_date end_date slots'+(Object.hasOwn(plan,'rations')?' rations':Object.hasOwn(plan,'rations_used')?' rations_used':Object.hasOwn(plan,'rations_v4')?' rations_v4':''));const days=periods[plan.period_type];must(Object.hasOwn(periods,plan.period_type)&&hex(plan.plan_id)&&dateOK(plan.start_date)&&dateOK(plan.end_date)&&(Date.parse(plan.end_date)-Date.parse(plan.start_date))/86400000===days-1);
  must(Array.isArray(p.recipes)&&p.recipes.length>=1&&p.recipes.length<=60);const recipes=new Map();
  for(const r of p.recipes){fields(r,'id name category kcal ingredients preparation');must(hex(r.id)&&!recipes.has(r.id)&&text(r.name,500,false,true)&&['COMIDA','CENA','COMIDA Y CENA'].includes(r.category)&&qty(r.kcal)&&Array.isArray(r.ingredients)&&r.ingredients.length<=500);for(const i of r.ingredients){fields(i,'name quantity unit raw_text parse_status');must(text(i.name,500,false,true)&&qty(i.quantity)&&text(i.unit,100,true)&&text(i.raw_text,4000)&&text(i.parse_status,100));}fields(r.preparation,'format content');must(['plain','html'].includes(r.preparation.format)&&text(r.preparation.content,250000));if(r.preparation.format==='html')htmlTokens(r.preparation.content);recipes.set(r.id,r);}
  if(Object.hasOwn(plan,'rations'))validateRations(plan.rations,days*2);
  if(Object.hasOwn(plan,'rations_used'))validateRationsUsed(plan.rations_used,days*2);
  if(Object.hasOwn(plan,'rations_v4'))validateRationsV4(plan.rations_v4,days*2);
  must(Array.isArray(plan.slots)&&plan.slots.length===days*2);const slots=new Set(),perday=new Set(),used=new Set();for(const s of plan.slots){fields(s,'date meal recipe_id locked');must(dateOK(s.date)&&s.date>=plan.start_date&&s.date<=plan.end_date&&['COMIDA','CENA'].includes(s.meal)&&typeof s.locked==='boolean'&&hex(s.recipe_id)&&recipes.has(s.recipe_id)&&[s.meal,'COMIDA Y CENA'].includes(recipes.get(s.recipe_id).category));const k=s.date+'|'+s.meal,d=s.date+'|'+s.recipe_id;must(!slots.has(k)&&!perday.has(d));slots.add(k);perday.add(d);used.add(s.recipe_id);}must(used.size===recipes.size);
  must(Array.isArray(p.pantry)&&p.pantry.length<=4000);const seen=new Set();for(const r of p.pantry){fields(r,'id group name kind required available unit dimension have approximate stock_approximate review_required missing detail');must(hex(r.id)&&hex(r.group)&&!seen.has(r.id)&&text(r.name,500,false,true)&&['QUANTIFIED','PANTRY','UNQUANTIFIED'].includes(r.kind)&&text(r.unit,100,true)&&text(r.dimension,200,true)&&['required','available','missing'].every(k=>qty(r[k]))&&['approximate','stock_approximate','review_required'].every(k=>typeof r[k]==='boolean')&&(r.have===null||typeof r.have==='boolean')&&text(r.detail,4000,true));seen.add(r.id);if(r.kind==='QUANTIFIED')must(r.required!==null&&r.have===null&&(r.available!==null||r.review_required));else must(r.required===null&&r.available===null&&r.missing===null);if(r.review_required)must(r.missing===null&&r.available===null);}
  must(typeof validateLegacy==='function');must(new TextEncoder().encode(canonical(p.shopping)).length<=2*1024*1024);await validateLegacy(p.shopping);for(const k of ['plan_id','period_type','start_date','end_date'])must(p.shopping[k]===plan[k]);
  const m=p.shopping_presentation;fields(m,'version items');must(m.version===1&&obj(m.items));const ids=new Set(p.shopping.items.map(i=>i.item_id));must(Object.keys(m.items).length===ids.size);for(const [id,x] of Object.entries(m.items)){must(ids.has(id));fields(x,'approximate');must(typeof x.approximate==='boolean');}
  must(new TextEncoder().encode(canonical(p)).length<=MAX_BYTES,'Paquete demasiado grande.');must(await hash(logical(p))===p.snapshot_id&&await hash(Object.fromEntries(Object.entries(p).filter(([k])=>k!=='integrity')))===p.integrity,'Huella de integridad incorrecta.');return p;
 }
 async function parse(raw,validateLegacy){must(typeof raw==='string'&&new TextEncoder().encode(raw).length<=MAX_BYTES);let p;try{p=JSON.parse(raw);}catch{must(false);}
  // Native JSON.parse discards duplicate keys. Require the exact canonical wire bytes for snapshots.
  must(canonical(p)===raw,'Formato de archivo no canónico o campos duplicados.');return validate(p,validateLegacy);
 }
 root.HCSnapshot={validateRations,validateRationsUsed,validateRationsV4,MAX_BYTES,periods,canonical,hash,logical,validate,parse,renderNote,htmlTokens};
})(globalThis);
