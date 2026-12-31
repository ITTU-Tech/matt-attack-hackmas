"""Drives the real page with a fake camera and a scripted AI. Run: python test/browser.py"""
import os, subprocess, tempfile, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
shots = root / "tmp"; shots.mkdir(exist_ok=True)
vid = shots / "fake.mjpeg"; mp4 = shots / "fake.webm"
# Made once and reused. -nostdin: ffmpeg must not wait on the terminal.
def clip(path, *codec):
    if not path.exists():
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x480:r=10:d=6", *codec, str(path)], check=True, timeout=40)
clip(vid, "-q:v", "4")
clip(mp4, "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-threads", "4", "-g", "5", "-b:v", "1M")
js = """
import { createApp } from './server.js'; import { createStore } from './lib/store.js'; import { createBell } from './lib/bell.js';
const store=createStore(process.argv[1]); let code='';
// A pretend Telegram: the person presses Start as soon as the page asks for a code.
const bell=createBell({root:process.argv[1],store,url:'http://127.0.0.1:8123',call:async(m)=>m==='getMe'?{username:'MattTestBot'}:m==='getUpdates'?(code?[{update_id:1,message:{chat:{id:5,type:'private'},text:'/start '+code}}]:[]):{}});
const pair=bell.pair; bell.pair=async(h)=>{const r=await pair(h); code=r.url.split('=')[1]; return r;};
const s=(item,state)=>[{item,state,note:'test'}];
const full=[s('stove','safe'),s('stove','safe'),s('iron','unsafe'),s('iron','safe'),s('iron','safe'),s('door','safe'),s('door','safe')];
const late=[s('window','safe'),s('window','safe')];
const hotel0=[[...s('light','unsafe'),{item:'things',state:'unsafe',note:'t',things:['shoes','passport']}],s('ac','safe'),s('ac','safe')];
let hotel=[...hotel0]; let q=[...full], windowOk=false; 
const app=createApp({store,bell,vision:async(_,mode)=>{await new Promise(r=>setTimeout(r,250));
 if(mode==='hotel') return hotel.shift()??[];
 if(q.length) return q.shift(); if(windowOk&&late.length) return late.shift(); return [];}});
process.stdin.on('data',()=>{if(windowOk) hotel=[hotel0[0]]; windowOk=true});
app.listen(8123,'127.0.0.1',()=>console.log('up'));
"""
srv = subprocess.Popen(["node", "--input-type=module", "-e", js, tempfile.mkdtemp()], cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
fails = []
def check(name, ok):
    print("ok  " if ok else "FAIL", name)
    if not ok: fails.append(name)
try:
    srv.stdout.readline()
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={vid}"])
        c = b.new_context(viewport={"width": 390, "height": 844}, permissions=["camera"])
        pg = c.new_page(); errs = []
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("http://127.0.0.1:8123/"); pg.wait_for_timeout(300)
        check("ask box hidden on first visit", not pg.locator("#ask").is_visible())
        pg.screenshot(path=shots / "1-home.png")
        pg.click("#start")
        pg.wait_for_selector("#alarm.on", timeout=15000); said = pg.inner_text("#says"); pg.screenshot(path=shots / "2-panic.png")
        check("says iron is plugged in: " + said, "iron is still plugged in" in said)
        pg.wait_for_selector("li[data-item=door].ok", timeout=15000); pg.wait_for_timeout(1300); pg.screenshot(path=shots / "3-walk.png")
        check("iron fixed", pg.locator("li[data-item=iron].ok").count() == 1)
        pg.click("#leave"); pg.wait_for_selector("#says:has-text('shown me the window')", timeout=8000)
        check("stops me for the skipped window, without the red alarm", pg.locator("#alarm.on").count() == 0)
        check("offers a way out", pg.locator("#todo button").all_inner_texts() == ["No window here", "Leave anyway"]); pg.screenshot(path=shots / "3b-ways-out.png")
        srv.stdin.write(b"x"); srv.stdin.flush()
        pg.wait_for_selector("li[data-item=window].ok", timeout=15000)
        pg.click("#leave"); pg.wait_for_selector("body[data-screen=home]", timeout=8000)
        check("lets me go: " + pg.inner_text("#reply"), pg.inner_text("#reply").startswith("Phew. Go.")); proof = pg.locator("#last li").all_inner_texts()
        check("all on the nice list", pg.inner_text("#lastTitle") == "All on the nice list" and pg.locator("#last h3").all_inner_texts() == ["Nice"])
        check("shows the proof: " + str(proof), [t.split("\n") for t in proof] == [["Stove", "off"], ["Iron", "unplugged"], ["Window", "shut"], ["Door", "shut"]] and pg.locator("#last img").count() == 4); pg.screenshot(path=shots / "3c-done.png")
        pg.click("#pair"); pg.wait_for_selector("#bellForm:visible", timeout=8000); pg.fill("#at", "23:58"); pg.check("#daily"); pg.click("#bellForm button")
        pg.wait_for_selector("#bellSays:has-text('Every day at 23:58')", timeout=8000); check("Matt can be told when you leave", not pg.locator("#open").is_visible()); pg.screenshot(path=shots / "3d-bell.png", full_page=True)
        pg.click("#unset"); pg.wait_for_selector("#bellSays:has-text('When do you leave?')", timeout=8000); check("the alarm can be cancelled", not pg.locator("#unset").is_visible())
        pg.fill("#q", "did I turn off the stove?"); pg.keyboard.press("Enter")
        pg.wait_for_selector("#reply img"); pg.wait_for_timeout(400)
        check("answers with a photo", pg.evaluate("document.querySelector('#reply img').naturalWidth") > 0 and pg.inner_text("#reply").startswith("The stove was off when you showed me today at"))
        pg.screenshot(path=shots / "4-ask.png", full_page=True)
        pg.set_input_files("#file", str(mp4)); pg.wait_for_selector("body[data-screen=walk]")
        pg.wait_for_selector("#todo button:has-text('Leave anyway')", timeout=30000)
        check("a video file is walked to the end", True)
        pg.click("#todo button:has-text('No iron here')"); pg.wait_for_selector("li[data-item=iron].none", timeout=8000)
        pg.click("#todo button:has-text('Leave anyway')"); pg.wait_for_selector("body[data-screen=home]", timeout=8000); said = pg.inner_text("#last").replace("\n", " ")
        check("leave anyway: " + said, pg.inner_text("#reply").startswith("OK. Go.") and "Iron you said none here" in said and "Window not checked" in said and "Not checked" in pg.locator("#last h3").all_inner_texts() and pg.inner_text("#lastTitle") == "Your last check"); pg.click("#modes label:has-text('Hotel')"); pg.screenshot(path=shots / "6-hotel-home.png")
        check("hotel mode changes the button", pg.inner_text("#start") == "Check my room")
        pg.click("#start"); pg.wait_for_selector("#alarm.on", timeout=15000); said = pg.inner_text("#says"); pg.screenshot(path=shots / "7-hotel-panic.png")
        check("names what you forgot: " + said, "lights are still on" in said and "Your shoes! Your passport!" in said)
        pg.wait_for_selector("li[data-item=ac].ok", timeout=15000); pg.wait_for_selector("#alarm.on", state="detached", timeout=8000); pg.screenshot(path=shots / "8-hotel-walk.png")
        pg.click("#leave"); pg.wait_for_selector("#says:has-text('Not yet!')", timeout=8000); check("hotel leave is stopped: " + pg.inner_text("#says"), "The lights are still on! Your shoes! Your passport!" in pg.inner_text("#says")); check("the red screen says why", "lights are still on" in pg.inner_text("#what"))
        for t in ("I turned the lights off", "I packed my shoes", "I packed my passport"):
            pg.click(f"#todo button:has-text('{t}')"); pg.wait_for_selector(f"#todo button:has-text('{t}')", state="detached", timeout=8000)
        pg.click("#leave"); pg.wait_for_selector("body[data-screen=home]", timeout=8000); check("hotel lets me go after the taps", "Phew. Go." in pg.inner_text("#reply"))
        pg.fill("#q", "did I pack my shoes?"); pg.keyboard.press("Enter"); pg.wait_for_selector("#reply:has-text('You told me you packed your shoes')", timeout=8000); check("remembers the shoes", True)
        pg.set_viewport_size({"width": 1280, "height": 720}); pg.wait_for_timeout(200); pg.screenshot(path=shots / "5-desktop.png")
        pg.set_viewport_size({"width": 320, "height": 568}); check("no sideways scroll at 320px", pg.evaluate("document.documentElement.scrollWidth") <= 320)
        # A lost answer (bad wifi) must not leave Matt waiting forever.
        # The test browser cannot play MP4, so it gets the test clip under the same name.
        check('sample clip is served', pg.request.get('http://127.0.0.1:8123/sample-room.mp4').headers['content-type'] == 'video/mp4')
        pg.set_viewport_size({'width': 390, 'height': 844}); pg.route('**/sample-room.mp4', lambda r: r.fulfill(body=mp4.read_bytes(), content_type='video/webm'))
        gets = []; pg.on('request', lambda r: gets.append(1) if 'sample-room' in r.url else None)
        pg.goto('http://127.0.0.1:8123/'); pg.wait_for_timeout(1000); check('sample clip loads before the tap', len(gets) == 1)
        # On a slow connection Matt's pictures come before the clip.
        slow = []; gets.clear(); pg.route('**/matt-calm.webp', lambda r: slow.append(r)); pg.goto('http://127.0.0.1:8123/', wait_until='commit'); pg.wait_for_timeout(1200)
        held = len(slow) > 0 and len(gets) == 0; [r.continue_() for r in slow]; pg.unroute('**/matt-calm.webp'); pg.wait_for_timeout(800); check('the clip waits for the pictures', held and len(gets) == 1)
        srv.stdin.write(b'x'); srv.stdin.flush(); pg.wait_for_timeout(300); pg.click('#sample'); pg.wait_for_selector('#alarm.on', timeout=15000)
        check('the tap does not load the clip again', len(gets) == 1)
        check('sample is labelled', pg.locator('#isSample').is_visible()); pg.wait_for_selector("#says:has-text('Not yet!')", timeout=20000); pg.wait_for_timeout(2300); pg.screenshot(path=shots / '9-sample.png')
        for _ in range(3): n = pg.locator('#todo button').count(); pg.locator('#todo button').first.click(); pg.wait_for_function('n => document.querySelectorAll("#todo button").length < n', arg=n, timeout=8000)
        pg.click('#leave'); pg.wait_for_selector("#says:has-text('pick a button')", timeout=8000); check('sample end tells what to do', True); pg.click("#todo button:has-text('No AC here')"); pg.wait_for_selector('li[data-item=ac].none', timeout=8000); pg.click('#leave'); pg.wait_for_selector('body[data-screen=home]', timeout=8000); check('the sample can be finished', 'you said none here' in pg.inner_text('#last')); pg.screenshot(path=shots / '10-home.png', full_page=True)
        pg.click('#start'); check('a real check is not labelled sample', pg.locator('#walk').count() == 1 and (pg.wait_for_selector('body[data-screen=walk]') and not pg.locator('#isSample').is_visible())); pg.click('#stop')
        # The early load fails (bad wifi): say nothing, and the tap tries again.
        known = len(errs); gets.clear()
        pg.route('**/sample-room.mp4', lambda r: r.abort() if len(gets) == 1 else r.fulfill(body=mp4.read_bytes(), content_type='video/webm'))
        pg.goto('http://127.0.0.1:8123/'); pg.wait_for_timeout(1000); quiet = pg.inner_text('#homeError') == ''
        pg.click('#sample'); pg.wait_for_selector('body[data-screen=walk]', timeout=10000); check('a failed early load stays quiet and the tap retries', quiet and len(gets) == 2)
        pg.click('#stop'); del errs[known:]
        seen = []
        def frame(r):
            seen.append(r)
            if len(seen) > 1: r.continue_()
        pg.route("**/api/trips/*/frame", frame); pg.click("#start")
        for _ in range(180):
            if len(seen) > 2: break
            pg.wait_for_timeout(100)
        check(f"carries on after a lost answer ({len(seen)} looks, says: {pg.inner_text('#says')})", len(seen) > 2); pg.click("#stop")
        check("no console errors " + str(errs), not errs)
        # Closing Chromium can hang on the fake camera file, so leave without waiting for it.
        print('FAILED' if fails else 'ALL PASSED', flush=True)
        srv.kill(); c.close(); os._exit(1 if fails else 0)
finally:
    srv.kill()
