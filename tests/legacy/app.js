'use strict';
const $=id=>document.getElementById(id);
const MAX_BYTES=2*1024*1024, MAX_ITEMS=2000, DB_NAME='hemos-comprado-v1-'+new URL('./',location.href).pathname;
const enc=new TextEncoder();
function canonical(v){if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v!==null&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
async function hash(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(canonical(v)))),x=>x.toString(16).padStart(2,'0')).join('');}
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function dateOK(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s;}
const bounded=(s,n)=>typeof s==='string'&&s.length<=n;
const fail=()=>{throw Error('La lista está dañada o tiene un formato incompatible. No hemos modificado tus listas.');};
async function validate(input){
 if(!input||typeof input!=='object'||Array.isArray(input))fail();
 let backup=input.backup_version===1?input:null,p=backup?backup.list:input;
 if(backup&&Object.keys(backup).sort().join(',')!=='backup_version,checked,hide,list')fail();
 if(!p||Object.keys(p).sort().join(',')!=='created_at,end_date,items,list_id,period_type,plan_id,schema_version,start_date')fail();
 if(!p||p.schema_version!==1||!hex(p.list_id)||!hex(p.plan_id)||!['weekly','biweekly','monthly'].includes(p.period_type)||!dateOK(p.start_date)||!dateOK(p.end_date)||p.end_date<p.start_date||(Date.parse(p.end_date)-Date.parse(p.start_date))/86400000>366||!bounded(p.created_at,80)||isNaN(Date.parse(p.created_at))||!Array.isArray(p.items)||p.items.length>MAX_ITEMS)fail();
 const seen=new Set(),items=p.items.map(item=>{
  if(!item||Object.keys(item).sort().join(',')!=='detail,item_id,name,quantity,unit'||!hex(item.item_id)||seen.has(item.item_id)||!bounded(item.name,500)||!item.name.trim()||!(item.quantity===null||typeof item.quantity==='string'&&/^\d{1,40}(?:\.\d{1,40})?$/.test(item.quantity))||!(item.unit===null||bounded(item.unit,100))||!(item.detail===null||bounded(item.detail,2000)))fail();
  seen.add(item.item_id);return {item_id:item.item_id,name:item.name,quantity:item.quantity,unit:item.unit,detail:item.detail};
 });
 const content={schema_version:1,plan_id:p.plan_id,period_type:p.period_type,start_date:p.start_date,end_date:p.end_date,items};
 if(await hash(content)!==p.list_id)fail();
 const checked=backup?backup.checked:[];
 if(!Array.isArray(checked)||checked.some(x=>!seen.has(x))||new Set(checked).size!==checked.length)fail();
 return {id:p.list_id,payload:{...content,list_id:p.list_id,created_at:p.created_at},checked:[...checked],hide:backup?.hide===true,received_at:new Date().toISOString()};
}
function openDB(){return new Promise((resolve,reject)=>{
 const r=indexedDB.open(DB_NAME,1);r.onupgradeneeded=()=>{r.result.createObjectStore('lists',{keyPath:'id'});r.result.createObjectStore('meta');};r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Cierra otras ventanas de Hemos Comprado.'));
});}
let db=null,active=null,records=[],candidate=null,working=false,cacheReady=false,storageReady=false,cacheCheckSequence=0;
// All mutations commit before we display a success or a changed checkmark.
function tx(names,mode,fn){return new Promise((resolve,reject)=>{
 const t=db.transaction(names,mode);let value;let err;
 t.oncomplete=()=>resolve(value);t.onabort=()=>reject(err||t.error||Error('No se pudo guardar.'));t.onerror=()=>{};
 try{fn(t,v=>{value=v;},e=>{err=e;try{t.abort();}catch{}});}catch(e){err=e;try{t.abort();}catch{reject(e);}}
});}
const req=(r,success,abort)=>{r.onsuccess=()=>{try{success(r.result);}catch(e){abort(e);}};r.onerror=()=>abort(r.error);};
const readAll=()=>tx(['lists'],'readonly',(t,done,abort)=>req(t.objectStore('lists').getAll(),done,abort));
const readActive=()=>tx(['meta'],'readonly',(t,done,abort)=>req(t.objectStore('meta').get('active'),done,abort));
const setActive=id=>tx(['meta'],'readwrite',(t,done,abort)=>req(t.objectStore('meta').put(id,'active'),()=>done(id),abort));
async function saveNew(record,replaceId=null){return tx(['lists','meta'],'readwrite',(t,done,abort)=>{
 const store=t.objectStore('lists'),meta=t.objectStore('meta');req(store.get(record.id),existing=>{
  if(existing){meta.put(existing.id,'active');done({id:existing.id,duplicate:true});return;}
  if(replaceId){req(store.get(replaceId),old=>{if(!old||!samePeriod(old,record))return abort(Error('La lista anterior ya no está disponible.'));store.delete(replaceId);store.put(record);meta.put(record.id,'active');done({id:record.id,duplicate:false});},abort);}
  else{store.put(record);meta.put(record.id,'active');done({id:record.id,duplicate:false});}
 },abort);
});}
async function mutate(id,fn){return tx(['lists'],'readwrite',(t,done,abort)=>{const s=t.objectStore('lists');req(s.get(id),r=>{if(!r)return abort(Error('Lista no disponible.'));fn(r);s.put(r);done(r);},abort);});}
async function deleteList(id){return tx(['lists','meta'],'readwrite',(t,done,abort)=>{const s=t.objectStore('lists');s.delete(id);req(s.getAll(),all=>{const next=all.sort((a,b)=>b.received_at.localeCompare(a.received_at))[0]?.id||null;t.objectStore('meta').put(next,'active');done(next);},abort);});}
async function probeStorage(){const key='probe';await tx(['meta'],'readwrite',(t,done,abort)=>req(t.objectStore('meta').put('ok',key),()=>done(true),abort));const saved=await tx(['meta'],'readonly',(t,done,abort)=>req(t.objectStore('meta').get(key),done,abort));if(saved!=='ok')throw Error('Almacenamiento no disponible.');await tx(['meta'],'readwrite',(t,done,abort)=>req(t.objectStore('meta').delete(key),()=>done(true),abort));}
async function checkCache(){
 const seq=++cacheCheckSequence;cacheReady=false;updateOffline();
 if(!window.isSecureContext||!navigator.serviceWorker){$('offline').textContent='La interfaz offline necesita HTTPS. Abre la dirección de Hemos Comprado, no la del QR.';return;}
 try{
  const existing=await navigator.serviceWorker.getRegistration('./');
  if(!existing)await navigator.serviceWorker.register('./sw.js');
  const reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Preparación pendiente')),8000))]);
  const worker=navigator.serviceWorker.controller;if(!reg.active||!worker)throw Error('Control offline todavía pendiente.');
  const info=await new Promise((resolve,reject)=>{const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();reject(Error('Caché no comprobada'));},4000);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data);};worker.postMessage({type:'HC_CACHE_CHECK'},[channel.port2]);});
  if(seq===cacheCheckSequence)cacheReady=info.ready===true&&info.font===true;
 }catch{if(seq===cacheCheckSequence)cacheReady=false;}
 if(seq===cacheCheckSequence)updateOffline();
}
function updateOffline(){const el=$('offline');el.classList.toggle('ready',cacheReady&&storageReady&&!!active);el.textContent=!storageReady?'Almacenamiento local no comprobado.':!cacheReady?'Interfaz offline pendiente. Conecta a Internet y vuelve a abrir.':active?'Lista guardada · Disponible sin conexión. Comprueba el modo avión antes de salir.':'Interfaz offline preparada. Importa una lista para guardarla.';}
function status(s){$('status').textContent=s;$('status').hidden=!s;}
function error(s){$('error').textContent=s;$('error').hidden=!s;}
function fmtDate(s){return s.split('-').reverse().join('/');}
function period(r){return fmtDate(r.payload.start_date)+' — '+fmtDate(r.payload.end_date);}
function amount(i){return i.quantity===null?(i.detail||''):[i.quantity.replace('.',','),i.unit].filter(Boolean).join(' ');}
function samePeriod(a,b){return a.payload.period_type===b.payload.period_type&&a.payload.start_date===b.payload.start_date&&a.payload.end_date===b.payload.end_date;}
async function refresh(id){records=(await readAll()).sort((a,b)=>b.received_at.localeCompare(a.received_at));active=records.find(r=>r.id===id)||records[0]||null;render();}
function render(){
 const list=$('listChoices');list.replaceChildren();if(!records.length){const p=document.createElement('p');p.textContent='Todavía no tienes listas.';list.append(p);}
 records.forEach(r=>{const b=document.createElement('button');b.type='button';b.className='choice'+(r.id===active?.id?' current':'');b.textContent=period(r);const s=document.createElement('span');s.textContent='Recibida: '+new Date(r.received_at).toLocaleString('es-ES')+' · '+r.checked.length+'/'+r.payload.items.length+' · '+(r.checked.length===r.payload.items.length?'Completada':'Pendiente');b.append(s);b.onclick=()=>run(async()=>{await setActive(r.id);await refresh(r.id);$('lists').hidden=true;});list.append(b);});
 $('shopping').hidden=!active;$('empty').hidden=!!active;$('period').textContent=active?period(active):'';updateOffline();if(!active)return;
 const total=active.payload.items.length,checked=new Set(active.checked),n=checked.size;
 $('count').textContent=`${n} de ${total} productos comprados`;$('pendingCount').textContent=`${total-n} productos pendientes`;$('progress').max=Math.max(1,total);$('progress').value=n;
 $('completed').hidden=total===0||n!==total;$('hidePurchased').checked=active.hide;$('hiddenCount').hidden=!active.hide;$('hiddenCount').textContent=`${n} productos comprados ocultos`;
 const parent=$('products');parent.replaceChildren();let visible=0;
 for(const item of active.payload.items){const isChecked=checked.has(item.item_id);if(active.hide&&isChecked)continue;visible++;
  const row=document.createElement('label');row.className='product'+(isChecked?' checked':'');const input=document.createElement('input');input.type='checkbox';input.checked=isChecked;const name=document.createElement('span');name.className='name';name.textContent=item.name;const value=document.createElement('span');value.className='amount';value.textContent=amount(item);row.append(input,name,value);parent.append(row);
  input.onchange=()=>{const want=input.checked,id=active.id;run(async()=>{await mutate(id,r=>{const marks=new Set(r.checked);want?marks.add(item.item_id):marks.delete(item.item_id);r.checked=[...marks];});await refresh(id);});};
 }
 $('noRows').hidden=visible>0;$('noRows').textContent=total===0?'No necesitamos comprar nada.':'No quedan productos pendientes visibles.';
}
function busyControls(value){document.querySelectorAll('#shopping input,#shopping button,#importButton,#listChoices button,#conflict button,#replaceTarget').forEach(el=>{el.disabled=value;});}
async function run(fn,ok){if(working)return;working=true;busyControls(true);error('');status('');try{await fn();if(ok)status(ok);}catch(e){error(e instanceof Error&&e.message.startsWith('La lista está')?e.message:'No hemos podido guardar o recuperar los cambios. Vuelve a intentarlo. Las listas guardadas no se han borrado.');try{await refresh(active?.id);}catch{storageReady=false;updateOffline();}}finally{working=false;busyControls(false);}}
async function importFile(file){
 if(!file||file.size>MAX_BYTES||!file.size)fail();let input;try{input=JSON.parse(await file.text());}catch{fail();}const record=await validate(input);
 const duplicate=records.find(r=>r.id===record.id);if(duplicate){await setActive(duplicate.id);await refresh(duplicate.id);status('Ya tenías esta lista. Conservamos tus marcas.');return;}
 const matches=records.filter(r=>samePeriod(r,record));if(matches.length){candidate=record;const select=$('replaceTarget');select.replaceChildren();matches.forEach(r=>{const opt=document.createElement('option');opt.value=r.id;opt.textContent=period(r)+' · '+new Date(r.received_at).toLocaleString('es-ES')+' · '+r.checked.length+' comprados';select.append(opt);});$('conflict').hidden=false;return;}
 await storeCandidate(record);
}
async function storeCandidate(record,replaceId=null){const result=await saveNew(record,replaceId);await refresh(result.id);candidate=null;$('conflict').hidden=true;status(result.duplicate?'Ya tenías esta lista. Conservamos tus marcas.':'LISTA GUARDADA. '+(cacheReady?'Interfaz preparada para uso offline.':'Aún falta comprobar la interfaz offline.'));}
function download(data,name,type){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function shareText(){return 'HEMOS COMPRADO\n'+period(active)+'\n\n'+active.payload.items.map(i=>(active.checked.includes(i.item_id)?'☑ ':'☐ ')+i.name+(amount(i)?' — '+amount(i):'')).join('\n');}
function setHandlers(){
 $('openLists').onclick=()=>$('lists').hidden=!$('lists').hidden;
 $('importButton').onclick=()=>{if(!working){candidate=null;$('conflict').hidden=true;$('file').click();}};
 $('file').onchange=()=>{const f=$('file').files[0];$('file').value='';if(f)run(()=>importFile(f));};
 $('keepNew').onclick=()=>candidate&&run(()=>storeCandidate(candidate));
 $('replaceOld').onclick=()=>{if(candidate&&confirm('¿Sustituimos esta lista? Se perderán sus marcas actuales.'))run(()=>storeCandidate(candidate,$('replaceTarget').value));};
 $('cancelConflict').onclick=()=>{candidate=null;$('conflict').hidden=true;status('Importación cancelada.');};
 $('hidePurchased').onchange=()=>{const want=$('hidePurchased').checked,id=active.id;run(async()=>{await mutate(id,r=>{r.hide=want;});await refresh(id);});};
 $('reset').onclick=()=>{if(active&&confirm('¿Desmarcamos todos los productos de esta lista?')){const id=active.id;run(async()=>{await mutate(id,r=>{r.checked=[];});await refresh(id);},'Marcas restablecidas.');}};
 $('remove').onclick=()=>{if(active&&confirm('¿Eliminamos esta lista de la compra del '+period(active)+'?')){const id=active.id;run(async()=>{await refresh(await deleteList(id));},'Lista eliminada de este dispositivo.');}};
 $('share').onclick=async()=>{if(!active)return;const text=shareText();if(navigator.share){try{await navigator.share({title:'Hemos Comprado',text});return;}catch(e){if(e.name==='AbortError')return;}}$('shareText').value=text;$('shareFallback').hidden=false;$('shareText').focus();};
 $('copyText').onclick=async()=>{try{await navigator.clipboard.writeText($('shareText').value);status('Texto copiado.');}catch{$('shareText').select();status('Selecciona el texto y pulsa Copiar.');}};
 $('closeShare').onclick=()=>$('shareFallback').hidden=true;
 $('backup').onclick=async()=>{if(!active)return;const data=JSON.stringify({backup_version:1,list:active.payload,checked:active.checked,hide:active.hide}),name='HEMOS_COMPRADO_'+active.payload.start_date+'_copia.json';
  try{const file=new File([data],name,{type:'application/json'});if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:'Copia de Hemos Comprado'});return;}}catch(e){if(e.name==='AbortError')return;}
  download(data,name,'application/json');};
 $('persist').onclick=async()=>{try{const granted=await navigator.storage?.persist?.();status(granted?'El navegador ha concedido almacenamiento persistente. Conserva igualmente un respaldo.':'El navegador no garantiza almacenamiento persistente. Conserva una copia de respaldo.');}catch{status('No se pudo solicitar almacenamiento persistente.');}};
}
async function init(){
 $('installHelp').hidden=!!(navigator.standalone||matchMedia('(display-mode: standalone)').matches);
 $('importButton').disabled=true;
 try{db=await openDB();await probeStorage();storageReady=true;setHandlers();await refresh(await readActive());$('importButton').disabled=false;}
 catch{storageReady=false;error('No se ha podido abrir el almacenamiento local. No guardaremos ninguna lista hasta que esté disponible.');updateOffline();}
 if(navigator.serviceWorker){navigator.serviceWorker.addEventListener('controllerchange',checkCache);window.addEventListener('pageshow',checkCache);}
 await checkCache();
}
init();
