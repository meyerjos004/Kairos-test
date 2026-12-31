# KING_RESUME checks: the real signed-in app on a stand-in database that survives a refresh. usage: refresh.py <site folder> <libs folder>
import asyncio, json, sys, uuid
from playwright.async_api import async_playwright
ROOT, LIBS = sys.argv[1], sys.argv[2]
UID = "11111111-1111-4111-8111-111111111111"
MOCK = r"""
window.supabase={createClient(){
 const call=(o)=>window.__db(JSON.stringify(o)).then(JSON.parse);
 const q=(table)=>{const o={table,op:'select',f:[],one:0};const p=new Proxy({},{get(_,k){
  if(k==='then'){const r=call(o);return r.then.bind(r);}
  return(...a)=>{ if(['insert','update','upsert','delete'].includes(k)){o.op=k;o.row=a[0];} else if(k==='eq')o.f.push(a); else if(k==='single'||k==='maybeSingle')o.one=1; return p;}; }});return p;};
 const ch=()=>{const c=new Proxy({},{get(_,k){ if(k==='then')return undefined; if(k==='presenceState')return()=>({}); return()=>c;}});return c;};
 const user={id:'%s',email:'t@example.test'};
 return {from:q,rpc:async(n)=>({data:n==='is_member'?true:n==='is_admin'||n==='waitlisted'?false:[],error:null}),
  functions:{invoke:async()=>({data:null,error:{message:'off'}})},channel:ch,removeChannel(){},
  storage:{from:()=>new Proxy({},{get:()=>async()=>({data:null,error:{message:'off'}})})},
  auth:{getSession:async()=>({data:{session:{user}}}),onAuthStateChange(cb){ if(window.__twice!==0)setTimeout(()=>cb('SIGNED_IN'),0); return {data:{subscription:{unsubscribe(){}}}};},signOut:async()=>({}),refreshSession:async()=>({})}};
}};""" % UID
OK, FAIL = [], []
def check(n, c, info=""):
    (OK if c else FAIL).append(n); print(("PASS " if c else "FAIL ") + n + ("" if c else "  -> " + str(info)), flush=True)
class DB:
    def __init__(s, prefs): s.t = {"prefs": [{"user_id": UID, "data": prefs, "updated_at": "2026-01-01T00:00:00Z"}], "profiles": [{"user_id": UID, "name": "Tester", "username": "tester"}]}; s.drop = False
    def run(s, raw):
        o = json.loads(raw); T = s.t.setdefault(o["table"], []); hit = [r for r in T if all(r.get(k) == v or (k == "archived" and not r.get(k)) for k, v in o["f"])]
        if o["op"] == "insert":
            rows = o["row"] if isinstance(o["row"], list) else [o["row"]]
            if s.drop and o["table"] == "trades": return json.dumps({"data": None, "error": {"message": "offline"}})
            s.k = getattr(s, "k", 0) + 1; hit = [{"id": str(uuid.uuid4()), "user_id": UID, "created_at": "2026-12-29T%02d:%02d:00Z" % (s.k // 60, s.k % 60), **r} for r in rows]; T.extend(hit)
        elif o["op"] == "update": [r.update(o["row"]) for r in hit]
        elif o["op"] == "upsert":
            r0 = o["row"]
            if o["table"] == "prefs": T[:] = [r0]
            hit = [r0] if isinstance(r0, dict) else r0
        elif o["op"] == "delete": T[:] = [r for r in T if r not in hit]
        return json.dumps({"data": (hit[0] if hit else None) if o["one"] else hit, "error": None})
def prefs(**k):
    return {"def1122b": 1, "def1122c": 1, "def1128": 1, "toured": 1, "welcomed": 1, "psLater": 1, "bal": 50000, "layout": "2", "tfs": ["1m", "1m", "15m", "1h"], "syms": ["MNQ", "MES"], "lastSym": "MNQ", "lastStart": "2026-09-01T10:00", "dll": 0, "mdd": 0, "ptg": 0, "sound": False, "chartfx": False, "autoBr": False, "live1s": False, **k}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome", headless=True)
        async def ctx(db):
            c = await b.new_context(viewport={"width": 1680, "height": 945}); await c.expose_function("__db", db.run)
            async def route(r):
                u = r.request.url; js = "application/javascript"
                if "supabase-js" in u: return await r.fulfill(body=MOCK, content_type=js)
                for k, f in (("lightweight-charts", "lc.js"), ("/motion@", "motion.js"), ("/animejs@", "anime.js")):
                    if k in u: return await r.fulfill(body=open(LIBS + "/" + f, encoding="utf8").read(), content_type=js)
                if u.startswith("https://test.kairos.meyerlabs.dev/"):
                    f = u[len("https://test.kairos.meyerlabs.dev/"):].split("?")[0].split("#")[0] or "index.html"
                    try: body = open(ROOT + "/" + f, "rb").read()
                    except OSError: return await r.abort()
                    if f == "app.js":
                        t = body.decode(); a = "async function loadMonth(sym, tf, ym) {"; assert a in t; body = t.replace(a, a + " return demoMonth(sym, tf, ym);").encode()
                    return await r.fulfill(body=body, content_type={"js": js, "css": "text/css", "svg": "image/svg+xml", "json": "application/json", "html": "text/html"}.get(f.split(".")[-1], "application/octet-stream"))
                return await r.abort()
            await c.route("**/*", route); return c
        async def ready(pg, url=None):
            if url: await pg.goto(url, wait_until="domcontentloaded")
            else: await pg.reload(wait_until="domcontentloaded")
            await pg.wait_for_function("typeof sess!=='undefined' && sess && panes.length && panes[0].candles.length>50", timeout=40000); await pg.wait_for_timeout(1200)
        URL = "https://test.kairos.meyerlabs.dev/index.html"
        ST = "({sess:sess.id,sym,syms:prefs.syms.slice(0,2),bal:balance(),rpl:dayRpl(),upl:openPnlAll(),n:hist.length,t:nowT(),qty:pos.qty,sl:pos.sl,ord:orders.length,shown:document.getElementById('bal').textContent,lock:lock&&lock.why,left:panes[0].el.querySelector('.lname').textContent})"
        errs = []
        # 1. King's report: friend's day, two trades, refresh
        db = DB(prefs()); c = await ctx(db); pg = await c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e))); await ready(pg, URL)
        check("opening the page makes one session, not two", len(db.t.get("sessions", [])) == 1, len(db.t.get("sessions", [])))
        await pg.evaluate("(async()=>{document.getElementById('start').value='2026-09-01T10:30';view('trade');await loadReplay();})()")
        async def trade(side, k=6): await pg.evaluate(f"(async()=>{{fill({side},2,last(),nowT(),null);for(let i=0;i<{k};i++)await stepFwd();closeAll();for(let i=0;i<2;i++)await stepFwd();}})()"); await pg.wait_for_timeout(200)
        await trade(1); await trade(-1); a = await pg.evaluate(ST); ns = len(db.t["sessions"])
        await ready(pg); z = await pg.evaluate(ST)
        check("refresh keeps balance, day P&L and trades", (z["bal"], z["rpl"], z["n"], z["shown"]) == (a["bal"], a["rpl"], 2, a["shown"]) and a["bal"] != 50000, (a, z))
        check("refresh stays on the same minute", z["t"] == a["t"], (a["t"], z["t"]))
        check("refresh does not add a session", len(db.t["sessions"]) == ns and z["sess"] == a["sess"], (ns, len(db.t["sessions"])))
        # 2. open position + a waiting order on the other chart
        await pg.evaluate("(async()=>{fill(1,3,last(),nowT(),{slPts:400,tpPts:400});for(let i=0;i<3;i++)await stepFwd();withSym('MES',()=>place(1,'limit',last()-300,1,null));refresh();})()"); a = await pg.evaluate(ST)
        await ready(pg); z = await pg.evaluate(ST); o2 = await pg.evaluate("CTX.MES?CTX.MES.orders.length:0")
        check("refresh keeps the open position, its stop and UP&L", a["qty"] == 3 and (z["qty"], z["sl"], z["upl"], z["bal"]) == (a["qty"], a["sl"], a["upl"], a["bal"]), (a, z)); check("refresh keeps the order on the other chart", o2 == 1, o2)
        # 3. second tab does not take over the first one's position
        p2 = await c.new_page(); await ready(p2, URL); z2 = await p2.evaluate(ST); check("a second tab gets its own session", z2["sess"] != a["sess"] and z2["qty"] == 0, z2); await p2.close()
        await ready(pg); z = await pg.evaluate(ST); check("first tab still has its session after that", z["sess"] == a["sess"] and z["qty"] == 3, z)
        # 4. close the window, open a new one (same browser)
        await pg.close(); pg = await c.new_page(); await ready(pg, URL); z = await pg.evaluate(ST); check("closing and opening the app keeps the session", z["qty"] == 3 and z["bal"] == a["bal"], (a, z))
        # 5. a trade that could not be saved is saved after the refresh, once
        db.drop = True; await pg.evaluate("cancelAll();CTX.MES&&(CTX.MES.orders=[]);closeAll()"); await pg.wait_for_timeout(300); a = await pg.evaluate(ST); n0 = len(db.t["trades"]); db.drop = False
        await ready(pg); z = await pg.evaluate(ST); check("a trade that failed to save is saved after a refresh", len(db.t["trades"]) == n0 + 1 and z["bal"] == a["bal"] and z["n"] == 3, (n0, len(db.t["trades"]), a, z))
        await ready(pg); check("and only once", len(db.t["trades"]) == n0 + 1, len(db.t["trades"]))
        # 6. a new date is still a clean new session
        await pg.evaluate("(async()=>{document.getElementById('start').value='2026-09-03T10:00';await loadReplay();})()"); z = await pg.evaluate(ST); check("a new date starts clean at the starting balance", z["bal"] == 50000 and z["n"] == 0 and z["sess"] != a["sess"], z)
        # 6b. a save in the middle of loading a date never mixes the old session with the new date
        await pg.evaluate("(async()=>{const k=openKey(),nw=db.newSession;db.newSession=async(r)=>{openSave();window.__mid=JSON.parse(sessionStorage.getItem(k));return nw.call(db,r);};window.__was={id:sess.id,t:cursorT};document.getElementById('start').value='2026-09-04T10:00';await loadReplay();db.newSession=nw;})()")
        m = await pg.evaluate("({m:{id:__mid.id,t:__mid.t},w:__was})"); check("a save while a date is loading stays correct", m["m"] == m["w"], m)
        # 6c. double click on a day = one session
        n = len(db.t["sessions"]); await pg.evaluate("Promise.all([loadReplay(),loadReplay()])"); check("a double click makes one session", len(db.t["sessions"]) == n + 1, len(db.t["sessions"]) - n)
        # 7. one chart: changing the symbol keeps the session
        await pg.evaluate("(async()=>{setLayout('1');})()"); await pg.wait_for_timeout(600); await trade(1); a = await pg.evaluate(ST)
        await pg.evaluate("(()=>{const s=document.getElementById('sym');s.value='MES';s.onchange();})()"); await pg.wait_for_timeout(2500); z = await pg.evaluate(ST); check("changing the symbol keeps balance and trades", z["sym"] == "MES" and z["bal"] == a["bal"] and z["n"] == a["n"] and z["sess"] == a["sess"] and z["t"] == a["t"], (a, z))
        # 8. cancel session, then refresh = clean
        await pg.evaluate("cancelSession()"); await pg.wait_for_timeout(300); await pg.reload(wait_until="domcontentloaded"); await pg.wait_for_function("panes.length && panes[0].candles.length>50", timeout=40000); await pg.wait_for_timeout(1200)
        check("an ended session stays ended after a refresh", await pg.evaluate("!sess && !document.getElementById('choosedates').classList.contains('insess') && document.getElementById('cd-lbl').textContent=='Choose dates'"))
        await c.close()
        # 9. daily loss lock survives a refresh
        db = DB(prefs(dll=1)); c = await ctx(db); pg = await c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e))); await ready(pg, URL)
        await pg.evaluate("(async()=>{fill(1,1,last()+50,nowT(),null);await stepFwd();})()"); await pg.wait_for_timeout(500); a = await pg.evaluate(ST); await ready(pg); z = await pg.evaluate(ST); check("a daily loss lock is still on after a refresh", bool(a["lock"]) and bool(z["lock"]), (a, z)); await c.close()
        # 10. King's saved charts: ES + MES left by the Dec 1 bug, also inside his template
        db = DB(prefs(syms=["ES", "MES", "MNQ", "MES"], lastSym="ES", sym="ES", templates=[{"name": "T", "at": 1, "data": {"syms": ["ES", "MES"]}}])); c = await ctx(db); pg = await c.new_page(); await ready(pg, URL); z = await pg.evaluate(ST)
        check("the leftover ES + MES pair opens as MNQ + MES", z["sym"] == "MNQ" and z["syms"] == ["MNQ", "MES"] and z["left"].startswith("MNQ"), z); check("his template is repaired too", (await pg.evaluate("prefs.templates[0].data.syms[0]")) == "MNQ")
        await pg.evaluate("setPaneSym(0,'ES')"); await pg.wait_for_timeout(800); await ready(pg); z = await pg.evaluate(ST); check("picking ES yourself afterwards sticks", z["syms"][0] == "ES", z); await c.close()
        db = DB(prefs(syms=["ES", "NQ"], lastSym="ES")); c = await ctx(db); pg = await c.new_page(); await ready(pg, URL); z = await pg.evaluate(ST); check("a chosen ES + NQ pair is left alone", z["syms"] == ["ES", "NQ"], z); await c.close()
        check("no page errors", not errs, errs[:4]); await b.close()
asyncio.run(main()); print(f"PASS {len(OK)}  FAIL {len(FAIL)}"); sys.exit(1 if FAIL else 0)
