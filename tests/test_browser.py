"""Synthetic browser integration on a local static site (no personal data).
Runs in the public Pages pipeline before deployment. Chromium desktop, not iOS.
"""
import argparse, base64, copy, functools, hashlib, json, shutil, tempfile, threading
from datetime import date, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from time import monotonic
from playwright.sync_api import sync_playwright, expect


def digest(obj):return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def sample(start=date(2026,12,7), qty='5.5', name='Calabacín', empty=False):
    p={'schema_version':1,'plan_id':digest(str(start)),'period_type':'weekly','start_date':str(start),'end_date':str(start+timedelta(days=6)),'items':[]}
    if not empty:
        p['items']=[{'item_id':digest(i),'name':n,'quantity':q,'unit':u,'detail':None} for i,n,q,u in [(1,name,qty,'unidades'),(2,'Curry',None,None),(3,'Pechuga de pollo de corral con nombre muy largo','750','g')]]
    return dict(p,list_id=digest(p),created_at='2026-12-07T17:00:00+00:00')


def wait_until(page, predicate, timeout=30000):
    """Poll a function through Playwright, not an eval string inside the page.

    Keep the production CSP enabled. Python schedules each independent probe;
    browser-side wait_for_function can rely on eval in its polling callback.
    Predicates are side-effect-free JS functions returning a boolean (or Promise).
    """
    deadline = monotonic() + timeout / 1000
    while True:
        if page.evaluate(predicate):
            return
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise AssertionError(f'Browser condition not met after {timeout} ms: {predicate}')
        page.wait_for_timeout(min(100, remaining * 1000))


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
            # BLOCK 11 starts on Menú; enter Compra before the preserved shopping checks.
            if page.locator('#mobileTabs').count():
                wait_until(page, '() => storageReady', timeout=20000)
                page.locator('#mobileTabs [data-tab=home]').click()
        def write(p,n):
            f=d/n;f.write_text(json.dumps(p,ensure_ascii=False),encoding='utf-8');return f
        def imp(f):page.locator('#file').set_input_files(str(f))
        def count(n,total=3):
            expect(page.locator('#shopping')).to_be_visible();expect(page.locator('#lists')).to_be_hidden();expect(page.locator('#count')).to_have_text(f'{n} de {total} productos comprados')
        def ready():
            wait_until(page, '() => storageReady && cacheReady', timeout=20000);expect(page.locator('#offline')).to_be_hidden()
        def home(n):
            expect(page.locator('#lists')).to_be_visible();expect(page.locator('#shopping')).to_be_hidden();expect(page.locator('.product')).to_have_count(0);expect(page.locator('.choice')).to_have_count(n)
        def choose_original():
            home(3);page.locator('.choice').last.click();count(1)
        def mark(i):page.locator('.product').nth(i).locator('.name').click()
        def list_open(n):page.locator('#openLists').click();expect(page.locator('.choice')).to_have_count(n)
        def dialog(action,accept):page.once('dialog',lambda msg:msg.accept() if accept else msg.dismiss());page.locator(action).click()
        first=write(sample(),'first.json');changed=write(sample(qty='6.25'),'changed.json');third=write(sample(start=date(2026,12,14),name='<img src=x onerror=alert(1)>'),'third.json')
        try:
            # Upgrade from exact original v1 shell with real v1 IndexedDB data.
            legacy=Path(__file__).parent/'legacy';new_assets={name:(site/name).read_bytes() for name in ('index.html','app.js','style.css','sw.js')}
            for name in new_assets:shutil.copyfile(legacy/name,site/name)
            launch();expect(page.locator('#offline')).to_contain_text('Interfaz offline preparada',timeout=20000)
            imp(first);expect(page.locator('#count')).to_have_text('0 de 3 productos comprados');mark(0);expect(page.locator('#count')).to_have_text('1 de 3 productos comprados')
            for name,content in new_assets.items():(site/name).write_bytes(content)
            page.evaluate('async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();}');wait_until(page, "async()=>!!(await navigator.serviceWorker.getRegistration()).waiting", timeout=20000);ctx.close();ctx=None
            launch();ready();home(1);page.locator('.choice').first.click();count(1);ok('Exact BUILD01 web upgraded without losing existing list or mark')
            dialog('#reset',True);count(0);dialog('#remove',True);home(0)
            ready();home(0);ok('Service worker installed, activated, controls project-subpath page, all shell assets and font cached')
            imp(first);count(0);ready();ok('File validation, IndexedDB save and read-back')
            expect(page.locator('.product').first).to_contain_text('5,5 unidades');expect(page.locator('.product').nth(1).locator('.amount')).to_have_text('');assert page.evaluate('() => document.documentElement.scrollWidth <= innerWidth');ok('Spanish quantities, pantry and narrow layout')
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
            expect(page.locator('#offline')).to_contain_text('Uso sin conexión pendiente');
            page.evaluate("async()=>{const reg=await navigator.serviceWorker.getRegistration();const name=(await caches.keys()).find(x=>x.startsWith('hc-shopping-'+reg.scope+'-'));const c=await caches.open(name);await c.add(new URL('icon-180.png',location.href));window.dispatchEvent(new Event('pageshow'));}")
            ready();ok('Missing cache resource prevents false offline success')
            # New cache generation: the old page continues working until it closes.
            sw=site/'sw.js';sw.write_text(sw.read_text().replace("VERSION='11-build01'","VERSION='11-build01-next'"));page.evaluate('async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();}');wait_until(page, "async()=>!!(await navigator.serviceWorker.getRegistration()).waiting", timeout=20000);count(1);ctx.close();ctx=None
            launch();wait_until(page, "async()=>{const reg=await navigator.serviceWorker.getRegistration();return !!navigator.serviceWorker.controller&&(await caches.keys()).includes('hc-shopping-'+reg.scope+'-11-build01-next')&&!(await caches.keys()).includes('hc-shopping-'+reg.scope+'-11-build01');}",timeout=20000);ready();choose_original();ok('Static update replaces cache without losing lists or marks')
            # No network or running origin, and the browser process is actually closed.
            ctx.close();ctx=None;stop();launch(True);ready();choose_original();ok('Offline cold launch after full browser close and origin shutdown')
            mark(1);count(2);mark(0);count(1);page.locator('#hidePurchased').check();expect(page.locator('.product')).to_have_count(2);ok('Offline mark, unmark and hide')
            ctx.close();ctx=None;launch(True);ready();choose_original();expect(page.locator('#hidePurchased')).to_be_checked();expect(page.locator('.product')).to_have_count(2);ok('Second offline cold launch retains changed marks and preference')
            page.locator('#hidePurchased').uncheck();mark(0);count(2);mark(2);count(3);expect(page.locator('#completed')).to_be_visible();ok('Offline completed purchase')
            dialog('#reset',False);count(3);dialog('#reset',True);count(0);ok('Reset cancellation and confirmation')
            mark(0);count(1)
            # Browser automation may not expose native sharing. Force download fallback.
            page.evaluate("() => {Object.defineProperty(navigator,'canShare',{value:()=>false,configurable:true});}")
            with page.expect_download() as downloaded:page.locator('#backup').click()
            backup=d/'backup.json';downloaded.value.save_as(backup);assert len(json.loads(backup.read_text())['checked'])==1;ok('Offline backup file carries checked IDs')
            dialog('#remove',False);count(1);dialog('#remove',True);home(2);imp(backup);expect(page.locator('#conflict')).to_be_visible();page.locator('#keepNew').click();count(1);ok('Delete selected only; restore backup offline')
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
            imp(write(sample(start=date(2027,2,1),empty=True),'empty.json'));count(0,0);expect(page.locator('#noRows')).to_have_text('No necesitamos comprar nada.');ok('Empty list without divide by zero')
            # New navigation and optical tests, still offline. Source is synthetic video, not physical camera.
            page.locator('#openLists').click();home(4);ok('Home contains only saved lists, no ingredients')
            # Mouse pointer events exercise same gesture handler as touch, with vertical cancellation.
            row=page.locator('.swipeFront').first;box=row.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
            page.mouse.move(x,y);page.mouse.down();page.mouse.move(x-100,y,steps=6);page.mouse.up();expect(page.locator('.swipeRow').first).to_have_class('swipeRow revealed');dialog('.deleteAction >> nth=0',False);home(4);page.locator('h1').click();expect(page.locator('.swipeRow').first).to_have_class('swipeRow');ok('Swipe and cancel destructive action')
            page.mouse.move(x,y);page.mouse.down();page.mouse.move(x-3,y+60,steps=6);page.mouse.up();expect(page.locator('.swipeRow').first).to_have_class('swipeRow');home(4);ok('Vertical gesture is not a swipe')
            # Permission failure leaves file fallback usable.
            page.evaluate("() => {window.__calls=0; navigator.mediaDevices.getUserMedia=async()=>{window.__calls++;throw new DOMException('Denied','NotAllowedError');};}")
            page.locator('#importButton').click();expect(page.locator('#scanStatus')).to_contain_text('No se ha podido abrir la cámara');assert page.evaluate('() => window.__calls')==1;expect(page.locator('#importFileButton')).to_be_visible();page.locator('#cancelScan').click();home(4);ok('Permission denied and cancel')
            # Decode real image from a canvas stream via the production video scanner.
            fixtures=Path(__file__).parent/'fixtures';cases=json.loads((fixtures/'qr_cases.json').read_text());single=base64.b64encode((fixtures/'single.png').read_bytes()).decode()
            page.evaluate("""async data => {const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0));const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const c=canvas.getContext('2d');c.imageSmoothingEnabled=false;c.drawImage(bitmap,0,0);window.__cameraCanvas=canvas;window.__cameraContext=c;window.__bitmap=bitmap;window.__cameraTracks=[];navigator.mediaDevices.getUserMedia=async opts=>{if(opts.audio!==false)throw Error('audio requested');const s=canvas.captureStream(10);window.__cameraTracks.push(...s.getTracks());return s;};window.__paint=setInterval(()=>c.drawImage(window.__bitmap,0,0),100);}""",single)
            # Cancel before any QR is visible.
            page.evaluate("() => {clearInterval(window.__paint);window.__cameraContext.fillStyle='white';window.__cameraContext.fillRect(0,0,window.__cameraCanvas.width,window.__cameraCanvas.height);window.__paint=setInterval(()=>window.__cameraContext.fillRect(0,0,window.__cameraCanvas.width,window.__cameraCanvas.height),100);}")
            page.locator('#importButton').click();wait_until(page, '() => window.__cameraTracks.length > 0');page.locator('#cancelScan').click();wait_until(page, "() => window.__cameraTracks.every(t=>t.readyState==='ended')");home(4);ok('Camera tracks stop on cancel')
            page.evaluate("() => {clearInterval(window.__paint);window.__paint=setInterval(()=>window.__cameraContext.drawImage(window.__bitmap,0,0),100);}")
            page.locator('#importButton').click();expect(page.locator('#shopping')).to_be_visible(timeout=30000);count(0,4);wait_until(page, "() => window.__cameraTracks.every(t=>t.readyState==='ended')");expect(page.locator('.product .name').first).to_have_text(cases[0]['payload']['items'][0]['name']);ok('Real jsQR decodes Python PNG through video, imports offline and stops camera')
            mark(0);count(1,4);page.locator('#openLists').click();home(5);page.locator('#importButton').click();count(1,4);ok('Identical QR preserves marks')
            page.locator('#openLists').click();home(5)
            # Sequence: draw images one at a time in reverse order, wait for real decoded progress.
            images=sorted(fixtures.glob('weekly_*.png'),reverse=True)
            page.evaluate("() => {clearInterval(window.__paint);window.__cameraContext.fillStyle='white';window.__cameraContext.fillRect(0,0,window.__cameraCanvas.width,window.__cameraCanvas.height);window.__paint=setInterval(()=>window.__cameraContext.fillRect(0,0,window.__cameraCanvas.width,window.__cameraCanvas.height),100);}")
            page.locator('#importButton').click()
            for i,image in enumerate(images):
                b64=base64.b64encode(image.read_bytes()).decode();page.evaluate("""async data=>{clearInterval(window.__paint);window.__bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),x=>x.charCodeAt(0))],{type:'image/png'}));window.__paint=setInterval(()=>window.__cameraContext.drawImage(window.__bitmap,0,0,window.__cameraCanvas.width,window.__cameraCanvas.height),100);}""",b64)
                if i+1<len(images):expect(page.locator('#scanStatus')).to_have_text(f'Recibidos {i+1} de {len(images)} códigos.',timeout=30000)
            count(0,30);wait_until(page, "() => window.__cameraTracks.every(t=>t.readyState==='ended')");page.evaluate('() => clearInterval(window.__paint)');ok('Real sequence out of order, complete only, offline')
            page.go_back();home(6);page.locator('.choice').first.click();count(0,30);page.locator('#openLists').click();home(6);ok('Browser back and in-app navigation')
            page.locator('.listOptions').first.click();dialog('.deleteAction >> nth=0',True);home(5);ok('Accessible delete confirms and removes only selected list')
            # HCQ2: all three real static codes, including compatibility with the earlier HCQ1 IDs.
            singles=json.loads((fixtures/'single_qr_cases.json').read_text())
            for i,c in enumerate(singles):
                b64=base64.b64encode((fixtures/c['filename']).read_bytes()).decode()
                page.evaluate("""async data=>{clearInterval(window.__paint);window.__bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),x=>x.charCodeAt(0))],{type:'image/png'}));const canvas=window.__cameraCanvas;canvas.width=window.__bitmap.width;canvas.height=window.__bitmap.height;window.__cameraContext.imageSmoothingEnabled=false;window.__cameraContext.drawImage(window.__bitmap,0,0);window.__paint=setInterval(()=>window.__cameraContext.drawImage(window.__bitmap,0,0),100);}""",b64)
                page.locator('#importButton').click();expect(page.locator('#shopping')).to_be_visible(timeout=30000)
                count(1 if i==0 else 0,len(c['payload']['items']))
                assert page.evaluate('() => active.payload')==c['payload']
                wait_until(page,"() => window.__cameraTracks.every(t=>t.readyState==='ended')")
                page.evaluate('() => clearInterval(window.__paint)');ok('HCQ2 real jsQR static code '+c['label']+' exact payload and offline')
                page.locator('#openLists').click();home(5+i)
            print(f'{len(results)} browser checks passed ({args.browser}, desktop; not iOS).',flush=True)
        finally:
            if ctx:ctx.close()
            stop()

if __name__=='__main__':main()
