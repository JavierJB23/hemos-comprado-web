// Simulated Cache API lifecycle. The actual browser check is separately required.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const src=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');const root='https://example.invalid/hemos-comprado/';
const maps=new Map();let blocked=false,failUrl=null,fetchCount=0;
const cacheStorage={async open(name){if(!maps.has(name))maps.set(name,new Map());const m=maps.get(name);return{async addAll(rs){const staged=[];for(const r of rs){const response=await fetchFake(r.url);if(!response.ok)throw Error('resource unavailable');staged.push([r.url,response]);}for(const [url,r] of staged)m.set(url,r);},async match(url){return m.get(typeof url==='string'?url:url.url);}};},async keys(){return [...maps.keys()];},async delete(name){return maps.delete(name);}};
async function fetchFake(r){fetchCount++;if(blocked)throw Error('no network');const url=typeof r==='string'?r:r.url;return {ok:url!==failUrl,url};}
function worker(code){const handlers={};const self={registration:{scope:root},location:{href:root+'sw.js'},clients:{async claim(){}},addEventListener(type,fn){handlers[type]=fn;}};vm.runInContext(code,vm.createContext({self,URL,Request,caches:cacheStorage,fetch:fetchFake}));return handlers;}
async function event(handler,props={}){let value;handler({...props,waitUntil(p){value=p;},respondWith(p){value=p;}});return value;}
const w=worker(src);await event(w.install);await event(w.activate);const cache='hc-shopping-'+root+'-13-build01';assert.equal(maps.get(cache).size,16);console.log('OK: core resources and font cached');
let result;await event(w.message,{data:{type:'HC_CACHE_CHECK'},ports:[{postMessage(x){result=x;}}]});assert(result.ready&&result.font);console.log('OK: readiness checks all required assets');
blocked=true;const before=fetchCount;assert.equal((await event(w.fetch,{request:{method:'GET',mode:'navigate',url:root}})).url,root+'index.html');assert.equal(fetchCount,before);console.log('OK: navigation cache-first when network fails (simulation)');
assert.equal(await event(w.fetch,{request:{method:'POST',mode:'cors',url:root+'anything'}}),undefined);assert.equal(await event(w.fetch,{request:{method:'GET',mode:'cors',url:'http://192.168.0.10/s/token/'}}),undefined);console.log('OK: no private transfer interception');
blocked=false;const w2=worker(src.replace("VERSION='13-build01'","VERSION='13-build01-next'"));failUrl=root+'app.js';await assert.rejects(event(w2.install));assert(maps.has(cache));assert(!maps.has('hc-shopping-'+root+'-13-build01-next'));console.log('OK: failed update leaves previous cache intact');
failUrl=null;await event(w2.install);maps.set('unrelated-cache',new Map());await event(w2.activate);assert(!maps.has(cache));assert(maps.has('unrelated-cache'));console.log('OK: update removes only old cache of this app');
const newCache=maps.get('hc-shopping-'+root+'-13-build01-next');newCache.delete(root+'icon-192.png');await event(w2.message,{data:{type:'HC_CACHE_CHECK'},ports:[{postMessage(x){result=x;}}]});assert.equal(result.ready,false);console.log('OK: missing resource fails readiness');
console.log('7 worker simulation checks passed; no actual browser/offline claim.');

// Exercise the real interface checkCache() against real worker replies and
// negative replies. No DOM/browser storage claims; the browser suites still run.
const appSource=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
assert.match(appSource,/\ninit\(\);\s*$/);
const appWithoutInit=appSource.replace(/\ninit\(\);\s*$/,'');
const readWorker=async handler=>{let reply;await event(handler.message,{data:{type:'HC_CACHE_CHECK'},ports:[{postMessage(x){reply=x;}}]});return reply;};
// Restore the missing resource after the preceding existing negative test.
newCache.set(root+'icon-192.png',{ok:true,url:root+'icon-192.png'});
const nextReply=await readWorker(w2);
await event(w.install);const currentReply=await readWorker(w);
const legacy=worker(fs.readFileSync(new URL('./legacy_build01/sw.js',import.meta.url),'utf8'));
await event(legacy.install);const legacyReply=await readWorker(legacy);
const fontUrl=root+'NunitoSans-Variable.ttf';const savedFont=newCache.get(fontUrl);
newCache.delete(fontUrl);const missingFont=await readWorker(w2);newCache.set(fontUrl,savedFont);
newCache.delete(root+'icon-192.png');const incomplete=await readWorker(w2);
let compatibilityChecks=0;
function harness({active=true,controller=true,secure=true}={}){
 const offline={};const pending=[];const deadlines=new Map();let serial=0;
 class TestChannel{constructor(){this.port1={onmessage:null,close(){}};this.port2={reply:data=>this.port1.onmessage?.({data})};}}
 const registration={active:active?{}:null,async update(){}};
 const serviceWorker={async getRegistration(){return registration;},ready:Promise.resolve(registration),controller:controller?{postMessage(data,ports){assert.equal(data.type,'HC_CACHE_CHECK');pending.push(ports[0]);}}:null};
 const context=vm.createContext({URL,TextEncoder,location:{href:root},window:{isSecureContext:secure},navigator:{serviceWorker,onLine:true},document:{getElementById(id){assert.equal(id,'offline');return offline;}},MessageChannel:TestChannel,setTimeout(fn){const id=++serial;deadlines.set(id,fn);return id;},clearTimeout(id){deadlines.delete(id);}});
 vm.runInContext(appWithoutInit,context);
 return {context,offline,pending,run:()=>vm.runInContext('checkCache()',context),state:()=>vm.runInContext('({ready:cacheReady,checked:cacheChecked})',context)};
}
async function awaitReply(h){for(let i=0;i<20&&!h.pending.length;i++)await Promise.resolve();assert(h.pending.length,'checkCache did not request worker readiness');return h.pending.shift();}
async function checkReply(label,reply,expected){const h=harness();const done=h.run();(await awaitReply(h)).reply(reply);await done;assert.equal(h.state().ready,expected,label);assert.equal(h.state().checked,true,label);assert.equal(h.offline.hidden,expected,label);compatibilityChecks++;console.log('OK: cache compatibility — '+label);}
assert.equal(currentReply.version,'13-build01');assert.equal(nextReply.version,'13-build01-next');assert.equal(legacyReply.version,'11-build01');
await checkReply('current version announced by sw.js',currentReply,true);
await checkReply('compatible next revision announced by updated worker',nextReply,true);
await checkReply('old BUILD01 worker rejected',legacyReply,false);
const previousWorker=worker(fs.readFileSync(new URL('./legacy_fix02/sw.js',import.meta.url),'utf8'));await event(previousWorker.install);const previousReply=await readWorker(previousWorker);assert.equal(previousReply.version,'11-fix02');await checkReply('exact published FIX02 worker rejected by BLOCK13',previousReply,false);
assert.equal(incomplete.ready,false);assert.equal(incomplete.font,true);
await checkReply('incomplete cache rejected',incomplete,false);
assert.equal(missingFont.font,false);
await checkReply('missing font rejected even if ready flag is true',{...missingFont,ready:true},false);
for(const version of [undefined,null,42,'','13-build010','13-build01-','13-build01-next\n','11-fix01','11-fix02','11-fix03','12-build01']){
 const h=harness(),done=h.run();(await awaitReply(h)).reply({...currentReply,version});await done;assert.equal(h.state().ready,false,`invalid version: ${JSON.stringify(version)}`);assert.equal(h.offline.hidden,false);
}
compatibilityChecks++;console.log('OK: cache compatibility — malformed, non-string and unrelated versions rejected');
for(const options of [{active:false},{controller:false},{secure:false}]){const h=harness(options);await h.run();assert.equal(h.state().ready,false);assert.equal(h.state().checked,true);assert.equal(h.offline.hidden,false);assert.equal(h.pending.length,0);}
compatibilityChecks++;console.log('OK: cache compatibility — active worker, controller and secure context required');
const h=harness();const first=h.run(),oldPort=await awaitReply(h);const second=h.run(),newPort=await awaitReply(h);newPort.reply(currentReply);await second;oldPort.reply(legacyReply);await first;assert.equal(h.state().ready,true);assert.equal(h.offline.hidden,true);
const h2=harness();const older=h2.run(),olderPort=await awaitReply(h2);const newer=h2.run(),newerPort=await awaitReply(h2);newerPort.reply(incomplete);await newer;olderPort.reply(currentReply);await older;assert.equal(h2.state().ready,false);assert.equal(h2.offline.hidden,false);
compatibilityChecks++;console.log('OK: cache compatibility — late responses cannot overwrite latest readiness in either direction');
console.log(`${compatibilityChecks} cache version compatibility checks passed; simulated browser APIs only.`);
