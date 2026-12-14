"""Real browser/IndexedDB checks. Run against the complete Pages staging directory."""
import argparse, functools, json, shutil, tempfile, threading
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright,expect
from test_browser import wait_until


def main():
    parser=argparse.ArgumentParser();parser.add_argument('site',type=Path);args=parser.parse_args()
    fixtures=Path(__file__).parent/'fixtures'/'block11'
    weekly=fixtures/'weekly.hcdata.json';biweekly=fixtures/'biweekly.hcdata.json';monthly=fixtures/'monthly.hcdata.json'
    legacy=json.loads(weekly.read_text(encoding='utf-8'))['shopping']
    with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
        d=Path(temp);root=d/'host';site=root/'hemos-comprado';shutil.copytree(args.site,site)
        (site/'seed.html').write_text('<!doctype html><title>Fixture v1</title>',encoding='utf-8')
        class Handler(SimpleHTTPRequestHandler):
            def log_message(self,*a):pass
            def end_headers(self):self.send_header('Cache-Control','no-store');super().end_headers()
        server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();origin=f'http://127.0.0.1:{server.server_port}/hemos-comprado/'
        ctx=None;stopped=False
        def launch(offline=False):
            nonlocal ctx
            ctx=pw.chromium.launch_persistent_context(str(d/'profile'),headless=True,viewport={'width':390,'height':844},is_mobile=True,has_touch=True,args=['--no-sandbox']);ctx.set_offline(offline);return ctx.pages[0]
        def ready(page):wait_until(page,'() => storageReady && cacheReady',timeout=20000)
        def stop():
            nonlocal stopped
            if not stopped:server.shutdown();server.server_close();thread.join();stopped=True
        def snapshot(page,f):
            page.locator('#updateButton').click();page.locator('#file').set_input_files(str(f));expect(page.locator('#status')).to_contain_text('Datos guardados',timeout=15000)
        def ok(s):print('OK:',s,flush=True)
        try:
            page=launch();page.goto(origin+'seed.html')
            page.evaluate("""async p=>new Promise((resolve,reject)=>{const r=indexedDB.open('hemos-comprado-v1-'+new URL('./',location.href).pathname,1);r.onupgradeneeded=()=>{r.result.createObjectStore('lists',{keyPath:'id'});r.result.createObjectStore('meta');};r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,t=db.transaction(['lists','meta'],'readwrite');t.objectStore('lists').put({id:p.list_id,payload:p,checked:[p.items[0].item_id],hide:false,received_at:p.created_at});t.objectStore('meta').put(p.list_id,'active');t.oncomplete=()=>{db.close();resolve(true);};t.onabort=()=>reject(t.error);};})""",legacy)
            page.goto(origin);ready(page);assert page.evaluate('()=>db.version')==2
            expect(page.locator('.hc-mode')).to_have_count(3);page.locator('#mobileTabs [data-tab=home]').click();page.locator('.choice').first.click();expect(page.locator('#count')).to_contain_text('1 de');ok('IndexedDB v1→v2 retains legacy list and mark')
            snapshot(page,weekly);expect(page.locator('.hc-postit')).to_have_count(7);expect(page.locator('.hc-meal')).to_have_count(14);ok('Weekly 7 days / 14 slots')
            expect(page.locator('.hc-meal').first).to_contain_text('Ternera');assert page.locator('button.hc-meal,a.hc-meal').count()==0;page.locator('.hc-meal').first.click();expect(page.locator('.hc-postit')).to_have_count(7);expect(page.locator('.hc-note,.hc-ingredients')).to_have_count(0);ok('Read-only titles, no detail navigation')
            page.locator('#mobileTabs [data-tab=pantry]').click();expect(page.locator('#mobileViews')).to_contain_text('Necesitamos: ≈ 600 g');expect(page.locator('#mobileViews')).to_contain_text('Tenemos: 100 g');expect(page.locator('#mobileViews')).to_contain_text('Falta: ≈ 500 g');ok('Pantry calculation from Windows')
            page.locator('#mobileTabs [data-tab=home]').click();expect(page.locator('#importButton')).to_be_visible();expect(page.get_by_role('button',name='ABRIR COMPRA DE ESTE MENÚ')).to_have_count(0);page.locator('.choice').filter(has_text='16/12/2026 — 22/12/2026').click();expect(page.locator('#count')).to_contain_text('1 de');expect(page.locator('.product').filter(has_text='Ternera')).to_contain_text('≈ 500 g');ok('Same list ID retains marks and approximation')
            page.locator('#updateButton').click();page.locator('#file').set_input_files(str(weekly));expect(page.locator('#status')).to_contain_text('Ya tenías estos datos');ok('Idempotent import')
            snapshot(page,biweekly);page.get_by_role('button',name='Semana 2',exact=True).click();expect(page.locator('.hc-postit')).to_have_count(7)
            snapshot(page,monthly);page.get_by_role('button',name='Semana 5',exact=True).click();expect(page.locator('.hc-postit')).to_have_count(2);expect(page.locator('.hc-meal')).to_have_count(4);assert page.locator('button.hc-meal,a.hc-meal').count()==0;page.locator('.hc-meal').last.click();expect(page.locator('.hc-note')).to_have_count(0);expect(page.locator('.hc-postit')).to_have_count(2);ok('14/30 days, final partial week and non-clickable last title')
            page.locator('#mobileTabs [data-tab=menu]').click();assert page.locator('.hc-mode').filter(has_text='Aún no recibido').count()==0
            # Corrupt file must not affect any stored mode or purchase marks.
            bad=d/'bad.json';bad.write_text(weekly.read_text().replace('Ternera de prueba','Manipulado'),encoding='utf-8');page.locator('#updateButton').click();page.locator('#file').set_input_files(str(bad));expect(page.locator('#error')).to_be_visible();page.locator('#mobileTabs [data-tab=menu]').click();assert page.locator('.hc-mode').filter(has_text='Aún no recibido').count()==0
            ctx.close();ctx=None;stop();page=launch(True);page.goto(origin);ready(page);expect(page.locator('.hc-mode')).to_have_count(3);assert page.locator('.hc-mode').filter(has_text='Aún no recibido').count()==0
            page.locator('.hc-mode').filter(has_text='SEMANAL').first.click();expect(page.locator('.hc-postit')).to_have_count(7);page.locator('#mobileTabs [data-tab=home]').click();expect(page.locator('#importButton')).to_be_visible();expect(page.get_by_role('button',name='ABRIR COMPRA DE ESTE MENÚ')).to_have_count(0);page.locator('.choice').filter(has_text='16/12/2026 — 22/12/2026').click();expect(page.locator('#count')).to_contain_text('1 de');ok('Cold offline reopen after origin shutdown; three modes and legacy mark')
        finally:
            if ctx:ctx.close()
            stop()

if __name__=='__main__':main()
