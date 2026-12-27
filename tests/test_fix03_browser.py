"""FIX03-derived visual regression on BLOCK12, using unmodified FIX02 assets."""
import argparse, functools, json, shutil, tempfile, threading
from datetime import date
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright,expect
from test_browser import wait_until


def main():
    parser=argparse.ArgumentParser();parser.add_argument('site',type=Path);args=parser.parse_args()
    fixtures=Path(__file__).parent/'fixtures/block11fix02';cases={c['label']:c for c in json.loads((fixtures/'cases.json').read_text(encoding='utf-8'))}
    checks=0
    def ok(s):
        nonlocal checks;checks+=1;print('OK:',s,flush=True)
    with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
        d=Path(temp);root=d/'host';site=root/'hemos-comprado';shutil.copytree(args.site,site)
        previous=Path(__file__).parent/'legacy_fix02';candidate={f.name:(site/f.name).read_bytes() for f in previous.iterdir() if f.is_file()}
        for f in previous.iterdir():shutil.copyfile(f,site/f.name)
        class Handler(SimpleHTTPRequestHandler):
            def log_message(self,*a):pass
            def end_headers(self):self.send_header('Cache-Control','no-store');super().end_headers()
        server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();origin=f'http://127.0.0.1:{server.server_port}/hemos-comprado/';ctx=None;stopped=False
        def stop():
            nonlocal stopped
            if not stopped:server.shutdown();server.server_close();thread.join();stopped=True
        def launch(offline=False):
            nonlocal ctx
            ctx=pw.chromium.launch_persistent_context(str(d/'profile'),headless=True,viewport={'width':390,'height':844},is_mobile=True,has_touch=True,args=['--no-sandbox']);ctx.set_offline(offline);page=ctx.pages[0];page.goto(origin);wait_until(page,'() => storageReady && cacheReady',timeout=20000);return page
        def store(page,name):
            return page.evaluate("async name=>await tx([name],'readonly',(t,done,abort)=>req(t.objectStore(name).getAll(),done,abort))",name)
        def stored(page):return {s:store(page,s) for s in ('snapshots','lists','presentations')}
        def mark_weekly(page):
            page.locator('#mobileTabs [data-tab=home]').click();page.locator('.choice').filter(has_text='16/12/2026 — 22/12/2026').click();page.locator('.product').first.locator('.name').click();page.locator('#hidePurchased').check();expect(page.locator('#count')).to_contain_text('1 de')
        def assert_worker(page,version,old=None):
            wait_until(page,"async()=>{const r=await navigator.serviceWorker.getRegistration(),keys=await caches.keys();return !!navigator.serviceWorker.controller&&keys.includes('hc-shopping-'+r.scope+'-"+version+"')"+("&&!keys.includes('hc-shopping-'+r.scope+'-"+old+"')" if old else '')+";}",timeout=20000)
        try:
            page=launch();assert_worker(page,'11-fix02');assert page.evaluate('()=>db.version')==2
            # Seed all 3 compact modes with the exact FIX02 decoder and transactional importer.
            # The existing compact_browser suite separately exercises the actual optical reader.
            for label in ('weekly-demo','biweekly-demo','monthly-products-45'):
                case=cases[label];page.evaluate('async frame=>{const p=await HCCompact.decode(frame,validate);await run(()=>HCMobile.importPacket(p));}',case['frame']);expect(page.locator('#status')).to_contain_text('Datos guardados');assert any(r['packet']['snapshot_id']==case['expected']['snapshot_id'] for r in store(page,'snapshots'))
            mark_weekly(page);before=stored(page);assert len(before['snapshots'])==3;assert len(before['lists'])==3;assert any(r['checked'] and r['hide'] for r in before['lists'])
            for name,data in candidate.items():(site/name).write_bytes(data)
            page.evaluate('async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();}');wait_until(page,"async()=>!!(await navigator.serviceWorker.getRegistration()).waiting",timeout=20000);ctx.close();ctx=None
            page=launch();assert_worker(page,'12-build01','11-fix02');assert page.evaluate('()=>db.version')==2;assert stored(page)==before
            ok('Exact FIX02 to BLOCK12 worker upgrade preserves all compact modes, lists, marks and presentations')
            modes=['weekly','biweekly','monthly'];plans={r['mode']:r['packet']['plan'] for r in before['snapshots']}
            for width in (320,390):
                page.set_viewport_size({'width':width,'height':844})
                for i,mode in enumerate(modes):
                    page.locator('#mobileTabs [data-tab=menu]').click();page.locator('.hc-mode').nth(i).click();plan=plans[mode];expected=' — '.join(date.fromisoformat(plan[k]).strftime('%d/%m/%Y') for k in ('start_date','end_date'))
                    def header():
                        expect(page.locator('#mobileViews > h2')).to_have_count(1);expect(page.locator('.hc-plan-range')).to_have_text(expected)
                        expect(page.locator('#mobileViews > p')).to_have_count(0)
                        assert page.locator('a.hc-meal,button.hc-meal').count()==0
                        assert page.evaluate('()=>document.documentElement.scrollWidth <= document.documentElement.clientWidth')
                        assert page.locator('.hc-plan-range').evaluate('e=>e.getBoundingClientRect().right <= document.documentElement.clientWidth && e.getBoundingClientRect().left >= 0')
                    header();weeks={'weekly':[7],'biweekly':[7,7],'monthly':[7,7,7,7,2]}[mode];expect(page.locator('.hc-weeks button')).to_have_count(0 if mode=='weekly' else len(weeks))
                    for week,days in enumerate(weeks):
                        if mode!='weekly':page.get_by_role('button',name=f'Semana {week+1}',exact=True).click()
                        header();expect(page.locator('.hc-postit')).to_have_count(days);expect(page.locator('.hc-meal')).to_have_count(days*2)
            ok('One full range only, all week pages and non-clickable meals at 320/390 px')
            page.locator('#mobileTabs [data-tab=home]').click();page.locator('footer summary').click();expect(page.locator('#persist')).to_be_visible();expect(page.locator('#homeFile')).to_be_visible();assert 'versión 11' not in page.locator('footer').inner_text().lower();assert 'FIX03' not in page.locator('footer').inner_text();expect(page.locator('#importButton')).to_be_visible();expect(page.locator('#purchaseContext')).to_have_count(0)
            ok('No visible version; storage/file recovery and purchase homepage retained')
            ctx.close();ctx=None;stop();page=launch(True);assert_worker(page,'12-build01');assert stored(page)==before;page.locator('#mobileTabs [data-tab=home]').click();page.locator('.choice').filter(has_text='16/12/2026 — 22/12/2026').click();expect(page.locator('#count')).to_contain_text('1 de');expect(page.locator('#hidePurchased')).to_be_checked();page.locator('#hidePurchased').uncheck();page.locator('.product:not(.checked)').first.locator('.name').click();expect(page.locator('#count')).to_contain_text('2 de');ctx.close();ctx=None
            page=launch(True);page.locator('#mobileTabs [data-tab=home]').click();page.locator('.choice').filter(has_text='16/12/2026 — 22/12/2026').click();expect(page.locator('#count')).to_contain_text('2 de');expect(page.locator('#hidePurchased')).not_to_be_checked();assert store(page,'snapshots')==before['snapshots'];ok('Cold offline reopen after migration, marks editable and durable, all menus intact')
            print(f'{checks} FIX03-derived browser checks passed on BLOCK12; desktop only.',flush=True)
        finally:
            if ctx:ctx.close()
            stop()

if __name__=='__main__':main()
