"""Real jsQR pixels and browser persistence with HCM1 (not physical iOS)."""
import argparse, base64, functools, json, shutil, tempfile, threading
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright,expect
from test_browser import wait_until


def main():
    parser=argparse.ArgumentParser();parser.add_argument('site',type=Path);args=parser.parse_args();fixtures=Path(__file__).parent/'fixtures/block11fix02';cases={c['label']:c for c in json.loads((fixtures/'cases.json').read_text(encoding='utf-8'))};checks=0
    def ok(s):
        nonlocal checks;checks+=1;print('OK:',s,flush=True)
    with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
        d=Path(temp);root=d/'host';site=root/'hemos-comprado';shutil.copytree(args.site,site)
        class Handler(SimpleHTTPRequestHandler):
            def log_message(self,*a):pass
            def end_headers(self):self.send_header('Cache-Control','no-store');super().end_headers()
        server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();origin=f'http://127.0.0.1:{server.server_port}/hemos-comprado/';ctx=None;stopped=False
        historical=Path(__file__).parent/'legacy_fix01';originals={f.name:(site/f.name).read_bytes() for f in historical.iterdir() if f.is_file()}
        for f in historical.iterdir():shutil.copyfile(f,site/f.name)
        def stop():
            nonlocal stopped
            if not stopped:server.shutdown();server.server_close();thread.join();stopped=True
        def launch(offline=False):
            nonlocal ctx
            ctx=pw.chromium.launch_persistent_context(str(d/'profile'),headless=True,viewport={'width':390,'height':844},is_mobile=True,has_touch=True,args=['--no-sandbox']);ctx.set_offline(offline);page=ctx.pages[0];page.goto(origin);wait_until(page,'() => storageReady && cacheReady',timeout=20000);return page
        def png(label):return base64.b64encode((fixtures/(label+'.png')).read_bytes()).decode()
        def picture(page,label):
            page.evaluate("""async data=>{const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0));const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));if(!window.__hcCanvas){const c=document.createElement('canvas');c.width=1200;c.height=1200;window.__hcCanvas=c;window.__hcTracks=[];window.__hcImage=null;navigator.mediaDevices.getUserMedia=async opts=>{if(opts.audio!==false)throw Error('audio requested');const s=c.captureStream(10);window.__hcTracks.push(...s.getTracks());return s;};window.__hcPaint=setInterval(()=>{const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.imageSmoothingEnabled=false;if(window.__hcImage){const b=window.__hcImage;const scale=Math.min(1,c.width/b.width,c.height/b.height);const w=Math.floor(b.width*scale),h=Math.floor(b.height*scale);ctx.drawImage(b,(c.width-w)/2,(c.height-h)/2,w,h);}},100);}window.__hcImage=image;}""",png(label))
        def scanner(page):
            page.locator('#updateButton').click();page.get_by_role('button',name='ESCANEAR QR',exact=True).click();expect(page.locator('#scanner')).to_be_visible()
        def scan(page,label,message,confirm=False):
            # Update screen closes automatically after the scanner receives a valid packet.
            page.locator('#mobileTabs [data-tab=menu]').click();picture(page,label)
            if confirm:page.once('dialog',lambda msg:msg.accept())
            scanner(page);expect(page.locator('#status')).to_contain_text(message,timeout=30000);wait_until(page,"()=>window.__hcTracks.every(t=>t.readyState==='ended')")
        def stored(page,mode):return page.evaluate("async mode=>await tx(['snapshots'],'readonly',(t,done,abort)=>req(t.objectStore('snapshots').get(mode),done,abort))",mode)
        def weekly_list(page):
            page.locator('#mobileTabs [data-tab=home]').click();page.locator('.choice').filter(has_text='16/12/2026 — 22/12/2026').click()
        try:
            page=launch();assert page.evaluate('()=>db.version')==2
            # Seed the exact published FIX01 PWA, then upgrade its worker and interface.
            page.locator('#updateButton').click();page.locator('#file').set_input_files(str(Path(__file__).parent/'fixtures/block11/weekly.hcdata.json'));expect(page.locator('#status')).to_contain_text('Datos guardados');old=stored(page,'weekly');weekly_list(page);page.locator('.product').first.locator('.name').click();page.locator('#hidePurchased').check();expect(page.locator('#count')).to_contain_text('1 de')
            for name,data in originals.items():(site/name).write_bytes(data)
            page.evaluate('async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();}');wait_until(page,"async()=>!!(await navigator.serviceWorker.getRegistration()).waiting",timeout=20000);ctx.close();ctx=None
            page=launch();assert page.evaluate('()=>db.version')==2;assert stored(page,'weekly')==old;weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');expect(page.locator('#hidePurchased')).to_be_checked();ok('Exact published FIX01 → FIX03 with full snapshot, marks and preferences retained')
            # Decode every fitting real Python image with the production jsQR dependency.
            for label,c in cases.items():
                if c['frame'] is None:continue
                result=page.evaluate("""async data=>{const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0)),img=await createImageBitmap(new Blob([bytes],{type:'image/png'})),canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const c=canvas.getContext('2d');c.drawImage(img,0,0);const px=c.getImageData(0,0,canvas.width,canvas.height);const code=jsQR(px.data,px.width,px.height,{inversionAttempts:'dontInvert'});if(!code)throw Error('No optical decode');const p=await HCCompact.decode(code.data,validate);return {frame:code.data,id:p.snapshot_id};}""",png(label));assert result['frame']==c['frame'];assert result['id']==c['expected']['snapshot_id']
            ok('All fitting HCM1 PNGs decoded by real jsQR and checked against Python')
            page.evaluate("()=>{window.__hcNetwork=0;window.fetch=async()=>{window.__hcNetwork++;throw Error('Network forbidden during optical transfer');};}")
            scan(page,'weekly-demo','Datos guardados',True);new=stored(page,'weekly');assert new['packet']['snapshot_id']==cases['weekly-demo']['expected']['snapshot_id'];assert new['packet']['shopping']==old['packet']['shopping'];assert page.evaluate('()=>window.__hcNetwork')==0;assert 'recipes' not in new['packet'];assert page.evaluate("async id=>await tx(['meta'],'readonly',(t,done,abort)=>req(t.objectStore('meta').get('historical_snapshot:'+id),done,abort))",old['packet']['snapshot_id'])==old;expect(page.locator('.hc-postit')).to_have_count(7);expect(page.locator('.hc-meal')).to_have_count(14);assert page.locator('a.hc-meal,button.hc-meal').count()==0;ok('One camera read replaces full menu by titles, preserves historical record and exact list ID')
            weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');expect(page.locator('#hidePurchased')).to_be_checked();scan(page,'weekly-demo','Ya tenías estos datos');assert stored(page,'weekly')==new;weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');ok('Repeated QR preserves exact snapshot, marks, and preferences')
            scan(page,'isolated-probe','Ensayo recibido');assert stored(page,'weekly')==new;ok('Probe never replaces real snapshot')
            # Force a real IndexedDB transaction abort; no partial list or mode may remain.
            before_lists=page.evaluate('async()=> (await readAll()).map(x=>x.id).sort()');page.evaluate("""()=>{window.__put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...a){if(this.name==='snapshots'&&a[0]?.mode==='biweekly')throw new DOMException('Test quota','QuotaExceededError');return window.__put.apply(this,a);};}""");page.locator('#mobileTabs [data-tab=menu]').click();picture(page,'biweekly-demo');scanner(page);expect(page.locator('#error')).to_be_visible(timeout=30000);assert stored(page,'biweekly') is None;assert stored(page,'weekly')==new;assert page.evaluate('async()=> (await readAll()).map(x=>x.id).sort()')==before_lists;page.evaluate('()=>{IDBObjectStore.prototype.put=window.__put;}');ok('Failed write aborts all stores, prior snapshot intact')
            scan(page,'biweekly-demo','Datos guardados');page.get_by_role('button',name='Semana 2',exact=True).click();expect(page.locator('.hc-postit')).to_have_count(7);assert stored(page,'biweekly')['packet']['snapshot_id']==cases['biweekly-demo']['expected']['snapshot_id']
            scan(page,'monthly-products-45','Datos guardados');page.get_by_role('button',name='Semana 5',exact=True).click();expect(page.locator('.hc-postit')).to_have_count(2);expect(page.locator('.hc-meal')).to_have_count(4);assert stored(page,'monthly')['packet']['snapshot_id']==cases['monthly-products-45']['expected']['snapshot_id'];ok('Biweekly and near-limit monthly QR, final 2-day week, no lost modes')
            page.locator('#mobileTabs [data-tab=pantry]').click();expect(page.locator('.hc-stock-row')).to_have_count(len(cases['monthly-products-45']['expected']['pantry']));weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');ok('All pantry rows visible, previous shopping marks remain')
            ctx.close();ctx=None;stop();page=launch(True);assert all(stored(page,m) for m in ['weekly','biweekly','monthly']);weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');expect(page.locator('#hidePurchased')).to_be_checked();ok('Cold offline reopen after server shutdown, all modes and marks')
            print(f'{checks} HCM1 browser checks passed; desktop only.',flush=True)
        finally:
            if ctx:ctx.close()
            stop()

if __name__=='__main__':main()
