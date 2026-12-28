/* HCM1 — static consultation QR, never a recipe library. No network or storage. */
(function(root){'use strict';
 const MAX_RAW=2*1024*1024, MAX_CHARS=3391, BASE45='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
 const modes=['weekly','biweekly','monthly'],kinds=['QUANTIFIED','PANTRY','UNQUANTIFIED'];
 const must=(ok,msg='QR de actualización no válido.')=>{if(!ok)throw Error(msg);};
 const text=(s,n,nullable=false,nonempty=false)=>nullable&&s===null||typeof s==='string'&&[...s].length<=n&&(!nonempty||!!s.trim())&&!/[\uD800-\uDFFF]/u.test(s);
 const qty=v=>v===null||typeof v==='string'&&/^\d{1,40}(?:\.\d{1,40})?$/.test(v)&&!/[\r\n]/.test(v);
 const integer=(n,max)=>{must(Number.isInteger(n)&&n>=0&&n<max);return n;};
 const at=(a,n)=>a[integer(n,a.length)];const row=(x,n)=>must(Array.isArray(x)&&x.length===n);
 const toHex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s.length===10&&!isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s&&!s.startsWith('0000');
 const day=(s,i)=>{const v=new Date(Date.parse(s+'T00:00:00Z')+86400000*i).toISOString().slice(0,10);must(dateOK(v));return v;};
 const hash=async v=>HCSnapshot.hash(v);
 function longHash(s){must(typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&s.length===43);const b=atob(s.replace(/-/g,'+').replace(/_/g,'/')+'=');must(b.length===32&&btoa(b).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')===s);return toHex(Uint8Array.from(b,c=>c.charCodeAt(0)));}
 function dictionary(a,limit,max,nullable){must(Array.isArray(a)&&a.length<=max&&a.every(v=>text(v,limit,nullable,!nullable))&&new Set(a).size===a.length);}
 function derivedKey(name,kind,dimension){let k=name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'');if(/[^\x00-\x7f]/.test(k)||/[\x00-\x08\x0e-\x1f]/.test(k))return null;k=k.replace(/[ \t\r\n\f\v]+/g,' ').replace(/^ +| +$/g,'');if(!k)return null;return kind==='QUANTIFIED'?(typeof dimension==='string'?'ingredient:'+k+':'+dimension:null):(kind==='PANTRY'?'pantry:':'raw:')+k;}
 async function expand(w,validateLegacy){
  must(Array.isArray(w)&&(w.length===15||w.length===16));const [ver,demo,m,start,shortId,stamp,label,titles,slots,names,units,dims,rows,buy]=w;const expectedId=w.at(-1);
  must([1,2,3,4].includes(ver)&&w.length===(ver===1?15:16)&&typeof demo==='boolean');const mode=at(modes,m),days=HCSnapshot.periods[mode];must(dateOK(start));const end=day(start,days-1),pid=longHash(shortId);
  must(typeof stamp==='string'&&stamp.length<=40&&/(?:Z|[+-]\d\d:\d\d)$/.test(stamp)&&!isNaN(Date.parse(stamp))&&text(label,100,false,true));
  dictionary(titles,500,60,false);dictionary(names,500,6000,false);dictionary(units,100,6001,true);dictionary(dims,200,4001,true);
  must(Array.isArray(slots)&&slots.length===2*days);const plan={plan_id:pid,period_type:mode,start_date:start,end_date:end,slots:slots.map((s,i)=>({date:day(start,Math.floor(i/2)),meal:i%2?'CENA':'COMIDA',title:at(titles,s)}))};must(new Set(slots).size===titles.length);
  if(ver===2)plan.rations=HCSnapshot.validateRations(w[14],days*2);
  if(ver===3)plan.rations_used=HCSnapshot.validateRationsUsed(w[14],days*2);
  if(ver===4)plan.rations_v4=HCSnapshot.validateRationsV4(w[14],days*2);
  must(Array.isArray(rows)&&rows.length<=4000);const pantry=[],seen=new Set();
  for(const r of rows){row(r,11);const [identity,n,k,required,available,u,d,have,flags,wireMissing,detail]=r;const name=at(names,n),kind=at(kinds,k),unit=at(units,u),dimension=at(dims,d);integer(flags,8);let id;if(identity===0){const key=derivedKey(name,kind,dimension);must(key!==null);id=await hash(key);}else{row(identity,2);const [t,v]=identity;integer(t,2);if(t===0)must(text(v,2000,false,true));id=t===0?await hash(v):longHash(v);}must(!seen.has(id));seen.add(id);if(wireMissing===0)must(required!==null);const missing=wireMissing===0?required:wireMissing;must([required,available,missing].every(qty)&&(have===null||typeof have==='boolean')&&text(detail,4000,true));const review_required=!!(flags&4);
   if(kind==='QUANTIFIED')must(required!==null&&have===null&&(available!==null||review_required));else must(required===null&&available===null&&missing===null);if(review_required)must(missing===null&&available===null);
   pantry.push({id,group:await hash(['display-name',name]),name,kind,required,available,unit,dimension,have,approximate:!!(flags&1),stock_approximate:!!(flags&2),review_required,missing,detail});
  }
  must(Array.isArray(buy)&&buy.length<=2000);const items=[],meta={};
  for(const r of buy){must(Array.isArray(r)&&r.length>=2&&r.length<=6);const [i,mask,...values]=r;integer(mask,32);const st=at(pantry,i),item_id=st.id;must(!Object.hasOwn(meta,item_id));const fields=[st.name,st.missing,st.unit,st.detail];let cursor=0;for(let bit=0;bit<4;bit++){if(mask&(1<<bit)){must(cursor<values.length);const v=values[cursor++];fields[bit]=bit===0?at(names,v):bit===2?at(units,v):v;}}must(cursor===values.length);const [name,quantity,unit,detail]=fields;must(qty(quantity)&&text(detail,2000,true));meta[item_id]={approximate:!!(mask&16)};items.push({item_id,name,quantity,unit,detail});}
  const content={schema_version:1,plan_id:pid,period_type:mode,start_date:start,end_date:end,items};const shopping={...content,list_id:await hash(content),created_at:stamp};await validateLegacy(shopping);
  const p={format:'HC-MOBILE-CONSULTATION',schema_version:1,demo,source:{label},captured_at:stamp,plan,pantry,shopping,shopping_presentation:{version:1,items:meta}};
  const logical=Object.fromEntries(Object.entries(p).filter(([k])=>!['source','captured_at'].includes(k)));logical.shopping=Object.fromEntries(Object.entries(shopping).filter(([k])=>k!=='created_at'));p.snapshot_id=await hash(logical);must(p.snapshot_id===longHash(expectedId),'La proyección no coincide con su identidad.');return p;
 }
 function decode45(s){must(s.length%3!==1);const b=[];for(let i=0;i<s.length;i+=3){const v=s.slice(i,i+3),a=[...v].map(c=>BASE45.indexOf(c));must(a.every(n=>n>=0));const n=a.reduce((s,n,j)=>s+n*45**j,0);must(n<(v.length===3?65536:256));if(v.length===3)b.push(n>>8,n&255);else b.push(n);}return Uint8Array.from(b);}
 async function rawBytes(bytes){must(typeof DecompressionStream==='function','Este navegador no puede leer QR comprimidos.');const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();let n=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;must(n<=MAX_RAW,'Copia demasiado grande.');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}const raw=new Uint8Array(n);let i=0;for(const c of chunks){raw.set(c,i);i+=c.length;}return new TextDecoder('utf-8',{fatal:true}).decode(raw);}
 async function decode(frame,validateLegacy){must(typeof frame==='string'&&frame.startsWith('HCM1:')&&frame.length<=MAX_CHARS);const bytes=decode45(frame.slice(5));must(bytes.length>32);const packed=bytes.slice(32);must(toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',packed)))===toHex(bytes.slice(0,32)),'Huella de integridad incorrecta.');const raw=await rawBytes(packed);const wire=JSON.parse(raw);must(HCSnapshot.canonical(wire)===raw);const p=await expand(wire,validateLegacy);return {...p,wire};}
 async function validate(p,validateLegacy){must(p?.format==='HC-MOBILE-CONSULTATION'&&new TextEncoder().encode(HCSnapshot.canonical(p.wire)).length<=MAX_RAW);const restored={...await expand(p.wire,validateLegacy),wire:p.wire};must(HCSnapshot.canonical(restored)===HCSnapshot.canonical(p));return p;}
 async function parse(raw,validateLegacy){must(typeof raw==='string'&&new TextEncoder().encode(raw).length<=HCSnapshot.MAX_BYTES);const p=JSON.parse(raw);must(HCSnapshot.canonical(p)===raw);return p?.format==='HC-MOBILE-CONSULTATION'?validate(p,validateLegacy):HCSnapshot.parse(raw,validateLegacy);}
 root.HCCompact={expand,decode,validate,parse,MAX_CHARS,MAX_RAW};
})(globalThis);
