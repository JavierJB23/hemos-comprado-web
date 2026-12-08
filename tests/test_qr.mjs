import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';import {gzipSync} from 'node:zlib';
const ctx=vm.createContext({crypto:webcrypto,TextEncoder,TextDecoder,URL,location:{href:'https://example.invalid/hemos-comprado/'},console,Uint8Array,Blob,DecompressionStream,atob});
vm.runInContext(fs.readFileSync(new URL('../qr_protocol.js',import.meta.url),'utf8'),ctx);
vm.runInContext(fs.readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/\ninit\(\);\s*$/,'')+'\nglobalThis.hc={validate};',ctx);
const {Collector,parse}=ctx.HCQR, cases=JSON.parse(fs.readFileSync(new URL('./fixtures/qr_cases.json',import.meta.url),'utf8'));
let n=0;const ok=s=>{n++;console.log('OK:',s);};
for(const c of cases){const collector=new Collector();let result;for(const f of c.codes)result=await collector.add(f);assert.deepEqual(JSON.parse(JSON.stringify(result.payload)),c.payload);assert.equal((await ctx.hc.validate(result.payload)).id,c.payload.list_id);ok(c.label+' Python → JS full payload and existing validator');}
const big=cases[2].codes;let col=new Collector();let result;
for(const f of big.slice().reverse()){result=await col.add(f);if(!result.payload){const repeated=await col.add(f);assert.equal(repeated.received,result.received);assert.equal(repeated.payload,null);}}
assert.deepEqual(JSON.parse(JSON.stringify(result.payload)),cases[2].payload);ok('out of order and duplicate frames');
col=new Collector();result=await col.add(big[1]);assert.equal(result.payload,null);assert.equal(result.received,1);col.clear();assert.equal(col.parts.size,0);ok('partial cancel');
for(const invalid of ['https://example.com','HCQ2'+big[0].slice(4),big[0].replace(':1:10:',':1:999:'),big[0]+'!','x'.repeat(10000)])assert.throws(()=>parse(invalid));ok('foreign, unsupported, oversized, malformed and bad counts');
col=new Collector();await col.add(big[0]);await assert.rejects(col.add(cases[0].codes[0]));assert.equal(col.parts.size,1);ok('no mixing transfers');
const changed=big[0].slice(0,-1)+(big[0].endsWith('A')?'B':'A');await assert.rejects(col.add(changed));assert.equal(col.parts.size,1);ok('conflicting duplicate rejected');
col=new Collector();await assert.rejects(col.add(cases[0].codes[0].replace(/:([A-Za-z0-9_-]+)$/,(m,v)=>':'+(v[0]==='A'?'B':'A')+v.slice(1))));assert.equal(col.parts.size,0);ok('corrupt hash rejected');
const bomb=gzipSync(Buffer.alloc(2*1024*1024+1,65));const sha=Buffer.from(await webcrypto.subtle.digest('SHA-256',bomb)).toString('hex');await assert.rejects(ctx.HCQR.unpack(bomb.toString('base64url'),sha));ok('bounded decompression');
console.log(n+' QR protocol checks passed.');
const singleCases=JSON.parse(fs.readFileSync(new URL('./fixtures/single_qr_cases.json',import.meta.url),'utf8'));
let n2=0;const ok2=s=>{n2++;console.log('OK:',s);};
for(const c of singleCases){const result=await new Collector().add(c.code);assert.equal(result.total,1);assert.deepEqual(JSON.parse(JSON.stringify(result.payload)),c.payload);assert.equal((await ctx.hc.validate(result.payload)).id,c.payload.list_id);assert(c.code.length<=3391);ok2(c.label+' single QR retains exact v1 payload and IDs');}
const s=singleCases[0].code;await assert.rejects(new Collector().add(s.slice(0,-5)));await assert.rejects(new Collector().add(s+'!'));await assert.rejects(new Collector().add('HCQ2:'+('X'.repeat(3391))));ok2('single QR invalid, truncated and oversized');
async function packedCode(value){const bytes=gzipSync(JSON.stringify(value));const digest=Buffer.from(await webcrypto.subtle.digest('SHA-256',bytes));const data=Buffer.concat([digest,bytes]),a='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';let out='HCQ2:';for(let i=0;i<data.length;i+=2){const n=i+1<data.length?data[i]*256+data[i+1]:data[i];out+=a[n%45]+a[Math.floor(n/45)%45]+(i+1<data.length?a[Math.floor(n/2025)]:'');}return out;}
const p=singleCases[0].payload, compact=[p.plan_id,p.period_type,p.start_date,p.end_date,p.created_at,[['key','Ñame','2.5','g',null]]];
let bad=JSON.parse(JSON.stringify(compact));bad[5].push(bad[5][0]);await assert.rejects(new Collector().add(await packedCode(bad)));ok2('duplicate reconstructed item identity rejected');
bad=JSON.parse(JSON.stringify(compact));bad[5][0][2]='-5';let invalidResult=await new Collector().add(await packedCode(bad));await assert.rejects(ctx.hc.validate(invalidResult.payload));ok2('existing validator rejects invalid reconstructed quantities');
const mixed=new Collector();await mixed.add(big[0]);await assert.rejects(mixed.add(s));ok2('legacy partial transfer cannot mix with HCQ2');
console.log(n2+' single QR checks passed.');
