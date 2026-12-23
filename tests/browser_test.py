"""End-to-end check in a real browser. Usage: python tests/browser_test.py [base-url] [part ...]  (needs playwright)
Without a base-url it serves site/ itself.
Parts: visitor rescuer donors tools widths. Without a part, everything runs."""
import asyncio, sys, os, tempfile, threading, functools, pathlib
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.async_api import async_playwright
ARGS = sys.argv[1:]; BASE = ARGS.pop(0) if ARGS and ARGS[0].startswith("http") else None; bad = []
if not BASE:
    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    class Server(ThreadingHTTPServer): request_queue_size = 128
    srv = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=str(pathlib.Path(__file__).parents[1] / "site"))); threading.Thread(target=srv.serve_forever, daemon=True).start(); BASE = f"http://127.0.0.1:{srv.server_port}/"
def ok(c, t): print(("ok   " if c else "FAIL ") + t); c or bad.append(t)
async def page(br, w=1280, h=850):
    c = await br.new_context(viewport=dict(width=w, height=h)); await c.grant_permissions(["clipboard-read", "clipboard-write"]); p = await c.new_page(); p.set_default_timeout(15000)
    p.on("pageerror", lambda e: bad.append("page error: " + str(e))); p.on("console", lambda m: bad.append("console: " + m.text) if m.type == "error" else None); return c, p
async def visitor(br):
    c, p = await page(br, 390, 844); await p.goto(BASE); await p.click("[data-act=bell2]"); await p.click('[data-coin="10"]'); ok(await p.inner_text("#count") == "1", "one press sets a bell")
    await p.reload(); ok("bell is set" in await p.inner_text("h1"), "a bell survives a reload"); ok(await p.get_attribute('[data-coin="10"]', "aria-pressed") == "true", "so does the coin")
    await p.click("[data-act=skip]"); await p.wait_for_selector("[data-act=pass]"); ok("Milo is home" in await p.inner_text("h1"), "skipping ahead brings Milo home"); t = await p.inner_text(".words"); ok("RM10 left the bell" in t and "RM165 went to Atok" in t, "coins and the match reach Atok")
    await p.click("[data-act=pass]"); await p.wait_for_url("**/#/a/atok"); await p.wait_for_timeout(300); ok("listening for Atok" in await p.inner_text("h1"), "the bell passes next door"); ok("Milo" in await p.inner_text(".chain"), "Atok's page remembers Milo")
    await p.goto(BASE + "#/mine"); await p.click("[data-off=atok]"); ok("No bells yet" in await p.inner_text("#main"), "a bell can be taken down"); await c.close()
async def rescuer(br):
    c, p = await page(br); await p.goto(BASE + "#/desk"); await p.click("[data-home=kuih]"); ok(await p.is_disabled("[data-act=ringnow]"), "no ring before the adopter answers")
    href = await p.get_attribute('a[href^="#/confirm"]', "href"); q = await c.new_page(); await q.goto(BASE + href); await q.click('[data-y="1"]'); await p.wait_for_selector("[data-act=hold]"); ok(True, "the adopter's yes reaches the desk in another tab")
    await q.reload(); ok("used" in await q.inner_text("#main"), "the adopter link works once"); await p.click("[data-act=hold]"); await p.click("[data-act=ringnow]"); await p.wait_for_selector("[data-act=done]"); t = await p.inner_text("#side"); ok("people were asked" in t and "Atok" in t, "the ring reports who was asked and where money went")
    await p.click("[data-act=done]")
    for a in ("atok", "satay", "kicap", "santan"): await p.click(f"[data-home={a}]")
    ok("Paused" in await p.inner_text("#side"), "a flood of homecomings is paused"); await c.close()
async def donors(br):
    c, p = await page(br); await p.goto(BASE + "#/donors"); a = await p.inner_text("#sum"); await p.fill("#price", "70"); ok(a != await p.inner_text("#sum"), "moving the price changes who is asked")
    async def give(name, data): 
        f = os.path.join(tempfile.mkdtemp(), name); open(f, "wb").write(data); await p.set_input_files("#file", f); await p.wait_for_timeout(250)
    await give("evil.csv", b'donor,date,amount\n<img src=x onerror=alert(1)>,2026-01-02,50\n=cmd(),2025-01-02,20\n'); ok(await p.locator("#tbl img").count() == 0 and "<img" in await p.inner_text("#tbl"), "names in a file cannot inject markup")
    await give("wrong.csv", b"hello,world\n1,2\n"); ok("column found" in await p.inner_text("#ferr"), "a wrong file gets a plain explanation")
    big = "donor,date,amount\n" + "\n".join(f"p{i},{2015+i%11}-0{1+i%9}-1{i%9},{5+i%300}" for i in range(20000)); await give("big.csv", big.encode()); ok("20,000 donors" in await p.inner_text("#fileinfo"), "20,000 donors load: " + await p.inner_text("#fileinfo"))
    await p.click("#samp"); await p.click("#sim"); ok("before your first ring" in await p.inner_text("#lv"), "a pilot updates the level")
    async with p.expect_download() as d: await p.click("#exp")
    s = open(await (await d.value).path(), encoding="utf8").read(); ok(s.count("\n") == 640 and "decision" in s, "the decisions download"); await c.close()
async def tools(br):
    c, p = await page(br); await p.goto(BASE + "#/guard"); ok("Bell rings" in await p.inner_text("#go"), "a real month passes the guard"); await p.click("[data-g=all]"); ok("Bell paused" in await p.inner_text("#go"), "claiming everything is paused")
    await p.goto(BASE + "#/forecast"); a = await p.inner_text("#ft .big"); await p.fill("[data-k=age]", "110"); b = await p.inner_text("#ft .big"); ok(a != b, f"forecast reacts to age: {a} to {b}")
    await p.goto(BASE + "#/money"); a = await p.inner_text("#eo .big"); await p.click('[data-r="0.0005"]'); ok(a != await p.inner_text("#eo .big") and "−" in await p.inner_text("#eo"), "cold email shows a loss, not a success")
    await p.goto(BASE + "#/ring/garbage"); ok("damaged" in await p.inner_text("#main"), "a broken ring link fails politely"); await p.goto(BASE + "#/nowhere"); ok("Nobody answers" in await p.inner_text("#main"), "an unknown page fails politely")
    await p.goto(BASE + "#/about"); await p.wait_for_selector("#cr tr"); ok(await p.locator("#cr tr").count() == 12, "every photo is credited")
    await p.goto(BASE + "embed.html"); await p.click("button"); f = p.frame_locator("iframe"); await f.locator("[data-act=bell2]").click(); ok("bell is set" in await f.locator("h1").inner_text(), "the one-line add-on works in a plain page"); await c.close()
async def widths(br):
    for w in (320, 390, 820, 1100, 1600):
        c, p = await page(br, w, 800)
        for h in ("", "street", "desk", "donors", "money", "guard", "forecast", "a/atok", "mine", "about"):
            await p.goto(BASE + "#/" + h); await p.wait_for_timeout(120); o = await p.evaluate("document.documentElement.scrollWidth-innerWidth"); o > 0 and bad.append(f"overflow {o}px at {w} on /{h}")
        await c.close()
    print("ok   no sideways scrolling, 10 pages at 5 widths" if not any("overflow" in b for b in bad) else "FAIL overflow")
async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(); parts = [f for f in (visitor, rescuer, donors, tools, widths) if not ARGS or f.__name__ in ARGS]
        for i in range(0, len(parts), 3): await asyncio.gather(*[f(br) for f in parts[i:i + 3]])
        print("\nproblems:", bad or "none"); sys.stdout.flush(); os._exit(1 if bad else 0)
asyncio.run(main())
