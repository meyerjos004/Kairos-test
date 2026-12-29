# runs tests/suite.py on this PC with stand-ins for the helper files that only existed in the old sandbox
import re, sys, builtins, io, os, functools
from playwright.async_api import async_playwright
ROOT, LIBS, NAME = os.path.abspath(sys.argv[1]).replace("\\", "/"), os.path.abspath(sys.argv[2]).replace("\\", "/"), sys.argv[3]
sys.stdout.reconfigure(encoding="utf8", errors="replace")
src = io.open(ROOT + "/tests/" + NAME, encoding="utf8").read()
SB = """window.supabase={createClient(){const p=()=>new Proxy(function(){}, {get:(_,k)=>k==='then'?(r)=>r({data:null,error:null}):p(),apply:()=>p()});return p();}};"""
src = re.sub(r"^exec\(open\('/home/claude/shot/shot3\.py'\).*$", "", src, flags=re.M)
src = src.replace("os.environ.get('LCJS', '/home/claude/shot/lc5.js')", repr(LIBS + "/lc.js")).replace("/home/claude/shot/node_modules/motion/dist/motion.js", LIBS + "/motion.js").replace("/home/claude/shot/node_modules/animejs/dist/bundles/anime.umd.min.js", LIBS + "/anime.js")
src = src.replace('executable_path="/usr/bin/google-chrome"', 'channel="chrome", headless=True')
print("left over:", re.findall(r"/home/claude[^\"' ]*", src)[:5])
_o = builtins.open
def op(f, m="r", *a, **k):
    if "b" not in m and "encoding" not in k and not a: k["encoding"] = "utf8"
    return _o(f, m, *a, **k)
exec(compile(src, NAME, "exec"), {"__name__": "__main__", "ROOT": ROOT, "SB": SB, "async_playwright": async_playwright, "open": op})
