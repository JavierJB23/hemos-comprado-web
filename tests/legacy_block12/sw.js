'use strict';
// Bump VERSION whenever any static asset changes. No lists or user data in Cache Storage.
const VERSION='12-build01',PREFIX='hc-shopping-'+self.registration.scope+'-',CACHE=PREFIX+VERSION;
const root=new URL('./',self.location.href);
const required=['./','index.html','app.js','snapshot_protocol.js','compact_protocol.js','snapshot_ui.js','snapshot_transport.js','snapshot.css','qr_protocol.js','jsQR.js','style.css','manifest.webmanifest','icon-192.png','icon-512.png','icon-180.png','NunitoSans-Variable.ttf'].map(x=>new URL(x,root).href);
const font=new URL('NunitoSans-Variable.ttf',root).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 try{
   await cache.addAll(required.map(url=>new Request(url,{cache:'reload'})));

 }catch(e){await caches.delete(CACHE);throw e;}
 // Do not skipWaiting: a working old client remains usable until it closes.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==CACHE)await caches.delete(name);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=='GET'||u.origin!==root.origin)return;
 const isHome=req.mode==='navigate'&&(u.pathname===root.pathname||u.pathname===new URL('index.html',root).pathname);
 if(isHome||required.includes(u.href)||u.href===font){
   event.respondWith((async()=>{
     const cache=await caches.open(CACHE),key=isHome?required[1]:u.href;
     const stored=await cache.match(key);if(stored)return stored;
     return fetch(req); // never intercept private transfer URLs or store data
   })());
 }
});
self.addEventListener('message',event=>{
 if(event.data?.type!=='HC_CACHE_CHECK'||!event.ports[0])return;
 event.waitUntil((async()=>{
  const port=event.ports[0];try{
   const cache=await caches.open(CACHE),available=await Promise.all(required.map(x=>cache.match(x)));
   port.postMessage({ready:available.every(x=>x&&x.ok),font:!!(await cache.match(font)),version:VERSION});
  }catch{port.postMessage({ready:false});}
 })());
});
