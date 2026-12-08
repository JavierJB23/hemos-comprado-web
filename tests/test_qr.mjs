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
