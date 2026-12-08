"""Synthetic browser integration on a local static site (no personal data).
Runs in the public Pages pipeline before deployment. Chromium desktop, not iOS.
"""
import argparse, copy, functools, hashlib, json, shutil, tempfile, threading
from datetime import date, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect


def digest(obj):return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def sample(start=date(2026,12,7), qty='5.5', name='Calabacín', empty=False):
    p={'schema_version':1,'plan_id':digest(str(start)),'period_type':'weekly','start_date':str(start),'end_date':str(start+timedelta(days=6)),'items':[]}
    if not empty:
        p['items']=[{'item_id':digest(i),'name':n,'quantity':q,'unit':u,'detail':None} for i,n,q,u in [(1,name,qty,'unidades'),(2,'Curry',None,None),(3,'Pechuga de pollo de corral con nombre muy largo','750','g')]]
    return dict(p,list_id=digest(p),created_at='2026-12-07T17:00:00+00:00')


def main():
    parser=argparse.ArgumentParser();parser.add_argument('site',type=Path);parser.add_argument('--browser',choices=['chromium','webkit'],default='chromium');args=parser.parse_args()
    results=[]
    def ok(s):results.append(s);print('OK:',s,flush=True)
    with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
        d=Path(temp);root=d/'host';site=root/'hemos-comprado';shutil.copytree(args.site,site)
        class Handler(SimpleHTTPRequestHandler):
            def log_message(self,*a):pass
            def end_headers(self):self.send_header('Cache-Control','no-store');super().end_headers()
        server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();origin=f'http://127.0.0.1:{server.server_port}/hemos-comprado/'
        def stop():
            if thread.is_alive():server.shutdown();server.server_close();thread.join()
        profile=d/'profile';ctx=None;page=None
        def launch(offline=False):
            nonlocal ctx,page
            options={'headless':True,'viewport':{'width':390,'height':844},'is_mobile':True,'has_touch':True,'accept_downloads':True}
            if args.browser=='chromium':options['args']=['--no-sandbox']
            ctx=getattr(pw,args.browser).launch_persistent_context(str(profile),**options);ctx.set_offline(offline);page=ctx.pages[0];page.goto(origin,wait_until='load')
        def write(p,n):
            f=d/n;f.write_text(json.dumps(p,ensure_ascii=False),encoding='utf-8');return f
        def imp(f):page.locator('#file').set_input_files(str(f))
        def count(n,total=3):expect(page.locator('#count')).to_have_text(f'{n} de {total} productos comprados')
        def mark(i):page.locator('.product').nth(i).locator('.name').click()
        def list_open(n):page.locator('#openLists').click();expect(page.locator('.choice')).to_have_count(n)
        def dialog(action,accept):page.once('dialog',lambda msg:msg.accept() if accept else msg.dismiss());page.locator(action).click()
        first=write(sample(),'first.json');changed=write(sample(qty='6.25'),'changed.json');third=write(sample(start=date(2026,12,14),name='<img src=x onerror=alert(1)>'),'third.json')
        try:
            launch();expect(page.locator('#offline')).to_contain_text('Interfaz offline preparada',timeout=20000);ok('Service worker installed, activated, controls project-subpath page, all shell assets and font cached')
            imp(first);count(0);expect(page.locator('#offline')).to_contain_text('Disponible sin conexión');ok('File validation, IndexedDB save and read-back')
            expect(page.locator('.product').first).to_contain_text('5,5 unidades');expect(page.locator('.product').nth(1).locator('.amount')).to_have_text('');assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');ok('Spanish quantities, pantry and narrow layout')
            mark(0);count(1);expect(page.locator('.product').first).to_have_class('product checked');assert page.locator('.product .name').first.evaluate("el=>getComputedStyle(el).textDecorationLine.includes('line-through')");expect(page.locator('#progress')).to_have_js_property('value',1);ok('Whole row, strike-through and progress')
            page.locator('#hidePurchased').check();expect(page.locator('.product')).to_have_count(2);page.locator('#hidePurchased').uncheck();expect(page.locator('.product')).to_have_count(3);ok('Hide and show purchased rows')
            imp(first);expect(page.locator('#status')).to_contain_text('Conservamos tus marcas');count(1);ok('Identical import preserves marks')
            imp(changed);expect(page.locator('#conflict')).to_be_visible();page.locator('#cancelConflict').click();count(1);ok('Modified import cancellation')
            imp(changed);expect(page.locator('#conflict')).to_be_visible();page.locator('#keepNew').click();count(0);expect(page.locator('.product').first).to_contain_text('6,25 unidades');list_open(2);page.locator('.choice').last.click();count(1);ok('Modified list stored separately and previous list recovered')
            corrupt=copy.deepcopy(sample());corrupt['items'][0]['name']='Changed';imp(write(corrupt,'bad.json'));expect(page.locator('#error')).to_be_visible();count(1);ok('Damaged content rejected without overwriting')
            invalid=sample();invalid['schema_version']=99;imp(write(invalid,'invalid.json'));expect(page.locator('#error')).to_be_visible();count(1);ok('Incompatible version rejected')
            imp(third);expect(page.locator('.product .name').first).to_have_text('<img src=x onerror=alert(1)>');assert page.locator('.product img').count()==0;list_open(3);page.locator('.choice').last.click();count(1);ok('Literal product names; multiple periods independent')
            # Detect missing resource without claiming ready; restore while online.
            page.evaluate("async()=>{const reg=await navigator.serviceWorker.getRegistration();const names=await caches.keys();const name=names.find(x=>x.startsWith('hc-shopping-'+reg.scope+'-'));const c=await caches.open(name);await c.delete(new URL('icon-180.png',location.href));window.dispatchEvent(new Event('pageshow'));}")
            expect(page.locator('#offline')).to_contain_text('Interfaz offline pendiente');
            page.evaluate("async()=>{const reg=await navigator.serviceWorker.getRegistration();const name=(await caches.keys()).find(x=>x.startsWith('hc-shopping-'+reg.scope+'-'));const c=await caches.open(name);await c.add(new URL('icon-180.png',location.href));window.dispatchEvent(new Event('pageshow'));}")
            expect(page.locator('#offline')).to_contain_text('Disponible sin conexión');ok('Missing cache resource prevents false offline success')
            # New cache generation: the old page continues working until it closes.
            sw=site/'sw.js';sw.write_text(sw.read_text().replace("VERSION='1'","VERSION='2'"));page.evaluate('async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();}');page.wait_for_function("async()=>!!(await navigator.serviceWorker.getRegistration()).waiting",timeout=20000);count(1);ctx.close();ctx=None
            launch();page.wait_for_function("async()=>{const reg=await navigator.serviceWorker.getRegistration();return !!navigator.serviceWorker.controller&&(await caches.keys()).includes('hc-shopping-'+reg.scope+'-2')&&!(await caches.keys()).includes('hc-shopping-'+reg.scope+'-1');}",timeout=20000);expect(page.locator('#offline')).to_contain_text('Disponible sin conexión');count(1);ok('Static update replaces cache without losing lists or marks')
            # No network or running origin, and the browser process is actually closed.
            ctx.close();ctx=None;stop();launch(True);count(1);expect(page.locator('#offline')).to_contain_text('Disponible sin conexión',timeout=20000);ok('Offline cold launch after full browser close and origin shutdown')
            mark(1);count(2);mark(0);count(1);page.locator('#hidePurchased').check();expect(page.locator('.product')).to_have_count(2);ok('Offline mark, unmark and hide')
            ctx.close();ctx=None;launch(True);count(1);expect(page.locator('#hidePurchased')).to_be_checked();expect(page.locator('.product')).to_have_count(2);ok('Second offline cold launch retains changed marks and preference')
            page.locator('#hidePurchased').uncheck();mark(0);count(2);mark(2);count(3);expect(page.locator('#completed')).to_be_visible();ok('Offline completed purchase')
            dialog('#reset',False);count(3);dialog('#reset',True);count(0);ok('Reset cancellation and confirmation')
            mark(0);count(1)
            # Browser automation may not expose native sharing. Force download fallback.
            page.evaluate("Object.defineProperty(navigator,'canShare',{value:()=>false,configurable:true})")
            with page.expect_download() as downloaded:page.locator('#backup').click()
            backup=d/'backup.json';downloaded.value.save_as(backup);assert len(json.loads(backup.read_text())['checked'])==1;ok('Offline backup file carries checked IDs')
            dialog('#remove',False);count(1);dialog('#remove',True);count(0);imp(backup);expect(page.locator('#conflict')).to_be_visible();page.locator('#keepNew').click();count(1);ok('Delete selected only; restore backup offline')
            imp(write(sample(qty='7.25'),'replace.json'));expect(page.locator('#conflict')).to_be_visible();dialog('#replaceOld',True);count(0);expect(page.locator('.product').first).to_contain_text('7,25 unidades');ok('Explicit replacement resets marks')
            # Simulated transaction failure, real IndexedDB previously used by all tests.
            page.evaluate("""() => {
                window.__oldTransaction = IDBDatabase.prototype.transaction;
                IDBDatabase.prototype.transaction = function(stores, mode, ...options) {
                    if (mode === 'readwrite') throw Error('Storage write blocked');
                    return window.__oldTransaction.call(this, stores, mode, ...options);
                };
            }""")
            try:
                mark(0)
                expect(page.locator('#error')).to_contain_text('No hemos podido guardar o recuperar los cambios.')
                count(0)
                expect(page.locator('.product').first.locator('input')).not_to_be_checked()
                expect(page.locator('.product').first.locator('input')).to_be_enabled()
            finally:
                page.evaluate("""() => {
                    IDBDatabase.prototype.transaction = window.__oldTransaction;
                    delete window.__oldTransaction;
                }""")
            mark(0);count(1);mark(0);count(0)
            ok('Storage failure does not display saved mark; restored writes work')
            imp(write(sample(start=date(2027,1,1),empty=True),'empty.json'));count(0,0);expect(page.locator('#noRows')).to_have_text('No necesitamos comprar nada.');ok('Empty list without divide by zero')
            print(f'{len(results)} browser checks passed ({args.browser}, desktop; not iOS).',flush=True)
        finally:
            if ctx:ctx.close()
            stop()

if __name__=='__main__':main()
