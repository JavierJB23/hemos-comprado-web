/* HCQ2 single QR: compact rows with original identity keys. HCQ1 read compatibility. */
(function(root){'use strict';
 const CHUNK=720, MAX_PARTS=256, MAX_RAW=2*1024*1024;
 const invalid=()=>new Error('Código QR dañado o incompatible.');
 function parse(text){
  if(typeof text!=='string'||text.length>810)throw invalid();
  const m=/^HCQ1:([a-f0-9]{64}):([1-9]\d{0,2}):([1-9]\d{0,2}):([A-Za-z0-9_-]{1,720})$/.exec(text);
  if(!m)throw invalid();const [,id,a,b,part]=m,index=Number(a),total=Number(b);
  if(total>MAX_PARTS||index>total||(index<total&&part.length!==CHUNK))throw invalid();
  return {id,index,total,part};
 }
 async function unpack(encoded,id){
  if(encoded.length>CHUNK*MAX_PARTS||encoded.length%4===1)throw invalid();
  const s=encoded.replace(/-/g,'+').replace(/_/g,'/');
  const bytes=Uint8Array.from(atob(s),x=>x.charCodeAt(0));
  return unpackBytes(bytes,id);
 }
 async function unpackBytes(bytes,id){
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest!==id)throw invalid();
  if(typeof DecompressionStream!=='function')throw new Error('Este navegador no puede leer listas comprimidas. Usa Importar archivo.');
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let length=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>MAX_RAW)throw invalid();chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const raw=new Uint8Array(length);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.length;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{throw invalid();}
 }
 const MAX_SINGLE_CHARS=3391, BASE45='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
 function decode45(s){
  if(s.length%3===1)throw invalid();const bytes=[];
  for(let i=0;i<s.length;i+=3){const a=BASE45.indexOf(s[i]),b=BASE45.indexOf(s[i+1]);if(a<0||b<0)throw invalid();
   if(i+2<s.length){const c=BASE45.indexOf(s[i+2]),n=a+45*b+2025*c;if(c<0||n>65535)throw invalid();bytes.push(n>>8,n&255);}
   else{const n=a+45*b;if(n>255)throw invalid();bytes.push(n);}
  }return Uint8Array.from(bytes);
 }
 const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
 async function identity(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(v)))),b=>b.toString(16).padStart(2,'0')).join('');}
 async function unpackSingle(text){
  if(typeof text!=='string'||text.length>MAX_SINGLE_CHARS)throw invalid();
  if(!text.startsWith('HCQ2:'))throw invalid();const bytes=decode45(text.slice(5));if(bytes.length<=32)throw invalid();
  const id=Array.from(bytes.slice(0,32),b=>b.toString(16).padStart(2,'0')).join('');
  const compact=await unpackBytes(bytes.slice(32),id);
  if(!Array.isArray(compact)||compact.length!==6)throw invalid();
  const [plan_id,period_type,start_date,end_date,created_at,rows]=compact;
  if(!Array.isArray(rows)||rows.length>2000)throw invalid();
  const items=[];const seen=new Set();
  for(const row of rows){
   if(!Array.isArray(row)||row.length!==5||typeof row[0]!=='string')throw invalid();
   const [key,name,quantity,unit,detail]=row;
   const item_id=await identity(key);if(seen.has(item_id))throw invalid();seen.add(item_id);
   items.push({item_id,name,quantity,unit,detail});
  }
  const content={schema_version:1,plan_id,period_type,start_date,end_date,items};
  return {...content,list_id:await identity(content),created_at};
 }
 class Collector{
  constructor(){this.clear();}
  clear(){this.id=null;this.total=0;this.parts=new Map();}
  async add(text){
   if(typeof text==='string'&&text.startsWith('HCQ2:')){if(this.id!==null)throw invalid();return {received:1,total:1,payload:await unpackSingle(text)};}
   const f=parse(text);
   if(this.id!==null&&(f.id!==this.id||f.total!==this.total))throw new Error('Código de otra lista. Cancela para empezar otra transferencia.');
   this.id=f.id;this.total=f.total;
   if(this.parts.has(f.index)&&this.parts.get(f.index)!==f.part)throw invalid();
   this.parts.set(f.index,f.part);
   const result={received:this.parts.size,total:this.total,payload:null};
   if(this.parts.size===this.total){const encoded=Array.from({length:this.total},(_,i)=>this.parts.get(i+1)).join('');try{result.payload=await unpack(encoded,this.id);}catch(e){this.clear();throw e;}}
   return result;
  }
 }
 root.HCQR={Collector,parse,unpack,unpackSingle};
})(globalThis);
