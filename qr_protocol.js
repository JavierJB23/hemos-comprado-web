/* HCQ1. Shared contract: gzip UTF-8 canonical shopping JSON, base64url, SHA-256 of compressed bytes. */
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
 class Collector{
  constructor(){this.clear();}
  clear(){this.id=null;this.total=0;this.parts=new Map();}
  async add(text){const f=parse(text);
   if(this.id!==null&&(f.id!==this.id||f.total!==this.total))throw new Error('Código de otra lista. Cancela para empezar otra transferencia.');
   this.id=f.id;this.total=f.total;
   if(this.parts.has(f.index)&&this.parts.get(f.index)!==f.part)throw invalid();
   this.parts.set(f.index,f.part);
   const result={received:this.parts.size,total:this.total,payload:null};
   if(this.parts.size===this.total){const encoded=Array.from({length:this.total},(_,i)=>this.parts.get(i+1)).join('');try{result.payload=await unpack(encoded,this.id);}catch(e){this.clear();throw e;}}
   return result;
  }
 }
 root.HCQR={Collector,parse,unpack};
})(globalThis);
