import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
const read=n=>fs.readFileSync(new URL('../'+n,import.meta.url),'utf8');
const ctx=vm.createContext({crypto:webcrypto,TextEncoder,TextDecoder,URL,location:{href:'https://example.invalid/'},console,Uint8Array,Blob,DecompressionStream,atob,btoa});
for(const f of ['snapshot_protocol.js','compact_protocol.js'])vm.runInContext(read(f),ctx);
vm.runInContext(read('app.js').replace(/\ninit\(\);\s*$/,'')+'\nglobalThis.hc={validate};',ctx);
const C=ctx.HCCompact,V=ctx.hc.validate,S=ctx.HCSnapshot,canonical=S.canonical;
const cases=JSON.parse(read('tests/fixtures/block12/cases.json'));
let checks=0;
for(const c of cases){
 const p=await C.decode(c.frame,V);assert.equal(canonical(p),canonical({...c.expected,wire:c.wire}));assert.equal(c.wire[0],2);assert.equal(p.plan.rations,c.packet.plan.rations);assert.equal(canonical(p.shopping),canonical(c.packet.shopping));assert.equal(canonical(p.pantry),canonical(c.packet.pantry));assert.equal((await S.validate(c.packet,V)).snapshot_id,c.packet.snapshot_id);assert(c.chars<=C.MAX_CHARS);
 const count=p.plan.slots.length,flags=p.plan.slots.map((_,i)=>Boolean(parseInt(p.plan.rations[Math.floor(i/4)],16)&(1<<(i%4))));
 assert.equal(flags.filter(Boolean).length,2);assert(flags[0]&&flags.at(-1));assert.equal(p.plan.rations.length,Math.ceil(count/4));assert.equal(canonical(await C.validate(p,V)),canonical(p));
 for(const mask of ['',null,'X'.repeat(p.plan.rations.length),p.plan.rations+'0','0'.repeat(p.plan.rations.length-1)+'\n']){const w=structuredClone(c.wire);w[14]=mask;await assert.rejects(C.expand(w,V));}
 const w=structuredClone(c.wire);w[14]='0'.repeat(p.plan.rations.length);await assert.rejects(C.expand(w,V)); // valid length, wrong identity
 const corrupt=structuredClone(p);corrupt.plan.rations='0'.repeat(p.plan.rations.length);await assert.rejects(C.validate(corrupt,V));
 if(count%4){const w=structuredClone(c.wire);w[14]=w[14].slice(0,-1)+'f';await assert.rejects(C.expand(w,V));}
 checks++;console.log('OK: '+c.mode+' Python → JS HCM1 v2, rations, stock, purchase, identity and malformed masks');
}
const old=JSON.parse(read('tests/fixtures/block11fix02/cases.json'))[0];assert(!('rations' in (await C.decode(old.frame,V)).plan));checks++;console.log('OK: HCM1 v1 has no invented ration data');
console.log(checks+' BLOCK12 cross-language groups passed.');
