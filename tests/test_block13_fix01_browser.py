"""Desktop-browser checks for actual BLOCK13 migration, v4 optical data and read-only rations."""
import argparse,base64,functools,json,shutil,tempfile,threading,os
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright,expect
from test_browser import wait_until

def main():
    parser=argparse.ArgumentParser();parser.add_argument("site",type=Path);args=parser.parse_args()
    base=Path(__file__).parent;cases=json.loads((base/"fixtures/block13fix01/cases.json").read_text())
    legacy=json.loads((base/"fixtures/block11fix02/cases.json").read_text())[0]
    with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
        d=Path(temp);site=d/"site";shutil.copytree(args.site,site)
        prior=base/"legacy_block13";candidate={f.name:(site/f.name).read_bytes() for f in prior.iterdir() if f.is_file()}
        for f in prior.iterdir():shutil.copyfile(f,site/f.name)
        class Handler(SimpleHTTPRequestHandler):
            def log_message(self,*a):pass
            def end_headers(self):self.send_header("Cache-Control","no-store");super().end_headers()
        server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=str(d)));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        origin=f"http://127.0.0.1:{server.server_port}/site/";ctx=None;closed=False
        def launch(offline=False):
            nonlocal ctx
            ctx=pw.chromium.launch_persistent_context(str(d/"profile"),headless=True,viewport={"width":390,"height":844},is_mobile=True,has_touch=True,args=["--no-sandbox"]);ctx.set_offline(offline)
            p=ctx.pages[0];p.goto(origin);wait_until(p,"()=>storageReady&&cacheReady",timeout=20000);return p
        def import_frame(page,frame,confirm=False):
            if confirm:page.once("dialog",lambda msg:msg.accept())
            page.evaluate("async frame=>{const p=await HCCompact.decode(frame,validate);await run(()=>HCMobile.importPacket(p));}",frame)
            expect(page.locator("#status")).to_contain_text("Datos guardados")
        def pantry(page,count,yes):
            page.locator('#mobileTabs [data-tab=pantry]').click()
            expect(page.locator('.hc-ration-row')).to_have_count(count)
            expect(page.locator('.hc-ration-yes')).to_have_count(yes)
            expect(page.locator('.hc-rations-block input,.hc-rations-block select,.hc-rations-block button')).to_have_count(0)
            expect(page.locator('.hc-ingredients-block')).to_be_visible()
            assert page.evaluate('()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth')
        try:
            page=launch();old_v2=json.loads((base/"fixtures/block13/cases.json").read_text())[0];import_frame(page,old_v2["frame"])
            before=page.evaluate("async()=>await tx(['snapshots'],'readonly',(t,done,abort)=>req(t.objectStore('snapshots').getAll(),done,abort))")
            for name,data in candidate.items():(site/name).write_bytes(data)
            page.evaluate("async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update()}");wait_until(page,"async()=>!!(await navigator.serviceWorker.getRegistration()).waiting",timeout=20000)
            ctx.close();ctx=None;page=launch()
            assert page.evaluate("async()=>await tx(['snapshots'],'readonly',(t,done,abort)=>req(t.objectStore('snapshots').getAll(),done,abort))")==before
            pantry(page,14,1);expect(page.locator('.hc-ration-state').first).to_have_text('1 ración')
            print("OK: actual BLOCK13 BUILD01 → FIX01 cache upgrade, v3 snapshot intact",flush=True)
            for c in cases:
                encoded=base64.b64encode((base/'fixtures/block13fix01'/(c['mode']+'.png')).read_bytes()).decode()
                decoded=page.evaluate("""async data=>{const b=Uint8Array.from(atob(data),x=>x.charCodeAt(0)),im=await createImageBitmap(new Blob([b],{type:'image/png'})),canvas=document.createElement('canvas');canvas.width=im.width;canvas.height=im.height;const g=canvas.getContext('2d');g.drawImage(im,0,0);const pixels=g.getImageData(0,0,canvas.width,canvas.height);const qr=jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'});return qr?.data;}""",encoded)
                assert decoded==c['frame'];import_frame(page,decoded,confirm=c['mode']=='weekly')
                count=len(c['expected']['plan']['slots'])
                for width in (320,390):
                    page.set_viewport_size({'width':width,'height':844});pantry(page,count,sum(i%11>=2 for i in range(count)));assert page.locator(".hc-ration-state").all_text_contents()==[str(i%11)+(" ración" if i%11==1 else " raciones") for i in range(count)]
                    page.locator('#mobileTabs [data-tab=menu]').click()
                print("OK: "+c['mode']+" real PNG → jsQR → import, exact states and narrow layout",flush=True)
            saved=page.evaluate("async()=>await tx(['snapshots'],'readonly',(t,done,abort)=>req(t.objectStore('snapshots').getAll(),done,abort))")
            assert page.evaluate("""async frame=>{try {await HCCompact.decode(frame.slice(0,-1)+(frame.endsWith('A')?'B':'A'),validate);return false;}catch(e){return true;}}""",cases[-1]['frame'])
            assert page.evaluate("async()=>await tx(['snapshots'],'readonly',(t,done,abort)=>req(t.objectStore('snapshots').getAll(),done,abort))")==saved
            print("OK: corrupt v4 QR rejected, saved snapshots unchanged",flush=True)
            # Re-import weekly v4, then legacy v1: must not retain old rations.
            import_frame(page,legacy["frame"],confirm=True);pantry(page,0,0);expect(page.locator('.hc-rations-block')).to_contain_text('no disponible')
            print("OK: legacy QR clears prior ration availability",flush=True)
            ctx.close();ctx=None;server.shutdown();server.server_close();thread.join();closed=True
            page=launch(True);page.locator('#mobileTabs [data-tab=pantry]').click();page.get_by_role('combobox',name='Periodo guardado').select_option('biweekly');expect(page.locator('.hc-ration-row')).to_have_count(28);expect(page.locator('.hc-ration-yes')).to_have_count(sum(i%11>=2 for i in range(28)))
            if os.environ.get('HC_SCREENSHOT'):page.screenshot(path=os.environ['HC_SCREENSHOT'],full_page=True)
            print("OK: cold offline reopen retains read-only rations and ingredients",flush=True)
        finally:
            if ctx:ctx.close()
            if not closed:server.shutdown();server.server_close();thread.join()
if __name__=="__main__":main()
