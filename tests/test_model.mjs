// Actual production validator + canonical fingerprint in a Node VM, not DOM/IndexedDB tests.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
const src=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/\ninit\(\);\s*$/,'');
const context=vm.createContext({crypto:webcrypto,TextEncoder,URL,location:{href:'https://example.invalid/hemos-comprado/'},console});
vm.runInContext(src+'\nglobalThis.hc={hash,validate,amount,dateOK,samePeriod};',context);const hc=context.hc;
const item=(id,name,quantity,unit,detail=null)=>({item_id:id.repeat(64),name,quantity,unit,detail});
const base={schema_version:1,plan_id:'a'.repeat(64),period_type:'weekly',start_date:'2026-12-07',end_date:'2026-12-13',items:[item('b','Calabacín','5.5','unidades'),item('c','Curry',null,null),item('d','Pimiento rojo, amarillo o verde','1.25','unidades')]};
const data={...base,list_id:await hc.hash(base),created_at:'2026-12-07T17:00:00+00:00'};
let n=0;function ok(msg){console.log('OK:',msg);n++;}
const r=await hc.validate(data);assert.equal(r.id,data.list_id);assert.equal(r.checked.length,0);ok('valid payload and stable identity');
assert.equal(hc.amount(data.items[0]),'5,5 unidades');assert.equal(hc.amount(data.items[1]),'');assert.equal(hc.amount(data.items[2]),'1,25 unidades');ok('Spanish quantities and pantry');
assert.equal((await hc.validate({backup_version:1,list:data,checked:[data.items[1].item_id],hide:true})).checked.length,1);ok('backup with marks');
for(const [label,mutate] of [['modified name',x=>x.items[0].name='Change'],['unknown schema',x=>x.schema_version=9],['date',x=>x.start_date='2026-02-31'],['duplicate item',x=>x.items.push(x.items[0])],['numeric quantity',x=>x.items[0].quantity=5.5],['negative quantity',x=>x.items[0].quantity='-5'],['extra personal field',x=>x.private='notes'],['extra ingredient field',x=>x.items[0].raw_text='private']]){const bad=structuredClone(data);mutate(bad);await assert.rejects(hc.validate(bad));ok('reject '+label);}
await assert.rejects(hc.validate({backup_version:1,list:data,checked:['f'.repeat(64)],hide:false}));ok('reject unknown backup mark');
const empty={...base,items:[]};assert.equal((await hc.validate({...empty,list_id:await hc.hash(empty),created_at:data.created_at})).payload.items.length,0);ok('empty list');
const long={...base,period_type:'monthly',end_date:'2027-01-05',items:Array.from({length:1200},(_,i)=>({item_id:i.toString(16).padStart(64,'0'),name:'Producto '+i,quantity:'1000',unit:'g',detail:null}))};assert.equal((await hc.validate({...long,list_id:await hc.hash(long),created_at:data.created_at})).payload.items.length,1200);ok('large variable period');
console.log(n+' Node model checks passed. No browser storage claim.');
