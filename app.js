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
 const r=indexedDB.open(DB_NAME,2);r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains('lists'))d.createObjectStore('lists',{keyPath:'id'});if(!d.objectStoreNames.contains('meta'))d.createObjectStore('meta');if(!d.objectStoreNames.contains('snapshots'))d.createObjectStore('snapshots',{keyPath:'mode'});if(!d.objectStoreNames.contains('presentations'))d.createObjectStore('presentations',{keyPath:'id'});};r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Cierra otras ventanas de Hemos Comprado.'));
});}
let db=null,active=null,records=[],candidate=null,working=false,cacheReady=false,storageReady=false,cacheChecked=false,storageChecked=false,cacheCheckSequence=0;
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
async function saveNew(record,replaceId=null){return tx(['lists','meta','snapshots'],'readwrite',(t,done,abort)=>{
 const store=t.objectStore('lists'),meta=t.objectStore('meta');req(store.get(record.id),existing=>{
  if(existing){meta.put(existing.id,'active');done({id:existing.id,duplicate:true});return;}
  if(replaceId){req(t.objectStore('snapshots').getAll(),snapshots=>{if(snapshots.some(r=>r.packet.shopping.list_id===replaceId))return abort(Error('La lista está vinculada a un menú guardado. Guarda la nueva como lista independiente.'));req(store.get(replaceId),old=>{if(!old||!samePeriod(old,record))return abort(Error('La lista anterior ya no está disponible.'));store.delete(replaceId);store.put(record);meta.put(record.id,'active');done({id:record.id,duplicate:false});},abort);},abort);}
  else{store.put(record);meta.put(record.id,'active');done({id:record.id,duplicate:false});}
 },abort);
});}
async function mutate(id,fn){return tx(['lists'],'readwrite',(t,done,abort)=>{const s=t.objectStore('lists');req(s.get(id),r=>{if(!r)return abort(Error('Lista no disponible.'));fn(r);s.put(r);done(r);},abort);});}
async function deleteList(id){return tx(['lists','meta'],'readwrite',(t,done,abort)=>{const s=t.objectStore('lists');s.delete(id);req(s.getAll(),all=>{const next=all.sort((a,b)=>b.received_at.localeCompare(a.received_at))[0]?.id||null;t.objectStore('meta').put(next,'active');done(next);},abort);});}
async function probeStorage(){const key='probe';await tx(['meta'],'readwrite',(t,done,abort)=>req(t.objectStore('meta').put('ok',key),()=>done(true),abort));const saved=await tx(['meta'],'readonly',(t,done,abort)=>req(t.objectStore('meta').get(key),done,abort));if(saved!=='ok')throw Error('Almacenamiento no disponible.');await tx(['meta'],'readwrite',(t,done,abort)=>req(t.objectStore('meta').delete(key),()=>done(true),abort));}
async function checkCache(){
 const seq=++cacheCheckSequence;
 if(!window.isSecureContext||!navigator.serviceWorker){cacheChecked=true;cacheReady=false;updateOffline();return;}
 try{
  const existing=await navigator.serviceWorker.getRegistration('./');
  if(!existing)await navigator.serviceWorker.register('./sw.js');else if(navigator.onLine)existing.update().catch(()=>{});
  const reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Preparación pendiente')),8000))]);
  const worker=navigator.serviceWorker.controller;if(!reg.active||!worker)throw Error('Control offline todavía pendiente.');
  const info=await new Promise((resolve,reject)=>{const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();reject(Error('Caché no comprobada'));},4000);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data);};worker.postMessage({type:'HC_CACHE_CHECK'},[channel.port2]);});
  if(seq===cacheCheckSequence)cacheReady=info.ready===true&&info.font===true&&typeof info.version==='string'&&/^13-build01(?:-[a-z0-9]+)*$/.test(info.version);
 }catch{if(seq===cacheCheckSequence)cacheReady=false;}
 if(seq===cacheCheckSequence){cacheChecked=true;updateOffline();}
}
function updateOffline(){const el=$('offline');const storageError=storageChecked&&!storageReady,cacheError=cacheChecked&&!cacheReady;el.hidden=!(storageError||cacheError);el.textContent=storageError?'Almacenamiento local no disponible.':cacheError?'Uso sin conexión pendiente. Conecta a Internet y vuelve a abrir.':'';}
function status(s){$('status').textContent=s;$('status').hidden=!s;}
function error(s){$('error').textContent=s;$('error').hidden=!s;}
function fmtDate(s){return s.split('-').reverse().join('/');}
function period(r){return fmtDate(r.payload.start_date)+' — '+fmtDate(r.payload.end_date);}
function amount(i){return i.quantity===null?(i.detail||''):(typeof HCMobile!=='undefined'&&active&&HCMobile.approximate(active.id,i.item_id)?'≈ ':'')+[i.quantity.replace('.',','),i.unit].filter(Boolean).join(' ');}
function samePeriod(a,b){return a.payload.period_type===b.payload.period_type&&a.payload.start_date===b.payload.start_date&&a.payload.end_date===b.payload.end_date;}
let screen='menu', conflictReturn=null, revealed=null, stream=null, scanTimer=null, scanEpoch=0, collector=null, scanningBusy=false, scanMode="shopping", scanAbort=null;
function navigate(next,id=null,historyMode='push',context=null){
 if(historyMode==='push'&&history.state)history.replaceState({...history.state,scroll:window.scrollY},'');
 HCMobile.prepare(next,context);
 if(next!=='scan')stopCamera();screen=next;revealed=null;$('shareFallback').hidden=true;if(next!=='conflict')$('conflict').hidden=true;
 if(next==='list'){active=records.find(r=>r.id===id)||null;if(!active)screen='home';}
 if(historyMode==='push')history.pushState({hc:screen,id:active?.id,...HCMobile.state()},'');
 else if(historyMode==='replace')history.replaceState({hc:screen,id:active?.id,...HCMobile.state()},'');
 render();window.scrollTo(0,historyMode==='none'?context?.scroll||0:0);
}
function showList(id){navigate('list',id,(screen==='scan'||screen==='conflict'||screen==='list')?'replace':'push');}
function returnHome(){if(history.state?.hc==='list'||history.state?.hc==='scan'||history.state?.hc==='conflict')history.back();else navigate('home',null,'replace');}
async function refresh(id){records=(await readAll()).sort((a,b)=>b.received_at.localeCompare(a.received_at)||a.id.localeCompare(b.id));active=records.find(r=>r.id===id)||null;if(screen==='list'&&!active)screen='home';render();}
function closeReveal(){revealed=null;document.querySelectorAll('.swipeRow').forEach(el=>{el.classList.remove('revealed');el.querySelector('.deleteAction').tabIndex=-1;});}
function reveal(row,id){closeReveal();revealed=id;row.classList.add('revealed');row.querySelector('.deleteAction').tabIndex=0;}
function removeRecord(r){if(confirm('¿Eliminamos esta lista de la compra?'))run(async()=>{await deleteList(r.id);await refresh(null);navigate('home',null,'replace');});}
function listRow(r){
 const row=document.createElement('div');row.className='swipeRow';
 const del=document.createElement('button');del.type='button';del.className='deleteAction';del.textContent='ELIMINAR';del.tabIndex=-1;del.onclick=()=>removeRecord(r);
 const front=document.createElement('div');front.className='swipeFront';
 const b=document.createElement('button');b.type='button';b.className='choice';b.textContent=period(r);const s=document.createElement('span');const n=r.checked.length,total=r.payload.items.length;s.textContent=n===total?'Compra completada':`${n} de ${total} productos comprados`;b.append(s);b.setAttribute('aria-label',period(r)+', '+s.textContent);
 const pr=document.createElement('progress');pr.max=Math.max(1,total);pr.value=n;pr.setAttribute('aria-label','Progreso de compra');b.append(pr);
 const dots=document.createElement('button');dots.type='button';dots.className='listOptions';dots.textContent='⋯';dots.setAttribute('aria-label','Opciones de esta lista');dots.onclick=()=>revealed===r.id?closeReveal():reveal(row,r.id);
 let start=null,suppress=false;
 front.addEventListener('pointerdown',e=>{if(e.target===dots||e.button!==0)return;start={x:e.clientX,y:e.clientY,id:e.pointerId};suppress=false;});
 front.addEventListener('pointermove',e=>{if(!start||start.id!==e.pointerId)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;if(Math.abs(dy)>18&&Math.abs(dy)>Math.abs(dx)){suppress=true;start=null;return;}if(Math.abs(dx)>25&&Math.abs(dx)>1.5*Math.abs(dy)){suppress=true;try{front.setPointerCapture(e.pointerId);}catch{}}});
 front.addEventListener('pointerup',e=>{if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;start=null;if(Math.abs(dx)>45&&Math.abs(dx)>1.5*Math.abs(dy)){suppress=true;dx<0?reveal(row,r.id):closeReveal();}if(suppress)setTimeout(()=>{suppress=false;},400);});
 front.addEventListener('pointercancel',()=>{start=null;suppress=true;});
 b.onclick=()=>{if(suppress)return;if(revealed===r.id){closeReveal();return;}run(async()=>{await setActive(r.id);await refresh(r.id);showList(r.id);});};
 front.append(b,dots);row.append(del,front);return row;
}
function render(){
 revealed=null;const list=$('listChoices');list.replaceChildren();if(!records.length){const p=document.createElement('p');p.textContent='Todavía no tienes listas.';list.append(p);}records.forEach(r=>list.append(listRow(r)));
 $('lists').hidden=screen!=='home';$('homeActions').hidden=screen!=='home';$('openLists').hidden=screen!=='list';$('scanner').hidden=screen!=='scan';$('conflict').hidden=screen!=='conflict';$('shopping').hidden=screen!=='list'||!active;$('period').textContent=screen==='list'&&active?period(active):'';document.querySelector('footer').hidden=screen!=='home';updateOffline();
 if(screen!=='list'||!active){$('products').replaceChildren();HCMobile.render();return;}
 const total=active.payload.items.length,checked=new Set(active.checked),n=checked.size;
 $('count').textContent=`${n} de ${total} productos comprados`;$('pendingCount').textContent=`${total-n} productos pendientes`;$('progress').max=Math.max(1,total);$('progress').value=n;
 $('completed').hidden=total===0||n!==total;$('hidePurchased').checked=active.hide;
 const parent=$('products');parent.replaceChildren();let visible=0;
 for(const item of active.payload.items){const isChecked=checked.has(item.item_id);if(active.hide&&isChecked)continue;visible++;
  const row=document.createElement('label');row.className='product'+(isChecked?' checked':'');const input=document.createElement('input');input.type='checkbox';input.checked=isChecked;const name=document.createElement('span');name.className='name';name.textContent=item.name;const value=document.createElement('span');value.className='amount';value.textContent=amount(item);row.append(input,name,value);parent.append(row);
  input.onchange=()=>{const want=input.checked,id=active.id;run(async()=>{const updated=await mutate(id,r=>{const marks=new Set(r.checked);want?marks.add(item.item_id):marks.delete(item.item_id);r.checked=[...marks];});active=updated;records=records.map(r=>r.id===id?updated:r);const n=updated.checked.length;row.classList.toggle('checked',want);input.checked=want;if(updated.hide&&want)row.remove();$('count').textContent=`${n} de ${total} productos comprados`;$('pendingCount').textContent=`${total-n} productos pendientes`;$('progress').value=n;$('completed').hidden=total===0||n!==total;$('noRows').hidden=parent.children.length>0;$('noRows').textContent='No quedan productos pendientes visibles.';});};
 }
 $('noRows').hidden=visible>0;$('noRows').textContent=total===0?'No necesitamos comprar nada.':'No quedan productos pendientes visibles.';HCMobile.render();
}
function busyControls(value){document.querySelectorAll('#shopping input,#shopping button,#importButton,#listChoices button,#conflict button,#replaceTarget,#openLists,#cancelScan,#importFileButton,#homeFile,#mobileTabs button,#updateButton,#mobileViews button,#mobileViews select,#scanData').forEach(el=>{el.disabled=value;});}
async function run(fn,ok){if(working)return;working=true;busyControls(true);error('');status('');try{await fn();if(ok)status(ok);}catch(e){error(e instanceof Error&&(e.message.startsWith('La lista está')||e.message.startsWith('La instantánea')||e.message.startsWith('Huella de integridad')||e.message.startsWith('Versión de datos')||e.message.startsWith('Formato de archivo')||e.message.startsWith('Preparación HTML'))?e.message:'No hemos podido guardar o recuperar los cambios. Vuelve a intentarlo. Las listas guardadas no se han borrado.');try{await refresh(active?.id);}catch{storageReady=false;updateOffline();}}finally{working=false;busyControls(false);}}
async function importFile(file){
 if(!file||file.size>HCSnapshot.MAX_BYTES||!file.size)fail();let raw,input;try{raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());input=JSON.parse(raw);}catch{fail();}if(['HC-MOBILE-SNAPSHOT','HC-MOBILE-CONSULTATION'].includes(input?.format)){if(/^ENSAYO_/i.test(file.name))await HCMobile.importProbe(raw);else await HCMobile.importSnapshot(raw);return;}if(file.size>MAX_BYTES)fail();if(screen!=='home'&&screen!=='list'&&screen!=='scan'&&screen!=='conflict')navigate('home',null,'push');await importPayload(input);}
async function importPayload(input){
 const record=await validate(input);
 const duplicate=records.find(r=>r.id===record.id);if(duplicate){await setActive(duplicate.id);await refresh(duplicate.id);showList(duplicate.id);status('Ya tenías esta lista. Conservamos tus marcas.');return;}
 const matches=records.filter(r=>samePeriod(r,record));if(matches.length){candidate=record;const select=$('replaceTarget');select.replaceChildren();matches.forEach(r=>{const opt=document.createElement('option');opt.value=r.id;opt.textContent=period(r)+' · '+new Date(r.received_at).toLocaleString('es-ES')+' · '+r.checked.length+' comprados';select.append(opt);});conflictReturn=screen==='list'?{screen:'list',id:active?.id}:{screen:'home',id:null};navigate('conflict',null,screen==='home'?'push':'replace');return;}
 await storeCandidate(record);
}
async function storeCandidate(record,replaceId=null){const result=await saveNew(record,replaceId);await refresh(result.id);candidate=null;$('conflict').hidden=true;showList(result.id);status(result.duplicate?'Ya tenías esta lista. Conservamos tus marcas.':'');}
function download(data,name,type){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function shareText(){return 'HEMOS COMPRADO\n'+period(active)+'\n\n'+active.payload.items.map(i=>(active.checked.includes(i.item_id)?'☑ ':'☐ ')+i.name+(amount(i)?' — '+amount(i):'')).join('\n');}
function stopCamera(){scanEpoch++;if(scanAbort){scanAbort.abort();scanAbort=null;}clearTimeout(scanTimer);scanTimer=null;scanningBusy=false;if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}const video=$('cameraVideo');if(video)video.srcObject=null;collector=null;}
async function startCamera(mode="shopping",dataOnly=false,retry=false){
 if(working||!storageReady)return;candidate=null;$('conflict').hidden=true;error('');status('');stopCamera();scanMode=mode;const snapshot=mode==='snapshot';navigate('scan',null,retry?'replace':'push');collector=snapshot?new HCTransport.Collector():new HCQR.Collector();$('scanData').hidden=true;$('importFileButton').hidden=snapshot;const epoch=++scanEpoch,scanDeadline=Date.now()+900000;const video=$('cameraVideo');$('scanStatus').textContent=snapshot?'Escanea el QR de actualización.':'Escanea el código de HEMOS COMIDO.';
 try{if(!navigator.mediaDevices?.getUserMedia||typeof jsQR!=='function')throw Error('Cámara no disponible');const acquired=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});if(epoch!==scanEpoch||screen!=='scan'||document.hidden){acquired.getTracks().forEach(t=>t.stop());return;}stream=acquired;stream.getVideoTracks().forEach(t=>t.addEventListener('ended',()=>{if(epoch===scanEpoch){stopCamera();$('scanStatus').textContent='Cámara interrumpida. Vuelve a abrir el lector o importa un archivo.';}},{once:true}));video.srcObject=stream;await video.play();if(epoch!==scanEpoch)return;
  const canvas=$('scanCanvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
  const tick=async()=>{if(epoch!==scanEpoch||screen!=='scan'||document.hidden)return;if(snapshot&&Date.now()>scanDeadline){stopCamera();$('scanStatus').textContent='Escaneo caducado. Vuelve a intentarlo.';$('scanData').hidden=false;return;}
   try{if(video.readyState>=2&&video.videoWidth&&video.videoHeight&&!scanningBusy){const scale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);ctx.drawImage(video,0,0,canvas.width,canvas.height);const image=ctx.getImageData(0,0,canvas.width,canvas.height);const code=jsQR(image.data,image.width,image.height,{inversionAttempts:'dontInvert'});
    if(code){scanningBusy=true;let viaNetwork=false;try{
      if(snapshot){let result;
        if(code.data.startsWith('HCM1:')){if(collector.key)throw Error('Cancela la lectura anterior.');const packet=await HCCompact.decode(code.data,validate);if(epoch!==scanEpoch)return;stopCamera();await run(()=>HCMobile.importPacket(packet));if(screen==='scan')navigate('update',null,'replace');return;}
        if(code.data.startsWith('HCS1:')&&!dataOnly){
          // Do not mix a partial optical transfer with a new session.
          if(collector.key)throw Error('Termina o cancela el QR de datos.');
          HCTransport.parseSession(code.data);viaNetwork=true;scanAbort=new AbortController();$('scanStatus').textContent='Recibiendo datos…';
          try{result=await HCTransport.receiveSession(code.data,{signal:scanAbort.signal,onProgress:(n,total)=>{if(epoch===scanEpoch&&total>0)$('scanStatus').textContent=`Recibiendo datos: ${Math.min(100,Math.floor(n/total*100))}%`;}});}
          catch(e){if(epoch===scanEpoch){stopCamera();$('scanStatus').textContent=e.message==='Sesión caducada.'?'Sesión caducada. Genera otro QR.':'No se pudo conectar por Wi-Fi. Usa el QR único óptico o las opciones de recuperación.';$('scanData').hidden=false;}return;}
        }else if(code.data.startsWith('HCD1:')){result=await collector.add(code.data);if(epoch!==scanEpoch)return;$('scanStatus').textContent=`Recibidos ${result.received} de ${result.total} códigos.`;}
        else throw Error('Escanea un QR de actualización compatible.');
        if(epoch!==scanEpoch)return;
        if(result?.raw){await HCSnapshot.parse(result.raw,validate);if(epoch!==scanEpoch)return;stopCamera();await run(()=>result.demo?HCMobile.importProbe(result.raw):HCMobile.importSnapshot(result.raw));if(screen==='scan')navigate('update',null,'replace');return;}
      }else{const result=await collector.add(code.data);if(epoch!==scanEpoch)return;$('scanStatus').textContent=result.total>1?`Recibidos ${result.received} de ${result.total} códigos.`:'Lista recibida.';if(result.payload){if(result.payload.schema_version!==1)throw Error('Código QR dañado o incompatible.');await validate(result.payload);if(epoch!==scanEpoch)return;stopCamera();await run(()=>importPayload(result.payload));if(screen==='scan')navigate('home',null,'replace');return;}}
     }catch(e){if(epoch===scanEpoch){if(viaNetwork){stopCamera();$('scanStatus').textContent='Copia no válida. Usa el QR único o la recuperación.';$('scanData').hidden=false;return;}$('scanStatus').textContent=e.message||'Código no válido.';}}finally{if(epoch===scanEpoch)scanningBusy=false;}}

   }}catch{if(epoch===scanEpoch)$('scanStatus').textContent='No se pudo leer el código. Inténtalo de nuevo.';}
   if(epoch===scanEpoch)scanTimer=setTimeout(tick,180);
  };tick();
 }catch{if(epoch===scanEpoch){stopCamera();$('scanStatus').textContent='No se ha podido abrir la cámara. Puedes importar un archivo.';}}
}
function setHandlers(){
 $('openLists').onclick=()=>{if(!working){candidate=null;$('conflict').hidden=true;status('');error('');returnHome();}};
 $('importButton').onclick=()=>startCamera('shopping');$('scanData').onclick=()=>startCamera('snapshot',true,true);
 $('cancelScan').onclick=()=>{stopCamera();returnHome();};
 $('importFileButton').onclick=()=>{const dest=scanMode==='snapshot'?'update':'home';stopCamera();navigate(dest,null,'replace');$('file').click();};
 $('homeFile').onclick=()=>$('file').click();
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('.swipeRow'))closeReveal();});
 window.addEventListener('popstate',e=>{candidate=null;$('conflict').hidden=true;$('shareFallback').hidden=true;const state=e.state;navigate(HCMobile.ownScreens.has(state?.hc)?state.hc:state?.hc==='list'?'list':'home',state?.id,'none',state);});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&screen==='scan'){navigate(scanMode==='snapshot'?'update':'home',null,'replace');}});
 window.addEventListener('pagehide',stopCamera);window.addEventListener('pageshow',()=>{if(screen==='scan'&&!stream)navigate(scanMode==='snapshot'?'update':'home',null,'replace');});
 $('file').onchange=()=>{const f=$('file').files[0];$('file').value='';if(f)run(()=>importFile(f));};
 $('keepNew').onclick=()=>candidate&&run(()=>storeCandidate(candidate));
 $('replaceOld').onclick=()=>{if(candidate&&confirm('¿Sustituimos esta lista? Se perderán sus marcas actuales.'))run(()=>storeCandidate(candidate,$('replaceTarget').value));};
 $('cancelConflict').onclick=()=>{candidate=null;const back=conflictReturn||{screen:'home'};if(back.screen==='home')returnHome();else navigate(back.screen,back.id,'replace');};
 $('hidePurchased').onchange=()=>{const want=$('hidePurchased').checked,id=active.id;run(async()=>{await mutate(id,r=>{r.hide=want;});await refresh(id);});};
 $('reset').onclick=()=>{if(active&&confirm('¿Desmarcamos todos los productos de esta lista?')){const id=active.id;run(async()=>{await mutate(id,r=>{r.checked=[];});await refresh(id);},'Marcas restablecidas.');}};
 $('remove').onclick=()=>{if(active&&confirm('¿Eliminamos esta lista de la compra del '+period(active)+'?')){const id=active.id;run(async()=>{await deleteList(id);await refresh(null);navigate('home',null,'replace');},'Lista eliminada de este dispositivo.');}};
 $('share').onclick=async()=>{if(!active)return;const text=shareText();if(navigator.share){try{await navigator.share({title:'Hemos Comprado',text});return;}catch(e){if(e.name==='AbortError')return;}}$('shareText').value=text;$('shareFallback').hidden=false;$('shareText').focus();};
 $('copyText').onclick=async()=>{try{await navigator.clipboard.writeText($('shareText').value);status('Texto copiado.');}catch{$('shareText').select();status('Selecciona el texto y pulsa Copiar.');}};
 $('closeShare').onclick=()=>$('shareFallback').hidden=true;
 $('backup').onclick=async()=>{if(!active)return;const data=JSON.stringify({backup_version:1,list:active.payload,checked:active.checked,hide:active.hide}),name='HEMOS_COMPRADO_'+active.payload.start_date+'_copia.json';
  try{const file=new File([data],name,{type:'application/json'});if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:'Copia de Hemos Comprado'});return;}}catch(e){if(e.name==='AbortError')return;}
  download(data,name,'application/json');};
 $('persist').onclick=async()=>{try{const granted=await navigator.storage?.persist?.();status(granted?'Almacenamiento protegido.':'No se pudo proteger el almacenamiento. Guarda una copia.');}catch{status('No se pudo proteger el almacenamiento.');}};
}
async function init(){
 history.replaceState({hc:'menu'},'');
 $('importButton').disabled=true;
 try{db=await openDB();await probeStorage();storageReady=true;storageChecked=true;setHandlers();HCMobile.bind();await HCMobile.reload();await refresh(null);$('importButton').disabled=false;}
 catch{storageReady=false;storageChecked=true;error('No se ha podido abrir el almacenamiento local. No guardaremos ninguna lista hasta que esté disponible.');updateOffline();}
 if(navigator.serviceWorker){navigator.serviceWorker.addEventListener('controllerchange',checkCache);window.addEventListener('pageshow',checkCache);}
 await checkCache();
}
init();
