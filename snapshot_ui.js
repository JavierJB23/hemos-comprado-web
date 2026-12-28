/* BLOCK 11 — extends the existing purchase PWA, using its same database/transactions. */
(function(root){'use strict';
 const modes=['weekly','biweekly','monthly'],labels={weekly:'SEMANAL',biweekly:'BISEMANAL',monthly:'MENSUAL'};
 const ownScreens=new Set(['menu','plan','pantry','update']);
 let snapshots=[],presentations={},view={mode:null,week:0,recipe:null},pantryQuery='';
 const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
 const btn=(text,action,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=()=>{if(!working)action();};return b;};
 const title=s=>el('h2',s);const caption=s=>el('p',s,'muted');
 const box=(...children)=>{const e=el('section',undefined,'panel');e.append(...children);return e;};
 const selected=()=>snapshots.find(r=>r.mode===view.mode)||null;
 const packet=()=>selected()?.packet||null;
 const modeRecord=m=>snapshots.find(r=>r.mode===m)||null;
 const range=p=>fmtDate(p.plan.start_date)+' — '+fmtDate(p.plan.end_date);
 const captured=r=>`Último recibido: ${new Date(r.received_at).toLocaleString('es-ES')} · ${r.packet.source.label}`;
 const latest=()=>snapshots.slice().sort((a,b)=>b.received_at.localeCompare(a.received_at))[0]||null;
 const civilToday=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
 function dayLabel(s){const [y,m,d]=s.split('-').map(Number);return new Intl.DateTimeFormat('es-ES',{weekday:'long',day:'numeric',month:'long'}).format(new Date(y,m-1,d,12));}
 function modePicker(){const s=el('select');s.setAttribute('aria-label','Periodo guardado');for(const mode of modes){const r=modeRecord(mode),o=el('option',labels[mode]+(r?' · '+range(r.packet):' · Aún no recibido'));o.value=mode;o.disabled=!r;s.append(o);}s.value=view.mode||'';s.onchange=()=>{view.mode=s.value;view.week=0;pantryQuery='';navigate(screen,null,'replace',view);};return s;}
 function context(p){return caption(`${labels[p.plan.period_type]} · ${range(p)}`);}
 function updateLink(){return btn('HEMOS ACTUALIZADO',()=>navigate('update',null,'push'),'primary');}
 function empty(){return box(title('Aún no recibido'),updateLink());}
 async function reload(){
  const data=await tx(['snapshots','presentations','meta'],'readonly',(t,done,abort)=>{
   const result={};let remaining=3;const got=(k,v)=>{result[k]=v;if(!--remaining)done(result);};
   req(t.objectStore('snapshots').getAll(),v=>got('snapshots',v),abort);req(t.objectStore('presentations').getAll(),v=>got('presentations',v),abort);req(t.objectStore('meta').get('mobile_context'),v=>got('mode',v),abort);
  });
  const valid=[];for(const r of data.snapshots){try{if(r.mode!==r.packet.plan.period_type||typeof r.received_at!=='string')throw Error('Datos guardados no válidos');await (r.packet.format==='HC-MOBILE-CONSULTATION'?HCCompact.validate(r.packet,validate):HCSnapshot.validate(r.packet,validate));valid.push(r);}catch{error('Una copia guardada no ha superado la validación. No se ha borrado. Vuelve a importarla desde Windows.');}}
  snapshots=valid;presentations=Object.fromEntries(data.presentations.map(r=>[r.id,r.items]));
  if(!modeRecord(view.mode))view.mode=modeRecord(data.mode)?data.mode:latest()?.mode||null;
 }
 function selectMode(mode){if(!modeRecord(mode))return;view.mode=mode;view.week=0;view.recipe=null;pantryQuery='';}
 function state(){return {...view};}
 function prepare(next,ctx){if(ctx){if(modes.includes(ctx.mode))view.mode=ctx.mode;if(Number.isInteger(ctx.week))view.week=Math.max(0,ctx.week);if(typeof ctx.recipe==='string'||ctx.recipe===null)view.recipe=ctx.recipe;}if(!modeRecord(view.mode))view.mode=latest()?.mode||null;}
 function mealPair(p,day,week){const e=el('div',undefined,'hc-meal-pair');for(const meal of ['COMIDA','CENA']){const slot=p.plan.slots.find(s=>s.date===day&&s.meal===meal);const col=el('div');col.append(el('span',meal,'hc-kicker'));if(slot)col.append(el('p',slot.title??p.recipes?.find(r=>r.id===slot.recipe_id)?.name??'No disponible','hc-meal'));else col.append(caption('No disponible'));e.append(col);}return e;}
 function renderMenu(target){
  const today=civilToday(),eligible=snapshots.filter(r=>r.packet.plan.start_date<=today&&r.packet.plan.end_date>=today);const r=eligible.find(r=>r.mode===view.mode)||eligible.sort((a,b)=>b.received_at.localeCompare(a.received_at))[0];
  const todayCard=box(title('¿Qué comemos hoy?'));todayCard.classList.add('hc-today');
  if(r){const p=r.packet,week=Math.floor((Date.parse(today)-Date.parse(p.plan.start_date))/86400000/7);todayCard.append(caption(dayLabel(today)+' · '+labels[r.mode]),mealPair(p,today,week));if(eligible.length>1){const select=el('select');select.setAttribute('aria-label','Menú de hoy');for(const e of eligible){const o=el('option',labels[e.mode]+' · '+range(e.packet));o.value=e.mode;select.append(o);}select.value=r.mode;select.onchange=()=>{selectMode(select.value);render();};todayCard.append(select);}}
  else todayCard.append(caption('No hay menú guardado para hoy.'));target.append(todayCard);
  for(const mode of modes){const r=modeRecord(mode);const card=btn('',()=>r?(selectMode(mode),navigate('plan',null,'push',view)):navigate('update',null,'push'),'hc-mode');card.append(el('strong',labels[mode]),el('span',HCSnapshot.periods[mode]+' días'),caption(r?range(r.packet):'Aún no recibido'));if(r)card.append(caption(captured(r)));target.append(card);}
 }
 function renderPlan(target){const p=packet();if(!p){target.append(empty());return;}const all=[...new Set(p.plan.slots.map(s=>s.date))].sort(),total=Math.ceil(all.length/7);view.week=Math.min(view.week,total-1);const start=view.week*7,days=all.slice(start,start+7);
  target.append(btn('← Menús guardados',()=>navigate('menu',null,'replace')),el('h2',range(p),'hc-plan-range'));
  if(total>1){const weeks=el('nav',undefined,'hc-weeks');weeks.setAttribute('aria-label','Semanas del menú');for(let i=0;i<total;i++){const b=btn('Semana '+(i+1),()=>{view.week=i;navigate('plan',null,'replace',view);},view.week===i?'primary':'');b.setAttribute('aria-current',view.week===i?'true':'false');weeks.append(b);}target.append(weeks);}
  const today=civilToday();if(all.includes(today)&&!days.includes(today))target.append(btn('Ir a hoy',()=>{view.week=Math.floor(all.indexOf(today)/7);navigate('plan',null,'replace',view);}));
  for(const day of days){const card=box(el('h3',dayLabel(day)),mealPair(p,day,view.week));card.classList.add('hc-postit');if(day===today){card.classList.add('hc-is-today');card.prepend(el('span','HOY','hc-kicker'));}target.append(card);}
 }
 const formatQty=(q,u,approx=false)=>q===null?'No especificado':(approx?'≈ ':'')+q.replace('.',',')+(u?' '+u:'');
 function renderPantry(target){target.append(title('HEMOS ALMACENADO'));if(!packet()){target.append(empty());return;}const p=packet();target.append(modePicker(),context(p),caption(captured(selected())));
  const rationBlock=box(el('h2','HEMOS ALMACENADO RACIONES'));rationBlock.classList.add('hc-rations-block');
  if(typeof p.plan.rations!=='string'&&typeof p.plan.rations_used!=='string'&&typeof p.plan.rations_v4!=='string')rationBlock.append(caption('Información de raciones no disponible. Actualiza desde Windows.'));
  else {const ordered=[...p.plan.slots].sort((a,b)=>a.date.localeCompare(b.date)||['COMIDA','CENA'].indexOf(a.meal)-['COMIDA','CENA'].indexOf(b.meal));for(const [i,s] of ordered.entries()){const n=typeof p.plan.rations_v4==='string'?parseInt(p.plan.rations_v4[i],16):typeof p.plan.rations_used==='string'?(parseInt(p.plan.rations_used[Math.floor(i/2)],16)>>(2*(i%2)))&3:(parseInt(p.plan.rations[Math.floor(i/4)],16)&(1<<(i%4)))?2:0;const row=el('div',undefined,'hc-ration-row');const info=el('div');info.append(caption(dayLabel(s.date)+' · '+s.meal),el('p',s.title??p.recipes?.find(r=>r.id===s.recipe_id)?.name??'No disponible','hc-meal'));row.append(info,el('span',n+' '+(n===1?'ración':'raciones'),'hc-ration-state '+(n>=2?'hc-ration-yes':'hc-ration-no')));rationBlock.append(row);}}
  const ingredientBlock=box(el('h2','HEMOS ALMACENADO INGREDIENTES'));ingredientBlock.classList.add('hc-ingredients-block');target.append(rationBlock,ingredientBlock);
  const input=el('input');input.type='search';input.placeholder='Buscar ingrediente';input.setAttribute('aria-label','Buscar ingrediente');input.value=pantryQuery;const filter=el('div',undefined,'hc-filter');filter.append(input,btn('Limpiar',()=>{pantryQuery='';input.value='';rows();}));ingredientBlock.append(filter);const holder=el('div');ingredientBlock.append(holder);
  function rows(){holder.replaceChildren();const groups=new Map();for(const r of p.pantry){if(!r.name.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().includes(pantryQuery.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()))continue;const key=r.group;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}for(const entries of groups.values()){const card=box(el('h3',entries[0].name));for(const r of entries){const e=el('div',undefined,'hc-stock-row');if(r.kind==='QUANTIFIED'){e.append(el('p','Necesitamos: '+formatQty(r.required,r.unit,r.approximate)),el('p','Tenemos: '+(r.review_required?'Revisar existencias':formatQty(r.available,r.unit,r.stock_approximate))),el('p','Falta: '+(r.review_required?'Pendiente de revisión':formatQty(r.missing,r.unit,r.approximate||r.stock_approximate))));if(!r.review_required)e.append(el('span',r.missing==='0'?'Suficiente':r.available==='0'?'Sin stock':'Stock parcial','hc-kicker'));}else if(r.kind==='PANTRY')e.append(el('p','Tenemos: '+(r.review_required?'Revisar':r.have?'Sí':'No')));else e.append(el('p',r.detail||'Cantidad no especificada'));card.append(e);}holder.append(card);}if(!groups.size)holder.append(caption(p.pantry.length?'No hay coincidencias.':'No hay necesidades.'));}
  input.oninput=()=>{pantryQuery=input.value;rows();};rows();
 }
 function renderUpdate(target){target.append(btn('← Atrás',()=>history.back()),title('HEMOS ACTUALIZADO'));const r=selected();
  if(r)target.append(caption(labels[r.mode]+' · '+range(r.packet)),caption(captured(r)));
  target.append(btn('ESCANEAR QR',()=>startCamera('snapshot'),'primary'));const actions=el('details');actions.append(el('summary','Opciones'),btn('IMPORTAR ARCHIVO',()=>{$('file').click();}));
  if(r){actions.append(btn('Guardar copia del menú',()=>download(HCSnapshot.canonical(r.packet),`HemosComido_${r.packet.plan.start_date}_${r.mode}.hcdata.json`,'application/json')));
   if(!records.some(x=>x.id===r.packet.shopping.list_id))actions.append(btn('Recuperar lista asociada',()=>run(async()=>{await saveNew(await validate(r.packet.shopping));await refresh(r.packet.shopping.list_id);showList(r.packet.shopping.list_id);}))); 
   actions.append(btn('Eliminar copia de '+labels[r.mode],()=>{if(confirm('¿Eliminar este menú? Las listas no se borrarán.'))run(async()=>{await tx(['snapshots'],'readwrite',(t,done,abort)=>req(t.objectStore('snapshots').delete(r.mode),done,abort));await reload();render();});},'danger'));}actions.append(btn('Copias históricas',()=>run(async()=>{const history=await tx(['meta'],'readonly',(t,done,abort)=>{const a=[];const q=t.objectStore('meta').openCursor();req(q,c=>{if(c){if(typeof c.key==='string'&&c.key.startsWith('historical_snapshot:'))a.push(c.value);c.continue();}else done(a);},abort);});if(!history.length){status('No hay copias históricas.');return;}const holder=el('div');for(const r of history)holder.append(btn(labels[r.mode]+' · '+range(r.packet),()=>download(HCSnapshot.canonical(r.packet),`HemosComido_historico_${r.packet.plan.start_date}_${r.mode}.hcdata.json`,'application/json')));actions.append(holder);})));target.append(actions);
 }
 function renderMobile(){const target=$('mobileViews');if(!target)return;const own=ownScreens.has(screen);target.hidden=!own;target.replaceChildren();if(own){if(screen==='menu')renderMenu(target);else if(screen==='plan')renderPlan(target);else if(screen==='pantry')renderPantry(target);else renderUpdate(target);}
  const tab=screen==='pantry'?'pantry':['home','list','scan','conflict'].includes(screen)?'home':'menu';for(const b of document.querySelectorAll('#mobileTabs button'))b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false');$('mobileTabs').hidden=['scan','conflict'].includes(screen);$('updateButton').hidden=['scan','conflict','update'].includes(screen);
 }
 function bind(){for(const b of document.querySelectorAll('#mobileTabs button'))b.onclick=()=>{if(!working){if(screen!==b.dataset.tab)navigate(b.dataset.tab,null,'push');}};$('updateButton').onclick=()=>{if(!working)navigate('update',null,'push');};}
 async function importSnapshot(raw){status('Validando datos…');return importPacket(await HCCompact.parse(raw,validate));}
 async function importPacket(p){if(p.demo===true)return importProbePacket(p);const mode=p.plan.period_type,old=modeRecord(mode);const expected=old?.packet.snapshot_id||null;const duplicate=expected===p.snapshot_id;
  if(old&&!duplicate&&!confirm(`¿Sustituir ${labels[mode]} (${range(old.packet)}) por ${range(p)}? Las listas y marcas se conservan.`)){status('Actualización cancelada.');return;}
  const record=await validate(p.shopping);status('Guardando…');
  await tx(['snapshots','lists','presentations','meta'],'readwrite',(t,done,abort)=>{
   const ss=t.objectStore('snapshots'),ls=t.objectStore('lists'),ms=t.objectStore('meta'),ps=t.objectStore('presentations');req(ss.get(mode),current=>{if((current?.packet.snapshot_id||null)!==expected)return abort(Error('La instantánea está siendo modificada en otra ventana. Reintenta.'));
    req(ls.get(record.id),existing=>{if(!existing)ls.put(record);if(!duplicate){if(current?.packet.format==='HC-MOBILE-SNAPSHOT'&&p.format==='HC-MOBILE-CONSULTATION')ms.put(current,'historical_snapshot:'+current.packet.snapshot_id);ss.put({mode,packet:p,received_at:new Date().toISOString()});}ps.put({id:record.id,items:p.shopping_presentation.items});ms.put(mode,'mobile_context');done(true);},abort);
   },abort);
  });
  await reload();if(modeRecord(mode)?.packet.snapshot_id!==p.snapshot_id)throw Error('No se pudo verificar el menú guardado.');await refresh(null);if(!records.some(x=>x.id===record.id)||HCSnapshot.canonical(presentations[record.id])!==HCSnapshot.canonical(p.shopping_presentation.items))throw Error('No se pudo verificar la compra guardada.');selectMode(mode);navigate('plan',null,'replace',view);status(duplicate?'Ya tenías estos datos. Conservamos tus marcas.':'Datos guardados.');
 }
 async function importProbe(raw){return importProbePacket(await HCCompact.parse(raw,validate));}
 async function importProbePacket(p){const proof={id:p.snapshot_id,received_at:new Date().toISOString()};await tx(['meta'],'readwrite',(t,done,abort)=>req(t.objectStore('meta').put(proof,'mobile_probe'),done,abort));const saved=await tx(['meta'],'readonly',(t,done,abort)=>req(t.objectStore('meta').get('mobile_probe'),done,abort));if(saved?.id!==proof.id)throw Error('No se guardó el ensayo.');navigate('update',null,'replace');status('Ensayo recibido. Tu menú no ha cambiado.');}
 function approximate(id,item){return !!presentations[id]?.[item]?.approximate;}
 root.HCMobile={ownScreens,state,prepare,reload,render:renderMobile,bind,importSnapshot,importPacket,importProbe,approximate};
})(globalThis);
