import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
const read=n=>fs.readFileSync(new URL('../'+n,import.meta.url),'utf8');
const ctx=vm.createContext({crypto:webcrypto,TextEncoder,TextDecoder,URL,location:{href:'https://example.invalid/'},console,Uint8Array,Blob,DecompressionStream,atob,btoa});
for(const f of ['snapshot_protocol.js','compact_protocol.js'])vm.runInContext(read(f),ctx);
vm.runInContext(read('app.js').replace(/\ninit\(\);\s*$/,'')+'\nglobalThis.hc={validate};',ctx);
const C=ctx.HCCompact,V=ctx.hc.validate,S=ctx.HCSnapshot,canonical=S.canonical;
const cases=JSON.parse(read('tests/fixtures/block13/cases.json'));
for(const c of cases){
 const p=await C.decode(c.frame,V);assert.equal(canonical(p),canonical({...c.expected,wire:c.wire}));assert.equal(c.wire[0],3);
 assert.equal(p.plan.rations_used,c.packet.plan.rations_used);assert.equal(canonical(p.shopping),canonical(c.packet.shopping));assert.equal(canonical(p.pantry),canonical(c.packet.pantry));
 assert.equal((await S.validate(c.packet,V)).snapshot_id,c.packet.snapshot_id);assert(c.chars<=C.MAX_CHARS);
 const values=p.plan.slots.map((_,i)=>(parseInt(p.plan.rations_used[Math.floor(i/2)],16)>>(2*(i%2)))&3);
 assert.deepEqual(Array.from(values.slice(0,4)),[1,0,2,0]);assert(values.slice(4).every(n=>n===0));assert.equal(p.plan.rations_used.length,p.plan.slots.length/2);
 assert.equal(canonical(await C.validate(p,V)),canonical(p));
 for(const mask of ['',null,'X'.repeat(p.plan.rations_used.length),p.plan.rations_used+'0','3'+p.plan.rations_used.slice(1),'c'+p.plan.rations_used.slice(1),'0'.repeat(p.plan.rations_used.length)]){
  const w=structuredClone(c.wire);w[14]=mask;await assert.rejects(C.expand(w,V));
 }
 console.log('OK: '+c.mode+' v3 exact 0/1/2, Python→JS, invalid masks, integrity; '+c.chars+' chars');
}
console.log(cases.length+' BLOCK13 cross-language groups passed.');
