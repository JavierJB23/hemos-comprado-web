"""Chromium: actual scanner with synthetic video; LAN policy outcomes explicitly simulated.
No physical iOS claim. Existing legacy browser and snapshot browser suites remain mandatory.
"""
import argparse, base64, functools, json, shutil, tempfile, threading
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright,expect
from test_browser import wait_until


def main():
    p=argparse.ArgumentParser();p.add_argument('site',type=Path);args=p.parse_args();fixtures=Path(__file__).parent/'fixtures/block11fix01';old=Path(__file__).parent/'legacy_build01';cases=json.loads((fixtures/'cases.json').read_text(encoding='utf-8'));packet=cases[0]['packet'];raw=json.dumps(packet,sort_keys=True,ensure_ascii=False,separators=(',',':'))
    with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
        d=Path(temp);root=d/'host';site=root/'hemos-comprado';shutil.copytree(args.site,site)
        originals={f.name:(site/f.name).read_bytes() for f in old.iterdir() if f.is_file()}
        for f in old.iterdir():shutil.copyfile(f,site/f.name)
        class Handler(SimpleHTTPRequestHandler):
            def log_message(self,*a):pass
            def end_headers(self):self.send_header('Cache-Control','no-store');super().end_headers()
        server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();origin=f'http://127.0.0.1:{server.server_port}/hemos-comprado/'
        ctx=None;stopped=False;checks=0
        def ok(s):
            nonlocal checks;checks+=1;print('OK:',s,flush=True)
        def stop():
            nonlocal stopped
            if not stopped:server.shutdown();server.server_close();thread.join();stopped=True
        def launch(offline=False):
            nonlocal ctx
            ctx=pw.chromium.launch_persistent_context(str(d/'profile'),headless=True,viewport={'width':390,'height':844},is_mobile=True,has_touch=True,args=['--no-sandbox']);ctx.set_offline(offline);page=ctx.pages[0];page.goto(origin);wait_until(page,'() => storageReady && cacheReady',timeout=20000);return page
        def file_import(page,path):
            page.locator('#updateButton').click();page.locator('#file').set_input_files(str(path));expect(page.locator('#status')).to_contain_text('Datos guardados',timeout=20000)
        def open_weekly_list(page):
            page.locator('#mobileTabs [data-tab=home]').click();expect(page.locator('#importButton')).to_be_visible();expect(page.locator('.choice').filter(has_text='16/12/2026 — 22/12/2026')).to_have_count(1);page.locator('.choice').filter(has_text='16/12/2026 — 22/12/2026').click()
        def picture(page,path):
            data=base64.b64encode(path.read_bytes()).decode();page.evaluate("""async data=>{const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0));const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));if(!window.__hcCanvas){const c=document.createElement('canvas');c.width=1200;c.height=1200;window.__hcCanvas=c;window.__hcTracks=[];window.__hcImage=null;navigator.mediaDevices.getUserMedia=async opts=>{if(opts.audio!==false)throw Error('audio requested');const s=c.captureStream(10);window.__hcTracks.push(...s.getTracks());return s;};window.__hcPaint=setInterval(()=>{const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.imageSmoothingEnabled=false;if(window.__hcImage){const b=window.__hcImage;const scale=Math.min(1,c.width/b.width,c.height/b.height);const w=Math.floor(b.width*scale),h=Math.floor(b.height*scale);ctx.drawImage(b,(c.width-w)/2,(c.height-h)/2,w,h);}},100);}window.__hcImage=image;}""",data)
        def scanner(page):page.locator('#updateButton').click();page.get_by_role('button',name='ESCANEAR QR',exact=True).click();expect(page.locator('#scanner')).to_be_visible()
        def set_fetch(page,mode,response=raw):
            page.evaluate("""([mode,raw])=>{if(!window.__hcOriginalFetch)window.__hcOriginalFetch=window.fetch.bind(window);window.__hcCalls=0;window.__hcCancelled=false;window.fetch=async (url,options)=>{if(!String(url).startsWith('http://192.168.10.21:23456/snapshot/'))return window.__hcOriginalFetch(url,options);window.__hcCalls++;if(options.credentials!=='omit'||options.redirect!=='error')throw Error('unsafe request');if(mode==='blocked')throw new TypeError('simulated network block');if(mode==='pending')return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>{window.__hcCancelled=true;reject(Error('aborted'));},{once:true}));return new Response(raw,{headers:{'Content-Length':String(new TextEncoder().encode(raw).length)}});};}""",[mode,response])
        try:
            page=launch();assert page.evaluate('()=>db.version')==2
            for mode in ('weekly','biweekly','monthly'):file_import(page,Path(__file__).parent/'fixtures/block11'/f'{mode}.hcdata.json')
            page.locator('#mobileTabs [data-tab=home]').click();page.locator('.choice').filter(has_text='16/12/2026 — 22/12/2026').click();page.locator('.product').first.locator('.name').click();expect(page.locator('#count')).to_contain_text('1 de');page.locator('#hidePurchased').check();expect(page.locator('#hidePurchased')).to_be_checked()
            for name,data in originals.items():(site/name).write_bytes(data)
            page.evaluate('async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();}');wait_until(page,"async()=>!!(await navigator.serviceWorker.getRegistration()).waiting",timeout=20000);ctx.close();ctx=None
            page=launch();assert page.evaluate('()=>db.version')==2;expect(page.locator('.hc-mode')).to_have_count(3);assert page.locator('.hc-mode').filter(has_text='Aún no recibido').count()==0
            open_weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');expect(page.locator('#hidePurchased')).to_be_checked();ok('Exact BUILD01 v2 → FIX01, three menus, old purchase mark and preference retained')
            page.locator('#mobileTabs [data-tab=home]').click();expect(page.locator('#importButton')).to_be_visible();expect(page.locator('.choice')).to_have_count(3);expect(page.locator('#purchaseContext')).to_have_count(0);assert page.get_by_role('button',name='ABRIR COMPRA DE ESTE MENÚ').count()==0;ok('Traditional purchase homepage restored')
            # Optical decode of a real session QR; fetch success is simulated, no iOS/network claim.
            set_fetch(page,'success');picture(page,fixtures/'session-demo.png');scanner(page);expect(page.locator('#status')).to_contain_text('Ensayo recibido',timeout=30000);wait_until(page,"()=>window.__hcTracks.every(t=>t.readyState==='ended')");assert page.evaluate('()=>window.__hcCalls')==1
            assert page.evaluate("async()=>await tx(['meta'],'readonly',(t,done,abort)=>req(t.objectStore('meta').get('mobile_probe'),done,abort))")['id']==packet['snapshot_id'];ok('Session QR demo decoded optically, isolated proof stored')
            # Main real snapshot QR receives existing packet and preserves marks.
            page.locator('#mobileTabs [data-tab=menu]').click();set_fetch(page,'success');picture(page,fixtures/'session.png');scanner(page);expect(page.locator('#status')).to_contain_text('Ya tenías estos datos',timeout=30000);open_weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');ok('Session QR direct fetch simulation and duplicate preserve marks')
            page.locator('#mobileTabs [data-tab=menu]').click();set_fetch(page,'blocked');picture(page,fixtures/'session.png');scanner(page);expect(page.locator('#scanData')).to_be_visible(timeout=30000);assert page.evaluate('()=>window.__hcCalls')==1;ok('Network block offers optical fallback without repeated fetch')
            # Actual fragment PNGs from Windows. Scan reversed and with duplicate.
            files=sorted(fixtures.glob('frame-*.png'),reverse=True);picture(page,files[0]);page.locator('#scanData').click()
            for i,f in enumerate(files):
                picture(page,f)
                if i+1<len(files):
                    expect(page.locator('#scanStatus')).to_have_text(f'Recibidos {i+1} de {len(files)} códigos.',timeout=30000)
                    if i==0:page.wait_for_timeout(650);expect(page.locator('#scanStatus')).to_have_text(f'Recibidos 1 de {len(files)} códigos.')
            expect(page.locator('#status')).to_contain_text('Ya tenías estos datos',timeout=30000);wait_until(page,"()=>window.__hcTracks.every(t=>t.readyState==='ended')");open_weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');ok('Real jsQR decodes all compressed frames reversed and repeated; marks remain')
            page.locator('#mobileTabs [data-tab=menu]').click();set_fetch(page,'pending');picture(page,fixtures/'session.png');scanner(page);wait_until(page,'()=>window.__hcCalls===1');page.locator('#cancelScan').click();wait_until(page,'()=>window.__hcCancelled');expect(page.locator('#scanner')).to_be_hidden();open_weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');ok('Cancellation aborts transfer without overwriting existing menu')
            # Import a new 14-recipe weekly menu optically via the session envelope.
            new=next(c['packet'] for c in cases if c['label']=='weekly-distinct');newraw=json.dumps(new,sort_keys=True,ensure_ascii=False,separators=(',',':'))
            page.locator('#mobileTabs [data-tab=menu]').click();set_fetch(page,'success',newraw);picture(page,fixtures/'session-new.png');page.once('dialog',lambda msg:msg.accept());scanner(page);expect(page.locator('#status')).to_contain_text('Datos guardados',timeout=30000);expect(page.locator('.hc-meal')).to_have_count(14)
            page.locator('#mobileTabs [data-tab=home]').click();expect(page.locator('.choice')).to_have_count(4);expect(page.locator('.choice').filter(has_text='06/01/2027 — 12/01/2027')).to_have_count(1);open_weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');ok('New snapshot replacement automatically creates distinct purchase, retains historical list and marks')
            ctx.close();ctx=None;stop();page=launch(True);expect(page.locator('.hc-mode')).to_have_count(3);assert page.locator('.hc-mode').filter(has_text='Aún no recibido').count()==0;open_weekly_list(page);expect(page.locator('#count')).to_contain_text('1 de');expect(page.locator('#hidePurchased')).to_be_checked();ok('Cold offline reopen after source shutdown preserves menus, marks and preferences')
            print(f'{checks} FIX01 browser checks passed (desktop, network outcomes simulated).',flush=True)
        finally:
            if ctx:ctx.close()
            stop()

if __name__=='__main__':main()
