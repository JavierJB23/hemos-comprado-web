// Simulated Cache API lifecycle. The actual browser check is separately required.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const src=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');const root='https://example.invalid/hemos-comprado/';
const maps=new Map();let blocked=false,failUrl=null,fetchCount=0;
const cacheStorage={async open(name){if(!maps.has(name))maps.set(name,new Map());const m=maps.get(name);return{async addAll(rs){const staged=[];for(const r of rs){const response=await fetchFake(r.url);if(!response.ok)throw Error('resource unavailable');staged.push([r.url,response]);}for(const [url,r] of staged)m.set(url,r);},async match(url){return m.get(typeof url==='string'?url:url.url);}};},async keys(){return [...maps.keys()];},async delete(name){return maps.delete(name);}};
async function fetchFake(r){fetchCount++;if(blocked)throw Error('no network');const url=typeof r==='string'?r:r.url;return {ok:url!==failUrl,url};}
function worker(code){const handlers={};const self={registration:{scope:root},location:{href:root+'sw.js'},clients:{async claim(){}},addEventListener(type,fn){handlers[type]=fn;}};vm.runInContext(code,vm.createContext({self,URL,Request,caches:cacheStorage,fetch:fetchFake}));return handlers;}
async function event(handler,props={}){let value;handler({...props,waitUntil(p){value=p;},respondWith(p){value=p;}});return value;}
const w=worker(src);await event(w.install);await event(w.activate);const cache='hc-shopping-'+root+'-1';assert.equal(maps.get(cache).size,9);console.log('OK: core resources and font cached');
let result;await event(w.message,{data:{type:'HC_CACHE_CHECK'},ports:[{postMessage(x){result=x;}}]});assert(result.ready&&result.font);console.log('OK: readiness checks all required assets');
blocked=true;const before=fetchCount;assert.equal((await event(w.fetch,{request:{method:'GET',mode:'navigate',url:root}})).url,root+'index.html');assert.equal(fetchCount,before);console.log('OK: navigation cache-first when network fails (simulation)');
assert.equal(await event(w.fetch,{request:{method:'POST',mode:'cors',url:root+'anything'}}),undefined);assert.equal(await event(w.fetch,{request:{method:'GET',mode:'cors',url:'http://192.168.0.10/s/token/'}}),undefined);console.log('OK: no private transfer interception');
blocked=false;const w2=worker(src.replace("VERSION='1'","VERSION='2'"));failUrl=root+'app.js';await assert.rejects(event(w2.install));assert(maps.has(cache));assert(!maps.has('hc-shopping-'+root+'-2'));console.log('OK: failed update leaves previous cache intact');
failUrl=null;await event(w2.install);maps.set('unrelated-cache',new Map());await event(w2.activate);assert(!maps.has(cache));assert(maps.has('unrelated-cache'));console.log('OK: update removes only old cache of this app');
const newCache=maps.get('hc-shopping-'+root+'-2');newCache.delete(root+'icon-192.png');await event(w2.message,{data:{type:'HC_CACHE_CHECK'},ports:[{postMessage(x){result=x;}}]});assert.equal(result.ready,false);console.log('OK: missing resource fails readiness');
console.log('7 worker simulation checks passed; no actual browser/offline claim.');
