# KING_ONESESSION checks. usage: sessions.py <site folder> <libs folder> [folder for screenshots]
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
            await pg.wait_for_function("typeof sess!=='undefined' && sess && panes.length && panes[0].candles.length>50", timeout=40000); await pg.wait_for_timeout(1200); await pg.evaluate("document.getElementById('welcome')&&document.getElementById('welcome').remove()")
        URL = "https://test.kairos.meyerlabs.dev/index.html"
        ST = "({sess:sess.id,sym,syms:prefs.syms.slice(0,2),bal:balance(),rpl:dayRpl(),upl:openPnlAll(),n:hist.length,t:nowT(),qty:pos.qty,sl:pos.sl,ord:orders.length,shown:document.getElementById('bal').textContent,lock:lock&&lock.why,left:panes[0].el.querySelector('.lname').textContent})"
        errs = []
        # KING_ONESESSION / KING_ACCTFIRST / KING_ENDBTN (King, Dec 29)
        SHOT = sys.argv[3] if len(sys.argv) > 3 else None
        async def shot(pg, n):
            if SHOT: await pg.wait_for_timeout(900); await pg.screenshot(path=f"{SHOT}/{n}.png")
        db = DB(prefs(lastStart="2026-12-14T10:00")); db.t["accounts"] = [{"id": "acc-1", "user_id": UID, "name": "LucidFlex 50K", "kind": "eval", "start_bal": 50000, "archived": False, "rules": {"mdd": 2000, "dll": 0, "ptg": 3000, "eod": True}}, {"id": "acc-2", "user_id": UID, "name": "Practice", "kind": "eval", "start_bal": 25000, "archived": False, "rules": {"mdd": 0, "dll": 0, "ptg": 0}}]
        c = await ctx(db); pg = await c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e))); await ready(pg, URL)
        async def trade(side, k=6): await pg.evaluate(f"(async()=>{{fill({side},2,last(),nowT(),null);for(let i=0;i<{k};i++)await stepFwd();closeAll();for(let i=0;i<2;i++)await stepFwd();}})()"); await pg.wait_for_timeout(300)
        BTN = "(()=>{const b=document.getElementById('choosedates');return {red:getComputedStyle(b).backgroundColor,end:getComputedStyle(document.getElementById('cd-end')).display!='none',txt:b.innerText.replace(/\\s+/g,' ').trim()}})()"
        b1 = await pg.evaluate(BTN); check("in a session the button is red and ends in end?", b1["red"] == "rgb(210, 63, 76)" and b1["end"] and b1["txt"].endswith("end?") and "Dec 14" in b1["txt"], b1)
        await trade(1); await pg.click("#choosedates"); await pg.wait_for_timeout(400); await shot(pg, "1-end"); check("one click asks, nothing ends yet", await pg.evaluate("!!sess && !document.getElementById('dlg').classList.contains('hidden')"))
        await pg.click("#dlgbox button:has-text('Keep going')"); check("keep going keeps it", await pg.evaluate("!!sess && document.getElementById('dlg').classList.contains('hidden')"))
        await pg.evaluate("fill(1,1,last(),nowT(),null)"); await pg.click("#choosedates"); await pg.wait_for_timeout(200); check("an open position blocks ending", await pg.evaluate("!!sess && document.getElementById('dlg').classList.contains('hidden')")); await pg.evaluate("closeAll()"); await pg.wait_for_timeout(300)
        await pg.click("#choosedates"); await pg.click("#dlgbox button:has-text('End session')"); await pg.wait_for_timeout(1500)
        b2 = await pg.evaluate(BTN); check("ended: normal button again", not b2["end"] and b2["txt"] == "Choose dates" and await pg.evaluate("!sess && panes[0].candles.length>50"), b2); await shot(pg, "2-ended")
        # account first
        await pg.click("#choosedates"); await pg.wait_for_selector("#dpick [data-ac='acc-1']"); await shot(pg, "3-account"); await pg.wait_for_timeout(900); check("the picker is centered", await pg.evaluate("(()=>{const r=document.querySelector('#dpick .dp').getBoundingClientRect();return Math.abs(r.left+r.width/2-innerWidth/2)<4&&Math.abs(r.top+r.height/2-innerHeight/2)<4})()")); check("choose dates starts with the account", await pg.evaluate("document.querySelectorAll('#dpick [data-ac]').length==3 && !document.querySelector('#dpick [data-y]')"))
        await pg.click("#dpick [data-ac='acc-1']"); await pg.click("#dpick [data-y='2026']"); await shot(pg, "4-months"); await pg.click("#dpick [data-m='11']"); n0 = len(db.t["sessions"]); await pg.click("#dpick [data-tw='1']")
        await pg.wait_for_function("sess && panes[0].candles.length>50 && prefs.pl && prefs.pl.sid===sess.id"); await pg.wait_for_timeout(800); await trade(1); await trade(-1); a = await pg.evaluate(ST); S1 = db.t["sessions"][-1]
        check("the session is on that account with the selected dates", len(db.t["sessions"]) == n0 + 1 and S1["account_id"] == "acc-1" and S1["rules"]["days"] == ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"], S1); b3 = await pg.evaluate(BTN); check("the button shows the dates + end?", b3["txt"].endswith("(1/5) end?") and "December 2026" in b3["txt"], b3); await shot(pg, "5-insession")
        await pg.evaluate("plGo(1)"); await pg.wait_for_timeout(1500); z = await pg.evaluate(ST); check("next day = same session, balance and trades carry over", z["sess"] == a["sess"] and z["bal"] == a["bal"] and z["n"] == 2 and z["rpl"] == 0 and z["t"] > a["t"] and len(db.t["sessions"]) == n0 + 1, (a, z))
        await pg.evaluate("plGo(2);plGo(3);plGo(4)"); await pg.wait_for_timeout(2500); z = await pg.evaluate(ST); check("skipping fast through the days makes no extra sessions", len(db.t["sessions"]) == n0 + 1 and z["sess"] == a["sess"] and await pg.evaluate("sessDay(nowT()+60)") == "2026-12-11", (len(db.t["sessions"]) - n0, z))
        await trade(1); a = await pg.evaluate(ST); await ready(pg); z = await pg.evaluate(ST); check("refresh on day 5 keeps it all", z["sess"] == a["sess"] and z["bal"] == a["bal"] and z["n"] == 3 and (await pg.evaluate(BTN))["txt"].endswith("(5/5) end?"), (a, z)); await pg.evaluate("plGo(0)"); await pg.wait_for_timeout(1500); check("still the same session after the refresh when changing day", len(db.t["sessions"]) == n0 + 1 and (await pg.evaluate(ST))["sess"] == a["sess"])
        # end, then the same account on other (earlier) dates
        await pg.click("#choosedates"); await pg.click("#dlgbox button:has-text('End, pick new dates')"); await pg.wait_for_selector("#dpick [data-ac='acc-1']"); await pg.wait_for_timeout(600); z = await pg.evaluate("balance()"); check("after ending, the account's balance stays on screen", abs(z - a["bal"]) < 0.01, (z, a["bal"]))
        await pg.click("#dpick [data-ac='acc-1']"); await pg.fill("#dp-q", "9/1/2026"); await pg.click("#dp-qgo"); await pg.wait_for_function("sess && prefs.lastStart && prefs.lastStart.startsWith('2026-09-01')"); await pg.wait_for_timeout(1500); z = await pg.evaluate(ST)
        check("the next session goes on with the same account's balance", abs(z["bal"] - a["bal"]) < 0.01 and z["n"] == 0 and z["sess"] != a["sess"] and db.t["sessions"][-1]["account_id"] == "acc-1" and db.t["sessions"][-1]["rules"]["days"] == ["2026-09-01"], z)
        # no account, and a new account
        await pg.evaluate("cancelSession()"); await pg.wait_for_timeout(600); await pg.evaluate("dpOpen()"); await pg.wait_for_selector("#dpick [data-ac='']"); await pg.click("#dpick [data-ac='']"); await pg.fill("#dp-q", "9/2/2026"); await pg.click("#dp-qgo"); await pg.wait_for_function("sess"); await pg.wait_for_timeout(1200); check("no account works too", await pg.evaluate("!acct && balance()==50000") and not db.t["sessions"][-1].get("account_id"))
        await pg.evaluate("cancelSession()"); await pg.wait_for_timeout(600); await pg.click("#choosedates"); await pg.wait_for_selector("#dp-newac"); await pg.click("#dp-newac"); await pg.fill("#ns-name", "My eval"); await shot(pg, "6-newaccount"); await pg.click("#dlgbox button:has-text('Next: choose dates')"); await pg.fill("#dp-q", "9/3/2026"); await pg.click("#dp-qgo"); await pg.wait_for_function("sess && acct"); await pg.wait_for_timeout(1000); check("a new account from the picker", await pg.evaluate("acct.name") == "My eval" and db.t["sessions"][-1]["account_id"] == db.t["accounts"][-1]["id"], db.t["accounts"][-1])
        # a friend's dates = your own session, after the account
        await pg.evaluate("cancelSession()"); await pg.wait_for_timeout(500); await pg.evaluate("dpOpen({days:['2026-10-05','2026-10-06'],name:rangeTitle(['2026-10-05','2026-10-06'])})"); await pg.click("#dpick [data-ac='acc-2']"); await pg.wait_for_function("sess && acct && acct.id==='acc-2'"); await pg.wait_for_timeout(1200); check("a friend's dates start a session on your account", db.t["sessions"][-1]["rules"]["days"] == ["2026-10-05", "2026-10-06"] and (await pg.evaluate(ST))["bal"] == 25000, db.t["sessions"][-1])
        # end-of-day account: a new day does not count yesterday's high inside the day
        await pg.evaluate("document.getElementById('start').value='2026-10-20T10:00'"); await pg.evaluate("loadReplay()"); check("opening another date outside the selection is its own session", db.t["sessions"][-1]["rules"]["days"] == ["2026-10-20"] and await pg.evaluate("!prefs.pl"))
        # KING_VIDFIT (King, Jan 1): a Reese recap fills the media window instead of being 200px wide
        v = await pg.evaluate("(async()=>{prefs.media={show:true,tab:'yt',op:100,x:340,y:5,w:588,h:800};mediaUI();playVid('https://youtu.be/DZEVxR7slnM','Reese · Sep 1, 2026 recap');await new Promise(r=>setTimeout(r,300));const w=document.querySelector('#media .vfr').offsetWidth,t=prefs.media.tab;document.getElementById('m-vx').click();prefs.media.show=false;mediaUI();return [w,t]})()"); check("a Reese recap fills the media window, on his tab", v[0] > 540 and v[1] == "lib", v)
        # KING_EXITMK + KING_TAGSWEEP (King, Jan 1): exit arrows for every kind of close, and no position tag without a position
        MK = "(async()=>{await new Promise(r=>setTimeout(r,600));return panes[0].series.markers().filter(m=>/arrow/.test(m.shape)).map(m=>m.shape).join()})()"
        db3 = DB(prefs(lastStart="2026-12-14T10:00")); c3 = await ctx(db3); p3 = await c3.new_page(); p3.on("pageerror", lambda e: errs.append(str(e))); await ready(p3, URL)
        async def leg(side, how): await p3.evaluate("([s,how])=>(async()=>{fill(s,2,last(),nowT(),null);await stepFwd();await stepFwd();if(how==='x')closeAll();else if(how==='opp')fill(-s,2,last(),nowT(),null);else{pos[how]=rnd(last());for(let i=0;i<60&&pos.qty;i++)await stepFwd();}for(let i=0;i<2;i++)await stepFwd();})()", [side, how])
        got = []
        for side, how in ((1, "tp"), (1, "sl"), (1, "x"), (1, "opp"), (-1, "tp")): await leg(side, how); got.append(await p3.evaluate("(()=>execs.slice(-2).map(x=>x.side*x.qty).join()+' '+execs.length)()"))
        check("target, stop, x and opposite order all leave one exit arrow", got == ["2,-2 2", "2,-2 4", "2,-2 6", "2,-2 8", "-2,2 10"], got)
        m1 = await p3.evaluate(MK); check("the exit arrow is drawn", "arrowDown" in m1 and "arrowUp" in m1, m1)
        await p3.evaluate("()=>{fill(1,3,last(),nowT(),null);fill(-1,5,last(),nowT(),null)}"); x = await p3.evaluate("[pos.qty,execs.slice(-3).map(x=>x.side*x.qty).join()]"); check("selling more than you hold: one exit, one new entry", x == [-2, "3,-3,-2"], x)
        n1 = await p3.evaluate("[execs.length,execs.reduce((a,x)=>a+x.side*x.qty,0)]"); await ready(p3); n2 = await p3.evaluate("[execs.length,execs.reduce((a,x)=>a+x.side*x.qty,0)]"); check("arrows come back after a refresh", n2 == n1, [n1, n2])
        await p3.evaluate("()=>repaintAll()"); up = await p3.evaluate("!!document.querySelector('.postag:not(.hidden)')")
        k = await p3.evaluate("(async()=>{const e=document.querySelector('.postag'),c=e.cloneNode(true);c.classList.remove('hidden');document.body.appendChild(c);closeAll();document.querySelectorAll('.postag').forEach(z=>z.classList.remove('hidden'));await new Promise(r=>setTimeout(r,800));return document.querySelectorAll('.postag:not(.hidden),.brtag:not(.hidden)').length})()"); check("a leftover position tag is gone within a second", up and k == 0, [up, k])
        # KING_SNAPLATEST (King, Jan 1): ending a session puts every chart on its newest 1m candle
        db4 = DB(prefs(lastStart="2026-12-14T10:00", layout="2", tfs=["5m", "15m", "15m", "1h"])); c4 = await ctx(db4); p4 = await c4.new_page(); p4.on("pageerror", lambda e: errs.append(str(e))); await ready(p4, URL)
        await p4.evaluate("()=>{const B0=loadMonth;loadMonth=async(s,tf,ym)=>{const a=ym>'2026-12'?[]:await B0(s,tf,ym);return ym==='2026-12'?a.slice(0,s==='ES'?-200:-260):a};panes.forEach((p)=>{kManual.add(p.i);p.auto=false;p.chart.priceScale('right').applyOptions({autoScale:false});p.chart.timeScale().setVisibleLogicalRange({from:50,to:900})})}")
        await p4.evaluate("cancelSession()"); await p4.wait_for_timeout(3500)
        z = await p4.evaluate("(async()=>{const o=[];for(const p of panes){const s=paneSym(p),b=(await loadMonth(INST[s].data,'1m','2026-12')).at(-1),r=p.chart.timeScale().getVisibleLogicalRange(),n=p.candles.length,y=p.series.priceToCoordinate(p.candles.at(-1).close);o.push({s,tf:prefs.tfs[p.i],newest:p.candles.at(-1).time===bucket(loc(b.t),60),edge:r.to>=n-1&&r.to<n+30,w:Math.round(r.to-r.from),seen:y>0&&y<p.el.clientHeight,auto:p.chart.priceScale('right').options().autoScale})}return o})()")
        check("ending a session: every chart on 1m at its own newest candle, in view", len(z) == 2 and z[0]["s"] != z[1]["s"] and all(x["tf"] == "1m" and x["newest"] and x["edge"] and x["seen"] and x["auto"] and 60 <= x["w"] <= 170 for x in z), z); await shot(p4, "snap")
        # KING_RBTRADE (King, Jan 1): the charts' floating bars stay on the Trade page
        FL = "(()=>['replaybar','favbar','pad','tools'].filter(i=>{const e=document.getElementById(i);return e&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'}))()"
        await p4.evaluate("()=>{prefs.rbPos={x:600,y:240};rbUI();view('trade')}"); await p4.wait_for_timeout(300); f0 = await p4.evaluate(FL); R0 = "(()=>{const r=document.getElementById('replaybar').getBoundingClientRect();return [r.x,r.y].map(Math.round)})()"; r0 = await p4.evaluate(R0); bad = []
        for v in ("journal", "tj", "stats", "accounts", "tax", "learn", "help", "friends", "settings"):
            await p4.evaluate("v=>view(v)", v); await p4.wait_for_timeout(350); await p4.evaluate("dispatchEvent(new Event('resize'))"); await p4.wait_for_timeout(100); s = await p4.evaluate(FL)
            if s: bad.append([v, s])
            if v == "stats": await shot(p4, "stats")
        await p4.evaluate("view('trade')"); await p4.wait_for_timeout(400); check("replay, favorites, order and drawing bars only on the Trade page", "replaybar" in f0 and not bad and await p4.evaluate(FL) == f0 and await p4.evaluate(R0) == r0, [f0, bad, r0, await p4.evaluate(R0)])
        check("no page errors", not errs, errs[:4]); await b.close()
asyncio.run(main()); print(f"PASS {len(OK)}  FAIL {len(FAIL)}"); sys.exit(1 if FAIL else 0)
