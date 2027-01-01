// KING_LC5 (spike): run on Lightweight Charts 5 with the v4 calls the app already uses (addXSeries, setMarkers, markers)
(function () { const LW = window.LightweightCharts; if (!LW || !LW.CandlestickSeries || LW.__k5) return; const cc = LW.createChart;
  const wrap = (el, o) => { const ch = cc(el, o), map = { addCandlestickSeries: LW.CandlestickSeries, addLineSeries: LW.LineSeries, addHistogramSeries: LW.HistogramSeries, addAreaSeries: LW.AreaSeries, addBarSeries: LW.BarSeries, addBaselineSeries: LW.BaselineSeries };
    for (const [k, T] of Object.entries(map)) ch[k] = (opts) => { const s = ch.addSeries(T, opts); let mk = null, cur = []; s.setMarkers = (m) => { cur = m || []; if (!mk) mk = LW.createSeriesMarkers(s, cur); else mk.setMarkers(cur); }; s.markers = () => cur; return s; };
    return ch; };
  try { LW.createChart = wrap; } catch (e) {} if (LW.createChart !== wrap) window.LightweightCharts = Object.assign({}, LW, { createChart: wrap, __k5: 1 }); })();
/* Rewind v0.4: bar-by-bar futures replay that works like a prop-firm trading station.
   - 1 to 8 synced charts (any timeframe each), canvas drawing layer (trend, ray, h-line, h-ray, v-line, zone, fib, long/short position, measure, text)
   - Long/Short position tool can be ARMED: it places the entry order with its own stop + target and fills automatically (FX Replay style)
   - Floating Scalp Pad (drag it anywhere, right-click for settings), DOM ladder with My Bid/My Ask, Order mode with draft order lines
   - Right-click menus on the chart, order lines, positions and drawings; drag stop / target / orders; PDLL / PDPT / lockouts; configurable hot keys
   Data: monthly gz CSVs (t,o,h,l,c UTC seconds) from the private 'bars' bucket; 1m always, 15s for NY mornings when a pane needs it.
   ?demo runs on made-up prices with nothing saved. */
"use strict";
const DEMO = new URLSearchParams(location.search).has("demo");
const sb = supabase.createClient(REWIND.url, REWIND.key);
const $ = (id) => document.getElementById(id) || (window.kMediaDoc ? window.kMediaDoc.getElementById(id) : null);   // KING_POPFIX: also finds the Media window when it is popped out
const INST = { NQ: { data: "NQ", pt: 20, micro: false }, MNQ: { data: "NQ", pt: 2, micro: true }, ES: { data: "ES", pt: 50, micro: false }, MES: { data: "ES", pt: 5, micro: true } };
const TFS = [["15s", 15], ["30s", 30], ["1m", 60], ["2m", 120], ["3m", 180], ["5m", 300], ["15m", 900], ["30m", 1800], ["1h", 3600], ["4h", 14400], ["1D", 86400]];
const SEC = Object.fromEntries(TFS);
const TICK = 0.25;
/* KING_LAYOUT2 (King, Nov 14): TradingView-style layout menu (1–8 charts, many arrangements) + SYNC IN LAYOUT toggles (default: Interval + Crosshair) */
const LAYS = (() => { const L = {}, add = (k, cols, rows, rects) => (L[k] = { cols, rows, rects });
  const grid = (c, r) => { const R = []; for (let y = 1; y <= r; y++) for (let x = 1; x <= c; x++) R.push([x, y, 1, 1]); return R; };
  const lcm = (a, b) => { const g = (x, y) => (y ? g(y, x % y) : x); return (a * b) / g(a, b); };
  const tb = (a, b) => { const c = lcm(a, b), R = []; for (let i = 0; i < a; i++) R.push([1 + (i * c) / a, 1, c / a, 1]); for (let i = 0; i < b; i++) R.push([1 + (i * c) / b, 2, c / b, 1]); return [c, 2, R]; };
  const lr = (a, b) => { const r = lcm(a, b), R = []; for (let i = 0; i < a; i++) R.push([1, 1 + (i * r) / a, 1, r / a]); for (let i = 0; i < b; i++) R.push([2, 1 + (i * r) / b, 1, r / b]); return [2, r, R]; };
  for (let n = 1; n <= 8; n++) {
    if (n === 1) { add("g1x1", 1, 1, grid(1, 1)); continue; }
    add(`g${n}x1`, n, 1, grid(n, 1)); if (n <= 6) add(`g1x${n}`, 1, n, grid(1, n));
    for (const [c, r] of [[2, 2], [3, 2], [2, 3], [4, 2], [2, 4]]) if (c * r === n) add(`g${c}x${r}`, c, r, grid(c, r));
    if (n >= 3) { const k = n - 1; add(`L${n}`, ...lr(1, k)); add(`R${n}`, ...lr(k, 1)); add(`T${n}`, ...tb(1, k)); add(`B${n}`, ...tb(k, 1)); }
    if (n >= 5) for (let a = 2; a <= n - 2; a++) if (Math.abs(a - (n - a)) <= 1 && a !== n - a || (n === 6 && a === 3) || (n === 8 && a === 4)) { if (n === 6 && a === 3 || n === 8 && a === 4) continue; add(`S${a}_${n - a}`, ...tb(a, n - a)); }
    if (n === 4) { add("S2_2v", ...lr(2, 2)); }
  }
  return L; })();
const LAY_OLD = { "1": "g1x1", "2": "g2x1", "2h": "g1x2", "3": "g3x1", "4": "g2x2", "6": "g3x2", "8": "g4x2" };
const layOf = (k) => LAYS[LAY_OLD[k] || k] || LAYS.g1x1;
const layN = (k) => layOf(k).rects.length;
function layIcon(k) { const L = layOf(k), W = 22, H = 16, cw = W / L.cols, rh = H / L.rows;
  return `<svg viewBox="-1 -1 24 18" width="26" height="20">${L.rects.map(([x, y, w, h]) => `<rect x="${((x - 1) * cw).toFixed(2)}" y="${((y - 1) * rh).toFixed(2)}" width="${(w * cw).toFixed(2)}" height="${(h * rh).toFixed(2)}" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.2"/>`).join("")}</svg>`; }
function layMenu2() { const cur = LAY_OLD[prefs.layout] || prefs.layout, byN = {}; for (const k of Object.keys(LAYS)) (byN[LAYS[k].rects.length] = byN[LAYS[k].rects.length] || []).push(k);
  const S = prefs.sync || {}, sv = prefs.saved || [], tg = (k, nm, tip) => `<label class="lsync" title="${tip}"><span>${nm} <i class="qm" title="${tip}">i</i></span><input type="checkbox" data-sync="${k}" ${S[k] ? "checked" : ""}><b class="sw"></b></label>`;
  $("laymenu").innerHTML = `<div class="lgrid">${Object.keys(byN).sort((a, b) => a - b).map((n) => `<div class="lrow"><span class="ln">${n}</span>${byN[n].map((k) => `<button class="lay2 ${k === cur ? "on" : ""}" data-lay="${k}" title="${n} chart${n > 1 ? "s" : ""}">${layIcon(k)}</button>`).join("")}</div>`).join("")}</div>
    <div class="lsec">SYNC IN LAYOUT</div>${tg("sym", "Symbol", "Every chart shows the same symbol")}${tg("int", "Interval", "Changing the timeframe on one chart changes all of them")}${tg("cross", "Crosshair", "The crosshair moves on every chart together")}${tg("time", "Time", "Scrolling one chart scrolls the others to the same time")}${tg("range", "Date range", "Date-range buttons (1d, 5d, 1m…) apply to every chart")}
    <div class="slay"><div class="mh">Saved layouts</div>${sv.map((x, i) => `<div class="slrow"><button class="sl" data-sl="${i}">${esc(x.name)}<i>${layN(x.layout)} chart${layN(x.layout) > 1 ? "s" : ""} · ${esc((x.tfs || []).slice(0, layN(x.layout)).join(" / "))}</i></button><button class="pb" data-sldel="${i}" title="Delete">×</button></div>`).join("") || '<div class="tiny muted" style="padding:2px 6px">None yet.</div>'}<button class="small ghost" id="sl-save">+ Save this layout…</button></div>`;
  $("laymenu").querySelectorAll("[data-sync]").forEach((c) => c.onchange = () => { prefs.sync = { ...(prefs.sync || {}), [c.dataset.sync]: c.checked }; savePrefs(); if (B["1m"].bars.length && c.dataset.sync === "sym") loadOthers().then(rebuildAll); else panes.forEach(label); }); }

const LAYOUTS = { "1": [1, 1], "2": [2, 1], "2h": [1, 2], "3": [3, 1], "4": [2, 2], "6": [3, 2], "8": [4, 2] };
const DEF_TFS = ["5m", "1m", "15m", "1h", "4h", "30m", "1D", "15s"];
const IND_DEF = { sbox: false, data: false, sess: false, pd: false, pw: false, eq: false, fvg: false, fvgTf: "1h", fvgTfs: ["1h"], ifvg: false, ob: false, h4: false, po3: false, htfc: [] };   // KING_INDOFF (Nov 14): all off until the user saves a chart template
const DEF_KEYS = { buy: "b", sell: "s", joinbid: "j", joinask: "a", reverse: "r", flatten: "f", cancel: "c", close: "x", be: "e", trend: "t", hline: "h", vline: "v", rect: "z", long: "l", short: "k", measure: "m" };
let user = null, isAdmin = false, features = {}, notionAuto = false;
let prefs = { bal: 50000, dll: 1000, ptg: 0, act: "block", mdd: 2000, fee: 4.5, mfee: 1.5, opens: true, sess: true, up: "#2bd4a0", dn: "#ff6b7a", sym: "NQ", layout: "2", tfs: DEF_TFS.slice(),
  lots: 1, lotset: [1, 2, 3, 5, 10], slPts: 15, tpPts: 45, autoBr: false, byRisk: false, riskp: 1, trail: 0, keys: { ...DEF_KEYS }, pad: { show: true, x: null, y: null }, magnet: false, dockClosed: true, side: false, ind: { ...IND_DEF }, dockH: 150, favs: ["trend", "hline", "rect", "long", "short"], favShow: true, favPos: null, toolsPos: null, sync: { sym: false, int: true, cross: true, time: false, range: false } };

// KING_CS2 settings defaults (see the Chart settings block near the end)
const CS_DEF = { prevClr: false, body: true, bord: false, bu: "#2bd4a0", bd: "#ff6b7a", wick: true, wu: "", wd: "", prec: "def", title: true, titleK: "full", mstat: true, vals: true, chg: false, lbg: false, lbga: 40,
  cd: false, last: "vl", pdc: "h", pdcc: "#9aa4b2", hl: "h", hlc: "#c4b5fd", ba: "h", bidc: "#3b82f6", askc: "#ff6b7a", dow: false, df: "tv", hf: "24", keepC: true,
  bgk: "none", bg1: "#0b0e14", bg2: "#151a24", gridc: "#ffffff", brk: false, brkc: "#7f8a9c", xc: "#ffffff", xs: "2", wm: true, txc: "#7f8a9c", txs: "11", lnc: "#1c212b", mt: 10, mb: 10, mr: 12,
  oneClick: true, pos: true, rev: true, pnl: true, pnlp: "money", pnlb: "money", exm: true, exl: false, ext: true };
/* KING_THEMECOL: drawings, FVG zones, position boxes and TP/SL lines follow each person's candle colors (no hard-coded green/red) */
function hexA(h, a) { h = String(h || "#888888").replace("#", ""); if (h.length === 3) h = h.split("").map((c) => c + c).join(""); const n = parseInt(h.slice(0, 6), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }
// KING_POSTHEME (King, Nov 28: "the position bars should be per theme"): position boxes + stop/target tags take the active theme's
// candle colors (Luxury gold, Terminal green, ...); with no style theme they keep your own position colors.
const zCols = () => { let o = {}; try { o = csStyleOv() || {}; } catch (e) {} return [o.styUp || prefs.zUp || prefs.up, o.styDn || prefs.zDn || prefs.dn]; };
const UPC = (a) => hexA(zCols()[0], a), DNC = (a) => hexA(zCols()[1], a);
/* KING_MYTHEME (Nov 19): personal chart themes = background, grid, candles, drawing tools and position boxes together, each with dark + light.
   King picked Sand and slate; Will, Ryan and Ben are matched to their own chart screenshots. Anyone can switch in Chart settings → Symbol → Theme. */
const CHART_THEMES = {
  sandslate: ["Sand and slate", {
    dark: { bg: "#131210", grid: "#1e1d1a", txt: "#9a958b", up: "#e8d9b5", dn: "#6f8396", bord: false, zUp: "#e8d9b5", zDn: "#6f8396", tools: { trend: "#a9c7e0", ray: "#a9c7e0", channel: "#a9c7e0", hline: "#7fd1e0", hray: "#7fd1e0", rect: "#b7c4cf", fib: "#a9c7e0", text: "#efe9dc", arrow: "#efe9dc" } },
    light: { bg: "#faf8f3", grid: "#ebe6db", txt: "#6f6a60", up: "#a8894a", dn: "#4f6274", bord: false, zUp: "#a8894a", zDn: "#4f6274", tools: { trend: "#2f6f9a", ray: "#2f6f9a", channel: "#2f6f9a", hline: "#0f8fa6", hray: "#0f8fa6", rect: "#8a99a8", fib: "#2f6f9a", text: "#2b2a26", arrow: "#2b2a26" } },
    // KING_LEGACY (Nov 22): King's specialty theme (like Will's Sweden / Ben's Waifu). Original art made on King's PC: a night city drawn in
    // cold light lines, a black car in light trails, a glowing horizon, the OTHRYS summit. Candles are dark glass edged in light.
    legacy: { skin: "legacy", paint: "light", bg: "#07080a", grid: "#101317", txt: "#8d939a", up: "#e9f6fb", dn: "#6fd3e6", bord: false, bu: "#e9f6fb", bd: "#6fd3e6", wu: "#e9f6fb", wd: "#6fd3e6", zUp: "#5bb48f", zDn: "#d36a70", zA: .45, tools: { trend: "#e9f6fb", ray: "#e9f6fb", channel: "#e9f6fb", hline: "#6fd3e6", hray: "#6fd3e6", rect: "#8d939a", fib: "#e9f6fb", text: "#e9f6fb", arrow: "#6fd3e6" } } }],
  will: ["Will's gray", {
    // KING_SKINS (Nov 20): Will's hardcore Sweden mode. Art is original, made on King's PC.
    sweden: { skin: "sweden", paint: "cross", bg: "#0b1a2c", grid: "#17304a", txt: "#cfdbe8", up: "#fecc02", dn: "#2f6fb5", bord: true, bu: "#fecc02", bd: "#7fb0e6", wu: "#fecc02", wd: "#7fb0e6", zUp: "#fecc02", zDn: "#2f6fb5", zA: .5, tools: { trend: "#eef3f8", ray: "#eef3f8", channel: "#eef3f8", hline: "#eef3f8", hray: "#eef3f8", rect: "#7fb0e6", fib: "#eef3f8", text: "#ffffff", arrow: "#fecc02" } },
    dark: { bg: "#363636", grid: "#363636", txt: "#a3a3a3", up: "#dddee2", dn: "#050505", bord: true, bu: "#050505", bd: "#050505", wu: "#050505", wd: "#050505", zUp: "#633420", zDn: "#4d4d4d", zA: .6, tools: { trend: "#d7d7d7", ray: "#d7d7d7", channel: "#d7d7d7", hline: "#d7d7d7", hray: "#d7d7d7", rect: "#8c8c8c", fib: "#d7d7d7", text: "#ececec", arrow: "#5d71b0" } },
    light: { bg: "#ededed", grid: "#e2e2e2", txt: "#606060", up: "#ffffff", dn: "#1a1a1a", bord: true, bu: "#1a1a1a", bd: "#1a1a1a", wu: "#1a1a1a", wd: "#1a1a1a", zUp: "#a8603a", zDn: "#9a9a9a", zA: .6, tools: { trend: "#2a2a2a", ray: "#2a2a2a", channel: "#2a2a2a", hline: "#2a2a2a", hray: "#2a2a2a", rect: "#7a7a7a", fib: "#2a2a2a", text: "#1a1a1a", arrow: "#3f56a8" } } }],
  ryan: ["Ryan's teal", {
    // KING_SKINS (Nov 20): Ryan's rave mode (lasers, stage lights, pulses on the beat).
    rave: { skin: "rave", paint: "neon", bg: "#05060a", grid: "#121626", txt: "#cfe9f2", up: "#20f0ff", dn: "#ff3ea5", bord: true, bu: "#20f0ff", bd: "#ff3ea5", wu: "#20f0ff", wd: "#ff3ea5", zUp: "#20f0ff", zDn: "#ff3ea5", zA: .45, tools: { trend: "#e8fbff", ray: "#e8fbff", channel: "#e8fbff", hline: "#e8fbff", hray: "#e8fbff", rect: "#7fd8ff", fib: "#e8fbff", text: "#ffffff", arrow: "#ffe94d" } },
    light: { paint: "pill", bg: "#b8b8b8", grid: "#a9a9a9", txt: "#3a3a3a", up: "#097564", dn: "#0a0a0a", bord: false, zUp: "#097564", zDn: "#c0575f", tools: { trend: "#4259c1", ray: "#4259c1", channel: "#4259c1", hline: "#4259c1", hray: "#4259c1", rect: "#5a5a5a", fib: "#4259c1", text: "#111111", arrow: "#111111" } },
    dark: { paint: "pill", bg: "#1d2022", grid: "#272b2e", txt: "#8e969a", up: "#1aa58d", dn: "#3a3f43", bord: true, bu: "#1aa58d", bd: "#8e969a", wu: "#1aa58d", wd: "#8e969a", zUp: "#1aa58d", zDn: "#c0575f", tools: { trend: "#6f86e8", ray: "#6f86e8", channel: "#6f86e8", hline: "#6f86e8", hray: "#6f86e8", rect: "#8e969a", fib: "#6f86e8", text: "#e6eaec", arrow: "#e6eaec" } } }],
  ben: ["Ben's tan", {
    light: { bg: "#c0b39b", grid: "#b6a991", txt: "#4a4438", up: "#ffffff", dn: "#3f3f3d", bord: true, bu: "#1a1a1a", bd: "#1a1a1a", wu: "#1a1a1a", wd: "#1a1a1a", zUp: "#c54557", zDn: "#757980", zA: .6, tools: { trend: "#1a1a1a", ray: "#1a1a1a", channel: "#1a1a1a", hline: "#1a1a1a", hray: "#1a1a1a", rect: "#8a8578", fib: "#1a1a1a", text: "#1a1a1a", arrow: "#2f5fd0" } },
    dark: { bg: "#24211c", grid: "#2d2a24", txt: "#a39a88", up: "#efe6d4", dn: "#4a4740", bord: true, bu: "#efe6d4", bd: "#9a917f", wu: "#9a917f", wd: "#9a917f", zUp: "#c54557", zDn: "#8a8578", zA: .6, tools: { trend: "#e6dcc6", ray: "#e6dcc6", channel: "#e6dcc6", hline: "#e6dcc6", hray: "#e6dcc6", rect: "#8a8578", fib: "#e6dcc6", text: "#efe6d4", arrow: "#6f93ff" } },
    // KING_WAIFU (Ben, Nov 20): anime backdrop + picture candles. Art is original, made on King's PC.
    waifu: { waifu: true, bg: "#15161c", grid: "#2a2c34", txt: "#e8e2d6", up: "#ffd1dc", dn: "#8fa3c8", bord: true, bu: "#ffd1dc", bd: "#8fa3c8", wu: "#ffd1dc", wd: "#8fa3c8", zUp: "#c54557", zDn: "#757980", zA: .6, tools: { trend: "#f5efe2", ray: "#f5efe2", channel: "#f5efe2", hline: "#f5efe2", hray: "#f5efe2", rect: "#c9d3e6", fib: "#f5efe2", text: "#ffffff", arrow: "#8fb4ff" } } }] };
// KING_SKINS: full-app looks tied to a friend's theme. waifu = Ben, sweden = Will, rave = Ryan.
const SKINS = {
  waifu: { label: "Waifu", owner: "ben", dir: "waifu", bgs: ["bg1", "bg2", "bg3", "bg4"], names: ["Meadow", "Sunset", "Night", "Festival"], dim: 0.62, tint: "rgba(12,13,18," },
  sweden: { label: "Sweden", owner: "will", dir: "sweden", bgs: ["sw1", "sw2", "sw3", "sw4"], names: ["Fjord", "Aurora", "Stockholm", "Viking"], dim: 0.5, tint: "rgba(6,14,26," },
  legacy: { label: "Legacy", owner: "sandslate", dir: "legacy", bgs: ["lg1", "lg2", "lg3", "lg4"], names: ["Grid city", "Night drive", "Horizon", "Summit"], dim: 0.5, tint: "rgba(3,4,7," },   // KING_LEGACY
  rave: { label: "Rave", owner: "ryan", dir: "rave", bgs: ["rv1", "rv2", "rv3", "rv4"], names: ["Main stage", "Warehouse", "The drop", "Decks"], dim: 0.55, tint: "rgba(3,4,8," } };
function skinBg() { const k = prefs.skin || "waifu", K = SKINS[k]; const v = k === "waifu" ? prefs.waifuBg : (prefs.skinBg || {})[k]; return K.bgs.includes(v) ? v : K.bgs[0]; }
const WAIFU = { bgs: ["bg1", "bg2", "bg3", "bg4"], up: ["up1", "up2", "up3", "up4", "up5", "up6", "up7", "up8"], dn: ["dn1", "dn2", "dn3", "dn4", "dn5", "dn6", "dn7", "dn8"], img: {} };
function wImg(n, ext, dir) { dir = dir || "waifu"; const key = dir + "/" + n; let im = WAIFU.img[key]; if (im) return im.complete && im.naturalWidth ? im : null;
  im = WAIFU.img[key] = new Image(); im.decoding = "async"; im.onload = () => { try { repaintAll(); } catch (e) {} }; im.src = "assets/" + key + "." + ext; return null; }
// draws one candle body as a picture: cropped to the body's shape, faces kept near the top. Same picture at every zoom, more detail as it grows.
function wSkin(g, im, x, y, w, h) { const iw = im.naturalWidth, ih = im.naturalHeight, a = h / w; let sx = 0, sy = 0, sw = iw, sh = ih;
  if (ih / iw > a) { sh = iw * a; sy = Math.min(ih - sh, Math.max(0, ih * 0.08)); } else { sw = ih / a; sx = (iw - sw) / 2; }
  g.drawImage(im, sx, sy, sw, sh, x, y, w, h); }
function waifuPaint(p, g, W, H) { const K = SKINS[prefs.skin] || SKINS.waifu, bgN = skinBg(), bg = wImg(bgN, "jpg", K.dir);
  if (bg) { const s = Math.max(W / bg.naturalWidth, H / bg.naturalHeight); g.drawImage(bg, (W - bg.naturalWidth * s) / 2, (H - bg.naturalHeight * s) / 2, bg.naturalWidth * s, bg.naturalHeight * s); }
  g.fillStyle = K.tint + (prefs.skin === "waifu" || !prefs.skin ? (prefs.waifuDim ?? K.dim) : K.dim) + ")"; g.fillRect(0, 0, W, H); }
/* KING_CANDLESKIN (Nov 22): every theme gets its own candles. Painted kinds draw body + wick here (the chart's own are switched off):
   cross = Sweden's Nordic cross, neon = Ryan's rave (gradient + glow), pill = Ryan's teal (rounded), stamp = Ben's tan (inset line). */
function candlePaint(p, g, W, kind) {
  const ts = p.chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (!vr || !p.candles.length) return;
  const sp = ts.options().barSpacing || 6, bw = Math.max(1, Math.floor(sp * 0.78)), C = csG(), from = Math.max(0, Math.floor(vr.from)), to = Math.min(p.candles.length - 1, Math.ceil(vr.to), p._lim ?? Infinity);
  const U = prefs.up || "#2bd4a0", D = prefs.dn || "#ff4d5e", WU = C.wu || U, WD = C.wd || D, BU = C.bu || U, BD = C.bd || D;
  const rr = (x, y, w, h, r) => { r = Math.max(0, Math.min(r, w / 2, h / 2)); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  g.save();
  for (let k = from; k <= to; k++) { const c = p.candles[k], xm = ts.logicalToCoordinate(k); if (xm == null) continue;
    const yo = p.series.priceToCoordinate(c.open), yc = p.series.priceToCoordinate(c.close), yh = p.series.priceToCoordinate(c.high), yl = p.series.priceToCoordinate(c.low); if (yo == null || yc == null) continue;
    const up = c.close >= c.open, x = Math.round(xm - bw / 2), top = Math.min(yo, yc), h = Math.max(1, Math.abs(yc - yo)), col = up ? U : D;
    // wick
    if (yh != null && yl != null) { g.fillStyle = up ? WU : WD; const ww = bw >= 9 ? 2 : 1; g.fillRect(Math.round(xm) - (ww >> 1), yh, ww, Math.max(1, yl - yh)); }
    if (kind === "pill") { g.fillStyle = col; rr(x, top, bw, h, bw >= 5 ? Math.min(3, bw / 2) : 0); g.fill(); }
    else if (kind === "stamp") { g.fillStyle = col; g.fillRect(x, top, bw, h); g.strokeStyle = up ? BU : BD; g.lineWidth = 1; g.strokeRect(x + 0.5, top + 0.5, bw - 1, h - 1);
      if (bw >= 6 && h >= 6) { g.strokeStyle = up ? "rgba(0,0,0,.28)" : "rgba(255,255,255,.22)"; g.strokeRect(x + 2.5, top + 2.5, bw - 5, h - 5); } }
    else if (kind === "cross") { const Y = "#fecc02", B = "#2f6fb5"; g.fillStyle = up ? Y : B; g.fillRect(x, top, bw, h);
      if (bw >= 5 && h >= 6) { g.fillStyle = up ? B : Y; const t = Math.max(1, Math.round(Math.min(bw, h) * 0.2)); g.fillRect(x + Math.round(bw * 0.34), top, t, h); g.fillRect(x, top + Math.round(Math.min(h * 0.42, h - t)), bw, t); } }
    else if (kind === "neon") { const gr = g.createLinearGradient(0, top, 0, top + h); if (up) { gr.addColorStop(0, "#8ffcff"); gr.addColorStop(1, "#0aa6d6"); } else { gr.addColorStop(0, "#ff5cc1"); gr.addColorStop(1, "#a3125c"); }
      g.fillStyle = gr; if (bw >= 3) { g.shadowColor = up ? "rgba(32,240,255,.65)" : "rgba(255,62,165,.65)"; g.shadowBlur = Math.min(10, bw * 1.2); } g.fillRect(x, top, bw, h); g.shadowBlur = 0; }
    else if (kind === "light") { const E = up ? "#e9f6fb" : "#6fd3e6"; g.fillStyle = up ? "rgba(233,246,251,.14)" : "rgba(111,211,230,.10)"; g.fillRect(x, top, bw, h);   // KING_LEGACY: dark glass edged in light
      g.strokeStyle = E; g.lineWidth = 1; g.strokeRect(x + 0.5, top + 0.5, Math.max(1, bw - 1), Math.max(1, h - 1));
      if (bw >= 4) { g.shadowColor = up ? "rgba(233,246,251,.75)" : "rgba(111,211,230,.75)"; g.shadowBlur = 6; g.fillStyle = E; g.fillRect(x, up ? top : top + h - 1, bw, 1.5); g.shadowBlur = 0; } }
    else { g.fillStyle = col; g.fillRect(x, top, bw, h); } }
  g.restore(); }
function waifuSkins(p, g, W) {   // after the trade-box fills, so pictures sit on top of them like normal candles do
  const ts = p.chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (!vr || !p.candles.length) return; const sp = ts.options().barSpacing || 6, bw = Math.max(1, Math.floor(sp * 0.8));
  const from = Math.max(0, Math.floor(vr.from)), to = Math.min(p.candles.length - 1, Math.ceil(vr.to));
  if (bw < 3) return;   // too thin for pictures: the pink/blue edges already draw these candles, skip the extra work
  for (let k = from; k <= to; k++) { const c = p.candles[k], x = ts.logicalToCoordinate(k); if (x == null) continue;
    const yo = p.series.priceToCoordinate(c.open), yc = p.series.priceToCoordinate(c.close); if (yo == null || yc == null) continue;
    const up = c.close >= c.open, top = Math.min(yo, yc), h = Math.max(1, Math.abs(yc - yo)), set = up ? WAIFU.up : WAIFU.dn, n = set[Math.floor(c.time / p.sec) % set.length], im = bw >= 3 && h >= 3 ? wImg(n, "webp") : null;
    if (im) wSkin(g, im, Math.round(x - bw / 2), top, bw, h); else { g.fillStyle = wAvg(n) || (up ? prefs.up : prefs.dn); g.fillRect(Math.round(x - bw / 2), top, bw, h); } } }
// zoomed far out a candle is too thin for a picture, so it takes that picture's main color (still "the same picture", just tiny)
function wAvg(n) { const c = WAIFU.avg || (WAIFU.avg = {}); if (c[n]) return c[n]; const im = wImg(n, "webp"); if (!im) return null;
  try { const cv = document.createElement("canvas"); cv.width = 8; cv.height = 14; const x = cv.getContext("2d"); x.drawImage(im, 0, 0, 8, 14); const d = x.getImageData(0, 0, 8, 14).data; let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } const k = d.length / 4; return (c[n] = `rgb(${(r / k) | 0},${(g / k) | 0},${(b / k) | 0})`); } catch (e) { return (c[n] = null); } }
function applyChartTheme(id, mode, quiet, src) { const T = CHART_THEMES[id]; if (!T) return; if (!src) prefs.chartFollow = false;   /* KING_CHARTFOLLOW: a picked preset wins over the theme */ mode = T[1][mode] ? mode : Object.keys(T[1])[0]; const c = T[1][mode];
  prefs.up = c.up; prefs.dn = c.dn; prefs.zUp = c.zUp; prefs.zDn = c.zDn; prefs.zA = c.zA || 0; prefs.toolCols = Object.assign({}, c.tools); prefs.toolCol = c.tools.trend;
  prefs.cs = Object.assign({}, prefs.cs || {}, { bgk: (c.waifu || c.skin) ? "waifu" : "solid", bg1: c.bg, bg2: c.bg, gridc: c.grid, txc: c.txt, lnc: c.grid, bord: !!c.bord && !c.paint, bu: c.bu || c.up, bd: c.bd || c.dn, wu: c.wu || "", wd: c.wd || "", body: !c.waifu && !c.paint, wick: !c.paint, paint: c.paint || "" });   // KING_CANDLESKIN: painted themes draw their own bodies + wicks
  prefs.waifu = !!c.waifu;   // KING_WAIFU
  prefs.skin = c.skin || (c.waifu ? "waifu" : null);   // KING_SKINS
  prefs.chTheme = { id, mode }; try { panes.forEach((p) => p.series.applyOptions({ upColor: prefs.up, downColor: prefs.dn, wickUpColor: c.wu || prefs.up, wickDownColor: c.wd || prefs.dn })); csApplyAll(); repaintAll(); } catch (e) {}
  try { if (typeof ui2Apply === "function") { if (!c.skin && !c.waifu && prefs.appTheme && prefs.appTheme.id === "person" && typeof ui2Norm === "function" && ui2Norm(prefs.ui2) !== "") prefs.ui2 = mode === "light" ? "ivory" : "onyx"; ui2Apply(); waifuUI(); } } catch (e) {}   // KING_THEMEALL: theme mode drives the look
  savePrefs(); if (!quiet) try { toast(T[0] + " · " + (mode === "light" ? "Light" : (SKINS[mode] ? SKINS[mode].label : "Dark"))); } catch (e) {} }
// KING_WAIFU: Ben gets a one-time heads-up the first time he opens a build that has Waifu mode
function waifuHint() { const n = ((me && (me.name + " " + (me.username || ""))) || "").toLowerCase(); if (prefs.waifuHint || !/\bben\b|jinx/.test(n)) return;
  prefs.waifuHint = 1; savePrefs(); setTimeout(() => { try { toast("New for you: Waifu mode. Chart settings → Theme → Ben's tan → Waifu"); } catch (e) {} }, 4000); }
function themeAutoPick() { waifuHint(); if (prefs.chTheme && prefs.chTheme.id === "king") { applyChartTheme("sandslate", prefs.chTheme.mode === "light" ? "light" : "dark", true, "auto"); return; } if (prefs.chTheme) return; const n = ((me && (me.name + " " + (me.username || ""))) || "").toLowerCase();
  const id = isAdmin ? "sandslate" : /\bben\b|jinx/.test(n) ? "ben" : /juicy|\bwill\b/.test(n) ? "will" : /ryan/.test(n) ? "ryan" : null; if (id) applyChartTheme(id, id === "ryan" || id === "ben" ? "light" : "dark", true, "auto"); }
let csTmp = null, csSnap = null; const execs = [], profs = {};
// KING_PREFCACHE (Nov 22): start from the last saved settings on this device, so the first frame already has your look (no white flash while the account loads)
try { if (!navigator.webdriver && !/[?&]demo/.test(location.search)) { const c = localStorage.getItem("kz-prefs:" + (localStorage.getItem("kz-uid") || "")); if (c) Object.assign(prefs, JSON.parse(c)); } } catch (e) {}
const isPhone = () => matchMedia("(max-width:900px) and (pointer:coarse)").matches;   // KING_MINSIZE: phone layout only on touch screens
const csG = () => Object.assign({}, CS_DEF, (prefs && prefs.cs) || {}, csTmp || {}, csStyleOv());
// KING_CHARTSTYLE (Nov 22, King): style themes dress the chart too (background, grid, type, candle colors), so Blocky/Aero/etc. don't sit on a mismatched chart.
const CHART_STY = { kairos: ["#0a0a0d", "rgba(167,139,250,.07)", "#8b8a99", "#2bd4a0", "#ff4d5e", ""], blocky: ["#2e2e2e", "rgba(0,0,0,.45)", "#e6e6e6", "#6cbf3a", "#c8372d", "Silkscreen", "#151515"],
  pixel: ["#fffaf0", "rgba(45,36,56,.09)", "#6b5f78", "#2f9e6a", "#d6455d", "Pixelify Sans", "#2d2438"], bit8: ["#000000", "rgba(0,120,248,.28)", "#fcfcfc", "#00b800", "#e40058", "Press Start 2P", "#fcfcfc"],
  terminal: ["#030703", "rgba(61,255,122,.09)", "#23a34c", "#3dff7a", "#ff5f56", "VT323"], luxury: ["#0b0a08", "rgba(201,164,92,.08)", "#b9ad92", "#d8b56a", "#c9776a", ""],
  aero: ["#f2faff", "rgba(20,90,140,.08)", "#3f6580", "#2fae3a", "#e0453a", "Nunito"], d3: ["#f7f8fb", "rgba(28,34,48,.06)", "#5b6478", "#1f9a62", "#d6404e", ""], anim: ["#08080f", "rgba(140,160,255,.07)", "#9ea3c4", "#5af0b0", "#ff6b8a", ""] };
function cssCol(c) { try { const d = document.createElement("i"); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; } catch (e) { return c; } }
function csStyleOv() { try { if (typeof appThemeDef !== "function" || !document.body.classList.contains("ui2") || prefs.chartFollow === false) return {}; const T = appThemeDef(); if (!T) return {};
  let a = CHART_STY[T.cls]; if (T.cls === "rainbow") { const v = T.v, lt = T.base === "light"; a = csStyleOv.k === JSON.stringify(v) ? csStyleOv.a : [cssCol(v.panel), cssCol(v.mut).replace("rgb(", "rgba(").replace(")", ",.14)"), cssCol(v.mut), lt ? "#1f8a5a" : "#4fd39a", lt ? "#c2414b" : "#ff6b78", ""]; csStyleOv.k = JSON.stringify(v); csStyleOv.a = a; }
  if (!a) return {}; return { bgk: "solid", bg1: a[0], bg2: a[0], gridc: a[1], txc: a[2], lnc: a[1], styUp: a[3], styDn: a[4], font: a[5], bord: !!a[6], bu: a[6] || a[3], bd: a[6] || a[4], wu: a[6] || "", wd: a[6] || "", body: true, wick: true, paint: "" }; } catch (e) { return {}; } }
/* ---------------- time (shown in New York time) ---------------- */
const offCache = new Map();
function nyOffset(t) {
  const h = Math.floor(t / 3600); if (offCache.has(h)) return offCache.get(h);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]));
  const o = Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) / 1000 - t) / 60) * 60; offCache.set(h, o); return o;
}
const loc = (t) => t + nyOffset(t);
const BE_BAND = 20; const isBE = (t) => Math.abs(+t.pnl || 0) <= BE_BAND, isW = (t) => (+t.pnl || 0) > BE_BAND, isL = (t) => (+t.pnl || 0) < -BE_BAND;   // KING_BE20 (Will, Nov 14): breakeven = within ±$20
const fmt = (lt) => new Date(lt * 1000).toISOString().slice(0, 16).replace("T", " ");
// KING_PERF (Nov 12): lhm + sessDay were ~25% of replay CPU (a Date + toISOString per call); same output, plain math + a per-day cache
const _p2 = (n) => (n < 10 ? "0" : "") + n;
const lhm = (lt) => { const s = ((Math.floor(lt) % 86400) + 86400) % 86400; return _p2((s / 3600) | 0) + ":" + _p2(((s % 3600) / 60) | 0); };
const _sdC = new Map();
const sessDay = (t) => { const d = Math.floor((loc(t) + 6 * 3600) / 86400); let v = _sdC.get(d); if (v === undefined) { v = new Date(d * 86400000).toISOString().slice(0, 10); if (_sdC.size > 5000) _sdC.clear(); _sdC.set(d, v); } return v; };
function nyToUtc(s) { const g = Date.parse(s + ":00Z") / 1000; return g - nyOffset(g - nyOffset(g)); }
function hoverDate(t) { const d = new Date(t * 1000), n = d.getUTCDate(), sfx = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";   // fix 12: "Mon, Jan 1st 2025 09:30"
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()] + ", " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()] + " " + n + sfx + " " + d.getUTCFullYear() + "  " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0") + (d.getUTCSeconds() ? ":" + String(d.getUTCSeconds()).padStart(2, "0") : ""); }
function bucket(lt, sec) { if (sec >= 14400) { const b = 18 * 3600; return Math.floor((lt - b) / sec) * sec + b; } return Math.floor(lt / sec) * sec; }
const money = (x) => (x < 0 ? "-$" : "$") + Math.abs(x).toLocaleString(undefined, { maximumFractionDigits: 0 });
const px2 = (p) => (p == null ? "—" : (+p).toFixed(2));
const rnd = (p) => Math.round(p / TICK) * TICK;
function endOfTradingDay(t) { const lt = loc(t), d0 = Math.floor((lt + 6 * 3600) / 86400) * 86400 - 6 * 3600 + 23 * 3600; return d0 - nyOffset(t); }

/* ---------------- data ---------------- */
const monthCache = new Map();
async function loadMonth(sym, tf, ym) {
  const key = sym + "/" + tf + "/" + ym; if (monthCache.has(key)) return monthCache.get(key);
  const p = DEMO ? Promise.resolve(demoMonth(sym, tf, ym)) : (async () => {
    const { data, error } = await sb.storage.from("bars").download(key + ".csv.gz"); if (error || !data) return [];
    const txt = await new Response(data.stream().pipeThrough(new DecompressionStream("gzip"))).text(); const out = []; const L = txt.split("\n");
    for (let i = 1; i < L.length; i++) { const c = L[i].split(","); if (c.length >= 5) out.push({ t: +c[0], o: +c[1], h: +c[2], l: +c[3], c: +c[4] }); }
    return out;
  })();
  monthCache.set(key, p); return p;
}
/* KING_1S (King, Nov 13): real 1-second bars (from NinjaTrader ticks) per UTC day: bars/{SYM}/1s/YYYY-MM-DD.csv.gz. Used only to animate the forming candle. */
const day1s = new Map();
function load1s(sym, day) { const key = sym + "/" + day; if (day1s.has(key)) return day1s.get(key);
  const p = (DEMO ? Promise.resolve([]) : (async () => { try { const { data, error } = await sb.storage.from("bars").download(`${sym}/1s/${day}.csv.gz`); if (error || !data) return [];
      const txt = await new Response(data.stream().pipeThrough(new DecompressionStream("gzip"))).text(), out = [], L = txt.split("\n");
      for (let i = 1; i < L.length; i++) { const c = L[i].split(","); if (c.length >= 5) out.push({ t: +c[0], o: +c[1], h: +c[2], l: +c[3], c: +c[4] }); } return out; } catch (e) { return []; } })())
    .then((a) => { p.v = a; if (day1s.size > 6) day1s.delete(day1s.keys().next().value); return a; });
  day1s.set(key, p); return p; }
function subs1s(sym, t0, t1) { const day = new Date(t0 * 1000).toISOString().slice(0, 10), p = load1s(sym, day); if (!p.v) return null;   // null = still loading
  const a = p.v; let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].t < t0) lo = m + 1; else hi = m; } const out = []; for (let k = lo; k < a.length && a[k].t < t1; k++) out.push(a[k]); return out; }
function fakeSubs(x, n) { const up = x.c >= x.o, pts = up ? [x.o, x.l, x.h, x.c] : [x.o, x.h, x.l, x.c], out = [];   // no 1s data: open -> wick -> wick -> close
  for (let k = 0; k < n; k++) { const f = (k / (n - 1 || 1)) * 3, i = Math.min(2, Math.floor(f)), v = pts[i] + (pts[i + 1] - pts[i]) * (f - i), r = Math.round(v * 4) / 4; out.push({ t: x.t, o: r, h: r, l: r, c: r }); } return out; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function animBars(jobs, ms) {   // jobs: [{p, x, subs}] -> grow each pane's newest candle through its sub-bars, then lock in the real bar
  const frames = Math.max(2, Math.min(40, Math.floor(ms / 30))); let done = 0;
  for (const j of jobs) { const k = bucket(loc(j.x.t), j.p.sec), lc = j.p.candles[j.p.candles.length - 1]; j.snap = lc && lc.time === k ? { ...lc } : null; j.n0 = j.p.candles.length; }   // KING_ANIMCLEAN: remember the candle before the animation
  for (let f = 1; f <= frames; f++) { for (const j of jobs) { const n = Math.max(1, Math.round((j.subs.length * f) / frames)); const s0 = j.subs.slice(0, n);
      const part = { t: j.x.t, o: j.x.o, h: Math.max(...s0.map((z) => z.h), j.x.o), l: Math.min(...s0.map((z) => z.l), j.x.o), c: s0[s0.length - 1].c };
      if (j.p.dead) continue; j.p.series.update(pushBar(j.p, part)); }
    if (f < frames) await sleep(ms / frames); if (!timer) break; }
  for (const j of jobs) { if (j.p.dead) continue; const c = j.p.candles;   // the sub-bar animation never leaves wicks the real bar doesn't have (a 1s tick outside the 1m range used to stick, e.g. a huge first candle)
    if (j.snap) Object.assign(c[c.length - 1], j.snap); else if (c.length > j.n0) c.length = j.n0;
    j.p.series.update(pushBar(j.p, j.x)); } done = 1; return done; }
function demoMonth(sym, tf, ym) {
  if (tf === "15s") { const out = []; for (const b of demoMonth(sym, "1m", ym)) { const h = new Date(loc(b.t) * 1000).getUTCHours(), mi = new Date(loc(b.t) * 1000).getUTCMinutes(); if (!((h === 9 && mi >= 20) || h === 10 || h === 11)) continue;
      const pts = [b.o, b.o + (b.h - b.o) * 0.6, b.l + (b.c - b.l) * 0.4, b.c]; for (let k = 0; k < 4; k++) { const o = k ? pts[k - 1] : b.o, c = pts[k]; out.push({ t: b.t + 15 * k, o: rnd(o), h: rnd(Math.max(o, c, k === 1 ? b.h : -1e9)), l: rnd(Math.min(o, c, k === 2 ? b.l : 1e9)), c: rnd(c) }); } } return out; }
  const [y, m] = ym.split("-").map(Number); const t0 = Date.UTC(y, m - 1, 1) / 1000, t1 = Date.UTC(y, m, 1) / 1000, step = tf === "15s" ? 15 : 60;
  let seed = y * 100 + m + (tf === "15s" ? 7 : 0), p = sym === "NQ" ? 21000 + (m * 137) % 900 : 5900 + (m * 31) % 200; const rr = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = []; let drift = 0;
  for (let t = t0; t < t1; t += step) {
    const lt = loc(t), d = new Date(lt * 1000), dow = d.getUTCDay(), hr = d.getUTCHours();
    if (dow === 6 || (dow === 0 && hr < 18) || (dow === 5 && hr >= 17) || hr === 17) continue;
    if (tf === "15s" && !((hr === 9 && d.getUTCMinutes() >= 20) || hr === 10 || hr === 11)) continue;
    if (rr() < 0.003) drift = (rr() - 0.5) * 0.6;
    const vol = (hr >= 9 && hr < 12 ? 3.2 : 1.2) * (sym === "NQ" ? 1 : 0.3) * Math.sqrt(step / 60);
    const o = p, c = rnd(p + drift + (rr() - 0.5) * vol * 2), h = rnd(Math.max(o, c) + rr() * vol), l = rnd(Math.min(o, c) - rr() * vol);
    out.push({ t, o, h, l, c }); p = c;
  }
  return out;
}
const ymOf = (t) => new Date(t * 1000).toISOString().slice(0, 7);
function addM(ym, n) { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); }

/* ---------------- storage layer ---------------- */
const mem = { trades: [] };
const db = {
  async newSession(row) { if (DEMO) return { id: "s" + Date.now(), ...row }; const { data, error } = await sb.from("sessions").insert(row).select().single(); if (error) throw error; return data; },
  async openSession(id) { const { data, error } = await sb.from("sessions").select("*").eq("id", id).maybeSingle(); if (error) throw error; return data; },   // KING_RESUME
  async sessTrades(id) { const { data, error } = await sb.from("trades").select("*").eq("session_id", id).order("t_exit").limit(5000); if (error) throw error; return data || []; },
  saveCursor(id, ts) { if (!DEMO) sb.from("sessions").update({ cursor_ts: ts, updated_at: new Date().toISOString() }).eq("id", id).then(() => {}); },
  async addTrade(row) { if (DEMO) { const r = { id: "t" + Math.random().toString(36).slice(2), ...row }; mem.trades.push(r); return r; } const { data, error } = await sb.from("trades").insert(row).select().single(); if (error) throw error; return data; },
  async trades(sym) { if (DEMO) return mem.trades.filter((t) => !sym || t.symbol === sym); let q = sb.from("trades").select("*").order("t_exit").limit(5000); if (sym) q = q.eq("symbol", sym); const { data } = await q; return data || []; },
  async accounts() { if (DEMO) return (mem.accounts || (mem.accounts = [])).slice(); const { data } = await sb.from("accounts").select("*").eq("archived", false).order("created_at"); return data || []; },
  async newAccount(row) { if (DEMO) { const r = { id: "a" + Date.now(), created_at: new Date().toISOString(), ...row }; (mem.accounts = mem.accounts || []).push(r); return r; } const { data, error } = await sb.from("accounts").insert(row).select().single(); if (error) throw error; return data; },
  async updAccount(id, ch) { if (DEMO) { Object.assign(mem.accounts.find((a) => a.id === id), ch); return; } const { error } = await sb.from("accounts").update(ch).eq("id", id); if (error) throw error; },
  async allTrades() { if (DEMO) return mem.trades; const { data } = await sb.from("trades").select("*").order("t_exit").limit(10000); return data || []; },
  review(id, ch) { if (DEMO) { const t = mem.trades.find((x) => x.id === id); if (t) Object.assign(t, ch); return; } sb.from("trades").update(ch).eq("id", id).then(() => {}); },
  note(id, v) { if (DEMO) { const t = mem.trades.find((x) => x.id === id); if (t) t.notes = v; return; } sb.from("trades").update({ notes: v }).eq("id", id).then(() => {}); },
};
async function notion(action, extra = {}) {
  if (DEMO) throw new Error("off in the demo");
  const { data, error } = await sb.functions.invoke("notion", { body: { action, ...extra } });
  if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch (e) {} throw new Error(m); } return data;
}

/* ---------------- replay core: two bases (1m always, 15s when a pane needs it), one shared clock ---------------- */
const B = { "1m": { bars: [], i: -1 }, "15s": { bars: [], i: -1 } };
/* each chart can show its own symbol. Chart 1 is the symbol you trade (top bar); other charts can watch the other symbol (SMT) in lockstep */
const X = {};
const paneSym = (p) => { const i = typeof p === "number" ? p : p ? p.i : 0; return prefs.sync && prefs.sync.sym ? sym : (prefs.syms || [])[i] || sym; };
/* every chart is tradable: each symbol keeps its own position + orders. The chart you click becomes the active symbol (its data swaps into B);
   the others keep filling, stopping and targeting in the background via withSym() */
const CTX = {};
function swapTo(s) { if (!s || s === sym || !INST[s] || !X[s]) return false;
  CTX[sym] = { pos, orders, ST, SBC, draft }; X[sym] = { "1m": B["1m"], "15s": B["15s"] }; B["1m"] = X[s]["1m"]; B["15s"] = X[s]["15s"]; delete X[s];
  const c = CTX[s] || {}; delete CTX[s]; pos = c.pos || flat(); orders = c.orders || []; ST = c.ST || { key: null }; SBC = c.SBC || { key: null }; draft = c.draft || null; sym = s; inst = INST[s]; return true; }
function withSym(s, fn) { const prev = sym; if (s === prev) return fn(); if (!swapTo(s)) return undefined; try { return fn(); } finally { swapTo(prev); } }
const otherSyms = () => Object.keys(CTX);
const busyElsewhere = () => otherSyms().some((s) => CTX[s].pos.qty || CTX[s].orders.length);
const openPnlAll = () => { let v = openPnl(); for (const s of otherSyms()) v += withSym(s, openPnl) || 0; return v; };
const storeOf = (s) => (s === sym ? B : X[s] || B);
async function loadOthers() { for (const k of Object.keys(X)) delete X[k]; if (!months || !months.size) return;
  for (const s of [...new Set([...panes.map(paneSym), ...otherSyms().filter((k) => CTX[k].pos.qty || CTX[k].orders.length), ...(smtOn() ? [smtPartner(sym)] : [])])].filter((s) => s && s !== sym && INST[s])) { const st = (X[s] = { "1m": { bars: [], i: -1 }, "15s": { bars: [], i: -1 } });
    for (const tf of ["1m", "15s"]) { if (tf === "15s" && !need15) continue; st[tf].bars = (await Promise.all(tfMonths(tf).map((m) => loadMonth(INST[s].data, tf, m)))).flat().sort((a, b) => a.t - b.t); } }
  advOthers(); }
function advOthers() { const out = {}; for (const s of Object.keys(X)) { out[s] = { "1m": [], "15s": [] }; for (const tf of ["1m", "15s"]) { const b = X[s][tf]; while (b.bars[b.i + 1] && b.bars[b.i + 1].t <= cursorT) { b.i++; out[s][tf].push(b.bars[b.i]); } while (b.i >= 0 && b.bars[b.i].t > cursorT) b.i--; } } return out; }
const tfMonths = (tf) => { const a = [...months].sort(); return tf === "15s" ? a.slice(-3) : a; };   // KING_6MO: 15s only needs the months near the cursor
let need15 = false, lock15 = false, cursorT = 0, sym = "NQ", inst = INST.NQ, timer = null, months = new Set(), sess = null;
const paneSec = (i) => SEC[prefs.tfs[i] || "5m"];
function lastBar() { const a = B["1m"].bars[B["1m"].i], b = need15 ? B["15s"].bars[B["15s"].i] : null; if (!a) return b; if (!b) return a; return b.t >= a.t ? b : a; }
const last = () => (lastBar() ? lastBar().c : null);
const nowT = () => cursorT;
async function loadReplay() { const my = (loadReplay.n = (loadReplay.n || 0) + 1), stale = () => my !== loadReplay.n;   // KING_RESUME: two loads at once (a double click) used to make two sessions; only the newest one goes on
  const sel = loadReplay.sel || null; loadReplay.sel = null; let back = loadReplay.back || null; loadReplay.back = null; if (back && back.sess !== sess && back.live) back = null; if (!back) openSave();
  try { execs.length = 0; } catch (e) {} if (duel && duel.fin) { duel = null; try { livePill(); } catch (e) {} }   // KING_DUEL: a finished 1v1 clears when you load anything else
  pause(); if (pos.qty || orders.length || busyElsewhere()) return toast("Close positions and cancel orders first (on every chart)");
  for (const k of Object.keys(CTX)) delete CTX[k];
  // KING_SYMDEF (King, Dec 1: a random week started the left chart on ES and the right on MNQ): every chart keeps ITS saved symbol (default MNQ left,
  // MES right, saved between sessions). Only picking a symbol yourself changes it; dates loaded from friends, Reese or challenges no longer swap them.
  prefs.syms = prefs.syms || []; if (!prefs.syms[0]) prefs.syms[0] = "MNQ"; if (!prefs.syms[1]) prefs.syms[1] = "MES";
  if (!(prefs.sync && prefs.sync.sym)) { if (loadReplay.pick) prefs.syms[active] = $("sym").value; panes.forEach((p) => { if (!prefs.syms[p.i]) prefs.syms[p.i] = p.i % 2 ? "MES" : "MNQ"; }); $("sym").value = prefs.syms[active] || "MNQ"; }
  loadReplay.pick = false; sym = $("sym").value; inst = INST[sym]; need15 = lock15 || panes.some((p) => paneSec(p.i) < 60);
  if (back && !back.day) $("start").value = fmt(loc(back.t)).replace(" ", "T");
  const s = $("start").value; if (!s) return toast("Pick a start date and time"); if (!DEMO && !blind) { prefs.lastStart = s; prefs.lastSym = $("sym").value; savePrefs(); } const t0 = nyToUtc(s), ym = ymOf(t0);
  olderEnd = false; toast("Loading " + sym + "…"); months = new Set([-6, -5, -4, -3, -2, -1, 0, 1].map((k) => addM(ym, k)));   // KING_6MO: 6 months of history behind the start
  for (const tf of ["1m", "15s"]) { B[tf].bars = []; B[tf].i = -1; if (tf === "15s" && !need15) continue; const got = (await Promise.all(tfMonths(tf).map((m) => loadMonth(inst.data, tf, m)))).flat().sort((a, b) => a.t - b.t); if (stale()) return; B[tf].bars = got; }
  if (!B["1m"].bars.length) return toast("No data for that month");
  if (need15 && !B["15s"].bars.length) toast("No 15s data around that date (15s covers NY mornings). 15s and 30s panes will be empty.");
  loadReplay.mid = true; cursorT = back ? back.t : t0 - 1; if (back) openPos(back.ctx); for (const tf of ["1m", "15s"]) { const bs = B[tf].bars; let k = -1; for (let j = 0; j < bs.length && bs[j].t <= cursorT; j++) k = j; B[tf].i = k; }
  await loadOthers();
  await acctStart(); if (stale()) return;
  if (back) { sess = back.sess; startBal = +sess.account_start; loadReplay.fromDate = false; } else
  try { const made = await db.newSession({ name: sel ? sel.name : sym + " " + fmt(loc(t0)), symbol: sym, start_ts: t0, cursor_ts: t0, tf: prefs.tfs[0], account_start: startBal, risk_pct: prefs.riskp, rules: { dll: prefs.dll, mdd: prefs.mdd, ptg: prefs.ptg, src: loadReplay.fromDate ? "date" : "view", days: sel ? sel.days : [sessDay(t0)], ...(sel ? { title: sel.name } : {}) }, ...(acct ? { account_id: acct.id } : {}) }); if (stale()) return; sess = made; sess._blind = !!blind; loadReplay.fromDate = false; prefs.ended = false; if (sel && prefs.pl) prefs.pl.sid = sess.id; else if (!openQuiet && prefs.pl) { prefs.pl = null; plUI(); } }   // KING_REALSESS2 (King, Dec 2): only a session started by picking a date counts as a session for friends
  catch (e) { return toast("Could not start a session: " + e.message); }
  hist = back ? back.hist : []; execFill(); if (!back || back.day) alerts = []; lock = back ? openLock() : null; openClaim(sess.id, back); loadReplay.mid = false; rebuildAll(); drawAlerts(); if (back) drawOrders(); dpLabel();
  { const ev = (prefs.notif || {}).news === false ? [] : econOn(new Date(loc(t0) * 1000).toISOString().slice(0, 10)); if (ev.length) setTimeout(() => toast("📅 News today: " + ev.map((e) => `${e.name} ${e.hm} ET`).join(", ")), 900); } panes.forEach((p) => p.chart.timeScale().scrollToRealTime()); toast(""); prefs.sym = sym; openSave(true); savePrefs();
  try { if (!builtOnce) buildFx(true); builtOnce = true; } catch (e) {}   // KING_STARTFX + KING_FXONCE (Nov 14): the cursor build only plays when the site loads, never on replay-from-candle, take/fade, setups or date picks
  panes.forEach((p) => { try { autoOn(p); if (loadReplay.center) { const r = p.chart.timeScale().getVisibleLogicalRange(); if (r) p.chart.timeScale().scrollToPosition((r.to - r.from) / 2, false); } } catch (e) {} }); loadReplay.center = false;   // KING_SNAP
}
/* KING_RESUME (King, Dec 28: "my balance shows Breakeven with no trades recorded after refreshing the page"): every refresh used to start a new, empty session on
   the same date. Now the session you're in is remembered (its id, the replay minute, open positions and waiting orders) and picked up again: same balance,
   RP&L, UP&L, trades and daily-loss lock. Kept per tab, then per browser, then in the account's settings (session + minute only). A new date still starts clean. */
const openKey = () => "kz-open:" + (user ? user.id : "");
let openRel = null, openQuiet = false;
function openSnap() { const ctx = {}; ctx[sym] = { pos, orders }; for (const s of otherSyms()) ctx[s] = { pos: CTX[s].pos, orders: CTX[s].orders };
  return { id: sess.id, t: cursorT, at: Date.now(), ctx, unsaved: hist.filter((r) => !r.id) }; }
function openSave(cloud) { try { if (DEMO || !user || !sess || !sess.id || !cursorT || loadReplay.mid /* never the old session with the new date's minute */ || (sess._blind && blind)) return; const o = openSnap(), j = JSON.stringify(o); sessionStorage.setItem(openKey(), j);
    if (openQuiet && !hist.length && !pos.qty) return; localStorage.setItem(openKey(), j); if (cloud) prefs.open = { id: o.id, t: o.t, at: o.at }; } catch (e) {} }
function openClear() { try { sessionStorage.removeItem(openKey()); localStorage.removeItem(openKey()); } catch (e) {} prefs.open = null; if (openRel) { openRel(); openRel = null; } }
function openLockTry(id) { return new Promise((res) => { if (!navigator.locks) return res(() => {}); navigator.locks.request("kz-sess:" + id, { ifAvailable: true }, (l) => { if (!l) { res(null); return; } return new Promise((rel) => res(rel)); }).catch(() => res(() => {})); }); }   // one tab at a time per session, so a second tab can't close the same position twice
function openClaim(id, back) { if (back && back.live) return; if (openRel) { openRel(); openRel = null; } if (back) { openRel = back.rel; return; } if (DEMO) return; openLockTry(id).then((r) => { if (!r) return; if (sess && sess.id === id && !openRel) openRel = r; else r(); }); }
async function openFind() { if (DEMO || !user) return null; const L = []; for (const S of [() => sessionStorage, () => localStorage]) try { const o = JSON.parse(S().getItem(openKey()) || "null"); if (o && o.id && o.t) L.push(o); } catch (e) {}
  let o = L[0]; if (L[1] && (!o || (L[1].id === o.id && L[1].at > o.at))) o = L[1]; const c = prefs.open; if (c && c.id && c.t && (!o || (!sessionStorage.getItem(openKey()) && c.at > o.at + 60000))) o = c; if (!o) return null;   // another device went further: its session, without open positions
  let rel = await openLockTry(o.id); if (!rel) { await new Promise((r) => setTimeout(r, 500)); rel = await openLockTry(o.id); } if (!rel) { openQuiet = true; return null; }
  const S = await db.openSession(o.id); if (!S || (S.account_id || null) !== (acct ? acct.id : null)) { rel(); return null; }
  const H = await db.sessTrades(o.id), same = (a, b) => a.symbol === b.symbol && +a.t_entry === +b.t_entry && +a.t_exit === +b.t_exit && +a.qty === +b.qty && +a.dir === +b.dir && Math.abs(a.pnl - b.pnl) < 0.01;
  for (const r of o.unsaved || []) if (!H.some((h) => same(h, r))) { H.push(r); db.addTrade(r).then((d) => { Object.assign(r, d); openSave(); }).catch((e) => toast("Trade not saved: " + e.message)); }   // a trade the refresh cut off is saved now, never twice
  return { sess: S, hist: H.sort((a, b) => a.t_exit - b.t_exit), t: o.t, ctx: o.ctx || {}, rel }; }
function openPos(ctx) { let top = 0; for (const [s, c] of Object.entries(ctx || {})) { if (!INST[s] || !c || !c.pos) continue; const P = { ...flat(), ...c.pos }, O = c.orders || []; O.forEach((o) => (top = Math.max(top, +o.id || 0)));
    if (s === sym) { pos = P; orders = O; } else if (P.qty || O.length) CTX[s] = { pos: P, orders: O, ST: { key: null }, SBC: { key: null }, draft: null }; } oid = Math.max(oid, top + 1); }
function openLock() { if (features.prop_rules === false) return null; const [run, pk0] = runPeak(), pk = Math.max(pk0, acctPeak || 0), d = dayRpl();
  if (prefs.ptg && d >= prefs.ptg) guard.ptgDay = sessDay(nowT()); if (prefs.mdd && pk - run >= prefs.mdd) return { why: "Account blown", until: Infinity };
  return prefs.dll && d <= -prefs.dll ? { why: "DLL hit: no more trades this replay day", until: endOfTradingDay(nowT()) } : null; }
async function openReplay() { let b = null; try { b = await openFind(); } catch (e) { return toast("Couldn't reach your saved session. Refresh to try again; nothing was lost."); } if (!b && prefs.ended && !openQuiet) { $("start").value = ""; await acctStart(); await kShowLatest(); return dpLabel(); }   // KING_ONESESSION: an ended session stays ended after a refresh
  loadReplay.back = b; return loadReplay(); }
addEventListener("pagehide", () => openSave()); setInterval(() => openSave(), 5000);
async function ensure15() {   // a pane switched to 15s/30s mid-session: load 15s data without resetting the session
  need15 = true; if (B["15s"].bars.length || !B["1m"].bars.length) return;
  toast("Loading 15s data…"); B["15s"].bars = (await Promise.all([...months].sort().map((m) => loadMonth(inst.data, "15s", m)))).flat().sort((a, b) => a.t - b.t);
  let k = -1; for (let j = 0; j < B["15s"].bars.length && B["15s"].bars[j].t <= cursorT; j++) k = j; B["15s"].i = k;
  for (const s of Object.keys(X)) { const f = X[s]["15s"]; if (!f.bars.length) { f.bars = (await Promise.all([...months].sort().map((m) => loadMonth(INST[s].data, "15s", m)))).flat().sort((a, b) => a.t - b.t); f.i = -1; } } advOthers();
  if (!B["15s"].bars.length) toast("No 15s data around this date (full days for the last year; older dates have NY mornings only)"); else toast("");
}
async function ensureAhead() {
  const b = B["1m"]; if (b.bars.length - b.i > 3000) return; const nx = addM([...months].sort().pop(), 1);
  if (months.has(nx) || nx > new Date().toISOString().slice(0, 7)) return; months.add(nx);
  for (const s of Object.keys(X)) for (const tf of ["1m", "15s"]) { if (tf === "15s" && !need15) continue; const more = await loadMonth(INST[s].data, tf, nx), xb = X[s][tf].bars, xl = xb.length ? xb[xb.length - 1].t : 0; for (const x of more) if (x.t > xl) xb.push(x); }
  for (const tf of ["1m", "15s"]) { if (tf === "15s" && !need15) continue; const more = await loadMonth(inst.data, tf, nx), lt = B[tf].bars.length ? B[tf].bars[B[tf].bars.length - 1].t : 0; for (const x of more) if (x.t > lt) B[tf].bars.push(x); }
}
async function stepFwd(ui = true, anim = 0) {
  if (!B["1m"].bars.length) return;
  const nxt = ["1m", "15s"].filter((tf) => tf === "1m" || need15).map((tf) => B[tf].bars[B[tf].i + 1]).filter(Boolean).map((b) => b.t);
  if (!nxt.length) { await ensureAhead(); if (!B["1m"].bars[B["1m"].i + 1]) { pause(); toast("End of data"); return false; } return stepFwd(ui); }
  const prevT = cursorT; cursorT = Math.min(...nxt); if (reese.length && prevT) reeseCheck(loc(prevT), loc(cursorT));
  const fresh = { "1m": [], "15s": [] };
  for (const tf of ["1m", "15s"]) { const b = B[tf]; while (b.bars[b.i + 1] && b.bars[b.i + 1].t <= cursorT) { b.i++; fresh[tf].push(b.bars[b.i]); } }
  const fx = advOthers();
  // fix 16: with 15s data on, 1m+ charts are built from the 15s bars inside the current minute, so no chart ever shows the rest of a minute that hasn't happened yet
  const jobs = [];
  if (ui) panes.forEach((p) => { const ps = paneSym(p), F = ps === sym ? fresh : fx[ps] || { "1m": [], "15s": [] }, S = storeOf(ps);
    const src = paneSec(p.i) < 60 ? F["15s"] : need15 ? [...F["1m"].filter((x) => !hasFine(x.t, S)), ...F["15s"]].sort((u, v) => u.t - v.t) : F["1m"];
    if (anim && src.length && prefs.live1s !== false && !p.dead) {   // KING_1S: the newest candle forms second by second while the replay plays
      const x = src[src.length - 1], dx = paneSec(p.i) < 60 || (need15 && hasFine(x.t, S)) ? 15 : 60, ds = (INST[ps] || inst).data;
      for (const y of src.slice(0, -1)) p.series.update(pushBar(p, y));
      let sb = subs1s(ds, x.t, x.t + dx); const day = new Date((x.t + 86400) * 1000).toISOString().slice(0, 10); load1s(ds, day);   // prefetch tomorrow
      if (!sb || !sb.length) sb = fakeSubs(x, dx === 60 ? 12 : 4); jobs.push({ p, x, subs: sb }); }
    else for (const x of src) p.series.update(pushBar(p, x));
    if (src.length) indTick(p); });
  if (jobs.length) { if (ui) { refresh(); } await animBars(jobs, anim); jobs.forEach((j) => indTick(j.p)); }
  for (const x of fresh["15s"]) engineBar(x);                                   // fills use the finest bars available
  for (const x of fresh["1m"]) if (!(need15 && hasFine(x.t))) engineBar(x);
  for (const s of otherSyms()) { const c = CTX[s]; if (!c || !(c.pos.qty || c.orders.length) || !fx[s]) continue; withSym(s, () => { for (const x of fx[s]["15s"]) engineBar(x); for (const x of fx[s]["1m"]) if (!(need15 && hasFine(x.t))) engineBar(x); }); }
  checkAlerts(); try { fxTick(); } catch (e) {}
  if (B["1m"].i % 500 === 0) await ensureAhead(); if (B["1m"].i % 60 === 0 && sess) db.saveCursor(sess.id, cursorT);
  if (!ui) return fresh["1m"];
  if (fresh["1m"].some((x) => ["00:00", "09:30", "10:00", "18:00"].includes(lhm(loc(x.t))))) drawOpens();
  if (extT.length) panes.forEach(extMarkers); refresh(); repaintAll(); return fresh["1m"];
}
// Skip ahead to the next NY open (09:30) or Asia open (20:00), New York time. Orders and stops still fill on the way.
async function skipTo(hm, name) {
  pause(); if (!B["1m"].bars.length) return toast("Load a chart first"); toast("Skipping to the " + name + "…");
  // KING_SKIPFIX (King, Nov 28: "NY open skip doesn't work correctly"): with 15 s data each step is 15 s, so the old 6000-step cap gave up after ~25 h
  // (weekends, holidays). Now it runs until the first candle at or after that time on a later stretch, up to 10 days ahead, and yields to the screen now and then.
  const t0 = loc(nowT()); let past = false, why = "";
  for (let n = 0; n < 400000; n++) { const got = await stepFwd(false); if (got === false || got === undefined) { why = "end"; break; } const lt = loc(nowT()); if (lt - t0 > 10 * 86400) break;
    if (lhm(lt) !== hm) past = true; if (n > 0 && (got.some((x) => lhm(loc(x.t)) === hm) || (past && lhm(lt) >= hm && lhm(lt) < hm.replace(/:(\d\d)$/, (m0, mm) => ":" + String(Math.min(59, +mm + 5)).padStart(2, "0"))))) break;
    if (n % 2000 === 1999) await new Promise((r) => setTimeout(r, 0)); }
  rebuildAll(); panes.forEach((p) => p.chart.timeScale().scrollToRealTime());
  const lt = loc(nowT()); toast(why === "end" ? "No more chart data after " + fmt(lt).slice(0, 16) + " NY" : lhm(lt) === hm ? name + " · " + longDate(new Date(lt * 1000).toISOString().slice(0, 10)) : "Stopped at " + fmt(lt).slice(0, 16) + " NY (no " + name + " in the next 10 days of data)");
}
function hasFine(t, S = B) { const b = S["15s"].bars; let lo = 0, hi = b.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (b[m].t < t) lo = m + 1; else if (b[m].t >= t + 60) hi = m - 1; else return true; } return false; }
function stepBack() {
  if (pos.qty || orders.length) return toast("Close positions and cancel orders before stepping back");
  const b = B["1m"]; if (b.i <= 0) return; b.i--; cursorT = b.bars[b.i].t; const f = B["15s"]; while (f.i >= 0 && f.bars[f.i].t > cursorT) f.i--; advOthers(); rebuildAll();
}
function play() { if (timer) return pause(); $("play").textContent = "⏸";
  const tick = async () => { const mult = +$("speed").value || 1, sp = Math.max(40, Math.round((stepSec() * 1000) / mult)) /* KING_SPEED2: real-time multiples, 1x = 60 s per 1m candle, 30x = 2 s, 60x = 1 s, 120x = 0.5 s; same on every timeframe */, an = prefs.live1s !== false && sp >= 150 ? Math.round(sp * 0.85) : 0;   // KING_1S: most of each step is spent forming the candle
    const t0 = performance.now(); await stepUnit(true, an); followLive(); if (timer) timer = setTimeout(tick, Math.max(0, sp - (performance.now() - t0))); };   // KING_PERF4: wait only what's left of this step
  timer = setTimeout(tick, 0); }
function pause() { clearTimeout(timer); timer = null; $("play").textContent = "▶"; }

/* ---------------- panes (1-8 charts) ---------------- */
let panes = [], active = 0;
function pushBar(p, b) {
  const k = bucket(loc(b.t), p.sec), lc = p.candles[p.candles.length - 1];
  if (lc && lc.time === k) { lc.high = Math.max(lc.high, b.h); lc.low = Math.min(lc.low, b.l); lc.close = b.c; return lc; }
  const c = { time: k, open: b.o, high: b.h, low: b.l, close: b.c }; if (lc && prefs.cs && prefs.cs.prevClr) { const u = c.close >= lc.close; c.color = u ? prefs.up : prefs.dn; c.wickColor = c.color; c.borderColor = c.color; } p.candles.push(c); return c;
}
function makePane(i) {
  const el = document.createElement("div"); el.className = "pane"; el.innerHTML = `<div class="wmark"></div><div class="legend"><span class="lname"></span><i></i><span class="ohlc"></span><span class="ivals"></span></div><div class="chart"></div><canvas class="overlay"></canvas>`;
  $("charts").appendChild(el);
  const chart = LightweightCharts.createChart(el.querySelector(".chart"), { layout: { background: { type: "solid", color: "transparent" }, textColor: "#7f8a9c", fontSize: 11, fontFamily: "Geist, -apple-system, Segoe UI, sans-serif" },
    localization: { timeFormatter: hoverDate },
    grid: gridOpts(), rightPriceScale: { borderColor: "rgba(255,255,255,.06)" },
    timeScale: { borderColor: "rgba(255,255,255,.06)", timeVisible: true, secondsVisible: true, rightOffset: 12 }, crosshair: { mode: 0, vertLine: { color: "rgba(255,255,255,.25)", labelBackgroundColor: "#1d2430" }, horzLine: { color: "rgba(255,255,255,.25)", labelBackgroundColor: "#1d2430" } }, autoSize: true });
  const series = chart.addCandlestickSeries({ upColor: prefs.up, downColor: prefs.dn, borderVisible: false, wickUpColor: prefs.up, wickDownColor: prefs.dn, priceFormat: { type: "price", precision: 2, minMove: TICK } });
  const p = { i, el, chart, series, sec: paneSec(i), candles: [], lines: [], opens: [], cv: el.querySelector("canvas.overlay") };
  // KING_FITBR (night Nov 22): with auto scale on, keep your TP and SL on screen (they used to sit above/below the chart after a drag).
  // Skipped while you're dragging them (the scale would chase your mouse) and when a level is more than 2 screens away (candles would squash flat).
  series.applyOptions({ autoscaleInfoProvider: (o) => { const r = o(); try { if (r && r.priceRange && prefs.fitBr !== false && pos.qty && paneSym(p) === sym && !(typeof POSTAG !== "undefined" && POSTAG.drag)) {
    const R = r.priceRange, h = Math.max(R.maxValue - R.minValue, TICK * 8); for (const v of [pos.tp, pos.sl]) { if (v == null || v > R.maxValue + 2 * h || v < R.minValue - 2 * h) continue; R.minValue = Math.min(R.minValue, v - TICK * 4); R.maxValue = Math.max(R.maxValue, v + TICK * 4); } } } catch (e) {} return r; } });
  p.mode = 0; p.auto = true;
  el.addEventListener("pointerdown", () => setActive(i), true);
  chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { syncTime(p); paint(p); moreHistory(p, r); clearTimeout(p.hrT); p.hrT = setTimeout(() => htfRoom(p), 120); }); new ResizeObserver(() => paint(p)).observe(el);
  chart.subscribeCrosshairMove((pr) => { syncCross(p, pr); if (pr.point) p.hover = { point: pr.point }; const d = pr.seriesData && pr.seriesData.get(series);
    el.querySelector(".ohlc").innerHTML = d ? `O <b>${px2(d.open)}</b> H <b>${px2(d.high)}</b> L <b>${px2(d.low)}</b> C <b class="${d.close >= d.open ? "pos-up" : "pos-dn"}">${px2(d.close)}</b>` : ""; });
  initPointer(p); setTimeout(() => { try { csApply(p); } catch (e) {} }, 0);
  return p;
}
function setActive(i) { active = i; const ps = paneSym(i); if (ps !== sym && X[ps] && swapTo(ps)) { $("sym").value = sym; drawOrders(); try { refresh(); } catch (e) {} panes.forEach(label); } panes.forEach((p) => p.el.classList.toggle("active", p.i === i && panes.length > 1)); tfUI(); scaleUI(); }
function label(p) { const tf = prefs.tfs[p.i] || "5m", s = paneSym(p); p.el.querySelector(".lname").textContent = `${s} · ${tf} · CME`; p.el.classList.toggle("tradesym", s === sym && panes.length > 1 && new Set(panes.map(paneSym)).size > 1); wmSet(p, true); }
function tfUI() { const cur = prefs.tfs[active]; $("tfbar").innerHTML = TFS.filter(([n]) => features.sec15 !== false || !n.endsWith("s")).map(([n]) => `<button class="tf ${n === cur ? "on" : ""}" data-tf="${n}" title="${n === "1D" ? "Daily" : n} · type ${tfCode(n)}">${n === "1D" ? "D" : n}</button>`).join(""); }
/* KING_TFKEYS (fix 6): Tradesea/TradingView-style interval typing. Type 5 → 5m, 15 → 15m, 1h / 60 → 1h, 4h / 240 → 4h, 15s, D. Hints sit under each timeframe. */
function tfCode(n) { return n === "1D" ? "D" : n.endsWith("s") ? n.toUpperCase() : n.endsWith("h") ? n.toUpperCase() : n.replace("m", ""); }
let tfBuf = "", tfBufT = 0;
function tfParse(b) { b = b.toLowerCase(); if (b === "d") return "1D"; const m = b.match(/^(\d{1,3})([smhd]?)$/); if (!m) return null; const n = +m[1], u = m[2] || "m";
  const sec = u === "s" ? n : u === "m" ? n * 60 : u === "h" ? n * 3600 : n * 86400, hit = TFS.find(([, v]) => v === sec); if (hit) return hit[0];
  // KING_TFROUND (King, Nov 20): a timeframe we don't have rounds to the nearest one we do (7 → 5m, 10 → 15m, 2h → 1h, 45 → 30m)
  const ok = TFS.filter(([nm]) => features.sec15 !== false || !nm.endsWith("s")); let best = ok[0];
  for (const t of ok) if (Math.abs(Math.log(t[1] / sec)) < Math.abs(Math.log(best[1] / sec))) best = t; return best ? best[0] : null; }
function tfPop(txt) { let el = $("tfpop"); if (!el) { el = document.createElement("div"); el.id = "tfpop"; el.setAttribute("aria-live", "polite"); document.body.appendChild(el); } el.textContent = txt; el.classList.toggle("hidden", !txt); }
function tfApply() { clearTimeout(tfBufT); const b = tfBuf; tfBuf = ""; tfPop(""); if (!b) return; const tf = tfParse(b); if (tf && tfCode(tf).toLowerCase() !== b.toLowerCase() && !(b === "d")) try { toast(`${b.toUpperCase()} → ${tf === "1D" ? "D" : tf}`); } catch (e) {}
  if (!tf || (tf.endsWith("s") && features.sec15 === false)) return toast(`No ${b} chart. Try 15S, 1, 5, 15, 1H, 4H or D`); setPaneTf(active, tf); }
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName) || e.target.isContentEditable || $("v-trade").classList.contains("hidden") || !$("dlg").classList.contains("hidden")) return;
  const k = e.key, stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (!tfBuf) { if (/^[1-9]$/.test(k)) { stop(); tfBuf = k; } else if ((k === "d" || k === "D") && !Object.values(prefs.keys || {}).includes("d")) { stop(); tfBuf = "d"; return tfApply(); } else return; }
  else if (/^[0-9]$/.test(k) && /^\d{1,2}$/.test(tfBuf)) { stop(); tfBuf += k; }
  else if (/^[smhdSMHD]$/.test(k)) { stop(); tfBuf += k.toLowerCase(); return tfApply(); }
  else if (k === "Enter") { stop(); return tfApply(); }
  else if (k === "Backspace") { stop(); tfBuf = tfBuf.slice(0, -1); if (!tfBuf) return tfPop(""); }
  else if (k === "Escape") { stop(); tfBuf = ""; clearTimeout(tfBufT); return tfPop(""); }
  else { tfBuf = ""; tfPop(""); return; }
  tfPop(tfBuf.toUpperCase()); clearTimeout(tfBufT); tfBufT = setTimeout(tfApply, 1200); }, true);
// KING_TFCENTER (Josh, Nov 13): changing interval keeps your place. The moment in the middle of the chart stays in the
// middle (same width in bars), like TradingView. If you were parked at the live edge you stay there. Settings toggle: keepC.
function tfAnchor(p) { try { const n = p.candles.length, r = p.chart.timeScale().getVisibleLogicalRange(); if (!n || !r) return null; const w = r.to - r.from;
  // KING_TFRIGHT (King, Dec 1: going down a timeframe landed way before the current price): keep the RIGHT-MOST candle on screen, not the centre one
  const k = Math.max(0, Math.min(n - 1, Math.floor(r.to - 0.5))); if (k >= n - 1) return { live: true, w: Math.max(60, Math.min(160, w)), off: Math.max(3, r.to - (n - 1)) }; return { t: p.candles[k].time + p.sec / 2, w, right: true }; } catch (e) { return null; } }   // KING_TFCENTER (Nov 14): always keep the centre candle's time, even at the live edge
function tfRestore(p, a) { if (!a || p.dead || !p.candles.length) return; try { const ts = p.chart.timeScale(), n = p.candles.length;
  if (a.live) { const to = n - 1 + Math.max(0, a.off); ts.setVisibleLogicalRange({ from: to - a.w, to }); return; }
  let lo = 0, hi = n - 1, k = 0; while (lo <= hi) { const m = (lo + hi) >> 1; if (p.candles[m].time <= a.t) { k = m; lo = m + 1; } else hi = m - 1; }   // the new candle covering that time
  const w = Math.max(60, Math.min(160, a.w)); if (a.right) ts.setVisibleLogicalRange({ from: k + 3 - w, to: k + 3 }); else ts.setVisibleLogicalRange({ from: k - w / 2, to: k + w / 2 }); autoOn(p); } catch (e) {} }   // KING_TFCENTER: clean candle width + fresh vertical fit
async function setPaneTf(i, tf, noSync) { const p = panes[i]; if (!p) return; const keep = csG().keepC !== false;
  const qs = [p].concat(!noSync && prefs.sync && prefs.sync.int ? panes.filter((q) => q.i !== i) : []), anc = new Map(qs.map((q) => [q, keep ? tfAnchor(q) : null]));
  for (const q of qs) { prefs.tfs[q.i] = tf; label(q); } savePrefs(); tfUI();
  if (lock15 || panes.some((q) => paneSec(q.i) < 60)) await ensure15(); else need15 = false;
  for (const q of qs) if (!q.dead) rebuildPane(q); drawOrders(); drawOpens(); csApply(p);
  // re-centre after the bars are built (not on a timer); other charts first so the active one's time sync wins
  const put = () => { for (const q of qs.slice(1).concat(p)) tfRestore(q, anc.get(q)); }; put(); requestAnimationFrame(put); }
// KING_KEEPSCALE (King, Dec 1): once you drag a chart's price axis, that chart stops auto-fitting to the candles until the site reloads,
// through timeframe changes, new dates and rebuilds. Reset chart or the auto button turn auto-fit back on.
const kManual = new Set();
function autoOn(p) { if (!p || kManual.has(p.i)) return; try { p.chart.priceScale("right").applyOptions({ autoScale: true }); } catch (e) {} }
const livAuto = (p) => { try { return p.chart.priceScale("right").options().autoScale !== false; } catch (e) { return p.auto !== false; } };   // a manual drag on the price axis turns auto-fit off; respect it
function scaleUI() { const p = panes[active]; if (!p) return; p.auto = livAuto(p); $("sc-pct").classList.toggle("on", p.mode === 2); $("sc-log").classList.toggle("on", p.mode === 1); $("sc-auto").classList.toggle("on", p.auto); }
function setScale(k) { const p = panes[active]; if (!p) return; p.auto = livAuto(p); if (k === "auto") { p.auto = !p.auto; if (p.auto) kManual.delete(p.i); else kManual.add(p.i); } else { const m = k === "pct" ? 2 : 1; p.mode = p.mode === m ? 0 : m; } p.chart.priceScale("right").applyOptions({ mode: p.mode, autoScale: p.auto }); scaleUI(); paint(p); }
function showRange(days) { const S = prefs.sync || {}; for (const p of (S.range !== false ? panes : [panes[active]])) { if (!p || !p.candles.length) continue; const to = p.candles[p.candles.length - 1].time, from = Math.max(p.candles[0].time, to - days * 86400); p.chart.timeScale().setVisibleRange({ from, to: to + p.sec * 6 }); } }
// KING_WMUNDER: the chart canvas is see-through now (its color is on the pane), so pictures of the chart get the color painted in first
function kShot(p) { const sc = p.chart.takeScreenshot(), c = document.createElement("canvas"); c.width = sc.width; c.height = sc.height; const g = c.getContext("2d");
  try { const b = getComputedStyle(p.el).backgroundImage; if (b && b !== "none") { const m = b.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}/gi) || []; const gr = g.createLinearGradient(0, 0, 0, c.height); gr.addColorStop(0, m[0] || "#000"); gr.addColorStop(1, m[1] || m[0] || "#000"); g.fillStyle = gr; } else g.fillStyle = getComputedStyle(p.el).backgroundColor || kChartBg(); g.fillRect(0, 0, c.width, c.height); } catch (e) {}
  g.drawImage(sc, 0, 0); return c; }
function saveShot() { const p = panes[active]; if (!p) return; const c = kShot(p), g = c.getContext("2d"); try { g.drawImage(p.cv, 0, 0, c.width, c.height); } catch (e) {}
  const a = document.createElement("a"); a.download = `rewind-${sym}-${prefs.tfs[active]}-${nowT() ? fmt(loc(nowT())).replace(/[: ]/g, "-") : "chart"}.png`; a.href = c.toDataURL("image/png"); a.click(); }
/* KING_INDMENU (King, Nov 24): the indicator menu organised by what you're looking for, each indicator's settings behind its gear,
   the classic studies (EMA/SMA/BB/RSI/ATR) folded away, and new ICT tools (manipulation, double SMT, AMD, opening range, NDOG/NWOG). */
function chkDlg(title, note, rows, onSave) { dlg(`<h3>${title}</h3>${note ? `<p class="small muted">${note}</p>` : ""}<div class="chips ckdlg">${rows.map(([k, n, on]) => `<label class="ck"><input type="checkbox" data-k="${k}" ${on ? "checked" : ""}> ${n}</label>`).join("")}</div>`,
  () => { const v = {}; document.querySelectorAll(".ckdlg input").forEach((i) => (v[i.dataset.k] = i.checked)); onSave(v); savePrefs(); repaintAll(); }); }
const IND_TFS = ["5m", "15m", "1h", "4h", "1D"];
function indMenu(re) { if (re !== true && ctxJust === "ind") { ctxJust = null; return; }   /* fix 14: second click closes it */ const r = $("indbtn").getBoundingClientRect(), I = prefs.ind, ck = (v) => (v ? "✓ " : "\u2003 "), flip = (k) => () => { I[k] = !I[k]; savePrefs(); repaintAll(); };
  const tfDlg = (key, title, note, extra) => chkDlg(title, note, IND_TFS.map((tf) => [tf, tf, (I[key] || []).includes(tf)]).concat(extra || []), (v) => { I[key] = IND_TFS.filter((tf) => v[tf]); if (extra) extra.forEach(([k]) => (I[k] = v[k])); });
  const C = indCfg();
  menu([{ h: "Levels" },
  { t: ck(prefs.opens) + "Key opens", f: () => { prefs.opens = !prefs.opens; savePrefs(); fillSettings(); drawOpens(); repaintAll(); }, g: () => chkDlg("Key opens", "Each line starts at its own candle and only shows once that candle prints.", [["18:00", "18:00 (session open)", (I.openSet || {})["18:00"] !== false], ["00:00", "Midnight", (I.openSet || {})["00:00"] !== false], ["08:30", "8:30", !!(I.openSet || {})["08:30"]], ["09:30", "9:30", (I.openSet || {})["09:30"] !== false], ["10:00", "10:00", (I.openSet || {})["10:00"] !== false]], (v) => { I.openSet = v; }) },
  { t: ck(I.pd) + "Previous day high / low", f: flip("pd") },
  { t: ck(I.pw) + "Week + previous week high / low", f: flip("pw") },
  { t: ck(I.sess) + "Session highs / lows (Asia, London, NY AM)", f: flip("sess") },
  { t: ck(I.eq) + "Equal highs / lows", f: flip("eq"), g: () => chkDlg("Equal highs / lows", "Swing highs or lows whose wicks match exactly or within the ticks you allow, and haven't been run yet.", [["t0", "Exact only (0 ticks)", I.eqTol === 0], ["t1", "Within 1 tick", I.eqTol === 1], ["t2", "Within 2 ticks", I.eqTol == null || I.eqTol === 2]], (v) => { I.eqTol = v.t0 ? 0 : v.t1 ? 1 : 2; }) },
  { t: ck(I.orng) + "Opening range (9:30 to 10:00 high / low)", f: flip("orng") },
  { t: ck(I.gapo) + "New day / week opening gaps (NDOG, NWOG)", f: flip("gapo") },
  { h: "Sessions" },
  { t: ck(prefs.sess) + "Shade the New York session", f: () => { prefs.sess = !prefs.sess; savePrefs(); fillSettings(); repaintAll(); } },
  { t: ck(I.sbox) + "Session boxes (Tokyo, London, New York)", f: flip("sbox"), g: sessDlg },
  { h: "Gaps + blocks" },
  { t: ck(I.fvg) + "Fair value gaps (FVG)", f: flip("fvg"), g: () => tfDlg("fvgTfs", "Fair value gaps", "Pick the timeframes. Gaps from different timeframes that sit on top of each other show as one zone, e.g. \"5m + 15m FVG\".", [["ifvg", "Show inversions (IFVG)", !!I.ifvg]]) },
  { t: ck(I.ob) + "Order blocks (OB)", f: flip("ob"), g: () => tfDlg("fvgTfs", "Order blocks", "Uses the same timeframes as the gaps.") },
  { h: "SMT (NQ vs ES)" },
  { t: ck(smtOn()) + "SMT divergence", f: () => { const S = smtCfg(), was = smtOn(); if (was) Object.keys(S).forEach((k) => (S[k] = false)); else S["5m"] = true; savePrefs(); if (!was && B["1m"].bars.length) loadOthers().then(repaintAll); else repaintAll(); },
    g: () => chkDlg("SMT divergence", "Shows on both charts of the pair, each in its own prices.", SMT_TFS.map(([tf]) => [tf, tf + " swings", !!smtCfg()[tf]]), (v) => { const S = smtCfg(), was = smtOn(); SMT_TFS.forEach(([tf]) => (S[tf] = !!v[tf])); if (!was && smtOn() && B["1m"].bars.length) loadOthers().then(repaintAll); }) },
  { t: ck(I.smt2) + "Double SMT (two divergences in a row)", f: () => { I.smt2 = !I.smt2; if (I.smt2 && !smtOn()) smtCfg()["5m"] = true; savePrefs(); if (B["1m"].bars.length) loadOthers().then(repaintAll); } },
  { h: "Models" },
  { t: ck(I.manip) + "Manipulation (sweep, then a close back inside)", f: flip("manip") },
  { t: ck(I.amd) + "AMD / Power of 3 (day, London and New York cycles)", f: flip("amd") },
  { h: "News" },
  { t: ck(I.econ !== false) + "News events (colored by impact)", f: () => { I.econ = I.econ === false; savePrefs(); repaintAll(); }, g: () => chkDlg("News events", "Colored by impact like a news calendar: red high, amber medium, yellow low. Times are New York.", [["high", "High impact (CPI, NFP, FOMC, ISM manufacturing)", (I.econLv || {}).high !== false], ["med", "Medium (weekly jobless claims, ISM services)", (I.econLv || {}).med !== false], ["low", "Low", !!(I.econLv || {}).low]], (v) => { I.econLv = v; }) },
  { h: "Higher-timeframe candles (PO3)" },
  { t: ck((I.htfc || []).length) + "Current higher-timeframe candles on the right", f: () => { I.htfc = (I.htfc || []).length ? [] : ["15m", "1h"]; savePrefs(); repaintAll(); }, g: () => chkDlg("Higher-timeframe candles", "The candle that's forming right now on each timeframe, drawn to the right of price.", ["15m", "1h", "4h", "1D", "1W"].map((tf) => [tf, tf, (I.htfc || []).includes(tf)]), (v) => { I.htfc = ["15m", "1h", "4h", "1D", "1W"].filter((x) => v[x]); }) },
  { t: ck(I.h4) + "Past 4H candle outlines on the chart", f: flip("h4") },
  { h: (I.clsOpen ? "▾ " : "▸ ") + "Classic (EMA, SMA, BB, RSI, ATR)", hc: "mhx", hf: () => { I.clsOpen = !I.clsOpen; savePrefs(); } },
  ...(I.clsOpen ? C.ma.map((m) => ({ t: ck(m.on) + `${m.type.toUpperCase()} ${m.len}`, f: () => { m.on = !m.on; savePrefs(); panes.forEach(indFull); }, g: maDlg }))
    .concat([{ t: ck(C.bb.on) + `Bollinger Bands ${C.bb.len}, ${C.bb.mult}`, f: () => { C.bb.on = !C.bb.on; savePrefs(); panes.forEach(indFull); }, g: maDlg },
      { t: ck(C.rsi.on) + `RSI ${C.rsi.len} (in the chart legend)`, f: () => { C.rsi.on = !C.rsi.on; savePrefs(); panes.forEach(indFull); }, g: maDlg },
      { t: ck(C.atr.on) + `ATR ${C.atr.len} (in the chart legend)`, f: () => { C.atr.on = !C.atr.on; savePrefs(); panes.forEach(indFull); }, g: maDlg }]) : [])], r.left, r.bottom + 6, indMenu); $("ctx").dataset.from = "ind"; }
const TOOLNAMES = { pitchfork: "Pitchfork", arrow: "Arrow", channel: "Parallel channel", fibext: "Fib extension", prange: "Price range", drange: "Date range", ellipse: "Ellipse", cursor: "Cursor", cross: "Crosshair", trend: "Trend line", ray: "Ray", hline: "Horizontal line", hray: "Horizontal ray", vline: "Vertical line", rect: "Rectangle", fib: "Fib", long: "Long position", short: "Short position", measure: "Measure", text: "Text" };
function favUI() {
  const fb = $("favbar"), wide = !isPhone(); replayHome(); fb.classList.toggle("hidden", !(prefs.favShow || wide)); fb.classList.toggle("nofav", !prefs.favShow); $("favbtn").classList.toggle("on", !!prefs.favShow);
  fb.querySelector(".fbtools").innerHTML = prefs.favs.map((t) => { const src = document.querySelector('#tools .tfly [data-tool="' + t + '"]') || document.querySelector('#tools [data-tool="' + t + '"]'); return src ? `<button data-tool="${t}" class="tool ${src.className.replace(/\btool\b|\bon\b|\bfi\b|\btgm\b/g, "").trim()} ${t === tool ? "on" : ""}" title="${src.title}">${(src.querySelector(".ti") || src).innerHTML}</button>` : ""; }).join("") || '<span class="tiny muted" style="padding:0 8px">Right-click a tool to add it here</span>';
  favDock(); rbUI(); favDrag(fb.querySelector(".fbtools"));
  if (!fb.classList.contains("docked") && prefs.favPos) { fb.style.left = Math.min(prefs.favPos.x, innerWidth - 80) + "px"; fb.style.top = Math.min(prefs.favPos.y, innerHeight - 40) + "px"; fb.style.transform = "none"; }
  else if (!fb.classList.contains("docked") && !isPhone()) requestAnimationFrame(() => { fb.style.transform = "none"; fb.style.left = Math.max(8, (innerWidth - fb.offsetWidth) / 2) + "px"; });
}
// KING_FAVDOCK (fix 9): on desktop the favorites bar lives in the timeframe row, centered in the free space so it grows outward.
// Falls back to floating if the row is too narrow; right-click → "Float it" / "Dock to top bar".
function favDock() { const fb = $("favbar"), tb = document.querySelector("#v-trade .tbar") || document.querySelector(".tbar"); if (!fb || !tb) return; const tsp = tb.querySelector(".tsp:not(.tsp2)");
  const want = !isPhone() && prefs.favDock === true && tsp;   // KING_FAVPOP (Nov 22): popped out by default; docked only when someone docks it
  if (want) { if (fb.parentElement !== tb) { const sp = tb.querySelector(".tsp2") || Object.assign(document.createElement("div"), { className: "tsp tsp2" }); tb.insertBefore(sp, tsp); tb.insertBefore(fb, tsp); }
    fb.classList.add("docked"); fb.style.left = fb.style.top = fb.style.transform = "";
    if (tb.scrollWidth > tb.clientWidth + 2) want2float(); else fb.classList.remove("tight"); return; }
  want2float();
  function want2float() { if (fb.parentElement !== document.body) { document.body.insertBefore(fb, $("qzbar")); const sp = tb.querySelector(".tsp2"); if (sp) sp.remove(); } fb.classList.remove("docked"); fb.classList.toggle("tight", want); }
}
// KING_FAVREPLAY (Nov 12 walkthrough): play/pause, bar/candle and speed live on the tool favorites bar on desktop
// (the bar stays up even with tool favorites off). On a phone they stay in the top bar, where the favorites bar is hidden.
// KING_TWOBARS (King, Dec 1: "separate the favorite tools from the navigation buttons on the favorites bar, make them two separate draggable bars"):
// the replay controls (play, bar/candle, speed) are their own floating bar with their own grip; the favorites bar holds only tools.
// KING_FAVORDER (King, Dec 1): drag a favorite tool along the bar to put the favorites in any order (saved). A short press still picks the tool.
function favDrag(box) { if (!box || box._fd) return; box._fd = 1; let d = null;
  box.addEventListener("pointerdown", (e) => { const b = e.target.closest("[data-tool]"); if (!b || e.button !== 0) return; d = { b, x: e.clientX, moved: false, id: e.pointerId }; });
  box.addEventListener("pointermove", (e) => { if (!d) return; if (!d.moved && Math.abs(e.clientX - d.x) < 6) return; if (!d.moved) { d.moved = true; d.b.classList.add("fdrag"); try { box.setPointerCapture(d.id); } catch (x) {} }
    const sibs = [...box.querySelectorAll("[data-tool]")].filter((x) => x !== d.b), after = sibs.find((x) => { const r = x.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
    if (after) box.insertBefore(d.b, after); else box.appendChild(d.b); });
  const end = () => { if (!d) return; const was = d; d = null; if (!was.moved) return; was.b.classList.remove("fdrag"); prefs.favs = [...box.querySelectorAll("[data-tool]")].map((x) => x.dataset.tool); savePrefs();
    box.addEventListener("click", (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true }); };
  box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end); }
function rbUI() { const rb = $("replaybar"); if (!rb) return; const wide = !isPhone(); rb.classList.toggle("hidden", !wide); if (!wide) return;
  const fb = $("favbar"); fb.classList.toggle("hidden", !prefs.favShow && wide);
  requestAnimationFrame(() => { if (prefs.rbPos) { rb.style.left = Math.max(8, Math.min(prefs.rbPos.x, innerWidth - rb.offsetWidth - 8)) + "px"; rb.style.top = Math.max(8, Math.min(prefs.rbPos.y, innerHeight - rb.offsetHeight - 8)) + "px"; }
    else { const f = fb.getBoundingClientRect(), top = f.height ? f.top : 150; rb.style.top = top + "px"; rb.style.left = Math.max(8, (f.height ? f.left : innerWidth / 2) - rb.offsetWidth - 10) + "px"; } rb.style.transform = "none"; }); }
function replayHome() { const wide = !isPhone(), fr = document.querySelector("#replaybar .fbreplay"), top = document.querySelector(".grp.replay"), seg = $("play").parentElement, skips = top.querySelector(".skips");
  if (!fr || !top) return; const want = wide ? fr : top; if (seg.parentElement === want) return;
  const box = (id) => $(id).closest(".dd") || $(id);   // selects are wrapped in the custom dropdown; move the wrapper
  if (wide) { fr.append(seg, box("stepsz"), box("speed")); top.appendChild($("playday")); } else {   // KING_NOPLAYDAYFAV (King, Dec 1): Play out day left the favorites bar (it is in the right-click menu and the top bar)
 top.insertBefore(seg, skips); top.appendChild(box("stepsz")); top.appendChild(box("speed")); top.appendChild($("playday")); } }
addEventListener("resize", () => { try { const w = !isPhone(); if (w !== replayHome.w) { replayHome.w = w; favUI(); } else favDock(); } catch (e) {} });
function toolsUI() { const t = $("tools"), f = prefs.toolsPos; t.classList.toggle("float", !!f); if (f) { t.style.left = Math.min(f.x, innerWidth - 50) + "px"; t.style.top = Math.min(f.y, innerHeight - 120) + "px"; } else { t.style.left = t.style.top = ""; } panes.forEach(paint); }
function dockH() { const b = document.querySelector("#dock .bbody"); b.style.height = prefs.dockClosed ? "0px" : (prefs.dockH || 150) + "px"; if (prefs.pad.x == null) setTimeout(padUI, 240); }
function grip(el, onMove, onEnd) {   // pointer drag helper
  el.addEventListener("pointerdown", (e) => { if (e.button !== 0 || (e.target !== el && e.target.closest("button,input,select,a,label,iframe,textarea"))) return; e.preventDefault(); el.setPointerCapture(e.pointerId); const st = { x: e.clientX, y: e.clientY };   // fix 5: buttons inside a drag bar stay clickable. KING_GRIPFIX (Nov 11): this line used to sit inside the comment, so st was undefined and EVERY drag (bottom panel, media window, toolbar, sidebar) threw
    const mv = (ev) => onMove(ev, st), up = (ev) => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); onEnd && onEnd(ev, st); };
    el.addEventListener("pointermove", mv); el.addEventListener("pointerup", up); });
}
function sideUI() { $("side").classList.toggle("hidden", !prefs.side); $("sidebtn").classList.toggle("on", !!prefs.side); }
function dockUI() { $("dock").classList.toggle("closed", !!prefs.dockClosed); dockH(); }
function buildPanes() {
  panes.forEach((p) => { p.dead = true; try { if (p.prim) p.series.detachPrimitive(p.prim); } catch (e) {} p.chart.remove(); }); $("charts").innerHTML = ""; panes = [];
  const LY = layOf(prefs.layout), n = LY.rects.length; $("charts").style.gridTemplateColumns = `repeat(${isPhone() ? 1 : LY.cols},minmax(0,1fr))`; $("charts").style.gridTemplateRows = `repeat(${isPhone() ? n : LY.rows},minmax(0,1fr))`;   /* KING_RESIZE: narrow windows stack the charts */   // KING_LAYOUT2
  while (prefs.tfs.length < 8) prefs.tfs.push(DEF_TFS[prefs.tfs.length]);
  for (let i = 0; i < n; i++) { const p = makePane(i); const [x, y, w, h] = LY.rects[i]; p.el.style.gridArea = isPhone() ? `${i + 1} / 1 / span 1 / span 1` : `${y} / ${x} / span ${h} / span ${w}`; p._ga = [x, y, w, h]; panes.push(p); label(p); } setActive(Math.min(active, n - 1)); need15 = lock15 || panes.some((p) => paneSec(p.i) < 60);
  try { kSplit(LY); } catch (e) {}
}
// KING_SPLIT (King, Dec 1: "charts should be resizable horizontally dragged by the mid bar"): two charts side by side get a bar between them;
// drag it to give one chart more room (saved), double-click to make them equal again.
function kSplit(LY) { const C = $("charts"); let h = $("csplit"); if (isPhone() || !LY || LY.cols !== 2) { if (h) h.remove(); return; }
  const set = (f) => { f = Math.min(0.85, Math.max(0.15, f)); C.style.gridTemplateColumns = `minmax(0,${f}fr) minmax(0,${1 - f}fr)`; C.style.setProperty("--split", f); return f; };
  set(prefs.colSplit || 0.5); if (!h) { h = document.createElement("div"); h.id = "csplit"; h.title = "Drag to resize the charts. Double-click to make them equal."; h.innerHTML = "<i></i>"; }
  C.appendChild(h); h.onpointerdown = (e) => { e.preventDefault(); h.setPointerCapture(e.pointerId); h.classList.add("drag"); const r = C.getBoundingClientRect();
    h.onpointermove = (m) => { prefs.colSplit = set((m.clientX - r.left) / r.width); }; h.onpointerup = h.onpointercancel = () => { h.onpointermove = null; h.classList.remove("drag"); savePrefs(); }; };
  h.ondblclick = () => { prefs.colSplit = set(0.5); savePrefs(); }; }
function rebuildPane(p) {
  p.sec = paneSec(p.i); p.candles = []; const S = storeOf(paneSym(p)), src = p.sec < 60 ? S["15s"] : S["1m"];
  const f = S["15s"], lastM = p.sec >= 60 && need15 && src.i >= 0 && f.i >= 0 && hasFine(src.bars[src.i].t, S) ? src.bars[src.i].t : null;   // fix 16: current minute from 15s only
  for (let j = 0; j <= src.i && j < src.bars.length; j++) { if (lastM != null && src.bars[j].t === lastM) break; pushBar(p, src.bars[j]); }
  if (lastM != null) { let k = f.i; while (k > 0 && f.bars[k - 1].t >= lastM) k--; for (; k <= f.i; k++) if (f.bars[k].t >= lastM) pushBar(p, f.bars[k]); }
  p.full = p.candles.length; p.cap = p.cap || CAP; if (p.keepT != null) { let a = 0; while (a < p.candles.length && p.candles[a].time < p.keepT) a++; p.candles = p.candles.slice(a); } else if (p.candles.length > p.cap) p.candles = p.candles.slice(-p.cap);   // KING_CAP: the chart only holds the newest bars (fast updates); older ones load when you scroll to the edge
  p.series.setData(p.candles); label(p); indFull(p); extMarkers(p); paint(p);
}
/* KING_CAP (fix 4): Lightweight Charts redoes work across the whole series on every update(), so 194k loaded 1m bars made each animation frame ~200 ms.
   Keep CAP candles in the chart; when you scroll to the left edge, load another CAP and keep the view where it was. */
const CAP = 15000;
// KING_ZOOMLOAD (King, Nov 24: "the chart should load more data whenever you zoom out. all data available"): once every loaded bar is on screen and you keep
// zooming/scrolling left, the next 3 older months load for every chart (and the SMT partner) and slot in behind, keeping your view where it was.
let olderBusy = false, olderEnd = false;
async function loadOlder(p) { if (olderBusy || olderEnd || !months || !months.size || !B["1m"].bars.length) return; olderBusy = true;
  try { const first = [...months].sort()[0]; if (first <= "2019-01") { olderEnd = true; return; } const add = [addM(first, -3), addM(first, -2), addM(first, -1)];
    const views = panes.map((q) => { const r = q.chart.timeScale().getVisibleRange(), lr = q.chart.timeScale().getVisibleLogicalRange(); return r ? { q, r, lr, n0: q.candles.length } : null; }).filter(Boolean);   // KING_LOADSMOOTH: remember the exact spot (logical), not just the times
    let got = 0; const tfs = ["1m"].concat(need15 ? ["15s"] : []);
    for (const tf of tfs) { const more = (await Promise.all(add.map((m) => loadMonth(inst.data, tf, m)))).flat().sort((a, b) => a.t - b.t), t0 = B[tf].bars.length ? B[tf].bars[0].t : Infinity, xs = more.filter((x) => x.t < t0); if (tf === "1m") got = xs.length; B[tf].bars = xs.concat(B[tf].bars); B[tf].i += xs.length;
      for (const k of Object.keys(X)) { const st = X[k][tf]; if (!st) continue; const mo = (await Promise.all(add.map((m) => loadMonth(INST[k].data, tf, m)))).flat().sort((a, b) => a.t - b.t), u0 = st.bars.length ? st.bars[0].t : Infinity, ys = mo.filter((x) => x.t < u0); st.bars = ys.concat(st.bars); st.i += ys.length; } }
    add.forEach((m) => months.add(m)); if (!got) { olderEnd = true; toast("That's the start of the data"); return; }
    for (const q of panes) q.cap = (q.cap || CAP) + Math.ceil(got / Math.max(1, paneSec(q.i) / 60)) + 50;
    rebuildAll();
    if (window.__kfillRedo) requestAnimationFrame(() => views.forEach(({ q, r }) => { try { q.chart.timeScale().setVisibleRange(r); } catch (e) {} }));
    else views.forEach(({ q, lr, n0 }) => { const add = q.candles.length - n0; try { if (lr) q.chart.timeScale().setVisibleLogicalRange({ from: lr.from + add, to: lr.to + add }); } catch (e) {} kFadeNew(q, add); });
  } catch (e) {} finally { setTimeout(() => (olderBusy = false), 400); } }
/* KING_LOADSMOOTH (King, Nov 28): older data loads 3 months at a time, the view never moves, and the new candles fade in instead of popping. */
const N3 = (p) => Math.ceil(92 * 86400 * (5 / 7) * (23 / 24) / Math.max(15, paneSec(p.i)));
function kFadeNew(p, n) { try { if (!n || n < 1) return; const host = p.el.querySelector(".chart"), ts = p.chart.timeScale(), w = host.clientWidth; let x1 = ts.logicalToCoordinate(n - 1);
  if (x1 == null || x1 <= 0) return; x1 = Math.min(w, x1); const f = document.createElement("div"); f.className = "kfade"; f.style.width = (x1 + 4) + "px";
  try { f.style.background = kChartBg(); } catch (e) { f.style.background = "var(--bg)"; } host.style.position = host.style.position || "relative"; host.appendChild(f);
  requestAnimationFrame(() => requestAnimationFrame(() => f.classList.add("go"))); setTimeout(() => f.remove(), 700); } catch (e) {} }
function moreHistory(p, r) { if (!p.loadingMore && p.full && p.full <= p.candles.length && r && r.from < 20) return loadOlder(p);
  if (p.loadingMore || !p.full || p.full <= p.candles.length || !r || r.from > 40) return; p.loadingMore = true;
  const i0 = Math.max(0, Math.floor(r.from)), t0 = p.candles[i0] && p.candles[i0].time, frac = r.from - i0, span = r.to - r.from, n0 = p.candles.length;
  p.cap = (p.cap || CAP) + Math.max(CAP, N3(p)); rebuildPane(p);   // KING_LOADSMOOTH: 3 months of this timeframe at a time
  const add = p.candles.length - n0; if (t0 != null) try { p.chart.timeScale().setVisibleLogicalRange({ from: i0 + add + frac, to: i0 + add + frac + span }); } catch (e) {} kFadeNew(p, add);
  setTimeout(() => { p.loadingMore = false; }, 250); }
function watchScales() {
  for (const p of panes) { if (!p.candles.length) continue; const ref = p.candles[p.candles.length - 1].close, ts = p.chart.timeScale();
    const sig = (p.series.priceToCoordinate(ref) || 0).toFixed(1) + "|" + (p.series.priceToCoordinate(ref + 10) || 0).toFixed(1) + "|" + (ts.logicalToCoordinate(p.candles.length - 1) || 0).toFixed(1) + "|" + ts.width();
    if (sig !== p.sig) { p.sig = sig; paint(p); } }
  requestAnimationFrame(watchScales);
}
function rebuildAll() { if (window.__kfill) { window.__kfillRedo = 1; return; }   /* KING_CHARTWIN3: late data waits for the candle fill to finish instead of popping in */
  if (blind) panes.forEach((p) => p.chart.applyOptions({ timeScale: { tickMarkFormatter: (t) => new Date(t * 1000).toISOString().slice(11, 16) }, localization: { timeFormatter: (t) => new Date(t * 1000).toISOString().slice(11, 16) } })); panes.forEach(rebuildPane); drawOpens(); drawOrders(); refresh(); }
function setLayout(k) {
  prefs.layout = k; savePrefs(); $("laymenu").classList.add("hidden");
  const had = B["1m"].bars.length; buildPanes(); if (had) (need15 ? ensure15() : Promise.resolve()).then(loadOthers).then(() => { rebuildAll(); panes.forEach((p) => p.chart.timeScale().scrollToRealTime()); });
}

/* ---------------- coordinates for the canvas layer ---------------- */
function idxOf(p, lt) { const c = p.candles; if (!c.length) return 0; const k = bucket(lt, p.sec); let lo = 0, hi = c.length - 1;
  if (k >= c[hi].time) return hi + (lt - c[hi].time) / p.sec; if (k <= c[0].time) return (lt - c[0].time) / p.sec;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c[m].time <= k) lo = m; else hi = m - 1; } return lo + (lt - c[lo].time) / p.sec; }
function xOf(p, lt) { const ts = p.chart.timeScale(), l = idxOf(p, lt), k = Math.floor(l), a = ts.logicalToCoordinate(k), b = ts.logicalToCoordinate(k + 1);   // logicalToCoordinate wants whole bar indexes
  if (a == null || b == null) return null; return a + (l - k) * (b - a); }
const yOf = (p, pr) => p.series.priceToCoordinate(pr);
function tOf(p, x) { const l = p.chart.timeScale().coordinateToLogical(x), c = p.candles; if (l == null || !c.length) return null; const n = c.length - 1;
  if (l >= n) return c[n].time + (l - n) * p.sec; if (l <= 0) return c[0].time + l * p.sec; const k = Math.floor(l); return c[k].time + (l - k) * p.sec; }
function pOf(p, y, x) { let pr = p.series.coordinateToPrice(y); if (pr == null) return null;
  if (prefs.magnet && x != null) { const l = Math.round(p.chart.timeScale().coordinateToLogical(x)), c = p.candles[l]; if (c) { const best = [c.open, c.high, c.low, c.close].reduce((a, b) => (Math.abs(yOf(p, b) - y) < Math.abs(yOf(p, a) - y) ? b : a)); if (prefs.magMode === "strong" || Math.abs(yOf(p, best) - y) < 24) pr = best; } }   // KING_MAGNET: weak = within 24 px (was 14, King: a little stronger), strong = always snap
  return rnd(pr); }

/* KING_TEXTINLINE (King, Nov 24): text on the chart is typed right where you clicked: a blinking caret inside a dashed outline so it's
   easy to find, no dialog. Enter or clicking off keeps it (the outline goes away), Esc cancels, an empty note removes itself. */
function textEdit(d, p) { document.querySelectorAll(".ktxed").forEach((e) => e.blur()); const x = xOf(p, d.a.t), y = yOf(p, d.a.p); if (x == null || y == null) return;
  const el = document.createElement("div"), old = d.text || ""; el.className = "ktxed"; el.contentEditable = "plaintext-only"; if (el.contentEditable !== "plaintext-only") el.contentEditable = "true"; el.spellcheck = false; el.textContent = old;
  const pr = p.el.getBoundingClientRect(); el.style.left = pr.left + x - 4 + "px"; el.style.top = pr.top + y - 15 + "px"; el.style.color = kReadable(d.color || "#e6eaf0"); el.style.setProperty("--ol", kReadable("#2962ff")); document.body.appendChild(el); d._ed = 1; repaintAll();
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const sl = getSelection(); el.focus({ preventScroll: true }); sl.removeAllRanges(); sl.addRange(r);
  let done = false; const fin = (keep) => { if (done) return; done = true; const v = keep ? el.textContent.replace(/\s+/g, " ").trim().slice(0, 120) : old; el.remove(); d._ed = 0;
    if (!v) { drawings = drawings.filter((z) => z !== d); if (sel === d) sel = null; } else d.text = v; delete d._new; repaintAll(); try { saveDrawings && saveDrawings(); } catch (er) {} };
  el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); fin(true); } else if (e.key === "Escape") { e.preventDefault(); fin(!d._new); } });
  el.addEventListener("keyup", (e) => e.stopPropagation()); el.addEventListener("input", () => { if (el.textContent.length > 120) el.textContent = el.textContent.slice(0, 120); });
  el.addEventListener("blur", () => setTimeout(() => fin(true), 0)); el.addEventListener("pointerdown", (e) => e.stopPropagation()); }
/* ---------------- drawings (canvas layer) ---------------- */
let tool = "cross", drawings = [], pend = null, sel = null, hov = null, did = 1;
const FIBX = [[0, "0"], [0.618, "0.618"], [1, "1"], [1.272, "1.272"], [1.414, "1.414"], [1.618, "1.618"], [2, "2"], [2.618, "2.618"]];
const chOff = (d) => d.off ?? (Math.abs(d.b.p - d.a.p) * 0.5 || 20 * (TICK || 0.25));
const lineAt = (d, t) => (d.b.t === d.a.t ? d.a.p : d.a.p + ((d.b.p - d.a.p) * (t - d.a.t)) / (d.b.t - d.a.t));
const FIB_DEF = [0, 0.5, 0.62, 0.705, 0.79, 1, -0.27, -0.62], FIB_OPTS = [0, 0.236, 0.382, 0.5, 0.618, 0.62, 0.705, 0.786, 0.79, 1, -0.27, -0.62, -1, -2, 1.272, 1.618];
// KING_FIBLV (Nov 12 walkthrough): pick the fib levels (Fib settings). Same placement as before: "0" sits on point A, "1" on point B.
function fibList() { const L = (prefs && Array.isArray(prefs.fibLv) && prefs.fibLv.length ? prefs.fibLv : FIB_DEF); return L.map((l) => [l === 0 ? 1 : l === 1 ? 0 : l, String(l)]); }
const SHARED = ["hline"];   // horizontal lines show on every chart; everything else stays on the chart it was drawn on
// KING_CROSSDEF (King, Dec 1: "crosshair should be default over pointer"): the crosshair is the default tool; after a drawing it goes back to
// whichever of the two you picked last (crosshair unless you chose the pointer). Everyone moves to the crosshair once.
function ptTool() { const t = prefs && prefs.tg && prefs.tg.point; return t === "cursor" ? "cursor" : "cross"; }
setTimeout(() => { try { if (!prefs.crossDef1) { prefs.crossDef1 = 1; prefs.tg = prefs.tg || {}; prefs.tg.point = "cross"; savePrefs(); try { tgRestore(); } catch (e) {} } if (tool === "cursor" || tool === "cross") setTool(ptTool()); } catch (e) {} }, 1200);
function setTool(t) { tool = t; pend = null; document.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === t)); try { tgSync(t); } catch (e) {} panes.forEach((p) => { p.el.style.cursor = t === "cursor" ? "" : "crosshair"; p.chart.applyOptions({ crosshair: { mode: t === "cross" ? 0 : 1 } }); paint(p); }); }
function newDrawing(type, p, a, b) {
  const d = { id: did++, type, pane: p.i, a: { ...a }, b: b ? { ...b } : { ...a } }; if (!["long", "short", "measure"].includes(type) && ((prefs.toolCols && prefs.toolCols[type]) || prefs.toolCol)) d.color = (prefs.toolCols && prefs.toolCols[type]) || prefs.toolCol;   /* KING_MYTHEME per-tool colors */   // KING_SETUP default tool color
  if (type === "long" || type === "short") { const s = type === "long" ? 1 : -1;
    { const c = p.candles; if (c && c.length) { const k = Math.max(0, Math.min(c.length - 1, Math.round(idxOf(p, a.t)))); d.a.t = c[k].time; d.a.p = a.p = rnd(c[k].close); a = d.a; } }   // KING_POSSNAP (King, Nov 14): the box starts at the centre of the entry candle and the entry line = that candle's close
    d.b = { t: a.t + p.sec * 30, p: a.p }; d.entry = a.p; d.sl = rnd(a.p - s * prefs.slPts); d.tp = rnd(a.p + s * prefs.tpPts); d.side = s; d.state = "idle"; d.qty = null; }
  if (type === "text") { d.text = ""; d._new = 1; setTimeout(() => textEdit(d, p), 0); }   // KING_TEXTINLINE (King, Nov 24): no window, type right on the chart
  if (type === "channel") d.off = chOff(d);
  if (type === "pitchfork") d.c = { t: d.b.t + Math.max(p.sec, (d.b.t - d.a.t) * 0.4), p: d.a.p - (d.b.p - d.a.p) * 0.6 };
  const pd = (prefs.presetDef || {})[type]; if (pd != null && prefs.presets && prefs.presets[type] && prefs.presets[type][pd]) applyPreset(d, prefs.presets[type][pd]);
  drawings.push(d); sel = d; return d;
}
/* ---------------- indicators (session highs/lows, previous day, HTF gaps, 4H candles, daily PO3) ---------------- */
let ST = { key: null }; const STS = {};
const SESS = [["Asia", "20:00", "24:00", "rgba(255,198,92,.75)"], ["London", "02:00", "05:00", "rgba(122,167,255,.8)"], ["NY AM", "09:30", "11:00", "rgba(94,230,184,.8)"]];
function studies() {
  const b1 = B["1m"], key = sym + ":" + b1.i + ":" + prefs.opens + JSON.stringify(prefs.ind); if (STS[sym] && STS[sym].key === key) return STS[sym]; const bars = b1.bars, i = b1.i, out = { key, levels: [], gaps: [], h4: [], po3: null }; STS[sym] = out; ST = out; if (i < 0) return out;   // KING_INDFIX: one cache per symbol so every chart gets its own
  const I = prefs.ind, t = bars[i].t, today = sessDay(t), hm = (x) => lhm(loc(x.t));
  let j = i; const lim = Math.max(0, i - 15 * 1440); const days = {};
  for (let k = i; k >= lim; k--) { const d = sessDay(bars[k].t); (days[d] = days[d] || []).push(bars[k]); if (Object.keys(days).length > 3) { delete days[d]; break; } }
  const order = Object.keys(days).sort(), prev = order[order.length - 2], cur = days[today] || [];
  if (I.pw) {   // previous week high/low (week opens Sunday 18:00 New York)
    const wk = (lt) => { const d = new Date((lt + 6 * 3600) * 1000); return Math.floor((lt + 6 * 3600) / 86400) - d.getUTCDay(); }, cw = wk(loc(t)); let hi = null, lo = null;
    for (let k = i; k >= Math.max(0, i - 15 * 1440); k--) { const x = bars[k], w = wk(loc(x.t)); if (w === cw) continue; if (w < cw - 7) break; if (!hi || x.h > hi.h) hi = x; if (!lo || x.l < lo.l) lo = x; }
    if (hi) out.levels.push({ price: hi.h, t0: loc(hi.t), label: "PWH", col: "rgba(196,181,253,.8)" }, { price: lo.l, t0: loc(lo.t), label: "PWL", col: "rgba(196,181,253,.8)" });
    let wh = null, wl = null; for (let k = i; k >= Math.max(0, i - 8 * 1440); k--) { const x = bars[k]; if (wk(loc(x.t)) !== cw) break; if (!wh || x.h > wh.h) wh = x; if (!wl || x.l < wl.l) wl = x; }
    if (wh) out.levels.push({ price: wh.h, t0: loc(wh.t), label: "Week H", col: "rgba(196,181,253,.55)" }, { price: wl.l, t0: loc(wl.t), label: "Week L", col: "rgba(196,181,253,.55)" }); }
  if (prefs.opens) {   // KING_KEYOPENS (King, Nov 24): a line from the key-open candle to the right, drawn only once that candle has printed
    const OS = I.openSet || {}, KO = {}; [["18:00", "18:00 open", 1], ["00:00", "Midnight open", 1], ["08:30", "8:30 open", 0], ["09:30", "9:30 open", 1], ["10:00", "10:00 open", 1]].forEach(([h, n, def]) => { if (OS[h] === true || (OS[h] !== false && def)) KO[h] = n; });
    for (let k = i; k >= 0 && k > i - 1500; k--) { const b = bars[k]; if (sessDay(b.t) !== today) break; const h = lhm(loc(b.t)); if (KO[h]) { out.levels.push({ price: b.o, t0: loc(b.t), label: KO[h] + " " + px2(b.o), col: "rgba(120,132,150,.95)", dash: [2, 3] }); delete KO[h]; } } }
  if (I.eq) {   // equal highs / lows (KING_EQTICK, King Nov 24: accurate to 1-2 ticks): 5m swing highs/lows whose wicks sit within 2 ticks of each other and haven't been run
    const cs = []; for (let k = Math.max(0, i - 3 * 1440); k <= i; k++) { const x = bars[k], bt = bucket(loc(x.t), 300), c = cs[cs.length - 1];
      if (c && c.t === bt) { c.h = Math.max(c.h, x.h); c.l = Math.min(c.l, x.l); c.c = x.c; } else cs.push({ t: bt, o: x.o, h: x.h, l: x.l, c: x.c }); }
    const tol = (I.eqTol == null ? 2 : I.eqTol) * (TICK || 0.25) + 1e-9, sw = { h: [], l: [] };
    for (let k = 2; k < cs.length - 2; k++) { const c = cs[k];
      if (c.h >= cs[k - 1].h && c.h >= cs[k - 2].h && c.h > cs[k + 1].h && c.h > cs[k + 2].h) sw.h.push(k);
      if (c.l <= cs[k - 1].l && c.l <= cs[k - 2].l && c.l < cs[k + 1].l && c.l < cs[k + 2].l) sw.l.push(k); }
    const after = (k, f) => cs.slice(k + 1).some(f), seen = new Set();
    for (const [side, key] of [["h", "EQH"], ["l", "EQL"]]) { const xs = sw[side];
      for (let a1 = xs.length - 1; a1 > 0; a1--) for (let a2 = a1 - 1; a2 >= 0 && a1 - a2 <= 12; a2--) { if (xs[a1] - xs[a2] < 3) continue; const p1 = cs[xs[a1]][side], p2 = cs[xs[a2]][side]; if (Math.abs(p1 - p2) > tol) continue;
        const lvl = side === "h" ? Math.max(p1, p2) : Math.min(p1, p2); if (after(xs[a1], (z) => (side === "h" ? z.h > lvl : z.l < lvl))) continue; if (cs.slice(xs[a2] + 1, xs[a1]).some((z) => (side === "h" ? z.h > lvl : z.l < lvl))) continue;   /* KING_EQCLEAN (King, Nov 28): only draws nothing has taken yet: no candle after OR between the two highs went through the level */ const kk = key + Math.round(lvl); if (seen.has(kk) || out.levels.some((z) => z.label.startsWith(key + " ") && Math.abs(z.price - lvl) <= tol)) continue; seen.add(kk);
        out.levels.push({ price: lvl, t0: cs[xs[a2]].t, label: key + " " + px2(lvl) + (Math.abs(p1 - p2) < 1e-9 ? " (exact)" : " (" + Math.round(Math.abs(p1 - p2) / (TICK || 0.25)) + (Math.round(Math.abs(p1 - p2) / (TICK || 0.25)) === 1 ? " tick)" : " ticks)")), col: "rgba(214,160,20,.95)" }); } } }
  if (false && I.data) {   // KING_INDFIX: data highs/lows removed (King, Nov 24): the high + low of a news candle (8:30, 10:00, 14:00 FOMC) that blew out the range. They act as draws until price trades through.
    const NEWS = ["08:30", "10:00", "14:00"], dl = [];
    for (const dd of order) { const xs = days[dd] || []; xs.sort((a, b) => a.t - b.t);
      for (let k = 0; k < xs.length; k++) { const x = xs[k], h = hm(x); if (!NEWS.includes(h)) continue; const prior = xs.slice(Math.max(0, k - 30), k).map((y) => y.h - y.l).sort((p, q) => p - q);
        if (prior.length < 10) continue; const med = prior[prior.length >> 1] || 0.25, rg = x.h - x.l; if (rg < 4 * med || rg < x.c * 0.0004) continue;
        let tH = false, tL = false; for (let m = bars.indexOf(x) + 1; m <= i && m > 0; m++) { if (bars[m].h > x.h) tH = true; if (bars[m].l < x.l) tL = true; if (tH && tL) break; }
        const lb = h.replace(/^0/, "") + (dd === today ? "" : " " + dd.slice(5));
        dl.push({ price: x.h, t0: loc(x.t), label: "Data H " + lb + (tH ? " ✓" : ""), col: tH ? "rgba(255,159,67,.35)" : "rgba(255,159,67,.95)" }, { price: x.l, t0: loc(x.t), label: "Data L " + lb + (tL ? " ✓" : ""), col: tL ? "rgba(255,159,67,.35)" : "rgba(255,159,67,.95)" }); } }
    out.levels.push(...dl.slice(-12)); out.data = dl; }
  if (I.sess) for (const [nm, a, z, col] of SESS) { for (const dd of [today, prev]) { const xs = (days[dd] || []).filter((x) => { const h = hm(x); return z === "24:00" ? h >= a : h >= a && h < z; }); if (!xs.length) continue;
      const hi = xs.reduce((m, x) => (x.h > m.h ? x : m)), lo = xs.reduce((m, x) => (x.l < m.l ? x : m)), tag = dd === today ? "" : " (prev)";
      out.levels.push({ price: hi.h, t0: loc(hi.t), label: nm + " H" + tag, col }, { price: lo.l, t0: loc(lo.t), label: nm + " L" + tag, col }); if (dd === today) break; } }
  if (I.pd && prev) { const rth = (days[prev] || []); if (rth.length) { /* KING_PDHL (King, Nov 24: "previous day high/low is broken"): the whole previous session (18:00 to 17:00 NY), not just 9:30-4 */ const hi = rth.reduce((m, x) => (x.h > m.h ? x : m)), lo = rth.reduce((m, x) => (x.l < m.l ? x : m));
      out.levels.push({ price: hi.h, t0: loc(hi.t), label: "PDH " + px2(hi.h), col: "rgba(90,100,120,.95)" }, { price: lo.l, t0: loc(lo.t), label: "PDL " + px2(lo.l), col: "rgba(90,100,120,.95)" }); } }
  if (I.fvg || I.ob) {   // fix 8: FVGs, inversion gaps and order blocks per chosen timeframe. Each zone has a start AND an end: an FVG box stops where it got inverted, the IFVG starts there and stops when it's invalidated. Only the unfilled part of a gap is shown.
    const lp = bars[i].c, act = [], ended = [];
    for (const tf of (I.fvgTfs && I.fvgTfs.length ? I.fvgTfs : [I.fvgTf])) { const sec = SEC[tf] || 3600, cs = [];
      for (let k = Math.max(0, i - (sec >= 14400 ? 15 : 10) * 1440); k <= i; k++) { const x = bars[k], bt = bucket(loc(x.t), sec), c = cs[cs.length - 1];
        if (c && c.t === bt) { c.h = Math.max(c.h, x.h); c.l = Math.min(c.l, x.l); c.c = x.c; } else cs.push({ t: bt, o: x.o, h: x.h, l: x.l, c: x.c }); }
      const done = cs.slice(0, -1), end = (m) => cs[m].t + sec;
      for (let k = 2; k < done.length; k++) { const a0 = done[k - 2], c0 = done[k]; let dir = 0, top, bot;
        if (c0.l > a0.h) { dir = 1; top = c0.l; bot = a0.h; } else if (c0.h < a0.l) { dir = -1; top = a0.l; bot = c0.h; } if (!dir) continue;
        if (I.fvg) { let g = { top, bot, dir, t0: done[k - 1].t, t1: null, label: tf + " FVG", tf }, inv = null;
          for (let m = k + 1; m < cs.length; m++) { const z = cs[m], fin = m < cs.length - 1;
            if (!inv) { if (dir > 0) { if (z.l < g.top) g.top = Math.max(g.bot, z.l); } else if (z.h > g.bot) g.bot = Math.min(g.top, z.h);
              if (fin && (dir > 0 ? z.c < bot : z.c > top)) { g.t1 = end(m); if (I.ifvg) inv = { top, bot, dir: -dir, t0: end(m), t1: null, label: tf + " IFVG", tf, inv: true }; else break; }
              else if (g.top - g.bot <= 0) { g.t1 = end(m); g.filled = true; break; } }
            else if (fin && (inv.dir > 0 ? z.c < inv.bot : z.c > inv.top)) { inv.t1 = end(m); break; } }
          (g.t1 ? ended : act).push(g); if (inv) (inv.t1 ? ended : act).push(inv); }
        if (I.ob) { let j = k - 2; while (j >= Math.max(0, k - 6) && (dir > 0 ? !(done[j].c < done[j].o) : !(done[j].c > done[j].o))) j--; if (j < Math.max(0, k - 6)) continue;
          const oc = done[j], ob = { top: oc.h, bot: oc.l, dir, t0: oc.t, t1: null, label: tf + " OB", tf, ob: true };
          for (let m = k + 1; m < cs.length - 1; m++) if (dir > 0 ? cs[m].c < ob.bot : cs[m].c > ob.top) { ob.t1 = end(m); break; }
          (ob.t1 ? ended : act).push(ob); } } }
    const near = (z) => Math.abs((z.top + z.bot) / 2 - lp), seen = new Set(), uniq = (z) => { const k = z.label + z.top + z.bot; if (seen.has(k)) return false; seen.add(k); return true; };
    const live = act.filter((z) => z.top - z.bot > 0 && uniq(z)).sort((a, b) => near(a) - near(b));
    const merge = (zs) => { const res = []; for (const z of zs.sort((a, b) => (SEC[b.tf] || 0) - (SEC[a.tf] || 0))) { const hit = res.find((y) => !!y.ob === !!z.ob && !!y.inv === !!z.inv && y.dir === z.dir && Math.min(y.top, z.top) - Math.max(y.bot, z.bot) > 0.5 * Math.min(y.top - y.bot, z.top - z.bot));   // KING_GAPMERGE (King, Nov 24): stacked timeframes become one zone
        if (hit) { hit.tfs.push(z.tf); hit.top = Math.max(hit.top, z.top); hit.bot = Math.min(hit.bot, z.bot); hit.t0 = Math.min(hit.t0, z.t0); if (z.t1 == null || (hit.t1 != null && z.t1 > hit.t1)) hit.t1 = z.t1; } else res.push({ ...z, tfs: [z.tf] }); }
      res.forEach((z) => { const kind = z.ob ? "OB" : z.inv ? "IFVG" : "FVG"; z.label = [...new Set(z.tfs)].sort((a, b) => (SEC[a] || 0) - (SEC[b] || 0)).join(" + ") + " " + kind; }); return res; };
    out.gaps = merge(live.filter((z) => !z.ob).slice(0, 8)).slice(0, 6).concat(merge(live.filter((z) => z.ob).slice(0, 5)).slice(0, 3), merge(ended.filter((z) => !z.filled && z.top - z.bot > 0 && uniq(z)).sort((a, b) => b.t1 - a.t1).slice(0, 6)).slice(0, 4)); }
  out.marks = []; out.zones = [];
  if (I.orng) {   // KING_ORNG: 9:30-10:00 opening range high / low, drawn once 10:00 has printed
    const xs = cur.filter((x) => hm(x) >= "09:30" && hm(x) < "10:00"); if (xs.length && cur.some((x) => hm(x) >= "10:00")) { const hi = xs.reduce((m, x) => (x.h > m.h ? x : m)), lo = xs.reduce((m, x) => (x.l < m.l ? x : m));
      out.levels.push({ price: hi.h, t0: loc(xs[0].t), label: "OR high " + px2(hi.h), col: "rgba(40,120,200,.95)" }, { price: lo.l, t0: loc(xs[0].t), label: "OR low " + px2(lo.l), col: "rgba(40,120,200,.95)" }); } }
  if (I.gapo) {   // KING_GAPO: NDOG = 17:00 close to 18:00 open each day; NWOG = Friday close to Sunday open. Unfilled part stays as a zone.
    for (let k = Math.max(1, i - 6 * 1440); k <= i; k++) { const a = bars[k - 1], b = bars[k]; if (b.t - a.t < 1800 || lhm(loc(b.t)) !== "18:00") continue; const wk = b.t - a.t > 36 * 3600, top = Math.max(a.c, b.o), bot = Math.min(a.c, b.o); if (top - bot < (TICK || 0.25)) continue;
      out.zones.push({ top, bot, t0: loc(b.t), label: (wk ? "NWOG " : "NDOG ") + px2(bot) + "–" + px2(top), col: wk ? "rgba(120,90,200,.9)" : "rgba(60,140,160,.9)" }); }
    out.zones = out.zones.slice(-4); }
  if (I.manip || I.amd) {   // KING_MANIP / KING_AMD: a sweep of a key level (Asia, London, previous day) that closes back inside within 15 minutes
    const src = []; const rng = (dd, a, z) => { const xs = (days[dd] || []).filter((x) => { const h = hm(x); return z === "24:00" ? h >= a : h >= a && h < z; }); if (!xs.length) return null; return { hi: Math.max(...xs.map((x) => x.h)), lo: Math.min(...xs.map((x) => x.l)), t0: loc(xs[0].t), t1: loc(xs[xs.length - 1].t) + 60, end: xs[xs.length - 1].t }; };
    const asia = rng(today, "20:00", "24:00") || (prev ? rng(prev, "20:00", "24:00") : null), lon = rng(today, "02:00", "05:00");
    if (asia) src.push(["Asia", asia]); if (lon) src.push(["London", lon]);
    const sw = []; for (const [nm, R] of src) for (const side of ["h", "l"]) { const lvl = side === "h" ? R.hi : R.lo; let k0 = bars.findIndex((x) => x.t > R.end); if (k0 < 0) continue;
      for (let k = k0; k <= i; k++) { const x = bars[k]; if (side === "h" ? x.h > lvl : x.l < lvl) { let back = -1; for (let m = k; m <= Math.min(i, k + 15); m++) if (side === "h" ? bars[m].c < lvl : bars[m].c > lvl) { back = m; break; }
          if (back >= 0) { const ext = bars.slice(k, back + 1).reduce((m, z) => (side === "h" ? Math.max(m, z.h) : Math.min(m, z.l)), side === "h" ? -Infinity : Infinity); sw.push({ nm, side, lvl, t: loc(bars[k].t), price: ext, dir: side === "h" ? -1 : 1 }); }
          break; } } }
    sw.sort((a, b) => a.t - b.t);
    if (I.manip) sw.forEach((z) => out.marks.push({ t: z.t, price: z.price, dir: z.dir, label: "Manipulation: swept " + z.nm + (z.side === "h" ? " high" : " low"), lvl: z.lvl }));
    /* KING_AMD2 (King, Nov 28: "AMD needs to show more accurately and not only be for ASIA"): AMD / Power of 3 runs in cycles, not just Asia.
       Each cycle: an accumulation range (A), then inside its window a sweep of one side that closes back inside within 15 min (M), then
       distribution (D) only once price breaks the OTHER side of the range. A clean breakout with no close back inside is not AMD.
       Cycles (NY time): Day = Asia 20:00-24:00 range, London 02:00-05:00 + NY window; London = 00:00-02:00 range, 02:00-05:00 window;
       New York = 07:00-08:30 range, 08:30-11:00 window. Settings can turn each cycle off. */
    if (I.amd) { const CY = I.amdCy || { day: true, lon: true, ny: true }, list = [];
      const cyc = (key, nm, A, w0, w1) => { if (!A || !CY[key]) return; const k0 = bars.findIndex((x) => x.t > A.end); if (k0 < 0 || k0 > i) { list.push({ key, nm, a: A, m: null, d: null, st: "range" }); return; }
        let m = null, d = null, st = "waiting";
        for (let k = k0; k <= i; k++) { const x = bars[k], h = hm(x); if (h >= w1) { if (!m) st = "no sweep"; break; } if (h < w0) continue;
          if (!m) { const up = x.h > A.hi, dn = x.l < A.lo; if (!up && !dn) continue; const side = up ? "h" : "l", lvl = up ? A.hi : A.lo; let back = -1;
            for (let q = k; q <= Math.min(i, k + 15); q++) if (side === "h" ? bars[q].c < lvl : bars[q].c > lvl) { back = q; break; }
            if (back < 0) { if (k + 15 <= i) { st = "breakout, no AMD"; break; } else { st = "watching"; break; } }
            const ext = bars.slice(k, back + 1).reduce((v, z) => (side === "h" ? Math.max(v, z.h) : Math.min(v, z.l)), side === "h" ? -Infinity : Infinity);
            m = { t: loc(bars[k].t), price: ext, dir: side === "h" ? -1 : 1, side }; k = back; continue; }
          if (m.dir < 0 ? x.l < A.lo : x.h > A.hi) { d = { t: loc(x.t), price: m.dir < 0 ? A.lo : A.hi }; st = "distribution"; break; } }
        if (m && !d && st === "waiting") st = "manipulated, waiting for distribution";
        list.push({ key, nm, a: A, m, d, st }); };
      cyc("day", "Day (Asia)", asia, "02:00", "11:00");
      cyc("lon", "London", rng(today, "00:00", "02:00"), "02:00", "05:00");
      cyc("ny", "New York", rng(today, "07:00", "08:30"), "08:30", "11:00");
      out.amd = list; } }
  if (I.h4) { const cs = []; for (let k = Math.max(0, i - 3 * 1440); k <= i; k++) { const x = bars[k], bt = bucket(loc(x.t), 14400), c = cs[cs.length - 1];
      if (c && c.t === bt) { c.h = Math.max(c.h, x.h); c.l = Math.min(c.l, x.l); c.c = x.c; } else cs.push({ t: bt, o: x.o, h: x.h, l: x.l, c: x.c }); } out.h4 = cs.slice(-8); }
  // fix 9 + 11: the CURRENT candle of each chosen higher timeframe, drawn side by side on the right (PO3 view). Built only from bars up to the replay cursor.
  out.htf = []; for (const tf of (I.htfc || [])) { const lt0 = loc(t); let start;
    if (tf === "1D") start = (() => { let k = i; while (k > 0 && sessDay(bars[k - 1].t) === today) k--; return k; })();
    else if (tf === "1W") { const wk = (lt) => Math.floor((lt + 6 * 3600) / 86400) - new Date((lt + 6 * 3600) * 1000).getUTCDay(), cw = wk(lt0); let k = i; while (k > 0 && wk(loc(bars[k - 1].t)) === cw && i - k < 8 * 1440) k--; start = k; }
    else { const sec = SEC[tf], b0 = bucket(lt0, sec); let k = i; while (k > 0 && bucket(loc(bars[k - 1].t), sec) === b0) k--; start = k; }
    let h = -Infinity, l = Infinity; for (let k = start; k <= i; k++) { if (bars[k].h > h) h = bars[k].h; if (bars[k].l < l) l = bars[k].l; }
    out.htf.push({ tf, o: bars[start].o, h, l, c: bars[i].c }); }
  if (I.po3 && cur.length && !(I.htfc || []).length) { const xs = cur.slice().reverse(); out.po3 = { o: xs[0].o, h: Math.max(...xs.map((x) => x.h)), l: Math.min(...xs.map((x) => x.l)), c: bars[i].c }; }
  return out;
}

/* ---------------- Trading sessions (TradeSea-style): a box per session with open/high/low/close/avg, range in points + ticks, project high/low forward ---------------- */
const SB_DEF = { sessions: [{ name: "Tokyo", start: "20:00", end: "00:00", color: "#ffc65c", on: true }, { name: "London", start: "02:00", end: "05:00", color: "#7aa7ff", on: true }, { name: "New York", start: "09:30", end: "16:00", color: "#5ee6b8", on: true }],
  lookback: 2, border: true, labels: true, values: true, ticks: true, project: true, lOpen: false, lClose: false, lAvg: true, stats: true };
const sbCfg = () => ({ ...SB_DEF, ...(prefs.sbCfg || {}), sessions: (prefs.sbCfg && prefs.sbCfg.sessions) || SB_DEF.sessions });
let SBC = { key: null };
function sessBoxes() { const b1 = B["1m"], C = sbCfg(), key = b1.i + JSON.stringify(C); if (SBC.key === key) return SBC.out; const out = []; SBC = { key, out }; if (b1.i < 0) return out;
  const bars = b1.bars, i = b1.i, groups = {}, order = [];
  for (let k = i; k >= Math.max(0, i - (C.lookback + 2) * 1440); k--) { const d = sessDay(bars[k].t); if (!groups[d]) { if (order.length > C.lookback) break; groups[d] = []; order.push(d); } groups[d].push(bars[k]); }
  for (const d of order.slice(0, C.lookback + 1)) { const xs = groups[d].slice().reverse();
    for (const s of C.sessions) { if (!s.on) continue; const cross = s.start > s.end && s.end !== "00:00", inS = (h) => (s.end === "00:00" ? h >= s.start : cross ? h >= s.start || h < s.end : h >= s.start && h < s.end);
      const ys = xs.filter((x) => inS(lhm(loc(x.t)))); if (!ys.length) continue;
      const hi = Math.max(...ys.map((y) => y.h)), lo = Math.min(...ys.map((y) => y.l)), live = ys[ys.length - 1] === bars[i];
      let tH = false, tL = false; const endT = ys[ys.length - 1].t; for (let k = bars.indexOf(ys[ys.length - 1]) + 1; k > 0 && k <= i; k++) { if (bars[k].h > hi) tH = true; if (bars[k].l < lo) tL = true; if (tH && tL) break; }
      out.push({ ...s, day: d, t0: loc(ys[0].t), t1: loc(endT) + 60, open: ys[0].o, close: ys[ys.length - 1].c, hi, lo, avg: (hi + lo) / 2, live, tH, tL }); } }
  return out; }
function paintSessBoxes(p, g, W0, H) { if (!prefs.ind || !prefs.ind.sbox || p.sec >= 14400) return; const hN = ((prefs.ind && prefs.ind.htfc) || []).length, W = hN ? W0 - (43 + (hN - 1) * 34) : W0; /* KING_SESSLBL: labels stop before the 4h / 1D candles on the right */ const C = sbCfg(), tick = TICK || 0.25, X = (lt) => xOf(p, lt);
  for (const s of sessBoxes()) { const x1 = X(s.t0), x2 = X(s.t1), yh = yOf(p, s.hi), yl = yOf(p, s.lo); if (x1 == null || x2 == null || yh == null || yl == null || x2 < 0 || x1 > W) continue;
    const a = Math.max(0, x1), b = Math.min(W, x2), col = s.color; g.fillStyle = col + "14"; g.fillRect(a, yh, b - a, yl - yh); if (C.border) { g.strokeStyle = col + "99"; g.lineWidth = 1; g.strokeRect(a, yh, b - a, yl - yh); }
    const ln = (price, dash, lab) => { const y = yOf(p, price); if (y == null) return; g.strokeStyle = col + "aa"; g.setLineDash(dash); g.beginPath(); g.moveTo(a, y); g.lineTo(b, y); g.stroke(); g.setLineDash([]); if (C.labels) { g.fillStyle = col; g.fillText(lab + (C.values ? " " + px2(price) : ""), a + 3, y - 3); } };
    if (C.lOpen) ln(s.open, [2, 3], "O"); if (C.lClose && !s.live) ln(s.close, [2, 3], "C"); if (C.lAvg) ln(s.avg, [6, 4], "Avg");
    if (C.project && !s.live) for (const [pr, taken, lab] of [[s.hi, s.tH, "H"], [s.lo, s.tL, "L"]]) { const y = yOf(p, pr); if (y == null || x2 > W) continue; g.strokeStyle = col + (taken ? "40" : "b0"); g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x2, y); g.lineTo(W, y); g.stroke(); g.setLineDash([]);
      if (C.labels) { const t = s.name + " " + lab + (taken ? " ✓" : "") + (C.values ? " " + px2(pr) : ""); g.fillStyle = col + (taken ? "70" : "ee"); g.fillText(t, W - g.measureText(t).width - 6, y - 4); } }
    if (C.stats) { const r = s.hi - s.lo, t = s.name + "  " + r.toFixed(2) + " pts" + (C.ticks ? " · " + Math.round(r / tick) + " ticks" : ""); g.fillStyle = col; g.fillText(t, Math.max(2, Math.min(a + 3, W - g.measureText(t).width - 4)), yh - 4); } } }
function sessDlg() { const C = sbCfg();
  dlg(`<h3>Trading sessions</h3><div class="tiny muted">Times are New York time. A session ending at 00:00 runs to midnight; start after end crosses midnight.</div>
    ${C.sessions.map((s, k) => `<div class="row2 sbrow"><label class="ck"><input type="checkbox" id="sb-on${k}" ${s.on ? "checked" : ""}> <input id="sb-n${k}" value="${esc(s.name)}" maxlength="14" style="width:90px"></label><label>From<input id="sb-a${k}" type="time" value="${s.start}"></label><label>To<input id="sb-z${k}" type="time" value="${s.end}"></label><label>Color<input id="sb-c${k}" type="color" value="${s.color}"></label></div>`).join("")}
    <div class="chips">${[["border", "Box border"], ["stats", "Stats label (range)"], ["ticks", "Range in ticks"], ["project", "Project high / low forward"], ["lOpen", "Open line"], ["lClose", "Close line"], ["lAvg", "Average line"], ["labels", "Level labels"], ["values", "Level values"]].map(([k, n]) => `<label class="ck"><input type="checkbox" id="sb-${k}" ${C[k] ? "checked" : ""}> ${n}</label>`).join("")}</div>
    <label>Lookback (days)<input id="sb-lb" type="number" min="0" max="10" value="${C.lookback}"></label>`, () => {
    const n = { sessions: C.sessions.map((s, k) => ({ name: $("sb-n" + k).value || s.name, start: $("sb-a" + k).value, end: $("sb-z" + k).value, color: $("sb-c" + k).value, on: $("sb-on" + k).checked })), lookback: Math.max(0, Math.min(10, +$("sb-lb").value || 0)) };
    for (const k of ["border", "stats", "ticks", "project", "lOpen", "lClose", "lAvg", "labels", "values"]) n[k] = $("sb-" + k).checked; prefs.sbCfg = n; prefs.ind.sbox = true; savePrefs(); repaintAll(); }); }
/* ---------------- news events (official sources): FOMC decisions 2:00 PM ET (federalreserve.gov), CPI + NFP (jobs report) 8:30 AM ET (BLS archives). ---------------- */
const ECON_CPI = new Set(["2020-10-13", "2020-11-12", "2020-12-10", "2021-01-13", "2021-02-10", "2021-03-10", "2021-04-13", "2021-05-12", "2021-06-10", "2021-07-13", "2021-08-11", "2021-09-14", "2021-10-13", "2021-11-10", "2021-12-10", "2022-01-12", "2022-02-10", "2022-03-10", "2022-04-12", "2022-05-11", "2022-06-10", "2022-07-13", "2022-08-10", "2022-09-13", "2022-10-13", "2022-11-10", "2022-12-13", "2023-01-12", "2023-02-14", "2023-03-14", "2023-04-12", "2023-05-10", "2023-06-13", "2023-07-12", "2023-08-10", "2023-09-13", "2023-10-12", "2023-11-14", "2023-12-12", "2024-01-11", "2024-02-13", "2024-03-12", "2024-04-10", "2024-05-15", "2024-06-12", "2024-07-11", "2024-08-14", "2024-09-11", "2024-10-10", "2024-11-13", "2024-12-11", "2025-01-15", "2025-02-12", "2025-03-12", "2025-04-10", "2025-05-13", "2025-06-11", "2025-07-15", "2025-08-12", "2025-09-11", "2025-10-24", "2025-12-18", "2026-01-13", "2026-02-13", "2026-03-11", "2026-04-10", "2026-05-12", "2026-06-10", "2026-07-14", "2026-08-12", "2026-09-11", "2026-10-14", "2026-11-10"]);
const ECON_NFP = new Set(["2020-10-02", "2020-11-06", "2020-12-04", "2021-01-08", "2021-02-05", "2021-03-05", "2021-04-02", "2021-05-07", "2021-06-04", "2021-07-02", "2021-08-06", "2021-09-03", "2021-10-08", "2021-11-05", "2021-12-03", "2022-01-07", "2022-02-04", "2022-03-04", "2022-04-01", "2022-05-06", "2022-06-03", "2022-07-08", "2022-08-05", "2022-09-02", "2022-10-07", "2022-11-04", "2022-12-02", "2023-01-06", "2023-02-03", "2023-03-10", "2023-04-07", "2023-05-05", "2023-06-02", "2023-07-07", "2023-08-04", "2023-09-01", "2023-10-06", "2023-11-03", "2023-12-08", "2024-01-05", "2024-02-02", "2024-03-08", "2024-04-05", "2024-05-03", "2024-06-07", "2024-07-05", "2024-08-02", "2024-09-06", "2024-10-04", "2024-11-01", "2024-12-06", "2025-01-10", "2025-02-07", "2025-03-07", "2025-04-04", "2025-05-02", "2025-06-06", "2025-07-03", "2025-08-01", "2025-09-05", "2025-11-20", "2025-12-16", "2026-01-09", "2026-02-11", "2026-03-06", "2026-04-03", "2026-05-08", "2026-06-05", "2026-07-02", "2026-08-07", "2026-09-04", "2026-10-02", "2026-11-06"]);
const ECON_FOMC = new Set(["2021-01-27", "2021-03-17", "2021-04-28", "2021-06-16", "2021-07-28", "2021-09-22", "2021-11-03", "2021-12-15", "2022-01-26", "2022-03-16", "2022-05-04", "2022-06-15", "2022-07-27", "2022-09-21", "2022-11-02", "2022-12-14", "2023-02-01", "2023-03-22", "2023-05-03", "2023-06-14", "2023-07-26", "2023-09-20", "2023-11-01", "2023-12-13", "2024-01-31", "2024-03-20", "2024-05-01", "2024-06-12", "2024-07-31", "2024-09-18", "2024-11-07", "2024-12-18", "2025-01-29", "2025-03-19", "2025-05-07", "2025-06-18", "2025-07-30", "2025-09-17", "2025-10-29", "2025-12-10", "2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17", "2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09"]);
// KING_NEWS2 (King, Nov 24): every event carries its impact (high / medium / low) and is colored like a news calendar. CPI, NFP and FOMC come from the official
// release archives above; jobless claims (every Thursday 8:30, Wednesday in a Thanksgiving/Christmas week), ISM manufacturing (1st business day 10:00)
// and ISM services (3rd business day 10:00) follow their fixed publishing rules.
function bizDay(y, m, n) { let d = 0; for (let k = 1; k <= 31; k++) { const dt = new Date(Date.UTC(y, m, k)); if (dt.getUTCMonth() !== m) break; const w = dt.getUTCDay(); if (w === 0 || w === 6) continue; if (m === 0 && k === 1) continue; if (++d === n) return k; } return null; }
function econOn(dayStr) { const out = [], lv = (prefs.ind && prefs.ind.econLv) || {}, ok = (i) => (i === "high" ? lv.high !== false : i === "med" ? lv.med !== false : !!lv.low), add = (hm, name, imp) => ok(imp) && out.push({ hm, name, imp });
  if (ECON_CPI.has(dayStr)) add("08:30", "CPI", "high"); if (ECON_NFP.has(dayStr)) add("08:30", "NFP", "high"); if (ECON_FOMC.has(dayStr)) add("14:00", "FOMC", "high");
  const d = new Date(dayStr + "T12:00:00Z"), y = d.getUTCFullYear(), m = d.getUTCMonth(), dd = d.getUTCDate(), w = d.getUTCDay();
  const thanks = m === 10 && w === 4 && dd >= 22 && dd <= 28, xmasThu = m === 11 && w === 4 && dd === 25, ny = m === 0 && dd === 1;
  if (w === 4 && !thanks && !xmasThu && !ny) add("08:30", "Jobless claims", "med");
  if (w === 3) { const nx = new Date(d.getTime() + 864e5), nm = nx.getUTCMonth(), nd = nx.getUTCDate(); if ((nm === 10 && nd >= 22 && nd <= 28) || (nm === 11 && nd === 25) || (nm === 0 && nd === 1)) add("08:30", "Jobless claims", "med"); }
  if (bizDay(y, m, 1) === dd) add("10:00", "ISM manufacturing", "high"); if (bizDay(y, m, 3) === dd) add("10:00", "ISM services", "med");
  return out; }
const IMPACT = { high: "#e5484d", med: "#e0a100", low: "#d8c33a" };
/* ---------------- SMT divergence (NQ vs ES), each timeframe on its own toggle ----------------
   Swing highs/lows on closed candles only (2 left, 2 right). Bearish SMT: one symbol makes a higher high while the other makes a lower/equal high.
   Bullish SMT: one makes a lower low while the other holds a higher/equal low. Drawn on each chart in its own prices. */
const SMT_TFS = [["1m", 60], ["5m", 300], ["15m", 900], ["1h", 3600], ["4h", 14400], ["1D", 86400]];
const smtCfg = () => { const I = prefs.ind || (prefs.ind = {}); if (!I.smt) I.smt = { "1m": false, "5m": false, "15m": false, "1h": false, "4h": false, "1D": false }; return I.smt; };
const smtOn = () => Object.values(smtCfg()).some(Boolean);
// KING_SMTPANE (King, Nov 28: SMT only showed on the MNQ chart): the partner is whichever loaded symbol trades the other index (MNQ for an MES chart),
// not always the full-size name; MES looked for "NQ", which wasn't loaded, and found nothing.
const smtPartner = (s) => { const d = (INST[s] || INST.NQ).data === "NQ" ? "ES" : "NQ"; const k = Object.keys(X).find((x) => INST[x] && INST[x].data === d && X[x]["1m"] && X[x]["1m"].bars.length); return k || d; };
function smtAgg(S, sec, tEnd) { const b = S["1m"], N = sec >= 86400 ? 45 : 140, from = tEnd - N * sec * (sec >= 86400 ? 1.6 : 1.5); let lo = 0, hi = b.i;
  while (lo < hi) { const m = (lo + hi) >> 1; if (b.bars[m].t < from) lo = m + 1; else hi = m; }
  const out = []; let cur = null; for (let j = lo; j <= b.i; j++) { const x = b.bars[j], k = bucket(loc(x.t), sec); if (!cur || cur.time !== k) { cur = { time: k, h: x.h, l: x.l }; out.push(cur); } else { cur.h = Math.max(cur.h, x.h); cur.l = Math.min(cur.l, x.l); } }
  out.pop(); return out; }   // drop the forming candle: no lookahead
const SMTC = {};
function smtFind(tf, sec) { const P = X[smtPartner(sym)]; if (!P || B["1m"].i < 0) return []; const key = sym + tf + B["1m"].i + ":" + P["1m"].i; if (SMTC[sym + tf] && SMTC[sym + tf].key === key) return SMTC[sym + tf].out;
  const tEnd = B["1m"].bars[B["1m"].i].t, A = smtAgg(B, sec, tEnd), Q = smtAgg(P, sec, tEnd), qm = new Map(Q.map((c, k) => [c.time, k])), out = [];
  const near = (t, f) => { const k = qm.get(t); if (k == null) return null; let v = Q[k][f]; for (const d of [-1, 1]) { const z = Q[k + d]; if (z) v = f === "h" ? Math.max(v, z.h) : Math.min(v, z.l); } return v; };
  for (const [f, cmp] of [["h", (a, b) => a > b], ["l", (a, b) => a < b]]) { const piv = [];
    for (let k = 2; k < A.length - 2; k++) { const v = A[k][f]; if (cmp(v, A[k - 1][f]) && cmp(v, A[k - 2][f]) && !cmp(A[k + 1][f], v) && !cmp(A[k + 2][f], v)) piv.push(k); }
    for (let n = Math.max(1, piv.length - 6); n < piv.length; n++) { const k1 = piv[n - 1], k2 = piv[n]; if (k2 - k1 > 40) continue;
      const a1 = A[k1][f], a2 = A[k2][f], p1 = near(A[k1].time, f), p2 = near(A[k2].time, f); if (p1 == null || p2 == null) continue;
      const aExt = cmp(a2, a1), pExt = cmp(p2, p1); if (aExt !== pExt) out.push({ f, t1: A[k1].time, v1: a1, t2: A[k2].time, v2: a2, pv1: p1, pv2: p2, bear: f === "h", leader: aExt ? sym : smtPartner(sym) }); } }
  SMTC[sym + tf] = { key, out }; return out; }
function paintSmt(p, g, W, H) { if (!smtOn()) return; const C = smtCfg();
  for (const [tf, sec] of SMT_TFS) { if (!C[tf] || sec < p.sec) continue;
    const own = smtFind(tf, sec), seen = new Set(own.map((z) => z.f + z.t1 + ":" + z.t2)), other = (withSym(smtPartner(sym), () => smtFind(tf, sec)) || []).filter((z) => !seen.has(z.f + z.t1 + ":" + z.t2)).map((z) => ({ ...z, v1: z.pv1, v2: z.pv2 }));   // KING_SMTBOTH: the divergence shows on both charts of the pair, each in its own prices   // KING_SMTBOTH: the divergence shows on both charts of the pair, each in its own prices
    const all = own.concat(other); if (prefs.ind && prefs.ind.smt2) { for (const a of all) for (const b of all) if (a !== b && a.f === b.f && a.t2 === b.t1) {   // KING_SMT2: two divergences in a row = double SMT
        const x1 = xOf(p, a.t1), x2 = xOf(p, b.t2 + Math.max(0, sec - p.sec)), y1 = yOf(p, a.v1), y2 = yOf(p, b.v2); if (x1 == null || x2 == null || y1 == null || y2 == null) continue; const col = kCol(a.bear ? prefs.dn : prefs.up);
        g.save(); g.strokeStyle = col; g.lineWidth = 3; g.globalAlpha = 0.35; g.beginPath(); g.moveTo(x1, y1); g.lineTo(xOf(p, a.t2) ?? x1, yOf(p, a.v2) ?? y1); g.lineTo(x2, y2); g.stroke(); g.globalAlpha = 1; g.font = "700 11px Geist, sans-serif"; g.fillStyle = col; g.fillText("Double SMT " + tf, x2 + 6, y2 + (a.bear ? -6 : 14)); g.restore(); } }
    for (const z of all) { const x1 = xOf(p, z.t1), x2 = xOf(p, z.t2 + Math.max(0, sec - p.sec)), y1 = yOf(p, z.v1), y2 = yOf(p, z.v2); if (x1 == null || x2 == null || y1 == null || y2 == null || x2 < 0) continue;
      const col = z.bear ? prefs.dn : prefs.up; g.save(); g.strokeStyle = kCol(col); g.fillStyle = kCol(col); g.lineWidth = 1.6; g.setLineDash([]); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      for (const [x, y] of [[x1, y1], [x2, y2]]) { g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); }
      g.font = "600 10.5px Geist, sans-serif"; const tx = `SMT ${tf}`, tw = g.measureText(tx).width, lx = (x1 + x2) / 2 - tw / 2 - 5, ly = (y1 + y2) / 2 + (z.bear ? -18 : 6);
      g.fillStyle = kReadable("#ffffff") === "#141414" ? "rgba(255,255,255,.92)" : "rgba(11,11,16,.85)"; g.fillRect(lx, ly, tw + 10, 15); g.fillStyle = kCol(col); g.fillText(tx, lx + 5, ly + 11); g.restore(); } } }
function paintEcon(p, g, W, H) { if (prefs.ind && prefs.ind.econ === false) return; const c = p.candles; if (c.length < 2 || p.sec >= 86400) return; const ts = p.chart.timeScale();
  const d0 = Math.floor(c[0].time / 86400), d1 = Math.floor(c[c.length - 1].time / 86400) + 1, last = c[c.length - 1].time;
  for (let d = d0; d <= d1; d++) { const ds = new Date(d * 86400000).toISOString().slice(0, 10); const evs = econOn(ds); for (const [ei, e] of evs.entries()) { const [h, m] = e.hm.split(":").map(Number), lt = d * 86400 + h * 3600 + m * 60;
      let x = xOf(p, lt); if (x == null && lt > last) x = ts.logicalToCoordinate(c.length - 1 + (lt - last) / p.sec); if (x == null || x < 0 || x > W) continue;
      const col = kCol(IMPACT[e.imp] || IMPACT.high); g.save(); g.strokeStyle = col; g.setLineDash([3, 4]); g.lineWidth = 1; g.beginPath(); g.moveTo(x, 18); g.lineTo(x, H); g.stroke(); g.setLineDash([]);
      g.font = "600 10.5px Geist, sans-serif"; const tw = g.measureText(e.name).width, oy = evs.slice(0, ei).filter((z) => z.hm === e.hm).length * 18; g.fillStyle = col; g.beginPath(); g.roundRect(x - tw / 2 - 6, 2 + oy, tw + 12, 16, 4); g.fill(); g.fillStyle = e.imp === "high" ? "#fff" : "#1a1400"; g.fillText(e.name, x - tw / 2, 14 + oy); g.restore(); } } }
function paintStudies(p, g, W, H) { const ps = paneSym(p); if (ps !== sym) return withSym(ps, () => paintStudies(p, g, W, H)); try { paintEcon(p, g, W, H); } catch (e) {} try { paintSmt(p, g, W, H); } catch (e) {}
  if (!prefs.ind || p.sec >= 86400 || !p.candles.length) return; const S = studies(), ts = p.chart.timeScale();
  const X = (lt) => { const x = xOf(p, lt); return x == null ? 0 : Math.max(0, x); };
  g.save(); g.font = "500 10.5px Geist, sans-serif"; paintSessBoxes(p, g, W, H); const used = [], hN = (S.htf || []).length, LW = hN ? W - (16 + hN * 40) : W;
  for (const z of S.h4) { if (p.sec >= 14400) break; const x1 = X(z.t), x2 = Math.min(W, X(z.t + 14400) || W), y1 = yOf(p, z.h), y2 = yOf(p, z.l); if (y1 == null || y2 == null || x2 <= x1) continue;
    g.strokeStyle = z.c >= z.o ? UPC(.35) : DNC(.35); g.lineWidth = 1; g.setLineDash([]); g.strokeRect(x1, y1, x2 - x1, y2 - y1);
    const yo = yOf(p, z.o), yc = yOf(p, z.c); if (yo != null && yc != null) { g.fillStyle = z.c >= z.o ? UPC(.06) : DNC(.06); g.fillRect(x1, Math.min(yo, yc), x2 - x1, Math.abs(yo - yc)); } }
  for (const z of S.gaps) { const y1 = yOf(p, z.top), y2 = yOf(p, z.bot); if (y1 == null || y2 == null) continue; const x1 = X(z.t0), x2 = z.t1 ? Math.min(W, X(z.t1)) : W; if (x2 <= x1) continue;
    const up = z.dir > 0, a1 = z.t1 ? 0.045 : z.ob ? 0.07 : 0.09; g.fillStyle = up ? UPC(a1) : DNC(a1); g.fillRect(x1, Math.min(y1, y2), x2 - x1, Math.abs(y2 - y1));
    if (z.inv || z.ob) { g.strokeStyle = up ? UPC(.5) : DNC(.5); g.setLineDash(z.ob ? [] : [4, 3]); g.strokeRect(x1, Math.min(y1, y2), x2 - x1, Math.abs(y2 - y1)); g.setLineDash([]); }
    { const lx = x1 + 4; let ly = Math.min(y1, y2) + 11; const lw = g.measureText(z.label).width; while (used.some((u) => Math.abs(u[1] - ly) < 11 && lx < u[0] + u[2] + 6 && u[0] < lx + lw + 6)) ly += 12; used.push([lx, ly, lw]);
      g.fillStyle = kCol(up ? prefs.zUp || prefs.up : prefs.zDn || prefs.dn, z.t1 ? 0.55 : 0.95); g.fillText(z.label, lx, ly); } }
  for (const l of S.levels) { const y = yOf(p, l.price); if (y == null || y < 0 || y > H) continue; const x1 = xOf(p, l.t0); if (x1 == null || x1 > LW) continue; const c = kCol(l.col);
    g.strokeStyle = c; g.lineWidth = 1; g.setLineDash(l.dash || [5, 4]); g.beginPath(); g.moveTo(Math.max(0, x1), y); g.lineTo(LW, y); g.stroke(); g.setLineDash([]);
    const tw = g.measureText(l.label).width, lx = LW - tw - 6; let ly = y - 4; while (used.some((u) => Math.abs(u[1] - ly) < 11 && lx < u[0] + u[2] + 6 && u[0] < lx + tw + 6)) ly -= 12; used.push([lx, ly, tw]); g.fillStyle = c; g.fillText(l.label, lx, ly); }
  for (const z of S.zones || []) { const y1 = yOf(p, z.top), y2 = yOf(p, z.bot), x1 = xOf(p, z.t0); if (y1 == null || y2 == null || x1 == null || x1 > LW) continue; const c = kCol(z.col);
    g.fillStyle = _rgba(c.startsWith("#") ? c : "#888888", 0.08); try { g.fillStyle = c.replace(/[\d.]+\)$/, "0.10)"); } catch (e) {} g.fillRect(Math.max(0, x1), Math.min(y1, y2), LW - Math.max(0, x1), Math.max(1, Math.abs(y2 - y1)));
    g.strokeStyle = c; g.setLineDash([3, 3]); g.strokeRect(Math.max(0, x1) + 0.5, Math.min(y1, y2) + 0.5, LW - Math.max(0, x1) - 1, Math.max(1, Math.abs(y2 - y1))); g.setLineDash([]); g.fillStyle = c; g.fillText(z.label, Math.max(0, x1) + 4, Math.min(y1, y2) - 3); }
  for (const m of S.marks || []) { const x = xOf(p, m.t), y = yOf(p, m.price), yl = yOf(p, m.lvl); if (x == null || y == null || x > LW) continue; const c = kCol(m.dir > 0 ? prefs.up : prefs.dn);
    g.fillStyle = c; g.beginPath(); const ty = m.dir > 0 ? y + 8 : y - 8; g.moveTo(x, ty + (m.dir > 0 ? -6 : 6)); g.lineTo(x - 6, ty + (m.dir > 0 ? 5 : -5)); g.lineTo(x + 6, ty + (m.dir > 0 ? 5 : -5)); g.closePath(); g.fill();
    if (yl != null) { g.strokeStyle = c; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x - 30, yl); g.lineTo(x + 30, yl); g.stroke(); g.setLineDash([]); }
    const tw = g.measureText(m.label).width; g.fillText(m.label, Math.min(LW - tw - 4, x + 8), m.dir > 0 ? y + 22 : y - 14); }
  if (Array.isArray(S.amd)) for (const Z of S.amd) { const A = Z.a, x1 = xOf(p, A.t0), x2 = xOf(p, A.t1), yh = yOf(p, A.hi), yl = yOf(p, A.lo); if (x1 == null || x2 == null || yh == null || yl == null) continue;   // KING_AMD2
    const c = kCol("rgba(110,120,140,.9)"); g.save(); g.strokeStyle = c; g.setLineDash([4, 3]); g.strokeRect(x1, yh, x2 - x1, yl - yh); g.setLineDash([]); g.font = "700 12px Geist, sans-serif"; g.fillStyle = c;
    g.fillText("A " + Z.nm, x1 + 4, yh - 5);
    if (Z.m) { const mx = xOf(p, Z.m.t), my = yOf(p, Z.m.price), mc = kCol(Z.m.dir > 0 ? prefs.up : prefs.dn); if (mx != null && my != null) { g.fillStyle = mc; g.beginPath(); g.arc(mx, my, 3, 0, 7); g.fill(); g.fillText("M", mx - 4, Z.m.dir > 0 ? my + 18 : my - 8); } }
    if (Z.d) { const dx = xOf(p, Z.d.t), dy = yOf(p, Z.d.price); if (dx != null && dy != null) { g.fillStyle = kCol(Z.m.dir > 0 ? prefs.up : prefs.dn); g.fillText("D", dx + 4, Z.m.dir > 0 ? dy - 8 : dy + 18); } }
    else if (Z.m) { g.font = "500 11px Geist, sans-serif"; g.fillStyle = c; g.fillText("waiting for D", Math.min(LW - 90, (xOf(p, Z.m.t) || x2) + 10), Z.m.dir > 0 ? yh - 5 : yl + 14); }
    g.restore(); }
  // contract roll marker: data switches contracts on the session after quarterly expiry (3rd Friday of Mar/Jun/Sep/Dec), so a price gap there is the roll, not a move
  if (p.sec < 86400) { const vr = ts.getVisibleLogicalRange(); if (vr && p.candles.length) { const a0 = p.candles[Math.max(0, Math.floor(vr.from))], a1 = p.candles[Math.min(p.candles.length - 1, Math.ceil(vr.to))];
    if (a0 && a1) for (let y = new Date(a0.time * 1000).getUTCFullYear(); y <= new Date(a1.time * 1000).getUTCFullYear(); y++) for (const m of [2, 5, 8, 11]) { const f = new Date(Date.UTC(y, m, 1)), fri = 1 + ((5 - f.getUTCDay() + 7) % 7) + 14, rt = Date.UTC(y, m, fri) / 1000 + 2 * 86400 + 18 * 3600;
      if (rt < a0.time || rt > a1.time + p.sec) continue; const x = xOf(p, rt); if (x == null) continue; g.strokeStyle = "rgba(255,198,92,.45)"; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); g.setLineDash([]); g.fillStyle = "rgba(255,198,92,.8)"; g.fillText("contract roll", x + 4, 14); g.fillText("expiry (thin data)", X(rt - 2 * 86400 - 18 * 3600 + 9.5 * 3600) + 4, 26); } } }
  (S.htf || []).forEach((P, k) => { const n = S.htf.length, x = W - 24 - (n - 1 - k) * 40, yh = yOf(p, P.h), yl = yOf(p, P.l), yo = yOf(p, P.o), yc = yOf(p, P.c); if ([yh, yl, yo, yc].some((v) => v == null)) return;   // KING_PO3FIX (King, Nov 24: "PO3 looks weird"): clean candles, no grey box
    const up = P.c >= P.o, col = up ? prefs.up : prefs.dn, top = Math.min(yo, yc), hh = Math.max(1.5, Math.abs(yo - yc));
    g.strokeStyle = kCol(col); g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, Math.min(yh, yl)); g.lineTo(x, Math.max(yh, yl)); g.stroke();
    g.fillStyle = col; g.fillRect(x - 9, top, 18, hh); g.strokeStyle = kCol(col); g.lineWidth = 1; g.strokeRect(x - 9 + 0.5, top + 0.5, 17, hh - 1);
    g.strokeStyle = kCol("rgba(120,130,145,.9)"); g.setLineDash([2, 2]); g.beginPath(); g.moveTo(x - 15, yo); g.lineTo(x + 15, yo); g.stroke(); g.setLineDash([]);
    g.font = "600 10.5px Geist, sans-serif"; g.fillStyle = kReadable("#5b6472"); g.fillText(P.tf, x - g.measureText(P.tf).width / 2, Math.min(yh, yl) - 6); });
  if (S.po3) { const P = S.po3, x = W - 26, yh = yOf(p, P.h), yl = yOf(p, P.l), yo = yOf(p, P.o), yc = yOf(p, P.c); if ([yh, yl, yo, yc].every((v) => v != null)) {
      const up = P.c >= P.o; g.strokeStyle = up ? UPC(.8) : DNC(.8); g.fillStyle = up ? UPC(.22) : DNC(.22);
      g.beginPath(); g.moveTo(x, yh); g.lineTo(x, yl); g.stroke(); g.fillRect(x - 7, Math.min(yo, yc), 14, Math.max(1, Math.abs(yo - yc))); g.strokeRect(x - 7, Math.min(yo, yc), 14, Math.max(1, Math.abs(yo - yc)));
      g.fillStyle = kReadable("rgba(200,210,225,.6)"); g.fillText("D", x - 3, yh - 5); } }
  g.restore();
}
/* fix 6: everything we draw lives INSIDE the chart's own render pass (series primitives), so shading, studies and drawings move with the candles on every drag/zoom frame instead of trailing behind. */
function drawShade(p, g, W, H) {
    if (prefs.waifu || prefs.skin) try { waifuPaint(p, g, W, H); } catch (e) {}   // KING_WAIFU: backdrop + picture candles sit under the wicks, lines and drawings
    { const C = csG(); if (C.brk && p.sec < 86400 && p.candles.length) { const ts = p.chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (vr) { g.save(); g.strokeStyle = _rgba(C.brkc, 0.55); g.setLineDash([4, 4]); g.lineWidth = 1;   // KING_CS2: session breaks at 18:00 NY
      const from = Math.max(1, Math.floor(vr.from)), to = Math.min(p.candles.length - 1, Math.ceil(vr.to)), dn = (t) => Math.floor((t - 18 * 3600) / 86400);
      for (let k = from; k <= to; k++) if (dn(p.candles[k].time) !== dn(p.candles[k - 1].time)) { const x = ts.logicalToCoordinate(k); if (x != null) { g.beginPath(); g.moveTo(Math.round(x - (ts.options().barSpacing || 6) / 2) + 0.5, 0); g.lineTo(Math.round(x - (ts.options().barSpacing || 6) / 2) + 0.5, H); g.stroke(); } }
      g.restore(); } } }
    if (prefs.sess && p.sec < 14400 && p.candles.length) {
      const ts = p.chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (vr) { let s0 = null; const from = Math.max(0, Math.floor(vr.from)), to = Math.min(p.candles.length - 1, Math.ceil(vr.to));
        g.fillStyle = "rgba(122,167,255,.04)";
        for (let k = from; k <= to + 1; k++) { const c = p.candles[k], inS = c && lhm(c.time) >= "09:30" && lhm(c.time) < "16:00";
          if (inS && s0 == null) s0 = k; if ((!inS || k === to + 1) && s0 != null) { const x1 = ts.logicalToCoordinate(s0) - 0.5 * (ts.logicalToCoordinate(s0 + 1) - ts.logicalToCoordinate(s0)), x2 = ts.logicalToCoordinate(k) - 0.5 * (ts.logicalToCoordinate(k + 1) - ts.logicalToCoordinate(k)); if (x1 != null && x2 != null) g.fillRect(x1, 0, x2 - x1, H); s0 = null; } } } }
    // KING_BOXUNDER: trade-box fills sit under the candles (like TradingView); lines + labels stay on top
    if (!prefs.hideDraw) for (const d of drawings) { if ((d.type !== "long" && d.type !== "short") || !(d.pane === p.i || (SHARED.includes(d.type) && paneSym(d.pane) === paneSym(p)))) continue;
      try { posFill(p, g, d, W); } catch (e) {} }
    if (prefs.waifu) try { waifuSkins(p, g, W); } catch (e) {}
    { const P_ = csG().paint; if (P_ && !prefs.waifu) try { candlePaint(p, g, W, P_); } catch (e) {} }   // KING_CANDLESKIN
}
function posFill(p, g, d, W) { const x1 = xOf(p, d.a.t), x2 = xOf(p, d.b.t), xa = x1 ?? 0, xb = x2 ?? W, ye = yOf(p, d.entry), ys = yOf(p, d.sl), yt = yOf(p, d.tp); if (ye == null || ys == null || yt == null) return;
  const live = d.state === "armed" || d.state === "filled", done = d.state === "done", zA = prefs.zA || 0, a = zA ? (done ? zA * .3 : zA) : done ? 0.06 : live ? 0.22 : 0.14;
  g.fillStyle = UPC(a); g.fillRect(xa, Math.min(ye, yt), xb - xa, Math.abs(yt - ye)); g.fillStyle = DNC(a); g.fillRect(xa, Math.min(ye, ys), xb - xa, Math.abs(ys - ye)); }
function drawOverlay(p, g, W, H) {
    try { paintStudies(p, g, W, H); } catch (e) {}
    const all = prefs.hideDraw ? [] : drawings.filter((d) => d.pane === p.i || (SHARED.includes(d.type) && paneSym(d.pane) === paneSym(p)));
    if (pend && pend.pane === p.i && pend.b) all.push({ ...pend.d, b: pend.b, preview: true });
    p._ax = null; for (const d of all) { try { drawOne(p, g, d, W, H); } catch (e) {} }
    const k = p._ax ? p._ax.join(",") : ""; if (k !== (p._axK || "")) { p._axK = k; setTimeout(() => axisSync(p), 0); }
}
class OverlayPrim {
  constructor(p) { const view = (z, fn) => ({ zOrder: () => z, renderer: () => ({ draw: (t) => t.useMediaCoordinateSpace(({ context, mediaSize }) => { try { context.save(); fn(p, context, mediaSize.width, mediaSize.height); context.restore(); } catch (e) {} }) }) });
    this.views = [view("bottom", drawShade), view("top", drawOverlay)]; }
  attached({ requestUpdate }) { this.req = requestUpdate; } detached() { this.req = null; } paneViews() { return this.views; } updateAllViews() {}
}
function paint(p) {   // data speed: Fast = every frame, Balanced ~30 fps, Lite ~10 fps
  if (p && !p.dead && !p._csT) p._csT = setTimeout(() => { p._csT = 0; try { csLines(p); } catch (e) {} }, 250);
  if (!p || p.dead) return; const gap = { balanced: 33, lite: 100 }[prefs.speed] || 0; if (gap) { const w = gap - (performance.now() - (p.lastPaint || 0)); if (w > 0) { if (!p.pt) p.pt = setTimeout(() => { p.pt = 0; paint(p); }, w); return; } p.lastPaint = performance.now(); }
  if (!p.prim) { p.prim = new OverlayPrim(p); p.series.attachPrimitive(p.prim); if (p.cv) { const g = p.cv.getContext("2d"); g.clearRect(0, 0, p.cv.width, p.cv.height); } }
  if (p.dead) return; try { p.prim.req && p.prim.req(); } catch (e) {}
}
function drawOne(p, g, d, W, H) {
  const on = (sel && sel.id === d.id) || (hov && hov.id === d.id); g.lineWidth = (d.w || 1.4) + (on ? 0.6 : 0); g.font = "11px Geist, sans-serif"; g.setLineDash([]);
  const gold = d.color || "#2962ff", blue = "rgba(122,167,255,.95)"; g.strokeStyle = gold; g.fillStyle = gold;
  const DASH = { dash: [7, 5], dot: [2, 4] }; if (DASH[d.dash] && !["long", "short", "measure"].includes(d.type)) g.setLineDash(DASH[d.dash]);
  if (d.label && !["long", "short", "measure", "text"].includes(d.type)) { const lx = d.type === "hline" ? 8 : Math.min(xOf(p, d.a.t) ?? 0, xOf(p, d.b.t) ?? W), ly = Math.min(yOf(p, d.a.p) ?? 0, yOf(p, d.b.p) ?? yOf(p, d.a.p) ?? 0); g.save(); g.setLineDash([]); g.font = "600 11px Geist, sans-serif"; const lw = g.measureText(d.label).width + 12, bx = lx + 4, by = ly - 22; g.fillStyle = gold; g.globalAlpha = 0.92; g.beginPath(); (g.roundRect ? g.roundRect(bx, by, lw, 17, 4) : g.rect(bx, by, lw, 17)); g.fill(); g.globalAlpha = 1; g.fillStyle = kReadable("#fff", gold); g.fillText(d.label, bx + 6, by + 12.5); g.restore(); }   // KING_TOOLRAIL: label as a pill
  const x1 = xOf(p, d.a.t), y1 = yOf(p, d.a.p), x2 = xOf(p, d.b.t), y2 = yOf(p, d.b.p); if (y1 == null) return;
  if (on && !d.preview && !["long", "short", "measure", "text", "vline"].includes(d.type)) p._ax = d.type === "hline" || d.type === "hray" ? [d.a.p] : [d.a.p, d.b.p];   // KING_AXISLBL
  if (sel && sel.id === d.id && !d.label && ["trend", "ray", "arrow"].includes(d.type) && x2 != null && y2 != null && Math.hypot(x2 - x1, y2 - y1) > 60) { const mx = (x1 + x2) / 2, my = (y1 + y2) / 2; let an = Math.atan2(y2 - y1, x2 - x1); if (an > Math.PI / 2) an -= Math.PI; if (an < -Math.PI / 2) an += Math.PI;
    g.save(); g.translate(mx, my); g.rotate(an); g.font = "500 11.5px Geist, sans-serif"; g.fillStyle = kReadable(/^#|^rgb/.test(d.color || "") ? d.color : "#2962ff"); g.globalAlpha = 0.85; g.textAlign = "center"; g.fillText("+ Add text", 0, -7); g.restore(); d._addAt = [mx, my]; } else d._addAt = null;   // KING_ADDTEXT
  const dot = (x, y) => { if (on && x != null && y != null) { g.save(); g.setLineDash([]); g.beginPath(); g.arc(x, y, 5, 0, 7); g.fillStyle = "#ffffff"; g.fill(); g.strokeStyle = /^#|^rgb/.test(gold) ? gold : "#2962ff"; g.lineWidth = 1.6; g.stroke(); g.restore(); g.strokeStyle = gold; g.fillStyle = gold; } };
  if (d.type === "measure") { if (x1 == null || x2 == null || y2 == null) return; const up = d.b.p >= d.a.p; g.fillStyle = up ? UPC(.13) : DNC(.13);
    g.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); const pts = d.b.p - d.a.p, bars = Math.round((d.b.t - d.a.t) / p.sec);
    g.fillStyle = kReadable("#e6eaf0"); g.fillText(`${pts >= 0 ? "+" : ""}${pts.toFixed(2)} pts · ${money(Math.abs(pts) * inst.pt)}/lot · ${(Math.abs(pts) / (prefs.slPts || 1)).toFixed(2)}R · ${bars} bars`, Math.min(x1, x2) + 4, Math.min(y1, y2) - 6); return; }
  if (d.type === "trend" || d.type === "ray") { if (x1 == null || x2 == null || y2 == null) return; let ex = x2, ey = y2;
    if (d.type === "ray" && x2 !== x1) { const k = ((x2 > x1 ? W : 0) - x1) / (x2 - x1); if (k > 1) { ex = x1 + (x2 - x1) * k; ey = y1 + (y2 - y1) * k; } }
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(ex, ey); g.stroke(); dot(x1, y1); dot(x2, y2); return; }
  if (d.type === "arrow") { if (x1 == null || x2 == null || y2 == null) return; const an = Math.atan2(y2 - y1, x2 - x1), L = 11;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2 - L * Math.cos(an - 0.45), y2 - L * Math.sin(an - 0.45)); g.lineTo(x2 - L * Math.cos(an + 0.45), y2 - L * Math.sin(an + 0.45)); g.closePath(); g.fill(); dot(x1, y1); dot(x2, y2); return; }
  if (d.type === "channel") { if (x1 == null || x2 == null || y2 == null) return; const o = chOff(d), u1 = yOf(p, d.a.p + o), u2 = yOf(p, d.b.p + o), m1 = yOf(p, d.a.p + o / 2), m2 = yOf(p, d.b.p + o / 2); if (u1 == null || u2 == null) return;
    const rc = /^#[0-9a-f]{6}$/i.test(d.color || "") ? d.color : "#7aa7ff"; g.fillStyle = rc + Math.round(((d.fill ?? 8) / 100) * 255).toString(16).padStart(2, "0"); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(x2, u2); g.lineTo(x1, u1); g.closePath(); g.fill();
    g.strokeStyle = gold; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.moveTo(x1, u1); g.lineTo(x2, u2); g.stroke(); g.save(); g.setLineDash([4, 4]); g.globalAlpha = 0.6; g.beginPath(); g.moveTo(x1, m1); g.lineTo(x2, m2); g.stroke(); g.restore();
    dot(x1, y1); dot(x2, y2); dot((x1 + x2) / 2, (u1 + u2) / 2); return; }
  if (d.type === "pitchfork") { const c = d.c || { t: d.b.t + p.sec * 10, p: d.a.p - (d.b.p - d.a.p) * 0.6 }, x3 = xOf(p, c.t), y3 = yOf(p, c.p); if (x1 == null || x2 == null || y2 == null || x3 == null || y3 == null) return;
    const mx = (x2 + x3) / 2, my = (y2 + y3) / 2, dx = mx - x1, dy = my - y1; if (Math.abs(dx) < 1) return; const k = dy / dx, ext = (x0, y0) => [W, y0 + k * (W - x0)];
    const rc = /^#[0-9a-f]{6}$/i.test(d.color || "") ? d.color : "#7aa7ff", [ex2, ey2] = ext(x2, y2), [ex3, ey3] = ext(x3, y3), [emx, emy] = ext(x1, y1);
    g.fillStyle = rc + Math.round(((d.fill ?? 8) / 100) * 255).toString(16).padStart(2, "0"); g.beginPath(); g.moveTo(x2, y2); g.lineTo(ex2, ey2); g.lineTo(ex3, ey3); g.lineTo(x3, y3); g.closePath(); g.fill();
    g.strokeStyle = gold; g.beginPath(); g.moveTo(x1, y1); g.lineTo(emx, emy); g.moveTo(x2, y2); g.lineTo(ex2, ey2); g.moveTo(x3, y3); g.lineTo(ex3, ey3); g.stroke();
    g.save(); g.setLineDash([3, 4]); g.globalAlpha = 0.6; g.beginPath(); g.moveTo(x2, y2); g.lineTo(x3, y3); g.stroke(); g.restore(); dot(x1, y1); dot(x2, y2); dot(x3, y3); return; }
  if (d.type === "fibext") { if (x1 == null || y2 == null) return; const xa = Math.min(x1, x2 ?? x1);
    g.save(); g.setLineDash([3, 4]); g.globalAlpha = 0.6; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2 ?? x1, y2); g.stroke(); g.restore();
    for (const [f, lab] of FIBX) { const pr = d.a.p + (d.b.p - d.a.p) * f, y = yOf(p, pr); if (y == null) continue; g.strokeStyle = f === 1.618 || f === 1.272 ? blue : f === 1 || f === 0 ? "rgba(255,255,255,.6)" : "rgba(255,206,120,.55)"; g.setLineDash(f === 0 || f === 1 ? [] : [4, 4]);
      g.beginPath(); g.moveTo(xa, y); g.lineTo(W, y); g.stroke(); g.setLineDash([]); g.fillStyle = g.strokeStyle; g.fillText(`${lab}  ${px2(pr)}`, xa + 4, y - 3); }
    g.strokeStyle = gold; dot(x1, y1); dot(x2, y2); return; }
  if (d.type === "prange" || d.type === "drange") { if (x1 == null || x2 == null || y2 == null) return; const v = d.type === "prange", up = d.b.p >= d.a.p;
    g.fillStyle = v ? (up ? UPC(.10) : DNC(.10)) : "rgba(122,167,255,.10)"; g.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    g.strokeStyle = v ? (up ? prefs.up : prefs.dn) : "#7aa7ff"; g.beginPath(); if (v) { const xm = (x1 + x2) / 2; g.moveTo(xm, y1); g.lineTo(xm, y2); } else { const ym = (y1 + y2) / 2; g.moveTo(x1, ym); g.lineTo(x2, ym); } g.stroke();
    const pts = d.b.p - d.a.p, secs = Math.abs(d.b.t - d.a.t), bars = Math.round(secs / p.sec), dur = secs >= 86400 ? (secs / 86400).toFixed(1) + "d" : secs >= 3600 ? Math.floor(secs / 3600) + "h " + Math.round((secs % 3600) / 60) + "m" : Math.round(secs / 60) + "m";
    const txt = v ? `${pts >= 0 ? "+" : ""}${pts.toFixed(2)} pts · ${((pts / d.a.p) * 100).toFixed(2)}% · ${money(Math.abs(pts) * inst.pt)}/lot` : `${bars} bars · ${dur}`;
    g.font = "600 11px Geist, sans-serif"; const tw = g.measureText(txt).width, tx = (x1 + x2) / 2 - tw / 2 - 6, ty = (v ? Math.min(y1, y2) : Math.max(y1, y2)) + (v ? -22 : 6);
    g.fillStyle = "rgba(12,16,22,.88)"; g.fillRect(tx, ty, tw + 12, 17); g.fillStyle = "#e6eaf0"; g.fillText(txt, tx + 6, ty + 12); dot(x1, y1); dot(x2, y2); return; }
  if (d.type === "ellipse") { if (x1 == null || x2 == null || y2 == null) return; const rc = /^#[0-9a-f]{6}$/i.test(d.color || "") ? d.color : "#7aa7ff";
    g.beginPath(); g.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, 7); g.fillStyle = rc + Math.round(((d.fill ?? 10) / 100) * 255).toString(16).padStart(2, "0"); g.fill(); g.strokeStyle = d.color || rc; g.stroke(); dot(x1, y1); dot(x2, y2); return; }
  if (d.type === "hline") { g.beginPath(); g.moveTo(0, y1); g.lineTo(W, y1); g.stroke(); g.fillStyle = kReadable(g.strokeStyle); g.fillText(px2(d.a.p), W - 60, y1 - 4); return; }
  if (d.type === "hray") { if (x1 == null) return; g.beginPath(); g.moveTo(x1, y1); g.lineTo(W, y1); g.stroke(); dot(x1, y1); return; }
  if (d.type === "vline") { if (x1 == null) return; g.beginPath(); g.moveTo(x1, 0); g.lineTo(x1, H); g.stroke(); return; }
  if (d.type === "text") { if (x1 == null || d._ed) return; g.font = "600 12px Geist, sans-serif"; g.fillStyle = kReadable(d.color || "#e6eaf0"); g.fillText(d.text, x1, y1); return; }   // KING_CONTRAST
  if (d.type === "rect") { if (x1 == null || x2 == null || y2 == null) return; const rc = /^#[0-9a-f]{6}$/i.test(d.color || "") ? d.color : "#7aa7ff"; g.fillStyle = rc + Math.round(((d.fill ?? 10) / 100) * 255).toString(16).padStart(2, "0"); g.strokeStyle = d.color ? rc : blue;
    g.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); g.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); dot(x1, y1); dot(x2, y2); return; }
  if (d.type === "fib") { if (y2 == null) return; const xa = Math.min(x1 ?? 0, x2 ?? W);
    for (const [f, lab] of fibList()) { const pr = d.b.p + (d.a.p - d.b.p) * f, y = yOf(p, pr); if (y == null) continue;
      g.strokeStyle = [0.79, 0.62, 0.705].includes(f) ? blue : f === 0.5 ? "rgba(255,255,255,.6)" : "rgba(255,206,120,.55)"; g.setLineDash(f === 0 || f === 1 ? [] : [4, 4]);
      g.beginPath(); g.moveTo(xa, y); g.lineTo(W, y); g.stroke(); g.setLineDash([]); g.fillStyle = g.strokeStyle; g.fillText(`${lab}  ${px2(pr)}`, xa + 4, y - 3); }
    g.strokeStyle = gold; dot(x1, y1); dot(x2, y2); return; }
  if (d.type === "long" || d.type === "short") {
    const xa = x1 ?? 0, xb = x2 ?? W, ye = yOf(p, d.entry), ys = yOf(p, d.sl), yt = yOf(p, d.tp); if (ye == null || ys == null || yt == null) return;
    const live = d.state === "armed" || d.state === "filled", done = d.state === "done";
    if (d.preview) posFill(p, g, d, W);   // fills are drawn under the candles in drawShade (KING_BOXUNDER); preview while placing stays on top
    g.strokeStyle = live ? "#fff" : "rgba(255,255,255,.6)"; g.setLineDash(d.state === "armed" ? [6, 4] : []); g.beginPath(); g.moveTo(xa, ye); g.lineTo(xb, ye); g.stroke(); g.setLineDash([]);
    const risk = Math.abs(d.entry - d.sl), q = posQty(d), rr = Math.abs(d.tp - d.entry) / (risk || 1);
    const tag = d.state === "armed" ? `ARMED · ${d.riskp ? d.riskp + "% risk" : "auto-entry"}` : d.state === "filled" ? "IN TRADE" : d.state === "done" ? "DONE" : "pick a risk →";
    const label = `${d.side > 0 ? "LONG" : "SHORT"} ${q} @ ${px2(d.entry)} · ${rr.toFixed(2)}R · risk ${money(risk * q * inst.pt)} · ${tag}`;
    // KING_POSSTYLE (Nov 11): position labels styled like the trade panel (Geist, rounded pills, solid green / red like the Buy / Sell buttons)
    const pill = (txt, x, y, bg, fg, bold) => { g.font = (bold ? "700" : "600") + " 11.5px Geist, sans-serif"; const w = g.measureText(txt).width + 16, h = 20; g.fillStyle = bg; g.beginPath(); (g.roundRect ? g.roundRect(x, y, w, h, 6) : g.rect(x, y, w, h)); g.fill(); g.fillStyle = fg; g.fillText(txt, x + 8, y + 14); return w; };
    const head = `${d.side > 0 ? "Long" : "Short"} ${q} @ ${px2(d.entry)}`, sub = `${rr.toFixed(2)}R · risk ${money(risk * q * inst.pt)} · ${tag}`;
    // KING_RISKBTN (Nov 22, King): three risk buttons to the right of the position arm it at 0.5%, 1% or 2% of the account
    if (!done && d.state !== "filled" && !d.preview) { d._rb = []; let aw = 62; try { aw = p.chart.priceScale("right").width() || 62; } catch (e) {} let lend = xb; try { g.font = "700 11.5px Geist, sans-serif"; const w1 = g.measureText(head).width + 16; g.font = "600 11.5px Geist, sans-serif"; lend = Math.max(xb, xa + 10 + w1 + g.measureText(sub).width + 16); } catch (e) {}
      // KING_RISKARROW (King, Dec 1): the risk buttons sit right after the "pick a risk →" text (even when the box is shorter than the text), centred on its line
      let bx = Math.max(xb, lend) + 8; if (bx + 40 > W - aw) bx = Math.max(4, xa - 44); let by = Math.max(4, ye - 14 - 30);   // no room on the right: they go just left of the box
      [[0.5, ".5%"], [1, "1%"], [2, "2%"]].forEach(([r, t]) => { g.font = "700 11px Geist, sans-serif"; const w = 36, h = 18, onr = d.state === "armed" && d.riskp === r;
        g.fillStyle = onr ? (d.side > 0 ? prefs.up : prefs.dn) : "rgba(16,20,28,.86)"; g.beginPath(); (g.roundRect ? g.roundRect(bx, by, w, h, 6) : g.rect(bx, by, w, h)); g.fill();
        g.strokeStyle = d.side > 0 ? prefs.up : prefs.dn; g.lineWidth = 1; g.stroke(); g.fillStyle = onr ? "#06110c" : "#e8edf5"; g.textAlign = "center"; g.fillText(t, bx + w / 2, by + 13); g.textAlign = "left";
        d._rb.push({ x: bx, y: by, w, h, r }); by += 21; }); } else d._rb = null;
    // KING_LIVEPNL: in a trade, the position shows exactly what it's worth at the current price
    if (d.state === "filled") { const lp = last(), yl = lp != null ? yOf(p, lp) : null; if (yl != null) { const v = (lp - d.entry) * d.side * q * inst.pt, txt = (v >= 0 ? "+" : "−") + money(Math.abs(v)).replace("-", "");
      if (!pos.qty) { g.font = "700 12px Geist, sans-serif"; const w = g.measureText(txt).width + 18, cc = v >= 0 ? pcol("tp") : pcol("sl"); g.fillStyle = cc; g.beginPath(); (g.roundRect ? g.roundRect(xb + 8, yl - 14, w, 28, 9) : g.rect(xb + 8, yl - 14, w, 28)); g.fill(); g.fillStyle = onCol(cc); g.fillText(txt, xb + 17, yl + 4); }
      g.strokeStyle = v >= 0 ? prefs.up : prefs.dn; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(xa, yl); g.lineTo(xb + 8, yl); g.stroke(); g.setLineDash([]); } }
    if (!on) return;   // KING_POSHOVER (Nov 12 walkthrough): the text pills only show while you hover or select the position
    const hw = pill(head, xa + 6, ye - 24, d.side > 0 ? prefs.up : prefs.dn, "#06110c", true); pill(sub, xa + 10 + hw, ye - 24, "rgba(16,20,28,.92)", "#dfe5ee");
    const tpTxt = `Target ${px2(d.tp)} · +${money(Math.abs(d.tp - d.entry) * q * inst.pt)}`, slTxt = `Stop ${px2(d.sl)} · -${money(risk * q * inst.pt)}`;
    pill(tpTxt, xa + 6, d.side > 0 ? yt + 4 : yt - 24, UPC(.9), "#06110c", true);
    pill(slTxt, xa + 6, d.side > 0 ? ys - 24 : ys + 4, "rgba(255,93,108,.9)", "#1a0508", true);
    [[xb, ye], [xb, ys], [xb, yt], [xa, ye]].forEach(([x, y]) => dot(x, y));
  }
}
function posQty(d) { if (d.qty) return d.qty; const risk = Math.abs(d.entry - d.sl) || 1; if (prefs.byRisk) return Math.max(1, Math.floor((balance() * prefs.riskp / 100) / (risk * inst.pt))); return lotsNow(); }
function hitDrawing(p, x, y) {
  const near = (ax, ay, bx, by) => { if (ax == null || bx == null || ay == null || by == null) return 1e9; const l2 = (bx - ax) ** 2 + (by - ay) ** 2; let t = l2 ? ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay))); };
  for (const d of drawings.slice().reverse()) {
    if (!(d.pane === p.i || (SHARED.includes(d.type) && paneSym(d.pane) === paneSym(p)))) continue; const x1 = xOf(p, d.a.t), y1 = yOf(p, d.a.p), x2 = xOf(p, d.b.t), y2 = yOf(p, d.b.p);
    if (d.type === "long" || d.type === "short") { const ye = yOf(p, d.entry), ys = yOf(p, d.sl), yt = yOf(p, d.tp), xa = x1 ?? 0, xb = x2 ?? 9999;
      if (x >= xa - 6 && x <= xb + 8) { if (Math.abs(y - ys) < 7) return { d, h: "sl" }; if (Math.abs(y - yt) < 7) return { d, h: "tp" }; if (Math.abs(y - ye) < 7) return { d, h: Math.abs(x - xb) < 10 ? "w" : "entry" };
        if (y > Math.min(ys, yt) && y < Math.max(ys, yt)) return { d, h: "move" }; } continue; }
    if (d.type === "hline") { if (Math.abs(y - y1) < 6) return { d, h: "a" }; continue; }
    if (d.type === "vline") { if (x1 != null && Math.abs(x - x1) < 6) return { d, h: "a" }; continue; }
    if (x1 != null && Math.hypot(x - x1, y - y1) < 8) return { d, h: "a" }; if (x2 != null && y2 != null && Math.hypot(x - x2, y - y2) < 8) return { d, h: "b" };
    if (d.type === "pitchfork" && d.c) { const x3 = xOf(p, d.c.t), y3 = yOf(p, d.c.p); if (x3 != null && y3 != null && Math.hypot(x - x3, y - y3) < 8) return { d, h: "pc" }; if (x1 != null && x2 != null && y2 != null && x3 != null && y3 != null && near(x1, y1, (x2 + x3) / 2, (y2 + y3) / 2) < 6) return { d, h: "move" }; }
    if (d.type === "channel" && x1 != null && x2 != null) { const o = chOff(d), u1 = yOf(p, d.a.p + o), u2 = yOf(p, d.b.p + o); if (u1 != null && u2 != null) { if (Math.hypot(x - (x1 + x2) / 2, y - (u1 + u2) / 2) < 8) return { d, h: "c" }; if (near(x1, y1, x2, y2) < 6 || near(x1, u1, x2, u2) < 6) return { d, h: "move" }; } }
    if (["trend", "ray", "arrow"].includes(d.type) && near(x1, y1, x2, y2) < 6) return { d, h: "move" };
    if (["prange", "drange", "ellipse"].includes(d.type) && x1 != null && x2 != null && x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && y >= Math.min(y1, y2) && y <= Math.max(y1, y2)) return { d, h: "move" };
    if (d.type === "fibext" && y2 != null) for (const [f] of FIBX) { const yy = yOf(p, d.a.p + (d.b.p - d.a.p) * f); if (yy != null && Math.abs(y - yy) < 5 && x >= Math.min(x1 ?? 0, x2 ?? 0)) return { d, h: "move" }; }
    if (d.type === "hray" && x1 != null && Math.abs(y - y1) < 6 && x >= x1) return { d, h: "move" };
    if ((d.type === "rect" || d.type === "measure") && x1 != null && x2 != null && x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && y >= Math.min(y1, y2) && y <= Math.max(y1, y2)) return { d, h: "move" };
    if (d.type === "fib" && y2 != null) for (const [f] of fibList()) { const yy = yOf(p, d.b.p + (d.a.p - d.b.p) * f); if (yy != null && Math.abs(y - yy) < 5 && x >= Math.min(x1 ?? 0, x2 ?? 0)) return { d, h: "move" }; }
    if (d.type === "text" && x1 != null && x >= x1 - 4 && x <= x1 + 140 && Math.abs(y - y1 + 4) < 10) return { d, h: "move" };
  }
  return null;
}
function hitLine(p, y) { for (const l of p.lines) { if (l.kind === "pos") continue; const ly = yOf(p, l.price); if (ly != null && Math.abs(ly - y) < 7) return l; } return null; }
function initPointer(p) {
  let drag = null;
  const pt = (e) => { const r = p.el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const hold = (on) => p.chart.applyOptions({ handleScroll: !on, handleScale: !on });
  p.el.addEventListener("dblclick", (e) => { if (e.target.closest(".ktxed")) return; const { x, y } = pt(e), h = hitDrawing(p, x, y); if (h && h.d.type === "text") { e.preventDefault(); textEdit(h.d, p); } });   // KING_TEXTINLINE: double-click a note to edit it in place
  p.el.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".ktxed")) return;
    if (e.button !== 0 || e.target.closest(".ptitle,.lname")) return; const { x, y } = pt(e); hideCtx();
    let onAxis = false; try { onAxis = x > p.el.clientWidth - p.chart.priceScale("right").width() - 1 || y > p.el.clientHeight - p.chart.timeScale().height() - 1; } catch (er) {}   // KING_AXISDRAG (Nov 14): dragging the price/time axis only scales the chart
    if (onAxis && x > p.el.clientWidth - p.chart.priceScale("right").width() - 1) kManual.add(p.i);   // KING_KEEPSCALE
    if (onAxis) { const l0 = hitLine(p, y), py0 = pos.qty && paneSym(p) === sym ? yOf(p, pos.avg) : null; if (!l0 && !(py0 != null && Math.abs(py0 - y) < 7 && (pos.sl == null || pos.tp == null))) return; }   // KING_DRAGAXIS: the position tag on the axis can also pull out a stop/target
    // KING_CLICK2 (King, Dec 1): two-point drawings work as click-and-drag OR click, let go, click again. The second click finishes it.
    if (pend && pend.click && pend.pane === p.i) { const t = tOf(p, x), pr = pOf(p, y, x); if (t != null && pr != null) pend.b = { t, p: pr }; const d = pend.d, b = pend.b; pend = null; hold(false);
      if (b && (b.p !== d.a.p || Math.abs(b.t - d.a.t) >= p.sec)) { const n = newDrawing(d.type, p, d.a, b); if (n.type === "measure") setTimeout(() => { drawings = drawings.filter((z) => z !== n); repaintAll(); }, 8000); }
      if (!e.shiftKey) setTool(ptTool()); repaintAll(); e.stopPropagation(); e.preventDefault(); return; }
    if (tool !== "cursor" && tool !== "cross") {
      const a = { t: tOf(p, x), p: pOf(p, y, x) }; if (a.t == null || a.p == null) return;
      if (["hline", "vline", "hray", "text", "long", "short"].includes(tool)) { newDrawing(tool, p, a); if (!e.shiftKey) setTool(ptTool()); repaintAll(); e.stopPropagation(); e.preventDefault(); return; }
      pend = { pane: p.i, d: { id: 0, type: tool, pane: p.i, a }, b: a }; hold(true); p.el.setPointerCapture(e.pointerId); e.stopPropagation(); e.preventDefault(); return;
    }
    for (const d of drawings) if (d._rb && d.pane === p.i) { const b = d._rb.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); if (b) { riskArm(d, b.r); e.stopPropagation(); e.preventDefault(); return; } }
    { const h0 = hitDrawing(p, x, y); if (h0 && (h0.d.type === "long" || h0.d.type === "short") && h0.d.state === "armed" && !h0.d.locked) { sel = h0.d; dtbShow(p); drag = { kind: "draw", h: { ...h0, h: "move" }, a0: { t: tOf(p, x), p: pOf(p, y) }, snap: JSON.parse(JSON.stringify(h0.d)) }; hold(true); p.el.setPointerCapture(e.pointerId); repaintAll(); e.stopPropagation(); e.preventDefault(); return; } }   // KING_ARMDRAG: an armed position drags as one piece (stop + target follow)
    if (pos.qty && (pos.sl == null || pos.tp == null) && paneSym(p) === sym) { const py = yOf(p, pos.avg); if (py != null && Math.abs(py - y) < 7 && !hitLine(p, y)) { drag = { kind: "newbr" }; hold(true); p.el.setPointerCapture(e.pointerId); e.stopPropagation(); e.preventDefault(); return; } }   // KING_DRAGBR: drag a stop or target out of the position line
    const l = hitLine(p, y); if (l) { drag = { kind: "line", l }; hold(true); p.el.setPointerCapture(e.pointerId); e.stopPropagation(); e.preventDefault(); return; }
    const h = hitDrawing(p, x, y); if (h && h.d.locked) { sel = h.d; repaintAll(); dtbShow(p); e.stopPropagation(); e.preventDefault(); return; }
    if (h) { sel = h.d; dtbShow(p); drag = { kind: "draw", h, a0: { t: tOf(p, x), p: pOf(p, y) }, snap: JSON.parse(JSON.stringify(h.d)) }; hold(true); p.el.setPointerCapture(e.pointerId); repaintAll(); e.stopPropagation(); e.preventDefault(); return; }
    if (sel || !$("dtb").classList.contains("hidden")) { sel = null; hov = null; $("dtb").classList.add("hidden"); repaintAll(); }   // KING_DTBOFF: the bar disappears the moment you click off
  }, true);
  p.el.addEventListener("pointermove", (e) => {
    const { x, y } = pt(e);
    if (pend && pend.pane === p.i) { const t = tOf(p, x), pr = pOf(p, y, x); if (t != null && pr != null) pend.b = { t, p: pr }; paint(p); return; }
    if (!drag) { if (tool === "cursor" || tool === "cross") { const l = hitLine(p, y), h = !l && hitDrawing(p, x, y); p.el.style.cursor = l ? "ns-resize" : h ? (h.d.locked ? "pointer" : h.h === "move" ? "move" : h.h === "w" ? "ew-resize" : "pointer") : ""; const nh = h ? h.d : null; if (nh !== hov) { hov = nh; repaintAll(); dtbShow(p); } } return; }
    // KING_DRAGAXIS (King, Nov 20): a stop/target/order line grabbed by its price tag on the axis has no time under the mouse; lines only need the price
    if (drag.kind === "newbr" || drag.kind === "line") { const pl = p.series.coordinateToPrice(y); if (pl == null) return; drag.pr = rnd(pl); }
    const pr = (drag.kind === "newbr" || drag.kind === "line") ? drag.pr : pOf(p, y, x), tt = (drag.kind === "newbr" || drag.kind === "line") ? 0 : tOf(p, x); if (pr == null || tt == null) return;
    if (drag.kind === "newbr") { const k = (pr - pos.avg) * Math.sign(pos.qty) > 0 ? "tp" : "sl"; if (pos[k] != null || Math.abs(pr - pos.avg) < TICK) return; pos[k] = rnd(pr); if (k === "sl") pos.risk = Math.abs(pos.avg - pos.sl); drawOrders(); const nl = p.lines.find((z) => z.kind === k); if (nl) drag = { kind: "line", l: nl }; return; }
    if (drag.kind === "line" && (drag.l.kind === "sl" || drag.l.kind === "tp") && pos.qty) { const L = pos.qty > 0, m = last(); if (m != null) {   // KING_BRDIR (King, Dec 1): a stop stays on the losing side of price, a target on the winning side.
        // The stop may go past breakeven to trail a win, but never past the current price (that used to stop you out at the spot you let go, sometimes breakeven).
        drag.pr = drag.l.kind === "sl" ? (L ? Math.min(drag.pr, rnd(m - TICK)) : Math.max(drag.pr, rnd(m + TICK))) : (L ? Math.max(drag.pr, rnd(m + TICK)) : Math.min(drag.pr, rnd(m - TICK))); } }
    if (drag.kind === "line") { const l = drag.l, pr = drag.pr; l.price = pr; l.ref.applyOptions({ price: pr }); if (l.kind === "sl") pos.sl = pr; else if (l.kind === "tp") pos.tp = pr; if (l.kind === "sl" || l.kind === "tp") { try { brTags(p); posTag(p); } catch (er) {} } else if (l.obj) l.obj.price = pr; if (l.kind === "draft") $("o-px").value = pr; return; }
    const { h, snap, a0 } = drag, d = h.d, dp = pr - a0.p, dt = tt - a0.t;
    if (d.type === "long" || d.type === "short") {
      const L = d.type === "long", ref = d.state === "filled" && last() != null ? last() : d.entry;   // KING_BRDIR: stop below / target above (long), the other way for a short
      if (h.h === "sl") d.sl = L ? Math.min(pr, rnd(ref - TICK)) : Math.max(pr, rnd(ref + TICK)); else if (h.h === "tp") d.tp = L ? Math.max(pr, rnd(ref + TICK)) : Math.min(pr, rnd(ref - TICK)); else if (h.h === "entry") d.entry = pr; else if (h.h === "w") d.b.t = Math.max(d.a.t + p.sec, tt);
      else { d.entry = rnd(snap.entry + dp); d.sl = rnd(snap.sl + dp); d.tp = rnd(snap.tp + dp); d.a.t = snap.a.t + dt; d.b.t = snap.b.t + dt; }
      syncTool(d);
    } else if (h.h === "pc") d.c = { t: tt, p: pr }; else if (h.h === "c") d.off = pr - lineAt(d, (d.a.t + d.b.t) / 2); else if (h.h === "a") d.a = { t: tt, p: pr }; else if (h.h === "b") d.b = { t: tt, p: pr };
    else { d.a = { t: snap.a.t + dt, p: rnd(snap.a.p + dp) }; d.b = { t: snap.b.t + dt, p: rnd(snap.b.p + dp) }; if (snap.c) d.c = { t: snap.c.t + dt, p: rnd(snap.c.p + dp) }; }
    repaintAll();
  });
  const up = (e) => {
    if (pend && pend.pane === p.i && !pend.click) { const d0 = pend.d, b0 = pend.b, ax = xOf(p, d0.a.t), ay = yOf(p, d0.a.p), bx = b0 ? xOf(p, b0.t) : ax, by = b0 ? yOf(p, b0.p) : ay;
      if (ax != null && ay != null && Math.hypot((bx ?? ax) - ax, (by ?? ay) - ay) < 6) { pend.click = true; try { p.el.releasePointerCapture(e.pointerId); } catch (er) {} return; } }   // KING_CLICK2: barely moved = click mode, wait for the second click
    if (pend && pend.pane === p.i && !pend.click) { const d = pend.d, b = pend.b; pend = null; hold(false);
      if (b && (b.p !== d.a.p || Math.abs(b.t - d.a.t) >= p.sec)) { const n = newDrawing(d.type, p, d.a, b); if (n.type === "measure") setTimeout(() => { drawings = drawings.filter((z) => z !== n); repaintAll(); }, 8000); }
      if (!e.shiftKey) setTool(ptTool()); repaintAll(); return; }
    if (!drag) return; hold(false);
    if (drag.kind === "line") { const l = drag.l; if (l.kind === "sl" && pos.qty) pos.risk = Math.abs(pos.avg - pos.sl) || pos.risk; if (l.kind === "ord" && l.obj.tool) { const d = drawings.find((z) => z.id === l.obj.tool); if (d) d.entry = l.obj.price; } drawOrders(); refresh(); }
    drag = null; repaintAll();
  };
  p.el.addEventListener("pointerup", up); p.el.addEventListener("pointercancel", up);
  p.el.addEventListener("contextmenu", (e) => { e.preventDefault(); const { x, y } = pt(e); setActive(p.i); const lg = e.target.closest("[data-ind]"); if (lg) return indX(lg.dataset.ind, e.clientX, e.clientY); const hit = indNear(p, x, y); if (hit) return indX(hit, e.clientX, e.clientY); chartMenu(p, x, y, e.clientX, e.clientY); });   // KING_INDDEL: right-click an indicator → red ✕
}
function repaintAll() { panes.forEach(htfRoom); panes.forEach(paint); panes.forEach((q) => wmSet(q)); clearTimeout(undoT); undoT = setTimeout(snapDraw, 250); }
/* KING_UNDO (Nov 14): Ctrl/Cmd+Z undoes the latest drawing change (add, move, edit, delete, clear). Ctrl/Cmd+Shift+Z redoes. */
let undoT = 0, undoStack = [], redoStack = [], lastSnap = "[]";
const drawSnap = () => JSON.stringify(drawings.filter((d) => !d.reese && !d.quiz && d.state !== "armed"));
function snapDraw() { if (typeof drag !== "undefined" && drag || pend) { undoT = setTimeout(snapDraw, 250); return; } const s = drawSnap(); if (s === lastSnap) return; undoStack.push(lastSnap); if (undoStack.length > 60) undoStack.shift(); redoStack = []; lastSnap = s; }
function undoDraw(redo) { const from = redo ? redoStack : undoStack, to = redo ? undoStack : redoStack; if (!from.length) return toast(redo ? "Nothing to redo" : "Nothing to undo");
  to.push(drawSnap()); const prev = JSON.parse(from.pop()), keep = drawings.filter((d) => d.reese || d.quiz || d.state === "armed"); drawings = keep.concat(prev); lastSnap = drawSnap(); sel = null; panes.forEach(htfRoom); panes.forEach(paint); }
addEventListener("keydown", (e) => { if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return; const t = e.target; if (t && (t.closest("input,textarea,select,[contenteditable]"))) return; e.preventDefault(); undoDraw(e.shiftKey); });
function htfRoom(p) {   // keep empty space on the right for the HTF candles so they never sit on top of live candles
  if (p.dead || p.sec >= 86400) return; const n = prefs.ind && !p.noHtf ? (prefs.ind.htfc || []).length : 0, ts = p.chart.timeScale(), sp = ts.options().barSpacing || 6, want = n ? Math.ceil((n * 34 + 26) / sp) + 3 : +((prefs.cs && prefs.cs.mr) ?? 12);
  // KING_NOSNAP (Nov 12): rightOffset only applies while you're parked at the live edge. Setting it scrolls the chart,
  // so after a mouse-anchored zoom (barSpacing changed -> new want) it used to snap the newest price back to the right.
  if (p.rOff !== want) { const sp0 = ts.scrollPosition(); if (p.rOff == null || Math.abs(sp0 - p.rOff) < 1.5) { p.rOff = want; ts.applyOptions({ rightOffset: want }); } } }

/* ---------------- indicator library (price-only: our data has no volume, so no VWAP) ---------------- */
const MA_DEF = [{ k: "e9", type: "ema", len: 9, color: "#f5c542" }, { k: "e21", type: "ema", len: 21, color: "#7aa7ff" }, { k: "e50", type: "ema", len: 50, color: "#c084fc" }, { k: "s200", type: "sma", len: 200, color: "#e5e7eb" }];
const indCfg = () => { const I = prefs.ind || (prefs.ind = {}); if (!I.ma) I.ma = MA_DEF.map((m) => ({ ...m, on: false })); if (!I.bb) I.bb = { on: false, len: 20, mult: 2 }; if (!I.rsi) I.rsi = { on: false, len: 14 }; if (!I.atr) I.atr = { on: false, len: 14 }; return I; };
function indSeries(p) { const I = indCfg(); p.ind = p.ind || {}; const want = {};
  for (const m of I.ma) if (m.on) want[m.k] = { color: m.color, w: 1.5 };
  if (I.bb.on) { want.bbu = { color: "rgba(122,167,255,.75)", w: 1 }; want.bbm = { color: "rgba(122,167,255,.45)", w: 1, dash: 2 }; want.bbl = { color: "rgba(122,167,255,.75)", w: 1 }; }
  for (const k of Object.keys(p.ind)) if (!want[k] || p.ind[k].color !== want[k].color) { try { p.chart.removeSeries(p.ind[k].s); } catch (e) {} delete p.ind[k]; }
  for (const [k, o] of Object.entries(want)) if (!p.ind[k]) p.ind[k] = { color: o.color, v: [], s: p.chart.addLineSeries({ color: o.color, lineWidth: o.w, lineStyle: o.dash || 0, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }) }; }
function indVal(p, k, i) { const I = indCfg(), c = p.candles, cl = (j) => c[j].close;
  const m = I.ma.find((z) => z.k === k);
  if (m) { if (i < m.len - 1) return null; if (m.type === "ema") { const prev = p.ind[k].v[i - 1]; if (prev == null) { let s = 0; for (let j = i - m.len + 1; j <= i; j++) s += cl(j); return s / m.len; } const a = 2 / (m.len + 1); return a * cl(i) + (1 - a) * prev; }
    let s = 0; for (let j = i - m.len + 1; j <= i; j++) s += cl(j); return s / m.len; }
  if (k.startsWith("bb")) { const n = I.bb.len; if (i < n - 1) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += cl(j); const mu = s / n; if (k === "bbm") return mu; let v = 0; for (let j = i - n + 1; j <= i; j++) v += (cl(j) - mu) ** 2; const sd = Math.sqrt(v / n); return k === "bbu" ? mu + I.bb.mult * sd : mu - I.bb.mult * sd; }
  return null; }
function oscAt(p, i) {   // Wilder RSI + ATR, kept as running state so each replay step is cheap
  const I = indCfg(), c = p.candles, o = (p.osc = p.osc || { g: [], l: [], tr: [] }), n = I.rsi.len, na = I.atr.len;
  if (i === 0) { o.g[0] = o.l[0] = 0; o.tr[0] = c[0].high - c[0].low; return; }
  const ch = c[i].close - c[i - 1].close, tr = Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
  o.g[i] = i < n ? (o.g[i - 1] * (i - 1) + Math.max(ch, 0)) / i : (o.g[i - 1] * (n - 1) + Math.max(ch, 0)) / n;
  o.l[i] = i < n ? (o.l[i - 1] * (i - 1) + Math.max(-ch, 0)) / i : (o.l[i - 1] * (n - 1) + Math.max(-ch, 0)) / n;
  o.tr[i] = i < na ? (o.tr[i - 1] * i + tr) / (i + 1) : (o.tr[i - 1] * (na - 1) + tr) / na; }
/* KING_INDDEL (fix 3): right-click an indicator line or its legend name → red ✕ → left-click removes it */
function indLabel(k) { const I = indCfg(); if (k === "rsi") return "RSI " + I.rsi.len; if (k === "atr") return "ATR " + I.atr.len; if (k === "bb") return "Bollinger Bands"; const m = I.ma.find((z) => z.k === k); return m ? m.type.toUpperCase() + " " + m.len : k; }
function indNear(p, x, y) { if (!p.ind) return null; const l = p.chart.timeScale().coordinateToLogical(x); if (l == null) return null; const i = Math.max(0, Math.min(p.candles.length - 1, Math.round(l))); let best = null, bd = 8;
  for (const [k, o] of Object.entries(p.ind)) { const v = o.v && o.v[i]; if (v == null) continue; const yy = p.series.priceToCoordinate(v); if (yy == null) continue; const d = Math.abs(yy - y); if (d < bd) { bd = d; best = /^bb/.test(k) ? "bb" : k; } } return best; }
function indOff(k) { const I = indCfg(); if (k === "rsi") I.rsi.on = false; else if (k === "atr") I.atr.on = false; else if (k === "bb") I.bb.on = false; else { const m = I.ma.find((z) => z.k === k); if (m) m.on = false; } savePrefs(); panes.forEach(indFull); }
function indX(k, cx, cy) { document.querySelectorAll(".indx").forEach((z) => z.remove()); const b = document.createElement("button"); b.className = "indx"; b.title = "Remove " + indLabel(k); b.setAttribute("aria-label", "Remove " + indLabel(k)); b.innerHTML = `<span>✕</span><em>${esc(indLabel(k))}</em>`;
  b.style.left = Math.min(innerWidth - 160, cx + 6) + "px"; b.style.top = Math.max(6, cy - 14) + "px"; document.body.appendChild(b);
  const gone = () => { b.remove(); removeEventListener("pointerdown", away, true); removeEventListener("keydown", esc_); }, away = (e) => { if (!b.contains(e.target)) gone(); }, esc_ = (e) => { if (e.key === "Escape") gone(); };
  b.onclick = (e) => { e.stopPropagation(); indOff(k); gone(); toast("Removed " + indLabel(k)); }; setTimeout(() => { addEventListener("pointerdown", away, true); addEventListener("keydown", esc_); }, 0); }
function oscLegend(p) { const I = indCfg(), el = p.el.querySelector(".ivals"); if (!el) return; const i = p.candles.length - 1, o = p.osc; if (i < 1 || !o) { el.innerHTML = ""; return; }
  const parts = []; if (I.rsi.on) { const rs = o.l[i] ? o.g[i] / o.l[i] : 100, r = o.l[i] ? 100 - 100 / (1 + rs) : 100; parts.push(`<span class="ileg" data-ind="rsi">RSI ${I.rsi.len}</span> <b class="${r >= 70 ? "pos-dn" : r <= 30 ? "pos-up" : ""}">${r.toFixed(1)}</b>`); }
  if (I.atr.on) parts.push(`<span class="ileg" data-ind="atr">ATR ${I.atr.len}</span> <b>${o.tr[i].toFixed(2)}</b>`);
  for (const m of I.ma) if (m.on && p.ind && p.ind[m.k]) { const v = p.ind[m.k].v[i]; if (v != null) parts.push(`<span class="ileg" data-ind="${m.k}" style="color:${m.color}">${m.type.toUpperCase()} ${m.len}</span> <b>${px2(v)}</b>`); }
  el.innerHTML = parts.join(" · "); }
function indFull(p) { if (!p || p.dead) return; indSeries(p); const I = indCfg(), n = p.candles.length; p.osc = null;
  for (const [k, z] of Object.entries(p.ind)) { z.v = []; const out = []; for (let i = 0; i < n; i++) { const v = indVal(p, k, i); z.v[i] = v; if (v != null) out.push({ time: p.candles[i].time, value: v }); } z.s.setData(out); }
  if (I.rsi.on || I.atr.on) for (let i = 0; i < n; i++) oscAt(p, i); oscLegend(p); }
function indTick(p) { if (!p || p.dead || !p.ind) return; const I = indCfg(), n = p.candles.length, i = n - 1; if (i < 0) return;
  for (const [k, z] of Object.entries(p.ind)) { if (z.v.length < i) { indFull(p); return; } const v = indVal(p, k, i); z.v[i] = v; z.v.length = n; if (v != null) z.s.update({ time: p.candles[i].time, value: v }); }
  if (I.rsi.on || I.atr.on) { if (!p.osc || p.osc.g.length < i) { p.osc = null; for (let j = 0; j < n; j++) oscAt(p, j); } else oscAt(p, i); } oscLegend(p); }
function maDlg() { const I = indCfg();
  dlg(`<h3>Moving averages, bands &amp; oscillators</h3><div class="tiny muted">Price-only. Our replay data has no volume, so VWAP and volume indicators aren't available.</div>
    ${I.ma.map((m, k) => `<div class="row2"><label class="ck"><input type="checkbox" id="ma-on${k}" ${m.on ? "checked" : ""}> <select id="ma-t${k}"><option value="ema" ${m.type === "ema" ? "selected" : ""}>EMA</option><option value="sma" ${m.type === "sma" ? "selected" : ""}>SMA</option></select></label><label>Length<input id="ma-l${k}" type="number" min="2" max="500" value="${m.len}"></label><label>Color<input id="ma-c${k}" type="color" value="${m.color}"></label></div>`).join("")}
    <div class="row2"><label class="ck"><input type="checkbox" id="bb-on" ${I.bb.on ? "checked" : ""}> Bollinger Bands</label><label>Length<input id="bb-l" type="number" min="2" max="200" value="${I.bb.len}"></label><label>Std dev<input id="bb-m" type="number" step="0.1" min="0.5" max="5" value="${I.bb.mult}"></label></div>
    <div class="row2"><label class="ck"><input type="checkbox" id="rsi-on" ${I.rsi.on ? "checked" : ""}> RSI (legend)</label><label>Length<input id="rsi-l" type="number" min="2" max="100" value="${I.rsi.len}"></label></div>
    <div class="row2"><label class="ck"><input type="checkbox" id="atr-on" ${I.atr.on ? "checked" : ""}> ATR (legend)</label><label>Length<input id="atr-l" type="number" min="2" max="100" value="${I.atr.len}"></label></div>`, () => {
    I.ma = I.ma.map((m, k) => ({ ...m, on: $("ma-on" + k).checked, type: $("ma-t" + k).value, len: Math.max(2, Math.min(500, +$("ma-l" + k).value || m.len)), color: $("ma-c" + k).value }));
    I.bb = { on: $("bb-on").checked, len: Math.max(2, +$("bb-l").value || 20), mult: Math.max(0.5, +$("bb-m").value || 2) }; I.rsi = { on: $("rsi-on").checked, len: Math.max(2, +$("rsi-l").value || 14) }; I.atr = { on: $("atr-on").checked, len: Math.max(2, +$("atr-l").value || 14) };
    savePrefs(); panes.forEach((p) => { if (p.ind) for (const z of Object.values(p.ind)) try { p.chart.removeSeries(z.s); } catch (e) {} p.ind = {}; indFull(p); }); }); }

/* ---------------- price alerts: fire once when the replay crosses the price ---------------- */
let alerts = [];
function addAlert(price, s = sym) { const a = { id: Date.now(), price: rnd(price), sym: s }; alerts.push(a); drawAlerts(); toast(`🔔 Alert set at ${px2(a.price)}`); }
function drawAlerts() { for (const p of panes) { (p.alines || []).forEach((l) => { try { p.series.removePriceLine(l); } catch (e) {} }); p.alines = [];
  for (const a of alerts) if (a.sym === paneSym(p)) p.alines.push(p.series.createPriceLine({ price: a.price, color: "#f5c542", lineWidth: 1, lineStyle: 1, title: "🔔", axisLabelVisible: true })); } }
function checkAlerts() { if (!alerts.length) return; const hit = alerts.filter((a) => { const S = storeOf(a.sym), b = S && S["1m"].bars[S["1m"].i], f = S && need15 ? S["15s"].bars[S["15s"].i] : null, x = f && (!b || f.t >= b.t) ? f : b; return x && x.l <= a.price && x.h >= a.price; });
  if (!hit.length) return; alerts = alerts.filter((a) => !hit.includes(a)); drawAlerts(); for (const a of hit) { toast(`🔔 Price hit ${px2(a.price)}`); try { tone("alert"); } catch (e) {} } if (prefs.alertPause !== false) pause(); }

/* ---------------- order engine ---------------- */
let hist = [], lock = null;     // lock = {why, until (replay epoch, or Infinity)}
const flat = () => ({ qty: 0, avg: 0, sl: null, tp: null, t: 0, risk: 0, trail: 0, hi: 0, tool: null, tags: [] });
let pos = flat(), orders = [], oid = 1, draft = null;
const fee = (q) => Math.abs(q) * (inst.micro ? prefs.mfee : prefs.fee);
const startOf = () => (sess ? +sess.account_start : acct ? startBal : prefs.bal);   // no session: the chosen account's own balance
// KING_ONESESSION: a session now covers several days. End-of-day accounts trail from each day's opening balance (as before); the rest trail through the whole session.
function runPeak() { let run = startOf(), pk = run; const eod = acct && (acct.rules || {}).eod, d = eod && nowT() ? sessDay(nowT()) : ""; for (const t of hist) { run += +t.pnl || 0; pk = eod && sessDay(t.t_exit) < d ? run : Math.max(pk, run); } return [run, pk]; }
const balance = () => startOf() + hist.reduce((s, t) => s + (+t.pnl || 0), 0);
// KING_PNLCAP (King, Dec 1: "showed -$503 before I got stopped out, my stop was -$436"): between price updates the mark could sit past the stop
// (or target) before the fill ran. Open P&L never shows past your own stop or target, since that's where the trade closes.
const pnlMark = () => { let m = last(); if (m == null || !pos.qty) return m; const L = pos.qty > 0; if (pos.sl != null) m = L ? Math.max(m, pos.sl) : Math.min(m, pos.sl); if (pos.tp != null) m = L ? Math.min(m, pos.tp) : Math.max(m, pos.tp); return m; };
const openPnl = () => (pos.qty && last() != null ? (pnlMark() - pos.avg) * pos.qty * inst.pt : 0);
const dayRpl = () => { const d = sessDay(nowT()); return hist.filter((t) => sessDay(t.t_exit) === d).reduce((s, t) => s + (+t.pnl || 0), 0); };
function lockedNow() { if (!lock) return false; if (nowT() >= lock.until) { lock = null; return false; } return true; }
function guard() {
  if (features.prop_rules === false || lockedNow() || !nowT()) return; if (guard.busy) return; const dp = dayRpl() + openPnlAll();
  const peak = runPeak()[1];
  const hit = (why) => { const blk = prefs.act === "block" || why.startsWith("Max"); lock = { why, until: blk ? (why.startsWith("Max") ? Infinity : endOfTradingDay(nowT())) : nowT() + 1 }; guard.busy = true; try { if (pos.qty) closeAll(why); orders = []; for (const s of otherSyms()) withSym(s, () => { if (pos.qty) closeAll(why); orders = []; }); } finally { guard.busy = false; } drawOrders(); if (!blk) lock = null; toast("🔒 " + why); refresh(); };
  /* KING_GUARD2 (King, Nov 14): DLL = flat + no more trades that replay day, red "DLL hit". Max DD = flat + account blown for the session, red "Account blown".
     Daily profit target = ask "continue this trade or exit?" (no auto-close) + "MAX WINNNNN" */
  if (prefs.dll && dp <= -prefs.dll) { if (!lockedNow()) { hit("DLL hit"); lock = { why: "DLL hit: no more trades this replay day", until: endOfTradingDay(nowT()) }; bigBanner("DLL hit", "dn"); } }
  else if (prefs.mdd && peak - (balance() + openPnlAll()) >= prefs.mdd) { if (!lockedNow()) { hit("Max drawdown hit · Account blown"); lock = { why: "Account blown", until: Infinity }; bigBanner("Account blown", "dn"); setTimeout(blownNext, 1600); } }
  else if (prefs.ptg && dp >= prefs.ptg && guard.ptgDay !== sessDay(nowT())) { guard.ptgDay = sessDay(nowT()); bigBanner("MAX WINNNNN", "up"); prefs.winDays = (prefs.winDays || 0) + 1; savePrefs();
    if (pos.qty) { pause(); dlg(`<h3>Daily profit target hit 🎯</h3><p class="small">You're up ${money(dp)} today. Keep this trade running, or take it now?</p>`, () => { closeAll("Profit target"); refresh(); }); const ok = $("dl-ok"), x = $("dl-x"); if (ok) ok.textContent = "Exit now"; if (x) x.textContent = "Continue the trade"; } }
}
function canTrade() {   /* KING_NOLOCK (King, Nov 14): personal lockout removed, this is backtesting */ if (lockedNow()) { toast("🔒 " + lock.why); return false; } if (last() == null) { toast("Load a chart first"); return false; } if (prefs.aplus && !pos.qty && !aplusOk()) return false; return true; }
const lotsNow = () => Math.max(1, +prefs.lots || 1);
const autoBr = () => (prefs.autoBr ? { slPts: prefs.slPts, tpPts: prefs.tpPts } : null);
function market(side, qty) { if (!canTrade()) return; if (prefs.cs && prefs.cs.oneClick === false && !market._ok) return kAsk(`${side > 0 ? "Buy" : "Sell"} ${qty || lotsNow()} at market?`, { ok: side > 0 ? "Buy" : "Sell" }).then((ok) => { if (!ok) return; market._ok = 1; try { market(side, qty); } finally { market._ok = 0; } }); qty = qty || (prefs.byRisk ? Math.max(1, Math.floor((balance() * prefs.riskp / 100) / (prefs.slPts * inst.pt))) : lotsNow()); fill(side, qty, last(), nowT(), autoBr()); }
function joinBid() { if (canTrade()) place(1, "limit", last() - TICK, lotsNow(), autoBr()); }
function joinAsk() { if (canTrade()) place(-1, "limit", last() + TICK, lotsNow(), autoBr()); }
function place(side, type, price, qty, br, extra = {}) { if (!canTrade()) return; const o = { id: oid++, side, type, price: rnd(price), qty, br, ...extra }; orders.push(o); snd("place"); drawOrders(); refresh(); return o; }
/* ---------------- strategy checklist: tick your rules before you enter; every trade gets tagged with the strategy and how many rules it met ---------------- */
const STRAT_SEED = [{ name: "Reese IFVG", rules: ["Liquidity swept first (session high/low, PDH/PDL or data high/low)", "Clear IFVG on the 1m/5m in the sweep's direction", "ES confirms (SMT or same structure)", "Inside my hours (8:30-11:00 NY)", "Stop beyond the sweep, target the next draw (1:1 or better)"] },
  { name: "10AM open (Powell)", rules: ["It's the 10:00 candle, not a Friday", "Direction set by the 9:30-10:00 range", "Fixed 4R target, stop at the range", "No red-folder news in the next 15 min"] }];
let chk = new Set();
const strats = () => (prefs.strats = prefs.strats && prefs.strats.length ? prefs.strats : STRAT_SEED.map((x) => ({ name: x.name, rules: x.rules.slice() })));
const curStrat = () => (prefs.stratOn != null ? strats()[prefs.stratOn] : null);
function stratTags() { const s = curStrat(); if (!s) return []; return ["strat:" + s.name, `rules:${[...chk].filter((i) => i < s.rules.length).length}/${s.rules.length}`]; }
function chkUI() { const el = $("chk"); el.classList.toggle("hidden", !prefs.chkShow); $("chkbtn").classList.toggle("on", !!prefs.chkShow); if (!prefs.chkShow) return; const S = strats(), s = curStrat(), n = s ? [...chk].filter((i) => i < s.rules.length).length : 0;
  el.innerHTML = `<div class="ah"><select id="chk-s"><option value="">No strategy</option>${S.map((x, i) => `<option value="${i}" ${prefs.stratOn === i ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select><label class="ck tiny aplus" title="A+ only: no new trade unless every rule of this strategy is ticked"><input type="checkbox" id="chk-ap" ${prefs.aplus ? "checked" : ""}> A+ only</label><button class="pb" id="chk-ed" title="Edit strategies">✎</button><button class="pb" id="chk-x" title="Close">×</button></div>
    ${s ? `<div class="chkl">${s.rules.map((r, i) => `<label class="ck ${chk.has(i) ? "on" : ""}"><input type="checkbox" data-r="${i}" ${chk.has(i) ? "checked" : ""}> ${esc(r)}</label>`).join("")}</div>
      <div class="chkf"><div class="mxbar"><i style="width:${Math.round((100 * n) / (s.rules.length || 1))}%"></i></div><span class="tiny ${n === s.rules.length ? "pos-up" : "muted"}">${n}/${s.rules.length}${n === s.rules.length ? " · good to go" : ""}</span></div>` : '<div class="tiny muted" style="padding:6px 2px">Pick a strategy to get its checklist. Each trade is tagged with it so Stats can show which rules actually pay.</div>'}`;
  $("chk-s").onchange = (e) => { prefs.stratOn = e.target.value === "" ? null : +e.target.value; chk = new Set(); savePrefs(); chkUI(); };
  $("chk-x").onclick = () => { prefs.chkShow = false; savePrefs(); chkUI(); }; $("chk-ed").onclick = stratDlg;
  el.querySelectorAll("[data-r]").forEach((c) => (c.onchange = () => { const i = +c.dataset.r; c.checked ? chk.add(i) : chk.delete(i); chkUI(); })); }
// KING_STRATEDIT (King, Nov 24): each strategy is a dropdown under its name; every rule is its own line you can edit, add or remove.
function stratDlg() { const S = JSON.parse(JSON.stringify(strats())); let open = S.length ? 0 : -1;
  const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>', CH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  const html = () => `<h3>Strategies</h3><div class="tiny muted">Click a strategy to open its rules. Each rule is one line.</div><div class="sted">${S.map((st, i) => `<div class="stg ${open === i ? "open" : ""}" data-s="${i}"><div class="sth"><button class="stt" data-tog="${i}" aria-expanded="${open === i}">${CH}</button><input class="stn" data-n="${i}" value="${esc(st.name)}" placeholder="Strategy name" maxlength="30"><span class="tiny muted">${st.rules.length} rule${st.rules.length === 1 ? "" : "s"}</span><button class="stx" data-del="${i}" title="Delete this strategy" aria-label="Delete strategy">${X}</button></div>
    <div class="stb">${st.rules.map((r, k) => `<div class="str"><span class="stk">${k + 1}</span><input data-r="${i}:${k}" value="${esc(r)}" placeholder="Rule"><button class="stx" data-rdel="${i}:${k}" aria-label="Remove rule">${X}</button></div>`).join("")}<button class="ghost small stadd" data-add="${i}">+ Add a rule</button></div></div>`).join("")}<button class="ghost stnew" id="st-new">+ New strategy</button></div>`;
  const read = () => { document.querySelectorAll(".sted [data-n]").forEach((x) => (S[+x.dataset.n].name = x.value)); document.querySelectorAll(".sted [data-r]").forEach((x) => { const [i, k] = x.dataset.r.split(":").map(Number); S[i].rules[k] = x.value; }); };
  const draw = (focus) => { read0(); const box = document.querySelector(".sted"); if (!box) return; box.outerHTML = html().slice(html().indexOf('<div class="sted">')); wire(); if (focus) { const f = document.querySelector(focus); f && f.focus(); } };
  let read0 = () => {}; 
  const wire = () => { read0 = read; const box = document.querySelector(".sted");
    box.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; e.preventDefault(); read();
      if (b.dataset.tog != null) { open = open === +b.dataset.tog ? -1 : +b.dataset.tog; return draw(); }
      if (b.dataset.del != null) { S.splice(+b.dataset.del, 1); open = -1; return draw(); }
      if (b.dataset.rdel) { const [i, k] = b.dataset.rdel.split(":").map(Number); S[i].rules.splice(k, 1); return draw(); }
      if (b.dataset.add != null) { const i = +b.dataset.add; S[i].rules.push(""); return draw(`[data-r="${i}:${S[i].rules.length - 1}"]`); }
      if (b.id === "st-new") { S.push({ name: "", rules: [""] }); open = S.length - 1; return draw(`[data-n="${S.length - 1}"]`); } };
    box.onkeydown = (e) => { const r = e.target.closest("[data-r]"); if (!r || e.key !== "Enter") return; e.preventDefault(); read(); const [i, k] = r.dataset.r.split(":").map(Number); S[i].rules.splice(k + 1, 0, ""); draw(`[data-r="${i}:${k + 1}"]`); }; };
  dlg(html(), () => { read(); const out = S.map((st) => ({ name: st.name.trim(), rules: st.rules.map((x) => x.trim()).filter(Boolean) })).filter((st) => st.name && st.rules.length);
    prefs.strats = out; if (prefs.stratOn != null && !out[prefs.stratOn]) prefs.stratOn = null; chk = new Set(); savePrefs(); chkUI(); });
  $("dlgbox").classList.add("stbox"); /* KING_STRATWIDE (King, Nov 28): bigger strategies window */ wire(); }
function fill(side, qty, price, t, br, toolId) {
  if (!pos.qty || Math.sign(pos.qty) === side) { execs.push({ sym, side, qty, price, t }); snd("fill"); buzz(25); }   // KING_EXITMK: the closing part gets its arrow in record()
  if (!pos.qty || Math.sign(pos.qty) === side) {
    const nq = pos.qty + side * qty; pos.avg = pos.qty ? (pos.avg * Math.abs(pos.qty) + price * qty) / Math.abs(nq) : price; if (!pos.qty) { pos.t = t; pos.hi = price; pos.tags = [...(pos.tags || []).filter((x) => !/^(strat|rules):/.test(x)), ...stratTags()]; } pos.qty = nq;
    if (br) { if (br.slPx != null) pos.sl = br.slPx; else if (br.slPts) pos.sl = rnd(pos.avg - side * br.slPts); if (br.tpPx != null) pos.tp = br.tpPx; else if (br.tpPts) pos.tp = rnd(pos.avg + side * br.tpPts); }
    pos.trail = (br && br.trail) || prefs.trail || 0; pos.risk = pos.sl != null ? Math.abs(pos.avg - pos.sl) : pos.risk || 0; if (toolId) { pos.tool = toolId; const td = drawings.find((z) => z.id === toolId); if (td && td.tags) pos.tags = td.tags.slice(); }
  } else { const cq = Math.min(Math.abs(pos.qty), qty); record(cq, price, t, "manual"); const rest = qty - cq; if (rest > 0) fill(side, rest, price, t, br, toolId); }
  drawOrders(); refresh(); repaintAll(); openSave();
}
function record(cq, price, t, outcome) { setTimeout(checkAcctPass, 400); setTimeout(() => sessCheck().catch(() => {}), 700); setTimeout(() => { try { const h = hist[hist.length - 1]; if (!h) return; const k = outcome === "loss" ? "hit_sl" : (outcome === "win" || (outcome === "trail" && h.pnl > 0)) ? "hit_tp" : null; if (k) fxEvent(k, h.pnl); } catch (e) {} }, 0);
  const side = Math.sign(pos.qty), pnl = (price - pos.avg) * side * cq * inst.pt - fee(cq), r = pos.risk ? ((price - pos.avg) * side) / pos.risk : null;
  if (Math.abs(pos.qty) <= cq && prefs.chkShow) setTimeout(() => { chk = new Set(); chkUI(); }, 0);
  const row = { session_id: sess && sess.id, ...(acct ? { account_id: acct.id } : {}), tags: pos.tags || [], symbol: sym, dir: side, qty: cq, entry: +pos.avg.toFixed(2), stop: pos.sl, target: pos.tp, exit: price, t_entry: pos.t, t_exit: t, outcome, r: r == null ? null : +r.toFixed(2), pnl: +pnl.toFixed(2), fees: fee(cq) };
  execs.push({ sym, side: -side, qty: cq, price, t });   // KING_EXITMK (King, Jan 1: "theres no red arrow that shows that it exited"): target, stop, the x, flatten and limits all leave an exit arrow
  hist.push(row); pos.qty -= side * cq; snd(outcome === "win" ? "target" : outcome === "loss" ? "stop" : "closed"); buzz(pnl > 0 ? [20, 40, 20] : 60);
  if (!pos.qty) { const tl = drawings.find((d) => d.id === pos.tool); if (tl) tl.state = "done"; pos = flat(); repaintAll(); }
  openSave(); db.addTrade(row).then((d) => { Object.assign(row, d); openSave(); reviewCard(row); shot(d.id); if (notionAuto) notion("sync", { ids: [d.id] }).catch(() => {}); }).catch((e) => toast("Trade not saved: " + e.message));
  guard();
}
function engineBar(b) {
  for (const o of orders.slice()) {
    const st = o.type === "stop" || o.type === "stoplimit", hit = !st ? (o.side > 0 ? b.l <= o.price : b.h >= o.price) : (o.side > 0 ? b.h >= o.price : b.l <= o.price); if (!hit) continue;
    const fp = !st ? (o.side > 0 ? Math.min(o.price, b.o) : Math.max(o.price, b.o)) : o.type === "stoplimit" ? o.price : (o.side > 0 ? Math.max(o.price, b.o) : Math.min(o.price, b.o));
    orders = orders.filter((x) => x !== o); if (lockedNow()) continue;
    if (o.tool) { const d = drawings.find((z) => z.id === o.tool); if (d) d.state = "filled"; }
    fill(o.side, o.qty, fp, b.t, o.br, o.tool);
  }
  if (pos.qty && b.t > pos.t) {
    const d = Math.sign(pos.qty);
    if (pos.trail && pos.sl != null) { pos.hi = d > 0 ? Math.max(pos.hi, b.h) : Math.min(pos.hi || b.l, b.l); const ns = rnd(pos.hi - d * pos.trail); if (d > 0 ? ns > pos.sl : ns < pos.sl) pos.sl = ns; }
    const hs = pos.sl != null && (d > 0 ? b.l <= pos.sl : b.h >= pos.sl), ht = pos.tp != null && (d > 0 ? b.h >= pos.tp : b.l <= pos.tp);
    if (hs) { const gp = d > 0 ? b.o < pos.sl : b.o > pos.sl; record(Math.abs(pos.qty), gp ? b.o : pos.sl, b.t, Math.abs(pos.sl - pos.avg) < 1e-9 ? "be" : (pos.sl - pos.avg) * d > 0 ? "trail" : "loss"); }
    else if (ht) record(Math.abs(pos.qty), pos.tp, b.t, "win");
  }
  guard(); drawOrders();
}
function execFill() { execs.length = 0;   // KING_EXITMK: arrows belong to this session; after a refresh they come back from its trades and open positions
  for (const h of hist) { const q = Math.abs(+h.qty) || 1; execs.push({ sym: h.symbol, side: h.dir, qty: q, price: +h.entry, t: +h.t_entry }); if (h.t_exit) execs.push({ sym: h.symbol, side: -h.dir, qty: q, price: +h.exit, t: +h.t_exit }); }
  for (const [k, P] of [[sym, pos], ...otherSyms().map((k) => [k, CTX[k].pos])]) if (P && P.qty) execs.push({ sym: k, side: Math.sign(P.qty), qty: Math.abs(P.qty), price: P.avg, t: P.t }); panes.forEach((p) => (p._mkk = null)); }
function closeAll(why) { if (pos.qty) record(Math.abs(pos.qty), last(), nowT(), why ? "rule" : "manual"); drawOrders(); refresh(); }
function reverse() { if (!pos.qty || !canTrade()) return; const q = Math.abs(pos.qty), s = -Math.sign(pos.qty); closeAll(); fill(s, q, last(), nowT(), autoBr()); }
function toBE() { if (pos.qty) { pos.sl = rnd(pos.avg); drawOrders(); refresh(); } }
function cancelAll() { orders.forEach((o) => { const d = drawings.find((z) => z.id === o.tool); if (d && d.state === "armed") d.state = "idle"; }); orders = []; draft = null; drawOrders(); refresh(); repaintAll(); }
function flatten() { cancelAll(); closeAll(); }
async function shot(id) {
  if (DEMO || features.journal === false) return;
  try { const cv = kShot(panes[active]); const blob = await new Promise((r) => cv.toBlob(r, "image/png")); const path = `${user.id}/${id}.png`;
    const up = await sb.storage.from("shots").upload(path, blob, { contentType: "image/png", upsert: true }); if (!up.error) await sb.from("trades").update({ shots: [path] }).eq("id", id); } catch (e) {}
}
/* position tool → working order (FX Replay-style auto-entry) */
function riskArm(d, r) { const risk = Math.abs(d.entry - d.sl) || TICK; d.riskp = r; if (d.state === "armed") disarmTool(d); d.qty = Math.max(1, Math.floor((balance() * r / 100) / (risk * inst.pt))); armTool(d); try { sfx("select"); } catch (e) {} }
function armTool(d) { if (paneSym(d.pane) !== sym) { setActive(d.pane); if (paneSym(d.pane) !== sym) return toast("Load that chart's data first"); }
  if (!canTrade()) return; const lp = last(), s = d.side, q = posQty(d);
  if ((d.sl - d.entry) * s >= 0 || (d.tp - d.entry) * s <= 0) return toast("For a long the stop goes below entry and the target above it. A short is the reverse.");
  const br = { slPx: d.sl, tpPx: d.tp }; d.qty = q;
  if (Math.abs(d.entry - lp) < TICK / 2) { d.state = "filled"; fill(s, q, lp, nowT(), br, d.id); }
  else { const type = (s > 0 ? d.entry < lp : d.entry > lp) ? "limit" : "stop"; place(s, type, d.entry, q, br, { tool: d.id }); d.state = "armed"; }
  repaintAll(); toast(d.state === "armed" ? `Armed: ${s > 0 ? "buy" : "sell"} ${q} @ ${px2(d.entry)}, stop ${px2(d.sl)}, target ${px2(d.tp)}. It fills on its own.` : "Filled");
}
function disarmTool(d) { orders = orders.filter((o) => o.tool !== d.id); if (d.state === "armed") d.state = "idle"; drawOrders(); refresh(); repaintAll(); }
function syncTool(d) {
  const o = orders.find((x) => x.tool === d.id); if (o) { o.price = d.entry; o.br = { slPx: d.sl, tpPx: d.tp }; drawOrders(); }
  if (d.state === "filled" && pos.tool === d.id) { pos.sl = d.sl; pos.tp = d.tp; pos.risk = Math.abs(pos.avg - pos.sl); drawOrders(); refresh(); }
}

/* ---------------- price lines (orders, position, draft) on every pane ---------------- */
function drawOrders() {
  for (const p of panes) { p.lines.forEach((l) => p.series.removePriceLine(l.ref)); p.lines = []; }
  for (const s of new Set(panes.map(paneSym))) withSym(s, () => { for (const p of panes) if (paneSym(p) === sym) linesFor(p); });
}
function linesFor(p) {
  {
    const C = csG(); if (!C.pos) return;   // KING_CS2: Trading → positions and orders on/off, P&L as money / points / ticks / R, extended lines
    const L = (price, color, title, kind, obj, style = 2) => p.lines.push({ ref: p.series.createPriceLine({ price, color, lineWidth: 2, lineStyle: style, title, axisLabelVisible: true, lineVisible: C.ext !== false }), kind, price, obj });
    const pf = (pts, qty, k) => { if (!C.pnl) return ""; const mode = k === "pos" ? C.pnlp : C.pnlb; if (mode === "pts") return (pts >= 0 ? "+" : "") + pts.toFixed(2) + " pts"; if (mode === "ticks") return (pts >= 0 ? "+" : "") + Math.round(pts / TICK) + " ticks";
      if (mode === "r") return pos.risk ? (pts / pos.risk).toFixed(2) + "R" : "—R"; return money(pts * qty * inst.pt); };
    if (pos.qty) { const q = Math.abs(pos.qty), sd = Math.sign(pos.qty), rk = pos.sl != null ? Math.abs(pos.avg - pos.sl) * q * inst.pt : null; L(pos.avg, kReadable("#5b6472"), "", "pos", null, 0);   /* KING_POSTAG: side, qty and P&L moved into the tag on the line */   // KING_RISKLINE
      const big = document.body.classList.contains("ui2");   // KING_BRTAG: the new look draws its own bigger stop/target tags (brTags)
      if (pos.sl != null) L(pos.sl, pcol("sl"), "", "sl");
      if (pos.tp != null) L(pos.tp, pcol("tp"), "", "tp");
      p._br = { sl: pos.sl != null ? [(pos.trail ? "TRAIL" : "SL"), pf((pos.sl - pos.avg) * sd, q, "br")] : null, tp: pos.tp != null ? ["TP", pf((pos.tp - pos.avg) * sd, q, "br")] : null }; } else p._br = null;
    for (const o of orders) L(o.price, "#7aa7ff", `${o.side > 0 ? "BUY" : "SELL"} ${o.type.toUpperCase()} ${o.qty}${o.tool ? " · auto" : ""}`, "ord", o);
    if (draft) L(draft.price, "#ffc65c", `DRAFT ${draft.side > 0 ? "BUY" : "SELL"} ${draft.type.toUpperCase()} · drag, then Submit`, "draft", draft);
  }
}
function drawOpens() {
  for (const p of panes) { p.opens.forEach((l) => p.series.removePriceLine(l)); p.opens = []; }
  for (const s of new Set(panes.map(paneSym))) withSym(s, () => { for (const p of panes) if (paneSym(p) === sym) opensFor(p); });
}
function opensFor(p) {
  { return;   // KING_KEYOPENS: key opens are drawn as study lines from their own candle (studies())
    if (!prefs.opens || !nowT()) return;
    const day = sessDay(nowT()), marks = { "18:00": "Key open 18:00", "00:00": "Key open midnight", "09:30": "Key open 9:30", "10:00": "Key open 10:00" }, b1 = B["1m"];
    for (let i = b1.i; i >= 0 && i > b1.i - 1500; i--) { const b = b1.bars[i]; if (sessDay(b.t) !== day) break; const k = lhm(loc(b.t)); if (marks[k]) { p.opens.push(p.series.createPriceLine({ price: b.o, color: "rgba(140,155,180,.55)", lineWidth: 1, lineStyle: 1, axisLabelVisible: false, title: marks[k] })); delete marks[k]; } }
  }
}

/* ---------------- context menus + dialogs ---------------- */
// KING_CTXFAST (King, Dec 1): right-click menus pop up instantly, a second right-click while one is open just closes it,
// and every menu opens toward the side of the screen with the most room (its top, middle or bottom lines up with the cursor).
let kCtxRightClose = 0; document.addEventListener("pointerdown", (e) => { if (e.button === 2 && !$("ctx").classList.contains("hidden")) kCtxRightClose = Date.now(); }, true);
function kPlace(m, cx, cy) { m.style.maxHeight = ""; m.style.overflowY = ""; const r = m.getBoundingClientRect(), w = r.width, h = r.height, M = 8, below = innerHeight - cy - M, above = cy - M;
  let top; if (h <= below) top = cy; else if (h <= above) top = cy - h; else if (below >= 240 && below >= above) { top = cy; m.style.maxHeight = below + "px"; m.style.overflowY = "auto"; }   // long menus scroll instead of covering the button that opened them
  else if (above >= 240) { m.style.maxHeight = above + "px"; m.style.overflowY = "auto"; top = M; } else if (h <= innerHeight - 2 * M) top = Math.max(M, Math.min(cy - h / 2, innerHeight - h - M));
  else { top = M; m.style.maxHeight = innerHeight - 2 * M + "px"; m.style.overflowY = "auto"; }
  const left = cx + w + M <= innerWidth ? cx : cx - w >= M ? cx - w : Math.max(M, innerWidth - w - M); m.style.left = Math.round(left) + "px"; m.style.top = Math.round(top) + "px"; }
window.kPlace = kPlace;
function menu(items, cx, cy, again) {   // again: rebuild fn so toggles keep the menu open
  if (!again && Date.now() - kCtxRightClose < 600) { kCtxRightClose = 0; return hideCtx(); }
  items = items.filter(Boolean); const m = $("ctx");
  m.innerHTML = items.map((it, i) => it === "-" ? '<div class="sepm"></div>' : it.h ? `<div class="mh${it.hc ? " " + it.hc : ""}" ${it.hf ? `data-h="${i}"` : ""}>${it.h}</div>` : `<button class="mi ${it.c || ""}" data-i="${i}">${it.t}${it.k ? `<span>${it.k}</span>` : ""}${it.g ? `<i class="mig" data-g="${i}" title="Settings" aria-label="Settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></i>` : ""}</button>`).join("");
  m.dataset.from = ""; m.classList.remove("hidden"); m.style.left = "0px"; m.style.top = "0px"; kPlace(m, cx, cy);
  m.onclick = (e) => { const gr = e.target.closest(".mig"); if (gr) { e.stopPropagation(); const it = items[+gr.dataset.g]; hideCtx(); return it.g(); }   // KING_INDGEAR: the gear opens that indicator's own settings
    const hh = e.target.closest("[data-h]"); if (hh) { const it = items[+hh.dataset.h]; it.hf(); if (again) { const from = m.dataset.from, x = m.style.left, y = m.style.top; again(true); m.dataset.from = from; m.style.left = x; m.style.top = y; } return; }
    const b = e.target.closest(".mi"); if (!b) return; const it = items[+b.dataset.i], keep = it.keep || (again && /^(✓ |\u2003 )/.test(it.t) && !/…$/.test(it.t));
    if (!keep) { hideCtx(); return it.f(); }
    it.f(); if (it.re) { b.firstChild.textContent = it.re(); return; }
    if (again) { const from = m.dataset.from, x = m.style.left, y = m.style.top; again(true); m.dataset.from = from; m.style.left = x; m.style.top = y; } };
}
const hideCtx = () => { $("ctx").classList.add("hidden"); $("ctx").dataset.from = ""; };
let ctxJust = null;
document.addEventListener("pointerdown", (e) => { ctxJust = null; if (!$("ctx").classList.contains("hidden") && $("ctx").dataset.from && e.target.closest("[data-menu-from=\"" + $("ctx").dataset.from + "\"]")) ctxJust = $("ctx").dataset.from; if (!e.target.closest("#ctx")) hideCtx(); if (!e.target.closest(".laywrap")) $("laymenu").classList.add("hidden"); });
// KING_RESETCHART (King, Nov 24): one click back to the latest candle with the price axis fitted again
function resetChart(p) { if (!p || p.dead) return; try { kManual.delete(p.i); p.auto = true; p.chart.priceScale("right").applyOptions({ autoScale: true }); p.chart.timeScale().scrollToRealTime(); p.chart.timeScale().applyOptions({ rightOffset: 8 }); } catch (e) {} try { scaleUI(); } catch (e) {} paint(p); }
window.resetChart = resetChart;
function chartMenu(p, x, y, cx, cy) {
  const l = hitLine(p, y), h = !l && hitDrawing(p, x, y), pr = pOf(p, y, x), lp = last();
  if (l && l.kind === "ord") { const o = l.obj; return menu([{ h: `${o.side > 0 ? "Buy" : "Sell"} ${o.type} ${o.qty} @ ${px2(o.price)}` },
      { t: "Change quantity…", f: async () => { const q = +await ask("Quantity", o.qty); if (q > 0) { o.qty = q; drawOrders(); refresh(); } } }, o.tool ? null : { t: "Change bracket…", f: () => bracketDlg(o) },
      { t: "Cancel order", c: "s", f: () => { orders = orders.filter((z) => z !== o); const d = drawings.find((z) => z.id === o.tool); if (d) d.state = "idle"; drawOrders(); refresh(); repaintAll(); } }], cx, cy); }
  if (l && (l.kind === "sl" || l.kind === "tp")) return menu([{ h: l.kind === "sl" ? "Stop loss" : "Take profit" }, { t: "Move stop to breakeven", f: toBE },
      { t: pos.trail ? "Turn trailing off" : "Trail the stop…", f: async () => { if (pos.trail) pos.trail = 0; else { const v = +await ask("Trail by points", prefs.slPts); if (v > 0) { pos.trail = v; pos.hi = last(); } } drawOrders(); } },
      { t: "Remove " + (l.kind === "sl" ? "stop" : "target"), c: "s", f: () => { if (l.kind === "sl") pos.sl = null; else pos.tp = null; drawOrders(); refresh(); } }, "-", { t: "Close position", k: prefs.keys.close.toUpperCase(), f: () => closeAll() }], cx, cy);
  if (h) { const d = h.d; sel = d; repaintAll();
    if (d.type === "long" || d.type === "short") return menu([{ h: `${d.side > 0 ? "Long" : "Short"} position · ${d.state}` },
        d.state === "armed" ? { t: "Disarm (cancel the auto-entry)", f: () => disarmTool(d) } : d.state === "idle" ? { t: "Arm: auto-enter when price reaches entry", c: d.side > 0 ? "b" : "s", f: () => armTool(d) } : null,
        d.state === "idle" ? { t: "Enter now at market", f: () => { const q = posQty(d); d.qty = q; d.state = "filled"; fill(d.side, q, last(), nowT(), { slPx: d.sl, tpPx: d.tp }, d.id); } } : null,
        { t: "Confluences…" + (d.tags && d.tags.length ? " (" + d.tags.length + ")" : ""), f: () => confDlg(d) },
        ...RISK_PRESETS.map((pr) => ({ t: "\u2003 Risk preset " + pr[0], f: () => { if (d.state === "filled") return toast("Already filled"); applyRisk(d, pr); } })),
        { t: "Settings…", f: () => toolDlg(d) }, { t: "Flip to " + (d.side > 0 ? "short" : "long"), f: () => { if (d.state !== "idle") return toast("Disarm it first"); d.side = -d.side; d.type = d.side > 0 ? "long" : "short"; [d.sl, d.tp] = [rnd(2 * d.entry - d.sl), rnd(2 * d.entry - d.tp)]; repaintAll(); } },
        "-", { t: "Delete", c: "s", k: "Del", f: () => { disarmTool(d); drawings = drawings.filter((z) => z !== d); sel = null; repaintAll(); } }], cx, cy);
    return menu([{ h: d.type }, d.type === "text" ? { t: "Edit text", f: () => { const pp = panes.find((q) => q.i === d.pane) || panes[0]; textEdit(d, pp); } } : null,
      { t: "Clone", f: () => { const c = JSON.parse(JSON.stringify(d)); c.id = did++; drawings.push(c); repaintAll(); } }, { t: "Delete", c: "s", k: "Del", f: () => { drawings = drawings.filter((z) => z !== d); sel = null; repaintAll(); } }], cx, cy); }
  if (pr == null || lp == null) return menu([{ h: "Chart" }, { t: "Reset chart (back to current price)", f: () => resetChart(p) }, { t: "Load a replay first", f: () => {} }], cx, cy);
  const above = pr > lp, q = lotsNow(), br = autoBr(), t = tOf(p, x);
  menu([{ h: `${sym} @ ${px2(pr)} · ${q} lot${q > 1 ? "s" : ""}` }, { t: "Reset chart (back to current price)", f: () => resetChart(p) },
    { t: above ? `Sell limit @ ${px2(pr)}` : `Buy limit @ ${px2(pr)}`, c: above ? "s" : "b", f: () => place(above ? -1 : 1, "limit", pr, q, br) },
    { t: above ? `Buy stop @ ${px2(pr)}` : `Sell stop @ ${px2(pr)}`, c: above ? "b" : "s", f: () => place(above ? 1 : -1, "stop", pr, q, br) },
    { t: "Start the replay from this candle", f: () => { if (pos.qty || orders.length) return toast("Close positions and cancel orders first"); const go = () => { rewinds++; if (rewindTo(bucket(t, p.sec) + Math.max(0, p.sec - 60))) return; $("start").value = fmt(t + 60).replace(" ", "T"); loadReplay(); };   /* KING_HONEST (fix 2): replaying from a past candle asks first */
      wideDlg(`<h3>Going back in time?</h3><p>You've already seen what happens after this candle.</p><p><b>Staying accountable or cheating your backtesting?</b></p><div class="tiny muted">Rewinds this session: ${rewinds}</div>`, [{ t: "No, cancel" }, { t: "Yes, I'm staying accountable", primary: true, f: go }]); } },
    "-", { t: "Long position here", c: "b", k: prefs.keys.long.toUpperCase(), f: () => { newDrawing("long", p, { t, p: pr }); repaintAll(); } },
    { t: "Short position here", c: "s", k: prefs.keys.short.toUpperCase(), f: () => { newDrawing("short", p, { t, p: pr }); repaintAll(); } },
    { t: "Horizontal line here", k: prefs.keys.hline.toUpperCase(), f: () => { newDrawing("hline", p, { t, p: pr }); repaintAll(); } },
    { t: `🔔 Alert at ${px2(pr)}`, f: () => addAlert(pr) }, alerts.length ? { t: `Clear ${alerts.length} alert${alerts.length > 1 ? "s" : ""}`, f: () => { alerts = []; drawAlerts(); } } : null,
    "-", { t: "Chart settings…", f: () => $("chartsetbtn").click() }, { t: "Magnet: " + (prefs.magnet ? "on" : "off"), f: toggleMagnet, keep: true, re: () => "Magnet: " + (prefs.magnet ? "on" : "off") },
    { t: (prefs.hideDraw ? "Show" : "Hide") + " all drawings", keep: true, re: () => (prefs.hideDraw ? "Show" : "Hide") + " all drawings", f: () => { prefs.hideDraw = !prefs.hideDraw; savePrefs(); repaintAll(); } },
    { t: (drawings.length && drawings.every((d) => d.locked) ? "Unlock" : "Lock") + " all drawings", f: () => { const all = drawings.length && drawings.every((d) => d.locked); drawings.forEach((d) => (d.locked = !all)); repaintAll(); toast(all ? "Drawings unlocked" : "🔒 All drawings locked"); } },
    { t: "Remove all drawings", f: () => { drawings.filter((d) => d.state === "armed").forEach(disarmTool); drawings = []; sel = null; repaintAll(); } }], cx, cy);
}
function dlg(html, onOk) { $("dlgbox").classList.remove("wide", "lcmpbox", "stbox"); $("dlgbox").innerHTML = html + '<div class="row" style="margin-top:12px"><button id="dl-x">Cancel</button><button id="dl-ok" class="primary">Save</button></div>'; $("dlg").classList.remove("hidden");
  $("dl-x").onclick = () => $("dlg").classList.add("hidden"); $("dl-ok").onclick = () => { onOk(); $("dlg").classList.add("hidden"); }; }
function toolDlg(d) { dlg(`<h3>${d.side > 0 ? "Long" : "Short"} position</h3><div class="row2"><label>Entry<input id="tdE" type="number" step="0.25" value="${d.entry}"></label><label>Quantity (blank = auto)<input id="tdQ" type="number" value="${d.qty || ""}"></label></div><div class="row2"><label>Stop<input id="tdS" type="number" step="0.25" value="${d.sl}"></label><label>Target<input id="tdT" type="number" step="0.25" value="${d.tp}"></label></div>`,
  () => { d.entry = rnd(+$("tdE").value); d.sl = rnd(+$("tdS").value); d.tp = rnd(+$("tdT").value); d.qty = +$("tdQ").value || null; syncTool(d); repaintAll(); }); }
function bracketDlg(o) { dlg(`<h3>Order bracket</h3><div class="row2"><label>Stop (pts)<input id="bS" type="number" step="0.25" value="${(o.br && o.br.slPts) || prefs.slPts}"></label><label>Target (pts)<input id="bT" type="number" step="0.25" value="${(o.br && o.br.tpPts) || prefs.tpPts}"></label></div>`, () => { o.br = { slPts: +$("bS").value, tpPts: +$("bT").value }; refresh(); }); }
function padDlg() { dlg(`<h3>Scalp pad settings</h3><label>Lot buttons (comma separated)<input id="pdL" value="${prefs.lotset.join(",")}"></label>
  <label class="ck"><input id="pdB" type="checkbox" ${prefs.autoBr ? "checked" : ""}> Auto position bracket on every entry</label><div class="row2"><label>Stop (pts)<input id="pdS" type="number" step="0.25" value="${prefs.slPts}"></label><label>Target (pts)<input id="pdT" type="number" step="0.25" value="${prefs.tpPts}"></label></div>
  <label>Trailing stop (pts, 0 = off)<input id="pdTr" type="number" step="0.25" value="${prefs.trail}"></label><label class="ck"><input id="pdR" type="checkbox" ${prefs.byRisk ? "checked" : ""}> Size by risk instead of lots</label><label>Risk % of balance<input id="pdRp" type="number" step="0.1" value="${prefs.riskp}"></label>`,
  () => { prefs.lotset = $("pdL").value.split(",").map((x) => +x.trim()).filter((x) => x > 0).slice(0, 6); if (!prefs.lotset.length) prefs.lotset = [1]; prefs.autoBr = $("pdB").checked; prefs.slPts = +$("pdS").value; prefs.tpPts = +$("pdT").value; prefs.trail = +$("pdTr").value || 0; prefs.byRisk = $("pdR").checked; prefs.riskp = +$("pdRp").value; savePrefs(); lotsUI(); refresh(); }); }
function lockDlg() { dlg(`<h3>Personal lockout</h3><p class="small muted">Flattens you and blocks new orders. It runs on replay time.</p><label>Lock for<select id="lkS"><option value="day">Rest of this trading day</option><option value="1">1 hour</option><option value="2">2 hours</option><option value="4">4 hours</option><option value="c">Custom hours</option></select></label><label>Custom hours<input id="lkH" type="number" value="3"></label>`,
  () => { if (!nowT()) return toast("Load a replay first"); const v = $("lkS").value, hrs = v === "day" ? null : v === "c" ? +$("lkH").value : +v; flatten(); lock = { why: "Personal lockout", until: hrs == null ? endOfTradingDay(nowT()) : nowT() + hrs * 3600 }; refresh(); }); }
function toggleMagnet() { prefs.magnet = !prefs.magnet; $("magnet").classList.toggle("on", prefs.magnet); savePrefs(); toast("Magnet " + (prefs.magnet ? "on" : "off")); }

/* ---------------- scalp pad (floating) ---------------- */
// KING_PADDOCK (King, Dec 1: "make the scalp pad integrated at the bottom of the charts instead of a floating card - allow it to still pop out"):
// docked, the pad is a strip under the charts; the pop-out button turns it back into the floating card (and the same button docks it again).
function padDockEl() { let col = $("chartcol"); const C = $("charts"); if (!col) { col = document.createElement("div"); col.id = "chartcol"; C.parentElement.insertBefore(col, C); col.appendChild(C);
    const dk = document.createElement("div"); dk.id = "paddock"; col.appendChild(dk); } return $("paddock"); }
function padUI() {
  const pd = $("pad"), dock = prefs.pad.dock !== false && !isPhone(); pd.classList.toggle("hidden", !prefs.pad.show);
  if (dock) { const dk = padDockEl(); if (pd.parentElement !== dk) dk.appendChild(pd); pd.classList.add("docked"); dk.classList.toggle("hidden", !prefs.pad.show); pd.style.left = pd.style.top = pd.style.bottom = pd.style.transform = ""; }
  else { if (pd.parentElement !== document.body) document.body.appendChild(pd); pd.classList.remove("docked"); const dk = $("paddock"); if (dk) dk.classList.add("hidden"); }
  if ($("padpop")) { $("padpop").title = dock ? "Pop the scalp pad out into its own card" : "Dock the scalp pad under the charts"; $("padpop").classList.toggle("on", !dock); }
  $("padshow").textContent = prefs.pad.show ? "Hide scalp pad" : "Show scalp pad";
  $("padx2").classList.toggle("hidden", !prefs.pad.more); $("padmore").classList.toggle("on", !!prefs.pad.more); if (dock) return; $("padshow").textContent = prefs.pad.show ? "Hide scalp pad" : "Show scalp pad";
  $("padx2").classList.toggle("hidden", !prefs.pad.more); $("padmore").classList.toggle("on", !!prefs.pad.more);
  if (prefs.pad.x != null) { pd.style.bottom = "auto"; pd.style.left = Math.max(0, Math.min(prefs.pad.x, innerWidth - 300)) + "px"; pd.style.top = Math.max(0, Math.min(prefs.pad.y, innerHeight - 130)) + "px"; }
  else { const r = $("charts").getBoundingClientRect(); if (r.width) { pd.style.top = "auto"; pd.style.left = Math.round(r.left + r.width / 2 - 150) + "px"; pd.style.bottom = Math.round(innerHeight - r.bottom + 16) + "px"; } }   // default: bottom-centre of the charts
}
(() => { const bar = $("padbar"), pd = $("pad"); let d0 = null;
  if ($("padpop")) $("padpop").onclick = (e) => { e.stopPropagation(); prefs.pad.dock = prefs.pad.dock === false; if (prefs.pad.dock === false && prefs.pad.x == null) { const r = $("charts").getBoundingClientRect(); prefs.pad.x = r.left + r.width / 2 - 150; prefs.pad.y = r.bottom - 150; } savePrefs(); padUI(); };
  bar.addEventListener("pointerdown", (e) => { if (e.target.closest(".pb") || pd.classList.contains("docked")) return; const r = pd.getBoundingClientRect(); d0 = { dx: e.clientX - r.left, dy: e.clientY - r.top }; bar.setPointerCapture(e.pointerId); bar.style.cursor = "grabbing"; });
  bar.addEventListener("pointermove", (e) => { if (!d0) return; pd.style.left = Math.max(0, Math.min(innerWidth - 300, e.clientX - d0.dx)) + "px"; pd.style.top = Math.max(0, Math.min(innerHeight - 120, e.clientY - d0.dy)) + "px"; });
  bar.addEventListener("pointerup", () => { if (!d0) return; d0 = null; bar.style.cursor = ""; const r = pd.getBoundingClientRect(); prefs.pad.x = r.left; prefs.pad.y = r.top; savePrefs(); });
  pd.addEventListener("contextmenu", (e) => { e.preventDefault(); menu([{ h: "Scalp pad" }, { t: "Pad settings…", f: padDlg }, { t: "Auto bracket: " + (prefs.autoBr ? "on" : "off"), f: () => { prefs.autoBr = !prefs.autoBr; savePrefs(); refresh(); } }, { t: "Dock (hide)", f: () => { prefs.pad.show = false; savePrefs(); padUI(); } }], e.clientX, e.clientY); });
})();
function setLots(n) {   // fix 3: contract count syncs to every unfilled long/short tool (and its working order) right away
  prefs.lots = Math.max(1, n); lotsUI(); savePrefs();
  if (!prefs.byRisk) for (const d of drawings) if ((d.type === "long" || d.type === "short") && d.state !== "filled" && d.state !== "done") { d.qty = d.state === "armed" ? prefs.lots : null; const o = orders.find((x) => x.tool === d.id); if (o) o.qty = prefs.lots; }
  drawOrders(); refresh(); repaintAll(); }
function lotsUI() { $("qn").textContent = prefs.lots; $("lots").innerHTML = prefs.lotset.map((n) => `<button data-lot="${n}" class="${n === prefs.lots ? "on" : ""}">${n}</button>`).join(""); }

/* ---------------- DOM ladder ---------------- */
let domDrag = null;
function renderDom() {
  if ($("md-dom").classList.contains("hidden") || last() == null) return; const lp = rnd(last()), rows = [];
  for (let i = 20; i >= -20; i--) { const p = +(lp + i * TICK).toFixed(2), my = orders.filter((o) => o.price === p), mb = my.filter((o) => o.side > 0), ma = my.filter((o) => o.side < 0);
    const tag = (pos.qty && pos.sl === p ? '<span class="tag sl">SL</span>' : "") + (pos.qty && pos.tp === p ? '<span class="tag tp">TP</span>' : "");
    rows.push(`<div class="r${i === 0 ? " last" : ""}${pos.qty && Math.abs(pos.avg - p) < TICK / 2 ? " avg" : ""}"><span class="mb" data-o="${mb.map((o) => o.id).join(",")}">${mb.reduce((s, o) => s + o.qty, 0) || ""}</span><span class="b" data-p="${p}">${p < lp ? "lmt" : p > lp ? "stp" : "mkt"}</span><span class="p">${px2(p)}${tag}</span><span class="s" data-p="${p}">${p > lp ? "lmt" : p < lp ? "stp" : "mkt"}</span><span class="ma" data-o="${ma.map((o) => o.id).join(",")}">${ma.reduce((s, o) => s + o.qty, 0) || ""}</span></div>`); }
  $("dom").innerHTML = rows.join("");
}
$("dom").addEventListener("pointerdown", (e) => { const ids = e.target.dataset.o; if (ids) domDrag = ids.split(",").map(Number); });
$("dom").addEventListener("pointerup", (e) => {
  const row = e.target.closest(".r"); if (!row) { domDrag = null; return; } const p = +row.querySelector(".b").dataset.p;
  if (domDrag) { orders.filter((o) => domDrag.includes(o.id)).forEach((o) => (o.price = p)); domDrag = null; drawOrders(); refresh(); return; }
  if (!e.target.classList.contains("b") && !e.target.classList.contains("s")) return; const lp = rnd(last()), buy = e.target.classList.contains("b"), side = buy ? 1 : -1;
  if (p === lp) return market(side); place(side, (buy ? p < lp : p > lp) ? "limit" : "stop", p, lotsNow(), autoBr());
});

/* ---------------- panels ---------------- */
function refresh() { try { duelTick(); } catch (e) {}
  const bal = balance(), op = openPnlAll(), rp = dayRpl(), cls = (v) => (v >= 0 ? "pos-up" : "pos-dn");
  flashNum("bal", Math.round(bal)); flashNum("rpl", Math.round(rp)); roll($("bal"), money(bal)); roll($("rpl"), money(rp)); $("rpl").className = cls(rp); roll($("upl"), money(op)); $("upl").className = cls(op);
  let [run, peak] = runPeak(); peak = Math.max(peak, acctPeak || 0);
  roll($("ddl"), prefs.mdd ? money(prefs.mdd - (peak - (bal + op))) : "off");
  const L = lockedNow(); $("status").textContent = L ? (lock.until === Infinity ? "Locked" : "Locked · " + Math.max(0, Math.ceil((lock.until - nowT()) / 60)) + "m") : "Active"; $("status").classList.toggle("locked", L); $("status").title = L ? lock.why : "";
  const lp = last(); $("acctname").textContent = acct ? acct.name : `Replay · ${money(sess ? +sess.account_start : prefs.bal).replace(/\.00$/, "")}`;
  $("b-acct").innerHTML = `<table class="bt"><tr><th>Account</th><th>Start</th><th>Balance</th><th>RP&amp;L today</th><th>UP&amp;L</th><th>Drawdown left</th><th>Daily loss limit</th><th>Status</th></tr><tr><td>${$("acctname").textContent}</td><td>${money(sess ? +sess.account_start : prefs.bal)}</td><td>${money(bal)}</td><td class="${cls(rp)}">${money(rp)}</td><td class="${cls(op)}">${money(op)}</td><td>${$("ddl").textContent}</td><td>${prefs.dll ? money(prefs.dll) : "off"}</td><td>${$("status").textContent}</td></tr></table>`;
  $("pbid").textContent = lp != null ? px2(lp) : "—"; $("pask").textContent = lp != null ? px2(lp + TICK) : "—"; $("padsym").textContent = sym;
  $("padpos").innerHTML = pos.qty ? `<span class="${cls(pos.qty)}">${pos.qty > 0 ? "LONG" : "SHORT"} ${Math.abs(pos.qty)}</span> @ ${px2(pos.avg)} · <span class="${cls(openPnl())}">${money(openPnl())}</span>` : "Flat";
  $("clock").textContent = nowT() ? (blind ? "Mystery day · " + fmt(loc(nowT())).slice(11) : fmt(loc(nowT()))) + " NY" : "—";
  $("sb-br").textContent = prefs.autoBr ? `SL ${prefs.slPts} / TP ${prefs.tpPts} pts` : "off"; $("sb-sz").textContent = prefs.byRisk ? prefs.riskp + "% risk" : prefs.lots + " lot(s)"; $("sb-tr").textContent = prefs.trail ? prefs.trail + " pts" : "off";
  const bgPos = otherSyms().filter((k) => CTX[k].pos.qty).map((k) => withSym(k, () => `<tr><td>${sym}</td><td class="${cls(pos.qty)}">${pos.qty > 0 ? "Long" : "Short"}</td><td>${Math.abs(pos.qty)}</td><td>${px2(pos.avg)}</td><td>${px2(last())}</td><td>${px2(pos.sl)}</td><td>${px2(pos.tp)}</td><td class="${cls(openPnl())}">${money(openPnl())}</td><td class="tiny muted">click its chart to manage</td></tr>`)).join("");
  const opA = openPnl();
  $("b-pos").innerHTML = pos.qty || bgPos ? `<table class="bt"><tr><th>Symbol</th><th>Side</th><th>Qty</th><th>Avg</th><th>Last</th><th>Stop</th><th>Target</th><th>UPL</th><th></th></tr>${pos.qty ? `<tr><td>${sym}</td><td class="${cls(pos.qty)}">${pos.qty > 0 ? "Long" : "Short"}</td><td>${Math.abs(pos.qty)}</td><td>${px2(pos.avg)}</td><td>${px2(lp)}</td><td>${px2(pos.sl)}</td><td>${px2(pos.tp)}</td><td class="${cls(opA)}">${money(opA)}</td><td><button data-a="close">Close</button> <button data-a="rev">Reverse</button> <button data-a="be">BE</button></td></tr>` : ""}${bgPos}</table>` : '<div class="empty">Flat</div>';
  $("b-ord").innerHTML = orders.length ? `<table class="bt"><tr><th>Side</th><th>Type</th><th>Qty</th><th>Price</th><th>Bracket</th><th></th></tr>${orders.map((o) => `<tr><td class="${cls(o.side)}">${o.side > 0 ? "Buy" : "Sell"}</td><td>${o.type}${o.tool ? " (position tool)" : ""}</td><td>${o.qty}</td><td>${px2(o.price)}</td><td>${o.br ? (o.br.slPx != null ? `SL ${px2(o.br.slPx)} / TP ${px2(o.br.tpPx)}` : `SL ${o.br.slPts} / TP ${o.br.tpPts} pts`) : "—"}</td><td><button data-c="${o.id}">Cancel</button></td></tr>`).join("")}</table>` : '<div class="empty">No working orders</div>';
  $("ordn").textContent = orders.length ? "(" + orders.length + ")" : "";
  $("b-hist").innerHTML = hist.length ? `<table class="bt"><tr><th>Time (NY)</th><th>Symbol</th><th>Side</th><th>Qty</th><th>Entry</th><th>Exit</th><th>Result</th><th>R</th><th>P&L</th></tr>${hist.slice().reverse().map((t) => `<tr><td>${fmt(loc(t.t_entry)).slice(5)}</td><td>${t.symbol || ""}</td><td>${t.dir > 0 ? "Long" : "Short"}</td><td>${t.qty}</td><td>${px2(t.entry)}</td><td>${px2(t.exit)}</td><td>${t.outcome}</td><td>${t.r ?? "—"}</td><td class="${cls(t.pnl)}">${money(t.pnl)}</td></tr>`).join("")}</table>` : '<div class="empty">No trades this session</div>';
  const w = hist.filter(isW).length; $("bstat").textContent = hist.length ? `${hist.length} trades · ${Math.round((100 * w) / hist.length)}% win · net ${money(hist.reduce((s, t) => s + t.pnl, 0))}` : "";
  const sl = +$("o-sl").value, q = +$("o-qty").value, tp = +$("o-tp").value || 0; $("o-risk").innerHTML = sl && q ? `Risk <b>${money(sl * q * inst.pt + fee(q))}</b> · reward <b>${money(tp * q * inst.pt)}</b> · <b>${(tp / sl).toFixed(2)}R</b>` : "";
  renderDom();
}

/* ---------------- feel: sounds (made here with Web Audio, no files), haptics, number flashes ---------------- */
let AC = null;
function sfx(kind) {
  // KING_SOUND3 (Nov 22): sound packs. Every regular theme shares one soft pack. Each specialty theme has its own pack built
  // from its world: Legacy = cold synth with echo, Sweden = wooden marimba + woodblock, Rave = kick / hat / riser, Waifu = bubbles + chimes.
  if (prefs.sound === false) return; try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  const now = performance.now(); sfx._t = sfx._t || {}; if (now - (sfx._t[kind] || 0) < 45) return; sfx._t[kind] = now;
  const t0 = AC.currentTime + 0.005, V = (prefs.vol ?? 60) / 100 * 0.2, pack = prefs.skin || (prefs.waifu ? "waifu" : prefs.appTheme && STYLE_THEMES[prefs.appTheme.id] && STYLE_THEMES[prefs.appTheme.id].chip ? "chip" : "soft");
  const bus = AC.createGain(); bus.gain.value = 1; bus.connect(AC.destination);
  let echo = null; if (pack === "legacy") { const d = AC.createDelay(), fb = AC.createGain(), lp = AC.createBiquadFilter(); d.delayTime.value = 0.16; fb.gain.value = 0.32; lp.type = "lowpass"; lp.frequency.value = 2600; bus.connect(d); d.connect(lp).connect(fb).connect(d); lp.connect(AC.destination); echo = d; }
  const tone = (f, at, dur, o = {}) => { const osc = AC.createOscillator(), g = AC.createGain(); osc.type = o.type || "sine"; const s = t0 + at;
    osc.frequency.setValueAtTime(f, s); if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, s + (o.glide || dur)); if (o.det) osc.detune.value = o.det;
    let node = osc; if (o.lp) { const fl = AC.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.setValueAtTime(o.lp, s); if (o.lpTo) fl.frequency.exponentialRampToValueAtTime(o.lpTo, s + dur); fl.Q.value = o.q || 0.7; osc.connect(fl); node = fl; }
    const v = (o.v ?? 1) * V; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(v, s + (o.a || 0.006)); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    node.connect(g).connect(bus); osc.start(s); osc.stop(s + dur + 0.05); };
  const noise = (at, dur, o = {}) => { const s = t0 + at, n = AC.createBufferSource(), b = AC.createBuffer(1, Math.ceil(AC.sampleRate * dur), AC.sampleRate), c = b.getChannelData(0);
    for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1; n.buffer = b; const f = AC.createBiquadFilter(); f.type = o.ft || "bandpass"; f.frequency.setValueAtTime(o.f || 2000, s); if (o.fTo) f.frequency.exponentialRampToValueAtTime(o.fTo, s + dur); f.Q.value = o.q || 1;
    const g = AC.createGain(), v = (o.v ?? 1) * V; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(v, s + (o.a || 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, s + dur); n.connect(f).connect(g).connect(bus); n.start(s); };
  const saw = (f, at, dur, o = {}) => [-24, -12, 0, 12, 24].forEach((dt) => tone(f, at, dur, { ...o, type: "sawtooth", det: dt + (o.det2 || 0) * Math.sign(dt), v: (o.v ?? 1) * 0.42, a: o.a || 0.004 }));
  const sub = (at, f, dur, v) => tone(f, at, dur, { to: Math.max(28, f * 0.36), glide: dur * 0.6, v: v ?? 1, a: 0.002 });
  if (pack === "rave") { try { bus.disconnect(); const sh = AC.createWaveShaper(), n = 1024, cu = new Float32Array(n); for (let k = 0; k < n; k++) { const x = (k / n) * 2 - 1; cu[k] = Math.tanh(x * 3.2); } sh.curve = cu; const lim = AC.createDynamicsCompressor(); lim.threshold.value = -10; lim.ratio.value = 12; bus.connect(sh).connect(lim).connect(AC.destination); } catch (e) {} }
  const P = {
    soft: {   // all regular themes: felt + glass, very quiet
      tap: () => noise(0, 0.03, { f: 1800, q: 0.9, v: 0.35 }),
      nav: () => { noise(0, 0.16, { ft: "lowpass", f: 600, fTo: 2400, q: 0.5, v: 0.22, a: 0.03 }); tone(392, 0.02, 0.18, { v: 0.12, a: 0.02 }); },
      select: () => { noise(0, 0.025, { f: 2600, v: 0.3 }); tone(784, 0, 0.08, { v: 0.1 }); },
      open: () => noise(0, 0.12, { ft: "lowpass", f: 500, fTo: 1800, v: 0.2, a: 0.02 }),
      close: () => noise(0, 0.1, { ft: "lowpass", f: 1800, fTo: 500, v: 0.16, a: 0.01 }),
      sheet: () => { noise(0, 0.22, { ft: "lowpass", f: 400, fTo: 1600, v: 0.22, a: 0.05 }); tone(523, 0.05, 0.3, { v: 0.1, a: 0.04 }); },
      notify: () => { tone(880, 0, 0.35, { v: 0.16 }); tone(1318, 0.09, 0.4, { v: 0.12 }); },
      on: () => tone(660, 0, 0.09, { to: 880, v: 0.14 }), off: () => tone(880, 0, 0.09, { to: 620, v: 0.12 }),
      type: () => noise(0, 0.012, { f: 3800, v: 0.12 }),
      fill: () => { tone(880, 0, 0.1, { type: "triangle", v: 0.5 }); tone(1320, 0.05, 0.14, { v: 0.35 }); },
      win: () => [660, 880, 1320].forEach((f, i) => tone(f, i * 0.07, 0.24, { v: 0.4 })),
      loss: () => { tone(330, 0, 0.2, { type: "triangle", v: 0.4 }); tone(247, 0.1, 0.32, { type: "triangle", v: 0.32 }); },
      error: () => { tone(392, 0, 0.12, { type: "triangle", v: 0.3 }); tone(349, 0.08, 0.16, { type: "triangle", v: 0.26 }); } },
    legacy: {   // cold light: detuned synth through a closing filter, everything leaves an echo trail
      tap: () => tone(2093, 0, 0.05, { type: "square", lp: 3000, v: 0.12 }),
      nav: () => { tone(110, 0, 0.5, { type: "sawtooth", lp: 300, lpTo: 2800, q: 6, v: 0.32, a: 0.02, det: -8 }); tone(110, 0, 0.5, { type: "sawtooth", lp: 300, lpTo: 2800, q: 6, v: 0.32, a: 0.02, det: 8 }); },
      select: () => tone(1568, 0, 0.07, { type: "square", lp: 2400, v: 0.12 }),
      open: () => [523, 784, 1046].forEach((f, i) => tone(f, i * 0.04, 0.12, { type: "sawtooth", lp: 1800, v: 0.12 })),
      close: () => [1046, 784].forEach((f, i) => tone(f, i * 0.04, 0.1, { type: "sawtooth", lp: 1500, v: 0.1 })),
      sheet: () => tone(220, 0, 0.6, { type: "sawtooth", lp: 200, lpTo: 3200, q: 8, v: 0.3, a: 0.05 }),
      notify: () => { tone(1318, 0, 0.3, { type: "triangle", v: 0.2 }); tone(1975, 0.12, 0.35, { type: "triangle", v: 0.16 }); },
      on: () => tone(440, 0, 0.12, { type: "square", to: 880, lp: 2000, v: 0.12 }), off: () => tone(880, 0, 0.12, { type: "square", to: 440, lp: 2000, v: 0.1 }),
      type: () => tone(3136, 0, 0.02, { type: "square", lp: 4000, v: 0.05 }),
      fill: () => { tone(1046, 0, 0.12, { type: "sawtooth", lp: 2600, v: 0.3 }); tone(1568, 0.06, 0.16, { type: "sawtooth", lp: 2600, v: 0.24 }); },
      win: () => [523, 784, 1046, 1568].forEach((f, i) => tone(f, i * 0.08, 0.35, { type: "sawtooth", lp: 3000, v: 0.24 })),
      loss: () => tone(220, 0, 0.6, { type: "sawtooth", to: 110, lp: 900, lpTo: 200, v: 0.32 }),
      error: () => tone(155, 0, 0.3, { type: "square", lp: 800, v: 0.22 }) },
    sweden: {   // wood: marimba bars (sine + 4x partial, fast decay) and a woodblock tick, Nordic pentatonic
      tap: () => { noise(0, 0.025, { f: 1000, q: 6, v: 0.6 }); },
      nav: () => { [587, 880].forEach((f, i) => { tone(f, i * 0.07, 0.5, { v: 0.45 }); tone(f * 4, i * 0.07, 0.07, { v: 0.12 }); }); },
      select: () => { tone(784, 0, 0.3, { v: 0.32 }); tone(3136, 0, 0.05, { v: 0.08 }); },
      open: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.05, 0.3, { v: 0.26 })),
      close: () => [784, 523].forEach((f, i) => tone(f, i * 0.05, 0.28, { v: 0.22 })),
      sheet: () => { tone(392, 0, 0.7, { v: 0.36 }); tone(1568, 0, 0.08, { v: 0.1 }); },
      notify: () => [880, 1175, 1318].forEach((f, i) => tone(f, i * 0.09, 0.5, { v: 0.3 })),
      on: () => noise(0, 0.03, { f: 1400, q: 8, v: 0.6 }), off: () => noise(0, 0.03, { f: 900, q: 8, v: 0.55 }),
      type: () => noise(0, 0.015, { f: 1200, q: 8, v: 0.25 }),
      fill: () => { tone(880, 0, 0.45, { v: 0.5 }); tone(3520, 0, 0.06, { v: 0.12 }); },
      win: () => [587, 698, 880, 1175].forEach((f, i) => tone(f, i * 0.08, 0.6, { v: 0.42 })),
      loss: () => [440, 349].forEach((f, i) => tone(f, i * 0.12, 0.7, { v: 0.4 })),
      error: () => noise(0, 0.08, { f: 400, q: 4, v: 0.6 }) },
    rave: {   // Ryan (KING_RAVEBASS, Nov 22): no notes, no music. Heavy detuned saw walls and sub-bass hits through a drive.
      tap: () => { sub(0, 70, 0.09, 0.7); },
      nav: () => { saw(55, 0, 0.32, { lp: 180, lpTo: 2400, v: 0.5 }); sub(0, 90, 0.28, 1.1); },
      select: () => { saw(110, 0, 0.12, { lp: 900, lpTo: 300, v: 0.35 }); },
      open: () => { saw(41, 0, 0.42, { lp: 120, lpTo: 3200, q: 9, v: 0.45, a: 0.2 }); },
      close: () => { saw(82, 0, 0.3, { lp: 3000, lpTo: 120, q: 9, v: 0.4 }); },
      sheet: () => { sub(0, 110, 0.5, 1.2); saw(41, 0, 0.55, { lp: 200, lpTo: 2600, q: 6, v: 0.5 }); },
      notify: () => { sub(0, 80, 0.2, 0.9); sub(0.16, 80, 0.22, 0.9); },
      on: () => { sub(0, 100, 0.16, 0.9); saw(73, 0, 0.12, { lp: 400, lpTo: 1800, v: 0.3 }); }, off: () => { saw(73, 0, 0.14, { lp: 1800, lpTo: 200, v: 0.3 }); },
      type: () => { sub(0, 60, 0.04, 0.35); },
      fill: () => { sub(0, 120, 0.4, 1.3); saw(55, 0, 0.36, { lp: 300, lpTo: 4000, q: 7, v: 0.55 }); },
      win: () => { saw(36, 0, 0.9, { lp: 100, lpTo: 5000, q: 10, v: 0.5, a: 0.6 }); sub(0.62, 130, 0.7, 1.4); saw(55, 0.62, 0.5, { lp: 3500, lpTo: 400, v: 0.6 }); },
      loss: () => { saw(65, 0, 0.8, { lp: 2400, lpTo: 90, q: 6, v: 0.5, to: 30 }); sub(0, 70, 0.6, 1.1); },
      error: () => { saw(46, 0, 0.3, { lp: 600, v: 0.5, det2: 40 }); } },
    chip: {   // Blocky / Pixel / 8-bit: square-wave console blips
      tap: () => tone(1046, 0, 0.04, { type: "square", v: 0.12 }),
      nav: () => [523, 784].forEach((f, i) => tone(f, i * 0.05, 0.07, { type: "square", v: 0.14 })),
      select: () => tone(1568, 0, 0.05, { type: "square", v: 0.12 }),
      open: () => [392, 523, 659].forEach((f, i) => tone(f, i * 0.035, 0.05, { type: "square", v: 0.12 })),
      close: () => [659, 392].forEach((f, i) => tone(f, i * 0.035, 0.05, { type: "square", v: 0.1 })),
      sheet: () => tone(262, 0, 0.16, { type: "square", to: 784, glide: 0.12, v: 0.12 }),
      notify: () => [988, 1318].forEach((f, i) => tone(f, i * 0.08, 0.12, { type: "square", v: 0.14 })),
      on: () => tone(660, 0, 0.06, { type: "square", to: 990, v: 0.12 }), off: () => tone(990, 0, 0.06, { type: "square", to: 660, v: 0.1 }),
      type: () => tone(2093, 0, 0.015, { type: "square", v: 0.05 }),
      fill: () => [784, 1046, 1568].forEach((f, i) => tone(f, i * 0.04, 0.08, { type: "square", v: 0.22 })),
      win: () => [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, i * 0.07, 0.09, { type: "square", v: 0.2 })),
      loss: () => [392, 330, 262, 196].forEach((f, i) => tone(f, i * 0.1, 0.12, { type: "square", v: 0.2 })),
      error: () => noise(0, 0.12, { ft: "lowpass", f: 900, v: 0.5 }) },
    waifu: {   // kawaii: bubble pops, sparkles, music-box chimes, boings
      tap: () => tone(600, 0, 0.06, { to: 1400, glide: 0.04, v: 0.3 }),
      nav: () => [1568, 2093, 2637, 3136].forEach((f, i) => tone(f, i * 0.035, 0.16, { type: "triangle", v: 0.18 })),
      select: () => tone(900, 0, 0.08, { to: 1800, glide: 0.05, v: 0.26 }),
      open: () => tone(400, 0, 0.18, { to: 1200, glide: 0.12, v: 0.26 }),
      close: () => tone(1200, 0, 0.16, { to: 450, glide: 0.12, v: 0.22 }),
      sheet: () => [1046, 1318, 1568, 2093].forEach((f, i) => tone(f, i * 0.06, 0.4, { type: "triangle", v: 0.2 })),
      notify: () => [2093, 2637].forEach((f, i) => tone(f, i * 0.1, 0.6, { type: "triangle", v: 0.22 })),
      on: () => tone(300, 0, 0.22, { to: 900, glide: 0.08, v: 0.28 }), off: () => tone(900, 0, 0.2, { to: 300, glide: 0.1, v: 0.24 }),
      type: () => tone(1800, 0, 0.03, { to: 2600, v: 0.08 }),
      fill: () => [1318, 1760].forEach((f, i) => tone(f, i * 0.05, 0.25, { type: "triangle", v: 0.32 })),
      win: () => [1046, 1318, 1568, 2093, 2637].forEach((f, i) => tone(f, i * 0.06, 0.45, { type: "triangle", v: 0.26 })),
      loss: () => tone(700, 0, 0.4, { to: 250, glide: 0.35, v: 0.3 }),
      error: () => tone(500, 0, 0.2, { to: 300, v: 0.26 }) } };
  const pk = P[pack] || P.soft, alias = { click: "tap", toggleOn: "on", toggleOff: "off", lock: "error" };
  const fn = pk[alias[kind] || kind] || P.soft[alias[kind] || kind]; if (fn) try { fn(); } catch (e) {}
}
function buzz(ms) { if (prefs.haptics !== false && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {} }

// KING_STAGELOAD (Nov 22, King): Stats + Journal load in three beats: empty widgets, then their titles, then the data,
// each widget's numbers counting up in reading order (left to right, top to bottom) until the page is full.
const STAGE = { "v-stats": { w: "#st-kpi > div, .card", t: "h4, #st-kpi > div > span" }, "v-tj": { w: ".jw:not(.jadd), .jkpi > div, .jsts > div", t: "header > b, .jst > span" } };
function stagePre(id) { const r = $(id); if (!r || !document.body.classList.contains("ui2") || matchMedia("(prefers-reduced-motion: reduce)").matches) return; r.classList.add("kpre"); clearTimeout(r._kpre); r._kpre = setTimeout(() => r.classList.remove("kpre"), 6000); }
// KING_STAGEQUIET (Nov 22): wait until the page stops re-drawing (data arriving in pieces caused the glitching), then play the load once
function stageLoad(id) { const r = $(id); if (!r || !r.classList.contains("kpre")) return; clearTimeout(r._kpre); clearTimeout(r._kq); if (r._mo) r._mo.disconnect();
  const t0 = performance.now(), go = () => { if (r._mo) r._mo.disconnect(); r._mo = null; stageRun(id); };
  r._mo = new MutationObserver(() => { clearTimeout(r._kq); r._kq = setTimeout(go, performance.now() - t0 > 2200 ? 0 : 220); }); r._mo.observe(r, { childList: true, subtree: true, characterData: true });
  r._kq = setTimeout(go, 220); }
function stageRun(id) {   // KING_STAGE2 (Nov 22, King): empty widgets sweep in left to right (quick), then titles, then the data follows in the same order
  const r = $(id), cf = STAGE[id]; if (!r) return;
  if (!r.classList.contains("kpre")) return; const tok = (r._ktok = (r._ktok || 0) + 1), IE = "cubic-bezier(.95,.05,.795,.035)";
  const W = [...r.querySelectorAll(cf.w)].filter((e) => e.getClientRects().length).map((e) => ({ e, b: e.getBoundingClientRect() }));
  W.sort((a, b) => Math.abs(a.b.top - b.b.top) > 12 ? a.b.top - b.b.top : a.b.left - b.b.left);
  W.forEach(({ e }) => { e.classList.add("ksk"); e.querySelectorAll(cf.t).forEach((t) => t.classList.add("ksk-t")); });
  const gap = Math.min(28, 420 / Math.max(1, W.length)), shellEnd = W.length * gap + 260;
  r.classList.remove("kpre"); r.classList.add("kst0");
  W.forEach(({ e }, i) => { try { e.animate([{ opacity: 0, transform: "translateY(10px) scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: i * gap, easing: IE, fill: "backwards" }); } catch (x) {} });
  setTimeout(() => { if (r._ktok === tok) r.classList.add("kst1"); }, shellEnd);
  const dataAt = shellEnd + 200, dgap = Math.min(45, 700 / Math.max(1, W.length));
  W.forEach(({ e }, i) => setTimeout(() => { if (r._ktok !== tok) return; e.classList.remove("ksk"); e.classList.add("kshow"); countUp(e, cf.t); e.querySelectorAll("canvas, svg").forEach((c) => { try { c.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 900, easing: "cubic-bezier(.95,.05,.795,.035)" }); } catch (x) {} });   /* KING_DRAWON */ if (i === W.length - 1) setTimeout(() => r.classList.remove("kst0", "kst1"), 900); }, dataAt + i * dgap));
}
function countUp(el, tsel) {
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => /\d/.test(n.nodeValue) && !n.parentElement.closest(tsel + ",.jcal,[class*=cal] header,script,style,svg,canvas,select,option,input,textarea,button") ? 1 : 2 });
  const N = []; let n; while ((n = tw.nextNode()) && N.length < 80) N.push({ n, src: n.nodeValue });
  if (!N.length) return; const RX = /\d{4}-\d\d-\d\d|\d{1,2}:\d\d|\d[\d,]*(?:\.\d+)?/g, t0 = performance.now(), D = 720;
  const step = (now) => { const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3);
    for (const o of N) { if (!o.n.isConnected) continue; o.n.nodeValue = k >= 1 ? o.src : o.src.replace(RX, (m) => { if (/[-:]/.test(m) || /^(19|20)\d\d$/.test(m) || /^\d{1,2}$/.test(o.src.trim())) return m; const dec = (m.split(".")[1] || "").length, v = parseFloat(m.replace(/,/g, "")) * e;
      return m.includes(",") || v >= 1000 && /,/.test(m) ? v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec); }); }
    if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
// KING_SPOT: feed the pointer position to the card under it (one listener, rAF-batched)
{ let q = null, ev = null; addEventListener("pointermove", (e) => { ev = e; if (q) return; q = requestAnimationFrame(() => { q = null; if (!document.body.classList.contains("ui2")) return;
  const c = ev.target.closest && ev.target.closest(".card,.jw,#st-kpi>div,.setc,.acard"); if (!c) return; const r = c.getBoundingClientRect(); c.style.setProperty("--mx", ev.clientX - r.left + "px"); c.style.setProperty("--my", ev.clientY - r.top + "px"); }); }, { passive: true }); }
// KING_DIAL (Nov 22, King): every slider is now a horizontal dial. Drag it sideways (or scroll / arrow keys), it ticks as it turns,
// and it always reaches the exact min and max. The real <input type=range> stays underneath so every setting keeps working.
const KDIAL = { list: new Set() };
function dialTick(big) { if (prefs.sound === false) return; try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain(), f = AC.createBiquadFilter();
  o.type = "square"; o.frequency.value = big ? 2400 : 3200; f.type = "bandpass"; f.frequency.value = big ? 2200 : 3400; f.Q.value = 4; const v = (prefs.vol ?? 60) / 100 * (big ? 0.07 : 0.035);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018); o.connect(f).connect(g).connect(AC.destination); o.start(t); o.stop(t + 0.03); } catch (e) {} }
function dialMake(inp) {
  if (inp._kd || !inp.isConnected) return; const d = document.createElement("div"); inp._kd = d; d.className = "kdial"; d.tabIndex = 0; d.setAttribute("role", "slider");
  d.setAttribute("aria-label", inp.getAttribute("aria-label") || (inp.closest("label") && inp.closest("label").textContent.trim()) || "Dial");
  d.innerHTML = '<div class="kdr"></div><i class="kdn"></i><b class="kdv"></b>'; inp.after(d); inp.classList.add("kdhid"); KDIAL.list.add(d);
  const mn = () => +(inp.min || 0), mx = () => +(inp.max || 100), st = () => +(inp.step) || 1, span = () => Math.max(st(), mx() - mn());
  const PX = () => Math.max(1.6, Math.min(9, 220 / (span() / st())));   // pixels per step: small ranges turn chunky, big ones fine
  const draw = () => { const v = +inp.value, s = st(), px = PX(), off = ((v - mn()) / s) * px, R = d.firstChild;
    R.style.setProperty("--px", px + "px"); R.style.setProperty("--maj", px * Math.max(1, Math.round(10 / Math.max(1, Math.round(span() / s / 100) || 1))) + "px"); R.style.backgroundPositionX = `calc(50% + ${off}px)`;   /* KING_DIAL: the ruler moves with your finger */
    d.querySelector(".kdv").textContent = (inp.dataset.fmt === "%" ? Math.round(((v - mn()) / span()) * 100) + "%" : String(+v.toFixed(4)));
    d.setAttribute("aria-valuenow", v); d.setAttribute("aria-valuemin", mn()); d.setAttribute("aria-valuemax", mx());
    d.classList.toggle("atmin", v <= mn()); d.classList.toggle("atmax", v >= mx()); d._last = v; };
  const set = (v, fire) => { const s = st(); v = Math.min(mx(), Math.max(mn(), Math.round((v - mn()) / s) * s + mn())); v = +v.toFixed(6); if (v === +inp.value) { draw(); return; }
    const prev = +inp.value, crossedBig = Math.floor((prev - mn()) / (span() / 10)) !== Math.floor((v - mn()) / (span() / 10)) || v === mn() || v === mx();
    inp.value = v; draw(); dialTick(crossedBig); inp.dispatchEvent(new Event("input", { bubbles: true })); if (fire) inp.dispatchEvent(new Event("change", { bubbles: true })); };
  let drag = null; d.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); d.setPointerCapture(e.pointerId); drag = { x: e.clientX, v: +inp.value }; d.classList.add("drag"); d.focus({ preventScroll: true }); });
  d.addEventListener("pointermove", (e) => { if (!drag) return; e.stopPropagation(); set(drag.v + ((e.clientX - drag.x) / PX()) * st()); });
  const end = (e) => { if (!drag) return; drag = null; d.classList.remove("drag"); inp.dispatchEvent(new Event("change", { bubbles: true })); };
  d.addEventListener("pointerup", end); d.addEventListener("pointercancel", end); ["mousedown", "touchstart"].forEach((ev) => d.addEventListener(ev, (e) => e.stopPropagation()));
  d.addEventListener("wheel", (e) => { e.preventDefault(); set(+inp.value + Math.sign(e.deltaY || e.deltaX) * st() * -1, true); }, { passive: false });
  d.addEventListener("keydown", (e) => { const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (k) { e.preventDefault(); set(+inp.value + k * st() * (e.shiftKey ? 10 : 1), true); }
    if (e.key === "Home") set(mn(), true); if (e.key === "End") set(mx(), true); });
  d._draw = draw; draw();
}
function dialScan(root) { (root || document).querySelectorAll('input[type="range"]').forEach(dialMake); }
new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches && n.matches('input[type="range"]')) dialMake(n); else if (n.querySelector) dialScan(n); } }).observe(document.documentElement, { childList: true, subtree: true });
setInterval(() => { for (const d of KDIAL.list) { if (!d.isConnected) { KDIAL.list.delete(d); continue; } const inp = d.previousElementSibling; if (inp && +inp.value !== d._last && d.offsetParent) d._draw(); } }, 400);
dialScan();
// KING_POPFROM (Nov 22, King): every pop-out grows out of the spot you clicked and shrinks back into it when it closes (inExpo).
const POPSEL = "#ctx,.menu,.dlg,.ddm,.lblpop,.cspop,.tplpop,.botpop,.fbpop,.rmenu,.dpwrap,#review,.csbox,.toast,#qmtip,#rhtip,.tip,.wdlg,#media,.sheet";
const POPE = { in: "cubic-bezier(.95,.05,.795,.035)", out: "cubic-bezier(.95,.05,.795,.035)" }; let popPt = { x: innerWidth / 2, y: innerHeight / 2, t: 0 };
addEventListener("pointerdown", (e) => { popPt = { x: e.clientX, y: e.clientY, t: performance.now() }; }, true);
addEventListener("contextmenu", (e) => { popPt = { x: e.clientX, y: e.clientY, t: performance.now() }; }, true);
function popOn() { return document.body.classList.contains("ui2") && !matchMedia("(prefers-reduced-motion: reduce)").matches; }
function popOrigin(el) { const r = el.getBoundingClientRect(), fresh = performance.now() - popPt.t < 1500, x = fresh ? popPt.x : r.left + r.width / 2, y = fresh ? popPt.y : r.top + r.height / 2;
  return { r, ox: Math.max(-40, Math.min(r.width + 40, x - r.left)), oy: Math.max(-40, Math.min(r.height + 40, y - r.top)) }; }
function popIn(el) { if (!popOn() || el._popIn) return; const big = el.matches(".dlg,.csbox,#media,.wdlg"), small = el.matches(".toast,.tip,#qmtip,#rhtip");
  requestAnimationFrame(() => { if (!el.isConnected || !el.getClientRects().length) return; keepOnScreen(el); const { ox, oy } = popOrigin(el); el._popO = { ox, oy };
    try { el._popIn = el.animate([{ transformOrigin: `${ox}px ${oy}px`, transform: `scale(${small ? .7 : big ? .55 : .35})`, opacity: 0 }, { transformOrigin: `${ox}px ${oy}px`, transform: "none", opacity: 1 }], { duration: small ? 220 : big ? 420 : 300, easing: POPE.in });
      el._popIn.onfinish = el._popIn.oncancel = () => (el._popIn = null); } catch (e) {} }); }
function popOut(el, rect) { if (!popOn() || !rect || rect.width < 4 || el.matches(".toast,.tip,#qmtip,#rhtip")) return; const c = el.cloneNode(true); c.removeAttribute("id"); c.classList.remove("hidden"); c.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
  const cs = el._popCS; Object.assign(c.style, { position: "fixed", left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px", margin: "0", pointerEvents: "none", zIndex: 2147481000, display: cs || "" }); c.classList.add("kpopghost");
  document.body.appendChild(c); const o = el._popO || { ox: rect.width / 2, oy: rect.height / 2 };
  try { const a = c.animate([{ transformOrigin: `${o.ox}px ${o.oy}px`, transform: "none", opacity: 1 }, { transformOrigin: `${o.ox}px ${o.oy}px`, transform: "scale(.4)", opacity: 0 }], { duration: 240, easing: POPE.out, fill: "forwards" }); a.onfinish = () => c.remove(); } catch (e) { c.remove(); }
  setTimeout(() => c.remove(), 600); }
(() => { const seen = new WeakMap(); const isPop = (n) => n.nodeType === 1 && n.matches && n.matches(POPSEL);
  const vis = (n) => !n.classList.contains("hidden") && n.getClientRects().length > 0;
  const remember = (n) => { if (vis(n)) { const r = n.getBoundingClientRect(); seen.set(n, r); n._popCS = getComputedStyle(n).display; } };
  new MutationObserver((ms) => { if (!popOn()) return; for (const m of ms) {
    if (m.type === "attributes" && isPop(m.target)) { const n = m.target, was = (m.oldValue || "").split(/\s+/).includes("hidden"), now = n.classList.contains("hidden");
      if (was && !now) { popIn(n); setTimeout(() => remember(n), 450); } else if (!was && now) { popOut(n, seen.get(n)); seen.delete(n); } }
    if (m.type === "childList") { m.addedNodes.forEach((n) => { if (isPop(n) && vis(n)) { popIn(n); setTimeout(() => remember(n), 450); } else if (n.querySelectorAll) n.querySelectorAll(".dlg").forEach((d) => { popIn(d); setTimeout(() => remember(d), 450); }); });
      m.removedNodes.forEach((n) => { if (n.nodeType !== 1 || n.classList.contains("kpopghost")) return; const d = isPop(n) ? n : n.querySelector && n.querySelector(".dlg"); if (d && seen.get(d)) { popOut(d, seen.get(d)); seen.delete(d); } }); } } })
    .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
  // keep rects fresh for things that move while open (menus repositioned after showing)
  setInterval(() => document.querySelectorAll(POPSEL).forEach((n) => { if (vis(n)) remember(n); }), 500); })();
// KING_ALIVE (Nov 22, King): the Animated theme lives. Small original critters walk along the bottom of the screen and the top bar,
// stop to look around, hop when your pointer gets close, and turn back at the edges. Pointer-proof (they never block a click).
const CRIT = { on: false, list: [], raf: 0, mx: -999, my: -999 };
addEventListener("pointermove", (e) => { CRIT.mx = e.clientX; CRIT.my = e.clientY; }, { passive: true });
function critSvg(c1, c2) { return `<svg viewBox="0 0 26 26"><g class="lg"><rect x="8" y="17" width="2.4" height="7" rx="1.2" fill="${c2}"/></g><g class="lg lg2"><rect x="15.6" y="17" width="2.4" height="7" rx="1.2" fill="${c2}"/></g>
  <path d="M13 3.5v-2.2" stroke="${c2}" stroke-width="1.6" stroke-linecap="round"/><circle cx="13" cy="1.2" r="1.5" fill="${c1}"/><rect x="3" y="4" width="20" height="15" rx="7.5" fill="${c1}"/>
  <g class="ey" style="transform-origin:13px 11px"><circle cx="9.6" cy="11" r="1.7" fill="#07070c"/><circle cx="16.4" cy="11" r="1.7" fill="#07070c"/></g></svg>`; }
function critters(on) { try { window.kCritters && kCritters(on); } catch (e) {} return;   // KING_CRITTERS3D: real 3D walkers (k3d.js) replace the flat ones
  if (on === CRIT.on) return; CRIT.on = on; let L = document.getElementById("critters");
  if (!on || matchMedia("(prefers-reduced-motion: reduce)").matches) { cancelAnimationFrame(CRIT.raf); CRIT.raf = 0; if (L) L.remove(); CRIT.list = []; return; }
  if (!L) { L = document.createElement("div"); L.id = "critters"; L.setAttribute("aria-hidden", "true"); document.body.appendChild(L); }
  const C = [["#7cc4ff", "#3b6fb0"], ["#5af0b0", "#1f8f63"], ["#ff8ab0", "#b0476d"], ["#ffd36b", "#a07c22"]];
  CRIT.list = C.map((c, i) => { const el = document.createElement("div"); el.className = "cr"; el.innerHTML = critSvg(c[0], c[1]); L.appendChild(el);
    return { el, lane: i === 3 ? "top" : "bottom", x: Math.random() * innerWidth, vx: (Math.random() < 0.5 ? -1 : 1) * (22 + Math.random() * 18), y: 0, vy: 0, pause: 0, s: 0.8 + Math.random() * 0.45 }; });
  let last = performance.now();
  const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; const rail = document.querySelector(".rail"), topY = rail ? rail.getBoundingClientRect().bottom : 58;
    for (const c of CRIT.list) { const gy = c.lane === "top" ? topY - 25 * c.s + 1 : innerHeight - 25 * c.s - 4;
      if (c.pause > 0) { c.pause -= dt; c.el.classList.add("stop"); } else { c.el.classList.remove("stop"); c.x += c.vx * dt; if (Math.random() < dt * 0.12) c.pause = 0.8 + Math.random() * 2.2; if (Math.random() < dt * 0.05) c.vx *= -1; }
      if (c.x < 8) { c.x = 8; c.vx = Math.abs(c.vx); } if (c.x > innerWidth - 34) { c.x = innerWidth - 34; c.vx = -Math.abs(c.vx); }
      const near = Math.hypot(CRIT.mx - (c.x + 13), CRIT.my - (gy + c.y + 13)) < 70; if (near && c.y === 0) { c.vy = -260; c.vx = (c.x + 13 > CRIT.mx ? 1 : -1) * 70; c.pause = 0; }
      if (c.y < 0 || c.vy < 0) { c.vy += 900 * dt; c.y = Math.min(0, c.y + c.vy * dt); if (c.y === 0) { c.vy = 0; c.vx = Math.sign(c.vx) * (22 + Math.random() * 18); } }
      c.el.style.transform = `translate3d(${c.x.toFixed(1)}px,${(gy + c.y).toFixed(1)}px,0) scale(${(c.vx < 0 ? -1 : 1) * c.s},${c.s})`; }
    CRIT.raf = requestAnimationFrame(loop); };
  CRIT.raf = requestAnimationFrame(loop); }
try { $("speed").addEventListener("change", () => { prefs.spd = $("speed").value; savePrefs(); }); } catch (e) {}   // KING_DEF1122: remember replay speed
// KING_BLOWNNEXT (Nov 22, King): blowing an account no longer ends the replay. That account stays blown; you keep going on the
// replay account or a brand-new session with the same rules, from the same spot in the day.
function blownNext() { if (!lock || lock.why !== "Account blown") return; const was = acct; try { pause(); } catch (e) {}
  const html = `<h3>${was ? esc(was.name) + " is blown" : "Replay account blown"}</h3><p class="small">That account stays blown. Keep replaying from right here on a fresh one?</p>`;
  dlg(html, () => { lock = null; if (was) pickAcct(null); else newSessionDlg(); refresh(); });
  const ok = $("dl-ok"), x = $("dl-x"); if (x) x.textContent = "Stop here"; if (ok) ok.textContent = was ? "Continue on replay account" : "Start a new session";
  if (was && ok) { const nb = document.createElement("button"); nb.textContent = "New session, same rules"; ok.before(nb); nb.onclick = () => { $("dlg").classList.add("hidden"); lock = null; newSessionDlg(); }; } }
// KING_ONSCREEN (Nov 22, King): anything that pops out (media window, pad, menus, dialogs) always lands fully inside the window,
// and gets pulled back in when the window is resized.
function keepOnScreen(el) { if (!el || !el.isConnected || !el.getClientRects().length) return; const cs = getComputedStyle(el); if (cs.position !== "fixed" && cs.position !== "absolute") return;
  const r = el.getBoundingClientRect(), m = 8, W = innerWidth, H = innerHeight; let dx = 0, dy = 0;
  if (r.right > W - m) dx = W - m - r.right; if (r.left + dx < m) dx = m - r.left; if (r.bottom > H - m) dy = H - m - r.bottom; if (r.top + dy < m) dy = m - r.top;
  if (!dx && !dy) return; const L = parseFloat(cs.left), T = parseFloat(cs.top);
  if (!isNaN(L)) { el.style.left = L + dx + "px"; if (cs.right !== "auto") el.style.right = "auto"; } if (!isNaN(T)) { el.style.top = T + dy + "px"; if (cs.bottom !== "auto") el.style.bottom = "auto"; } }
addEventListener("resize", () => { clearTimeout(keepOnScreen.t); keepOnScreen.t = setTimeout(() => document.querySelectorAll(POPSEL + ",#pad,#favbar:not(.docked)").forEach(keepOnScreen), 120); });
// KING_ROLL (Nov 22, King): money in the top bar rolls digit by digit like an odometer instead of blinking to the new number.
function roll(el, txt) { if (!el) return; if (el._roll === txt) return; el._roll = txt; if (!document.body.classList.contains("ui2") || txt.length > 18) { el.textContent = txt; return; }
  const ch = [...txt], old = el._rch || []; if (old.length !== ch.length || ch.some((c, i) => /\d/.test(c) !== /\d/.test(old[i] || ""))) {
    el.innerHTML = ch.map((c) => /\d/.test(c) ? `<span class="rd" style="--d:${c}"><i>${c}</i></span>` : `<span class="rx">${c === " " ? "&nbsp;" : esc(c)}</span>`).join(""); el._rch = ch; return; }
  const kids = el.children; ch.forEach((c, i) => { const k = kids[i]; if (!k) return; if (/\d/.test(c)) { if (k.firstChild.textContent !== c) { k.firstChild.textContent = c; k.style.setProperty("--d", c); } } else if (k.textContent !== c) k.textContent = c; }); el._rch = ch; }
// KING_MORPH (Nov 22, King): switching pages morphs: the new page grows out of the tab you clicked (View Transitions), inExpo.
let morphFrom = null; document.addEventListener("pointerdown", (e) => { const t = e.target.closest && e.target.closest(".vtab,[data-view]"); if (t) { const r = t.getBoundingClientRect(); morphFrom = { x: r.left + r.width / 2, y: r.top + r.height / 2, t: performance.now() }; } }, true);
function morphView(fn) { const ok = document.startViewTransition && document.body.classList.contains("ui2") && !matchMedia("(prefers-reduced-motion: reduce)").matches && !navigator.webdriver && !$("kbuild") && !introOn;
  if (!ok) return fn(); const f = morphFrom && performance.now() - morphFrom.t < 1200 ? morphFrom : { x: innerWidth / 2, y: 60 };
  document.documentElement.style.setProperty("--mx0", f.x + "px"); document.documentElement.style.setProperty("--my0", f.y + "px");
  try { morphView.on = 1; const vt = document.startViewTransition(() => { fn(); }); vt.finished.finally(() => (morphView.on = 0)); } catch (e) { morphView.on = 0; fn(); } }
// KING_STATDETAIL (Nov 22, King): everything on Stats is clickable. A tile or card grows (morphs) into a full detail page for it:
// the number, a trade-by-trade chart that draws itself in, breakdowns (weekday, hour, long/short, symbol) and the trades behind it.
function statPick(title) { const T = window.stTr || [], t = (title || "").toLowerCase();
  if (/win/.test(t) && !/rate|streak/.test(t)) return [T.filter(isW), "Winning trades"]; if (/loss/.test(t) && !/streak/.test(t)) return [T.filter(isL), "Losing trades"];
  if (/avg r|r per trade|spread/.test(t)) return [T.filter((x) => x.r != null), "Trades with an R value"]; if (/confidence/.test(t)) return [T.filter((x) => x.conf != null), "Rated trades"];
  return [T, "All trades in this view"]; }
function statDetail(card) {
  const v = $("v-stats"); if (!v || !card) return; const title = (card.querySelector("h4, span") || {}).textContent || "Detail", big = (card.querySelector("b") || {}).innerHTML || "";
  const [L, sub] = statPick(title), net = L.reduce((s, x) => s + (+x.pnl || 0), 0), w = L.filter(isW).length, l = L.filter(isL).length;
  const grp = (f) => { const m = {}; for (const x of L) { const k = f(x); (m[k] = m[k] || []).push(x); } return Object.entries(m).map(([k, a]) => [k, a.length, a.reduce((s, x) => s + (+x.pnl || 0), 0), a.filter(isW).length]); };
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], ny = (x) => new Date((x.t_entry || x.t_exit) * 1000 + (loc ? 0 : 0));
  const by = (name, rows) => `<div class="sdg"><h5>${name}</h5><table class="bt">${rows.sort((a, b) => b[2] - a[2]).map(([k, n, p, ww]) => `<tr><td>${esc(String(k))}</td><td>${n}</td><td>${n ? Math.round((100 * ww) / n) : 0}%</td><td class="${p >= 0 ? "pos-up" : "pos-dn"}">${money(p)}</td></tr>`).join("")}</table></div>`;
  const hr = (x) => { try { return new Date(loc(x.t_entry || x.t_exit) * 1000).getUTCHours() + ":00"; } catch (e) { return "?"; } }, dw = (x) => { try { return DOW[new Date(loc(x.t_entry || x.t_exit) * 1000).getUTCDay()]; } catch (e) { return "?"; } };
  const mx = Math.max(1, ...L.map((x) => Math.abs(+x.pnl || 0))), bw = Math.max(2, Math.min(18, 900 / Math.max(1, L.length)));
  const bars = L.map((x, i) => { const h = Math.max(1, (Math.abs(+x.pnl || 0) / mx) * 80), up = (+x.pnl || 0) >= 0; return `<rect x="${i * (bw + 2)}" y="${up ? 90 - h : 90}" width="${bw}" height="${h}" rx="${Math.min(3, bw / 3)}" class="${up ? "sdu" : "sdd"}" style="--i:${i}"/>`; }).join("");
  const rows = L.slice().reverse().slice(0, 80).map((x, i) => `<tr data-i="${L.length - 1 - i}"><td>${fmt ? esc(fmt(loc(x.t_entry || x.t_exit)).replace("T", " ")) : ""}</td><td>${esc(x.symbol || "")}</td><td>${(x.dir === "long" || x.dir > 0) ? "Long" : "Short"}</td><td>${x.r != null ? (+x.r).toFixed(2) + "R" : "—"}</td><td class="${(+x.pnl || 0) >= 0 ? "pos-up" : "pos-dn"}">${money(+x.pnl || 0)}</td></tr>`).join("");
  let d = $("stdet"); if (!d) { d = document.createElement("section"); d.id = "stdet"; v.appendChild(d); }
  d.innerHTML = `<div class="sdh"><button class="small" id="sd-back">← Stats</button><div><div class="muted small">${esc(sub)}</div><h3>${esc(title)}</h3></div><b class="sdbig">${big}</b></div>
    <div class="sdk"><div><span>Trades</span><b>${L.length}</b></div><div><span>Net</span><b class="${net >= 0 ? "pos-up" : "pos-dn"}">${money(net)}</b></div><div><span>Win rate</span><b>${w + l ? Math.round((100 * w) / (w + l)) : 0}%</b></div><div><span>Average</span><b>${L.length ? money(net / L.length) : "—"}</b></div></div>
    ${card.matches(".card") ? `<div class="card sdclone"></div>` : ""}
    <div class="card"><h5>Trade by trade</h5><svg class="sdbars" viewBox="0 0 ${Math.max(10, L.length * (bw + 2))} 180" preserveAspectRatio="none"><line x1="0" x2="100%" y1="90" y2="90" class="sdz"/>${bars}</svg></div>
    <div class="sdgrid">${by("By weekday", grp(dw))}${by("By hour (New York)", grp(hr))}${by("Long vs short", grp((x) => (x.dir === "long" || x.dir > 0) ? "Long" : "Short"))}${by("By symbol", grp((x) => x.symbol || "?"))}</div>
    <div class="card"><h5>The trades <span class="muted small">(newest first${L.length > 80 ? ", latest 80" : ""}; click one to open it)</span></h5><table class="bt sdtr"><tr><th>When</th><th>Symbol</th><th>Side</th><th>R</th><th>P&amp;L</th></tr>${rows}</table></div>`;
  if (card.matches(".card")) { const c = card.cloneNode(true); c.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id")); const sc = d.querySelector(".sdclone"); sc.innerHTML = c.innerHTML; if (card.querySelector("canvas")) sc.remove(); }
  d.querySelector("#sd-back").onclick = () => statClose(); d.querySelectorAll(".sdtr tr[data-i]").forEach((tr) => (tr.onclick = () => { try { tradeDetail(L[+tr.dataset.i]); } catch (e) {} }));
  const open = () => { v.classList.add("sdopen"); d.scrollTop = 0; v.scrollTop = 0; };
  if (document.startViewTransition && !navigator.webdriver) { card.style.viewTransitionName = "kstat"; const vt = document.startViewTransition(() => { card.style.viewTransitionName = ""; d.style.viewTransitionName = "kstat"; open(); }); vt.finished.finally(() => (d.style.viewTransitionName = "")); }
  else open(); try { sfx("open"); } catch (e) {} }
function statClose() { const v = $("v-stats"), d = $("stdet"); if (!v || !v.classList.contains("sdopen")) return; try { sfx("close"); } catch (e) {}
  if (document.startViewTransition && !navigator.webdriver) { d.style.viewTransitionName = "kstat"; document.startViewTransition(() => { d.style.viewTransitionName = ""; v.classList.remove("sdopen"); }); } else v.classList.remove("sdopen"); }
document.addEventListener("click", (e) => { const v = $("v-stats"); if (!v || !v.contains(e.target) || v.classList.contains("sdopen")) return; if (e.target.closest("select,button,input,a,.qm,label,#stdet")) return;
  const c = e.target.closest("#st-kpi > div, #v-stats > .card, #v-stats .grid3 > .card"); if (c) statDetail(c); });
addEventListener("keydown", (e) => { if (e.key === "Escape") statClose(); });
addEventListener("resize", () => { clearTimeout(window.__lyT); window.__lyT = setTimeout(() => { try { const L = layOf(prefs.layout), c = $("charts"), nw = isPhone();   // KING_RESIZE
  c.style.gridTemplateColumns = `repeat(${nw ? 1 : L.cols},minmax(0,1fr))`; c.style.gridTemplateRows = `repeat(${nw ? panes.length : L.rows},minmax(0,1fr))`;
  panes.forEach((p, i) => { const [x, y, w, h] = p._ga || [1, 1, 1, 1]; p.el.style.gridArea = nw ? `${i + 1} / 1 / span 1 / span 1` : `${y} / ${x} / span ${h} / span ${w}`; }); } catch (e) {} }, 150); });
// KING_CHARTFOLLOW (Nov 22, King): the chart matches the app theme by default (light theme = light chart, dark = dark, styles = their own chart),
// but any change in Chart settings (a preset or a single color) switches it to your own chart until you pick "Match my app theme" again.
function chartOwn(t) { if (prefs.chartFollow === false) return; const o = csStyleOv(); prefs.chartFollow = false; const keep = t && t.id && "value" in t ? [t.value, t.checked] : null;   // bake: your own chart starts from what the theme was showing, then your change lands on top
  if (o && o.bg1) { const c = Object.assign({}, o); if (c.styUp) { prefs.up = c.styUp; prefs.dn = c.styDn; } delete c.styUp; delete c.styDn; delete c.font; prefs.cs = Object.assign({}, prefs.cs || {}, c); }
  try { csTmp = null; csFill(); } catch (e) {} if (keep) { t.value = keep[0]; if (t.type === "checkbox") t.checked = keep[1]; }
  if ($("cs-theme")) $("cs-theme").value = ""; try { savePrefs(); } catch (e) {} }
["input", "change", "click"].forEach((ev) => document.addEventListener(ev, (e) => { const cs = $("chartset"); if (!cs || !cs.contains(e.target) || prefs.chartFollow === false) return; const t = e.target;
  if (t.id === "cs-theme" || t.closest("#cs-mode,.csnav,.ah,#cs-x,#cs-tpl") || (ev === "click" && !t.closest(".csv button, .csv .seg, #cs-wbg"))) return; chartOwn(t); }, true));
["s-up", "s-dn"].forEach((id) => { const el = $(id); if (el) el.addEventListener("input", () => chartOwn(el), true); });
// KING_ICONS2 (Nov 22, King): drawing-tool icons redrawn for the new look: rounded 1.5 strokes with a soft tinted fill, still obvious at a glance.
const TICONS = (() => { const f = 'fill="currentColor" fill-opacity=".16"', d = 'fill="currentColor" stroke="none"';
  return {
  cursor: `<path d="M6.5 4.5l11 8.3-4.8 1 2.8 5.3-2.3 1.2-2.8-5.4-3.9 3.3z" ${f}/>`,
  cross: `<circle cx="12" cy="12" r="2.2" ${f}/><path d="M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5"/>`,
  trend: `<path d="M5.5 18.5L18.5 5.5"/><circle cx="5.5" cy="18.5" r="2.1" ${f}/><circle cx="18.5" cy="5.5" r="2.1" ${f}/>`,
  ray: `<path d="M5.5 17.5L20.5 6"/><circle cx="5.5" cy="17.5" r="2.1" ${f}/><path d="M17.6 5.6l2.9.4-.7 2.8"/>`,
  hline: `<path d="M3.5 12h17"/><circle cx="12" cy="12" r="2.1" ${f}/>`,
  hray: `<path d="M7 12h13.5"/><circle cx="6" cy="12" r="2.1" ${f}/><path d="M18 9.5l2.5 2.5-2.5 2.5"/>`,
  vline: `<path d="M12 3.5v17"/><circle cx="12" cy="12" r="2.1" ${f}/>`,
  fib: `<rect x="4" y="4.5" width="16" height="15" rx="2.5" ${f} stroke-opacity=".0"/><path d="M4 5h16M4 9.6h16M4 13.6h16M4 19h16"/><path d="M6.5 18.5l11-13" stroke-dasharray="1.6 2.2"/>`,
  fibext: `<path d="M4 6h16M4 12h16M4 18h16" /><path d="M5 18l5-10 4 6 5-9" ${'fill="none"'}/><circle cx="19" cy="5" r="1.7" ${d}/>`,
  channel: `<path d="M4 16.5L17 7.5M7 20.5L20 11.5" /><path d="M4 16.5L17 7.5L20 11.5L7 20.5Z" ${f} stroke="none"/>`,
  pitchfork: `<path d="M5 19l7-7M12 12l7-8M12 12l8 3M12 12l3 8"/><circle cx="12" cy="12" r="1.9" ${f}/>`,
  arrow: `<path d="M5.5 18.5L17 7"/><path d="M10.5 6.5H17.5V13.5" ${f}/>`,
  rect: `<rect x="4.5" y="6.5" width="15" height="11" rx="2.5" ${f}/>`,
  ellipse: `<ellipse cx="12" cy="12" rx="8" ry="5.6" ${f}/>`,
  text: `<path d="M6 6.5h12M12 6.5v12"/><path d="M9.5 18.5h5"/>`,
  measure: `<rect x="3.5" y="8" width="17" height="8" rx="2" ${f}/><path d="M7 8v3M10.5 8v4.5M14 8v3M17.5 8v4.5"/>`,
  prange: `<path d="M6 5h12M6 19h12"/><path d="M12 7.5v9M9.5 10l2.5-2.5 2.5 2.5M9.5 14l2.5 2.5 2.5-2.5"/>`,
  drange: `<path d="M5 6v12M19 6v12"/><path d="M7.5 12h9M10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"/>`,
  long: `<rect x="5" y="4.5" width="14" height="8" rx="2" fill="#2bb67a" fill-opacity=".28" stroke="none"/><rect x="5" y="12.5" width="14" height="7" rx="2" fill="#e05561" fill-opacity=".22" stroke="none"/><path d="M5 12.5h14"/><path d="M12 15.5v-7M9.5 11l2.5-2.5 2.5 2.5"/>`,
  short: `<rect x="5" y="4.5" width="14" height="7" rx="2" fill="#e05561" fill-opacity=".22" stroke="none"/><rect x="5" y="11.5" width="14" height="8" rx="2" fill="#2bb67a" fill-opacity=".28" stroke="none"/><path d="M5 11.5h14"/><path d="M12 8.5v7M9.5 13l2.5 2.5 2.5-2.5"/>`,
  magnet: `<path d="M6 4.5v7a6 6 0 0 0 12 0v-7" ${f}/><path d="M6 8h3.2M14.8 8H18"/><path d="M9.2 4.5v7a2.8 2.8 0 0 0 5.6 0v-7" fill="none"/>`,
  lockall: `<rect x="5" y="10.5" width="14" height="9.5" rx="2.5" ${f}/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15" r="1.3" ${d}/>`,
  hideall: `<path d="M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6z" ${f}/><circle cx="12" cy="12" r="2.6"/>`,
  clr: `<path d="M5 7h14M9.5 7V5h5v2"/><path d="M6.5 7l1 12.5h9l1-12.5" ${f}/><path d="M10.5 10.5v6M13.5 10.5v6"/>` }; })();
function iconSwap(root) { (root || document).querySelectorAll(".tool[data-tool], #magnet, #lockall, #hideall, #clr").forEach((b) => { const k = b.dataset.tool || b.id, svg = b.querySelector("svg"); if (!svg || !TICONS[k] || svg.dataset.k2) return;
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.5"); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round"); svg.innerHTML = TICONS[k]; svg.dataset.k2 = 1; }); }
iconSwap(); new MutationObserver(() => { clearTimeout(iconSwap.t); iconSwap.t = setTimeout(() => iconSwap(), 30); }).observe(document.getElementById("favbar") || document.body, { childList: true, subtree: true });
// KING_CANDLEHELP (Nov 22, King): a small helper button sits just up and right of the latest candle. Hover it and it opens:
// play out the day, replay speed, enter a long/short right there, a line at the 9:30 open, and an alert.
function chHelp() { let el = $("chelp"); if (!el) { el = document.createElement("div"); el.id = "chelp";
    el.innerHTML = `<button class="chb" aria-label="Quick actions"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 6v12M6 12h12"/></svg></button>
      <div class="chm"><button data-ch="play" title="Play out the day (9:30 to 3 PM)"><svg viewBox="0 0 24 24"><path d="M8 5.5l11 6.5-11 6.5z" fill="currentColor"/></svg><span>Play out day</span></button>
      <div class="chsp">${[...$("speed").options].map((o) => `<button data-sp="${o.value}">${o.textContent}</button>`).join("")}</div>
      <div class="chpos"><button data-ch="long" title="Enter a long here"><i class="cpl"><b></b><b></b></i><span>Long</span></button><button data-ch="short" title="Enter a short here"><i class="cps"><b></b><b></b></i><span>Short</span></button></div>
      <button data-ch="open" title="Line at the open of the latest candle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3.5 12h17"/><circle cx="7" cy="12" r="2" fill="currentColor"/></svg><span>Line at open</span></button>
      <button data-ch="alert" title="Set an alert"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 16.5h11l-1.4-2V10a4.1 4.1 0 0 0-8.2 0v4.5z"/><path d="M10.5 19a1.6 1.6 0 0 0 3 0"/></svg><span>Set alert</span></button></div>`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; const p = panes[active]; if (!p) return; const c = p.candles[p.candles.length - 1];
      if (b.dataset.sp) { $("speed").value = b.dataset.sp; $("speed").dispatchEvent(new Event("change")); chHelpSync(); return; }
      const k = b.dataset.ch; if (k === "play") $("playday").click();
      if ((k === "long" || k === "short") && c) { setActive(p.i); const d = newDrawing(k, p, { t: c.time, p: c.close }); sel = d || sel; repaintAll(); toast(`${k === "long" ? "Long" : "Short"} placed at the latest price. Pick a risk on its right to arm it.`); }
      if (k === "open" && c) { const d = newDrawing("hline", p, { t: c.time, p: c.open }); if (d) d.label = "Open"; repaintAll(); toast("Line at this candle's open · " + px2(c.open)); }
      if (k === "alert") { ask("Alert at price", px2(last())).then((v) => { if (v != null && +v) addAlert(+v); }); } }); }
  return el; }
function chHelpSync() { const el = $("chelp"); if (!el) return; el.querySelectorAll("[data-sp]").forEach((b) => b.classList.toggle("on", b.dataset.sp === $("speed").value)); }
function chHelpPos() { const el = chHelp(), p = panes[active], onTrade = document.body.classList.contains("v-trade") && document.body.classList.contains("ui2") && !$("kbuild");
  if (!p || !onTrade || !p.candles.length) { el.style.display = "none"; return; }
  try { const ts = p.chart.timeScale(), n = p.candles.length - 1, c = p.candles[n], x = ts.logicalToCoordinate(n), y = p.series.priceToCoordinate(c.high), r = p.el.getBoundingClientRect(), pw = p.chart.priceScale("right").width();
    if (x == null || y == null || x > r.width - pw - 10 || x < 0) { el.style.display = "none"; return; }
    el.style.display = ""; const L = Math.min(r.left + x + 10, r.right - pw - 34), T = Math.max(r.top + 6, r.top + y - 30); el.style.transform = `translate(${Math.round(L)}px,${Math.round(T)}px)`; el.classList.toggle("flip", L > r.right - pw - 230); } catch (e) {} }
setInterval(chHelpPos, 120); chHelpSync();
// KING_ASK (Nov 22, King): no more browser pop-up text boxes. Anything that needs typing opens a small box inside the site, in your theme.
function ask(title, def) { if (window.__askAuto != null) return Promise.resolve(window.__askAuto);   /* test hook */
  return new Promise((res) => { const w = document.createElement("div"); w.className = "dlgwrap askwrap"; w.innerHTML = `<div class="glass dlg pop askbox"><h3></h3><input class="askin" maxlength="400"><div class="row" style="margin-top:12px"><button class="askx">Cancel</button><button class="primary askok">OK</button></div></div>`;
  w.querySelector("h3").textContent = title || ""; const inp = w.querySelector(".askin"); inp.value = def == null ? "" : String(def); document.body.appendChild(w); setTimeout(() => { inp.focus(); inp.select(); }, 30);
  const done = (v) => { w.remove(); res(v); }; w.querySelector(".askok").onclick = () => done(inp.value); w.querySelector(".askx").onclick = () => done(null);
  w.addEventListener("pointerdown", (e) => { if (e.target === w) done(null); }); inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") done(inp.value); if (e.key === "Escape") done(null); }); }); }
// KING_CONTRAST (King, Nov 24): text is always readable by default. kReadable(color, bg) keeps the color when it stands out against bg,
// otherwise swaps to near-black on light backgrounds / near-white on dark. bg defaults to the chart background.
function kRgb(c) { c = String(c || "").trim(); let m = c.match(/^#([0-9a-f]{3,8})$/i); if (m) { let h = m[1]; if (h.length <= 4) h = h.split("").map((x) => x + x).join(""); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  m = c.match(/rgba?\(([^)]+)\)/i); if (m) return m[1].split(",").slice(0, 3).map((x) => parseFloat(x)); return null; }
function kLum(c) { const r = kRgb(c); if (!r) return null; const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r[0]) + 0.7152 * f(r[1]) + 0.0722 * f(r[2]); }
function kChartBg() { try { const pb = panes[0] && panes[0].el && panes[0].el.dataset.bg; if (pb && pb !== "transparent") return pb; const L = panes[0].chart.options().layout, b = L.background || {}; const c = b.color || b.topColor || L.backgroundColor; if (c && c !== "transparent" && !/rgba\([^)]*,\s*0\)/.test(c)) return c;
    for (let e = panes[0].el; e; e = e.parentElement) { const bc = getComputedStyle(e).backgroundColor; if (bc && bc !== "transparent" && !/rgba\([^)]*,\s*0\)/.test(bc)) return bc; } } catch (e) {} const c = prefs && prefs.cs; return (c && (c.bg1 || c.bg2)) || getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#111"; }   // the chart's real background
function kReadable(col, bg) { const lb = kLum(bg || kChartBg()), lc = kLum(col); if (lb == null) return col || "#e6eaf0"; const dark = "#141414", light = "#f2f2f2";
  if (lc == null) return lb > 0.4 ? dark : light; const ratio = (Math.max(lb, lc) + 0.05) / (Math.min(lb, lc) + 0.05); return ratio >= 2.4 ? col : lb > 0.4 ? dark : light; }
window.kReadable = kReadable;
// KING_INDFIX (King, Nov 24: "ensure all markings are contrasted"): keep a marking's own hue but push it darker on light charts / lighter on dark ones until it reads.
function kCol(col, a) { const rgb = kRgb(col), lb = kLum(kChartBg()); if (!rgb || lb == null) return col; const al = a != null ? a : Math.max(0.85, +((String(col).match(/rgba\([^)]*,\s*([\d.]+)\)/) || [])[1] || 1));
  let [r, g, b] = rgb; for (let k = 0; k < 12; k++) { const lc = kLum(`rgb(${r},${g},${b})`), ratio = (Math.max(lb, lc) + 0.05) / (Math.min(lb, lc) + 0.05); if (ratio >= 3) break; if (lb > 0.4) { r *= 0.8; g *= 0.8; b *= 0.8; } else { r += (255 - r) * 0.25; g += (255 - g) * 0.25; b += (255 - b) * 0.25; } }
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${al})`; }
window.kCol = kCol;
// KING_NOCONFIRM (Nov 24): in-site yes/no box instead of the browser's gray pop-up box. kAsk(text,{ok,danger}) → Promise<boolean>
function kAsk(msg, o) { o = o || {}; if (window.__askAuto != null) return Promise.resolve(!!window.__askAuto);   /* test hook */
  return new Promise((res) => { const w = document.createElement("div"); w.className = "dlgwrap askwrap kaskwrap"; w.innerHTML = `<div class="glass dlg pop askbox kask" role="alertdialog" aria-modal="true"><p class="kaskq"></p><div class="row kaskbtns"><button class="askx">${o.no || "Cancel"}</button><button class="${o.danger ? "danger" : "primary"} askok">${o.ok || "OK"}</button></div></div>`;
  w.querySelector(".kaskq").textContent = msg || ""; document.body.appendChild(w); const okb = w.querySelector(".askok"); setTimeout(() => okb.focus(), 30);
  const done = (v) => { document.removeEventListener("keydown", key, true); w.remove(); res(v); }; const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); done(false); } else if (e.key === "Enter") { e.stopPropagation(); e.preventDefault(); done(true); } };
  document.addEventListener("keydown", key, true); okb.onclick = () => done(true); w.querySelector(".askx").onclick = () => done(false); w.addEventListener("pointerdown", (e) => { if (e.target === w) done(false); }); }); }
window.kAsk = kAsk;
// KING_NAVLINE (Nov 22): one underline that slides between the top-nav pages (the per-tab line can't move)
function navLine(instant) { const R = $("rail"); if (!R) return; let L = $("navline"); if (!L) { L = document.createElement("i"); L.id = "navline"; R.appendChild(L); }
  const on = R.querySelector(".vtab.on"); if (!on || !document.body.classList.contains("ui2-iv") || isPhone()) { L.style.opacity = "0"; return; }
  const r = on.getBoundingClientRect(), p = R.getBoundingClientRect(); if (instant) L.style.transition = "none";
  L.style.opacity = "1"; L.style.width = (r.width - 22) + "px"; L.style.transform = `translateX(${r.left - p.left + 11}px)`; if (instant) { void L.offsetWidth; L.style.transition = ""; } }
addEventListener("resize", () => navLine(true)); setTimeout(() => navLine(true), 600); setTimeout(() => navLine(true), 2500);
// KING_SOUND2 + KING_MOTION hooks: every interaction gets a quiet sound (new look only; Settings > Sounds still mutes all)
(() => { const on = () => document.body.classList.contains("ui2");
  document.addEventListener("pointerdown", (e) => { if (!on()) return; const b = e.target.closest("button,.tool,.tf,.jcd,.ddb,[role=button]"); if (!b || b.disabled) return;
    if (b.closest(".seg,#ftabs,.jbooks,.s2side,.btabs,.ranges") || b.matches(".tf,.btab,.jbook")) return sfx("select");
    if (b.matches(".vtab")) return;   // view() plays "nav"
    if (b.matches(".ddb")) return sfx("open");
    if (b.matches("#pbuy,#psell,.buy,.sell")) return;   // fills have their own sound
    sfx("tap"); }, true);
  document.addEventListener("change", (e) => { if (!on()) return; const t = e.target; if (t.matches("input[type=checkbox]")) sfx(t.checked ? "toggleOn" : "toggleOff"); else if (t.matches("select")) sfx("select"); }, true);
  let kt = 0; document.addEventListener("keydown", (e) => { if (!on() || !e.target.matches?.("input,textarea") || e.key.length !== 1) return; if (Date.now() - kt > 60) { kt = Date.now(); sfx("type"); } }, true);
  const watch = (id, kind, test) => { const el = $(id); if (!el) return; new MutationObserver(() => { if (on() && test(el)) sfx(kind); }).observe(el, { attributes: true, attributeFilter: ["class"] }); };
  watch("dlg", "sheet", (el) => !el.classList.contains("hidden")); watch("toast", "notify", (el) => !el.classList.contains("hidden"));
  new MutationObserver((ms) => { if (!on()) return; for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.matches?.(".menu")) { sfx("open"); return; } }).observe(document.body, { childList: true }); })();
const lastShown = {};
function flashNum(id, v) { const el = $(id); if (lastShown[id] != null && v !== lastShown[id]) { el.classList.remove("fl-up", "fl-dn"); void el.offsetWidth; el.classList.add(v > lastShown[id] ? "fl-up" : "fl-dn"); } lastShown[id] = v; }

/* ---------------- accounts (portfolio) ---------------- */
let accts = [], acct = null, startBal = 50000, acctPeak = 0;
// LucidFlex eval numbers (public summaries, Nov 2026): EOD trailing max loss, no daily limit, 50% consistency, max loss locks at start - $100 once the close passes start + target
const LUCID = { lf25: ["LucidFlex 25K eval", 25000, { mdd: 1000, dll: 0, ptg: 1250, eod: true, cons: 50, lock: true, maxMini: 2 }, 95], lf50: ["LucidFlex 50K eval", 50000, { mdd: 2000, dll: 0, ptg: 3000, eod: true, cons: 50, lock: true, maxMini: 4 }, 130],
  lf100: ["LucidFlex 100K eval", 100000, { mdd: 3000, dll: 0, ptg: 6000, eod: true, cons: 50, lock: true, maxMini: 6 }, 200], lf150: ["LucidFlex 150K eval", 150000, { mdd: 4500, dll: 0, ptg: 9000, eod: true, cons: 50, lock: true, maxMini: 10 }, 260] };
const ACCT_PRESETS = { practice: ["Practice", 50000, { mdd: 2000, dll: 1000, ptg: 0 }], ...Object.fromEntries(Object.entries(LUCID).map(([k, v]) => [k, v.slice(0, 3)])) };
async function loadAccts() { accts = await db.accounts(); acct = accts.find((a) => a.id === prefs.acct) || null; applyAcctRules(); }
function applyAcctRules() { if (!acct) return; const r = acct.rules || {}; ["mdd", "dll", "ptg"].forEach((k) => { if (r[k] != null) prefs[k] = +r[k]; }); fillSettings(); }
async function acctStart() {   // balance and high-water mark for the selected account (from its saved trades)
  if (!acct) { startBal = prefs.bal; acctPeak = 0; return; } const S = acctState(acct, await db.allTrades()); startBal = S.run; acctPeak = S.pk;
  if (S.blown) { lock = { why: "Account blown", until: Infinity }; toast(acct.name + " is blown. Start a new session from Accounts."); }
}
function acctMenu() { const r = $("acctpill").getBoundingClientRect();
  menu([{ h: "Account" }, { t: (acct ? "\u2003 " : "✓ ") + "Replay (no account)", f: () => pickAcct(null) }, ...accts.map((a) => ({ t: (acct && acct.id === a.id ? "✓ " : "\u2003 ") + a.name, k: money(+a.start_bal).replace(/\.00$/, ""), f: () => pickAcct(a.id) })), "-", { t: "Manage accounts…", f: () => view("accounts") }], r.left, r.bottom + 6); }
function pickAcct(id) { if (pos.qty || orders.length) return toast("Close positions and cancel orders first"); prefs.acct = id; acct = accts.find((a) => a.id === id) || null; applyAcctRules(); savePrefs(); refresh(); if (!sess) acctStart().then(refresh); toast(acct ? "Trading on " + acct.name + ". Load a replay to start a session on it." : "Trading without an account"); }
function acctState(a, all) {   // balance, max-loss line (intraday or end-of-day trailing, with Lucid-style lock), consistency, status
  const R = a.rules || {}, at = (t) => Date.parse(t.created_at) || Infinity, tr = all.filter((t) => t.account_id === a.id).sort((x, y) => (at(x) === at(y) ? 0 : at(x) - at(y)) || x.t_exit - y.t_exit), start = +a.start_bal;   // KING_ONESESSION: one account runs through many sessions, so its trades count in the order you took them, not by replay date
  let run = start, pk = start, floor = R.mdd ? start - R.mdd : -Infinity, blown = false; const byDay = {};
  for (const t of tr) { run += +t.pnl || 0; const d = (t.session_id || "") + sessDay(t.t_exit); byDay[d] = (byDay[d] || 0) + (+t.pnl || 0);
    if (!R.eod) { pk = Math.max(pk, run); if (R.mdd) floor = Math.max(floor, pk - R.mdd); } if (run <= floor) blown = true; }
  if (R.eod && R.mdd) { let bal = start; for (const d of Object.keys(byDay)) { bal += byDay[d]; pk = Math.max(pk, bal); floor = Math.max(floor, pk - R.mdd); if (R.lock && R.ptg && pk >= start + R.ptg) floor = Math.max(floor, start - 100); } }
  if (R.lock && R.ptg && pk >= start + R.ptg) floor = Math.min(floor, start - 100) === floor ? floor : Math.max(floor, start - 100);
  const pnl = run - start, best = Math.max(0, ...Object.values(byDay)), consOk = !R.cons || pnl <= 0 || (100 * best) / pnl <= R.cons;
  const passed = R.ptg && pnl >= R.ptg && consOk, ddLeft = R.mdd ? run - floor : null; if (ddLeft != null && ddLeft <= 0) blown = true;
  return { tr, run, pk, floor, pnl, best, consOk, passed, blown, ddLeft, w: tr.filter((t) => t.pnl > 0).length };
}
async function renderAccts() {
  const all = await db.allTrades(), rows = await Promise.all(accts.map(async (a) => { const S = acctState(a, all), tr = S.tr, run = S.run, R = a.rules || {}, ddLeft = S.ddLeft, w = S.w, pnl = S.pnl;
    const st = S.blown ? ["Blown", "dn"] : S.passed ? ["Passed", "up"] : R.ptg && pnl >= R.ptg ? ["Target hit, consistency " + Math.round((100 * S.best) / pnl) + "%", ""] : ["Active", ""];
    const po = payoutsOf(a, S), cls = S.blown ? "ac-blown" : a.kind === "funded" ? (po.n ? "ac-payout" : "ac-funded") : S.passed ? "ac-passed" : "";   // KING_SESSIONS card colours
    if (S.blown && R.blownAt && Date.now() - R.blownAt > 7 * 864e5) return "";
    return `<div class="acard ${cls} ${acct && acct.id === a.id ? "on" : ""}" data-id="${a.id}">${po.n ? `<div class="potally" title="Payouts">💸 ${po.n} · ${money(po.amt)}</div>` : ""}<div class="ah"><b>${esc(a.name)}</b><span class="pill ${st[1]}">${a.kind === "funded" && !S.blown ? "Funded" : st[0]}</span></div>
      <div class="abig ${pnl >= 0 ? "pos-up" : "pos-dn"}">${money(run)}</div><div class="muted small">${pnl >= 0 ? "+" : ""}${money(pnl)} since start · ${tr.length} trades · ${tr.length ? Math.round((100 * w) / tr.length) : 0}% win</div>
      ${R.ptg ? `<div class="bar"><i style="width:${Math.max(0, Math.min(100, (100 * pnl) / R.ptg))}%"></i></div><div class="tiny muted">Profit target ${money(R.ptg)}</div>` : ""}
      <div class="kvs"><div><span>Drawdown left${R.eod ? " (end of day)" : ""}</span><b>${ddLeft == null ? "off" : money(ddLeft)}</b></div><div><span>Daily loss limit</span><b>${R.dll ? money(R.dll) : "none"}</b></div>${R.cons ? `<div><span>Best day vs total (max ${R.cons}%)</span><b>${pnl > 0 ? Math.round((100 * S.best) / pnl) + "%" : "—"}</b></div>` : ""}${R.maxMini ? `<div><span>Max size</span><b>${R.maxMini} minis / ${R.maxMini * 10} micros</b></div>` : ""}</div>
      <div class="row"><button data-use="${a.id}" class="small">${acct && acct.id === a.id ? "Selected" : "Use"}</button><button data-edit="${a.id}" class="ghost small">Edit</button><button data-cont="${a.id}" class="ghost small" ${S.blown ? "disabled" : ""}>Continue this account</button><button data-arch="${a.id}" class="ghost small">Archive</button></div></div>`; }));
  $("ac-list").innerHTML = rows.join("") || '<div class="empty acempty"><b>No accounts yet</b><span>Start a session to track an eval or a funded account on its own.</span><button class="primary small" onclick="document.getElementById(\'ac-new\').click()">New session</button></div>'; /* KING_AUDIT 7 */
}
function acctDlg(a) { const r = (a && a.rules) || {}; dlg(`<h3>${a ? "Edit account" : "New account"}</h3>${a ? "" : `<label>Start from<select id="acP">${Object.entries(ACCT_PRESETS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("")}</select></label>`}
    <label>Name<input id="acN" value="${a ? a.name : "Practice"}"></label><label>Starting balance ($)<input id="acB" type="number" value="${a ? a.start_bal : 50000}"></label>
    <div class="row2"><label>Max drawdown, trailing ($)<input id="acM" type="number" value="${r.mdd ?? 2000}"></label><label>Daily loss limit ($)<input id="acD" type="number" value="${r.dll ?? 1000}"></label></div><label>Profit target ($, 0 = none)<input id="acT" type="number" value="${r.ptg ?? 0}"></label><p class="tiny muted">Presets are examples. Set the numbers to match your firm's current rules.</p>`,
  async () => { const row = { name: $("acN").value.trim() || "Account", start_bal: +$("acB").value || 50000, rules: { mdd: +$("acM").value || 0, dll: +$("acD").value || 0, ptg: +$("acT").value || 0 } };
    try { if (a) { await db.updAccount(a.id, row); Object.assign(a, row); } else { const n = await db.newAccount(row); accts.push(n); } if (acct && a && acct.id === a.id) applyAcctRules(); renderAccts(); } catch (e) { toast(e.message); } });
  if (!a) $("acP").onchange = () => { const v = ACCT_PRESETS[$("acP").value]; $("acN").value = v[0]; $("acB").value = v[1]; $("acM").value = v[2].mdd; $("acD").value = v[2].dll; $("acT").value = v[2].ptg; };
}

/* ---------------- themes (original palettes; candle colours stay yours) ---------------- */
const THEMES = { kairos: ["Kairos", { "--bg": "#0a0a0d", "--panel": "#111116", "--acc": "#a78bfa", "--acc2": "#7c3aed", "--txt": "#ecebf3", "--mut": "#8b8a99", "--line": "rgba(167,139,250,.10)" }], midnight: ["Midnight", { "--bg": "#08090c", "--panel": "#0e1116", "--acc": "#5ee6b8", "--acc2": "#7aa7ff", "--txt": "#e6eaf0", "--mut": "#8590a2", "--line": "rgba(255,255,255,.07)" }],
  grid: ["Neon grid", { "--bg": "#05070d", "--panel": "#0a0f1a", "--acc": "#38e8ff", "--acc2": "#ff3dce", "--txt": "#e9f4ff", "--mut": "#7f93ad", "--line": "rgba(56,232,255,.12)" }],
  ember: ["Ember", { "--bg": "#0d0907", "--panel": "#15100c", "--acc": "#ffb23d", "--acc2": "#ff6b4a", "--txt": "#f5ece4", "--mut": "#a8968a", "--line": "rgba(255,178,61,.10)" }],
  glacier: ["Glacier", { "--bg": "#070b10", "--panel": "#0d141c", "--acc": "#9fd8ff", "--acc2": "#c3b5ff", "--txt": "#e8f2fb", "--mut": "#8aa0b5", "--line": "rgba(159,216,255,.10)" }],
  mono: ["Mono", { "--bg": "#0a0a0a", "--panel": "#121212", "--acc": "#f2f2f2", "--acc2": "#9a9a9a", "--txt": "#ededed", "--mut": "#8a8a8a", "--line": "rgba(255,255,255,.08)" }] };
function applyTheme(k) { for (const [id, v] of Object.entries(prefs.myThemes || {})) THEMES[id] = v; const t = THEMES[k] || THEMES.kairos; for (const [v, c] of Object.entries(t[1])) document.documentElement.style.setProperty(v, c); prefs.theme = k in THEMES ? k : "kairos";
  if (false) $("s-themes").innerHTML = Object.entries(THEMES).map(([id, [nm, c]]) => `<button class="th ${id === prefs.theme ? "on" : ""}" data-th="${id}"><i style="background:${c["--bg"]};box-shadow:inset 0 0 0 1px ${c["--line"]}"><b style="background:${c["--acc"]}"></b><b style="background:${c["--acc2"]}"></b></i>${esc(nm)}</button>`).join(""); }

/* ---------------- quick trade review (rules followed? mistakes) ---------------- */
const MISTAKES = ["FOMO", "Revenge", "Gamble", "Chased", "Moved stop"];   // KING_RATE2 (Nov 22, King): the few that matter
const GRADES = ["A+", "A", "B+", "B", "C+", "C", "D+", "D", "F", "F-"];
let revQ = [];
// KING_GRADEODO (Nov 22, King): the grade is one rolling odometer. Drag it up for better, down for worse (or scroll / arrow keys); it ticks each step.
function gradeOdo(el) { const o = el.querySelector(".rvodo"), st = o.querySelector(".rvstrip"), N = GRADES.length; let i = -1, drag = null;
  const set = (k, snd) => { k = Math.max(-1, Math.min(N - 1, k)); if (k === i) return; i = k; el.dataset.gr = i < 0 ? "" : GRADES[i]; st.style.transform = `translateY(${-(i + 1) * 44}px)`;
    st.querySelectorAll("span").forEach((x, j) => x.classList.toggle("on", j === i + 1)); o.style.setProperty("--gc", i < 0 ? "var(--mut)" : `color-mix(in srgb, var(--up) ${Math.round(100 - (i / (N - 1)) * 100)}%, var(--dn))`); if (snd) dialTick(i === 0 || i === N - 1); };
  o.addEventListener("pointerdown", (e) => { e.preventDefault(); o.setPointerCapture(e.pointerId); drag = { y: e.clientY, i }; o.classList.add("drag"); });
  o.addEventListener("pointermove", (e) => { if (drag) set(drag.i + Math.round((drag.y - e.clientY) / 22), true); });   // drag up = the strip moves up = next grade down the list
  const end = () => { drag = null; o.classList.remove("drag"); }; o.addEventListener("pointerup", end); o.addEventListener("pointercancel", end);
  o.addEventListener("wheel", (e) => { e.preventDefault(); set(i + (e.deltaY > 0 ? 1 : -1), true); }, { passive: false });
  o.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); set(i + 1, true); } if (e.key === "ArrowUp") { e.preventDefault(); set(i - 1, true); } });
  const pre = ((revQ[0] && revQ[0].tags) || []).find((x) => /^grade:/.test(x)); set(pre ? GRADES.indexOf(pre.slice(6)) : -1, false); }
function reviewCard(t) { if (prefs.review === false || !t || !t.id) return; revQ.push(t); if (revQ.length === 1) showReview(); }
// KING_RATE2: rate a trade with colored buttons (no emoji): rules yes/no, a letter grade, the mistakes that apply, how sure you were, and a note.
function showReview() { const t = revQ[0], el = $("review"); if (!t) return el.classList.add("hidden");
  el.innerHTML = `<div class="ah"><b>Rate that ${t.dir > 0 || t.dir === "long" ? "long" : "short"} <span class="${t.pnl >= 0 ? "pos-up" : "pos-dn"}">${money(+t.pnl)}</span></b><button class="pb" id="rv-x" title="Skip" aria-label="Skip">×</button></div>
    ${mfeLine(t)}<div class="rvl">Followed your rules?</div><div class="rvrow rvyn"><button data-ok="1" class="rvy">Yes</button><button data-ok="0" class="rvn">No</button></div>
    <div class="rvgrade"><div class="rvl">Grade <span class="muted">drag up or down</span></div><div class="rvodo" tabindex="0" role="slider" aria-label="Grade"><div class="rvstrip">${["–"].concat(GRADES).map((g, i) => `<span style="--gi:${i - 1}">${g}</span>`).join("")}</div></div></div>
    <div class="rvl">What happened</div><div class="rvrow rvmk">${MISTAKES.map((m) => `<button data-mk="${m}">${m}</button>`).join("")}</div>
    <div class="rvl">How sure were you going in? <i class="qm" data-help="1 = guess, 5 = A+ setup. Stats shows if your confident trades actually pay more.">?</i></div><div class="rvrow rvcf">${[1, 2, 3, 4, 5].map((n) => `<button data-cf="${n}" style="--ci:${n}">${n}</button>`).join("")}</div>
    <textarea id="rv-note" rows="2" maxlength="400" placeholder="Note (optional)">${esc(t.notes || "")}</textarea>
    <div class="rvrow rvend"><button id="rv-card" class="small" title="Make a share card image of this trade">Share card</button><button id="rv-save" class="primary">Save</button></div>`;
  el.classList.remove("hidden"); el.dataset.ok = ""; el.dataset.cf = ""; el.dataset.gr = ""; gradeOdo(el); el.onclick = (e) => { const b = e.target.closest("button"); if (!b) return;
    if (b.id === "rv-x") { revQ.shift(); return showReview(); } if (b.id === "rv-card") return shareCard(t, true);
    const one = (k) => { el.dataset[k] = b.dataset[k]; el.querySelectorAll(`[data-${k}]`).forEach((x) => x.classList.toggle("on", x === b)); };
    if (b.dataset.ok != null) one("ok"); if (b.dataset.gr) one("gr"); if (b.dataset.cf) one("cf"); if (b.dataset.mk) b.classList.toggle("on");
    if (b.id === "rv-save") { const ch = { rules_ok: el.dataset.ok === "" ? null : el.dataset.ok === "1", mistakes: [...el.querySelectorAll("[data-mk].on")].map((x) => x.dataset.mk) };
      let tags = (t.tags || []).filter((x) => !/^(conf|grade):/.test(x)); if (el.dataset.cf) tags.push("conf:" + el.dataset.cf); if (el.dataset.gr) tags.push("grade:" + el.dataset.gr); ch.tags = tags;   /* KING_CONF */
      const note = ($("rv-note").value || "").trim(); if (note !== (t.notes || "")) ch.notes = note; Object.assign(t, ch); db.review(t.id, ch); if (ch.rules_ok) addXp(5); revQ.shift(); showReview(); } }; }

/* ---------------- mystery day (blind, random) + candle stepping ---------------- */
let blind = null;
async function mysteryDay() { if (pos.qty || orders.length) return toast("Close positions and cancel orders first");
  const a = Date.UTC(2021, 1, 1), z = Date.UTC(2026, 9, 30); let d; for (let i = 0; i < 50; i++) { d = new Date(a + Math.random() * (z - a)); const wd = d.getUTCDay(); if (wd >= 1 && wd <= 5 && !(d.getUTCMonth() === 11 && d.getUTCDate() >= 24) && !(d.getUTCMonth() === 0 && d.getUTCDate() <= 2)) break; }
  const day = d.toISOString().slice(0, 10); blind = { day }; $("start").value = day + "T08:30"; await loadReplay(); blindUI(); toast("🎲 Mystery day loaded. The date stays hidden until you press Reveal.");
}
function blindUI() { const on = !!blind; document.body.classList.toggle("blind", on); $("blindbtn").textContent = on ? "Reveal" : "🎲"; $("blindbtn").title = on ? "Show the date" : "Mystery day: a random day with the date hidden until you finish";
  panes.forEach((p) => p.chart.applyOptions({ timeScale: { tickMarkFormatter: on ? (t) => new Date(t * 1000).toISOString().slice(11, 16) : undefined }, localization: { timeFormatter: on ? (t) => new Date(t * 1000).toISOString().slice(11, 16) : undefined } })); refresh(); }
async function stepCandle(sec) {   // KING_STEPTF (King, Nov 14): play out one whole candle of the chosen step (default: the selected chart's timeframe)
  const p = panes[active]; if (!p || !p.candles.length) return stepFwd(); sec = sec || p.sec; const base = sec < 60 ? B["15s"] : B["1m"];
  for (let n = 0; n < 30000; n++) { const g = await stepFwd(false); if (g === false) break; const nx = base.bars[base.i + 1]; if (!nx || bucket(loc(nx.t), sec) !== bucket(loc(nowT()), sec)) break; }
  rebuildAll(); }
function stepSec() { const v = $("stepsz").value, p = panes[active]; return v === "sync" ? (p ? p.sec : 60) : +v; }
async function stepUnit(ui = true, anim = 0) { const s = stepSec(), p = panes[active]; const baseSec = p && p.sec < 60 ? 15 : 60;
  if (s <= baseSec) return stepFwd(ui, anim);
  // KING_PERF4 (fix #4): short multiples of the base bar (30s on 15s data, up to 5m on 1m data) play bar by bar with the live-forming animation,
  // so the play timer stays real-time (it used to subtract animation time that never ran: 30s played ~6x too fast) and we skip the full rebuild each tick.
  const k = Math.round(s / baseSec), base = baseSec === 15 ? B["15s"] : B["1m"];
  if (anim && k <= 5 && p && p.candles.length) { let g;
    for (let n = 0; n < k; n++) { g = await stepFwd(ui, Math.round(anim / k)); if (g === false) break; const nx = base.bars[base.i + 1]; if (!nx || bucket(loc(nx.t), s) !== bucket(loc(nowT()), s)) break; }
    return g; }
  return stepCandle(s); }

/* ---------------- first-run tour + help ---------------- */
function helpDlg() { const K = prefs.keys, rows = [["Play / pause", "Space"], ["Step forward / back", "→ / ←"], ["Buy / sell market", (K.buy + " / " + K.sell).toUpperCase()], ["Join bid / ask", (K.joinbid + " / " + K.joinask).toUpperCase()], ["Close / reverse", (K.close + " / " + K.reverse).toUpperCase()], ["Flatten / cancel all", (K.flatten + " / " + K.cancel).toUpperCase()],
    ["Trend / h-line / v-line / zone", (K.trend + " / " + K.hline + " / " + K.vline + " / " + K.rect).toUpperCase()], ["Long / short box", (K.long + " / " + K.short).toUpperCase()], ["Measure", K.measure.toUpperCase()], ["Cancel tool / deselect", "Esc"], ["Delete drawing", "Del"]];
  dlg(`<h3>Help</h3><table class="bt">${rows.map(([a, b]) => `<tr><td>${a}</td><td><kbd>${b}</kbd></td></tr>`).join("")}</table><p class="tiny muted">Change hot keys in Settings. Right-click the chart, an order line, a drawing or the Scalp Pad for more options.</p>`, () => kTour());
  const ok = $("dl-ok"); if (ok) ok.textContent = "Show the tour"; }

/* ---------------- Utah prop firm tax estimate (2026 figures; estimate only) ---------------- */
const TAX26 = { s: { sd: 16100, br: [[12400, .10], [50400, .12], [105700, .22], [201775, .24], [256225, .32], [640600, .35], [Infinity, .37]] }, mfj: { sd: 32200, br: [[24800, .10], [100800, .12], [211400, .22], [403550, .24], [512450, .32], [768700, .35], [Infinity, .37]] }, ssBase: 184500, ut: 0.0445 };
function fedTax(ti, st) { let t = 0, lo = 0; for (const [hi, r] of TAX26[st].br) { if (ti > lo) t += (Math.min(ti, hi) - lo) * r; lo = hi; } return t; }
function taxCalc() { const st = $("tx-st").value, pay = +$("tx-pay").value || 0, exp = +$("tx-exp").value || 0, w2 = +$("tx-w2").value || 0, wh = +$("tx-wh").value || 0;
  const prof = Math.max(0, pay - exp), se = prof * 0.9235, ss = Math.min(se, Math.max(0, TAX26.ssBase - w2)) * 0.124, med = se * 0.029, seTax = prof > 400 ? ss + med : 0;
  const agi = w2 + prof - seTax / 2, ti = Math.max(0, agi - TAX26[st].sd), fed = fedTax(ti, st), fedW2 = fedTax(Math.max(0, w2 - TAX26[st].sd), st), ut = agi * TAX26.ut;
  const total = fed + seTax + ut, fromTrading = total - fedW2 - w2 * TAX26.ut, setAside = prof ? fromTrading / prof : 0, owe = Math.max(0, total - wh);
  $("tx-out").innerHTML = [["Trading profit", money(prof)], ["Self-employment tax", money(seTax)], ["Federal income tax", money(fed)], ["Utah income tax (before credits)", money(ut)], ["Total tax", money(total)], ["Still to pay (after withholding)", money(owe)], ["Set aside from each payout", prof ? Math.round(setAside * 100) + "%" : "—"], ["Quarterly payment (Apr 15, Jun 15, Sep 15, Jan 15)", money(owe / 4)]]
    .map(([k, v]) => `<div><span class="muted small">${k}</span><b>${v}</b></div>`).join(""); }

/* ---------------- position presets + confluence checklist ---------------- */
const CONF_REESE = ["HTF bias agrees", "Liquidity swept", "Inversion FVG", "SMT with ES", "PO3 / manipulation", "Key open", "In the killzone", "5m / 15m FVG entry", "Clear draw on liquidity"];
const RISK_PRESETS = [["1:2", 0, 2], ["1:3 (Reese)", 0, 3], ["1:4", 0, 4], ["10 pt stop · 1:2", 10, 2], ["15 pt stop · 1:3", 15, 3], ["25 pt stop · 1:4", 25, 4]];
function applyRisk(d, [nm, stopPts, rr]) { const risk = stopPts || Math.abs(d.entry - d.sl) || 10; d.sl = rnd(d.entry - d.side * risk); d.tp = rnd(d.entry + d.side * risk * rr); syncTool(d); repaintAll(); toast(nm + " applied"); }
function confDlg(d) { const tags = prefs.tagset && prefs.tagset.length ? prefs.tagset : CONF_REESE, on = new Set(d.tags || []);
  dlg(`<h3>Confluences</h3><p class="tiny muted">Tick what's there before you arm it. The ticks are saved with the trade, and Stats shows which ones actually pay.</p><div class="cks">${tags.map((t, i) => `<label class="ck"><input type="checkbox" data-t="${i}" ${on.has(t) ? "checked" : ""}> ${t}</label>`).join("")}</div>
    <label>Add your own (comma separated)<input id="cfX" placeholder="e.g. NWOG, CISD"></label><div class="score" id="cfS"></div>`,
  () => { const pick = [...document.querySelectorAll("#dlgbox [data-t]")].filter((x) => x.checked).map((x) => tags[+x.dataset.t]); const extra = $("cfX").value.split(",").map((x) => x.trim()).filter(Boolean);
    if (extra.length) { prefs.tagset = [...new Set([...tags, ...extra])]; savePrefs(); } d.tags = [...pick, ...extra]; repaintAll(); toast(d.tags.length + " confluence" + (d.tags.length === 1 ? "" : "s") + " saved"); });
  const sc = () => { const n = [...document.querySelectorAll("#dlgbox [data-t]")].filter((x) => x.checked).length; $("cfS").innerHTML = `Score <b>${n}/${tags.length}</b>`; }; document.querySelectorAll("#dlgbox [data-t]").forEach((x) => (x.onchange = sc)); sc(); }

/* ---------------- stats ---------------- */
let stC = null;
/* ---------------- Monte Carlo: reshuffle your own trades thousands of times → odds of passing an eval vs blowing it ---------------- */
function mcRun(pnls, o) { const N = o.paths || 2000, T = o.max || 200, pass = [], fan = [], ends = []; let blown = 0, passed = 0, open = 0;
  let seed = 12345; const rr = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < N; k++) { let eq = 0, pk = 0, path = k < 60 ? [0] : null, res = null;
    for (let i = 0; i < T; i++) { eq += pnls[(rr() * pnls.length) | 0]; pk = Math.max(pk, eq); if (path) path.push(eq);
      if (o.mdd && pk - eq >= o.mdd) { res = "blown"; break; } if (o.ptg && eq >= o.ptg) { res = "pass"; pass.push(i + 1); break; } }
    if (res === "blown") blown++; else if (res === "pass") passed++; else open++; ends.push(eq); if (path) { path.res = res; fan.push(path); } }
  pass.sort((a, b) => a - b); ends.sort((a, b) => a - b);
  return { N, passPct: (100 * passed) / N, blownPct: (100 * blown) / N, openPct: (100 * open) / N, medTrades: pass.length ? pass[pass.length >> 1] : null, p10: ends[(N * 0.1) | 0], p50: ends[N >> 1], p90: ends[(N * 0.9) | 0], fan }; }
function mcDraw(cv, r, o) { const W = (cv.width = cv.clientWidth * 2), H = (cv.height = cv.clientHeight * 2), g = cv.getContext("2d"); g.clearRect(0, 0, W, H);
  let lo = -(o.mdd || 1000), hi = o.ptg || 1000, len = 1; for (const p of r.fan) { len = Math.max(len, p.length); for (const v of p) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  const X = (i) => 8 + (i / (len - 1 || 1)) * (W - 16), Y = (v) => H - 10 - ((v - lo) / (hi - lo || 1)) * (H - 20);
  const ln = (v, c) => { g.strokeStyle = c; g.setLineDash([8, 6]); g.lineWidth = 2; g.beginPath(); g.moveTo(0, Y(v)); g.lineTo(W, Y(v)); g.stroke(); g.setLineDash([]); };
  ln(0, "rgba(255,255,255,.18)"); if (o.ptg) ln(o.ptg, "rgba(74,222,128,.7)"); if (o.mdd) ln(-o.mdd, "rgba(248,113,113,.7)");
  for (const p of r.fan) { g.strokeStyle = p.res === "pass" ? "rgba(74,222,128,.28)" : p.res === "blown" ? "rgba(248,113,113,.38)" : "rgba(185,140,255,.25)"; g.lineWidth = 2; g.beginPath(); p.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.stroke(); } }
/* KING_STATS2: how your backtesting compares to live (your journal) */
function cmpUI(tr) { const el = $("st-cmp"); if (!el) return; const R = realTrades.filter((r) => r.pnl != null);
  if (!R.length) { el.innerHTML = '<div class="small muted">Connect your Notion journal (Accounts → Notion) and your live trades show up here next to your backtests.</div>'; return; }
  const f = (a, k) => a.filter((t) => k(t)), S = (a) => { const n = a.length, w = f(a, isW).length, l = f(a, isL).length, net = a.reduce((s, t) => s + (+t.pnl || 0), 0), days = new Set(a.map((t) => new Date(((t.t_entry || t.t) || 0) * 1000).toISOString().slice(0, 10))).size;
    return { n, wr: w + l ? Math.round((100 * w) / (w + l)) : 0, avg: n ? net / n : 0, aw: w ? f(a, isW).reduce((s, t) => s + +t.pnl, 0) / w : 0, al: l ? f(a, isL).reduce((s, t) => s + +t.pnl, 0) / l : 0, perDay: days ? n / days : 0 }; };
  const b = S(tr), r = S(R), row = (k, x, y, fm, why) => `<tr><td>${k}</td><td>${fm(x)}</td><td>${fm(y)}</td><td class="${Math.abs(y - x) > Math.abs(x) * 0.2 ? "pos-dn" : "muted"}">${why(x, y)}</td></tr>`;
  el.innerHTML = `<table class="bt"><tr><th></th><th>Backtest</th><th>Live</th><th>Difference</th></tr>
    ${row("Win rate", b.wr, r.wr, (v) => v + "%", (x, y) => (y < x - 5 ? "You win less live" : y > x + 5 ? "You win more live" : "About the same"))}
    ${row("Average trade", b.avg, r.avg, money, (x, y) => (y < x ? money(y - x) + " per trade live" : "Live is better"))}
    ${row("Avg win", b.aw, r.aw, money, (x, y) => (y < x * 0.8 ? "Cutting winners early live?" : "OK"))}
    ${row("Avg loss", b.al, r.al, money, (x, y) => (y < x * 1.2 ? "Bigger losses live: stops moved?" : "OK"))}
    ${row("Trades per day", b.perDay, r.perDay, (v) => v.toFixed(1), (x, y) => (y > x * 1.3 ? "Overtrading live" : y < x * 0.7 ? "Fewer trades live" : "About the same"))}</table>`; }
function mcUI(tr) { const el = $("st-mc"); if (!el) return; const pnls = tr.map((t) => +t.pnl || 0); const a = accts.find((x) => x.id === $("st-acct").value), R = (a && a.rules) || {};
  const o = { ptg: +($("mc-ptg") && $("mc-ptg").value) || R.ptg || prefs.ptg || 3000, mdd: +($("mc-mdd") && $("mc-mdd").value) || R.mdd || prefs.mdd || 2000, max: 200, paths: 2000 };
  if (pnls.length < 10) { el.innerHTML = `<div class="small muted">Needs at least 10 trades in this filter (you have ${pnls.length}). It reshuffles your real results to estimate your odds.</div>`; return; }
  const r = mcRun(pnls, o);
  el.innerHTML = `<div class="mcin"><label>Profit target<input id="mc-ptg" type="number" value="${o.ptg}"></label><label>Max drawdown (trailing)<input id="mc-mdd" type="number" value="${o.mdd}"></label><button class="small" id="mc-go">Run again</button></div>
    <div class="mck"><div><span class="muted small">Pass</span><b class="pos-up">${r.passPct.toFixed(0)}%</b></div><div><span class="muted small">Blow the account</span><b class="pos-dn">${r.blownPct.toFixed(0)}%</b></div><div><span class="muted small">Still going after 200 trades</span><b>${r.openPct.toFixed(0)}%</b></div><div><span class="muted small">Trades to pass (median)</span><b>${r.medTrades ?? "—"}</b></div></div>
    <canvas id="mc-cv" class="mccv"></canvas><div class="tiny muted">${r.N.toLocaleString()} reshuffles of your ${pnls.length} trades in this filter. Green = hit the target, red = hit the drawdown. Past replay results, not a promise.</div>`;
  mcDraw($("mc-cv"), r, o); $("mc-go").onclick = () => mcUI(tr); }
// KING_IVORY: Ivory look uses quiet ink-green / brick-red instead of the bright mint / pink
function ivOn() { return document.body.classList.contains("ui2-iv"); }
function ivEq() { const dk = document.body.classList.contains("ui2-onyx"), u = dk ? "91,180,143" : "31,111,78", d = dk ? "211,106,112" : "168,52,58"; return ivOn() ? { topLineColor: `rgb(${u})`, topFillColor1: `rgba(${u},.22)`, topFillColor2: `rgba(${u},.02)`, bottomLineColor: `rgb(${d})`, bottomFillColor1: `rgba(${d},.02)`, bottomFillColor2: `rgba(${d},.22)` } : { topLineColor: "#2bd4a0", topFillColor1: "rgba(43,212,160,.55)", topFillColor2: "rgba(43,212,160,.04)", bottomLineColor: "#ff5d6c", bottomFillColor1: "rgba(255,93,108,.04)", bottomFillColor2: "rgba(255,93,108,.55)" }; }
function ivCol(c) { const dk = document.body.classList.contains("ui2-onyx"); return !ivOn() ? c : /^#(2bd4a0|5ee6b8|26a69a)$/i.test(c) ? (dk ? "#5bb48f" : "#1f6f4e") : /^#(ff6b7a|ff5d6c|ff4d5e|ef5350)$/i.test(c) ? (dk ? "#d36a70" : "#a8343a") : c; }
async function renderStats() {
  $("st-acct").innerHTML = `<option value="">All accounts</option><option value="none">Replay (no account)</option>` + accts.map((a) => `<option value="${a.id}">${a.name}</option>`).join(""); $("st-acct").value = prefs.stAcct || "";
  let tr = (await db.allTrades()).slice().sort((a, b) => a.t_exit - b.t_exit); const A = $("st-acct").value, S = $("st-sym").value, D = +$("st-range").value;
  if (A === "none") tr = tr.filter((t) => !t.account_id); else if (A) tr = tr.filter((t) => t.account_id === A); if (S) tr = tr.filter((t) => t.symbol === S);
  if (D && tr.length) { const end = tr[tr.length - 1].t_exit; tr = tr.filter((t) => t.t_exit >= end - D * 86400); }
  { const v = $("v-stats"); v.classList.toggle("st-empty", !tr.length); let e = $("st-none"); if (!e) { e = document.createElement("div"); e.id = "st-none"; e.className = "empty"; e.innerHTML = "<b>Nothing here yet</b><span>Trade a few replay days and your stats fill in here.</span>"; /* KING_STEMPTY2 (King, Nov 22, #365): bigger, centered, title above */ v.querySelector(".toolbar").after(e); } }   // KING_STEMPTY (night Nov 22, waits on King's yes): one line instead of six "No trades yet" cards
  window.stTr = tr;   // KING_STATDETAIL: the detail view drills into the same trades
  const n = tr.length, W = tr.filter(isW), L = tr.filter(isL), BEs = tr.filter(isBE), sum = (a) => a.reduce((s, t) => s + (+t.pnl || 0), 0), gw = sum(W), gl = -sum(L);
  let run = 0, pk = 0, dd = 0, cw = 0, cl = 0, bw = 0, bl = 0; const eq = [];
  for (const t of tr) { run += +t.pnl || 0; pk = Math.max(pk, run); dd = Math.max(dd, pk - run); if (isW(t)) { cw++; cl = 0; } else if (isL(t)) { cl++; cw = 0; } bw = Math.max(bw, cw); bl = Math.max(bl, cl); eq.push({ time: t.t_exit, value: +run.toFixed(2) }); }
  const rs = tr.filter((t) => t.r != null), best = W.length ? Math.max(...W.map((t) => +t.pnl)) : null, worst = L.length ? Math.min(...L.map((t) => +t.pnl)) : null;   // KING_STATS2 (King, Nov 14): his order, no expectancy / profit factor
  const K = [["Trades", n ? `${n} <i class="kpis">${W.length} W · ${L.length} L · ${BEs.length} BE<br>${Math.round((100 * W.length) / Math.max(1, W.length + L.length))}% win rate</i>` : "0"], ["Net", money(run)], ["Average trade", n ? money(run / n) : "—"], ["Avg win", W.length ? money(gw / W.length) : "—"], ["Avg loss", L.length ? money(-gl / L.length) : "—"],
    ["Best win", best != null ? money(best) : "—"], ["Worst loss", worst != null ? money(worst) : "—"], ["Avg R", rs.length ? (rs.reduce((s, t) => s + +t.r, 0) / rs.length).toFixed(2) + "R" : "—"], ["Best streak", bw + " win" + (bw === 1 ? "" : "s")], ["Worst streak", bl + " loss" + (bl === 1 ? "" : "es")]];
  { /* KING_WEEKREV: weekly review, last 7 replay days vs the 7 before */ const end = tr.length ? tr[tr.length - 1].t_exit : 0, wk = tr.filter((t) => t.t_exit > end - 7 * 86400), pw = tr.filter((t) => t.t_exit <= end - 7 * 86400 && t.t_exit > end - 14 * 86400);
    const f = (a) => { const w = a.filter(isW).length, l = a.filter(isL).length, r = a.filter((t) => t.r != null), rated = a.filter((t) => t.rules_ok != null), mk = {}; for (const t of a) for (const k of t.mistakes || []) mk[k] = (mk[k] || 0) + 1; const top = Object.entries(mk).sort((x, y) => y[1] - x[1])[0];
      return { n: a.length, net: sum(a), wr: w + l ? Math.round((100 * w) / (w + l)) : null, ar: r.length ? r.reduce((s, t) => s + +t.r, 0) / r.length : null, rules: rated.length ? Math.round((100 * rated.filter((t) => t.rules_ok).length) / rated.length) : null, top: top ? top[0] + " (" + top[1] + "×)" : "none" }; };
    const c = f(wk), o = f(pw), arrow = (x, y, fmt) => x == null ? "—" : fmt(x) + (y == null ? "" : x > y ? ' <i class="pos-up">▲</i>' : x < y ? ' <i class="pos-dn">▼</i>' : "");
    const days = {}; for (const t of wk) { const d = new Date(t.t_exit * 1000).toISOString().slice(0, 10); days[d] = (days[d] || 0) + (+t.pnl || 0); } const dk = Object.keys(days).sort((x, y) => days[y] - days[x]);
    const el = $("st-week"); if (el) el.innerHTML = !c.n ? '<div class="empty">Trade a few replay days and your weekly review shows up here.</div>' : `<div class="kvs"><div><span>Trades</span><b>${c.n} <i class="muted small">vs ${o.n}</i></b></div><div><span>Net</span><b>${arrow(c.net, o.n ? o.net : null, money)}</b></div><div><span>Win rate</span><b>${arrow(c.wr, o.wr, (x) => x + "%")}</b></div><div><span>Avg R</span><b>${arrow(c.ar, o.ar, (x) => x.toFixed(2) + "R")}</b></div><div><span>Followed your rules</span><b>${arrow(c.rules, o.rules, (x) => x + "%")}</b></div><div><span>Top mistake</span><b>${esc(c.top)}</b></div></div>${dk.length > 1 ? `<p class="small muted">Best day ${dk[0]} (${money(days[dk[0]])}), worst day ${dk[dk.length - 1]} (${money(days[dk[dk.length - 1]])}).</p>` : ""}`; }
  $("st-kpi").innerHTML = K.map(([k, v]) => `<div><span class="muted small">${k}</span><b>${v}</b></div>`).join("");
  const grp = (key) => { const g = {}; for (const t of tr) for (const k of [].concat(key(t))) { (g[k] = g[k] || []).push(t); } return g; };
  const table = (g, order) => { const ks = order ? order.filter((k) => g[k]) : Object.keys(g).sort((a, b) => sum(g[b]) - sum(g[a])); if (!ks.length) return '<div class="empty">No trades yet</div>'; const mx = Math.max(...ks.map((k) => Math.abs(sum(g[k])))) || 1;
    return `<table class="bt"><tr><th></th><th>Trades</th><th>Win</th><th>Avg R</th><th>Net</th><th></th></tr>${ks.map((k) => { const v = sum(g[k]), w = g[k].filter((t) => t.pnl > 0).length, gr = g[k].filter((t) => t.r != null), ar = gr.length ? gr.reduce((q, t) => q + +t.r, 0) / gr.length : null; return `<tr><td>${k}</td><td>${g[k].length}</td><td>${Math.round((100 * w) / g[k].length)}%</td><td class="${ar == null ? "" : ar >= 0 ? "pos-up" : "pos-dn"}">${ar == null ? "—" : (ar >= 0 ? "+" : "") + ar.toFixed(2) + "R"}</td><td class="${v >= 0 ? "pos-up" : "pos-dn"}">${money(v)}</td><td><i class="hbar ${v >= 0 ? "up" : "dn"}" style="width:${Math.round((60 * Math.abs(v)) / mx)}px"></i></td></tr>`; }).join("")}</table>`; };
  $("st-hour").innerHTML = table(grp((t) => lhm(loc(t.t_entry)).slice(0, 2) + ":00"), [...Array(24).keys()].map((h) => String(h).padStart(2, "0") + ":00"));
  // KING_STATS (Nov 11): by trading session (New York time) next to by hour
  if ($("st-sess")) $("st-sess").innerHTML = table(grp((t) => { const m = lhm(loc(t.t_entry)); return m >= "20:00" || m < "02:00" ? "Asia (8 PM-2 AM)" : m < "07:00" ? "London (2-7 AM)" : m < "09:30" ? "NY pre-open (7-9:30)" : m < "12:00" ? "NY AM (9:30-12)" : m < "16:00" ? "NY PM (12-4)" : "After hours (4-8 PM)"; }), ["Asia (8 PM-2 AM)", "London (2-7 AM)", "NY pre-open (7-9:30)", "NY AM (9:30-12)", "NY PM (12-4)", "After hours (4-8 PM)"]);
  $("st-wd").innerHTML = table(grp((t) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(loc(t.t_entry) * 1000).getUTCDay()]), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sun"]);
  $("st-tag").innerHTML = table(grp((t) => { const g = (t.tags || []).filter((x) => !/^(strat|rules):/.test(x)); return g.length ? g : ["(no tags)"]; }));
  $("st-strat").innerHTML = table(grp((t) => { const s = (t.tags || []).find((x) => x.startsWith("strat:")); return s ? s.slice(6) : "(no strategy)"; }));
  $("st-chk").innerHTML = table(grp((t) => { const r = (t.tags || []).find((x) => x.startsWith("rules:")); if (!r) return "No checklist"; const [a, b] = r.slice(6).split("/").map(Number); return a >= b ? "Every rule ticked" : a >= b - 1 ? "Missed 1 rule" : "Missed 2+ rules"; }), ["Every rule ticked", "Missed 1 rule", "Missed 2+ rules", "No checklist"]);
  const rs2 = tr.filter((t) => t.r != null).map((t) => +t.r), bins = [[-9, -1.5], [-1.5, -0.75], [-0.75, -0.25], [-0.25, 0.25], [0.25, 1], [1, 2], [2, 3], [3, 99]], lab = ["≤-1.5R", "-1R", "-0.5R", "~0", "+0.5R", "+1.5R", "+2.5R", "3R+"];
  const cnt = bins.map(([a, b]) => rs2.filter((r) => r > a && r <= b).length), mxc = Math.max(1, ...cnt);
  $("st-rd").innerHTML = rs2.length ? `<div class="rbars">${cnt.map((c, i) => `<div><i style="height:${Math.round((80 * c) / mxc)}px" class="${i < 3 ? "dn" : i > 3 ? "up" : ""}"></i><b>${c}</b><span>${lab[i]}</span></div>`).join("")}</div>` : '<div class="empty">No trades with R yet</div>';
  mcUI(tr);
  $("st-rule").innerHTML = table(grp((t) => (t.rules_ok === true ? "Followed rules" : t.rules_ok === false ? "Broke rules" : "Not rated")), ["Followed rules", "Broke rules", "Not rated"]);
  const after = []; for (let i = 1; i < tr.length; i++) { const a = tr[i - 1], b = tr[i]; if (a.pnl < 0 && b.t_entry - a.t_exit < 600) after.push(b); }
  const sizeUp = tr.filter((t, i) => i && tr[i - 1].pnl < 0 && t.qty > tr[i - 1].qty).length, aw = after.filter((t) => t.pnl > 0).length;
  { const cg = grp((t) => { const c = (t.tags || []).find((x) => /^conf:/.test(x)); return c ? ["Confidence " + c.slice(5)] : []; }); $("st-conf").innerHTML = Object.keys(cg).length ? table(cg, [1, 2, 3, 4, 5].map((n) => "Confidence " + n)) : '<div class="empty">Rate how sure you were after each trade (1–5) and this shows whether your confident trades pay more.</div>'; } /* KING_CONF */
  $("st-tilt").innerHTML = `<div class="kvs"><div><span>Re-entries within 10 min of a loss</span><b>${after.length}${after.length ? " · " + Math.round((100 * aw) / after.length) + "% win · " + money(sum(after)) : ""}</b></div><div><span>Size went up right after a loss</span><b>${sizeUp}</b></div></div>` + table(grp((t) => (t.mistakes && t.mistakes.length ? t.mistakes : [])));
  if (!stC) { stC = LightweightCharts.createChart($("st-eq"), { autoSize: true, layout: { background: { type: "solid", color: "transparent" }, textColor: "#7f8a9c", fontFamily: "Geist, sans-serif" }, grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,.04)" } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false } }); stC.s = stC.addBaselineSeries({ baseValue: { type: "price", price: 0 }, ...ivEq(), lineWidth: 2, lineType: 2, pointMarkersVisible: false, crosshairMarkerRadius: 3 }); }
  const seen = new Set(), eqd = eq.filter((p) => (seen.has(p.time) ? false : seen.add(p.time))); stC.s.applyOptions(ivEq()); stC.s.setData(eqd); stC.timeScale().fitContent();
  { const hi = Math.max(200, ...eqd.map((p) => Math.abs(p.value))); stC.s.applyOptions({ autoscaleInfoProvider: (o) => { const r = o(); if (r && r.priceRange) { r.priceRange.minValue = Math.min(r.priceRange.minValue, -200); r.priceRange.maxValue = Math.max(r.priceRange.maxValue, 200); } return r; } }); }   // KING_STATS2: colour builds from ±$200
  try { cmpUI(tr); } catch (e) {}
  /* KING_EMPTYEQ: say so instead of a blank box */ let em = $("st-eq").querySelector(".eqempty"); if (!em) { em = document.createElement("div"); em.className = "eqempty muted"; em.textContent = "Your equity curve shows up here after your first trade in this filter."; $("st-eq").appendChild(em); } em.style.display = tr.length ? "none" : "";
}

/* ---------------- learn: Reese log, quiz, course, earn an eval, time tracking ---------------- */
let reese = [], quizBank = [], QZ = null;
const RSES = { NY: ["08:30", "16:00", 0], Asia: ["19:30", "24:00", 0], London: ["02:00", "08:30", 0], Evening: ["17:30", "24:00", 0] };
async function loadReese() { if (DEMO) { reese = [{ id: "r1", day: "2026-10-15", session: "NY", symbol: "NQ", dir: 1, entry: 21420, exit: 21470, result: "win", summary: "Demo entry: 15s long after the 9:30 sweep, out at the 1h level.", quotes: ["ltf beating htf"] }]; return; }
  const { data } = await sb.from("reese_trades").select("*").order("day"); reese = data || []; }
const seen = () => new Set(prefs.seenSess || []);
function sessEnd(r) { const [, z] = RSES[r.session] || RSES.NY; const base = Date.parse(r.day + "T00:00:00Z") / 1000, [hh, mm] = z.split(":").map(Number); return base + hh * 3600 + mm * 60; }   // New York wall-clock as fake-UTC (same as loc())
function reeseCheck(prevLt, curLt) { if (prefs.reesePop === false) return;   // called while stepping: a Reese session just ended on the replay clock
  for (const r of reese) { const e = sessEnd(r); if (prevLt < e && curLt >= e) { const k = r.day + "|" + r.session, sn = seen(); if (!sn.has(k)) { sn.add(k); prefs.seenSess = [...sn]; savePrefs(); } reesePop(r); } } }

/* Reese media: his Discord screenshots + what he said during that session (members-only bucket) */
function reeseMedia(r, open) { const sh = r.shots || [], nt = tradeNotes(r); if (!sh.length && !nt.length) return "";
  return `<details class="rmedia" ${open ? "open" : ""}><summary>${sh.length ? "His screenshots" + (nt.length ? " + what he said live" : "") : "What he said live"}</summary>
    ${sh.length ? `<div class="rshots">${sh.map((p) => `<a target="_blank" rel="noopener" data-rp="${esc(p)}"><img alt="Reese screenshot" data-rp="${esc(p)}"></a>`).join("")}</div>` : ""}
    ${nt.length ? `<div class="rnotes">${nt.map((n) => `<div><span class="muted">${esc(n.t)}</span> ${esc(n.x)}</div>`).join("")}</div>` : ""}</details>`; }
const rpCache = {};
async function fillReeseShots(root) { const els = [...root.querySelectorAll("[data-rp]")]; if (!els.length || DEMO) return; const need = [...new Set(els.map((e) => e.dataset.rp))].filter((p) => !rpCache[p]);
  if (need.length) { const { data } = await sb.storage.from("reese").createSignedUrls(need, 3600); (data || []).forEach((d, i) => { if (d.signedUrl) rpCache[need[i]] = d.signedUrl; }); }
  els.forEach((e) => { const u = rpCache[e.dataset.rp]; if (!u) return; if (e.tagName === "IMG") e.src = u; else e.href = u; }); }
function reesePop(r) {
  const st = sessEnd(r) - (r.session === "NY" ? 7.5 * 3600 : 4.5 * 3600), mine = hist.filter((t) => loc(t.t_entry) >= st && loc(t.t_entry) < sessEnd(r) && (t.symbol === r.symbol || t.symbol.replace("M", "") === r.symbol.replace("M", "")));
  let verdict = "", xp = 0; if (r.dir) { const same = mine.filter((t) => t.dir === r.dir), opp = mine.filter((t) => t.dir === -r.dir);
    if (same.length) { verdict = "You took the same side as Reese."; xp = 50; } else if (opp.length) { verdict = "You traded the other way."; xp = 10; } else { verdict = r.result === "win" ? "You sat out a session he won. Look at what he saw." : "You sat out. He " + (r.result === "loss" ? "took a loss here." : "didn't make much."); xp = r.result === "loss" ? 25 : 0; } }
  else if (r.result === "journal") verdict = "Here's what Reese posted live this session. Compare it to what you saw.";
  else if (r.result === "said") verdict = "Reese said in the chat that he traded this session, but didn't post a screenshot. Here are his words.";   // KING_REESESAID
  else verdict = "No trade from him here, just his plan. Did yours match?";
  if (xp) addXp(xp);
  wideDlg(`<div class="rw-grid"><div>`+`<h3>Reese ${r.result === "said" ? "said he traded" : r.dir ? "traded" : r.result === "journal" ? "posted" : "planned"} this session</h3><div class="muted small">${r.day} · ${r.session} · ${r.symbol}</div>
    ${r.dir ? `<div class="shrow"><span class="${r.dir > 0 ? "pos-up" : "pos-dn"}">${r.dir > 0 ? "Long" : "Short"}</span>${r.entry ? " @ " + px2(+r.entry) : ""}${r.exit ? " → " + px2(+r.exit) : ""} · <b>${r.result}</b></div>` : ""}
    <p class="small">${esc(r.summary)}</p>${(r.quotes || []).length ? `<div class="quotes">${r.quotes.slice(0, 4).map((q) => `<div>“${esc(q)}”</div>`).join("")}</div>` : ""}
    ${reeseMedia(r, true)}${r.video_url ? `<p><button class="small" data-vid="${esc((r.video_url.match(/([A-Za-z0-9_-]{11})/) || [])[1] || "")}" data-title="Reese · ${esc(dayNice(r.day))} recap" onclick="playVid('${esc(r.video_url)}', 'Reese · ${esc(dayNice(r.day))} ${r.video_start != null ? "· the trade" : "recap"}', ${+r.video_start || 0}, ${+r.video_end || 0})">▶ ${r.video_start != null ? "Watch this trade" : "Watch his recap"}</button>${r.video_start != null ? ` <button class="small ghost" onclick="playVid('${esc(r.video_url)}', 'Reese · ${esc(dayNice(r.day))} recap')">Full video</button>` : ""}</p>` : ""}
    <div class="riskcard">${verdict}${xp ? ` <b>+${xp} XP</b>` : ""}<br>Your trades this session: ${mine.length ? mine.map((t) => `${t.dir > 0 ? "long" : "short"} ${money(+t.pnl)}`).join(", ") : "none"}</div>`+`</div></div>`, [{ t: "Close" }, ...(r.dir || (r.notes || []).length ? [{ t: "Next → Reese on your chart", primary: true, f: () => reeseOnChart(r) }] : [])]);   // KING_REESEWIN
  fillReeseShots($("dlgbox")); }
function addXp(n) { prefs.xp = (prefs.xp || 0) + n; prefs.credits = (prefs.credits || 0) + Math.round(n / 5); savePrefs(); xpUI(); }
function xpUI() { const x = prefs.xp || 0, lv = Math.floor(Math.sqrt(x / 50)) + 1, nx = 50 * lv * lv, pv = 50 * (lv - 1) * (lv - 1); $("xpbar").innerHTML = `Level <b>${lv}</b> <i class="xpb"><i style="width:${Math.round((100 * (x - pv)) / (nx - pv))}%"></i></i> ${x} XP · ${prefs.credits || 0} credits`; }
/* ---------------- Fix my mistakes: daily practice built from the mistakes you tag (Duolingo-style) ---------------- */
const MX_TIPS = { "No setup": "Write the setup name before you click. No name, no trade.", "Chased": "If price left your level, let it come back or let it go. Missing is free.", "FOMO": "Count to 10 after a big candle. The next setup is always coming.",
  "Early exit": "Let the stop or the target close it. Only move the exit to breakeven, never to scratch.", "Moved stop": "The stop is the idea being wrong. Moving it is hoping.", "Too big": "Size from the stop distance, not the feeling. Use the risk-% sizing.",
  "Revenge": "After a loss, step back one full candle on your timeframe before the next entry.", "Fought the trend": "Check the 1h and 4h direction first. Trade with it until a clear shift.", "Ignored ES": "Glance at ES before every NQ entry. No confirmation, no trade (SMT).", "Off my hours": "Trade your window only. Outside it, replay but don't click." };
const todayKey = () => new Date().toLocaleDateString("en-CA");
function mxQuizTick() { const d = todayKey(); prefs.quizDay = prefs.quizDay && prefs.quizDay.d === d ? prefs.quizDay : { d, n: 0 }; prefs.quizDay.n++; }
async function renderMx() { const el = $("l-mx"); el.innerHTML = '<div class="muted small">Loading your trades…</div>'; const all = await db.allTrades().catch(() => []), now = Date.now() / 1000, d = todayKey();
  const rated = all.filter((t) => t.rules_ok != null), recent = all.filter((t) => new Date(t.created_at || t.t_exit * 1000) / 1000 > now - 30 * 86400), prev = all.filter((t) => { const c = new Date(t.created_at || t.t_exit * 1000) / 1000; return c <= now - 30 * 86400 && c > now - 60 * 86400; });
  const tally = (arr) => { const m = {}; for (const t of arr) for (const k of t.mistakes || []) m[k] = (m[k] || 0) + 1; return m; }, cur = tally(recent), old = tally(prev);
  const cost = {}; for (const t of recent) for (const k of t.mistakes || []) cost[k] = (cost[k] || 0) + (+t.pnl || 0);
  const top = Object.entries(cur).sort((a, b) => b[1] - a[1]), focus = top.length ? top[0][0] : null;
  let streak = 0; for (const t of rated.slice().sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))) { if (t.rules_ok && !(t.mistakes || []).length) streak++; else break; }
  const today = all.filter((t) => (t.created_at ? new Date(t.created_at).toLocaleDateString("en-CA") : "") === d), qd = prefs.quizDay && prefs.quizDay.d === d ? prefs.quizDay.n : 0;
  const tasks = [
    { id: "clean", n: 3, have: today.filter((t) => t.rules_ok && !(t.mistakes || []).includes(focus || "")).length, t: focus ? `Take 3 trades today with no “${focus}”` : "Take 3 trades today and follow your rules", sub: focus ? MX_TIPS[focus] || "" : "Rate each one after you close it.", xp: 30 },
    { id: "drill", n: 5, have: qd, t: "Answer 5 take-it-or-fade-it drills", sub: "Reading setups fast is what stops the chasing.", xp: 20, go: "qz" },
    { id: "rate", n: Math.max(1, today.length), have: today.filter((t) => t.rules_ok != null).length, t: today.length ? `Rate all ${today.length} of today's trades` : "Rate your trades after you take them", sub: "Honest tags are what this page learns from.", xp: 15, need: today.length > 0 } ];
  const done = (prefs.mxDone = prefs.mxDone && prefs.mxDone.d === d ? prefs.mxDone : { d, ids: [] }); let paid = 0;
  for (const k of tasks) if ((k.need !== false) && k.have >= k.n && !done.ids.includes(k.id)) { done.ids.push(k.id); paid += k.xp; } if (paid) { addXp(paid); toast(`🎯 Daily practice: +${paid} XP`); } else savePrefs();
  const allDone = tasks.every((k) => done.ids.includes(k.id)); if (allDone && prefs.mxStreakDay !== d) { const y = new Date(Date.now() - 864e5).toLocaleDateString("en-CA"); prefs.mxStreak = prefs.mxStreakDay === y ? (prefs.mxStreak || 0) + 1 : 1; prefs.mxStreakDay = d; savePrefs(); }
  const days = prefs.mxStreakDay === d || prefs.mxStreakDay === new Date(Date.now() - 864e5).toLocaleDateString("en-CA") ? prefs.mxStreak || 0 : 0;
  el.innerHTML = `<div class="mxtop"><div class="card mxs"><span class="muted small">Practice streak</span><b>🔥 ${days} day${days === 1 ? "" : "s"}</b></div><div class="card mxs"><span class="muted small">Clean trades in a row</span><b>${streak}</b></div><div class="card mxs"><span class="muted small">Rated trades</span><b>${rated.length}</b></div><div class="card mxs"><span class="muted small">Biggest leak (30 days)</span><b>${focus ? esc(focus) : "—"}</b></div></div>
    <h3 class="sub">Today</h3><div class="mxtasks">${tasks.map((k) => { const ok = done.ids.includes(k.id), pc = Math.min(100, Math.round((100 * k.have) / k.n)); return `<div class="card mxt ${ok ? "ok" : ""}"><div class="mxr"><span class="mxi">${ok ? "✓" : ""}</span><div><b>${esc(k.t)}</b><span class="muted small">${esc(k.sub)}</span></div><span class="mxxp">+${k.xp} XP</span></div><div class="mxbar"><i style="width:${pc}%"></i></div><div class="mxr2"><span class="tiny muted">${Math.min(k.have, k.n)} / ${k.n}</span>${k.go && !ok ? `<button class="small" data-mxgo="${k.go}">Start</button>` : ""}</div></div>`; }).join("")}</div>
    <h3 class="sub">Your mistakes, last 30 days</h3>${top.length ? `<div class="mxlist">${top.map(([k, n]) => { const was = old[k] || 0, tr = n < was ? `<span class="pos-up">↓ from ${was}</span>` : n > was ? `<span class="pos-dn">↑ from ${was}</span>` : ""; return `<div class="card mxm"><div class="mxr"><b>${esc(k)}</b><span>${n}× ${tr}</span><span class="${(cost[k] || 0) >= 0 ? "pos-up" : "pos-dn"}">${money(cost[k] || 0)}</span></div><div class="small muted">${esc(MX_TIPS[k] || "")}</div></div>`; }).join("")}</div>` : '<div class="card small muted">No tagged mistakes yet. After each trade, the rating card asks if you followed your rules. Tag what went wrong and this page turns it into daily practice.</div>'}`;
  el.onclick = (e) => { const g = e.target.closest("[data-mxgo]"); if (g) ltab(g.dataset.mxgo); }; }
function ltab(k) { document.querySelectorAll("#ltabs button").forEach((b) => b.classList.toggle("on", b.dataset.l === k)); ["mx", "rl", "qz", "co", "ev"].forEach((x) => $("l-" + x).classList.toggle("hidden", x !== k)); xpUI(); ({ mx: renderMx, rl: renderRL, qz: qzStats, co: renderCourse, ev: renderEv })[k](); }
async function renderRL() { if (!reese.length) await loadReese(); const sn = seen(), hide = $("rl-spoil").checked;
  $("rl-list").innerHTML = reese.slice().reverse().map((r) => { const done = sn.has(r.day + "|" + r.session), sp = hide && !done;   // everything (trades, plans, his screenshots) unlocks after you replay that session
    return `<div class="card rc"><div class="ah"><b>${longDate(r.day)} · ${r.session}</b><span class="pill ${sp ? "" : r.result === "win" ? "up" : r.result === "loss" ? "dn" : ""}">${sp ? "hidden" : r.result}</span></div>
      ${sp ? '<p class="small muted">Replay this session first. The result unlocks when you finish it.</p>' : `${r.dir ? `<div class="shrow"><span class="${r.dir > 0 ? "pos-up" : "pos-dn"}">${r.dir > 0 ? "Long" : "Short"} ${r.symbol}</span>${r.entry ? " @ " + px2(+r.entry) : ""}${r.exit ? " → " + px2(+r.exit) : ""}</div>` : ""}<p class="small">${esc(r.summary)}</p>${(r.quotes || []).slice(0, 2).map((q) => `<div class="small rnote">“${esc(q)}”</div>`).join("")}${reeseMedia(r)}`}
      <div class="row" style="justify-content:flex-start"><button class="small primary" data-rday="${r.id}">Replay this session</button></div></div>`; }).join("") || '<div class="empty">No Reese trades loaded</div>'; $("rl-list").querySelectorAll("details.rmedia").forEach((d) => (d.ontoggle = () => d.open && fillReeseShots(d))); }
async function replayReese(r) { if (pos.qty || orders.length) return toast("Close positions and cancel orders first"); const [a] = RSES[r.session] || RSES.NY; $("sym").value = r.symbol; $("start").value = r.day + "T" + a; view("trade"); await loadReplay(); }
// ---- quiz: "Taking dis? or fade it?"
async function loadQuiz() { if (quizBank.length) return; if (DEMO) { quizBank = []; return; } const { data } = await sb.from("quiz_setups").select("*").limit(2000); quizBank = data || [];
  if (!quizBank.length) try { quizBank = await (await fetch("quiz.json", { cache: "no-store" })).json(); } catch (e) {} }   // bank of real model setups (prices and times only), ships with the app
function qzStats() { const q = prefs.quiz || { n: 0, right: 0, streak: 0, best: 0 }; $("qz-stats").innerHTML = [["Answered", q.n], ["Right", q.n ? Math.round((100 * q.right) / q.n) + "%" : "—"], ["Streak", q.streak], ["Best streak", q.best]].map(([k, v]) => `<div><span class="muted small">${k}</span><b>${v}</b></div>`).join(""); }
async function quizNext() {
  if (pos.qty || orders.length) return toast("Close positions and cancel orders first"); await loadQuiz();
  let it = quizBank.length ? quizBank[Math.floor(Math.random() * quizBank.length)] : null;
  if (!it && DEMO) { await loadReplay(); for (let i = 0; i < 40; i++) await stepFwd(); const lp = last(); it = { symbol: "NQ", t_entry: nowT() + 60, dir: 1, entry: rnd(lp - 4), stop: rnd(lp - 16), target: rnd(lp + 26), outcome: "win", why: ["10AM manipulation", "SWEPT LIQUIDITY", "5M CLOSE BACK"] }; }
  if (!it) return toast("No quiz setups yet");
  // fix 16: one chart on the 1m, replay locked to 15s so any higher timeframe you flip to only shows candles up to "now" (no peeking at finished candles)
  QZ = { it, answered: false }; view("trade"); lock15 = true; if (prefs.layout !== "1") setLayout("1"); prefs.tfs[active] = "1m"; tfUI(); label(panes[active]);
  $("sym").value = it.symbol; $("start").value = fmt(loc(it.t_entry)).replace(" ", "T"); if (!DEMO || !B["1m"].bars.length) await loadReplay(); else { await ensure15(); rebuildAll(); }
  // KING_QZALIGN (Nov 11): the position starts exactly on the newest candle on screen, and every new drill re-fits the price scale (a manual drag on the last drill used to leave the axis stuck at that drill's prices, e.g. 14,000)
  panes.forEach((p) => { p.auto = true; try { autoOn(p); } catch (e) {} });
  const qc = panes[active].candles, qa = qc && qc.length ? qc[qc.length - 1].time : loc(it.t_entry);
  drawings = drawings.filter((d) => !d.quiz); const d = { id: did++, type: it.dir > 0 ? "long" : "short", side: it.dir, pane: active, a: { t: qa, p: +it.entry }, b: { t: qa + 90 * 60, p: +it.entry }, entry: +it.entry, sl: +it.stop, tp: +it.target, state: "idle", quiz: true }; drawings.push(d);
  const rr = Math.abs(it.target - it.entry) / Math.abs(it.entry - it.stop);
  $("qz-desc").innerHTML = `${it.dir > 0 ? "Long" : "Short"} ${it.symbol} @ <b>${px2(+it.entry)}</b> · stop ${px2(+it.stop)} · target ${px2(+it.target)} · ${rr.toFixed(1)}R`; $("qzbar").classList.remove("hidden"); $("qz-res").classList.add("hidden"); $("qz-next").classList.add("hidden"); ["qz-take", "qz-fade"].forEach((k) => ($(k).disabled = false));
  panes.forEach((p) => { p.chart.timeScale().applyOptions({ barSpacing: 9 }); p.chart.timeScale().scrollToRealTime(); }); repaintAll(); }
async function quizAnswer(take) { if (!QZ || QZ.answered) return; QZ.answered = true; ["qz-take", "qz-fade"].forEach((k) => ($(k).disabled = true)); const it = QZ.it; let right = (it.outcome === "win") === take;
  mxQuizTick(); const q = prefs.quiz || { n: 0, right: 0, streak: 0, best: 0 }; q.n++; if (right) { q.right++; q.streak++; q.best = Math.max(q.best, q.streak); } else q.streak = 0; prefs.quiz = q; addXp(right ? 10 : 2); if (right) prefs.credits = (prefs.credits || 0) + 8; savePrefs();
  const end = it.t_exit || it.t_entry + 3600; for (let n = 0; n < 900 && nowT() < end + 600; n++) { const g = await stepFwd(false); if (g === false) break; } rebuildAll(); panes.forEach((p) => p.chart.timeScale().scrollToRealTime());
  // KING_QZTRUTH (Nov 12 walkthrough): grade on what actually played out on screen. In the demo (made-up prices) the bank's
  // stored result could say "hit the target" while the bars on screen hit the stop. Scan the replayed 1m bars for the first touch.
  { const seen = qzSeen(it); if (seen && seen !== it.outcome) { const was = right; it.outcome = seen; right = (seen === "win") === take;
      if (was !== right) { const q2 = prefs.quiz; if (was) { q2.right--; q2.streak = 0; } else { q2.right++; q2.streak++; q2.best = Math.max(q2.best, q2.streak); } savePrefs(); } } }
  // KING_QZDATE: show when the drill happened
  const qd = new Date(loc(it.t_entry) * 1000).toISOString().slice(0, 10);
  sfx(right ? "win" : "loss"); $("qz-res").innerHTML = `<b class="${right ? "pos-up" : "pos-dn"}">${right ? "Right!" : "Not this time."}</b> It ${it.outcome === "win" ? "hit the target" : "hit the stop"}${it.r != null ? " (" + it.r + "R)" : ""}.<div class="tiny muted">${qd} · ${esc(it.symbol || "")} · Why it set up: ${(it.why || []).map(esc).join(" · ")}</div>${right ? '<div class="tiny">+10 XP, +8 credits</div>' : ""}`;
  $("qz-res").classList.remove("hidden"); $("qz-next").classList.remove("hidden"); }
function qzSeen(it) { if (it.entry == null || it.stop == null || it.target == null) return null; const long = it.target > it.entry, bars = B["1m"].bars, end = B["1m"].i;
  for (let k = 0; k <= end; k++) { const b = bars[k]; if (!b || b.t <= it.t_entry) continue; const hitS = long ? b.l <= it.stop : b.h >= it.stop, hitT = long ? b.h >= it.target : b.l <= it.target;
    if (hitS) return "loss"; if (hitT) return "win"; } return null; }
function quizStop() { QZ = null; lock15 = false; $("qzbar").classList.add("hidden"); drawings = drawings.filter((d) => !d.quiz); repaintAll(); }
// ---- course
const LESSONS = [["Sessions and times", "Which windows he trades (NY 9:30, the 10:00 open, Asia 8pm) and when he stays out."], ["Bias", "How he picks a direction from the higher timeframe range: premium vs discount, conditions, draws on liquidity."], ["Setup checklist", "His order: condition → manipulation into a level → SMT → displacement → entry gap."],
  ["Entry", "Inversion and respected gaps on the 15s-1m, entering off displacement, OTE 0.705-0.79."], ["Stop and targets", "Stop past the manipulation leg, 1:1 marked, partials and breakeven, trailing to the next level."], ["When he skips", "No obvious draw, fighting ES, low conviction, structure that trades into a range before inversion."]];
function renderCourse() { const done = new Set(prefs.lessons || []);
  $("co-lessons").innerHTML = LESSONS.map(([t, d], i) => `<div class="card lc ${done.has(i) ? "done" : ""}"><div class="ah"><b>${i + 1}. ${t}</b>${done.has(i) ? '<span class="pill up">done</span>' : ""}</div><p class="small muted">${d}</p><button class="small ${done.has(i) || i !== LESSONS.findIndex((_, k) => !done.has(k)) ? "ghost" : "primary" /* KING_AUDIT 9: one primary, the next lesson */}" data-les="${i}">${done.has(i) ? "Read again" : "Read + mark done (+20 XP)"}</button></div>`).join("");
  const wk = {}; reese.filter((r) => r.dir).forEach((r) => { const d = new Date(r.day + "T12:00:00Z"), mon = new Date(d - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); (wk[mon] = wk[mon] || []).push(r); });
  $("co-weeks").innerHTML = weekCards(wk); }
/* KING_LEARN2 (Nov 14): real lesson content (from the Reese playbook), long dates, guided-week cards */
const longDate = (iso) => { const d = new Date(iso + "T12:00:00Z"), n = d.getUTCDate(), s = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"; return `${DPM[d.getUTCMonth()]} ${n}${s}, ${d.getUTCFullYear()}`; };
// KING_CHATDATE (King, Dec 1: "chats show times but not dates"): today = time, yesterday = "Yesterday 3:14 PM", this week = "Mon 3:14 PM",
// older = "Nov 28, 3:14 PM" (+ year when it isn't this year). Hover shows the full date.
function kChatTime(ts) { const d = new Date(ts); if (isNaN(d)) return ""; const n = new Date(), tm = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), dd = Math.round((day(n) - day(d)) / 864e5);
  if (dd <= 0) return tm; if (dd === 1) return "Yesterday " + tm; if (dd < 7) return d.toLocaleDateString([], { weekday: "short" }) + " " + tm;
  return d.toLocaleDateString([], d.getFullYear() === n.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" }) + ", " + tm; }
function kChatTimeFull(ts) { const d = new Date(ts); return isNaN(d) ? "" : d.toLocaleString([], { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }); }
window.kChatTime = kChatTime; window.kChatTimeFull = kChatTimeFull;
const clock24 = () => { try { return (Intl.DateTimeFormat([], { hour: "numeric" }).resolvedOptions().hourCycle || "").startsWith("h2"); } catch (e) { return false; } };
const LESSON_BODY = [
  `<ul><li><b>Two windows:</b> the NY AM open and the evening/Asia open.</li><li><b>NY:</b> conditions are set around 9:20–9:30 ET. The opens he trades off are <b>9:30, 9:45, 10:00, 10:15</b>. Every 15m+ candle open can be a PO3.</li><li>By about <b>10:00–10:30</b> he's usually done. If 10:00 has nothing clean to manipulate into, he gets off.</li><li><b>Asia:</b> the opens are <b>6 pm</b> (Sunday's new-week gap), <b>8:00, 8:15, 8:30</b>. Many of his winning days come from here, and then he skips NY.</li><li>London is occasional. NY PM is only around FOMC.</li><li><b>Days he avoids or plays differently:</b> FOMC (nothing before the release), OPEX / NFP / Jackson Hole (continuations only), the evening before CPI, the day after a bank holiday, quiet news-free Mondays.</li></ul>`,
  `<ul><li><b>Respect vs disrespect of 4H/1H gaps:</b> bullish gaps holding and bearish gaps failing = bullish bias (and the reverse).</li><li><b>Draw on liquidity first:</b> an A+ DOL is a low-resistance pool on the low timeframe leading to a high-timeframe target (BSL/SSL, equal highs, the data high/low, daily, weekly).</li><li><b>Dealing range:</b> fib the current range. Longs from discount, shorts from premium, EQ (0.5) as the key level.</li><li><b>The condition ladder:</b> name the HTF gap price should react from and a fallback ("30m condition, if no reaction then 1h"). Re-read it during the session.</li><li><b>Three narratives:</b> LTF reversal inside HTF continuation (best R:R), LTF continuation inside HTF continuation (highest win rate), LTF reversal inside an HTF rebalance (needs an unfilled gap as the draw).</li><li><b>ES is the second opinion.</b> When they disagree, NQ gets more weight.</li></ul>`,
  `<ol><li><b>A+ DOL:</b> obvious low-resistance liquidity right before an HTF target.</li><li><b>HTF FVG to distribute from:</b> 15m or higher (a sponsored 5m if not). Only the unmitigated part counts.</li><li><b>True manipulation:</b> NQ <i>and</i> ES both inside an HTF gap. A double SMT replaces this.</li><li><b>LTF AMD:</b> accumulation → a false move out that sweeps liquidity <i>and</i> trades into the HTF gap → distribution.</li><li><b>PO3 / time:</b> the manipulation right after a 15m+ open. Stacked opens get extra weight.</li><li><b>Stop raid</b> before the inversion: high, low, higher high, then the inversion (mirrored for longs).</li><li><b>Entry trigger:</b> an IFVG with displacement.</li><li><b>Optional:</b> SMT (only inside the HTF array) and/or CISD. Continuation SMTs are valid.</li></ol>`,
  `<ul><li><b>Trigger:</b> a close back through the manipulation leg's gap with <b>displacement</b>: a healthy body, small wick, price "burning through" the gaps.</li><li><b>Which gap:</b> the highest-timeframe inversion of the manipulation leg (5m if it has one, else 1m). If the leg has its own small AMD, drop to 30s/15s for a tighter stop.</li><li>He executes mostly on <b>15s, 30s and 1m</b>, with market orders.</li><li><b>Continuations:</b> often entered in the OTE (0.62–0.79) of the recent leg.</li><li>Sometimes he skips the inversion and enters off a small gap that's respected with heavy displacement ("LTF beating HTF").</li></ul>`,
  `<ul><li><b>Stop</b> at the manipulation / stop-raid extreme. Typically 7–25 NQ points on 15s/30s entries, more on 1m.</li><li><b>No open liquidity at your stop:</b> if equal lows or a fresh 15m gap sit just beyond it, wait for that to be taken first.</li><li><b>Targets:</b> the DOL: the next pool or HTF gap, the accumulation highs/lows, session-open levels, the data high/low. Typical results are 1.5–3R.</li><li><b>Partials:</b> e.g. 80% off, then breakeven on a runner, or partial at 1:1.</li><li><b>Break-even</b> at the first internal level, or early when liquidity starts building under your stop or ES does the job first.</li><li><b>Trail or exit early</b> when ES stops delivering or time runs out. Low conviction = smaller size, not a wider stop.</li></ul>`,
  `<ul><li>No HTF condition to trade into → <b>no trade</b>.</li><li>No 9:30 manipulation + ugly HTF → capital-preservation day.</li><li><b>Chop / consolidation</b> (30–40+ minutes sideways, stuck between two DOLs) → get off.</li><li>Condition disrespected and price at EQ → stop for the session.</li><li><b>No inversion without a stop raid.</b> Fade first-leg inversions straight off the level.</li><li>Liquidity sitting at your stop → wait. NQ structure bad even if ES looks good → skip.</li><li>Slow inversion (minutes to close through) or a big wick against the close → weak, skip.</li><li>An SMT never makes an invalid trade valid. A double SMT with no immediate reaction is a bad one.</li><li>After the A+ trade or a winning day → <b>stop</b>.</li></ul>`];
function lessonDlg(i) { wideDlg(`<h3>${i + 1}. ${LESSONS[i][0]}</h3><p class="small muted">${LESSONS[i][1]}</p><div class="lesson">${LESSON_BODY[i] || ""}</div><p class="tiny muted">Practice it: open a guided week below and trade the same week Reese did.</p>`,
  [{ t: "Close" }, { t: (prefs.lessons || []).includes(i) ? "Done ✓" : "Mark done (+20 XP)", primary: true, f: () => { const s = new Set(prefs.lessons || []); if (!s.has(i)) { s.add(i); prefs.lessons = [...s]; addXp(20); savePrefs(); } renderCourse(); } }]); }
function weekCards(wk) { const fmtW = (m) => { const d = new Date(m + "T12:00:00Z"); return `Week of ${DPM[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
  const span = (m) => { const a = new Date(m + "T12:00:00Z"), z = new Date(a.getTime() + 4 * 864e5); return `${DPM[a.getUTCMonth()].slice(0, 3)} ${a.getUTCDate()} – ${DPM[z.getUTCMonth()].slice(0, 3)} ${z.getUTCDate()}`; };
  return Object.entries(wk).sort().reverse().map(([m, rs]) => `<div class="card gw" data-gw="${m}" tabindex="0"><div class="ah"><b>${fmtW(m)}</b><span class="muted tiny">${rs.length} Reese trade${rs.length > 1 ? "s" : ""}</span></div><div class="small muted">${span(m)}</div>
    <div class="gwb"><button class="small" data-wk="${m}" data-at="sun">Sunday evening ${clock24() ? "18:00" : "6pm"}</button><button class="small primary" data-wk="${m}" data-at="mon">Monday ${clock24() ? "09:29" : "9:29"}</button></div></div>`).join(""); }
// ---- earn an eval
function renderEv() { $("ev-cr").textContent = (prefs.credits || 0) + " credits";
  $("ev-list").innerHTML = Object.entries(LUCID).map(([k, [nm, bal, R, cost]]) => `<div class="card"><div class="ah"><b>${nm}</b><span class="pill">${cost} credits</span></div><div class="kvs"><div><span>Profit target</span><b>${money(R.ptg)}</b></div><div><span>Max loss (end of day, trailing)</span><b>${money(R.mdd)}</b></div><div><span>Consistency</span><b>best day ≤ ${R.cons}%</b></div><div><span>Max size</span><b>${R.maxMini} minis</b></div></div><button class="small ${(prefs.credits || 0) >= cost ? "primary" : "ghost"}" data-buy="${k}">${(prefs.credits || 0) >= cost ? "Get this eval" : "Need " + (cost - (prefs.credits || 0)) + " more"}</button></div>`).join(""); }
async function buyEval(k) { const [nm, bal, R, cost] = LUCID[k]; if ((prefs.credits || 0) < cost) { ltab("qz"); return toast("Answer quiz questions to earn " + (cost - (prefs.credits || 0)) + " more credits"); }
  prefs.credits -= cost; savePrefs(); const n = await db.newAccount({ name: nm + " #" + (accts.filter((a) => a.name.startsWith(nm)).length + 1), kind: "eval", start_bal: bal, rules: R }); accts.push(n); pickAcct(n.id); renderEv(); toast(nm + " ready and selected. Good luck."); sfx("win"); }
// ---- time tracking (active replay time, saved on the session)
let actSecs = 0, lastAct = Date.now();
["pointerdown", "keydown", "wheel"].forEach((ev) => addEventListener(ev, () => (lastAct = Date.now()), { passive: true }));
setInterval(() => { if (!sess || document.visibilityState !== "visible" || $("v-trade").classList.contains("hidden")) return; if (timer || Date.now() - lastAct < 90000) { actSecs++; sess.active_secs = (sess.active_secs || 0) + 1; if (actSecs % 60 === 0 && !DEMO) sb.from("sessions").update({ active_secs: sess.active_secs }).eq("id", sess.id).then(() => {}); } }, 1000);

/* ---------------- media: Spotify, see-through YouTube overlay, video library ---------------- */
/* ---------------- media dock: Spotify + YouTube sign-in (each person's own account), Reese video library ---------------- */
const MCFG = () => window.REWIND || {}, REDIR = location.origin + location.pathname.replace(/[^/]*$/, "") + "oauth.html";
function spEmbed(u) { const m = String(u).match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(playlist|album|track|episode|show|artist)\/([A-Za-z0-9]+)/); return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}?utm_source=generator&theme=0` : null; }
function ytEmbed(u, start, end) { const m = String(u).match(/(?:youtu\.be\/|v=|embed\/|shorts\/|live\/)([A-Za-z0-9_-]{11})/); return m ? `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0&enablejsapi=1${start > 0 ? "&start=" + Math.floor(start) : ""}${end > start ? "&end=" + Math.ceil(end) : ""}` : null; }
/* KING_CLIPFULL: a clipped Reese video asks "watch the whole video?" when the clip ends; "Full video" is always one tap away */
let ytApiP = null; const ytIframeApi = () => ytApiP || (ytApiP = new Promise((res) => { if (window.YT && YT.Player) return res(YT); const t = setTimeout(() => res(null), 8000); window.onYouTubeIframeAPIReady = () => { clearTimeout(t); res(YT); }; const sc = document.createElement("script"); sc.src = "https://www.youtube.com/iframe_api"; sc.onerror = () => res(null); document.head.appendChild(sc); }));
function clipEnded(u, title) { const f = $("m-vid") && $("m-vid").querySelector(".vfr"); if (!f || f.querySelector(".vend")) return;
  f.insertAdjacentHTML("beforeend", `<div class="vend"><b>That's the trade.</b><span>Want the whole video? How it played out + his full breakdown.</span><div><button class="small" id="m-vfull">▶ Watch full video</button> <button class="small ghost" id="m-vdone">I'm good</button></div></div>`);
  $("m-vfull").onclick = () => playVid(u, String(title || "").replace(/ · the trade$/, "") + " · full video"); $("m-vdone").onclick = () => $("m-vx").click(); }
const jget = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }, jset = (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch (e) {} };
function mediaUI() { const M = prefs.media || (prefs.media = { show: false, tab: "lib", op: 100, ct: false }); if (!["sp", "yt", "lib"].includes(M.tab)) M.tab = "lib";
  $("media").classList.toggle("hidden", !M.show); $("mediabtn").classList.toggle("on", !!M.show); $("media").classList.toggle("big", !!M.big);
  $("media").querySelectorAll(".mt button").forEach((b) => b.classList.toggle("on", b.dataset.m === M.tab)); ["sp", "yt", "lib"].forEach((k) => $("m-" + k).classList.toggle("hidden", k !== M.tab));
  mediaLook(); $("m-ct").classList.toggle("on", !!M.ct); $("media").classList.toggle("thru", !!M.ct);
  if (M.x != null) { $("media").style.left = Math.min(M.x, innerWidth - 120) + "px"; $("media").style.top = Math.min(M.y, innerHeight - 60) + "px"; }
  if (!M.show) return; if (M.tab === "sp") spUI(); else if (M.tab === "yt") ytUI(); else libUI(); }
function playVid(u, title, start, end) { const e = ytEmbed(u, start, end); if (!e) return toast("Can't play that video"); prefs.media = prefs.media || {}; const lib = /^Reese ·/.test(title || "") && prefs.media.tab !== "lib"; if (lib) prefs.media.tab = "lib"; if (lib || !prefs.media.show) { prefs.media.show = true; savePrefs(); mediaUI(); }
  const clipped = end > start;
  $("m-vid").innerHTML = `<div class="vh"><span>${esc(title || "")}</span>${clipped ? '<button class="pb vfb" id="m-vf" title="Watch the whole video">Full video</button>' : ""}<button class="pb" id="m-vx" title="Close video">×</button></div><div class="vfr"><iframe id="m-vif" src="${e}" frameborder="0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`;
  $("m-vid").classList.remove("hidden"); setTimeout(fitVideo, 0); $("m-vx").onclick = () => { $("m-vid").innerHTML = ""; $("m-vid").classList.add("hidden"); };
  if (clipped) { $("m-vf").onclick = () => playVid(u, String(title || "").replace(/ · the trade$/, "") + " · full video");
    ytIframeApi().then((Y) => { const fr = $("m-vif"); if (!Y || !fr) return; try { new Y.Player(fr, { events: { onStateChange: (ev) => { if (ev.data === 0) clipEnded(u, title); } } }); } catch (er) {} }); } }
const setYt = (u) => playVid(u), dayNice = (d) => new Date(d + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const thumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, vAgo = (d) => { const s = (Date.now() - new Date(d)) / 1000; return s < 3600 ? Math.max(1, s / 60 | 0) + "m" : s < 86400 ? (s / 3600 | 0) + "h" : s < 2592e3 ? (s / 86400 | 0) + "d" : new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" }); };
const mmss = (s) => (s ? `${(s / 60) | 0}:${String(s % 60 | 0).padStart(2, "0")}` : "");
const vcard = (id, title, sub, extra = "", cs = 0, ce = 0, lesson = "") => `<button class="vc" data-vid="${id}" data-title="${esc(title)}"${cs ? ` data-s="${cs}" data-e="${ce || 0}"` : ""}><span class="vt"><img loading="lazy" src="${thumb(id)}" alt="">${extra}</span><b>${esc(title)}</b><i>${esc(sub || "")}</i>${lesson ? `<small class="vlesson">💡 ${esc(lesson)}</small>` : ""}</button>`;   // KING_LESSON: 1-line lesson under each trade clip
function needSetup(which) { return `<div class="mempty"><b>${which} sign-in isn't switched on yet</b><span>King is finishing the one-time setup. It'll appear here on its own.</span></div>`; }

/* ---- Reese library ---- */
let RV = null, rvFilter = "videos", rvQ = "";
async function libUI() { const el = $("m-lib");
  if (!RV) { el.innerHTML = '<div class="mempty"><span>Loading Reese\'s videos…</span></div>'; if (DEMO) RV = [{ id: "DZEVxR7slnM", title: "Backtesting My 80%+ Winrate IFVG Strategy", published: "2026-11-06", dur: 3026, kind: "videos" }, { id: "Qm1fTcyysEw", title: "How I made $11,480 In 11 Minutes", published: "2026-11-01", dur: 747, kind: "videos", clip_start: 520, clip_end: 575, lesson: "Shorted the 10 AM reversal off NQ's 1H gap after the inversion, with ES's protected high guarding the stop." }];
    else { const { data } = await sb.from("reese_videos").select("*").order("published", { ascending: false }).limit(1000); RV = data || []; } }
  const n = { videos: RV.filter((v) => v.kind === "videos").length, shorts: RV.filter((v) => v.kind === "shorts").length };
  const list = RV.filter((v) => v.kind === rvFilter && (!rvQ || (v.title || "").toLowerCase().includes(rvQ)));
  el.innerHTML = `<div class="mtools"><span class="seg mini" id="rv-f"><button data-f="videos" class="${rvFilter === "videos" ? "on" : ""}">Videos ${n.videos}</button><button data-f="shorts" class="${rvFilter === "shorts" ? "on" : ""}">Shorts ${n.shorts}</button></span><input id="rv-q" placeholder="Search his videos" value="${esc(rvQ)}"></div>
    <div class="vgrid">${list.slice(0, 120).map((v) => vcard(v.id, v.title, (v.published ? new Date(v.published + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" }) : ""), (v.dur ? `<em>${mmss(v.dur)}</em>` : "") + (v.clip_start ? '<em class="cl">✂ trade</em>' : ""), v.clip_start, v.clip_end, v.lesson)).join("") || '<div class="mempty"><span>No videos match.</span></div>'}</div>`;
  $("rv-f").onclick = (e) => { const b = e.target.closest("[data-f]"); if (b) { rvFilter = b.dataset.f; libUI(); } };
  $("rv-q").oninput = (e) => { rvQ = e.target.value.toLowerCase(); clearTimeout(libUI.t); libUI.t = setTimeout(() => { const pos = e.target.selectionStart; libUI().then(() => { const q = $("rv-q"); q.focus(); q.setSelectionRange(pos, pos); }); }, 200); }; }

/* ---- Spotify (PKCE: no secret, each person signs into their own account) ---- */
const SP_SCOPES = "streaming user-read-email user-read-private playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state user-read-currently-playing user-read-recently-played user-library-read";
let spV = null, spMe = null, spPls = null;
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function spConnect() { const id = MCFG().spotify; if (!id) return toast("Spotify isn't set up yet");
  spV = b64u(crypto.getRandomValues(new Uint8Array(48))); const ch = b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(spV))), st = b64u(crypto.getRandomValues(new Uint8Array(12))); spConnect.st = st;
  const u = "https://accounts.spotify.com/authorize?" + new URLSearchParams({ response_type: "code", client_id: id, scope: SP_SCOPES, redirect_uri: REDIR, code_challenge_method: "S256", code_challenge: ch, state: "sp." + st });
  window.open(u, "kz-oauth", "width=480,height=720"); }
async function spToken(body) { const r = await fetch("https://accounts.spotify.com/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: MCFG().spotify, ...body }) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error_description || j.error || "Spotify sign-in failed"); const old = jget("kz-sp") || {};
  jset("kz-sp", { at: j.access_token, rt: j.refresh_token || old.rt, exp: Date.now() + (j.expires_in - 60) * 1000, sc: j.scope || old.sc || "" }); }
async function spApi(path, opt = {}, retry = true) { let t = jget("kz-sp"); if (!t) throw new Error("not connected");
  if (Date.now() > t.exp) { await spToken({ grant_type: "refresh_token", refresh_token: t.rt }); t = jget("kz-sp"); }
  const r = await fetch("https://api.spotify.com/v1" + path, { ...opt, headers: { Authorization: "Bearer " + t.at, "Content-Type": "application/json", ...(opt.headers || {}) } });
  if (r.status === 401 && retry) { jset("kz-sp", { ...t, exp: 0 }); return spApi(path, opt, false); }
  if (r.status === 204 || r.status === 202) return null; const j = await r.json().catch(() => null); if (!r.ok) { const e = new Error((j && j.error && j.error.message) || "Spotify error " + r.status); e.status = r.status; throw e; } return j; }
function spPlay(kind, id) { $("sp-frame").innerHTML = `<iframe src="https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0" width="100%" height="152" frameborder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>`; prefs.media.sp = `https://open.spotify.com/${kind}/${id}`; savePrefs(); }
/* KING_SPFULL (King, Nov 13): the embed only plays 30 s previews. With Premium, KAIROS becomes a Spotify device (Web Playback SDK) and plays full songs.
   Tap a playlist -> its songs; tap a song -> it plays here and shows at the top. Without Premium (or the old sign-in) it falls back to the preview player. */
let spDev = null, spSdk = null, spView = null;
async function spAT() { let t = jget("kz-sp"); if (Date.now() > t.exp) { await spToken({ grant_type: "refresh_token", refresh_token: t.rt }); t = jget("kz-sp"); } return t.at; }
const spHasStream = () => /streaming/.test((jget("kz-sp") || {}).sc || "");
function spPlayer() { if (spSdk || !spHasStream() || DEMO) return Promise.resolve(spDev);
  return new Promise((ok) => { const go = () => { spSdk = new Spotify.Player({ name: "KAIROS", getOAuthToken: (cb) => spAT().then(cb).catch(() => {}), volume: 0.7 });
      spSdk.addListener("ready", ({ device_id }) => { spDev = device_id; ok(spDev); });
      spSdk.addListener("not_ready", () => { spDev = null; });
      spSdk.addListener("account_error", () => { spDev = null; spSdk = "nopremium"; toast("Full songs need Spotify Premium. Using the preview player."); ok(null); });
      spSdk.addListener("authentication_error", () => { spDev = null; ok(null); });
      spSdk.addListener("player_state_changed", (st) => { if (st) spNowFromSdk(st); });
      spSdk.connect(); setTimeout(() => ok(spDev), 8000); };
    if (window.Spotify && Spotify.Player) return go(); window.onSpotifyWebPlaybackSDKReady = go;
    if (!document.getElementById("sp-sdk")) { const sc = document.createElement("script"); sc.id = "sp-sdk"; sc.src = "https://sdk.scdn.co/spotify-player.js"; document.head.appendChild(sc); } }); }
function spNowFromSdk(st) { const box = $("sp-now"), it = st.track_window && st.track_window.current_track; if (!box || !it) return;
  box.innerHTML = `<img src="${esc((it.album.images[it.album.images.length - 1] || it.album.images[0] || {}).url || "")}" alt=""><div><b>${esc(it.name)}</b><i>${esc(it.artists.map((a) => a.name).join(", "))} · on KAIROS</i></div><span class="spc"><button class="pb" data-sp="previous">⏮</button><button class="pb" data-sp="${st.paused ? "play" : "pause"}">${st.paused ? "▶" : "⏸"}</button><button class="pb" data-sp="next">⏭</button></span>`;
  document.querySelectorAll("#sp-body .sptr").forEach((r) => r.classList.toggle("on", r.dataset.uri === it.uri)); spVolUI(); }
async function spTracks(id) { let j; try { j = await spApi(`/playlists/${id}/items?limit=100`); } catch (e) { j = await spApi(`/playlists/${id}/tracks?limit=100`); }
  return (j.items || []).map((x) => x.item || x.track).filter((t) => t && t.uri && t.type !== "episode"); }
async function spOpenPl(id) { const pl = (spPls || []).find((p) => p && p.id === id) || { name: "Playlist" }; spView = id; const box = $("sp-list"); if (!box) return;
  // KING_SPWIN (fix 14): Spotify-style playlist page: big art, name, count, play + shuffle, search, song art on every row
  const art = (pl.images && pl.images[0] && pl.images[0].url) || "", owner = pl.owner && (pl.owner.display_name || pl.owner.id);
  const head = (n) => `<button class="pb spback" id="sp-back">‹ Playlists</button><div class="sphero">${art ? `<img src="${esc(art)}" alt="">` : '<div class="spnoart">♪</div>'}<div class="sphi"><span class="tiny muted">Playlist</span><b>${esc(pl.name)}</b><span class="tiny muted">${owner ? esc(owner) + " · " : ""}${n == null ? "…" : n + " songs"}</span></div></div>`;
  box.innerHTML = head(null) + `<div class="muted tiny">Loading songs…</div>`; $("sp-back").onclick = spBack;
  let tr = []; try { tr = await spTracks(id); } catch (e) { box.querySelector(".muted:last-child").textContent = e.message; return; }
  const dur = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`, sm = (t) => { const im = (t.album && t.album.images) || []; return (im[im.length - 1] || im[0] || {}).url || ""; };
  box.innerHTML = head(tr.length) + `<div class="spact"><button class="spplay" id="sp-all" title="Play from the top" aria-label="Play">▶</button><button class="pb spshuf ${prefs.media.spShuf ? "on" : ""}" id="sp-shuf" title="Shuffle" aria-pressed="${!!prefs.media.spShuf}">⇄ Shuffle</button><input id="sp-q" class="spq" type="search" placeholder="Search in playlist" aria-label="Search in playlist"></div>
    <div class="sptracks">${tr.map((t, i) => `<button class="sptr" data-uri="${t.uri}" data-i="${i}" data-q="${esc((t.name + " " + (t.artists || []).map((a) => a.name).join(" ")).toLowerCase())}"><span class="n">${i + 1}</span><img loading="lazy" src="${esc(sm(t))}" alt=""><span class="t"><b>${esc(t.name)}</b><i>${esc((t.artists || []).map((a) => a.name).join(", "))}</i></span><span class="d">${dur(t.duration_ms)}</span></button>`).join("") || '<div class="muted tiny">No songs here</div>'}</div>`;
  $("sp-back").onclick = spBack;
  const shuf = async (on) => { try { await spApi(`/me/player/shuffle?state=${on}${spDev ? "&device_id=" + spDev : ""}`, { method: "PUT" }); } catch (e) {} };
  $("sp-all").onclick = async () => { const first = prefs.media.spShuf && tr.length ? tr[Math.floor(Math.random() * tr.length)] : tr[0]; await spStart(id, first && first.uri); shuf(!!prefs.media.spShuf); };
  $("sp-shuf").onclick = (e) => { prefs.media.spShuf = !prefs.media.spShuf; savePrefs(); e.currentTarget.classList.toggle("on", prefs.media.spShuf); e.currentTarget.setAttribute("aria-pressed", prefs.media.spShuf); shuf(prefs.media.spShuf); };
  $("sp-q").oninput = (e) => { const q = e.target.value.trim().toLowerCase(); box.querySelectorAll(".sptr").forEach((r) => r.classList.toggle("hidden", !!q && !r.dataset.q.includes(q))); };
  box.querySelector(".sptracks").onclick = (e) => { const r = e.target.closest(".sptr"); if (r) spStart(id, r.dataset.uri); }; }
function spBack() { spView = null; spUI(); }
async function spStart(plId, uri) { const dev = await spPlayer();
  if (!dev) { if (!spHasStream()) toast("Reconnect Spotify once (Sign out, then Connect) to unlock full songs. Playing the preview for now."); return spPlay("playlist", plId); }
  try { await spApi(`/me/player/play?device_id=${dev}`, { method: "PUT", body: JSON.stringify({ context_uri: "spotify:playlist:" + plId, ...(uri ? { offset: { uri } } : {}) }) }); $("sp-frame").innerHTML = ""; prefs.media.sp = `https://open.spotify.com/playlist/${plId}`; savePrefs(); }
  catch (e) { toast(e.status === 403 ? "Full songs need Spotify Premium. Playing the preview." : "Spotify: " + e.message); spPlay("playlist", plId); } }
async function spNow() { const box = $("sp-now"); if (!box) return; try { const p = await spApi("/me/player"); const it = p && p.item;
  box.innerHTML = it ? `<img src="${esc((it.album && it.album.images[2] || it.album.images[0] || {}).url || "")}" alt=""><div><b>${esc(it.name)}</b><i>${esc((it.artists || []).map((a) => a.name).join(", "))} · on ${esc(p.device ? p.device.name : "Spotify")}</i></div><span class="spc"><button class="pb" data-sp="previous">⏮</button><button class="pb" data-sp="${p.is_playing ? "pause" : "play"}">${p.is_playing ? "⏸" : "▶"}</button><button class="pb" data-sp="next">⏭</button></span>`
    : '<div><i>Nothing playing on your Spotify right now. Pick a playlist below, or press play in your Spotify app and the controls show up here.</i></div>'; } catch (e) { box.innerHTML = ""; } spVolUI(); }
async function spUI() { const el = $("m-sp"); if (!el.querySelector("#sp-frame")) el.innerHTML = '<div id="sp-body"></div><div id="sp-frame"></div>';
  const body = $("sp-body"); if (!MCFG().spotify) { body.innerHTML = needSetup("Spotify"); return; }
  if (!jget("kz-sp")) { body.innerHTML = `<div class="mempty"><b>Your music, next to the chart</b><span>Sign in with your own Spotify to see your playlists and control what's playing.</span><button class="primary small" id="sp-in">Connect Spotify</button></div><div id="spreq"></div>`; $("sp-in").onclick = spConnect; spReqCard(false); return; }
  try { spMe = spMe || (await spApi("/me")); spPls = spPls || (await spApi("/me/playlists?limit=50")).items || []; } catch (e) { const nr = e.status === 403 || /not registered|developer dashboard|user may not/i.test(e.message);
    body.innerHTML = `<div class="mempty"><span>${nr ? "Spotify says you're not on KAIROS's Spotify list yet." : esc(e.message)}</span><button class="small" id="sp-in">Reconnect Spotify</button></div><div id="spreq"></div>`; $("sp-in").onclick = () => { jset("kz-sp", null); spMe = spPls = null; spConnect(); }; spReqCard(nr); return; }
  spReqDone();
  body.innerHTML = `<div class="mwho"><span>🎧 ${esc(spMe.display_name || spMe.id)}</span><button class="pb tiny" id="sp-out">Sign out</button></div><div class="spnow" id="sp-now"></div><div id="sp-list">
    <div class="plgrid">${spPls.filter(Boolean).map((p) => `<button class="pl" data-pl="${p.id}"><img loading="lazy" src="${esc((p.images && p.images[0] && p.images[0].url) || "")}" alt=""><b>${esc(p.name)}</b></button>`).join("")}</div></div>${spHasStream() ? "" : '<div class="tiny muted">Previews only? Sign out and connect again once to play full songs (Premium).</div>'}`;
  if (spView) spOpenPl(spView); spPlayer();
  if (prefs.media.sp && !$("sp-frame").innerHTML && !spHasStream()) { const m = prefs.media.sp.match(/spotify\.com\/(\w+)\/(\w+)/); if (m) spPlay(m[1], m[2]); }
  $("sp-out").onclick = () => { jset("kz-sp", null); spMe = spPls = null; try { spSdk && spSdk.disconnect && spSdk.disconnect(); } catch (e) {} spSdk = spDev = null; spView = null; $("sp-frame").innerHTML = ""; spUI(); };
  body.onclick = async (e) => { const p = e.target.closest("[data-pl]"); if (p) return spOpenPl(p.dataset.pl); const c = e.target.closest("[data-sp]"); if (!c) return;
    if (spSdk && spSdk !== "nopremium" && spDev) { const a = c.dataset.sp; try { await (a === "next" ? spSdk.nextTrack() : a === "previous" ? spSdk.previousTrack() : spSdk.togglePlay()); } catch (er) {} return; }
    try { await spApi("/me/player/" + c.dataset.sp, { method: c.dataset.sp === "play" || c.dataset.sp === "pause" ? "PUT" : "POST" }); setTimeout(spNow, 350); } catch (er) { toast(er.status === 403 ? "Spotify only allows remote controls with Premium. The player below still works." : er.message); } };
  spNow(); clearInterval(spUI.iv); spUI.iv = setInterval(() => { if (prefs.media.show && prefs.media.tab === "sp") spNow(); }, 8000); }

/* ---- YouTube (Google sign-in, read-only: subscriptions + liked + search) ---- */
let ytCl = null, ytMe = null, ytFeed = null, ytTab = "feed", ytQ = "", ytSubs = null, ytPg = { k: "home" }, ytMini = null, ytMoreSubs = false;
function gsi() { return window.google && google.accounts && google.accounts.oauth2 ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.onload = ok; s.onerror = () => no(new Error("Couldn't load Google sign-in")); document.head.appendChild(s); }); }
async function ytConnect(silent) { ytConnect.again = !!silent; const id = MCFG().google; if (!id) return toast("YouTube isn't set up yet"); await gsi();
  ytCl = ytCl || google.accounts.oauth2.initTokenClient({ client_id: id, scope: "https://www.googleapis.com/auth/youtube.readonly", callback: (r) => { if (r.error) return toast("YouTube sign-in: " + r.error); jset("kz-yt", { at: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000, ok: 1 }); toast(ytConnect.again ? "YouTube is back on" : "YouTube connected"); ytFeed = null; ytUI(); } });   // KING_YTTOAST
  ytCl.requestAccessToken({ prompt: silent ? "" : "consent" }); }
async function ytApi(path) { const t = jget("kz-yt"); if (!t || Date.now() > t.exp) { const e = new Error("expired"); e.exp = 1; throw e; }
  const r = await fetch("https://www.googleapis.com/youtube/v3/" + path, { headers: { Authorization: "Bearer " + t.at } }); const j = await r.json();
  if (r.status === 401) { jset("kz-yt", { ...t, exp: 0 }); const e = new Error("expired"); e.exp = 1; throw e; } if (!r.ok) throw new Error((j.error && j.error.message) || "YouTube error"); return j; }
async function ytLoadFeed() { const subs = await ytApi("subscriptions?part=snippet&mine=true&maxResults=50&order=relevance"); ytSubs = (subs.items || []).map((s) => ({ id: s.snippet.resourceId.channelId, t: s.snippet.title, av: ((s.snippet.thumbnails || {}).default || {}).url || "" })).sort((a, b) => a.t.localeCompare(b.t)); const ch = (subs.items || []).slice(0, 30).map((s) => s.snippet.resourceId.channelId);
  const per = await Promise.all(ch.map((c) => ytApi(`playlistItems?part=snippet,contentDetails&maxResults=4&playlistId=UU${c.slice(2)}`).then((j) => j.items || []).catch(() => [])));
  return ytDetails(per.flat().map((i) => ({ id: i.contentDetails.videoId, title: i.snippet.title, ch: i.snippet.videoOwnerChannelTitle || i.snippet.channelTitle, at: i.contentDetails.videoPublishedAt || i.snippet.publishedAt })).filter((v) => v.title !== "Private video").sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 100)); }
/* KING_YTLOOK (King, Nov 28: "it should have the normal looking youtube page"): YouTube's own layout: 16:9 cards with the channel picture, title,
   channel, views and age; Shorts get their own row of tall cards instead of squeezed into wide ones. One extra cheap API call per 50 videos. */
const ytSec = (d) => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d || ""); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };
const ytDur = (s) => (s >= 3600 ? `${s / 3600 | 0}:${String((s % 3600) / 60 | 0).padStart(2, "0")}` : `${s / 60 | 0}`) + ":" + String(s % 60).padStart(2, "0");
const ytViews = (n) => ((n >= 999500 && n < 1e6) ? (n = 1e6) : n, n >= 1e9 ? (n / 1e9).toFixed(n < 1e10 ? 1 : 0) + "B" : n >= 1e6 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + "M" : n >= 1e3 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + "K" : String(n)).replace(".0", "") + (n === 1 ? " view" : " views");
async function ytDetails(list) { const ids = [...new Set(list.map((v) => v.id).filter(Boolean))], D = {}, chs = new Set();
  for (let i = 0; i < ids.length; i += 50) { try { const j = await ytApi(`videos?part=snippet,contentDetails,statistics,player&maxWidth=320&id=${ids.slice(i, i + 50).join(",")}`);
    (j.items || []).forEach((x) => { const pw = +((x.player || {}).embedWidth) || 16, ph = +((x.player || {}).embedHeight) || 9, sec = ytSec((x.contentDetails || {}).duration), sn = x.snippet || {};
      D[x.id] = { sec, views: +((x.statistics || {}).viewCount) || 0, short: sec > 0 && sec <= 180 && (ph > pw || /#shorts?\b/i.test(sn.title || "")), live: sn.liveBroadcastContent === "live", chId: sn.channelId }; if (sn.channelId) chs.add(sn.channelId); }); } catch (e) { if (e.exp) throw e; } }
  const C = {}, cl = [...chs]; for (let i = 0; i < cl.length; i += 50) { try { const j = await ytApi(`channels?part=snippet&id=${cl.slice(i, i + 50).join(",")}`); (j.items || []).forEach((c) => (C[c.id] = (((c.snippet || {}).thumbnails || {}).default || {}).url || "")); } catch (e) { if (e.exp) throw e; } }
  return list.map((v) => { const d = D[v.id] || {}; return { ...v, ...d, av: C[d.chId] || "" }; }); }
function ytRender(el, list) { const reg = list.filter((v) => !v.short).slice(0, 60), sh = list.filter((v) => v.short).slice(0, 24);
  const hq = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, ttl = (v) => `data-vid="${v.id}" data-title="${esc(v.title)}"`;
  const card = (v) => `<button class="vc ytc" ${ttl(v)}><span class="vt"><img loading="lazy" src="${hq(v.id)}" alt="">${v.live ? '<em class="ytlive">LIVE</em>' : v.sec ? `<em>${ytDur(v.sec)}</em>` : ""}</span><span class="ytm">${v.av ? `<img class="yav" loading="lazy" src="${v.av}" alt="">` : `<span class="yav">${esc((v.ch || "?").charAt(0))}</span>`}<span class="ytx"><b>${esc(v.title)}</b><i>${esc(v.ch || "")}</i><i>${v.views ? ytViews(v.views) + " · " : ""}${v.at ? vAgo(v.at) + (/^\d+[mhd]$/.test(vAgo(v.at)) ? " ago" : "") : ""}</i></span></span></button>`;
  const short = (v) => `<button class="vc ytsh" ${ttl(v)}><span class="vt"><img loading="lazy" src="https://i.ytimg.com/vi/${v.id}/oar2.jpg" onerror="this.onerror=null;this.src='${hq(v.id)}'" alt=""></span><b>${esc(v.title)}</b><i>${v.views ? ytViews(v.views) : esc(v.ch || "")}</i></button>`;
  const shelf = sh.length ? `<div class="ytshelf"><div class="ytsh-h"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M10 15.5v-7l6 3.5zM17.8 9.6l-1.2-.5 1.2-.6a3.6 3.6 0 1 0-3.4-6.4L7.2 6a3.6 3.6 0 0 0 0 6.4l1.2.5-1.2.6a3.6 3.6 0 1 0 3.4 6.4l7.2-3.9a3.6 3.6 0 0 0 0-6.4z"/></svg>Shorts</div><div class="ytsh-row">${sh.map(short).join("")}</div></div>` : "";
  el.className = "ytgrid"; el.innerHTML = (reg.slice(0, 8).map(card).join("") + shelf + reg.slice(8).map(card).join("")) || '<div class="mempty"><span>Nothing here yet.</span></div>'; }
async function ytUI() { const el = $("m-yt"); if (!MCFG().google) { el.innerHTML = needSetup("YouTube"); return; } const t = jget("kz-yt");
  if (!t) { el.innerHTML = `<div class="mempty"><b>Your YouTube, next to the chart</b><span>Sign in with your own Google account to see the newest videos from your subscriptions, your liked videos, and search.</span><button class="primary small" id="yt-in">Connect YouTube</button></div>`; $("yt-in").onclick = () => ytConnect(false); return; }
  if (Date.now() > t.exp) { el.innerHTML = `<div class="mempty"><span>Google signs you out of YouTube every hour. One click to pick back up.</span><button class="primary small" id="yt-in">Continue with YouTube</button><button class="small ghost" id="yt-out">Sign out</button></div>`; $("yt-in").onclick = () => ytConnect(true); $("yt-out").onclick = () => { jset("kz-yt", null); ytFeed = null; ytUI(); }; return; }
  return ytApp(el, t); }

/* KING_YTAPP (King, Dec 1: "nothing is titled. it needs to be exactly like youtube": recommended, subscriptions on the left, saved for later, liked):
   the YouTube tab is laid out like YouTube on desktop: a top bar (menu, logo, search), the guide on the left (Home, Subscriptions, You:
   Playlists / Watch later / Liked videos, your channels, Explore: Trending) and titled sections on the right. The guide shrinks to icons when
   the window is narrow. Video cards keep one size; a wider window shows more of them. */
const YTG1 = "yt-g1";   // built by sec() in ytApp
const YTI = { menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>', subs: '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M7 5h10M9 2h6"/><path d="M11 11v6l4-3z"/>',
  you: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>', pls: '<path d="M4 6h12M4 11h12M4 16h7"/><path d="M15 14v7l5-3.5z"/>', wl: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  liked: '<path d="M7 21V10l4-7c1.5 0 2.5 1 2.2 2.6L12.6 9H19a2 2 0 0 1 2 2.3l-1.2 7.2A3 3 0 0 1 16.8 21z"/><path d="M3 10h4v11H3z"/>', trend: '<path d="M12 3c1 4 6 5.5 6 11a6 6 0 0 1-12 0c0-3 2-4.5 2-7 1.5 1 2.5 2.5 2.5 4 1-2 1.5-4.5 1.5-8z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>' };
const ytIc = (k) => `<svg class="yti" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${YTI[k]}</svg>`;
async function ytApp(el, t) { const P = ytPg, sel = (k, id) => (P.k === k && (id == null || P.id === id) ? " on" : "");
  const narrow = (el.clientWidth || 600) < 760, mini = ytMini == null ? narrow : ytMini;
  const gi = (k, label, extra = "") => `<button class="ytgi${sel(k)}" data-yk="${k}" ${extra}>${ytIc(k)}<span>${label}</span></button>`;
  const subs = ytSubs || [], shown = ytMoreSubs ? subs : subs.slice(0, 7);
  el.innerHTML = `<div class="ytapp${mini ? " mini" : ""}"><header class="ytmast"><button class="ytmenu" id="yt-menu" title="Menu" aria-label="Menu">${ytIc("menu")}</button>
      <span class="ytlogo" data-yk="home" role="button" tabindex="0"><svg viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5.5" fill="#ff0033"/><path d="M11 6v8l7-4z" fill="#fff"/></svg><b>YouTube</b></span>
      <form class="ytsearch" id="yt-sf"><input id="yt-q" placeholder="Search" value="${esc(ytQ)}" autocomplete="off"><button type="submit" title="Search" aria-label="Search">${ytIc("search")}</button></form>
      <button class="ytout" id="yt-out" title="Sign out of YouTube" aria-label="Sign out of YouTube">${ytIc("out")}</button></header>
    <div class="ytbody"><nav class="ytguide" aria-label="YouTube">${gi("home", "Home")}${gi("subs", "Subscriptions")}<hr>
      <div class="ytgh">You</div>${gi("pls", "Playlists")}${gi("wl", "Watch later")}${gi("liked", "Liked videos")}
      ${subs.length ? `<hr><div class="ytgh">Subscriptions</div>${shown.map((c) => `<button class="ytgi ytgch${sel("ch", c.id)}" data-yk="ch" data-id="${esc(c.id)}" data-t="${esc(c.t)}" title="${esc(c.t)}">${c.av ? `<img src="${esc(c.av)}" alt="" loading="lazy">` : `<i>${esc(c.t.charAt(0))}</i>`}<span>${esc(c.t)}</span></button>`).join("")}${subs.length > 7 ? `<button class="ytgi ytgmore" id="yt-more"><span>${ytMoreSubs ? "Show fewer" : `Show ${subs.length - 7} more`}</span></button>` : ""}` : ""}
      <hr><div class="ytgh">Explore</div>${gi("trend", "Trending")}</nav>
      <main class="ytmain" id="yt-main"><div class="mempty"><span>Loading…</span></div></main></div></div>`;
  const go = (pg) => { ytPg = pg; if (pg.k !== "search") ytQ = ""; ytUI(); };
  el.querySelector(".ytapp").onclick = (e) => { const b = e.target.closest("[data-yk]"); if (b) go({ k: b.dataset.yk, id: b.dataset.id, t: b.dataset.t }); };
  $("yt-menu").onclick = (e) => { e.stopPropagation(); ytMini = !mini; ytUI(); };
  const more = $("yt-more"); if (more) more.onclick = (e) => { e.stopPropagation(); ytMoreSubs = !ytMoreSubs; ytUI(); };
  $("yt-sf").onsubmit = (e) => { e.preventDefault(); ytQ = $("yt-q").value.trim(); if (ytQ) go({ k: "search" }); else go({ k: "home" }); };
  $("yt-out").onclick = () => { try { google.accounts.oauth2.revoke(t.at); } catch (x) {} jset("kz-yt", null); ytFeed = null; ytSubs = null; ytPg = { k: "home" }; ytUI(); };
  const main = $("yt-main"), sec = (title, id, sub) => `<section class="ytsec"><h2 class="ytsh2">${title}${sub ? `<span>${sub}</span>` : ""}</h2><div id="${id}"></div></section>`;
  const grid = async (id, list) => { const g = $(id); if (g) ytRender(g, list); };
  const feed = async () => { const had = !!ytSubs; if (!ytFeed || Date.now() - ytFeed.t > 9e5) ytFeed = { t: Date.now(), v: await ytLoadFeed() }; if (!had && ytSubs && ytSubs.length) setTimeout(ytUI, 0); return ytFeed.v; };
  const trending = async (n) => ytDetails(((await ytApi(`videos?part=snippet&chart=mostPopular&maxResults=${n}&regionCode=US`)).items || []).map((i) => ({ id: i.id, title: i.snippet.title, ch: i.snippet.channelTitle, at: i.snippet.publishedAt })));
  const fromItems = (j) => (j.items || []).filter((i) => i.snippet && i.snippet.title !== "Private video" && i.snippet.title !== "Deleted video").map((i) => ({ id: (i.contentDetails || {}).videoId || (i.snippet.resourceId || {}).videoId, title: i.snippet.title, ch: i.snippet.videoOwnerChannelTitle || i.snippet.channelTitle, at: (i.contentDetails || {}).videoPublishedAt || i.snippet.publishedAt }));
  try {
    if (P.k === "home") { main.innerHTML = (subs.length ? `<div class="ytchips"><button class="on" data-yk="home">All</button>${subs.slice(0, 10).map((c) => `<button data-yk="ch" data-id="${esc(c.id)}" data-t="${esc(c.t)}">${esc(c.t)}</button>`).join("")}</div>` : "")
        + sec("Latest from your subscriptions", "yt-g1") + sec("Trending", "yt-g2", "Popular on YouTube right now");
      const [f, tr] = await Promise.all([feed(), trending(12).catch(() => [])]); await grid("yt-g1", f.slice(0, 24)); await grid("yt-g2", tr); }
    else if (P.k === "subs") { main.innerHTML = sec("Subscriptions", "yt-g1", "Newest uploads from the channels you follow"); await grid("yt-g1", await feed()); }
    else if (P.k === "liked") { main.innerHTML = sec("Liked videos", "yt-g1"); await grid("yt-g1", await ytDetails(((await ytApi("videos?part=snippet&myRating=like&maxResults=50")).items || []).map((i) => ({ id: i.id, title: i.snippet.title, ch: i.snippet.channelTitle, at: i.snippet.publishedAt })))); }
    else if (P.k === "trend") { main.innerHTML = sec("Trending", "yt-g1", "Popular on YouTube right now"); await grid("yt-g1", await trending(36)); }
    else if (P.k === "wl") { main.innerHTML = sec("Watch later", "yt-g1"); let l = []; try { l = fromItems(await ytApi("playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=WL")); } catch (x) { if (x.exp) throw x; }
      if (l.length) await grid("yt-g1", await ytDetails(l)); else $(YTG1).innerHTML = '<div class="mempty"><span>YouTube keeps Watch later private from other apps, so it can\'t show here. Save videos to one of your playlists and they show up under Playlists.</span><button class="small" data-yk="pls">Open Playlists</button></div>'; }
    else if (P.k === "pls") { main.innerHTML = sec("Playlists", "yt-g1"); const j = await ytApi("playlists?part=snippet,contentDetails&mine=true&maxResults=50"), g = $(YTG1); g.className = "ytgrid";
      g.innerHTML = (j.items || []).map((p) => `<button class="vc ytc ytpl" data-yk="pl" data-id="${esc(p.id)}" data-t="${esc(p.snippet.title)}"><span class="vt"><img loading="lazy" src="${esc((((p.snippet.thumbnails || {}).medium) || {}).url || "")}" alt=""><em>${(p.contentDetails || {}).itemCount || 0} videos</em></span><span class="ytx"><b>${esc(p.snippet.title)}</b><i>View full playlist</i></span></button>`).join("") || '<div class="mempty"><span>No playlists yet. Make one on YouTube and it shows up here.</span></div>'; }
    else if (P.k === "pl") { main.innerHTML = sec(esc(P.t || "Playlist"), "yt-g1"); await grid("yt-g1", await ytDetails(fromItems(await ytApi(`playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${encodeURIComponent(P.id)}`)))); }
    else if (P.k === "ch") { const c = subs.find((x) => x.id === P.id) || { t: P.t || "Channel" };
      main.innerHTML = `<div class="ytchhead">${c.av ? `<img src="${esc(c.av)}" alt="">` : ""}<h2>${esc(c.t)}</h2></div>` + sec("Videos", "yt-g1"); await grid("yt-g1", await ytDetails(fromItems(await ytApi(`playlistItems?part=snippet,contentDetails&maxResults=36&playlistId=UU${String(P.id).slice(2)}`)))); }
    else if (P.k === "search") { main.innerHTML = sec(`Results for “${esc(ytQ)}”`, "yt-g1"); await grid("yt-g1", await ytDetails(((await ytApi("search?part=snippet&type=video&maxResults=30&q=" + encodeURIComponent(ytQ))).items || []).map((i) => ({ id: i.id.videoId, title: i.snippet.title, ch: i.snippet.channelTitle, at: i.snippet.publishedAt })))); }
  } catch (e) { if (e.exp) return ytUI(); main.innerHTML = `<div class="mempty"><span>${esc(e.message)}</span></div>`; } }
addEventListener("message", async (e) => { if (e.origin !== location.origin || !e.data || e.data.type !== "kz-oauth") return; const q = new URLSearchParams(e.data.search || "");
  if ((q.get("state") || "").startsWith("sp.")) { if (q.get("error")) return toast("Spotify: " + q.get("error")); if (q.get("state") !== "sp." + spConnect.st || !spV) return toast("Spotify sign-in expired, try again");
    try { await spToken({ grant_type: "authorization_code", code: q.get("code"), redirect_uri: REDIR, code_verifier: spV }); spV = null; spMe = spPls = null; toast("✅ Spotify connected"); spUI(); } catch (er) { toast(er.message); } } });
$("media").addEventListener("click", (e) => { const v = e.target.closest("[data-vid]"); if (!v) return; const u = "https://youtu.be/" + v.dataset.vid, s = +v.dataset.s || 0, en = +v.dataset.e || 0;
  if (s && en > s) return askClip(v, u, v.dataset.title, s, en); playVid(u, v.dataset.title, s, en); });
// KING_ASKCLIP (Nov 11): a video with a trade cut asks "just the trade or the whole video?"
function askClip(anchor, u, title, s, en) { document.getElementById("askclip")?.remove(); const m = (x) => Math.floor(x / 60) + ":" + String(Math.floor(x % 60)).padStart(2, "0");
  const el = document.createElement("div"); el.id = "askclip"; el.className = "askclip";
  el.innerHTML = `<b>${esc(String(title || "Video").replace(/ · the trade$/, ""))}</b><button class="primary" id="ac-cut">✂ Just the trade <span>${m(s)}–${m(en)} · ${Math.max(1, Math.round((en - s) / 60))} min</span></button><button id="ac-full">▶ Whole video</button>`;
  document.body.appendChild(el); const r = anchor.getBoundingClientRect(); el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, r.left)) + "px"; el.style.top = Math.max(8, Math.min(innerHeight - el.offsetHeight - 8, r.bottom + 6)) + "px";
  const close = () => { el.remove(); removeEventListener("pointerdown", out, true); }, out = (ev) => { if (!el.contains(ev.target)) close(); };
  setTimeout(() => addEventListener("pointerdown", out, true), 0);
  $("ac-cut").onclick = () => { close(); playVid(u, title, s, en); }; $("ac-full").onclick = () => { close(); playVid(u, String(title || "").replace(/ · the trade$/, "") + " · full video"); }; }


/* ---------------- friends: leaderboard, challenges, shared trades, suggestions, chat ---------------- */
let me = null, names = {}, chatSub = null, chatSeen = +(localStorage.getItem("rw-chat-seen") || 0);
const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ago = (iso) => { const s = (Date.now() - Date.parse(iso)) / 1000; return s < 60 ? "now" : s < 3600 ? Math.floor(s / 60) + "m" : s < 86400 ? Math.floor(s / 3600) + "h" : Math.floor(s / 86400) + "d"; };
async function loadMe() {
  if (DEMO) { me = { user_id: "demo", name: "You", share_stats: true }; names = { demo: "You", b: "Ben", w: "Will" }; return; }
  const { data } = await sb.from("profiles").select("*"); (data || []).forEach((p) => { names[p.user_id] = p.name || "trader"; profs[p.user_id] = p; }); me = (data || []).find((p) => p.user_id === user.id); try { if (me && me.name) { localStorage.setItem("kz-name", String(me.name)); localStorage.setItem("kz-uid", user.id); } } catch (e) {}
  if (!me) { const nm = (user.email || "me").split("@")[0].replace(/[0-9_.]+$/, "") || "me"; const r = await sb.from("profiles").insert({ name: nm }).select().single(); me = r.data || { user_id: user.id, name: nm, share_stats: true }; names[user.id] = me.name; }
  else sb.from("profiles").update({ seen_at: new Date().toISOString() }).eq("user_id", user.id).then(() => {});
}
function ftab(k) {   // KING_FRIENDS2 (King, Nov 24): games = 1v1s / same-week / side by side; Shared trades lives in the chat; Suggestions opens from the top bar
  if (k === "sh") return chatTab("sh"); if (k === "sg") return frSug(true); if (k === "lb") { try { $("lb-list").scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {} return renderLB(); }
  if (!["lv", "dl", "ch"].includes(k)) k = "dl";
  document.querySelectorAll("#ftabs button").forEach((b) => b.classList.toggle("on", b.dataset.f === k)); ["lv", "dl", "ch"].forEach((x) => $("f-" + x).classList.toggle("hidden", x !== k)); ({ lv: renderLive, dl: renderDuel, ch: renderCh })[k](); }
// ---- live sessions (Realtime presence + invites), like a game lobby
let liveCh = null, live = {}, room = null, roomSub = null;
function myLive() { const dayP = dayRpl(); return { name: (me && me.name) || "me", room: room && room.id, sym, start: sess ? sess.start_ts : null, t: nowT() || null, pnl: Math.round(hist.reduce((a, t) => a + (+t.pnl || 0), 0)), day: Math.round(dayP), n: hist.length, playing: !!timer, done: !!(room && room.done), duel: duel && duel.id, dpnl: duel ? Math.round(duelStats().pnl) : null, at: Date.now() }; }
function initLive() {
  if (DEMO) { live = { b: [{ name: "Ben", sym: "NQ", t: Date.parse("2026-10-14T14:20:00Z") / 1000, pnl: 340, n: 2, playing: true }], w: [{ name: "Will", sym: "ES", t: Date.parse("2026-09-02T13:55:00Z") / 1000, pnl: -120, n: 1, playing: false }] }; return; }
  liveCh = sb.channel("live", { config: { presence: { key: user.id }, broadcast: { self: false } } });
  liveCh.on("presence", { event: "sync" }, () => { live = liveCh.presenceState(); delete live[user.id]; livePill(); if (!$("v-friends").classList.contains("hidden")) { renderStatus(); if (!$("f-lv").classList.contains("hidden")) renderLive(); } })
    .on("broadcast", { event: "invite" }, ({ payload: p }) => { if (p.to !== user.id) return; sfx("fill"); buzz(40);
      dlg(`<h3>${esc(p.fromName)} invited you</h3><p class="small">Replay <b>${esc(p.sym)}</b> from <b>${fmt(loc(p.start))} New York</b> together. You each trade at your own pace and compare at the end.</p>`, () => joinRoom({ id: p.room, host: p.from, sym: p.sym, start: p.start })); const ok = $("dl-ok"); if (ok) ok.textContent = "Join"; })
    .on("broadcast", { event: "duel" }, ({ payload: p }) => { if (p.to !== user.id) return; sfx("fill"); buzz(40); toast("⚔ " + p.fromName + " challenged you to a 1v1 (Friends → 1v1)"); if (!$("f-dl").classList.contains("hidden")) renderDuel(); })   // KING_DUEL
    .on("broadcast", { event: "duelDone" }, ({ payload: p }) => duelOnDone(p.id))
    .subscribe((st) => { if (st === "SUBSCRIBED") liveCh.track(myLive()); });
  setInterval(() => { if (liveCh) liveCh.track(myLive()); }, 15000);
}
function livePill() { if (duel) return duelPill(); if (!room) return $("livepill").classList.add("hidden"); const mates = Object.values(live).map((x) => x[0]).filter((x) => x.room === room.id), going = mates.filter((x) => !x.done);
  $("livepill").classList.remove("hidden"); $("livepill").innerHTML = `<i></i> ${mates.length ? going.length + " of " + mates.length + " still trading" : "waiting for friends"}`; }
async function renderLive() { const rows = Object.entries(live).map(([id, xs]) => ({ id, ...xs[0] })).filter((x) => x.at == null || Date.now() - x.at < 120000 || DEMO);
  $("lv-list").innerHTML = rows.map((x) => `<div class="card lvc"><div class="ah"><b><i class="ldot ${x.playing ? "on" : ""}"></i> ${nmFx(x.name, x.user_id)}</b><span class="muted tiny">${x.done ? "done for the day" : x.playing ? "playing" : x.t ? "paused" : "in the app"}</span></div>
    <div class="shrow">${x.t ? `${esc(x.sym)} · ${fmt(loc(x.t))} NY` : "no replay loaded"}</div>${x.t ? `<div class="small">${x.n} trade${x.n === 1 ? "" : "s"} · <b class="${x.pnl >= 0 ? "pos-up" : "pos-dn"}">${money(x.pnl)}</b>${x.room && room && x.room === room.id ? ' · <span class="pill up">in your session</span>' : ""}</div>` : ""}
    <div class="row" style="justify-content:flex-start"><button class="small" data-inv="${x.id}">Invite to my replay</button></div></div>`).join("") || '<div class="empty">Nobody else is in KAIROS right now.</div>';
  if (room) { const mates = rows.filter((x) => x.room === room.id); $("lv-room").classList.remove("hidden");
    $("lv-room").innerHTML = `<div class="ah"><b>Your live session · ${esc(room.sym)} from ${fmt(loc(room.start))} NY</b><span><button class="small ${room.done ? "ghost" : "primary"}" id="lv-done">${room.done ? "Back to trading" : "I'm done for the day"}</button> <button class="small ghost" id="lv-leave">Leave</button></span></div>
      <table class="bt"><tr><th>Trader</th><th>Status</th><th>Replay time</th><th>Trades</th><th>P&amp;L</th></tr>${[{ name: (me && me.name) || "me", ...myLive() }, ...mates].map((x) => `<tr><td>${nmFx(x.name, x.user_id)}</td><td>${x.done ? "done" : "trading"}</td><td>${x.t ? fmt(loc(x.t)).slice(5) : "—"}</td><td>${x.n}</td><td class="${x.pnl >= 0 ? "pos-up" : "pos-dn"}">${money(x.pnl)}</td></tr>`).join("")}</table>
      <div class="sub" style="margin:10px 0 4px">Shared notes</div><div class="fch-list roomnotes" id="rn-list"></div><div class="fch-in"><input id="rn-in" placeholder="What did you see? What would you do differently?"><button id="rn-send" class="primary small">Add</button></div>`;
    $("lv-done").onclick = () => { room.done = !room.done; if (liveCh) liveCh.track(myLive()); renderLive(); }; $("lv-leave").onclick = () => { room = null; if (roomSub) sb.removeChannel(roomSub), (roomSub = null); if (liveCh) liveCh.track(myLive()); livePill(); renderLive(); };
    $("rn-send").onclick = sendRoomNote; $("rn-in").onkeydown = (e) => { if (e.key === "Enter") sendRoomNote(); }; loadRoomNotes(); } else $("lv-room").classList.add("hidden"); }
async function loadRoomNotes() { if (!room || !$("rn-list")) return; let list = []; if (DEMO) list = mem.rn || []; else { const { data } = await sb.from("messages").select("*").eq("room", "room:" + room.id).order("created_at").limit(200); list = data || [];
    if (!roomSub) roomSub = sb.channel("rn:" + room.id).on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "room=eq.room:" + room.id }, () => loadRoomNotes()).subscribe(); }
  $("rn-list").innerHTML = list.map(chatRow).join("") || '<div class="tiny muted">No notes yet.</div>'; }
async function sendRoomNote() { const b = $("rn-in").value.trim(); if (!b || !room) return; $("rn-in").value = ""; if (DEMO) { (mem.rn = mem.rn || []).push({ id: Date.now(), user_id: "demo", body: b, created_at: new Date().toISOString() }); return loadRoomNotes(); } await sb.from("messages").insert({ room: "room:" + room.id, body: b }); loadRoomNotes(); }
async function invite(uid) { if (!nowT() || !sess) return toast("Load a replay first, then invite");
  if (!room) room = { id: (me ? me.user_id.slice(0, 8) : "me") + "-" + sess.start_ts, host: me && me.user_id, sym, start: sess.start_ts };
  if (liveCh) { liveCh.send({ type: "broadcast", event: "invite", payload: { to: uid, from: user.id, fromName: (me && me.name) || "a friend", room: room.id, sym: room.sym, start: room.start } }); liveCh.track(myLive()); }
  toast("Invite sent to " + ((live[uid] && live[uid][0].name) || "your friend")); livePill(); renderLive(); }
async function joinRoom(r) { if (pos.qty || orders.length) return toast("Close positions and cancel orders first"); room = r; $("sym").value = r.sym; $("start").value = fmt(loc(r.start) + 60).replace(" ", "T"); view("trade"); await loadReplay(); if (liveCh) liveCh.track(myLive()); livePill(); }
async function lbRows(t0, t1, sy) { if (DEMO) return [{ user_id: "demo", name: "You", trades: mem.trades.length, wins: mem.trades.filter((t) => t.pnl > 0).length, net: mem.trades.reduce((a, t) => a + t.pnl, 0), avg_r: 0.4, best: 406 }, { user_id: "b", name: "Ben", trades: 9, wins: 5, net: 820, avg_r: 0.6, best: 640 }];
  const { data, error } = await sb.rpc("leaderboard", { t0, t1, sym: sy || null }); if (error) toast(error.message); return data || []; }
function lbTable(rows) { if (!rows.length) return '<div class="empty">No trades in this range yet</div>'; const medal = ["🥇", "🥈", "🥉"];
  return `<table class="bt lb"><tr><th></th><th>Trader</th><th>Trades</th><th>Win</th><th>Avg R</th><th>Best trade</th><th>Net</th></tr>${rows.map((r, i) => `<tr class="${me && r.user_id === me.user_id ? "mine" : ""}"><td>${medal[i] || i + 1}</td><td>${nmFx(r.name, r.user_id)}</td><td>${r.trades}</td><td>${r.trades ? Math.round((100 * r.wins) / r.trades) : 0}%</td><td>${r.avg_r ?? "—"}</td><td>${money(+r.best || 0)}</td><td class="${+r.net >= 0 ? "pos-up" : "pos-dn"}">${money(+r.net)}</td></tr>`).join("")}</table>`; }
async function renderLB() { const D = +$("lb-range").value, now = Math.floor(Date.now() / 1000); let t0 = 0, t1 = 9999999999;
  if (D) { const all = await db.allTrades(); const end = all.length ? Math.max(...all.map((t) => t.t_entry)) : now; t0 = end - D * 86400; }
  $("lb-share").checked = !me || me.share_stats !== false; const rows = await lbRows(t0, t1, $("lb-sym").value); frLB = rows; $("lb-list").innerHTML = lbTable(rows); }
/* ---------------- KING_DUEL (Nov 22): competitive 1v1 ----------------
   Live (above) = trade the same day together, no winner. 1v1 = a real match: you challenge a friend, you both get the same
   hidden day and session with the same rules, each trades at their own pace, and when the session's replay clock runs out
   (or you press Finish) your P&L locks in. Higher P&L wins; ties go to the higher total R. Head-to-head record per friend. */
let duel = null;   // the match you're playing right now: the duels row + { me: "a"|"b", h0, fin }
const DUEL_SESS = { ny: ["NY morning", "09:00", "11:30"], nyfull: ["NY full day", "09:00", "16:00"] };
function duelMe() { return (user && user.id) || "demo"; }
function duelPickDay() { const a = Date.UTC(2021, 1, 1), z = Date.UTC(2026, 9, 30); let d; for (let i = 0; i < 80; i++) { d = new Date(a + Math.random() * (z - a)); const wd = d.getUTCDay(); if (wd >= 1 && wd <= 5 && !(d.getUTCMonth() === 11 && d.getUTCDate() >= 24) && !(d.getUTCMonth() === 0 && d.getUTCDate() <= 2)) break; } return d.toISOString().slice(0, 10); }
function duelOpp(d) { const mine = d.a === duelMe(); return { id: mine ? d.b : d.a, name: (mine ? d.b_name : d.a_name) || names[mine ? d.b : d.a] || "friend", side: mine ? "a" : "b", os: mine ? "b" : "a" }; }
function duelStats() { const tr = duel ? hist.slice(duel.h0 || 0) : []; let op = 0; try { op = duel && !duel.fin ? openPnlAll() || 0 : 0; } catch (e) {} return { pnl: tr.reduce((a, t) => a + (+t.pnl || 0), 0) + op, n: tr.length, r: tr.reduce((a, t) => a + (+t.r || 0), 0) }; }
function duelWinner(d) { if (d.a_pnl == null || d.b_pnl == null) return null; if (+d.a_pnl !== +d.b_pnl) return +d.a_pnl > +d.b_pnl ? d.a : d.b; if ((+d.a_r || 0) !== (+d.b_r || 0)) return (+d.a_r || 0) > (+d.b_r || 0) ? d.a : d.b; return "tie"; }
async function duelRows() {
  if (DEMO) { if (!mem.duels) { const t = Date.now(); mem.duels = [
      { id: "d1", a: "b", b: "demo", a_name: "Ben", b_name: "You", sym: "NQ", day: "2024-03-12", sess: "ny", status: "pending", created_at: new Date(t - 6e5).toISOString() },
      { id: "d2", a: "demo", b: "b", a_name: "You", b_name: "Ben", sym: "NQ", day: "2023-06-07", sess: "ny", status: "done", a_pnl: 540, b_pnl: 210, a_n: 3, b_n: 2, a_r: 2.1, b_r: 0.8, a_done: true, b_done: true, winner: "demo", created_at: new Date(t - 864e5).toISOString() },
      { id: "d3", a: "w", b: "demo", a_name: "Will", b_name: "You", sym: "ES", day: "2022-11-03", sess: "ny", status: "done", a_pnl: 300, b_pnl: -150, a_n: 2, b_n: 3, a_r: 1.5, b_r: -1, a_done: true, b_done: true, winner: "w", created_at: new Date(t - 2 * 864e5).toISOString() }]; }
    return mem.duels; }
  const { data } = await sb.from("duels").select("*").order("created_at", { ascending: false }).limit(80); return data || []; }
async function duelSave(id, ch) { if (DEMO) { const d = (mem.duels || []).find((x) => x.id === id); if (d) Object.assign(d, ch); return d; } const { data, error } = await sb.from("duels").update(ch).eq("id", id).select().single(); if (error) throw error; return data; }
function duelRecord(rows, oid) { let w = 0, l = 0, t = 0; rows.filter((d) => d.status === "done" && (d.a === oid || d.b === oid)).forEach((d) => { const x = d.winner || duelWinner(d); if (x === "tie") t++; else if (x === duelMe()) w++; else if (x) l++; }); return { w, l, t }; }
async function renderDuel() {
  const rows = await duelRows(), me0 = duelMe(), box = $("dl-list"); if (!box) return;
  const inc = rows.filter((d) => d.status === "pending" && d.b === me0), out = rows.filter((d) => d.status === "pending" && d.a === me0), act = rows.filter((d) => d.status === "active" && !d[duelOpp(d).side + "_done"]),
    wait = rows.filter((d) => d.status === "active" && d[duelOpp(d).side + "_done"]), done = rows.filter((d) => d.status === "done").slice(0, 12);
  const opps = [...new Set(rows.filter((d) => d.status === "done").map((d) => duelOpp(d).id))];
  const sl = (d) => `${esc(d.sym)} · ${DUEL_SESS[d.sess] ? DUEL_SESS[d.sess][0] : esc(d.sess)} · mystery day`;
  const card = (d, btns, note) => `<div class="card dlrow"><div class="ah"><b>vs ${nmFx(duelOpp(d).name, duelOpp(d).id)}</b><span class="muted small">${ago(d.created_at)}</span></div><div class="small muted">${sl(d)}${note ? " · " + note : ""}</div><div class="row" style="margin-top:8px">${btns}</div></div>`;
  box.innerHTML = `
    ${inc.length ? `<div class="sub">Challenges for you</div>${inc.map((d) => card(d, `<button class="primary small" data-dacc="${d.id}">Accept and play</button><button class="ghost small" data-ddec="${d.id}">Decline</button>`)).join("")}` : ""}
    ${act.length ? `<div class="sub">Your turn</div>${act.map((d) => card(d, `<button class="primary small" data-dplay="${d.id}">${duel && duel.id === d.id ? "Back to the match" : "Play"}</button>`, d[duelOpp(d).os + "_done"] ? `${esc(duelOpp(d).name)} is done, waiting on you` : "")).join("")}` : ""}
    ${out.length || wait.length ? `<div class="sub">Waiting on them</div>${out.map((d) => card(d, `<button class="ghost small" data-dcan="${d.id}">Cancel</button>`, "sent")).join("")}${wait.map((d) => card(d, "", `you're done (${money(+d[duelOpp(d).side + "_pnl"] || 0)}), they're still trading`)).join("")}` : ""}
    <div class="sub">Head-to-head</div>${opps.length ? `<div class="dlrec">${opps.map((o) => { const r = duelRecord(rows, o), d0 = rows.find((d) => duelOpp(d).id === o); return `<div class="card"><b>${nmFx(duelOpp(d0).name, o)}</b><div class="dlscore">${r.w}<i>–</i>${r.l}${r.t ? `<i>–</i>${r.t}` : ""}</div><div class="small muted">${r.w > r.l ? "You lead" : r.w < r.l ? "They lead" : "Even"}</div><button class="ghost small" data-dnew="${o}">Rematch</button></div>`; }).join("")}</div>` : `<div class="empty">No finished 1v1s yet. Press New 1v1 to challenge someone.</div>`}
    ${done.length ? `<div class="sub">Results</div><table class="bt"><tr><th>Opponent</th><th>Day</th><th>You</th><th>Them</th><th>Result</th></tr>${done.map((d) => { const o = duelOpp(d), w = d.winner || duelWinner(d), my = +d[o.side + "_pnl"] || 0, th = +d[o.os + "_pnl"] || 0;
      return `<tr><td>${nmFx(o.name, o.id)}</td><td>${esc(d.sym)} · ${esc(d.day)}</td><td class="${my >= 0 ? "pos-up" : "pos-dn"}">${money(my)}</td><td class="${th >= 0 ? "pos-up" : "pos-dn"}">${money(th)}</td><td><b>${w === "tie" ? "Tie" : w === me0 ? "Won" : "Lost"}</b></td></tr>`; }).join("")}</table>` : ""}`;
}
async function duelNew(oid) {
  const ids = Object.keys(names).filter((k) => k !== duelMe()); if (!ids.length) return toast("No friends to challenge yet");
  wideDlg(`<h3>New 1v1</h3><p class="small muted">You both get the same hidden day and session, same rules. Trade at your own pace; when the session's replay clock ends (or you press Finish) your P&amp;L locks in. Higher P&amp;L wins. The day is revealed at the end.</p>
    <label>Opponent<select id="dn-opp">${ids.map((k) => `<option value="${k}" ${k === oid ? "selected" : ""}>${esc(names[k])}</option>`).join("")}</select></label>
    <label>Symbol<select id="dn-sym"><option>NQ</option><option>ES</option></select></label>
    <label>Session<select id="dn-sess">${Object.entries(DUEL_SESS).map(([k, v]) => `<option value="${k}">${v[0]} (${v[1]}–${v[2]} NY)</option>`).join("")}</select></label>`,
    [{ t: "Cancel" }, { t: "Send challenge", primary: true, f: async () => {
      const b = $("dn-opp").value, sym0 = $("dn-sym").value, sk = $("dn-sess").value, day = duelPickDay(), S = DUEL_SESS[sk];
      const row = { a: duelMe(), b, a_name: (me && me.name) || "me", b_name: names[b] || "friend", sym: sym0, day, sess: sk, start_ts: nyToUtc(day + "T" + S[1]), end_ts: nyToUtc(day + "T" + S[2]), status: "pending" };
      let d; if (DEMO) { d = { id: "d" + Date.now(), created_at: new Date().toISOString(), ...row }; mem.duels.unshift(d); setTimeout(() => { d.status = "active"; toast("Ben accepted your 1v1 (demo)"); try { renderDuel(); } catch (e) {} }, 1500); }
      else { const r = await sb.from("duels").insert(row).select().single(); if (r.error) return toast("Couldn't send: " + r.error.message); d = r.data; if (liveCh) liveCh.send({ type: "broadcast", event: "duel", payload: { to: b, id: d.id, fromName: row.a_name } }); }
      toast("Challenge sent to " + row.b_name); renderDuel(); } }]);
}
async function duelStart(d) {
  if (duel && duel.id !== d.id && !duel.fin) return toast("Finish your other 1v1 first");
  if (pos.qty || orders.length) return toast("Close positions and cancel orders first");
  const S = DUEL_SESS[d.sess] || DUEL_SESS.ny; if (!d.start_ts) { d.start_ts = nyToUtc(d.day + "T" + S[1]); d.end_ts = nyToUtc(d.day + "T" + S[2]); }
  room = null; $("sym").value = d.sym; $("start").value = d.day + "T" + S[1]; view("trade"); blind = { day: d.day, duel: true }; await loadReplay(); blindUI();
  duel = Object.assign({}, d, { me: duelOpp(d).side, h0: hist.length, fin: false }); if (liveCh) liveCh.track(myLive()); duelPill();
  toast(`⚔ 1v1 vs ${duelOpp(d).name}: ${S[0]}, mystery day. Ends at ${S[2]} NY replay time.`); }
function duelPill() { const P = $("livepill"); if (!duel) return livePill(); const o = duelOpp(duel), st = duelStats(), left = Math.max(0, Math.ceil((duel.end_ts - (nowT() || duel.start_ts)) / 60));
  let them = Object.values(live).map((x) => x[0]).find((x) => x.duel === duel.id); if (duel.res && duel.res[o.os + "_done"]) them = { dpnl: +duel.res[o.os + "_pnl"] || 0 }; P.classList.remove("hidden");
  P.innerHTML = `<i></i> 1v1 · You <b class="${st.pnl >= 0 ? "pos-up" : "pos-dn"}">${money(st.pnl)}</b> · ${esc(o.name)} ${them && them.dpnl != null ? `<b class="${them.dpnl >= 0 ? "pos-up" : "pos-dn"}">${money(them.dpnl)}</b>` : "…"} · ${duel.fin ? "done" : left + "m left"}`; }
function duelTick() { if (!duel || duel.fin) return; if (nowT() && nowT() >= duel.end_ts) return duelFinish(true); duelPill(); }
async function duelFinish(auto) {
  if (!duel || duel.fin) return; duel.fin = true; try { flatten(); } catch (e) {} lock = { why: "1v1 finished", until: Infinity }; try { pause(); } catch (e) {}
  const st = duelStats(), s = duel.me, ch = { [s + "_pnl"]: Math.round(st.pnl * 100) / 100, [s + "_n"]: st.n, [s + "_r"]: Math.round(st.r * 100) / 100, [s + "_done"]: true };
  let d = null; try { d = await duelSave(duel.id, ch); } catch (e) { toast("1v1 result not saved: " + e.message); }
  if (DEMO && d && !d[(s === "a" ? "b" : "a") + "_done"]) { const o = s === "a" ? "b" : "a"; Object.assign(d, { [o + "_pnl"]: Math.round((Math.random() - 0.4) * 600), [o + "_n"]: 2, [o + "_r"]: 0.5, [o + "_done"]: true }); }
  if (d && d.a_done && d.b_done && d.status !== "done") { const w = duelWinner(d); try { d = await duelSave(d.id, { status: "done", winner: w === "tie" ? null : w, done_at: new Date().toISOString() }) || d; } catch (e) {} }
  if (liveCh && !DEMO) liveCh.send({ type: "broadcast", event: "duelDone", payload: { id: duel.id } });
  if (d) duel.res = d; try { refresh(); } catch (e) {} duelPill(); duelResult(d || Object.assign({}, duel, ch), auto); }
function duelResult(d, auto) { const o = duelOpp(d), my = +d[o.side + "_pnl"] || 0, both = d.a_done && d.b_done, w = both ? (d.winner || duelWinner(d)) : null, S = DUEL_SESS[d.sess] || DUEL_SESS.ny;
  const head = !both ? "Locked in" : w === "tie" || !w && both ? "It's a tie" : w === duelMe() ? "You won 🏆" : `${esc(o.name)} won`;
  dlg(`<h3>${head}</h3><p>${auto ? "The session ended. " : ""}You: <b class="${my >= 0 ? "pos-up" : "pos-dn"}">${money(my)}</b> (${d[o.side + "_n"] || 0} trade${d[o.side + "_n"] === 1 ? "" : "s"})${both ? ` · ${esc(o.name)}: <b class="${(+d[o.os + "_pnl"] || 0) >= 0 ? "pos-up" : "pos-dn"}">${money(+d[o.os + "_pnl"] || 0)}</b> (${d[o.os + "_n"] || 0} trade${d[o.os + "_n"] === 1 ? "" : "s"})` : `<br><span class="muted small">${esc(o.name)} is still trading. You'll see the result when they finish (Friends → 1v1).</span>`}</p>
    <p class="small muted">The day was ${new Date(d.day + "T12:00:00Z").toUTCString().slice(0, 16)}, ${S[0]} (${esc(d.sym)}).</p>`, () => { view("friends"); ftab("dl"); }); const ok = $("dl-ok"); if (ok) ok.textContent = "See 1v1s"; }
async function duelOnDone(id) { const rows = await duelRows(), d = rows.find((x) => x.id === id); if (!d) return; if (d.a_done && d.b_done && d.status !== "done") { const w = duelWinner(d); try { await duelSave(d.id, { status: "done", winner: w === "tie" ? null : w, done_at: new Date().toISOString() }); } catch (e) {} d.status = "done"; d.winner = w === "tie" ? null : w; }
  if (d.status === "done" && (d.a === duelMe() || d.b === duelMe()) && d[duelOpp(d).side + "_done"]) duelResult(d); if (!$("f-dl").classList.contains("hidden")) renderDuel(); }
async function renderCh() { let list = [];
  if (DEMO) list = mem.ch || []; else { const { data } = await sb.from("challenges").select("*").order("created_at", { ascending: false }).limit(30); list = data || []; }
  const cards = await Promise.all(list.map(async (c) => { const rows = await lbRows(c.start_ts, c.end_ts, c.symbol); const mine = me && rows.some((r) => r.user_id === me.user_id);
    return `<div class="card chc"><div class="ah"><b>${esc(c.title)}</b><span class="muted tiny">${who(c.user_id, "")} · ${ago(c.created_at)}</span></div><div class="muted small">${c.symbol} · ${fmt(loc(c.start_ts)).slice(0, 10)} → ${fmt(loc(c.end_ts)).slice(0, 10)} (New York)</div>
      <div class="row" style="justify-content:flex-start"><button class="small primary" data-take="${c.id}">${mine ? "Replay it again" : "Take this week"}</button>${me && c.user_id === me.user_id ? `<button class="small ghost" data-delch="${c.id}">Delete</button>` : ""}</div>
      ${mine ? lbTable(rows) : `<div class="tiny muted">${rows.length} friend${rows.length === 1 ? "" : "s"} done. Results unlock after you trade it, so nobody gets spoiled.</div>`}</div>`; }));
  $("ch-list").innerHTML = cards.join("") || '<div class="empty">No challenges yet. Load a week, then hit the button above.</div>'; $("ch-list").dataset.ids = JSON.stringify(list); }
async function newChallenge() { if (!nowT()) return toast("Load a replay first, then challenge from the week you're on");
  const lt = loc(nowT()), wd = new Date(lt * 1000).getUTCDay(), monLt = Math.floor(lt / 86400) * 86400 - ((wd + 6) % 7) * 86400, start = monLt - 6 * 3600 - (loc(nowT()) - nowT()), end = start + 5 * 86400;
  const title = await ask("Name the challenge", sym + " week of " + fmt(monLt).slice(0, 10)); if (!title) return; const row = { title, symbol: sym, start_ts: start, end_ts: end };
  if (DEMO) (mem.ch = mem.ch || []).unshift({ id: "c" + Date.now(), user_id: "demo", created_at: new Date().toISOString(), ...row }); else { const { error } = await sb.from("challenges").insert(row); if (error) return toast(error.message); }
  view("friends"); ftab("ch"); toast("Challenge posted"); }
async function takeChallenge(c) { if (pos.qty || orders.length) return toast("Close positions and cancel orders first"); $("sym").value = c.symbol; $("start").value = fmt(loc(c.start_ts) + 60).replace(" ", "T"); view("trade"); await loadReplay(); }
/* share card: a KAIROS-branded image of a trade (P&L, R, side, times, the chart), to download or copy into a chat */
async function shareCard(t, withChart) {   // KING_CARD2 (Nov 22, King): the share card uses the new K mark + wordmark and the theme you're in
  const W = 1200, H = 630, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  const cs = getComputedStyle(document.body), V = (k, d) => { const v = (cs.getPropertyValue(k) || "").trim(); return v ? cssCol(v) : d; };
  const bgc = V("--bg", "#121110"), pan = V("--panel", "#1a1917"), txt = V("--txt", "#ece8e0"), mut = V("--mut", "#a7a196"), ink = V("--ink", "#ece8e0"), inkt = V("--inktxt", "#121110"), upc = V("--up", "#5bb48f"), dnc = V("--dn", "#d36a70"), line = V("--line", "rgba(255,255,255,.08)");
  const serif = (cs.getPropertyValue("--serif") || "Newsreader, Georgia, serif").trim(), mark = (cs.getPropertyValue("--mark") || '"Bodoni Moda", Georgia, serif').trim();
  try { await Promise.all([document.fonts.load(`500 40px ${mark}`), document.fonts.load(`500 100px ${serif}`)]); } catch (e) {}
  g.fillStyle = bgc; g.fillRect(0, 0, W, H); const sh = g.createRadialGradient(W * 0.8, H * 0.2, 10, W * 0.8, H * 0.2, 640); sh.addColorStop(0, pan); sh.addColorStop(1, bgc); g.fillStyle = sh; g.fillRect(0, 0, W, H);
  g.strokeStyle = line; g.lineWidth = 2; g.beginPath(); g.roundRect(24, 24, W - 48, H - 48, 26); g.stroke();
  g.fillStyle = ink; g.beginPath(); g.roundRect(60, 56, 60, 60, 15); g.fill(); g.fillStyle = inkt; g.font = `600 38px ${mark}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("K", 90, 88);
  g.textAlign = "left"; g.fillStyle = ink; g.font = `500 30px ${mark}`; try { g.letterSpacing = "10px"; } catch (e) {} g.fillText("KAIROS", 138, 88); try { g.letterSpacing = "0px"; } catch (e) {} g.textBaseline = "alphabetic";
  if (withChart && panes[active]) { try { const sc = kShot(panes[active]), cw = 540, ch = Math.min((sc.height / sc.width) * cw, 420); g.save(); g.beginPath(); g.roundRect(W - cw - 60, 140, cw, ch, 18); g.clip(); g.drawImage(sc, W - cw - 60, 140, cw, (sc.height / sc.width) * cw); g.restore(); g.strokeStyle = line; g.beginPath(); g.roundRect(W - cw - 60, 140, cw, ch, 18); g.stroke(); } catch (e) {} }
  const up = +t.pnl >= 0, side = t.dir > 0 || t.dir === "long" ? "LONG" : "SHORT";
  g.font = `600 20px Geist, Inter, sans-serif`; g.fillStyle = mut; try { g.letterSpacing = "3px"; } catch (e) {} g.fillText(`${side} · ${t.symbol} · ${t.qty} LOT${t.qty > 1 ? "S" : ""}`, 62, 206); try { g.letterSpacing = "0px"; } catch (e) {}
  g.font = `500 108px ${serif}`; g.fillStyle = up ? upc : dnc; g.fillText((up ? "+" : "−") + money(Math.abs(+t.pnl)).replace("-", ""), 56, 318);
  g.font = `500 40px ${serif}`; g.fillStyle = txt; if (t.r != null) g.fillText(`${t.r > 0 ? "+" : ""}${t.r}R`, 62, 380);
  const gr = (t.tags || []).find((x) => /^grade:/.test(x)); if (gr) { const G = gr.slice(6); g.fillStyle = ink; g.beginPath(); g.roundRect(t.r != null ? 200 : 62, 350, 64, 40, 10); g.fill(); g.fillStyle = inkt; g.font = `600 22px Geist, Inter, sans-serif`; g.textAlign = "center"; g.fillText(G, (t.r != null ? 200 : 62) + 32, 378); g.textAlign = "left"; }
  g.font = `400 21px Geist, Inter, sans-serif`; g.fillStyle = mut; g.fillText(`Entry ${px2(t.entry)}  →  Exit ${px2(t.exit)}`, 62, 440);
  g.fillText(blind && !blind.revealed ? "Mystery day" : `${fmt(loc(t.t_entry))} NY`, 62, 474);
  g.font = `500 15px Geist, Inter, sans-serif`; g.fillStyle = mut; g.globalAlpha = 0.75; g.fillText("Replayed bar by bar on KAIROS · not live trading", 62, H - 52); g.globalAlpha = 1;
  const blob = await new Promise((ok) => c.toBlob(ok, "image/png")); if (!blob) return toast("Couldn't make the card");
  const url = URL.createObjectURL(blob); let copied = false; try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); copied = true; } catch (e) {}
  dlg(`<h3>Share card</h3><img src="${url}" style="width:100%;border-radius:14px;border:1px solid var(--line)"><div class="tiny muted" style="margin-top:6px">${copied ? "Copied to your clipboard: paste it into Discord or a text." : "Save it, then drop it into Discord or a text."}</div>`, () => { const a = document.createElement("a"); a.href = url; a.download = `kairos-${t.symbol}-${(t.pnl >= 0 ? "win" : "loss")}.png`; a.click(); });
  setTimeout(() => { const ok = $("dl-ok"); if (ok) ok.textContent = "Download"; }, 0); window.__lastCard = c; }
async function shareTrade(t) { const note = await ask("Add a note for your friends (optional)", t.notes || ""); if (note === null) return;
  const snap = { symbol: t.symbol, dir: t.dir, qty: t.qty, entry: t.entry, stop: t.stop, target: t.target, exit: t.exit, r: t.r, pnl: t.pnl, outcome: t.outcome, t_entry: t.t_entry, t_exit: t.t_exit, tags: t.tags || [], shot: t.shots && t.shots[0] };
  if (DEMO) (mem.sh = mem.sh || []).unshift({ id: "s" + Date.now(), user_id: "demo", trade_id: t.id, snap, note, created_at: new Date().toISOString() }); else { const { error } = await sb.from("shared_trades").insert({ trade_id: t.id, snap, note }); if (error) return toast(error.message); }
  toast("Shared with the group"); }
async function renderSh() { let list = [], rt = [];
  if (DEMO) { list = mem.sh || []; rt = mem.rt || []; } else { const a = await sb.from("shared_trades").select("*").order("created_at", { ascending: false }).limit(40); list = a.data || []; const b = list.length ? await sb.from("ratings").select("*").in("share_id", list.map((x) => x.id)) : { data: [] }; rt = b.data || []; }
  $("sh-list").innerHTML = list.map((x) => { const t = x.snap, rs = rt.filter((r) => r.share_id === x.id), avg = rs.length ? rs.reduce((a, r) => a + r.stars, 0) / rs.length : 0, mine = rs.find((r) => me && r.user_id === me.user_id);
    return `<div class="card shc" data-id="${x.id}"><div class="ah"><b>${who(x.user_id, "trader")}</b><span class="muted tiny">${ago(x.created_at)}</span></div>
      <div class="shrow"><span class="${t.dir > 0 ? "pos-up" : "pos-dn"}">${t.dir > 0 ? "Long" : "Short"} ${t.qty} ${t.symbol}</span> @ ${px2(t.entry)} → ${px2(t.exit)} · <b class="${t.pnl >= 0 ? "pos-up" : "pos-dn"}">${money(+t.pnl)}</b>${t.r != null ? " · " + t.r + "R" : ""} · <span class="muted">${fmt(loc(t.t_entry))} NY</span></div>
      ${t.tags && t.tags.length ? `<div class="tags">${t.tags.map((g) => `<span class="pill">${esc(g)}</span>`).join("")}</div>` : ""}${x.note ? `<p class="small">"${esc(x.note)}"</p>` : ""}
      <div class="row" style="justify-content:flex-start;align-items:center"><span class="stars" data-share="${x.id}">${[1, 2, 3, 4, 5].map((n) => `<button class="star ${mine && n <= mine.stars ? "on" : ""}" data-n="${n}">★</button>`).join("")}</span><span class="muted small">${rs.length ? avg.toFixed(1) + " from " + rs.length : "not rated yet"}</span><button class="small ghost" data-replay="${x.id}">Replay this setup</button></div>
      ${rs.filter((r) => r.note).map((r) => `<div class="small rnote"><b>${who(r.user_id, "")}</b>: ${esc(r.note)}</div>`).join("")}</div>`; }).join("") || '<div class="empty">Nothing shared yet</div>';
  $("sh-list").dataset.list = JSON.stringify(list.map((x) => ({ id: x.id, snap: x.snap }))); }
async function rateShare(id, n) { const note = await ask("Leave a note with your " + n + "★ (optional)", "") ?? ""; const row = { share_id: id, stars: n, note };
  if (DEMO) { mem.rt = (mem.rt || []).filter((r) => !(r.share_id === id && r.user_id === "demo")); mem.rt.push({ ...row, user_id: "demo" }); } else { const { error } = await sb.from("ratings").upsert(row, { onConflict: "share_id,user_id" }); if (error) return toast(error.message); }
  renderSh(); }
async function renderSg() { let list = []; if (DEMO) list = mem.sg || []; else { const { data } = await sb.from("suggestions").select("*").limit(200); list = data || []; }
  list.sort((a, b) => (b.votes || []).length - (a.votes || []).length || Date.parse(b.created_at) - Date.parse(a.created_at)); const uid = me && me.user_id;
  const ST = { new: "📨 sent to Claude", planning: "🧠 Claude planning", waiting: "⏳ waiting on King", approved: "✅ approved", building: "🔨 building", done: "🚀 shipped", no: "✖ not doing", planned: "📋 planned" };
  $("sg-list").innerHTML = list.map((x) => `<div class="card sgc"><button class="vote ${(x.votes || []).includes(uid) ? "on" : ""}" data-vote="${x.id}">▲ ${(x.votes || []).length}</button><div class="sgb"><div>${x.kind === "fix" ? "🔧 " : "💡 "}${esc(x.body)}</div>${x.plan ? `<details class="tiny"><summary>Claude's plan</summary><div class="muted">${esc(x.plan)}</div></details>` : ""}${x.result ? `<div class="tiny up">${esc(x.result)}</div>` : ""}<div class="tiny muted">${who(x.user_id, "")} · ${ago(x.created_at)} · <span class="pill ${x.status === "done" ? "up" : ""}">${ST[x.status] || x.status}</span></div></div>
    ${isAdmin ? `<select data-st="${x.id}">${Object.keys(ST).map((s) => `<option value="${s}" ${s === x.status ? "selected" : ""}>${ST[s]}</option>`).join("")}</select>` : ""}</div>`).join("") || '<div class="empty">Nothing yet. Spot a bug or want something? Send it.</div>'; }
async function addSg() { const b = $("sg-text").value.trim(); if (b.length < 3) return; const kind = $("sg-kind").value; if (DEMO) (mem.sg = mem.sg || []).push({ id: "g" + Date.now(), user_id: "demo", body: b, kind, status: "new", votes: [], created_at: new Date().toISOString() }); else { const { error } = await sb.from("suggestions").insert({ body: b, kind }); if (error) return toast(error.message); } $("sg-text").value = ""; renderSg(); }
function chatRow(m) { const mine = me && m.user_id === me.user_id, uid = m.user_id;   // KING_FRIENDS2: avatar merged with the bubble; avatar + name open the person menu (click or right-click)
  return `<div class="cm ${mine ? "mine" : ""}" data-uid="${esc(uid || "")}">${avatarHtml(uid, 30, "cav")}<div class="cbx"><div class="cmh"><span class="cn" data-pm="${esc(uid || "")}">${who(uid, "trader")}</span><span class="ct" title="${esc(kChatTimeFull(m.created_at))}">${kChatTime(m.created_at)}</span></div>${m.body ? `<span class="cb">${esc(m.body)}</span>` : ""}${attHtml(m.att)}</div></div>`; }
async function initChat() { let list = [];
  if (window.kDM && kDM.to && kDM.isLocal(kDM.to)) list = kDM.localList(kDM.to);   // KING_DMSIDE: practice chats with placeholder friends stay on this device
  else if (DEMO) list = mem.msgs || (mem.msgs = [{ id: 1, user_id: "b", body: "who's backtesting tonight", created_at: new Date(Date.now() - 6e5).toISOString() }]);
  else { const to = window.kDM && kDM.to, myid = me && me.user_id;   // KING_DM (King, Nov 28): pick Everyone or one friend above the chat
    let q = sb.from("messages").select("id,cid,user_id,body,att,created_at").order("created_at", { ascending: false }).limit(150);
    q = to ? q.eq("room", "dm").or(`and(user_id.eq.${myid},to_user.eq.${to}),and(user_id.eq.${to},to_user.eq.${myid})`) : q.eq("room", "lobby");
    const { data, error } = await q; if (error && to) toast("Direct messages aren't switched on yet"); list = (data || []).reverse();
    /* live chat rides Realtime broadcast: instant, no database round trip, nothing to clog */
    if (!chatSub) { chatSub = sb.channel("lobby-bc", { config: { broadcast: { self: false } } }).on("broadcast", { event: "msg" }, ({ payload }) => { if (window.kDM && kDM.to) { kDM.unread("all"); return; } addChat(payload); }).subscribe(); }
    if (!window.__dmSub && myid) window.__dmSub = sb.channel("dm-" + myid).on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "to_user=eq." + myid }, ({ new: m }) => { if (window.kDM && kDM.to === m.user_id) addChat(m); else if (window.kDM) kDM.unread(m.user_id); }).subscribe(); }
  try { window.kDM && kDM.bar(); } catch (e) {}
  const box = $("chat"), f = document.createDocumentFragment(); box.innerHTML = "";
  list.forEach((m) => { const d = document.createElement("div"); d.innerHTML = chatRow(m); d.firstChild.dataset.mid = m.cid || m.id; f.appendChild(d.firstChild); });
  box.appendChild(f); fillAtt(box); box.scrollTop = 1e9; const lastT = list.length ? Date.parse(list[list.length - 1].created_at) : 0; $("chatdot").classList.toggle("hidden", !(lastT > chatSeen && list[list.length - 1].user_id !== (me && me.user_id))); }
let chatQ = [], chatT = 0;
function flushChat() { chatT = 0; const box = $("chat"), f = document.createDocumentFragment(); let other = false;
  chatQ.splice(0).forEach((m) => { const k = m.cid || m.id; if (box.querySelector(`[data-mid="${k}"]`)) return; const d = document.createElement("div"); d.innerHTML = chatRow(m); d.firstChild.dataset.mid = k; f.appendChild(d.firstChild); if (!me || m.user_id !== me.user_id) other = true; });
  const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80; box.appendChild(f); fillAtt(box); while (box.children.length > 400) box.firstChild.remove(); if (stick) box.scrollTop = 1e9;
  if (other) { const vis = !$("v-friends").classList.contains("hidden") || (prefs.side && !$("md-friends").classList.contains("hidden") && !$("v-trade").classList.contains("hidden")); if (!vis) { $("chatdot").classList.remove("hidden"); $("frdot").classList.remove("hidden"); } sfx("click"); } }
function addChat(m) { chatQ.push(m); if (!chatT) chatT = requestAnimationFrame(flushChat); }
/* ---------------- KING_FRIENDS2 (King, Nov 24): the Friends page as a status page ----------------
   Leaderboard on top, "Who's on" (online / replaying / last seen), an Invite button top-right, and a person menu (click a friend, click
   an avatar or name in chat, or right-click a name) with 1v1, invite to my session, their recent weeks and their leaderboard spot.
   Chat: avatars merged with the bubbles, + for pictures/files, a mic for voice clips (Supabase Storage bucket "chat", private, signed URLs). */
let frLB = [], chatPending = [], micRec = null;
const hue = (s) => { let h = 0; for (const c of String(s || "?")) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
function avatarHtml(uid, size, cls) { const P = profs[uid] || (me && uid === me.user_id ? me : {}) || {}, nm = names[uid] || P.name || (uid === "demo" ? "You" : "?"), h = hue(nm + (P.username || ""));
  return `<span role="button" tabindex="0" class="av ${cls || ""} avf-${esc(P.frame || "none")}" data-pm="${esc(uid || "")}" style="--s:${size}px;--h:${h}" title="${esc(nm)}" aria-label="${esc(nm)}"><span>${esc((nm[0] || "?").toUpperCase())}</span></span>`; }
function friendIds() { const ids = new Set(Object.keys(names)); Object.keys(live).forEach((k) => ids.add(k)); ids.delete(DEMO ? "demo" : me && me.user_id); return [...ids]; }
function liveOf(uid) { const x = live[uid]; return x && x[0] && (x[0].at == null || Date.now() - x[0].at < 120000 || DEMO) ? x[0] : null; }
function statusOf(uid) { const x = liveOf(uid), P = profs[uid] || {};
  if (x && duel && x.duel) return ["duel", "In a 1v1"];
  if (x && x.t) return [x.playing ? "play" : "on", `${x.playing ? "Replaying" : "Paused on"} ${esc(x.sym || "")} · ${fmt(loc(x.t)).slice(0, 10)}`];
  if (x) return ["on", "Online"];
  return ["off", P.seen_at ? "Last seen " + ago(P.seen_at) : "Offline"]; }
function renderStatus() { const box = $("fr-status"); if (!box) return; const ids = friendIds(), order = { play: 0, duel: 0, on: 1, off: 2 };
  const rows = ids.map((id) => ({ id, st: statusOf(id) })).sort((a, b) => order[a.st[0]] - order[b.st[0]] || String(names[a.id] || "").localeCompare(names[b.id] || ""));
  const on = rows.filter((r) => r.st[0] !== "off").length; $("fr-oncount").textContent = rows.length ? `${on} of ${rows.length} online` : "";
  box.innerHTML = rows.map(({ id, st }) => { const x = liveOf(id); return `<button class="frp st-${st[0]}" data-pm="${esc(id)}">${avatarHtml(id, 40, "frav")}<i class="frdot"></i><span class="frpt"><b>${who(id, "friend")}</b><span class="tiny muted">${st[1]}</span></span>${x && x.t ? `<span class="frpnl ${x.pnl >= 0 ? "pos-up" : "pos-dn"}">${money(x.pnl)}</span>` : ""}</button>`; }).join("") ||
    '<div class="empty">No friends here yet. Use Invite to bring the crew in.</div>'; }
function popAt(html, x, y, cls) { document.querySelectorAll(".frpop").forEach((e) => e.remove()); const el = document.createElement("div"); el.className = "frpop pop " + (cls || ""); el.innerHTML = html; document.body.appendChild(el);
  const r = el.getBoundingClientRect(); el.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x)) + "px"; el.style.top = Math.max(8, Math.min(innerHeight - r.height - 8, y)) + "px";
  const off = (e) => { if (!el.contains(e.target)) { el.remove(); removeEventListener("pointerdown", off, true); removeEventListener("keydown", esck, true); } }, esck = (e) => { if (e.key === "Escape") { el.remove(); removeEventListener("pointerdown", off, true); removeEventListener("keydown", esck, true); } };
  setTimeout(() => { addEventListener("pointerdown", off, true); addEventListener("keydown", esck, true); }, 0); return el; }
async function personMenu(uid, x, y) { if (!uid || uid === (DEMO ? "demo" : me && me.user_id)) return; const st = statusOf(uid), P = profs[uid] || {};
  const rank = frLB.findIndex((r) => r.user_id === uid), lr = rank >= 0 ? frLB[rank] : null;
  let wk = []; try { let list = []; if (DEMO) list = mem.ch || []; else { const { data } = await sb.from("challenges").select("*").order("created_at", { ascending: false }).limit(30); list = data || []; }
    for (const c of list.slice(0, 12)) { const rows = await lbRows(c.start_ts, c.end_ts, c.symbol), r = rows.find((z) => z.user_id === uid); if (r || c.user_id === uid) wk.push([c, r]); if (wk.length >= 4) break; } } catch (e) {}
  let rec = null; try { rec = duelRecord(await duelRows(), uid); } catch (e) {}
  const el = popAt(`<div class="pmh">${avatarHtml(uid, 52, "pmav")}<div><b class="pmn">${who(uid, "friend")}</b>${P.username ? `<span class="tiny muted">@${esc(P.username)}</span>` : ""}<span class="pmst st-${st[0]}"><i></i>${st[1]}</span></div></div>
    <div class="pmstats"><div><span class="tiny muted">Leaderboard</span><b>${lr ? "#" + (rank + 1) : "—"}</b></div><div><span class="tiny muted">Net</span><b class="${lr && +lr.net >= 0 ? "pos-up" : "pos-dn"}">${lr ? money(+lr.net) : "—"}</b></div><div><span class="tiny muted">1v1 vs you</span><b>${rec ? `${rec.w}-${rec.l}${rec.t ? "-" + rec.t : ""}` : "—"}</b></div></div>
    <div class="pmacts"><button class="primary" data-pa="duel">⚔ 1v1</button><button data-pa="inv">Invite to my session</button></div>
    <div class="pmwk"><div class="tiny muted">Recent weeks backtested</div>${wk.length ? wk.map(([c, r]) => `<button class="pmw" data-pa="wk" data-ch="${esc(c.id)}"><span>${esc(c.title)}</span>${r ? `<b class="${+r.net >= 0 ? "pos-up" : "pos-dn"}">${money(+r.net)}</b>` : '<span class="tiny muted">set it</span>'}</button>`).join("") : '<div class="tiny muted pmnone">No same-week challenges yet.</div>'}</div>`, x, y, "pmenu");
  el.onclick = (e) => { const b = e.target.closest("[data-pa]"); if (!b) return; el.remove(); const a = b.dataset.pa;
    if (a === "duel") duelNew(uid); else if (a === "inv") invite(uid); else if (a === "wk") { view("friends"); ftab("ch"); } }; }
function inviteMenu(btn) { const r = btn.getBoundingClientRect(), ids = friendIds();
  const el = popAt(`<div class="imh"><b>Invite</b><span class="tiny muted">Pick what you want to do together</span></div>
    <div class="imsec"><div class="tiny muted">To my session · replay the same start time, each at your own pace</div><div class="imppl">${ids.map((id) => `<button data-ia="inv" data-u="${esc(id)}">${avatarHtml(id, 26)}<span>${who(id, "friend")}</span><i class="frdot st-${statusOf(id)[0]}"></i></button>`).join("") || '<span class="tiny muted">No friends yet</span>'}</div></div>
    <button class="imrow" data-ia="duel"><b>⚔ New 1v1</b><span class="tiny muted">Same hidden day, highest P&amp;L wins</span></button>
    <button class="imrow" data-ia="week"><b>📅 Challenge with my week</b><span class="tiny muted">Everyone replays the week you're on</span></button>`, r.right - 330, r.bottom + 8, "imenu");
  el.onclick = (e) => { const b = e.target.closest("[data-ia]"); if (!b) return; el.remove(); const a = b.dataset.ia; if (a === "inv") invite(b.dataset.u); else if (a === "duel") duelNew(); else if (a === "week") newChallenge(); }; }
function frSug(on) { $("f-sg").classList.toggle("hidden", !on); if (on) { renderSg(); setTimeout(() => $("f-sg").scrollIntoView({ behavior: "smooth", block: "start" }), 30); } }
function chatTab(k) { document.querySelectorAll("#fch-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.c === k)); $("chat").classList.toggle("hidden", k !== "chat"); $("f-sh").classList.toggle("hidden", k !== "sh");
  document.querySelector(".fchat").classList.toggle("onsh", k === "sh"); if (k === "sh") renderSh(); else setTimeout(() => ($("chat").scrollTop = 1e9), 20); }
// attachments
const fsize = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB");
const signed = {};
async function attUrl(a) { if (a.demo) return a.demo; if (signed[a.path] && signed[a.path][1] > Date.now()) return signed[a.path][0];
  const { data } = await sb.storage.from("chat").createSignedUrl(a.path, 3600); const u = data && data.signedUrl; if (u) signed[a.path] = [u, Date.now() + 3.3e6]; return u; }
function attHtml(att) { if (!att || !att.length) return ""; return `<div class="catt">${att.map((a, k) => { const key = esc(a.path || a.demo || k), t = a.type || "";
  if (t.startsWith("image/")) return `<a class="cimg" data-att="${key}" target="_blank" rel="noopener"><img alt="${esc(a.name || "picture")}" data-att="${key}"></a>`;
  if (t.startsWith("audio/")) return `<div class="cvoice"><audio controls preload="none" data-att="${key}"></audio>${a.dur ? `<span class="tiny muted">${Math.round(a.dur)}s</span>` : ""}</div>`;
  if (t.startsWith("video/")) return `<video class="cvid" controls preload="metadata" data-att="${key}"></video>`;
  return `<a class="cfile" data-att="${key}" target="_blank" rel="noopener" download="${esc(a.name || "file")}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg><span>${esc(a.name || "file")}</span><span class="tiny muted">${a.size ? fsize(a.size) : ""}</span></a>`; }).join("")}</div>`; }
async function fillAtt(root) { const els = root.querySelectorAll("[data-att]:not([data-ok])"); for (const e of els) { e.dataset.ok = 1; const key = e.dataset.att; const a = key.startsWith("blob:") || key.startsWith("data:") ? { demo: key } : { path: key }; try { const u = await attUrl(a); if (!u) continue; if (e.tagName === "A") e.href = u; else e.src = u; } catch (er) {} } }
function drawPending() { const box = $("chat-att"); box.classList.toggle("hidden", !chatPending.length);
  box.innerHTML = chatPending.map((a, k) => `<span class="fpend ${a.busy ? "busy" : ""}">${(a.type || "").startsWith("image/") && a.preview ? `<img src="${a.preview}" alt="">` : (a.type || "").startsWith("audio/") ? kIcon("mic") : kIcon("clip")}<span>${esc(a.name)}</span>${a.busy ? '<i class="spin"></i>' : `<button data-rm="${k}" aria-label="Remove">×</button>`}</span>`).join(""); }
async function addFiles(files) { for (const f of files) { if (f.size > 25e6) { toast(f.name + " is over 25 MB"); continue; }
    const a = { name: f.name || "file", type: f.type || "application/octet-stream", size: f.size, busy: true, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null, dur: f._dur, peaks: f._peaks || null, text: f._text || null }; chatPending.push(a); drawPending();
    if (DEMO) { a.demo = URL.createObjectURL(f); a.busy = false; drawPending(); continue; }
    const path = `${me.user_id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${(f.name || "file").replace(/[^\w.-]+/g, "_").slice(-60)}`;
    const { error } = await sb.storage.from("chat").upload(path, f, { contentType: a.type, upsert: false }); a.busy = false;
    if (error) { chatPending.splice(chatPending.indexOf(a), 1); toast("Upload failed: " + error.message); } else a.path = path; drawPending(); } }
async function micToggle() { const btn = $("chat-mic");
  if (micRec) { micRec.stop(); return; }
  if (!navigator.mediaDevices || !window.MediaRecorder) return toast("Voice clips need a newer browser");
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return toast("Microphone blocked. Allow it in the browser's site settings."); }
  const mt = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t)) || ""; const rec = new MediaRecorder(stream, mt ? { mimeType: mt } : {}), parts = [], t0 = Date.now();
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); micRec = null; btn.classList.remove("rec"); btn.style.removeProperty("--rt"); clearInterval(btn._t); const dur = (Date.now() - t0) / 1000; if (dur < 0.6) return;
    const type = (rec.mimeType || "audio/webm").split(";")[0], f = new File(parts, `voice-${new Date().toISOString().slice(11, 19).replace(/:/g, "")}.${type.includes("mp4") ? "m4a" : "webm"}`, { type }); f._dur = dur; addFiles([f]).then(() => { if (!chatPending.some((a) => a.busy)) sendChat(); }); };
  rec.start(); micRec = rec; btn.classList.add("rec"); btn._t = setInterval(() => btn.style.setProperty("--rt", `"${Math.round((Date.now() - t0) / 1000)}s"`), 250); setTimeout(() => { if (micRec === rec) rec.stop(); }, 120000); }
async function sendChat() { const b = $("chat-in").value.trim().slice(0, 2000), att = chatPending.filter((a) => a.path || a.demo); if (!b && !att.length) return; if (chatPending.some((a) => a.busy)) return toast("Still uploading…");
  $("chat-in").value = ""; chatPending = []; drawPending();
  const m = { cid: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()), user_id: DEMO ? "demo" : me && me.user_id, body: b, att: att.length ? att.map(({ path, name, type, size, dur, demo, peaks, text }) => ({ path, name, type, size, dur, demo, peaks, text })) : null, created_at: new Date().toISOString() };
  addChat(m); if (window.kDM && kDM.to && kDM.isLocal(kDM.to)) { kDM.localSend(kDM.to, m); return; }   // KING_DMSIDE
  if (DEMO) { mem.msgs.push(m); return; }
  const to = window.kDM && kDM.to;   // KING_DM: a direct message is saved privately (only you two can read it) and never broadcast to the room
  if (to) { sb.from("messages").insert({ room: "dm", to_user: to, body: b, cid: m.cid, att: m.att }).then(({ error }) => { if (error) toast("Couldn't send: " + error.message); }); return; }
  chatSub && chatSub.send({ type: "broadcast", event: "msg", payload: m });
  sb.from("messages").insert({ body: b, cid: m.cid, att: m.att }).then(({ error }) => { if (error) console.warn("chat history save", error.message); }); }

/* ---------------- journal ---------------- */
let eqC, eqS, jT = [];
async function loadJournal() {
  jT = await db.trades($("j-sym").value); const n = jT.length, w = jT.filter(isW), l = jT.filter(isL);
  const gp = w.reduce((s, t) => s + +t.pnl, 0), gl = -l.reduce((s, t) => s + +t.pnl, 0); let run = 0, pk = 0, mdd = 0; const eq = [];
  jT.forEach((t, i) => { run += +t.pnl; pk = Math.max(pk, run); mdd = Math.max(mdd, pk - run); eq.push({ time: i + 1, value: run }); });
  const rs = jT.filter((t) => t.r != null), avgR = rs.length ? rs.reduce((s, t) => s + +t.r, 0) / rs.length : 0; const box = (k, v) => `<div><span class="muted small">${k}</span><b>${v}</b></div>`;
  $("stats").innerHTML = box("Trades", n) + box("Win rate", n ? Math.round((100 * w.length) / n) + "%" : "—") + box("Avg R", rs.length ? avgR.toFixed(2) + "R" : "—") + box("Profit factor", gl ? (gp / gl).toFixed(2) : "—") + box("Net P&L", money(gp - gl)) + box("Max drawdown", money(-mdd)) + box("Avg win", w.length ? money(gp / w.length) : "—") + box("Avg loss", l.length ? money(-gl / l.length) : "—");
  if (!eqC) { eqC = LightweightCharts.createChart($("eqchart"), { layout: { background: { type: "solid", color: "transparent" }, textColor: "#7f8a9c" }, grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,.04)" } }, timeScale: { visible: false }, autoSize: true }); eqS = eqC.addAreaSeries({ lineColor: "#5ee6b8", topColor: "rgba(94,230,184,.25)", bottomColor: "rgba(94,230,184,0)", lineWidth: 2, lineType: 2, pointMarkersVisible: false, crosshairMarkerRadius: 3 }); }
  eqS.setData(eq); eqC.timeScale().fitContent();
  calUI(); const rowsT = jDay ? jT.filter((t) => sessDay(t.t_entry) === jDay) : jT;
  $("jrows").innerHTML = rowsT.slice().reverse().map((t) => `<tr data-id="${t.id}"><td>${fmt(loc(t.t_entry))}</td><td>${t.symbol}</td><td>${t.dir > 0 ? "Long" : "Short"}</td><td>${t.qty}</td><td>${px2(t.entry)}</td><td>${px2(t.exit)}</td><td>${t.r ?? "—"}</td><td class="${t.pnl >= 0 ? "pos-up" : "pos-dn"}">${money(+t.pnl)}</td><td><input class="note" value="${(t.notes || "").replace(/"/g, "&quot;")}" placeholder="add a note"></td><td>${t.shots && t.shots.length ? '<a href="#" class="shotlink">📷</a>' : ""}${t.notion_page ? " N" : ""} <button class="small ghost sharebtn" title="Share with friends">⤴</button><button class="small ghost cardbtn" title="Share card (image)">🖼</button></td></tr>`).join("");
}
function exportCsv() {
  const h = ["date_ny", "symbol", "side", "qty", "entry", "stop", "target", "exit", "r", "pnl", "fees", "outcome", "notes"];
  const rows = jT.map((t) => [fmt(loc(t.t_entry)), t.symbol, t.dir > 0 ? "long" : "short", t.qty, t.entry, t.stop, t.target, t.exit, t.r, t.pnl, t.fees, t.outcome, JSON.stringify(t.notes || "")].join(","));
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([h.join(",") + "\n" + rows.join("\n")], { type: "text/csv" })); a.download = "rewind-journal.csv"; a.click();
}

/* ---------------- Notion ---------------- */
/* KING_NOTION2: real trades IN from the user's own journal (read-only), backtest trades OUT to KAIROS's own database */
let realTrades = []; const RKEY = () => "kz-real-" + (user ? user.id : "x");
try { realTrades = JSON.parse(localStorage.getItem(RKEY()) || "[]"); } catch (e) {}
const symRoot = (s) => String(s || "").toUpperCase().replace(/^M(?=NQ|ES|YM|RTY|GC|CL)/, "");
function realUnix(r) {
  if (r.date && r.date.includes("T")) return Math.floor(Date.parse(r.date) / 1000);
  const d = r.date || (r.created || "").slice(0, 10); if (!d) return null;
  let h = 9, mi = 30; const m = String(r.time || "").match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i);
  if (m) { h = m[3] ? +m[1] % 12 + (m[3].toLowerCase() === "pm" ? 12 : 0) : +m[1]; mi = +m[2]; }
  const naive = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), h, mi) / 1000; return naive - nyOffset(naive);
}
async function nImportUI(s) {
  try { realTrades = JSON.parse(localStorage.getItem(RKEY()) || "[]"); } catch (e) {}
  $("n-import").classList.remove("hidden"); $("n-showreal").checked = prefs.showReal !== false;
  const r = await notion("dbs"); const sel = $("n-src");
  sel.innerHTML = '<option value="">Pick your trade journal…</option>' + r.dbs.map((d) => `<option value="${d.id}"${d.id === s.source ? " selected" : ""}>${d.title.replace(/</g, "&lt;")}</option>`).join("");
  if (!r.dbs.length) $("n-impinfo").textContent = "No databases shared yet. In Notion, open your trades database → ••• → Connections → add KAIROS.";
  else if (s.source) { $("n-impinfo").textContent = realTrades.length + " real trades loaded from " + (s.source_title || "your journal"); if (Date.now() - (+localStorage.getItem(RKEY() + "-t") || 0) > 30 * 60e3) nImport(true); }
}
async function nImport(quiet) {
  if (!quiet) $("n-impinfo").textContent = "Importing…";
  try { const r = await notion("import"); const _seen = new Set(); realTrades = r.trades.map((x) => ({ t: realUnix(x), sym: symRoot(x.symbol), side: x.side, entry: x.entry, exit: x.exit, pnl: x.pnl, qty: x.qty, title: x.title, url: x.url })).filter((x) => { if (!x.t) return false; const k = x.url || [x.t, x.side, x.pnl, x.entry].join("|"); if (_seen.has(k)) return false; _seen.add(k); return true; });   // KING_REALMARKS: no duplicate rows
    localStorage.setItem(RKEY(), JSON.stringify(realTrades)); localStorage.setItem(RKEY() + "-t", Date.now());
    $("n-impinfo").textContent = realTrades.length + " real trades loaded" + (r.trades.length > realTrades.length ? ` (${r.trades.length - realTrades.length} skipped: no date)` : ""); panes.forEach((p) => p && (p._mkk = null));
    try { const db = $("n-src") && $("n-src").value; if (db && window.JN && JN.pullLive) { const j = await JN.pullLive(db); if (j) $("n-impinfo").textContent += ` · Live journal: ${j.add} new, ${j.upd} updated`; } } catch (e) { $("n-impinfo").textContent += " · Journal: " + e.message; }   // KING_REALJOURNAL
  } catch (e) { $("n-impinfo").textContent = "Import: " + e.message; }
}
async function notionUI() {
  const show = (id) => ["n-connect", "n-setup", "n-ready"].forEach((x) => $(x).classList.toggle("hidden", x !== id));
  try { const s = await notion("status"); $("n-oauth").classList.remove("hidden");
    if (!s.connected) { $("n-state").textContent = ""; notionAuto = false; return show("n-connect"); }
    $("n-state").innerHTML = "Connected to <b>" + (s.workspace || "Notion") + "</b>";
    if (!s.db) { nImportUI(s).catch((e) => { $("n-impinfo").textContent = "Couldn't list your Notion databases: " + e.message; }); show("n-setup"); const r = await notion("pages"); $("n-pages").innerHTML = r.pages.length ? r.pages.map((p) => `<option value="${p.id}">${p.title}</option>`).join("") : "<option value=''>No pages shared yet. Add your integration to a page first</option>"; return; }
    show("n-ready"); $("n-open").href = s.db_url; $("n-auto").checked = s.auto_sync; notionAuto = s.auto_sync;
    nImportUI(s).catch((e) => { $("n-impinfo").textContent = "Couldn't list your Notion databases: " + e.message; });
  } catch (e) { $("n-state").textContent = DEMO ? "Not connected (demo)" : "Notion: " + e.message; show("n-connect"); }
}
const nmsg = (m) => ($("n-msg").textContent = m);

/* ---------------- prefs / settings / admin ---------------- */
// KING_DEF1122 (Nov 22, King): everyone starts on MNQ + MES side by side, 60x replay, and no stop/target pre-ticked. Applied once per person.
function defaults1122(force) { if (prefs.def1122c || (navigator.webdriver && !force)) return; const first = !prefs.def1122b; prefs.def1122b = prefs.def1122c = 1; if (first) prefs.layout = "2"; prefs.syms = ["MNQ", "MES"]; prefs.lastSym = "MNQ"; prefs.ordSl = false; prefs.ordTp = false; prefs.sym = "MNQ"; try { $("sym").value = "MNQ"; } catch (e) {} prefs.autoBr = false; prefs.spd = "60"; if (prefs.sync) prefs.sync.sym = false; try { savePrefs(); } catch (e) {} }
let prefsAt = ""; async function loadPrefs() { if (DEMO) return; const { data } = await sb.from("prefs").select("data,updated_at").maybeSingle(); if (data) prefsAt = data.updated_at || ""; if (data && data.data) { const d = data.data; Object.assign(prefs, d); try { if (d.lang && window.kLang) setTimeout(() => kLang.apply(), 0); } catch (e) {}   /* KING_SWEDISH2: language from the cloud prefs */ prefs.keys = { ...DEF_KEYS, ...(d.keys || {}) }; prefs.pad = { show: true, x: null, y: null, ...(d.pad || {}) }; if (!Array.isArray(prefs.tfs)) prefs.tfs = DEF_TFS.slice(); if (!LAYOUTS[prefs.layout] && !LAYS[prefs.layout]) prefs.layout = "1"; if (!Array.isArray(prefs.lotset)) prefs.lotset = [1, 2, 3, 5, 10]; if (!Array.isArray(prefs.favs)) prefs.favs = ["trend", "hline", "rect", "long", "short"]; if (prefs.favShow == null) prefs.favShow = true; prefs.ind = { ...IND_DEF, ...(d.ind || {}) };
    if (!prefs.syncDef1) { prefs.sync = { sym: false, int: true, cross: true, time: false, range: false }; prefs.syncDef1 = true; }   // KING_SYNCDEF (Nov 14)
  } }   // KING_INDOFF (King, Nov 14): no reset for existing users (Ben, Will, Ryan keep theirs); new users start with everything off via IND_DEF
function savePrefs() { try { if (!DEMO && !navigator.webdriver) localStorage.setItem("kz-prefs:" + (localStorage.getItem("kz-uid") || ""), JSON.stringify(prefs)); } catch (e) {} if (!DEMO && user) { const at = new Date().toISOString(); prefsAt = at; sb.from("prefs").upsert({ user_id: user.id, data: prefs, updated_at: at }).then(() => {}); } }
const KEYNAMES = { buy: "Buy market", sell: "Sell market", joinbid: "Join bid", joinask: "Join ask", reverse: "Reverse", flatten: "Flatten all", cancel: "Cancel all", close: "Close all", be: "Stop to breakeven", trend: "Trend line", hline: "Horizontal line", vline: "Vertical line", rect: "Zone", long: "Long position", short: "Short position", measure: "Measure" };
function fillSettings() {
  if ($("s-name")) $("s-name").value = (me && me.name) || "";
  if ($("s-tips")) $("s-tips").checked = prefs.tips !== false;
  if ($("s-sound")) { $("s-sound").checked = prefs.sound !== false; $("s-vol").value = prefs.vol ?? 60; $("s-hap").checked = prefs.haptics !== false; $("s-splash").checked = prefs.splash !== false; if ($("s-chartfx")) $("s-chartfx").checked = prefs.chartfx !== false; if ($("s-glass")) $("s-glass").checked = prefs.glass !== false; $("s-review").checked = prefs.review !== false; }
  $("s-bal").value = prefs.bal; $("s-dll").value = prefs.dll; $("s-ptg").value = prefs.ptg; $("s-act").value = prefs.act; $("s-mdd").value = prefs.mdd; $("s-fee").value = prefs.fee; $("s-mfee").value = prefs.mfee;
  $("s-opens").checked = !!prefs.opens; $("s-sess").checked = !!prefs.sess; $("s-up").value = prefs.up; $("s-dn").value = prefs.dn; $("sym").value = prefs.sym; $("o-sl").value = prefs.slPts; $("o-tp").value = prefs.tpPts;
  $("s-keys").innerHTML = Object.entries(KEYNAMES).map(([k, n]) => `<div><span>${n}</span><input data-key="${k}" maxlength="1" value="${prefs.keys[k] || ""}"></div>`).join("");
  $("magnet").classList.toggle("on", prefs.magnet); tsSettingsUI();
}
function saveSettings() {
  Object.assign(prefs, { bal: +$("s-bal").value, dll: +$("s-dll").value, ptg: +$("s-ptg").value, act: $("s-act").value, mdd: +$("s-mdd").value, fee: +$("s-fee").value, mfee: +$("s-mfee").value, opens: $("s-opens").checked, sess: $("s-sess").checked, up: $("s-up").value, dn: $("s-dn").value });
  document.querySelectorAll("[data-key]").forEach((i) => (prefs.keys[i.dataset.key] = i.value.toLowerCase()));
  const nm = $("s-name").value.trim(); if (me && nm && nm !== me.name) { me.name = nm; names[me.user_id] = nm; if (!DEMO) sb.from("profiles").update({ name: nm }).eq("user_id", me.user_id).then(() => {}); }
  Object.assign(prefs, { sound: $("s-sound").checked, vol: +$("s-vol").value, haptics: $("s-hap").checked, splash: $("s-splash").checked, chartfx: $("s-chartfx") ? $("s-chartfx").checked : true, glass: $("s-glass") ? $("s-glass").checked : true, review: $("s-review").checked }); document.body.classList.toggle("glass", prefs.glass !== false && !document.body.classList.contains("ui2")); sfx("fill");
  if (acct) { acct.rules = { ...(acct.rules || {}), mdd: prefs.mdd, dll: prefs.dll, ptg: prefs.ptg }; db.updAccount(acct.id, { rules: acct.rules }).catch(() => {}); }
  panes.forEach((p) => p.series.applyOptions({ upColor: prefs.up, downColor: prefs.dn, wickUpColor: prefs.up, wickDownColor: prefs.dn })); try { csApplyAll(); } catch (e) {} savePrefs(); drawOpens(); repaintAll(); refresh(); $("s-msg").textContent = "Saved";
}
async function loadAdmin() {
  const { data: al } = await sb.from("allowlist").select("*").order("added_at");
  $("ad-list").innerHTML = (al || []).map((a) => `<div class="row"><span style="flex:3">${a.email} <span class="muted">(${a.role})</span></span>${a.role === "admin" ? "<span></span>" : `<button class="small ${a.role === "waitlist" ? "primary" : "ghost"}" data-role="${a.email}" data-to="${a.role === "waitlist" ? "member" : "waitlist"}">${a.role === "waitlist" ? "Let in" : "Back to waitlist"}</button><button class="ghost small" data-del="${a.email}">Remove</button>`}</div>`).join("") + ((al || []).some((a) => a.role === "waitlist") ? '<button class="primary small" id="ad-launch">🚀 Let everyone on the waitlist in</button>' : "");
  const { data: fs } = await sb.from("features").select("*").order("key"); $("ad-feat").innerHTML = (fs || []).map((f) => `<label class="ck"><input type="checkbox" data-feat="${f.key}" ${f.enabled ? "checked" : ""}> ${f.label}</label>`).join("");
  const { data: bf } = await sb.from("bar_files").select("symbol,tf,day").order("day"); const g = {}; (bf || []).forEach((r) => (g[r.symbol + " " + r.tf] = g[r.symbol + " " + r.tf] || []).push(r.day));
  $("ad-data").innerHTML = Object.entries(g).map(([k, d]) => `${k}: ${d.length} months (${d[0].slice(0, 7)} → ${d[d.length - 1].slice(0, 7)})`).join("<br>") || "No data yet";
}

/* ---------------- boot + wiring ---------------- */
let toastT; function toast(m) { const t = $("toast"); if (!m) return t.classList.add("hidden"); if (/<[a-z][^>]*>/i.test(String(m))) try { m = new DOMParser().parseFromString(String(m), "text/html").body.textContent; } catch (e) {}   /* KING_TOASTTXT: names with effects come as HTML; toasts show plain text */ t.textContent = m; t.classList.remove("hidden"); t.style.animation = "none"; void t.offsetWidth; t.style.animation = ""; clearTimeout(toastT); toastT = setTimeout(() => t.classList.add("hidden"), 3600); }
function view(v) { try { document.documentElement.removeAttribute("data-kv"); } catch (e) {} try { $("v-stats").classList.remove("sdopen"); } catch (e) {} try { window.k3dView && k3dView(v); } catch (e) {} try { document.body.classList.forEach((c) => c.startsWith("v-") && document.body.classList.remove(c)); document.body.classList.add("v-" + v); } catch (e) {} const el = $("v-" + v); if (el && !morphView.on) { el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter"); clearTimeout(el._ent); el._ent = setTimeout(() => el.classList.remove("enter"), 900); }   /* KING_STAGEQUIET: re-drawn cards must not replay the entrance */ sfx(document.body.classList.contains("ui2") ? "nav" : "click"); document.querySelectorAll(".vtab[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === v)); try { navLine(); } catch (e) {} document.querySelectorAll(".view").forEach((x) => x.classList.toggle("hidden", x.id !== "v-" + v)); $("pad").style.visibility = $("favbar").style.visibility = v === "trade" ? "" : "hidden"; $("qzbar").style.visibility = v === "trade" ? "" : "hidden"; $("tools").style.visibility = v === "trade" ? "" : "hidden"; $("app").dataset.v = v; if (v === "journal") loadJournal(); if (v === "tj" && window.JN) { stagePre("v-tj"); Promise.resolve(JN.open()).then(() => stageLoad("v-tj"), () => stageLoad("v-tj")); } /* KING_JOURNAL */ if (v === "help" && window.BOT) BOT.pageOpen(); /* KING_BOTS */ if (v === "stats") { stagePre("v-stats"); renderStats().then(() => stageLoad("v-stats"), () => stageLoad("v-stats")); } if (v === "learn") ltab(document.querySelector("#ltabs .on").dataset.l); if (v === "friends") { frHome(); ftab(document.querySelector("#ftabs .on").dataset.f); renderLB(); renderStatus(); chatSeen = Date.now(); localStorage.setItem("rw-chat-seen", chatSeen); $("chatdot").classList.add("hidden"); setTimeout(() => ($("chat").scrollTop = 1e9), 50); } if (v === "accounts") { renderAccts(); taxCalc(); } if (v === "trade") setTimeout(kChartGuard, 60); /* KING_CHARTGUARD */ if (v === "admin") loadAdmin(); if (v === "settings") { notionUI(); tsSettingsUI(); if ($("s-live1s")) $("s-live1s").checked = prefs.live1s !== false; try { connUI(); } catch (e) {} } }
function layMenu() { const sv = prefs.saved || [];
  return layMenu2(); }
async function saveLayout() { const name = (await ask("Name this layout (e.g. NQ/ES SMT, 1m + 15m)") || "").trim().slice(0, 30); if (!name) return;
  const I = JSON.parse(JSON.stringify(prefs.ind || {})); (prefs.saved = prefs.saved || []).push({ name, layout: prefs.layout, tfs: prefs.tfs.slice(), syms: (prefs.syms || []).slice(), sync: { ...(prefs.sync || {}) }, ind: I }); savePrefs(); layMenu(); toast(`Saved layout "${name}"`); }
function loadLayout(i) { const x = (prefs.saved || [])[i]; if (!x) return; prefs.tfs = x.tfs.slice(); prefs.syms = (x.syms || []).slice(); prefs.sync = { ...(x.sync || {}) }; if (x.ind) prefs.ind = JSON.parse(JSON.stringify(x.ind)); setLayout(x.layout); tfUI(); layMenu(); toast(`Layout "${x.name}"`); }
function kChime(ac) {   // KAIROS intro: rising notes + soft low swell (matches the invite page)
  try { const M = ac.createGain(); M.gain.value = ((prefs.vol ?? 60) / 100) * 0.9; M.connect(ac.destination); const t = ac.currentTime + 0.05;
    [220, 261.63, 329.63, 392, 440, 523.25, 659.25, 783.99].forEach((f, k) => { const o = ac.createOscillator(), g = ac.createGain(), t0 = t + k * 0.07; o.frequency.value = f; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.06, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2); o.connect(g); g.connect(M); o.start(t0); o.stop(t0 + 1.3); });
    const b = ac.createOscillator(), bg = ac.createGain(); b.frequency.setValueAtTime(110, t + 0.6); b.frequency.exponentialRampToValueAtTime(40, t + 1.6); bg.gain.setValueAtTime(0, t + 0.6); bg.gain.linearRampToValueAtTime(0.35, t + 0.65); bg.gain.exponentialRampToValueAtTime(0.001, t + 2.2); b.connect(bg); bg.connect(M); b.start(t + 0.6); b.stop(t + 2.3);
  } catch (e) {} }
function splashSound() { if (prefs.sound === false || DEMO) return; try { const ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === "running") return kChime(ac);
  ac.resume().then(() => (ac.state === "running" ? kChime(ac) : null)).catch(() => {}); setTimeout(() => { if (ac.state !== "running") ac.close(); }, 600); } catch (e) {} }   // browsers only allow this on refresh once you've used the site a bit; sign-in always plays it
/* KING_TIPS (Nov 11): rotating feature tips, on the loading screen and next to the fix bubble */
const KTIPS = ["Hold the corner triangle on any tool button to see every tool in that group.", "Right-click a drawing tool to add it to your favorites bar.",
  "Select a drawing and tap Aa to label it: Entry, Stop, FVG, Liquidity, or your own words.", "Save a drawing's style as a preset (★) and use it for every new one.",
  "Place a long or short position, then right-click it and Arm it to auto-enter.", "B buys, S sells, X closes, F flattens. Arrow keys step the replay.",
  "Learn → Reese's real trades are open from day one. Click a ✂ video to watch just the trade.", "Take-or-fade drills build your read on setups fast. Try 5 a day.",
  "The scalp pad floats: drag it anywhere and right-click it for settings.", "Turn on SMT in Indicators to see NQ vs ES divergence, closed candles only.",
  "News lines (CPI, jobs report, FOMC) show right on the chart.", "Settings → Trade sounds: upload your own clips for take profit and stop out.",
  "Your journal fills itself from your replay trades. Add mistakes so the drills can target them.", "Pop out the Spotify / YouTube window onto a side screen.",
  "Drag the bottom panel up for more room, or the sidebar edge to widen it.", "Found a bug or have an idea? Tap the 🔧 bubble in the corner. It goes straight to Claude.",
  "Friends → Leaderboard shows who backtested the most this week.", "Double-click the toolbar grip to dock it again after floating it."];
/* KING_STARTFX (Nov 12): every launch / reload plays a short take on the welcome cinematic (no tap gate, a random opening line),
   then the charts get "built" by swimming cursors. Motivation lines (King, Nov 18); {name} = your first name (cached from the last visit). */
const KLINES = ["WAIT FOR THE A+", "PATIENCE PAYS OUT", "PROTECT THE ACCOUNT", "NO SETUP, NO TRADE", "DISCIPLINE IS THE EDGE", "ONE GOOD TRADE IS ENOUGH",   // KING_MOTIVE (Nov 18): motivation lines
  "RISK FIRST. ALWAYS.", "EARN THE PAYOUT", "REPS BUILD CONVICTION", "THE PLAN IS THE TRADE", "LOSSES ARE TUITION", "CALM MIND, CLEAN ENTRIES", "NO REVENGE TRADES",
  "JOURNAL EVERY TRADE", "FOLLOW YOUR RULES TODAY", "SIT ON YOUR HANDS", "GREEN DAYS STACK", "OWN EVERY TRADE", "STAY IN YOUR HOURS", "QUALITY OVER QUANTITY",
  "{name}, WAIT FOR YOUR A+", "{name}, PROTECT THE ACCOUNT", "{name}, EARN THAT PAYOUT", "{name}, TRUST THE PROCESS"];
let introOn = false; const introWait = [];
function afterIntro(f) { if (introOn) introWait.push(f); else f(); }
function introLine() { let nm = ""; try { nm = (localStorage.getItem("kz-name") || "").split(" ")[0].slice(0, 14); const uid = localStorage.getItem("kz-uid"), tok = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k)); if (uid && tok && !(localStorage.getItem(tok) || "").includes(uid)) nm = ""; } catch (e) {}
  let last = ""; try { last = localStorage.getItem("kz-line") || ""; } catch (e) {}
  const pool = KLINES.filter((l) => (nm || !l.includes("{name}")) && l !== last), l = pool[Math.floor(Math.random() * pool.length)] || KLINES[0];
  try { localStorage.setItem("kz-line", l); } catch (e) {} return l.replace("{name}", nm.toUpperCase()); }
function kScore(A, D) { const ac = A.ac, t = ac.currentTime + 0.05; D = Math.max(0.6, D);
  [329.63, 392, 440].forEach((f, k) => wTone(A, f, t + 0.08 + k * 0.22, 1.2, 0.04, "triangle"));
  const n = ac.createBufferSource(), nb = ac.createBuffer(1, Math.ceil(ac.sampleRate * (D + 0.4)), ac.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; n.buffer = nb;
  const r0 = t + Math.max(0, D - 1.4), bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 6; bp.frequency.setValueAtTime(300, r0); bp.frequency.exponentialRampToValueAtTime(5000, t + D - 0.05);
  const ng = ac.createGain(); ng.gain.setValueAtTime(0, r0); ng.gain.linearRampToValueAtTime(0.12, t + D - 0.08); ng.gain.linearRampToValueAtTime(0, t + D); n.connect(bp); bp.connect(ng); ng.connect(A.M); n.start(r0); n.stop(t + D + 0.2);
  const T = t + D, b = ac.createOscillator(), bg = ac.createGain(); b.frequency.setValueAtTime(130, T); b.frequency.exponentialRampToValueAtTime(34, T + 1.2); bg.gain.setValueAtTime(0, T); bg.gain.linearRampToValueAtTime(0.6, T + 0.02); bg.gain.exponentialRampToValueAtTime(0.001, T + 2.1); b.connect(bg); bg.connect(A.M); b.start(T); b.stop(T + 2.2);
  [110, 164.81, 220, 277.18, 329.63, 440].forEach((f, k) => { const o = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = k % 2 ? 8 : -8;
    lp.type = "lowpass"; lp.frequency.setValueAtTime(400, T); lp.frequency.linearRampToValueAtTime(2400, T + 1.2); lp.frequency.linearRampToValueAtTime(600, T + 3.2);
    g.gain.setValueAtTime(0, T); g.gain.linearRampToValueAtTime(0.032, T + 0.08); g.gain.exponentialRampToValueAtTime(0.0008, T + 3.4); o.connect(lp); lp.connect(g); g.connect(A.M); g.connect(A.V); o.start(T); o.stop(T + 3.5); });
  [523.25, 659.25, 783.99, 1046.5].forEach((f, k) => wTone(A, f, T + 0.9 + k * 0.08, 1.2, 0.028)); }
// KING_CARREVEAL: the drift-car logo reveal. Full clip on the sign-in card and the first-time welcome; only its last half second on every open.
function authReveal() { try { const kb = document.querySelector("#auth .kbrand"); if (!kb || kb.dataset.rv || !window.kReveal || navigator.webdriver) return; kb.dataset.rv = "1"; kb.classList.add("rvcard"); kReveal(kb, { cls: "rvc" }); } catch (e) {} }
function revealTest() { const el = document.createElement("div"); el.id = "rvtest"; el.title = "Click to replay with sound. Esc closes."; document.body.appendChild(el); let R = null; kReveal(el).then((r) => { R = r; });
  el.onclick = () => { if (R) R.play(prefs.sound === false ? null : 1); }; addEventListener("keydown", function rvKey(e) { if (e.key === "Escape") { removeEventListener("keydown", rvKey); if (R) R.destroy(); el.remove(); } }); }
function splash(force) {   // launch intro (Settings → "Intro animation when the app opens")
  try { if (!force && sessionStorage.getItem("kz-nointro")) { sessionStorage.removeItem("kz-nointro"); return; } } catch (e) {}
  if (document.getElementById("kintro") || (!force && (navigator.webdriver || prefs.splash === false))) return;
  introOn = true; const line = introLine(), chars = [...line], n = chars.length, D = Math.max(1.9, 0.55 + n * 0.042 + 0.55), t0 = performance.now();
  const el = document.createElement("div"); el.id = "kintro";
  el.innerHTML = `<canvas class="wfield"></canvas><div class="wwel${n > 18 ? " long" : ""}">${chars.map((c, i) => `<span style="--d:${(i * 0.042).toFixed(3)}s">${c === " " ? "&nbsp;" : esc(c)}</span>`).join("")}<em style="--e:${(0.2 + n * 0.042).toFixed(2)}s">…</em></div><img class="wlock" alt="KAIROS OS Beta"><div class="ktip"><b>Tip</b>${esc(KTIPS[Math.floor(Math.random() * KTIPS.length)])}</div>`;
  document.body.appendChild(el); try { wField(el.querySelector(".wfield")); } catch (e) {}
  if (prefs.sound !== false && !DEMO) { const A = wAudio(); if (A) A.ac.resume().then(() => { if (A.ac.state === "running") kScore(A, D - (performance.now() - t0) / 1000); else A.ac.close(); }).catch(() => {}); }
  const tm = [setTimeout(() => { el.classList.add("drop"); if (document.body.classList.contains("ui2") && !document.body.classList.contains("at-kairos")) { const w = el.querySelector(".wlock"), n = document.createElement("div"); n.className = "wlock wlock2 wlock3"; n.innerHTML = '<span class="kmark">K</span><span class="kword">' + [..."KAIROS"].map((c, i) => `<i style="--i:${i}">${c}</i>`).join("") + '</span><span class="ksweep" aria-hidden="true"></span>'; w.replaceWith(n); } /* KING_OPENMARK (King, Nov 24): every open = a one-second K-mark reveal (the car clip\'s last half second was too short); the full car stays on sign-in + the first-time welcome */ else el.querySelector(".wlock").src = "brand/kairos-intro.svg?d=" + Date.now(); /* KING_INTROLOGO: the new mark in the theme's own ink (the old pale lockup vanished on light) */ }, D * 1000), setTimeout(() => end(), (D + 2.5) * 1000)];
  let ended = false; const end = () => { if (ended) return; ended = true; tm.forEach(clearTimeout); el.classList.add("out"); setTimeout(() => el.remove(), 750);
    setTimeout(() => { introOn = false; introWait.splice(0).forEach((f) => { try { f(); } catch (e) {} }); }, 250); };
  el.addEventListener("pointerdown", end); addEventListener("keydown", function k(e) { if (e.key === "Escape" || e.key === " " || e.key === "Enter") { removeEventListener("keydown", k); end(); } }); }
const APP_VERSION = "1.0.0", APP_LABEL = "1.0";   // KING_REL10 (Nov 28): KAIROS OS 1.0, the full release   // moved up so the release intro can read it at launch
/* KING_FLOW2 (King, Nov 28): first open of 1.x = release video + title -> sign in -> "KAIROS 1.0" car welcome -> the 10-stop tour -> setup.
   Each step shows once per person for 1.x (beta flags don't count). ?release=1 forces the whole chain for testing. */
const kRel1 = () => /^1\./.test(APP_VERSION), kFlowForce = /[?&](release|fresh)=1\b/.test(location.search);
function kFlowDue(k) { if (DEMO) return false; if (kFlowForce) return true; const v = String((k === "welcome" ? prefs.welcomed : k === "tour" ? prefs.tourDone : prefs.setupDone) || "");
  if (!kRel1()) return k === "tour" ? false : !v; return !/^1\./.test(v); }
function kFlowTour() { window.kFlowBusy = true; if (!kFlowDue("tour") || typeof releaseTour !== "function") return kFlowSetup();
  const h = document.createElement("div"); h.id = "kflowtour"; document.body.appendChild(h);
  releaseTour(h, () => { h.remove(); prefs.tourDone = "1.0"; prefs.toured = APP_VERSION; prefs.releaseSeen = "1.0"; savePrefs(); kFlowSetup(); }, { noCar: true }); }
function kFlowSetup() { window.kFlowBusy = false; setTimeout(() => { try { profileSetup(); } catch (e) {} trySetup(); }, 400); }
/* KING_RELEASE10 (Nov 16): the KAIROS 1.0 release intro. Plays once, the first time someone opens 1.x (no skipping), then lives in
   Settings → Intros & releases. A note from Josh comes first (that click also lets the video play with sound). The video ends on the
   KAIROS OS 1.0 title and holds there until the first click, then the 10-stop feature tour (releaseTour, coming), then the app. Test: add ?release=1 to the URL. */
/* KING_VERTINTRO (Nov 17): phones held upright get the vertical cut (v2, King's pick); everything else keeps the 16:9 one. */
const REL_TALL = (() => { try { return innerHeight > innerWidth && Math.min(innerWidth, screen.width || innerWidth) <= 820; } catch (e) { return false; } })();
const REL_VIDEO = REL_TALL ? "brand/intro-1.0-vertical.mp4" : "brand/intro-1.0.mp4", REL_HOLD = REL_TALL ? "brand/intro-1.0-vertical-hold.jpg" : "brand/intro-1.0-hold.jpg";
function releaseDue() { try { if (/[?&]release=1\b/.test(location.search)) return true; } catch (e) {}
  return /^1\./.test(APP_VERSION) && prefs.releaseSeen !== "1.0" && !navigator.webdriver && !DEMO; }
function releaseIntro(replay) {
  if (document.getElementById("krel")) return true; if (!replay && !releaseDue()) return false;
  introOn = true; const el = document.createElement("div"); el.id = "krel"; if (REL_TALL) el.classList.add("tall");
  el.innerHTML = `<div class="rnote rstart" role="button" tabindex="0"><span class="rgo">Click to start</span></div>
    <video class="rvid" playsinline preload="auto" poster="" src="${REL_VIDEO}"></video><img class="rhold" alt="KAIROS OS 1.0" src="${REL_HOLD}" hidden>
    <div class="rhint" hidden>Click anywhere to enter</div>`;
  document.body.appendChild(el);
  const note = el.querySelector(".rnote"), vid = el.querySelector(".rvid"), hold = el.querySelector(".rhold"), hint = el.querySelector(".rhint");
  let stage = "note", ended = false;
  const finish = () => { if (ended) return; ended = true;
    if (window.kairosPrank && !el._pranked) {   /* KING_FULLREPLAY (King, Nov 24): the Settings replay plays the whole intro too */ el._pranked = true; stage = "prank"; hint.hidden = true; return kairosPrank(() => { ended = false; stage = "hold"; finish(); }); }   // KING_PRANK
    finish2(); };   // KING_FLOW2 (King, Nov 28): the tour now comes after sign-in + the car (video+title -> sign in -> KAIROS 1.0 car -> tour -> setup)
  const finish2 = () => { if (!replay) { prefs.releaseSeen = "1.0"; savePrefs(); }
    el.classList.add("out"); try { vid.pause(); } catch (e) {} setTimeout(() => el.remove(), 800);
    setTimeout(() => { introOn = false; introWait.splice(0).forEach((f) => { try { f(); } catch (e) {} }); }, 300); };
  const toHold = () => { if (stage === "hold") return; stage = "hold"; if (!(vid.readyState >= 2 && vid.ended)) hold.hidden = false;
    setTimeout(() => { hint.hidden = false; requestAnimationFrame(() => hint.classList.add("on")); }, 3500); };   // King: hint fades in later
  const start = () => { if (stage !== "note") return; stage = "play"; note.classList.add("out");   // KING_INTROSMOOTH (King, Nov 24): wait until the video can play through, so it never starts rough while still downloading
    const go = () => { vid.classList.add("on"); vid.muted = prefs.sound === false; const p = vid.play(); if (p && p.catch) p.catch(() => { vid.muted = true; vid.play().catch(toHold); }); };
    if (vid.readyState >= 4) return go(); let fired = false; const once = () => { if (fired) return; fired = true; go(); }; vid.addEventListener("canplaythrough", once, { once: true }); setTimeout(once, 4000); };
  vid.addEventListener("ended", toHold); vid.addEventListener("error", () => { if (stage !== "note") toHold(); });
  el.addEventListener("click", () => { if (stage === "note") start(); else if (stage === "hold") finish(); });   // KING_NOSKIP (King, Nov 20): no clicking through the video, even on a replay; it waits for the logo
  addEventListener("keydown", function relKey(e) { if (!document.body.contains(el)) return removeEventListener("keydown", relKey);
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (stage === "note") start(); else if (stage === "hold") finish(); }
    else if (e.key === "Escape" && replay && stage === "hold") finish(); });
  setTimeout(() => note.focus(), 50); if (replay) setTimeout(start, 60);   // from Settings the click already counts, so the video starts right away
  return true; }
if (!releaseIntro()) splash();
/* chart build (KING_BUILD v2): colored cursors swim in and build every piece of the screen except the candles; each piece pops in as its
   outline finishes. When the scaffolding is done the candles play themselves into existence left to right and the cursors swim away. */
let builtOnce = false;
function buildTargets(full) { const vis = (e) => e && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" && e.offsetWidth > 4 && e.offsetHeight > 4;
  const out = [], seen = new Set(), add = (e, z) => { if (!seen.has(e) && vis(e)) { seen.add(e); out.push({ el: e, z }); } };
  if (full) { [".rail", "header.top", ".tbar", ".tools", "#favbar", ".bottom", "#pad"].forEach((q) => document.querySelectorAll(q).forEach((e) => add(e, 0)));
    [".rail .ri", ".rail .rlogo", "header.top > *", ".tbar > *", ".tools .tool", "#favbar .tool", "#favbar .fbreplay > *", "#pad > *"].forEach((q) => document.querySelectorAll(q).forEach((e) => add(e, 2))); }
  panes.forEach((p) => add(p.el, 1)); return out; }
function buildFx(full) { if (prefs.chartfx === false || (navigator.webdriver && full !== "test")) return; full = full !== false && full !== "quick";
  if (document.getElementById("kbuild")) return; const T = buildTargets(full);
  setTimeout(() => document.documentElement.classList.remove("kprebuild"), 0);   // KING_NOFLASH: build has taken over hiding the pieces
  T.forEach((t) => { if (t.z !== 1 || full) { t.prev = t.el.style.opacity; t.el.style.opacity = "0"; } });
  panes.forEach((p) => { try { p.series.applyOptions({ visible: false }); } catch (e) {} });
  afterIntro(() => { if (!document.body.classList.contains("ui2")) return requestAnimationFrame(() => runBuild(full, T)); chartsReady(full).then(() => requestAnimationFrame(() => assembleBuild(full, T))); }); }
// KING_PRELOAD (Nov 22, King): nothing animates until every chart has its data (both symbols), so candles never pop in mid-animation.
// If that takes a moment, a short loading card shows in the theme's colors.
function chartsReady(full) { return new Promise((res) => { const t0 = performance.now(); let lastSig = "", same = 0, card = null;
  const sig = () => panes.map((p) => { try { const d = p.series.data(); return d.length + ":" + (d.length ? d[d.length - 1].time : 0); } catch (e) { return "x"; } }).join("|");
  const tick = () => { const sg = sig(), ok = panes.length && panes.every((p) => { try { return p.series.data().length > 2; } catch (e) { return false; } });
    same = sg === lastSig ? same + 1 : 0; lastSig = sg; const el = performance.now() - t0;
    if ((ok && same >= 3) || el > 6000) { if (card) { card.classList.add("out"); setTimeout(() => card.remove(), 400); } return res(); }
    if (!card && el > 350 && full) { card = document.createElement("div"); card.id = "kload"; card.innerHTML = '<span class="kmark">K</span><i><b></b></i>'; document.body.appendChild(card); }
    setTimeout(tick, 90); };
  tick(); }); }
// KING_ASSEMBLE (Nov 22, King): the new look loads by putting itself together. Every piece arrives on its own beat in one of three ways:
// falling into place, rising out of fog, or growing from tiny. Bars first, then their buttons left to right, then the chart wipes in with its candles.
function assembleBuild(full, T) {
  const mark = document.createElement("i"); mark.id = "kbuild"; mark.style.display = "none"; document.body.appendChild(mark);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches, E = "cubic-bezier(.22,1.2,.36,1)", EF = "cubic-bezier(.16,1,.3,1)";
  const items = T.map((t) => ({ ...t, b: t.el.getBoundingClientRect() }));
  items.sort((a, b) => (a.z === 1) - (b.z === 1) || a.z - b.z || (Math.abs(a.b.top - b.b.top) > 14 ? a.b.top - b.b.top : a.b.left - b.b.left));
  const styles = [
    { k: [{ opacity: 0, transform: "translateY(-46px)" }, { opacity: 1, transform: "translateY(4px)", offset: .7 }, { opacity: 1, transform: "none" }], e: "cubic-bezier(.3,0,.2,1)" },
    { k: [{ opacity: 0, transform: "translateY(22px) scale(.98)", filter: "blur(12px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], e: EF },
    { k: [{ opacity: 0, transform: "scale(.35)" }, { opacity: 1, transform: "scale(1.04)", offset: .75 }, { opacity: 1, transform: "none" }], e: E } ];
  let skip = false, ended = false, k = 0; const anims = [], base = full ? 1 : .6;
  const finish = () => { if (ended) return; ended = true; anims.forEach((a) => { try { a.finish(); } catch (e) {} });
    window.__kfill = 0; T.forEach((t) => { t.el.style.opacity = t.prev || ""; }); panes.forEach((p) => { try { if (p._fin) p._fin(); p.series.applyOptions({ visible: true }); p.el.style.clipPath = ""; } catch (e) {} }); document.querySelectorAll(".kwin").forEach((x) => x.remove());
    removeEventListener("pointerdown", onSkip, true); mark.remove(); if (window.__kfillRedo) { window.__kfillRedo = 0; try { rebuildAll(); } catch (e) {} } dispatchEvent(new Event("kz-built")); };
  const onSkip = () => { skip = true; finish(); }; addEventListener("pointerdown", onSkip, true);
  if (reduce) return finish();
  let t = 0; items.forEach((it, i) => {
    if (it.z === 1) return; const st = it.z === 0 ? styles[i % 2 ? 1 : 0] : styles[(i * 7 + 1) % 3];
    const d = it.z === 0 ? 460 : 520, at = t; t += (it.z === 0 ? 60 : Math.min(26, 950 / Math.max(1, items.length))) * base;
    setTimeout(() => { if (skip) return; it.el.style.opacity = it.prev || ""; try { const a = it.el.animate(st.k, { duration: d * (full ? 1 : .8), easing: st.e, fill: "backwards" }); anims.push(a); } catch (e) {} if (i % 3 === 0) try { sfx("tap"); } catch (e) {} }, at);
  });
  // KING_CHARTWIN (Nov 22, King): each chart starts as a small rounded frosted-glass window with its data already behind it, then opens up
  // to full size with anime.js "inExpo" easing while the candles fill in one by one.
  const pz = items.filter((x) => x.z === 1), tc = t + 80, IE = "cubic-bezier(.95,.05,.795,.035)", DW = full ? 950 : 700, CW = full ? 2100 : 1200, inExpo = (x) => (Math.pow(2, 6 * x) - 1) / 63;   /* KING_CHARTWIN3: the window opens in under a second; candles keep arriving left to right for a second more, speeding up (expo), so you watch them land */   /* KING_CHARTWIN2: candles accelerate in gently so each one is seen arriving */
  setTimeout(() => { if (skip) return; pz.forEach((it, j) => { const el = it.el, p = panes.find((q) => q.el === el); el.style.opacity = it.prev || ""; const r = el.getBoundingClientRect();
      const ix = r.width / 2, iy = r.height / 2, from = `inset(${iy}px ${ix}px ${iy}px ${ix}px round 22px)`, to = "inset(0px 0px 0px 0px round 14px)";
      const cv = document.createElement("div"); cv.className = "kwin"; Object.assign(cv.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" }); document.body.appendChild(cv);
      const kf = [{ clipPath: from }, { clipPath: to }], o = { duration: DW, easing: IE, delay: j * 110, fill: "backwards" };
      try { anims.push(el.animate(kf, o)); anims.push(cv.animate(kf, { ...o, fill: "both" })); anims.push(cv.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, delay: j * 110 + DW * 0.8, easing: "ease-out", fill: "forwards" })); } catch (e) {}
      setTimeout(() => cv.remove(), j * 110 + DW + 500);
      if (!p) return; let D; try { D = p.series.data().slice(); } catch (e) { return; } const ts = p.chart.timeScale(), lr = ts.getVisibleLogicalRange(); if (!lr || D.length < 3) { try { p.series.applyOptions({ visible: true }); } catch (e) {} return; }
      const s0 = Math.max(0, Math.min(D.length - 1, Math.floor(lr.from))), s1 = D.length, ps = p.chart.priceScale("right"), auto = ps.options().autoScale, shift = ts.options().shiftVisibleRangeOnNewBar;
      try { ps.applyOptions({ autoScale: false }); ts.applyOptions({ shiftVisibleRangeOnNewBar: false }); p.series.setData(D.slice(0, s0 + 1)); ts.setVisibleLogicalRange(lr); p.series.applyOptions({ visible: true }); } catch (e) {}
      let k = s0 + 1; p._lim = k; const t0 = performance.now() + j * 110;
      const step = (now) => { if (ended) return; const u = Math.max(0, Math.min(1, (now - t0) / CW)), want = s0 + 1 + Math.round(inExpo(u) * (s1 - s0 - 1));
        while (k < want) { try { p.series.update(D[k]); } catch (e) {} k++; } p._lim = k; if (u < 1) requestAnimationFrame(step); else done(); };
      const done = () => { if (p._done) return; p._done = 1; try { if (k < s1) p.series.setData(D); ts.setVisibleLogicalRange(lr); ps.applyOptions({ autoScale: auto }); ts.applyOptions({ shiftVisibleRangeOnNewBar: shift }); } catch (e) {} p._lim = undefined; try { repaintAll(); } catch (e) {} };
      p._done = 0; p._fin = done; window.__kfill = 1; requestAnimationFrame(step); });
    try { sfx("sheet"); } catch (e) {} setTimeout(finish, CW + pz.length * 110 + 200); }, tc);
  setTimeout(() => { if (!ended) finish(); }, 9000);
}
function runBuild(full, T) { const W = innerWidth, H = innerHeight, D = Math.min(devicePixelRatio || 1, 2), cv = document.createElement("canvas"); cv.id = "kbuild";
  Object.assign(cv.style, { left: "0px", top: "0px", width: W + "px", height: H + "px" }); cv.width = W * D; cv.height = H * D; document.body.appendChild(cv); const g = cv.getContext("2d"); g.scale(D, D);
  const L = [];
  T.forEach((t) => { const r = t.el.getBoundingClientRect(); L.push({ k: "rect", el: t.el, prev: t.prev, x: r.left + 0.5, y: r.top + 0.5, w: r.width - 1, h: r.height - 1, z: t.z }); });
  panes.forEach((p) => { const r = p.el.getBoundingClientRect(); let aw = 62; try { aw = p.chart.priceScale("right").width() || 62; } catch (e) {}
    L.push({ k: "line", x: r.right - aw, y: r.top + 2, w: 0, h: r.height - 4, z: 1.5 }, { k: "line", x: r.left + 2, y: r.bottom - 26, w: r.width - 4, h: 0, z: 1.5 });
    for (let i = 1; i <= 4; i++) L.push({ k: "line", x: r.left + 4, y: r.top + (r.height - 26) * i / 5, w: r.width - aw - 8, h: 0, z: 1.6, dash: 1 }); });
  L.forEach((l) => { l.r = Math.random(); l.per = l.k === "line" ? Math.abs(l.w) + Math.abs(l.h) : 2 * (l.w + l.h); l.p = 0; });
  L.sort((a, b) => Math.floor(a.z) - Math.floor(b.z) || a.r - b.r);
  const COL = ["#ff5a6e", "#48d6ff", "#8b5cf6", "#46e08c", "#ffd24a", "#4b7bff", "#ff8a3d", "#e86bff"], NA = full ? 24 : 12, TB = full ? 2.4 : 0.9;
  const A = Array.from({ length: NA }, (_, i) => { const e = i % 4; return { x: e === 0 ? -20 : e === 1 ? W + 20 : Math.random() * W, y: e === 2 ? -20 : e === 3 ? H + 20 : Math.random() * H, vx: 0, vy: 0, c: COL[i % COL.length], job: null, ph: Math.random() * 6.28, h: 0, ex: 0, ey: 0 }; });
  const per = Math.max(0.06, Math.min(0.32, (TB * 0.7 * NA) / Math.max(1, L.length)));
  let qi = 0, done = 0, t0 = performance.now(), last = t0, phase = "build", play = null, skip = false, awayT = 0;
  const ptAt = (l, u) => { if (l.k === "line") return [l.x + l.w * u, l.y + l.h * u]; let d = u * l.per; if (d < l.w) return [l.x + d, l.y]; d -= l.w; if (d < l.h) return [l.x + l.w, l.y + d]; d -= l.h; if (d < l.w) return [l.x + l.w - d, l.y + l.h]; d -= l.w; return [l.x, l.y + l.h - d]; };
  const stroke = (l, a) => { if (a <= 0.01) return; g.globalAlpha = a; g.beginPath(); g.setLineDash(l.dash ? [4, 5] : []);
    if (l.k === "line") { const q = ptAt(l, l.p); g.moveTo(l.x, l.y); g.lineTo(q[0], q[1]); }
    else { g.moveTo(l.x, l.y); const d = l.p * l.per, cs = [[l.w, l.x + l.w, l.y], [l.w + l.h, l.x + l.w, l.y + l.h], [2 * l.w + l.h, l.x, l.y + l.h], [l.per, l.x, l.y]];
      for (const c of cs) { if (d >= c[0]) g.lineTo(c[1], c[2]); else { const q = ptAt(l, l.p); g.lineTo(q[0], q[1]); break; } } }
    g.stroke(); };
  const reveal = (l) => { if (!l.el) return; const el = l.el; el.style.transition = "opacity .2s ease"; el.style.opacity = l.prev || ""; setTimeout(() => { el.style.transition = ""; }, 260); };
  const cursor = (a) => { g.save(); g.translate(a.x, a.y); g.rotate(a.h); g.globalAlpha = 1; g.shadowColor = a.c; g.shadowBlur = 8; g.fillStyle = a.c; g.strokeStyle = "rgba(255,255,255,.85)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 13); g.lineTo(3.6, 9.6); g.lineTo(6.4, 15); g.lineTo(8.4, 14); g.lineTo(5.8, 8.8); g.lineTo(10.4, 8.6); g.closePath(); g.fill(); g.shadowBlur = 0; g.stroke(); g.restore(); };
  const pill = (x, y, txt) => { g.font = "600 9px Geist,sans-serif"; const w = g.measureText(txt).width + 8; g.globalAlpha = 0.95; g.fillStyle = "#2f5bff"; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, 13, 3); else g.rect(x, y, w, 13); g.fill(); g.fillStyle = "#fff"; g.fillText(txt, x + 4, y + 9.5); };
  const startPlay = () => { phase = "play";
    play = { t: performance.now(), dur: full ? 1300 : 800, P: panes.map((p) => { const o = { p };
      try { o.data = p.series.data().slice(); const ts = p.chart.timeScale(); o.lr = ts.getVisibleLogicalRange(); o.ps = p.chart.priceScale("right"); o.auto = o.ps.options().autoScale; o.ps.applyOptions({ autoScale: false });
        o.a = Math.max(0, Math.floor(o.lr ? o.lr.from : 0)); o.sh = ts.options().shiftVisibleRangeOnNewBar; ts.applyOptions({ shiftVisibleRangeOnNewBar: false }); p.series.setData(o.data.slice(0, o.a)); p.series.applyOptions({ visible: true }); if (o.lr) ts.setVisibleLogicalRange(o.lr); } catch (e) { o.bad = 1; }
      return o; }) };
    A.forEach((a) => { const ang = Math.atan2(a.y - H / 2, a.x - W / 2); a.ex = W / 2 + Math.cos(ang) * (W + H); a.ey = H / 2 + Math.sin(ang) * (W + H); a.job = null; }); };
  const endPlay = () => { if (!play) return; play.P.forEach((o) => { try { if (o.sh != null) o.p.chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: o.sh }); if (!o.bad) { if (o.n !== o.data.length) o.p.series.setData(o.data); if (o.lr) o.p.chart.timeScale().setVisibleLogicalRange(o.lr); o.ps.applyOptions({ autoScale: o.auto }); } } catch (e) {} try { o.p.series.applyOptions({ visible: true }); } catch (e) {} }); play = null; };
  const onSkip = () => { skip = true; };
  const finish = () => { L.forEach((l) => { if (!l.done) { l.done = true; l.p = 1; reveal(l); } }); T.forEach((t) => { if (t.el.style.opacity === "0") t.el.style.opacity = t.prev || ""; });
    if (phase === "build") startPlay(); endPlay(); panes.forEach((p) => { try { p.series.applyOptions({ visible: true }); } catch (e) {} });
    cv.style.opacity = "0"; setTimeout(() => { cv.remove(); dispatchEvent(new Event("kz-built")); }, 300); removeEventListener("pointerdown", onSkip, true); };
  addEventListener("pointerdown", onSkip, true);
  const guard = setTimeout(() => { skip = true; }, 10000);
  const fr = () => { const now = performance.now(), t = (now - t0) / 1000, dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
    if (skip) { clearTimeout(guard); finish(); return; }
    for (const a of A) {
      if (phase === "build" && !a.job && qi < L.length) { a.job = L[qi++]; a.mv = true; }
      let tx, ty;
      if (phase !== "build") { tx = a.ex; ty = a.ey; }
      else if (a.job) { const q = a.mv ? ptAt(a.job, 0) : ptAt(a.job, a.job.p); tx = q[0]; ty = q[1]; }
      else { tx = a.x + Math.cos(a.ph + t * 2) * 60; ty = a.y + Math.sin(a.ph * 1.3 + t * 2) * 60; }
      const dx = tx - a.x, dy = ty - a.y, dd = Math.hypot(dx, dy) || 1, sp = phase !== "build" ? 900 : a.mv ? 1500 : 500, wob = Math.sin(t * 9 + a.ph) * (a.mv ? 0.35 : 0.2);
      const ux = dx / dd, uy = dy / dd, wx = ux - uy * wob, wy = uy + ux * wob; a.vx += (wx * sp - a.vx) * Math.min(1, dt * 9); a.vy += (wy * sp - a.vy) * Math.min(1, dt * 9);
      if (phase === "build" && a.job && !a.mv) { a.job.p = Math.min(1, a.job.p + dt / per); const q = ptAt(a.job, a.job.p); a.x = q[0]; a.y = q[1];
        if (a.job.p >= 1) { a.job.done = true; a.job.dt = t; reveal(a.job); done++; a.job = null; } }
      else { const st = Math.min(dd, Math.hypot(a.vx, a.vy) * dt); a.x += ux * st + (wx - ux) * st * 0.4; a.y += uy * st + (wy - uy) * st * 0.4; if (a.mv && dd < 6) a.mv = false; }
      if (Math.hypot(a.vx, a.vy) > 5) a.h = Math.atan2(a.vy, a.vx) - Math.PI / 2 + 0.5; }
    if (phase === "build" && t > TB + 1.4) L.forEach((l) => { if (!l.done) { l.p = Math.min(1, l.p + dt * 4); if (l.p >= 1) { l.done = true; l.dt = t; reveal(l); done++; } } });
    if (phase === "build" && done >= L.length) startPlay();
    if (phase === "play" && play) { const k = Math.min(1, (performance.now() - play.t) / play.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      play.P.forEach((o) => { if (o.bad) return; try { const n = Math.round(o.a + (o.data.length - o.a) * e), from = o.n ?? o.a; if (n > from) { for (let i = from; i < n; i++) o.p.series.update(o.data[i]); o.n = n; } } catch (er) { o.bad = 1; } /* KING_SMOOTHEND: append with update() instead of setData every frame */ });
      if (k >= 1) { endPlay(); phase = "away"; awayT = t; } }
    g.clearRect(0, 0, W, H); g.lineWidth = 1.2; g.strokeStyle = "#5b7cff"; g.shadowColor = "#3b5bff"; g.shadowBlur = 6;
    for (const l of L) if (l.p > 0) stroke(l, l.done ? Math.max(0, 1 - (t - l.dt) / 0.6) * 0.9 : 1);
    g.shadowBlur = 0; for (const a of A) if (a.job && !a.mv) pill(a.x + 10, a.y + 10, Math.round(a.job.w || a.job.per) + " × " + Math.round(a.job.h || 1));
    for (const a of A) cursor(a);
    const bw = 300, bx = W / 2 - bw / 2, by = H - 52; g.globalAlpha = phase === "away" ? Math.max(0, 1 - (t - awayT) * 2) : Math.min(1, t * 4);
    g.fillStyle = "rgba(14,14,20,.9)"; g.strokeStyle = "rgba(255,255,255,.12)"; g.beginPath(); if (g.roundRect) g.roundRect(bx, by, bw, 30, 9); else g.rect(bx, by, bw, 30); g.fill(); g.stroke();
    COL.slice(0, 5).forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(bx + 16 + i * 9, by + 15, 4.5, 0, 6.29); g.fill(); });
    g.fillStyle = "#e8e6f2"; g.font = "600 11px Geist,sans-serif"; g.fillText(NA + " agents", bx + 66, by + 19); g.fillStyle = "#8d89a3"; g.fillText(phase === "build" ? done + " / " + L.length + " layers" : "playing candles", bx + 130, by + 19);
    g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(bx + 222, by + 13.5, 64, 3); g.fillStyle = "#8b5cf6"; g.fillRect(bx + 222, by + 13.5, 64 * (phase === "build" ? done / Math.max(1, L.length) : 1), 3); g.globalAlpha = 1;
    if (phase === "away" && (A.every((a) => a.x < -30 || a.x > W + 30 || a.y < -30 || a.y > H + 30) || t > awayT + 3)) { clearTimeout(guard); finish(); return; }
    requestAnimationFrame(fr); };
  requestAnimationFrame(fr); }
/* ---------------- KAIROS OS Beta: welcome cinematic (first time you're let in) + onboarding tour ---------------- */
function wAudio() { try { const ac = new (window.AudioContext || window.webkitAudioContext)(), M = ac.createGain(); M.gain.value = 0.9; M.connect(ac.destination);
  const len = ac.sampleRate * 3, ir = ac.createBuffer(2, len, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4); }
  const V = ac.createConvolver(); V.buffer = ir; const vg = ac.createGain(); vg.gain.value = 0.5; V.connect(vg); vg.connect(M); return { ac, M, V }; } catch (e) { return null; } }
function wTone(A, f, t0, dur, vol, type = "sine") { const o = A.ac.createOscillator(), g = A.ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); o.connect(g); g.connect(A.M); g.connect(A.V); o.start(t0); o.stop(t0 + dur + 0.05); }
function wScore(A) { const ac = A.ac, t = ac.currentTime + 0.05;
  [329.63, 392, 440].forEach((f, k) => wTone(A, f, t + 0.15 + k * 0.32, 1.6, 0.045, "triangle"));   // "Welcome to…"
  const n = ac.createBufferSource(), nb = ac.createBuffer(1, ac.sampleRate * 2.4, ac.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; n.buffer = nb;   // riser into the pause
  const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 6; bp.frequency.setValueAtTime(300, t + 1.4); bp.frequency.exponentialRampToValueAtTime(5000, t + 3.5); const ng = ac.createGain(); ng.gain.setValueAtTime(0, t + 1.4); ng.gain.linearRampToValueAtTime(0.14, t + 3.4); ng.gain.linearRampToValueAtTime(0, t + 3.55);
  n.connect(bp); bp.connect(ng); ng.connect(A.M); n.start(t + 1.4); n.stop(t + 3.8);
  const T = t + 3.6, b = ac.createOscillator(), bg = ac.createGain(); b.frequency.setValueAtTime(130, T); b.frequency.exponentialRampToValueAtTime(34, T + 1.3); bg.gain.setValueAtTime(0, T); bg.gain.linearRampToValueAtTime(0.7, T + 0.02); bg.gain.exponentialRampToValueAtTime(0.001, T + 2.4); b.connect(bg); bg.connect(A.M); b.start(T); b.stop(T + 2.5);   // the drop
  [110, 164.81, 220, 277.18, 329.63, 440].forEach((f, k) => { const o = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = k % 2 ? 8 : -8; lp.type = "lowpass"; lp.frequency.setValueAtTime(400, T); lp.frequency.linearRampToValueAtTime(2400, T + 1.5); lp.frequency.linearRampToValueAtTime(600, T + 5); g.gain.setValueAtTime(0, T); g.gain.linearRampToValueAtTime(0.024, T + 0.5); g.gain.exponentialRampToValueAtTime(0.0005, T + 6.5); o.connect(lp); lp.connect(g); g.connect(A.M); g.connect(A.V); o.start(T); o.stop(T + 6.6); });
  [523.25, 659.25, 783.99, 1046.5].forEach((f, k) => wTone(A, f, T + 1.1 + k * 0.09, 1.4, 0.03));   // sparkle as BETA lands
}
function welcomeIntro(force) { if (document.getElementById("welcome")) return; const el = document.createElement("div"); el.id = "welcome"; const V094 = force === true; if (V094) el.className = "w094";   // KING_INTRO094: the Settings replay = the Beta v0.9.4 intro as it shipped (old K, purple field, no drift car)
  let nm = esc(((me && me.name) || (user && user.email) || "").split(/[@ ]/)[0]); if (/^(you|demo|guest|user)$/i.test(nm)) nm = "";   // KING_WELNAME (Nov 24): no "You, you're in."
  el.innerHTML = `<canvas class="wfield"></canvas><div class="wgate"><div class="wring"><i></i><i></i><i></i><img src="${V094 ? "brand/v094/icon.svg" : "icon.svg"}" alt=""></div><b>${nm ? nm.charAt(0).toUpperCase() + nm.slice(1) + ", you're in." : "You're in."}</b><button class="primary" id="w-go">Enter KAIROS</button><span>Sound on 🔊</span></div>
    <div class="wstage"><div class="wwel">${"Welcome to".split("").map((c, i) => `<span style="--d:${i * 0.06}s">${c === " " ? "&nbsp;" : c}</span>`).join("")}<em>…</em></div><img class="wlock" src="brand/kairos-intro.svg?w=${Date.now()}" alt="KAIROS OS Beta"><div class="wtag">Every session, back on the screen.</div><div class="wcta"><button class="primary" id="w-tour">Show me around</button>${V094 ? '<button class="ghost" id="w-skip">Skip the tour</button>' : ""}</div></div>`;
  document.body.appendChild(el); wField(el.querySelector(".wfield")); if (!V094) window.kFlowBusy = true;
  const done = () => { prefs.welcomed = APP_VERSION; savePrefs(); el.classList.add("out"); setTimeout(() => { el.remove(); if (!V094) kFlowTour(); else setTimeout(() => profileSetup(), 400); }, 900); };   // KING_FLOW2: car -> tour -> setup   // KING_PROFILE: right after the welcome
  el.querySelector("#w-go").onclick = () => { const A = wAudio(); if (A && prefs.sound !== false) { A.ac.resume(); wScore(A); } el.classList.add("play");
    const RV = !!window.kReveal && !navigator.webdriver && !V094;
    setTimeout(() => el.classList.add("drop"), 3600); setTimeout(() => { const img = el.querySelector(".wlock"); if (RV) { img.style.display = "none"; kReveal(el, { sound: A && prefs.sound !== false ? A.ac : null }); } else img.src = "brand/kairos-intro.svg?d=" + Date.now(); }, 3600); setTimeout(() => el.classList.add("cta"), RV ? 8900 : 6200); };
  if (el.querySelector("#w-skip")) el.querySelector("#w-skip").onclick = done; /* KING_NOSKIP (King, Nov 28): 1.0 has no skip, the tour always plays once */ el.querySelector("#w-tour").onclick = () => { done(); if (V094) setTimeout(tour, 500); }; }   // KING_ONETOUR: in 1.0, done() -> kFlowTour plays the 1.0 tour when due, else goes on to setup
function wFieldCol(a) { if (!document.body.classList.contains("ui2") || document.querySelector("#welcome.w094")) return `rgba(185,140,255,${a})`; if (!wFieldCol.c) { const d = document.createElement("i"); d.style.color = getComputedStyle(document.body).getPropertyValue("--ink") || "#888"; document.body.appendChild(d); wFieldCol.c = getComputedStyle(d).color.match(/[\d.]+/g).slice(0, 3).join(","); d.remove(); setTimeout(() => (wFieldCol.c = null), 4000); } return `rgba(${wFieldCol.c},${a})`; }
function wField(cv) { const g = cv.getContext("2d"), D = Math.min(devicePixelRatio || 1, 2); let W, H, T = 0; const rs = () => { W = cv.width = innerWidth * D; H = cv.height = innerHeight * D; }; rs(); addEventListener("resize", rs);
  const fr = () => { if (!cv.isConnected) return; T += 0.004; g.clearRect(0, 0, W, H); const L = 36;
    for (let i = 0; i < L; i++) { const b = i / (L - 1), y0 = H * (0.08 + b * 0.92), a = 0.04 + 0.16 * Math.sin(Math.PI * b) ** 2; g.beginPath();
      for (let x = 0; x <= W + 12; x += 12 * D) { const u = x / W, y = y0 + Math.sin(u * 6 + T * 3 + b * 4) * 14 * D + Math.sin(u * 2.2 - T * 1.7 + b * 9) * 22 * D; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.strokeStyle = wFieldCol(a); g.lineWidth = D * 0.8; g.stroke(); } requestAnimationFrame(fr); }; requestAnimationFrame(fr); }

/* KING_ONETOUR (King, Nov 28: "why is it doing this tour on 1.0?"): in 1.x every "show me the tour" opens the 1.0 tour; the old 13-step tour only plays inside the Beta 0.9.4 replay. */
function kTour() { if (kRel1() && typeof releaseTour === "function") { view("trade"); return releaseTour(null, () => {}); } view("trade"); setTimeout(tour, 300); }
/* onboarding tour: spotlight each real control, one short line each */
const TOUR = [
  { sel: "#choosedates", t: "Pick any day", d: "Five years of real NQ and ES. Pick a date (or hit the dice for a mystery day) and it loads itself." },
  { sel: "#play", t: "Replay it", d: "Play, pause, or step one bar at a time. Nothing from the future shows until it happens. 120x means two minutes of market every second, on every timeframe down to 15 seconds." },
  { sel: "#pad", t: "Trade it like it's live", d: "Buy, sell, join bid/ask, brackets, breakeven. Hotkeys B and S work too. Prop rules (daily loss, drawdown) are on." },
  { sel: "#laybtn", t: "Two charts, both tradable", d: "Split the screen, put NQ on one and ES on the other, and click a chart to trade it. Save layouts you like." },
  { sel: "#indbtn", t: "Your tools", d: "Levels, sessions, FVGs and order blocks, SMT on both charts, manipulation and AMD, news colored by impact. Each one has a gear for its own settings." },
  { sel: "#tools", t: "Draw on it", d: "Lines, boxes, fibs, channels, pitchforks, long/short positions. Double-click a tool for its other versions, right-click it to star it, and drag the bar anywhere." },
  { sel: "#chkbtn", t: "Checklist", d: "Pick a strategy and tick the rules you actually see before you enter. Stats shows whether your A+ setups really pay." },
  { sel: "#mediabtn", t: "Media dock", d: "Reese's whole video library, plus your own Spotify and YouTube, floating next to the chart." },
  { sel: "#chartsetbtn", t: "Your chart, your colors", d: "Pick a chart theme (yours is already on) or set every color, line and label yourself. Save it as a template to switch in one tap." },
  { sel: '[data-view="tj"]', t: "Journal", d: "Every trade you journal lands on a calendar. Click a day to see its entries, sort them, and add notes. Your backtest calendar lives in Stats." },   // KING_TOURJ (Nov 24): the old journal tab moved into Stats
  { sel: '[data-view="learn"]', t: "Learn", d: "Reese's real trades (every one, from day one), plus take-or-fade drills and daily practice built from your mistakes." },
  { sel: '[data-view="friends"]', t: "The group", d: "Leaderboard, chat, shared trades, notes and everyone's recent sessions." },
  { sel: '[data-view="settings"]', t: "Make it yours", d: "Themes, hotkeys, and your own sounds for take profits and stop-outs. Found a bug? The fix box goes straight to the build queue." }];
function tour(i = 0) { document.querySelectorAll(".tourbox,.tourspot").forEach((x) => x.remove()); if (i >= TOUR.length) { prefs.toured = APP_VERSION; savePrefs(); toast("You're set. Have fun."); return setTimeout(dlPrompt, 900); }
  view("trade"); const s = TOUR[i], el = document.querySelector(s.sel); if (!el || !el.getClientRects().length) return tour(i + 1); /* KING_FLAT: fixed elements (the order pad) have no offsetParent */ try { el.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) {} const r = el.getBoundingClientRect();   // KING_TOURFIX: on phones the toolbar scrolls sideways, bring the control into view first
  const sp = document.createElement("div"); sp.className = "tourspot"; Object.assign(sp.style, { left: r.left - 6 + "px", top: r.top - 6 + "px", width: r.width + 12 + "px", height: r.height + 12 + "px" }); document.body.appendChild(sp);
  const bx = document.createElement("div"); bx.className = "tourbox"; bx.innerHTML = `<div class="tk">${i + 1} / ${TOUR.length}</div><b>${s.t}</b><p>${s.d}</p><div class="tdots">${TOUR.map((_, k) => `<i class="${k === i ? "on" : k < i ? "done" : ""}"></i>`).join("")}</div><div class="tb2"><button class="ghost small" data-t="x">Skip</button>${i ? '<button class="small" data-t="b">Back</button>' : ""}<button class="primary small" data-t="n">${i === TOUR.length - 1 ? "Done" : "Next"}</button></div>`;
  document.body.appendChild(bx); const bw = 320, bh = bx.offsetHeight || 190; let x = r.right + 16, y = r.top; if (x + bw > innerWidth - 10) x = Math.max(10, r.left - bw - 16); if (x < 10 || r.width > innerWidth * 0.5) { x = Math.min(innerWidth - bw - 10, Math.max(10, r.left)); y = r.bottom + 14; } if (y + bh > innerHeight - 10) y = Math.max(10, r.top - bh - 14);
  if (innerWidth < bw + 40) { bx.style.width = innerWidth - 20 + "px"; x = 10; y = r.bottom + 14 + bh > innerHeight - 10 ? Math.max(10, r.top - bh - 14) : r.bottom + 14; }   // KING_TOURPHONE: full-width card on phones
  x = Math.min(Math.max(10, x), innerWidth - Math.min(bw, innerWidth - 20) - 10); y = Math.min(Math.max(10, y), innerHeight - bh - 10);
  { const cw = Math.min(bw, innerWidth - 20); if (x < r.right + 6 && x + cw > r.left - 6 && y < r.bottom + 6 && y + bh > r.top - 6) { y = r.bottom + 14 + bh <= innerHeight - 10 ? r.bottom + 14 : Math.max(10, r.top - bh - 14); } }   // KING_TOURFIX: the card never covers the control it points at
  Object.assign(bx.style, { left: x + "px", top: y + "px" }); try { tone("click"); } catch (e) {}
  bx.onclick = (e) => { const b = e.target.closest("[data-t]"); if (!b) return; if (b.dataset.t === "n") tour(i + 1); else if (b.dataset.t === "b") tour(i - 1); else { document.querySelectorAll(".tourbox,.tourspot").forEach((x) => x.remove()); prefs.toured = APP_VERSION; savePrefs(); } }; }
/* ---------------- trade sounds (your own clips) + fun effects: price running to your target/stop, take profit, stop-out ---------------- */
const FX_SLOTS = { run_tp: "Running toward take profit", run_sl: "Running toward your stop", hit_tp: "Take profit hit", hit_sl: "Stopped out" };
const fxDB = () => new Promise((ok, no) => { const r = indexedDB.open("kairos-fx", 1); r.onupgradeneeded = () => r.result.createObjectStore("clips"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function fxGet(k) { try { const db = await fxDB(); return await new Promise((ok) => { const q = db.transaction("clips").objectStore("clips").get(k); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch (e) { return null; } }
async function fxPut(k, v) { const db = await fxDB(); return new Promise((ok, no) => { const tx = db.transaction("clips", "readwrite"); v ? tx.objectStore("clips").put(v, k) : tx.objectStore("clips").delete(k); tx.oncomplete = ok; tx.onerror = () => no(tx.error); }); }
const fxCfg = () => (prefs.fx = prefs.fx || { on: true, runPct: 60, slots: {} });
let fxAudio = null, fxHave = {};
async function fxLoadHave() { for (const k of Object.keys(FX_SLOTS)) fxHave[k] = !!(await fxGet(k)); }
async function fxPlay(k) { const C = fxCfg(), s = C.slots[k] || {}; const rec = await fxGet(k); if (!rec || prefs.sound === false) return false;
  try { if (fxAudio) { fxAudio.pause(); URL.revokeObjectURL(fxAudio.src); } const a = new Audio(URL.createObjectURL(rec.blob)); fxAudio = a; const vol = Math.min(1, ((prefs.vol ?? 60) / 100) * ((s.vol ?? 100) / 100)); a.volume = vol;
    a.currentTime = Math.max(0, +s.start || 0); await a.play(); const len = Math.max(0.5, +s.len || 8);
    setTimeout(() => { if (fxAudio !== a) return; const t0 = Date.now(), f = setInterval(() => { const p = (Date.now() - t0) / 400; a.volume = Math.max(0, vol * (1 - p)); if (p >= 1) { clearInterval(f); a.pause(); } }, 40); }, len * 1000 - 400); return true; } catch (e) { return false; } }
function fxLayer() { let L = document.getElementById("fxl"); if (!L) { L = document.createElement("div"); L.id = "fxl"; L.innerHTML = '<canvas></canvas><div class="fxv"></div><div class="fxt"></div>'; document.body.appendChild(L); } return L; }
function fxBurst(win, amt) { if (fxCfg().on === false) return; const L = fxLayer(), cv = L.querySelector("canvas"), g = cv.getContext("2d"), D = Math.min(devicePixelRatio || 1, 2); cv.width = innerWidth * D; cv.height = innerHeight * D;
  L.className = win ? "win" : "loss"; void L.offsetWidth; L.classList.add("go"); const t = L.querySelector(".fxt"); t.textContent = (win ? "+" : "−") + money(Math.abs(amt)).replace("-", ""); 
  if (!win) { document.body.classList.add("fxshake"); setTimeout(() => document.body.classList.remove("fxshake"), 450); }
  const P = [], cx = innerWidth / 2 * D, cy = innerHeight * 0.45 * D, cols = win ? ["#4ade80", "#b98cff", "#f5c542", "#e4d6ff"] : ["#f87171", "#7f1d1d", "#fda4af"];
  for (let i = 0; i < (win ? 160 : 60); i++) { const a = Math.random() * 6.283, v = (win ? 6 + Math.random() * 14 : 2 + Math.random() * 6) * D; P.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (win ? 6 * D : -2 * D), r: (2 + Math.random() * 4) * D, c: cols[i % cols.length], s: Math.random() * 6, life: 1 }); }
  const fr = () => { g.clearRect(0, 0, cv.width, cv.height); let alive = 0; for (const p of P) { if (p.life <= 0) continue; alive++; p.vy += (win ? 0.35 : 0.5) * D; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.life -= 0.012; p.s += 0.2;
      g.globalAlpha = Math.max(0, p.life); g.fillStyle = p.c; g.save(); g.translate(p.x, p.y); g.rotate(p.s); g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); g.restore(); } g.globalAlpha = 1; if (alive) requestAnimationFrame(fr); else g.clearRect(0, 0, cv.width, cv.height); };
  requestAnimationFrame(fr); setTimeout(() => L.classList.remove("go"), 1900); }
function fxRun(toTp) { if (fxCfg().on === false) return; const L = fxLayer(); L.className = toTp ? "runtp" : "runsl"; void L.offsetWidth; L.classList.add("go"); setTimeout(() => L.classList.remove("go"), 2600); }
async function fxEvent(kind, amt) { if (kind === "hit_tp" || kind === "hit_sl") fxBurst(kind === "hit_tp", amt); else fxRun(kind === "run_tp"); return fxPlay(kind); }
function fxTick() { if (!pos.qty || (fxCfg().on === false && !Object.values(fxHave).some(Boolean))) return; const d = Math.sign(pos.qty), lp = last(); if (lp == null) return;
  const tp = pos.tp ?? pos.avg + d * (prefs.tpPts || 20), sl = pos.sl ?? pos.avg - d * (prefs.slPts || 10), th = (fxCfg().runPct || 60) / 100;
  const toTp = ((lp - pos.avg) * d) / Math.max(TICK, Math.abs(tp - pos.avg)), toSl = ((pos.avg - lp) * d) / Math.max(TICK, Math.abs(pos.avg - sl));
  pos.fxr = pos.fxr || {}; if (toTp >= th && !pos.fxr.tp) { pos.fxr.tp = 1; fxEvent("run_tp"); } else if (toSl >= th && !pos.fxr.sl) { pos.fxr.sl = 1; fxEvent("run_sl"); } }
function fxUI() { const box = $("s-fx"); if (!box) return; const C = fxCfg();
  box.innerHTML = Object.entries(FX_SLOTS).map(([k, n]) => { const s = C.slots[k] || {}; return `<div class="fxrow"><b>${n}</b><span class="tiny muted">${fxHave[k] ? "🎵 " + esc(s.name || "your clip") : "No clip"}</span>
    <label class="tiny">Start (s)<input type="number" min="0" step="0.5" value="${s.start || 0}" data-fxs="${k}"></label><label class="tiny">Length (s)<input type="number" min="0.5" max="30" step="0.5" value="${s.len || 8}" data-fxl="${k}"></label>
    <label class="small ghost fxup">Upload<input type="file" accept="audio/*,video/mp4" data-fxu="${k}" hidden></label><button class="small" data-fxp="${k}" ${fxHave[k] ? "" : "disabled"}>▶</button><button class="small ghost" data-fxx="${k}" ${fxHave[k] ? "" : "disabled"}>×</button></div>`; }).join("")
    + `<div class="row2"><label class="ck"><input type="checkbox" id="fx-on" ${C.on !== false ? "checked" : ""}> Effects (confetti on take profit, shake on a stop, glow while it runs)</label><label class="tiny">"Running" fires at<input type="number" id="fx-pct" min="20" max="95" step="5" value="${C.runPct || 60}">% of the way</label></div>`; }
const KZ_VIEW0 = (() => { try { return sessionStorage.getItem("kz-view"); } catch (e) { return null; } })();   // KING_SAMESCREEN: read before boot can change it
let bootP = null, bootAgain = false;   // KING_RESUME: signing in could start the page twice at once (two sessions on every open)
function boot() { if (bootP) { bootAgain = true; return bootP; } bootP = boot1().finally(() => { bootP = null; const again = bootAgain && !user; bootAgain = false; if (again) return boot(); }); return bootP; }
/* KING_SYMREPAIR (King, Dec 28: "it loads ES and MES by default"): before Dec 2 a loaded date could write ES into the left chart, and that got saved. The leftover pair
   ES + MES goes back to MNQ + MES once, also inside saved templates. Any other pair, and anything picked afterwards, is left alone. */
function symRepair() { if (prefs.symFix1228) return; prefs.symFix1228 = 1; const fix = (o) => { if (!o || !Array.isArray(o.syms) || o.syms[0] !== "ES" || o.syms[1] !== "MES") return; o.syms[0] = "MNQ"; for (const k of ["sym", "lastSym"]) if (o[k] === "ES") o[k] = "MNQ"; };
  fix(prefs); (Array.isArray(prefs.templates) ? prefs.templates : []).forEach((t) => fix(t && t.data)); savePrefs(); }
async function boot1() {
  if (DEMO) { user = { id: "demo", email: "demo" }; const d = document.createElement("div"); d.className = "demo"; d.textContent = "DEMO · made-up prices · nothing is saved"; document.body.appendChild(d); }
  else {
    if (/[?&]freshrun=1\b/.test(location.search) && !sessionStorage.getItem("kz-freshrun")) { sessionStorage.setItem("kz-freshrun", "1"); try { await sb.auth.signOut({ scope: "local" }); } catch (e) {} }   // KING_FRESHRUN: start the test run signed out
    if (window.KZ_HANDOFF && window.KZ_HANDOFF.rt && !(await sb.auth.getSession()).data.session) { try { await sb.auth.refreshSession({ refresh_token: window.KZ_HANDOFF.rt }); } catch (e) {} window.KZ_HANDOFF.rt = null; }   // KING_HANDOFF: signed in on this device before
    const { data: { session } } = await sb.auth.getSession(); if (!session) { try { const em = (window.KZ_HANDOFF && window.KZ_HANDOFF.em) || localStorage.getItem("kz-email"); if (em && !$("a-email").value) $("a-email").value = em; } catch (e) {} $("auth").classList.remove("hidden"); $("app").classList.add("hidden"); authReveal(); return; }
    user = session.user; try { localStorage.setItem("kz-email", user.email || ""); } catch (e) {} const { data: okm } = await sb.rpc("is_member");
    if (!okm) { const { data: wl } = await sb.rpc("waitlisted"); if (wl) { location.href = "invite.html?in=1"; return; } $("auth").classList.remove("hidden"); $("a-msg").textContent = "Signed in as " + user.email + ", but this email isn't on the invite list yet. Ask King to add you."; return; }
    isAdmin = !!(await sb.rpc("is_admin")).data; $("vt-admin").classList.toggle("hidden", !isAdmin);
    const { data: fs } = await sb.from("features").select("key,enabled"); (fs || []).forEach((f) => (features[f.key] = f.enabled)); await loadPrefs();
  }
  try { if (!prefs.def1128 && !DEMO) { prefs.def1128 = 1; prefs.autoBr = false; savePrefs(); } } catch (e) {}   // KING_NOAUTOBR (King, Nov 28): Scalp entries no longer come with a stop/target on their own (turn it back on: right-click the pad)
  try { defaults1122(); symRepair(); if ($("speed")) $("speed").value = prefs.spd || "60"; if ((prefs.syms || [])[0]) $("sym").value = prefs.syms[0]; [["o-slon", prefs.ordSl], ["o-tpon", prefs.ordTp]].forEach(([i, v]) => { const c = $(i); if (c) { c.checked = !!v; c.onchange && c.onchange(); } }); } catch (e) {}
  $("auth").classList.add("hidden"); $("app").classList.remove("hidden");
  try { sameScreen(); } catch (e) {}
  setTimeout(() => document.documentElement.classList.remove("kprebuild"), prefs.chartfx === false ? 0 : 7000);
  if (features.journal === false) document.querySelector('[data-view="journal"]').classList.add("hidden"); if (features.dom === false) $("m-dom").classList.add("hidden");
  if (features.drawings === false) document.querySelectorAll("[data-tool]").forEach((b) => !["cursor", "cross"].includes(b.dataset.tool) && b.classList.add("hidden"));
  if (features.multichart === false) { prefs.layout = "1"; $("laybtn").classList.add("hidden"); } if (features.notion === false) $("notioncard").classList.add("hidden");
  $("avatar").textContent = (user.email || "?")[0]; $("avatar").title = user.email;
  document.body.classList.toggle("glass", prefs.glass !== false && !document.body.classList.contains("ui2")); applyTheme(prefs.theme); await loadAccts().catch(() => {}); await loadMe().catch(() => {}); try { themeAutoPick(); } catch (e) {} loadReese().catch(() => {}); try { initLive(); } catch (e) {} initChat().catch(() => {}); fillSettings(); lotsUI(); layMenu(); sideUI(); dockUI(); toolsUI(); buildPanes(); tfUI(); tgRestore(); favUI(); try { if (prefs.media) prefs.media.pop = false; railUI(); gridApply(); magUI(); plUI(); speedUI(); speedBestUI(); } catch (e) {} requestAnimationFrame(padUI); requestAnimationFrame(watchScales); mediaUI(); chkUI();
  if (!$("start").value) $("start").value = prefs.lastStart || new Date(Date.now() - 8 * 864e5).toISOString().slice(0, 10) + "T09:20";
  if (!DEMO) { if (prefs.lastSym) $("sym").value = prefs.lastSym; openReplay().then(() => { const idle = window.requestIdleCallback || ((f) => setTimeout(f, 300)); idle(() => { ensureAhead().catch(() => {}); db.allTrades().then((t) => { jT = jT.length ? jT : t; }).catch(() => {}); }); }).catch(() => {}); }   // KING_PRELOAD: chart + next month + journal load behind the intro animation   // data loads itself on open (last session you replayed)
  if (!DEMO) notionUI().catch(() => {});
  const h = decodeURIComponent(location.hash || ""); if (h.startsWith("#notion=")) { history.replaceState(null, "", location.pathname); view("settings"); nmsg("Notion: " + h.slice(8)); }
  if (DEMO) { $("start").value = "2026-10-14T09:45"; await loadReplay(); for (let i = 0; i < 25; i++) await stepFwd(); }
  refresh(); fxLoadHave().then(fxUI).catch(() => {}); if ($("s-ver")) $("s-ver").textContent = `KAIROS OS ${APP_LABEL} · version ${APP_VERSION}${window.KAIROS_DESKTOP ? " · desktop app " + window.KAIROS_DESKTOP.version : ""}`;
  const qp = new URLSearchParams(location.search); if (qp.has("reveal") && window.kReveal) setTimeout(revealTest, 400); if (qp.has("welcome") || kFlowDue("welcome")) afterIntro(() => setTimeout(() => welcomeIntro(), DEMO ? 300 : 600)); else if (kFlowDue("tour")) afterIntro(() => setTimeout(kFlowTour, 600)); else if (qp.has("tour")) setTimeout(tour, 600);   // KING_FLOW2
  else if (!DEMO && me && !me.username && !prefs.psLater) setTimeout(() => profileSetup(), 4000);   // friends who already went through the welcome get it once too
  sameScreen();
}
// KING_SAMESCREEN (fix 11): a reload plays the intro/build animation, then puts you back on the screen you were on (same tab).
function sameScreen() { const sv = KZ_VIEW0; if (!sv || sv === "trade" || !$("v-" + sv) || location.hash.startsWith("#notion=")) return;
  if (document.body.classList.contains("v-trade")) view(sv); }   // KING_REFRESHPAGE (Nov 22): straight back to that page, no detour through the charts
$("a-in").onclick = async () => { try { kChime(new (window.AudioContext || window.webkitAudioContext)()); } catch (e) {} const { error } = await sb.auth.signInWithPassword({ email: $("a-email").value.trim(), password: $("a-pass").value }); $("a-msg").textContent = error ? error.message : ""; if (!error) boot(); };
$("a-up").onclick = async () => { const { data, error } = await sb.auth.signUp({ email: $("a-email").value.trim(), password: $("a-pass").value, options: { emailRedirectTo: location.origin + location.pathname } }); $("a-msg").textContent = error ? error.message : data.session ? "" : "Check your email to confirm, then sign in here."; if (data && data.session) boot(); };
$("logout").onclick = async () => { try { localStorage.removeItem("kz-name"); } catch (e) {} await sb.auth.signOut(); location.reload(); }; 

/* ---------------- AI themes: your words -> the PC's Claude Code -> a new theme ---------------- */
const TH_KEYS = ["--bg", "--panel", "--acc", "--acc2", "--txt", "--mut", "--line"], TH_OK = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i;
function themeFrom(res) { if (!res || !res.vars) return null; const v = {}; for (const k of TH_KEYS) { const c = String(res.vars[k] || "").trim(); if (!TH_OK.test(c)) return null; v[k] = c; } return [String(res.name || "AI theme").slice(0, 24), v]; }
let aiThT = 0;
async function aiTheme() { const p = $("ai-th").value.trim(); if (p.length < 3) return; const msg = $("ai-th-msg");
  if (DEMO) { msg.textContent = "AI themes need a real login (they run on King's PC)."; return; }
  const { data, error } = await sb.from("theme_requests").insert({ prompt: p }).select("id").single(); if (error) return toast(error.message);
  $("ai-th").value = ""; msg.textContent = "🧠 Sent to Claude on King's PC… (if the PC is asleep it runs when it wakes; you can leave this page)"; aiThWatch(data.id, Date.now()); }
async function aiThWatch(id, t0) { clearTimeout(aiThT); const msg = $("ai-th-msg");
  const { data } = await sb.from("theme_requests").select("status,result").eq("id", id).single();
  if (data && data.status === "done") { const th = themeFrom(data.result); if (!th) { msg.textContent = "That one came back broken. Try wording it differently."; return; }
    const tid = "ai-" + id.slice(0, 6); prefs.myThemes = prefs.myThemes || {}; prefs.myThemes[tid] = th; THEMES[tid] = th; applyTheme(tid); savePrefs(); msg.textContent = "✅ " + th[0] + " is on. It's saved in your themes."; sfx("win"); return; }
  if (data && data.status === "failed") { msg.textContent = "Claude couldn't make that one. Try again with different words."; return; }
  msg.textContent = (data && data.status === "making" ? "🎨 Claude is making it…" : "🧠 Waiting for King's PC…") + " " + Math.round((Date.now() - t0) / 1000) + "s";
  aiThT = setTimeout(() => aiThWatch(id, t0), 4000); }

/* ---------------- TradeSea-style settings: order pad buttons, privacy masks, sounds per event, personal lockout, data speed ---------------- */
const PAD_GROUPS = { buysell: "Buy / sell", joinba: "Join bid / ask", close: "Close position", reverse: "Reverse", cancel: "Cancel all", flatten: "Flatten all", be: "Breakeven" };
const PAD_DEF = ["buysell", "joinba", "close", "reverse", "be", "flatten"];
function beNow() { if (!pos.qty) return toast("No open position"); const d = Math.sign(pos.qty); if ((last() - pos.avg) * d <= 0) return toast("Breakeven not available yet (trade isn't in profit)"); toBE(); snd("be"); toast("Stop moved to breakeven"); }
function padBtnsUI() { const on = prefs.padBtns || PAD_DEF; document.querySelectorAll("#pad [data-pg]").forEach((el) => el.classList.toggle("hidden", !on.includes(el.dataset.pg)));
  if ($("s-padbtns")) $("s-padbtns").innerHTML = Object.entries(PAD_GROUPS).map(([k, n]) => `<label class="ck"><input type="checkbox" data-pg2="${k}" ${on.includes(k) ? "checked" : ""}> ${n}</label>`).join(""); }
function maskUI() { const m = prefs.mask || {}; ["upl", "rpl", "bal", "ddl", "acct"].forEach((k) => document.body.classList.toggle("mask-" + k, !!(m.all || m[k])));
  document.querySelectorAll("[data-mask]").forEach((i) => (i.checked = !!m[i.dataset.mask])); }
const SND_EVENTS = { fill: "Order filled", place: "Order placed", cancel: "Order cancelled", stop: "Stop loss hit", target: "Take profit hit", closed: "Position closed", be: "Moved to breakeven", alert: "Alert triggered" };
const SND_KINDS = { chime: "Chime", buzz: "Buzz", pop: "Pop", coin: "Coin", bell: "Bell", custom: "My sound", off: "Off" };
const SND_DEF = { fill: "chime", place: "pop", cancel: "pop", stop: "buzz", target: "coin", closed: "chime", be: "pop", alert: "bell" };
function tone(kind) { if (prefs.sound === false) return; try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } const t0 = AC.currentTime, vol = (prefs.vol ?? 60) / 100 * 0.18;
  const note = (f, at, dur, type = "sine", v = vol) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0 + at); g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(v, t0 + at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur); o.connect(g).connect(AC.destination); o.start(t0 + at); o.stop(t0 + at + dur + 0.02); };
  if (kind === "alert") { note(1047, 0, 0.12, "triangle"); note(1568, 0.12, 0.12, "triangle"); note(2093, 0.24, 0.3); return; }
  if (kind === "chime") { note(880, 0, 0.12, "triangle"); note(1320, 0.06, 0.16); } else if (kind === "buzz") { note(150, 0, 0.22, "sawtooth", vol * 0.6); note(110, 0.05, 0.25, "square", vol * 0.35); }
  else if (kind === "pop") note(1200, 0, 0.05, "sine"); else if (kind === "coin") { note(988, 0, 0.08, "square", vol * 0.5); note(1319, 0.08, 0.25, "square", vol * 0.5); }
  else if (kind === "bell") { note(1568, 0, 0.6, "sine"); note(2349, 0, 0.4, "sine", vol * 0.4); }
  else if (kind === "custom") { try { const u = localStorage.getItem("rw-snd"); if (u) { const au = new Audio(u); au.volume = Math.min(1, (prefs.vol ?? 60) / 100); au.play().catch(() => {}); } } catch (e) {} } }
function snd(ev) { const m = { ...SND_DEF, ...(prefs.snd || {}) }; if (m[ev] && m[ev] !== "off") tone(m[ev]); }
function sndUI() { const m = { ...SND_DEF, ...(prefs.snd || {}) }; if (!$("s-snd")) return;
  $("s-snd").innerHTML = Object.entries(SND_EVENTS).map(([k, n]) => `<div><span>${n}</span><select data-snd="${k}">${Object.entries(SND_KINDS).map(([s, l]) => `<option value="${s}" ${m[k] === s ? "selected" : ""}>${l}</option>`).join("")}</select><button class="small" data-sndp="${k}">▶</button></div>`).join(""); }
function lockUI() { const u = prefs.lockUntil; $("s-lockmsg").textContent = u && Date.now() < u ? "🔒 Locked until " + new Date(u).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : ""; }
function speedUI() { document.querySelectorAll("#s-speed [data-sp]").forEach((b) => b.classList.toggle("on", b.dataset.sp === (prefs.speed || "fast"))); }
function tsSettingsUI() { padBtnsUI(); maskUI(); sndUI(); lockUI(); speedUI(); }

/* fix 4: readable tooltips. Native titles pop up under the cursor; this shows them in a styled bubble above the element (below if there's no room). */
(() => { const tp = document.createElement("div"); tp.id = "tip"; tp.className = "tip"; document.body.appendChild(tp); let cur = null, tmr = 0;
  const hide = () => { clearTimeout(tmr); tp.classList.remove("on"); if (cur && cur.dataset.tip != null && !cur.title) cur.title = cur.dataset.tip; cur = null; };
  document.addEventListener("mouseover", (e) => { const el = e.target.closest("[title]"); if (!el || el === cur || !el.title) return; hide(); cur = el; el.dataset.tip = el.title; el.title = "";
    tmr = setTimeout(() => { if (cur !== el) return; tp.textContent = el.dataset.tip; tp.classList.add("on"); const r = el.getBoundingClientRect(), t = tp.getBoundingClientRect();
      let y = r.top - t.height - 8; if (y < 4) y = r.bottom + 8; let x = r.left + r.width / 2 - t.width / 2; x = Math.max(6, Math.min(innerWidth - t.width - 6, x)); tp.style.left = x + "px"; tp.style.top = y + "px"; }, 350); });
  document.addEventListener("mouseout", (e) => { if (cur && !cur.contains(e.relatedTarget)) hide(); }); document.addEventListener("pointerdown", hide, true); })();

/* fix 1: hover a drawing (or select it) and a small toolbar pops up: color, thickness, line style, settings, lock, delete. Every tool has its own settings. */
const DCOL = ["#2962ff", "#ffce78", "#5ee6b8", "#ff6b7a", "#c4b5fd", "#e6eaf0"];
// KING_COLGRID (Nov 12 walkthrough): the pencil opens a full color grid (grays + 10 hues x 6 shades) and a "My colors" row
// at the bottom that keeps the custom colors you pick (+ opens the color picker; right-click a saved one to remove it).
const _hx = (h, s, l) => { s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return "#" + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join(""); };
const COLGRID = (() => { const rows = [[...Array(10)].map((_, i) => _hx(0, 0, 100 - i * 11))], hues = [0, 25, 45, 120, 165, 190, 215, 245, 275, 320];
  [[90, 88], [85, 76], [80, 64], [78, 54], [70, 42], [65, 30]].forEach(([sa, li]) => rows.push(hues.map((h) => _hx(h, sa, li)))); rows[4][6] = "#2962ff"; return rows; })();
function colGrid(cur) { const my = (prefs.myCols || []).slice(0, 10), c = (x) => `<button class="dc ${String(cur).toLowerCase() === x.toLowerCase() ? "on" : ""}" data-c="${x}" style="background:${x};--swc:${x}" title="${x}"></button>`;
  return `<div class="cgrid">${COLGRID.flat().map(c).join("")}</div><div class="cmy"><span>My colors</span>${my.map((x) => c(x).replace('class="dc', 'data-my="1" class="dc')).join("")}<label class="cadd" title="Add a custom color">+<input type="color" id="cpick" value="${/^#[0-9a-f]{6}$/i.test(cur || "") ? cur : "#2962ff"}"></label></div>`; }
let dtbP = null, dtbT = 0;
function dtbShow(p) { const d = hov || sel, el = $("dtb"); clearTimeout(dtbT); if (!d) { dtbT = setTimeout(() => { if (!el.matches(":hover") && !(hov || sel)) el.classList.add("hidden"); }, 450); return; }
  dtbP = p; el.dataset.id = d.id; const r = p.el.getBoundingClientRect(), x1 = xOf(p, d.a.t), x2 = xOf(p, d.b.t), y = d.type === "long" || d.type === "short" ? yOf(p, Math.max(d.entry, d.sl, d.tp)) : Math.min(yOf(p, d.a.p) ?? 1e9, yOf(p, d.b.p) ?? 1e9);
  const pos = d.type === "long" || d.type === "short";
  // KING_DTB (Nov 12, King's Tradesea shot): grip · pencil (color) · T (label) · width · style · ★ · ⚙ · lock · trash, with line-art icons
  const SV = (path) => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const curC = /^#/.test(d.color || "") ? d.color : "#2962ff", curW = d.w || 1.4, curD = d.dash || "solid";
  el.innerHTML = '<span class="dgrip" aria-hidden="true">⋮⋮</span>' + (pos ? "" :
    `<button data-act="col" class="dico" title="Line color">${SV('<path d="M15 4l5 5L9 20H4v-5z"/>')}<i class="dund" style="background:${curC}"></i></button>` +
    `<button data-act="label" class="dico" title="Label: quick tags or your own text">${SV('<path d="M6 5h12M12 5v14"/>')}<i class="dund" style="background:${d.label ? curC : "transparent"}"></i></button>` +
    `<button data-act="wcyc" class="dtxt" title="Line width"><b style="height:${Math.min(3, Math.round(curW))}px"></b>${Math.max(1, Math.round(curW))}px</button>` +
    `<button data-act="dcyc" class="dtxt" title="Line style"><b class="dln ${curD}"></b></button>` +
    '<i class="dsep"></i>' + `<button data-act="preset" class="dico" title="Presets (PDH, FVG, OB…)">${SV('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>')}</button>`) +
    `<button data-act="set" class="dico" title="Settings">${SV('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3h0a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8v0a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>')}</button>` +
    `<button data-act="lock" class="dico ${d.locked ? "on" : ""}" title="${d.locked ? "Unlock" : "Lock"}">${SV(d.locked ? '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>' : '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 017.6-1.7"/>')}</button>` +
    `<button data-act="del" class="dico" title="Delete">${SV('<path d="M5 7h14M9 7V4.5h6V7M7 7l1 13h8l1-13"/>')}</button>` +
    (pos ? "" : `<div class="dcols hidden">${colGrid(d.color)}</div>`);
  el.classList.remove("hidden"); const tw = el.offsetWidth, cx = r.left + ((x1 ?? 0) + (x2 ?? x1 ?? 0)) / 2, ty = r.top + (y < 1e8 ? y : 40) - 46;
  // KING_DTBTOP (King, Dec 1: "the settings bar was in the way" while dragging a stop): the drawing settings bar sits top-centre over the charts, never on the drawing
  { const C = $("charts").getBoundingClientRect(), L = C.left + (C.width - tw) / 2; let T = C.top + 8;
    for (const id of ["replaybar", "favbar"]) { const b = $(id); if (!b || b.classList.contains("hidden") || b.classList.contains("docked")) continue; const r = b.getBoundingClientRect(); if (r.width && r.left < L + tw && r.right > L && r.top < T + 40 && r.bottom > T) T = r.bottom + 6; }   // never under the floating bars
    el.style.left = Math.round(L) + "px"; el.style.top = Math.round(T) + "px"; } }
/* confluence presets: named styles per tool (color, width, dash, fill, label), one tap to apply, optional default for new drawings */
const PRESET_SEED = { hline: [{ name: "PDH / PDL", color: "#f5c542", w: 1, dash: "dash", label: "PDH" }, { name: "Data high / low", color: "#f0abfc", w: 1, dash: "dot", label: "Data H" }, { name: "Key level", color: "#e5e7eb", w: 2, dash: "solid", label: "" }],
  rect: [{ name: "FVG", color: "#8b5cf6", fill: 18, label: "FVG" }, { name: "IFVG", color: "#7aa7ff", fill: 18, label: "IFVG" }, { name: "Order block", color: "#2bd4a0", fill: 14, label: "OB" }, { name: "Liquidity zone", color: "#ff6b7a", fill: 10, label: "Liq" }],
  fib: [{ name: "OTE", color: "#7aa7ff", w: 1, dash: "dash", label: "OTE" }], trend: [{ name: "Trendline liquidity", color: "#f5c542", w: 2, dash: "solid", label: "TL liq" }] };
const PRESET_KEYS = ["color", "w", "dash", "fill", "label"];
const presetsOf = (type) => { prefs.presets = prefs.presets || {}; if (!prefs.presets[type]) prefs.presets[type] = (PRESET_SEED[type] || []).map((x) => ({ ...x })); return prefs.presets[type]; };
function applyPreset(d, pr) { for (const k of PRESET_KEYS) if (pr[k] !== undefined) d[k] = pr[k]; }
function presetMenu(d, cx, cy) { const L = presetsOf(d.type), def = (prefs.presetDef || {})[d.type];
  menu([{ h: `${TOOLNAMES[d.type] || d.type} presets` }, ...L.map((pr, i) => ({ t: `${def === i ? "★ " : "\u2003 "}${pr.name}`, f: () => { applyPreset(d, pr); repaintAll(); } })),
    "-", { t: "Save this style as a preset…", f: async () => { const name = (await ask("Preset name (e.g. PDH, FVG, OB)", d.label || "") || "").trim().slice(0, 24); if (!name) return; const pr = { name }; for (const k of PRESET_KEYS) if (d[k] !== undefined) pr[k] = d[k]; L.push(pr); savePrefs(); toast(`Preset "${name}" saved`); } },
    L.length ? { t: def != null ? "Stop using a default for new ones" : "Use a preset for every new one…", f: async () => { prefs.presetDef = prefs.presetDef || {}; if (def != null) { delete prefs.presetDef[d.type]; savePrefs(); return toast("No default preset"); } const n = await ask(`Which preset? ${L.map((p, i) => `${i + 1}=${p.name}`).join(", ")}`); const i = (+n || 0) - 1; if (L[i]) { prefs.presetDef[d.type] = i; savePrefs(); toast(`New ${TOOLNAMES[d.type] || d.type}s use "${L[i].name}"`); } } } : null,
    L.length ? { t: "Delete a preset…", f: async () => { const n = await ask(`Delete which? ${L.map((p, i) => `${i + 1}=${p.name}`).join(", ")}`); const i = (+n || 0) - 1; if (L[i]) { L.splice(i, 1); if (prefs.presetDef && prefs.presetDef[d.type] != null) delete prefs.presetDef[d.type]; savePrefs(); } } } : null], cx, cy); }
function toolSettings(d) { if (d.type === "long" || d.type === "short") return toolDlg(d);
  dlg(`<h3>${({ trend: "Trend line", ray: "Ray", hline: "Horizontal line", hray: "Horizontal ray", vline: "Vertical line", rect: "Zone", fib: "Fib retracement", text: "Note", measure: "Measure" })[d.type] || d.type} settings</h3>
    <label>${d.type === "text" ? "Text" : "Label (shows on the chart)"}<input id="ts-l" value="${esc(d.type === "text" ? d.text : d.label || "")}" maxlength="60"></label>
    <div class="row2"><label>Color<input id="ts-c" type="color" value="${/^#/.test(d.color || "") ? d.color : "#2962ff"}"></label><label>Thickness<select id="ts-w">${[1, 1.4, 2, 3, 4].map((w) => `<option ${(d.w || 1.4) === w ? "selected" : ""}>${w}</option>`).join("")}</select></label><label>Style<select id="ts-s">${["solid", "dash", "dot"].map((s) => `<option ${(d.dash || "solid") === s ? "selected" : ""}>${s}</option>`).join("")}</select></label></div>
    ${d.type === "rect" ? `<label>Fill strength<input id="ts-f" type="range" min="0" max="60" value="${d.fill ?? 12}"></label>` : ""}
    ${d.type !== "hline" && d.type !== "vline" && d.type !== "text" ? `<div class="row2"><label>Price A<input id="ts-pa" type="number" step="0.25" value="${d.a.p}"></label><label>Price B<input id="ts-pb" type="number" step="0.25" value="${d.b.p}"></label></div>` : `<label>Price<input id="ts-pa" type="number" step="0.25" value="${d.a.p}"></label>`}
    ${d.type === "fib" ? `<label>Fib levels (all fibs)</label><div class="fiblv">${[...new Set([...FIB_OPTS, ...(prefs.fibLv || FIB_DEF)])].sort((x, y) => x - y).map((l) => `<label class="ck"><input type="checkbox" data-fl="${l}" ${(prefs.fibLv || FIB_DEF).includes(l) ? "checked" : ""}> ${l}</label>`).join("")}</div>
      <label>Add your own (comma separated)<input id="ts-flx" placeholder="e.g. 0.25, 0.75, -0.5"></label><button type="button" class="small" id="ts-fld">Reset to default</button>` : ""}
    <label class="ck"><input id="ts-lk" type="checkbox" ${d.locked ? "checked" : ""}> Locked (can't be dragged)</label>`, () => {
    if (d.type === "fib") { const L = [...document.querySelectorAll("[data-fl]")].filter((c) => c.checked).map((c) => +c.dataset.fl); ($("ts-flx").value || "").split(",").map((v) => parseFloat(v)).filter((v) => isFinite(v) && Math.abs(v) <= 10).forEach((v) => L.includes(v) || L.push(v));
      prefs.fibLv = L.length ? L.sort((x, y) => x - y) : null; savePrefs(); }
    const l = $("ts-l").value.trim(); if (d.type === "text") d.text = l || d.text; else d.label = l; d.color = $("ts-c").value; d.w = +$("ts-w").value; d.dash = $("ts-s").value; d.locked = $("ts-lk").checked;
    if ($("ts-f")) d.fill = +$("ts-f").value; d.a.p = rnd(+$("ts-pa").value || d.a.p); if ($("ts-pb")) d.b.p = rnd(+$("ts-pb").value || d.b.p); else d.b.p = d.a.p; repaintAll(); });
  if ($("ts-fld")) $("ts-fld").onclick = () => document.querySelectorAll("[data-fl]").forEach((c) => (c.checked = FIB_DEF.includes(+c.dataset.fl))); }

/* fix 13: chart settings + sync across charts (interval, crosshair, time, date range); click the symbol on a chart to change it */
let syncing = false;
function syncCross(p, pr) { const S = prefs.sync || {}; if (syncing || S.cross === false || panes.length < 2) return; syncing = true;
  try { for (const q of panes) { if (q === p || q.dead) continue; if (!pr.point || pr.time == null) { q.chart.clearCrosshairPosition(); continue; } let pz = p.series.coordinateToPrice(pr.point.y); if (pz == null) continue; const qt = bucket(pr.time, q.sec);
      if (paneSym(q) !== paneSym(p)) { const c = q.candles; let lo = 0, hi = c.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].time <= qt) { k = m; lo = m + 1; } else hi = m - 1; } if (k < 0) continue; pz = c[k].close; }
      q.chart.setCrosshairPosition(pz, qt, q.series); } } catch (e) {} syncing = false; }
/* KING_SYNCFIX (King, Nov 28: scrolling one chart made the other show two huge candles): the other chart was given a time range it didn't have
   loaded, so it stretched its edge bars across the screen. Now the sync maps the exact view (including empty space past the data) to each chart's
   own bars at its own spacing; when the other chart is short on data it loads more on its own (moreHistory). */
function kTAt(c, sec, x) { const n = c.length; if (!n) return null; if (x <= 0) return c[0].time + x * sec; if (x >= n - 1) return c[n - 1].time + (x - (n - 1)) * sec; const i = Math.floor(x); return c[i].time + (x - i) * (c[i + 1].time - c[i].time); }
function kXAt(c, sec, t) { const n = c.length; if (!n) return null; if (t <= c[0].time) return (t - c[0].time) / sec; if (t >= c[n - 1].time) return n - 1 + (t - c[n - 1].time) / sec;
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m].time <= t) lo = m; else hi = m; } const d = c[hi].time - c[lo].time; return lo + (d > 0 ? (t - c[lo].time) / d : 0); }
function syncTime(p) { const S = prefs.sync || {}; if (syncing || S.time === false || panes.length < 2 || p.i !== active || !p.candles.length) return; const lr = p.chart.timeScale().getVisibleLogicalRange(); if (!lr) return; syncing = true;
  try { const t0 = kTAt(p.candles, p.sec, lr.from), t1 = kTAt(p.candles, p.sec, lr.to);
    for (const q of panes) { if (q === p || q.dead || !q.candles.length) continue; const f = kXAt(q.candles, q.sec, t0), g = kXAt(q.candles, q.sec, t1); if (f == null || g == null || !(g > f)) continue;
      q.chart.timeScale().setVisibleLogicalRange({ from: f, to: g }); } } catch (e) {} syncing = false; }
function chartSetUI() { const S = prefs.sync || {}; $("cs-ssym").checked = !!S.sym; $("cs-sint").checked = !!S.int; $("cs-scross").checked = S.cross !== false; $("cs-stime").checked = S.time !== false; $("cs-srange").checked = S.range !== false;
  document.querySelectorAll("#cs-sym [data-s]").forEach((b) => b.classList.toggle("on", b.dataset.s === sym)); }
function symMenu(e) { const r = e.target.getBoundingClientRect(), pe = e.target.closest(".pane"), p = panes.find((q) => q.el === pe) || panes[active], own = p && !(prefs.sync && prefs.sync.sym), cur = own ? paneSym(p) : sym;
  menu([{ h: own ? `Chart ${p.i + 1} symbol` : "Symbol (all charts)" }, ...["NQ", "MNQ", "ES", "MES"].map((s) => ({ t: (s === cur ? "✓ " : "\u2003 ") + s + ({ NQ: " · Nasdaq-100 E-mini", MNQ: " · Micro Nasdaq-100 ($2/pt)", ES: " · S&P 500 E-mini", MES: " · Micro S&P 500 ($5/pt)" })[s], f: () => { if (s === cur) return; if (own) return setPaneSym(p.i, s); $("sym").value = s; $("sym").onchange(); } }))], r.left, r.bottom + 4); }
async function setPaneSym(i, s) { prefs.syms = prefs.syms || []; panes.forEach((q) => { if (!prefs.syms[q.i]) prefs.syms[q.i] = paneSym(q); }); prefs.syms[i] = s; savePrefs(); const p = panes[i]; if (!p) return;
  if (B["1m"].bars.length) { if (s !== sym && !X[s]) { toast("Loading " + s + "…"); await loadOthers(); toast(""); } if (i === active) setActive(i); rebuildPane(p); drawOpens(); drawOrders(); refresh(); requestAnimationFrame(() => resetChart(p)); }   // KING_SYMJUMP: a new symbol always lands on its current price
  panes.forEach(label); }

/* fix 15: journal as a trading calendar. Each day shows net P&L, trade count and win rate (by the market date you replayed); weekly totals on the right; click a day to see its trades. */
let jMonth = null, jDay = null;
function calUI() { const days = {}; for (const t of jT) { const d = sessDay(t.t_entry); (days[d] = days[d] || []).push(t); }
  if (!jMonth) { const last = Object.keys(days).sort().pop(); jMonth = (last || new Date().toISOString().slice(0, 10)).slice(0, 7); }
  const [Y, M] = jMonth.split("-").map(Number), first = new Date(Date.UTC(Y, M - 1, 1)), start = new Date(first); start.setUTCDate(1 - first.getUTCDay());
  $("jc-title").textContent = first.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  let html = ["Mon", "Tue", "Wed", "Thu", "Fri", "Week"].map((d) => `<div class="jch">${d}</div>`).join(""), mNet = 0, mN = 0;
  for (let w = 0; w < 6; w++) { let wNet = 0, wN = 0, any = false;
    for (let k = 0; k < 7; k++) { const dt = new Date(start); dt.setUTCDate(start.getUTCDate() + w * 7 + k); const ds = dt.toISOString().slice(0, 10), inM = dt.getUTCMonth() === M - 1, ts = days[ds] || [];
      const net = ts.reduce((s, t) => s + +t.pnl, 0), wins = ts.filter((t) => t.pnl > 0).length; if (inM) any = true; if (inM) { wNet += net; wN += ts.length; mNet += net; mN += ts.length; }
      if (k === 0 || k === 6) continue; /* KING_WKDAY: no weekend columns (session days already put Sunday-evening trades on Monday) */
      html += `<button class="jcd ${inM ? "" : "out"} ${ts.length ? (net >= 0 ? "up" : "dn") : ""} ${jDay === ds ? "on" : ""}" data-day="${ds}"><span class="n">${dt.getUTCDate()}</span>${ts.length ? `<b>${money(net)}</b><span class="tiny">${ts.length} trade${ts.length > 1 ? "s" : ""} · ${Math.round((100 * wins) / ts.length)}%</span>` : ""}</button>`; }
    html += `<div class="jcw ${wN ? (wNet >= 0 ? "up" : "dn") : ""}">${wN ? `<b>${money(wNet)}</b><span class="tiny">${wN} trades</span>` : ""}</div>`; if (!any && w > 3) break; }
  $("jc-grid").innerHTML = html; $("jc-sum").textContent = mN ? `${first.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}: ${money(mNet)} · ${mN} trades` : "No trades this month";
  $("jc-all").classList.toggle("hidden", !jDay); }

/* fix 17: friends next to the chart. The group chat moves into the side panel (Friends tab) on the trade screen and back when you open the Friends page. */
function frSide() { const ch = document.querySelector(".fchat"); if (ch && ch.parentElement !== $("sfr")) $("sfr").appendChild(ch); $("frdot").classList.add("hidden"); $("chatdot").classList.add("hidden");
  const lp = $("livepill"); $("sfr-live").innerHTML = lp && !lp.classList.contains("hidden") ? lp.innerHTML : "Nobody else replaying right now."; setTimeout(() => ($("chat").scrollTop = 1e9), 30); }
function frHome() { const ch = document.querySelector(".fchat"), w = document.querySelector("#v-friends .fwrap"); if (ch && w && ch.parentElement !== w) w.appendChild(ch); }
function frOpen() { prefs.side = true; savePrefs(); sideUI(); document.querySelector('.mode[data-mode="friends"]').click(); }

/* fix 19: dropdowns. Every <select> gets a dark custom menu that springs open (Anime.js / Motion). The real select stays underneath so all existing code keeps working. */
(() => { let open = null;
  const label = (s) => { const o = s.options[s.selectedIndex]; return o ? o.textContent : ""; };
  const close = () => { if (!open) return; const m = open.m; open.w.classList.remove("open"); open = null; m.style.pointerEvents = "none"; try { if (window.anime && FX.ok()) anime.animate(m, { opacity: [1, 0], scale: [1, 0.96], duration: 120, ease: "inQuad", onComplete: () => m.remove() }); else m.remove(); } catch (e) { m.remove(); } };
  function enhance(s) { if (s.dataset.dd || s.multiple || s.closest(".nodd")) return; s.dataset.dd = "1"; const w = document.createElement("span"); w.className = "dd"; s.parentNode.insertBefore(w, s); w.appendChild(s);
    const b = document.createElement("button"); b.type = "button"; b.className = "ddb"; b.innerHTML = `<span></span><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>`; w.appendChild(b);
    const sync = () => { const t = label(s); if (b.firstChild.textContent !== t) b.firstChild.textContent = t; b.disabled = s.disabled; w.style.display = s.style.display === "none" || s.classList.contains("hidden") ? "none" : ""; }; sync(); s.addEventListener("change", sync); s._ddSync = sync;
    b.onclick = (e) => { e.stopPropagation(); if (open && open.s === s) return close(); close(); const r = b.getBoundingClientRect(), m = document.createElement("div"); m.className = "ddm";
      m.innerHTML = [...s.options].map((o, i) => `<button type="button" class="ddo ${i === s.selectedIndex ? "on" : ""}" data-i="${i}" ${o.disabled ? "disabled" : ""}>${esc(o.textContent)}</button>`).join(""); document.body.appendChild(m);
      const mh = Math.min(m.scrollHeight, 320), below = innerHeight - r.bottom > mh + 12; m.style.minWidth = r.width + "px"; m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + "px"; m.style.top = (below ? r.bottom + 4 : r.top - mh - 4) + "px"; m.style.maxHeight = "320px"; m.style.transformOrigin = below ? "top" : "bottom";
      w.classList.add("open"); open = { s, m, w };
      try { if (window.anime && FX.ok()) { anime.animate(m, { opacity: [0, 1], scale: [0.94, 1], translateY: [below ? -6 : 6, 0], duration: 260, ease: "outBack(1.6)" }); anime.animate(m.querySelectorAll(".ddo"), { opacity: [0, 1], translateX: [-6, 0], delay: anime.stagger(14), duration: 220, ease: "outQuad" }); } } catch (er) {}
      const on = m.querySelector(".on"); if (on) on.scrollIntoView({ block: "nearest" });
      m.onclick = (ev) => { const o = ev.target.closest(".ddo"); if (!o) return; const i = +o.dataset.i; close(); if (s.selectedIndex !== i) { s.selectedIndex = i; s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); } sync(); }; }; }
  const all = () => document.querySelectorAll("select:not([data-dd])").forEach(enhance);
  new MutationObserver((ms) => { let add = false; for (const m of ms) { if (m.target.closest && m.target.closest(".ddb,.ddm")) continue; for (const n of m.addedNodes) if (n.nodeType === 1 && (n.tagName === "SELECT" || n.tagName === "OPTION" || n.querySelector?.("select,option"))) { add = true; break; } if (add) break; }
    if (add) { all(); document.querySelectorAll("select[data-dd]").forEach((s) => s._ddSync && s._ddSync()); } }).observe(document.body, { childList: true, subtree: true });
  setInterval(() => document.querySelectorAll("select[data-dd]").forEach((s) => s._ddSync && s._ddSync()), 400);   // code that sets .value directly
  document.addEventListener("pointerdown", (e) => { if (open && !e.target.closest(".ddm,.ddb")) close(); }, true); addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  addEventListener("resize", close); document.addEventListener("scroll", (e) => { if (open && !e.target.closest?.(".ddm")) close(); }, true); all(); })();

/* (Alltra sync removed by King, 2026-11-11) */
let extT = []; function extMarkers() {}

/* ---------------- motion polish (Motion.dev springs + Anime.js count-ups; both optional, app works without them) ---------------- */
const FX = {
  ok: () => !matchMedia("(prefers-reduced-motion: reduce)").matches,
  spring(el, from = { opacity: [0, 1], y: [10, 0] }, o = {}) { try { if (el && window.Motion && FX.ok()) Motion.animate(el, from, { type: "spring", bounce: 0.22, duration: 0.45, ...o }); } catch (e) {} },
  pop(el) { FX.spring(el, { opacity: [0, 1], scale: [0.94, 1] }, { bounce: 0.3, duration: 0.4 }); },
  stagger(els) { try { if (window.Motion && FX.ok() && els.length) Motion.animate(els, { opacity: [0, 1], y: [8, 0] }, { delay: Motion.stagger(0.03), type: "spring", bounce: 0.2, duration: 0.4 }); } catch (e) {} },
  count(el) { try { if (!window.anime || !FX.ok() || !el) return; const txt = el.textContent, m = txt.match(/-?[\d,]*\.?\d+/); if (!m) return;
    const end = parseFloat(m[0].replace(/,/g, "")), dec = (m[0].split(".")[1] || "").length, pre = txt.slice(0, m.index), post = txt.slice(m.index + m[0].length), o = { v: 0 };
    anime.animate(o, { v: end, duration: 700, ease: "outExpo", onUpdate: () => { el.textContent = pre + o.v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec }) + post; }, onComplete: () => { el.textContent = txt; } }); } catch (e) { } },
};
{ const _view = view; view = function (v) { _view(v); const el = $("v-" + v); if (el) FX.spring(el, { opacity: [0.4, 1], y: [6, 0] }, { duration: 0.35 }); };
  const _rs = renderStats; renderStats = async function () { await _rs.apply(this, arguments); document.querySelectorAll("#st-kpi b").forEach((b) => { if (!b.querySelector(".kpis")) FX.count(b); }); /* KING_AUDIT 1: keep the Trades subtitle */ FX.stagger([...document.querySelectorAll("#st-kpi > div")]); };
  const _dlg = dlg; dlg = function () { const r = _dlg.apply(this, arguments); FX.pop($("dlgbox")); return r; };
  const _toast = toast; toast = function (m) { _toast(m); if (m) FX.spring($("toast"), { opacity: [0, 1], y: [16, 0] }, { bounce: 0.35 }); };
  /* old splash bounce removed (KING_STARTFX replaced the splash) */ }
document.querySelectorAll(".vtab[data-view]").forEach((b) => (b.onclick = () => morphView(() => view(b.dataset.view))));   // KING_MORPH
$("start").addEventListener("change", () => { if (duel && !duel.fin) { $("start").value = duel.day + "T" + (DUEL_SESS[duel.sess] || DUEL_SESS.ny)[1]; return toast("Finish your 1v1 first (tap the 1v1 pill up top)"); } if (!pos.qty && !orders.length) { blind = null; blindUI(); loadReplay(); } });   // picking a date loads it right away
$("go").onclick = () => { blind = null; blindUI(); loadReplay(); }; $("play").onclick = play; $("step").onclick = () => { pause(); stepUnit(); };
$("blindbtn").onclick = () => { if (duel && !duel.fin) return toast("The day is revealed when the 1v1 ends"); if (blind) { const d = blind.day; blind = null; blindUI(); toast("It was " + new Date(d + "T12:00:00Z").toUTCString().slice(0, 16)); } else mysteryDay(); }; $("back").onclick = () => { pause(); stepBack(); };
/* KING_TEMPLATES (Nov 13): a template is a named snapshot of every setting (charts, chart settings, tools + favorites, layout, timeframes,
   indicators, theme, glass, sounds, panels, trading rules, hotkeys...). Make as many as you want, switch, update, rename, delete.
   Progress and personal history (XP, streaks, lessons, journal, strategies, last session) are never part of a template. */
const TPL_SKIP = new Set(["templates", "tplOn", "credits", "quizDay", "quiz", "mxStreakDay", "mxStreak", "mxDone", "lockUntil", "xp", "toured", "welcomed", "lessons",
  "lastSym", "lastStart", "open", "stAcct", "seenSess", "psLater", "acct", "alertPause", "aplus", "strats", "lfPlan", "saved"]);
function tplSnap() { const o = {}; for (const [k, v] of Object.entries(prefs)) if (!TPL_SKIP.has(k)) o[k] = v; return JSON.parse(JSON.stringify(o)); }
function tplList() { if (!Array.isArray(prefs.templates)) prefs.templates = []; return prefs.templates; }
function tplMenu() { const L = tplList(), on = prefs.tplOn;
  $("tplmenu").innerHTML = `<div class="mh">Templates</div>` + (L.length ? L.map((t, i) => `<div class="tplrow${t.name === on ? " on" : ""}"><button class="tplgo" data-tpl="${i}" title="Switch to this template">${t.name === on ? "✓ " : ""}${esc(t.name)}<i>${new Date(t.at || Date.now()).toLocaleDateString()}</i></button><button class="ib sm" data-tplup="${i}" title="Save my current settings into this template">⟳</button><button class="ib sm" data-tplren="${i}" title="Rename">✎</button><button class="ib sm" data-tpldel="${i}" title="Delete">✕</button></div>`).join("") : `<div class="tplnone">No templates yet. Save your current setup to start.</div>`)
    + `<button class="tplnew" data-tplnew="1">+ Save current setup as a template…</button>`; }
async function tplPersist() { if (DEMO || !user) return; try { await sb.from("prefs").upsert({ user_id: user.id, data: prefs, updated_at: new Date().toISOString() }); } catch (e) {} }
async function tplApply(i) { const t = tplList()[i]; if (!t) return; const keepT = tplList();
  for (const [k, v] of Object.entries(JSON.parse(JSON.stringify(t.data)))) if (!TPL_SKIP.has(k)) prefs[k] = v;
  prefs.templates = keepT; prefs.tplOn = t.name;
  if (DEMO) { try { applyTheme(prefs.theme); document.body.classList.toggle("glass", prefs.glass !== false && !document.body.classList.contains("ui2")); fillSettings(); } catch (e) {} return toast(`Template "${t.name}" (demo: reload not saved)`); }
  toast(`Switching to "${t.name}"…`); await tplPersist(); try { sessionStorage.setItem("kz-nointro", "1"); } catch (e) {} location.reload(); }
$("tplbtn").onclick = () => { tplMenu(); $("tplmenu").classList.toggle("hidden"); };
document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".tplwrap")) $("tplmenu").classList.add("hidden"); });
$("tplmenu").onclick = async (e) => { const b = e.target.closest("button"); if (!b) return; const L = tplList();
  if (b.dataset.tplnew) { const name = (await ask("Name this template (e.g. NQ scalping, 4-chart SMT, Clean replay)") || "").trim().slice(0, 40); if (!name) return;
    const ex = L.findIndex((t) => t.name.toLowerCase() === name.toLowerCase()); const rec = { name, at: Date.now(), data: tplSnap() };
    if (ex >= 0) { if (!(await kAsk(`"${L[ex].name}" already exists. Replace it with your current setup?`, { ok: "Replace" }))) return; L[ex] = rec; } else L.push(rec);
    prefs.tplOn = name; savePrefs(); tplMenu(); return toast(`Saved template "${name}"`); }
  if (b.dataset.tpl != null) return tplApply(+b.dataset.tpl);
  if (b.dataset.tplup != null) { const t = L[+b.dataset.tplup]; if (!t || !(await kAsk(`Overwrite "${t.name}" with your current settings?`, { ok: "Overwrite" }))) return; t.data = tplSnap(); t.at = Date.now(); prefs.tplOn = t.name; savePrefs(); tplMenu(); return toast(`Updated "${t.name}"`); }
  if (b.dataset.tplren != null) { const t = L[+b.dataset.tplren]; const nm = (await ask("New name", t.name) || "").trim().slice(0, 40); if (!nm) return; if (prefs.tplOn === t.name) prefs.tplOn = nm; t.name = nm; savePrefs(); tplMenu(); return; }
  if (b.dataset.tpldel != null) { const t = L[+b.dataset.tpldel]; if (!t || !(await kAsk(`Delete template "${t.name}"? Your current settings stay as they are.`, { ok: "Delete", danger: true }))) return; L.splice(+b.dataset.tpldel, 1); if (prefs.tplOn === t.name) prefs.tplOn = null; savePrefs(); tplMenu(); } };
$("laybtn").onclick = () => $("laymenu").classList.toggle("hidden"); $("laymenu").onclick = (e) => { const b = e.target.closest(".lay,.lay2"); if (b) { setLayout(b.dataset.lay); layMenu(); return; } const l = e.target.closest("[data-sl]"); if (l) return loadLayout(+l.dataset.sl);
  const d = e.target.closest("[data-sldel]"); if (d) { prefs.saved.splice(+d.dataset.sldel, 1); savePrefs(); layMenu(); return; } if (e.target.closest("#sl-save")) saveLayout(); };
document.addEventListener("click", (e) => { const b = e.target.closest("#tools [data-tool], #favbar [data-tool]"); if (b) setTool(b.dataset.tool); });
$("tools").addEventListener("contextmenu", (e) => { const b = e.target.closest("[data-tool]"); e.preventDefault(); const items = [{ h: "Toolbar" }];
  if (b) { const t = b.dataset.tool, on = prefs.favs.includes(t); items.push({ t: (on ? "Remove " : "Add ") + (TOOLNAMES[t] || t) + (on ? " from" : " to") + " favorites", f: () => { prefs.favs = on ? prefs.favs.filter((x) => x !== t) : [...prefs.favs, t]; prefs.favShow = true; savePrefs(); favUI(); } }); }
  items.push({ t: prefs.toolsPos ? "Dock toolbar on the left" : "Float toolbar (drag the grip)", f: () => { prefs.toolsPos = prefs.toolsPos ? null : { x: 70, y: 140 }; savePrefs(); toolsUI(); } }); menu(items, e.clientX, e.clientY); });
$("favbtn").onclick = () => { prefs.favShow = !prefs.favShow; savePrefs(); favUI(); };
$("favbar").addEventListener("contextmenu", (e) => { const b = e.target.closest("[data-tool]"); e.preventDefault(); menu([{ h: "Favorites" }, b ? { t: "Remove " + (TOOLNAMES[b.dataset.tool] || b.dataset.tool), f: () => { prefs.favs = prefs.favs.filter((x) => x !== b.dataset.tool); savePrefs(); favUI(); } } : null, !isPhone() ? { t: $("favbar").classList.contains("docked") ? "Float it" : "Dock to top bar", f: () => { prefs.favDock = !$("favbar").classList.contains("docked"); if (prefs.favDock) delete prefs.favPos; savePrefs(); favUI(); } } : null, { t: "Hide favorites bar", f: () => { prefs.favShow = false; savePrefs(); favUI(); } }], e.clientX, e.clientY); });
grip($("favgrip"), (e, st) => { const fb = $("favbar"), r = fb.getBoundingClientRect(); if (!st.r) st.r = r; fb.style.transform = "none"; fb.style.left = Math.max(0, Math.min(innerWidth - r.width, st.r.left + e.clientX - st.x)) + "px"; fb.style.top = Math.max(0, Math.min(innerHeight - r.height, st.r.top + e.clientY - st.y)) + "px"; },
  () => { const r = $("favbar").getBoundingClientRect(); prefs.favPos = { x: r.left, y: r.top }; savePrefs(); });
grip($("rbgrip"), (e, st) => { const rb = $("replaybar"), r = rb.getBoundingClientRect(); if (!st.r) st.r = r; rb.style.transform = "none"; rb.style.left = Math.max(0, Math.min(innerWidth - r.width, st.r.left + e.clientX - st.x)) + "px"; rb.style.top = Math.max(0, Math.min(innerHeight - r.height, st.r.top + e.clientY - st.y)) + "px"; },
  () => { const r = $("replaybar").getBoundingClientRect(); prefs.rbPos = { x: r.left, y: r.top }; savePrefs(); });
grip($("toolgrip"), (e, st) => { const t = $("tools"); if (!prefs.toolsPos) { prefs.toolsPos = { x: e.clientX - 20, y: e.clientY - 10 }; toolsUI(); } if (!st.r) st.r = t.getBoundingClientRect(); t.style.left = Math.max(0, Math.min(innerWidth - 50, st.r.left + e.clientX - st.x)) + "px"; t.style.top = Math.max(0, Math.min(innerHeight - 100, st.r.top + e.clientY - st.y)) + "px"; },
  () => { const r = $("tools").getBoundingClientRect(), home = $("tools").parentElement.getBoundingClientRect();
    // KING_RAILSNAP (Nov 12 walkthrough): drag it back near its spot on the left and it docks again
    if (prefs.toolsPos && r.left < home.left + 70 && Math.abs(r.top - home.top) < 160) { prefs.toolsPos = null; toolsUI(); savePrefs(); toast("Toolbar docked"); return; }
    if (prefs.toolsPos) { prefs.toolsPos = { x: r.left, y: r.top }; savePrefs(); } });
$("toolgrip").ondblclick = () => { prefs.toolsPos = null; savePrefs(); toolsUI(); };
grip($("dockgrip"), (e, st) => { if (st.h == null) { st.h = prefs.dockClosed ? 0 : prefs.dockH || 150; prefs.dockClosed = false; $("dock").classList.remove("closed"); } prefs.dockH = Math.max(60, Math.min(Math.round(innerHeight * 0.6), st.h + st.y - e.clientY)); dockH(); },
  () => { if (prefs.dockH < 70) { prefs.dockClosed = true; prefs.dockH = 150; } savePrefs(); dockUI(); });
$("sym").onchange = () => {   // switch instrument right away, at the same replay time
  if (!B["1m"].bars.length) return; const v = $("sym").value;
  if (panes.length > 1 && !(prefs.sync && prefs.sync.sym)) return setPaneSym(active, v);   // multi-chart: just this chart changes, positions on the others keep running
  if (pos.qty || orders.length || busyElsewhere()) { $("sym").value = sym; return toast("Close positions and cancel orders before switching instrument"); }
  $("start").value = fmt(loc(cursorT + 61)).replace(" ", "T"); loadReplay.pick = true; if (sess) loadReplay.back = { live: true, sess, hist, t: cursorT, ctx: {} }; loadReplay();   // KING_RESUME: changing the symbol used to reset your balance and trades
};
$("skipny").onclick = () => skipTo("09:30", "NY open");
if ($("skipnext")) $("skipnext").onclick = (e) => { const r = e.target.getBoundingClientRect(), m = lhm(loc(nowT() || 0));   // KING_SKIPMENU (King, Nov 14): next session / next day / next week
  menu([{ h: "Skip ahead" }, { t: m >= "09:30" && m < "20:00" ? "Next session · Asia open 8:00 PM" : "Next session · NY open 9:30 AM", f: () => (m >= "09:30" && m < "20:00" ? skipTo("20:00", "Asia open") : skipTo("09:30", "NY open")) },
    { t: "Next day · 9:30 AM", f: () => skipUntil((lt, l0) => Math.floor(lt / 86400) > Math.floor(l0 / 86400) && lhm(lt) >= "09:30", "next day") },
    { t: "Next week · Monday 9:30 AM", f: () => skipUntil((lt, l0) => lt - l0 > 86400 && new Date(lt * 1000).getUTCDay() === 1 && lhm(lt) >= "09:30", "next week") }], r.left, r.bottom + 4); };
$("playday").onclick = async () => { pause(); if (!B["1m"].bars.length) return toast("Load a chart first");   // KING_PLAYDAY3: 9:30 AM–3 PM only, every candle, following the chart
  const now = loc(nowT()), m = lhm(now); if (m < "09:30" || m >= "15:00") return toast(m >= "15:00" ? "Already past 3 PM" : "Play out day works from 9:30 AM to 3 PM New York");
  const target = Math.floor(now / 86400) * 86400 + 15 * 3600, btn = $("playday"); btn.classList.add("on"); playOut.stop = false;
  for (let n = 0; n < 20000 && !playOut.stop; n++) { if (loc(nowT()) >= target) break; const g = await stepFwd(true); if (g === false || g === undefined) break; followLive(); await new Promise((r) => setTimeout(r, 12)); }
  btn.classList.remove("on"); if (loc(nowT()) >= target) toast("⏩ Played out to 3:00 PM New York"); };
function playOut() {} playOut.stop = false; $("play").addEventListener("click", () => { playOut.stop = true; }, true); $("skipasia").onclick = () => skipTo("20:00", "Asia open");
$("clr").onclick = () => { drawings.filter((d) => d.state === "armed").forEach(disarmTool); drawings = []; sel = null; repaintAll(); }; $("magnet").onclick = toggleMagnet;
document.querySelectorAll(".mode").forEach((b) => (b.onclick = () => { document.querySelectorAll(".mode").forEach((x) => x.classList.toggle("on", x === b)); ["scalp", "dom", "order", "friends"].forEach((m) => $("md-" + m).classList.toggle("hidden", m !== b.dataset.mode)); if (b.dataset.mode === "friends") frSide(); if (b.dataset.mode === "scalp" && !prefs.pad.show) { prefs.pad.show = true; padUI(); } refresh(); }));
document.querySelectorAll(".btab").forEach((b) => (b.onclick = () => { if (b.classList.contains("on") && !prefs.dockClosed) { prefs.dockClosed = true; savePrefs(); return dockUI(); } prefs.dockClosed = false; savePrefs(); dockUI();
  document.querySelectorAll(".btab").forEach((x) => x.classList.toggle("on", x === b)); ["acct", "pos", "ord", "hist"].forEach((k) => $("b-" + k).classList.toggle("hidden", k !== b.dataset.b)); }));
["tx-st", "tx-pay", "tx-exp", "tx-w2", "tx-wh"].forEach((k) => ($(k).oninput = taxCalc));
$("acctpill").onclick = acctMenu; $("ac-new").onclick = () => newSessionDlg();
$("ac-list").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; const id = b.dataset.use || b.dataset.edit || b.dataset.arch, a = accts.find((x) => x.id === id); if (!a) return;
  if (b.dataset.cont) return newSessionDlg(a); if (b.dataset.use) { pickAcct(id); renderAccts(); } else if (b.dataset.edit) acctDlg(a); else kAsk("Archive " + a.name + "? Its trades stay in your journal.", { ok: "Archive" }).then((ok) => ok && db.updAccount(id, { archived: true }).then(() => { accts = accts.filter((x) => x.id !== id); if (acct && acct.id === id) pickAcct(null); renderAccts(); })); };
["st-acct", "st-sym", "st-range"].forEach((k) => ($(k).onchange = () => { if (k === "st-acct") { prefs.stAcct = $(k).value; savePrefs(); } renderStats(); }));
$("ftabs").onclick = (e) => { const b = e.target.closest("[data-f]"); if (b) ftab(b.dataset.f); };
["lb-range", "lb-sym"].forEach((k) => ($(k).onchange = renderLB));
$("lb-share").onchange = async () => { if (!me) return; me.share_stats = $("lb-share").checked; if (!DEMO) await sb.from("profiles").update({ share_stats: me.share_stats }).eq("user_id", me.user_id); renderLB(); };
$("ch-new").onclick = newChallenge;
$("ch-list").onclick = async (e) => { const list = JSON.parse($("ch-list").dataset.ids || "[]"), b = e.target.closest("button"); if (!b) return; const c = list.find((x) => x.id === (b.dataset.take || b.dataset.delch)); if (!c) return;
  if (b.dataset.take) takeChallenge(c); else if (await kAsk("Delete this challenge?", { ok: "Delete", danger: true })) { if (DEMO) mem.ch = mem.ch.filter((x) => x.id !== c.id); else await sb.from("challenges").delete().eq("id", c.id); renderCh(); } };
$("sh-list").onclick = (e) => { const st = e.target.closest(".star"); if (st) return rateShare(st.closest(".stars").dataset.share, +st.dataset.n); const rb = e.target.closest("[data-replay]");
  if (rb) { const x = JSON.parse($("sh-list").dataset.list).find((z) => z.id === rb.dataset.replay); if (x) takeChallenge({ symbol: x.snap.symbol, start_ts: x.snap.t_entry - 3600 }); } };
$("sg-add").onclick = addSg; $("sg-text").onkeydown = (e) => { if (e.key === "Enter") addSg(); };
$("sg-list").onclick = async (e) => { const b = e.target.closest("[data-vote]"); if (!b) return; if (DEMO) { const x = mem.sg.find((z) => z.id === b.dataset.vote); x.votes = x.votes.includes("demo") ? [] : ["demo"]; } else { const { error } = await sb.rpc("vote_suggestion", { sid: b.dataset.vote }); if (error) toast(error.message); } renderSg(); };
$("sg-list").onchange = async (e) => { const id = e.target.dataset.st; if (id && !DEMO) { await sb.from("suggestions").update({ status: e.target.value }).eq("id", id); renderSg(); } };
$("lv-list").onclick = (e) => { const b = e.target.closest("[data-inv]"); if (b) invite(b.dataset.inv); }; $("livepill").onclick = () => { if (duel && !duel.fin) { dlg(`<h3>Finish the 1v1 now?</h3><p class="small">Your P&amp;L locks in at ${money(duelStats().pnl)} and any open trade is closed. Cancel to keep trading.</p>`, () => duelFinish(false)); const ok = $("dl-ok"); if (ok) ok.textContent = "Finish"; return; } view("friends"); ftab(duel ? "dl" : "lv"); };
$("f-dl").onclick = async (e) => { const b = e.target.closest("button"); if (!b) return; if (b.id === "dl-new") return duelNew(); const rows = await duelRows(), find = (k) => rows.find((d) => d.id === b.dataset[k]);   // KING_DUEL
  if (b.dataset.dnew) return duelNew(b.dataset.dnew);
  if (b.dataset.dacc) { const d = find("dacc"); try { Object.assign(d, await duelSave(d.id, { status: "active" })); } catch (x) { return toast(x.message); } return duelStart(d); }
  if (b.dataset.dplay) return duelStart(find("dplay"));
  if (b.dataset.ddec) { await duelSave(b.dataset.ddec, { status: "declined" }); return renderDuel(); }
  if (b.dataset.dcan) { await duelSave(b.dataset.dcan, { status: "cancelled" }); return renderDuel(); } };
$("chkbtn").onclick = () => { prefs.chkShow = !prefs.chkShow; savePrefs(); chkUI(); };
$("mediabtn").onclick = () => { prefs.media = prefs.media || {}; prefs.media.show = !prefs.media.show; savePrefs(); mediaUI(); };
document.querySelectorAll(".mt button").forEach((b) => (b.onclick = () => { prefs.media.tab = b.dataset.m; savePrefs(); mediaUI(); }));
$("m-op").oninput = () => { prefs.media.op = +$("m-op").value; mediaLook(); }; $("m-op").onchange = savePrefs;   // KING_MEDIAWIN: just the look, no re-render (it used to rebuild the whole library on every slider tick)
$("m-ct").onclick = () => { prefs.media.ct = !prefs.media.ct; savePrefs(); mediaUI(); if (prefs.media.ct) toast("Click-through on: clicks go to the chart. Turn it off with the ⌖ button (it stays clickable)."); };
$("m-big").onclick = () => { prefs.media.big = !prefs.media.big; savePrefs(); mediaUI(); };
$("m-x").onclick = () => { prefs.media.show = false; savePrefs(); mediaUI(); };
grip($("mgrip"), (e, st) => { if (e.target.closest("button,input")) return; const m = $("media"); if (!st.r) st.r = m.getBoundingClientRect(); m.style.left = Math.max(0, Math.min(innerWidth - 120, st.r.left + e.clientX - st.x)) + "px"; m.style.top = Math.max(0, Math.min(innerHeight - 60, st.r.top + e.clientY - st.y)) + "px"; },
  () => { const r = $("media").getBoundingClientRect(); prefs.media.x = r.left; prefs.media.y = r.top; savePrefs(); });
$("ai-th-go").onclick = aiTheme; $("ai-th").onkeydown = (e) => { if (e.key === "Enter") aiTheme(); };
$("s-padbtns").onchange = (e) => { const all = [...document.querySelectorAll("[data-pg2]:checked")].map((i) => i.dataset.pg2); if (all.length > 6) { e.target.checked = false; return toast("Up to 6 groups"); } prefs.padBtns = all; savePrefs(); padBtnsUI(); };
$("s-mask").onchange = (e) => { const k = e.target.dataset.mask; if (!k) return; prefs.mask = { ...(prefs.mask || {}), [k]: e.target.checked }; savePrefs(); maskUI(); };
$("s-snd").onchange = (e) => { const k = e.target.dataset.snd; if (!k) return; prefs.snd = { ...(prefs.snd || {}), [k]: e.target.value }; savePrefs(); snd(k); };
$("s-snd").onclick = (e) => { const k = e.target.dataset.sndp; if (k) snd(k); };
$("s-fx").addEventListener("change", async (e) => { const C = fxCfg(), el = e.target; const k = el.dataset.fxs || el.dataset.fxl || el.dataset.fxu;
  if (el.id === "fx-on") { C.on = el.checked; savePrefs(); return; } if (el.id === "fx-pct") { C.runPct = Math.max(20, Math.min(95, +el.value || 60)); savePrefs(); return; } if (!k) return; C.slots[k] = C.slots[k] || {};
  if (el.dataset.fxs) C.slots[k].start = Math.max(0, +el.value || 0); else if (el.dataset.fxl) C.slots[k].len = Math.max(0.5, Math.min(30, +el.value || 8));
  else if (el.dataset.fxu) { const f = el.files[0]; if (!f) return; if (f.size > 15e6) return toast("Max 15 MB per clip"); await fxPut(k, { blob: f, name: f.name }); C.slots[k].name = f.name.slice(0, 40); fxHave[k] = true; fxUI(); toast(`🎵 Saved for "${FX_SLOTS[k]}" (on this device)`); }
  savePrefs(); });
$("s-fx").addEventListener("click", async (e) => { const p = e.target.closest("[data-fxp]"), x = e.target.closest("[data-fxx]"); if (p) { const k = p.dataset.fxp; fxEvent(k, k === "hit_sl" ? -250 : 420); }
  if (x) { const k = x.dataset.fxx; await fxPut(k, null); fxHave[k] = false; if (fxCfg().slots[k]) delete fxCfg().slots[k].name; savePrefs(); fxUI(); } });
$("s-intro").onclick = () => welcomeIntro(true); $("s-tour").onclick = () => kTour();
$("s-sndfile").onchange = (e) => { const f = e.target.files[0]; if (!f) return; if (f.size > 300000) return toast("Max 300 KB"); const r = new FileReader(); r.onload = () => { try { localStorage.setItem("rw-snd", r.result); toast("Sound saved. Pick 'My sound' for any event."); tone("custom"); } catch (er) { toast("Couldn't save the sound on this device"); } }; r.readAsDataURL(f); };
$("s-lockgo").onclick = async () => { let v = $("s-lock").value; if (v === "0") return; if (v === "custom") { v = await ask("Lock out for how many hours?", "3"); if (!v || !(+v > 0)) return; }
  const until = v === "day" ? new Date(new Date().setHours(23, 59, 0, 0)).getTime() : Date.now() + +v * 3600e3; if (!(await kAsk("Lock yourself out of trading until " + new Date(until).toLocaleString() + "? You can't undo this.", { ok: "Lock me out", danger: true }))) return;
  prefs.lockUntil = until; savePrefs(); lockUI(); toast("🔒 Locked out"); };
$("s-speed").onclick = (e) => { const b = e.target.closest("[data-sp]"); if (!b) return; prefs.speed = b.dataset.sp; savePrefs(); speedUI(); };
$("pbe").onclick = beNow; $("pcan").onclick = () => { cancelAll(); snd("cancel"); }; $("pflat").onclick = flatten; $("pclose2").onclick = () => closeAll(); $("prev2").onclick = reverse;
$("dtb").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; const d = drawings.find((z) => z.id === +$("dtb").dataset.id); if (!d) return;
  if (b.dataset.act === "col") { $("dtb").querySelector(".dcols").classList.toggle("hidden"); return; } if (b.dataset.act === "wcyc") { const W = [1, 2, 3, 4], k = W.indexOf(Math.round(d.w || 1.4)); d.w = W[(k + 1) % W.length]; } else if (b.dataset.act === "dcyc") { const D = ["solid", "dash", "dot"]; d.dash = D[(D.indexOf(d.dash || "solid") + 1) % 3]; } else if (b.dataset.c) d.color = b.dataset.c; else if (b.dataset.w) d.w = +b.dataset.w; else if (b.dataset.dash) d.dash = b.dataset.dash;
  else if (b.dataset.act === "set") { $("dtb").classList.add("hidden"); return toolSettings(d); } else if (b.dataset.act === "preset") { const r = b.getBoundingClientRect(); return presetMenu(d, r.left, r.bottom + 4); } else if (b.dataset.act === "label") { const r = b.getBoundingClientRect(); return labelPop(d, r); } else if (b.dataset.act === "lock") d.locked = !d.locked;
  else if (b.dataset.act === "del") { disarmTool(d); drawings = drawings.filter((z) => z !== d); if (sel === d) sel = null; if (hov === d) hov = null; $("dtb").classList.add("hidden"); repaintAll(); return; }
  repaintAll(); sel = d; dtbShow(dtbP); };
$("dtb").onmouseleave = () => { if (!$("dtb").querySelector(".dcols:not(.hidden)")) dtbShow(dtbP); };
$("dtb").addEventListener("change", (e) => { if (e.target.id !== "cpick") return; const d = drawings.find((z) => z.id === +$("dtb").dataset.id), v = e.target.value; if (!d) return;
  prefs.myCols = [v, ...(prefs.myCols || []).filter((x) => x !== v)].slice(0, 10); savePrefs(); d.color = v; repaintAll(); sel = d; dtbShow(dtbP); $("dtb").querySelector(".dcols").classList.remove("hidden"); });
$("dtb").addEventListener("contextmenu", (e) => { const b = e.target.closest("[data-my]"); if (!b) return; e.preventDefault(); prefs.myCols = (prefs.myCols || []).filter((x) => x !== b.dataset.c); savePrefs(); dtbShow(dtbP); $("dtb").querySelector(".dcols").classList.remove("hidden"); });
$("chartsetbtn").onclick = () => { fillSettings(); chartSetUI(); $("chartset").classList.remove("hidden"); };
$("cs-x").onclick = () => $("chartset").classList.add("hidden"); $("chartset").onclick = (e) => { if (e.target.id === "chartset") $("chartset").classList.add("hidden"); };
$("cs-sym").onclick = (e) => { const b = e.target.closest("[data-s]"); if (!b || b.dataset.s === sym) return; $("sym").value = b.dataset.s; $("sym").onchange(); chartSetUI(); };
$("cs-save").onclick = () => { prefs.sync = { sym: $("cs-ssym").checked, int: $("cs-sint").checked, cross: $("cs-scross").checked, time: $("cs-stime").checked, range: $("cs-srange").checked }; saveSettings(); if (B["1m"].bars.length) loadOthers().then(() => { rebuildAll(); requestAnimationFrame(() => panes.forEach(resetChart)); }); else panes.forEach(label); $("chartset").classList.add("hidden"); toast("Chart settings saved"); };   // KING_SYMJUMP
$("s-save2").onclick = () => { saveSettings(); $("s-msg2").textContent = "Saved"; };
$("charts").addEventListener("click", (e) => { if (e.target.closest(".lname")) symMenu(e); });
$("jrows").addEventListener("click", (e) => { if (e.target.closest("input,button,a,textarea,select")) return; const tr = e.target.closest("tr[data-id]"); if (!tr) return; const t = jT.find((x) => String(x.id) === tr.dataset.id); if (t) tradeDetail(t); });   // KING_JDETAIL
$("jc-grid").onclick = (e) => { const b = e.target.closest("[data-day]"); if (!b) return; jDay = jDay === b.dataset.day ? null : b.dataset.day; loadJournal(); };
$("jc-prev").onclick = () => { const [y, m] = jMonth.split("-").map(Number), d = new Date(Date.UTC(y, m - 2, 1)); jMonth = d.toISOString().slice(0, 7); jDay = null; calUI(); loadJournal(); };
$("jc-next").onclick = () => { const [y, m] = jMonth.split("-").map(Number), d = new Date(Date.UTC(y, m, 1)); jMonth = d.toISOString().slice(0, 7); jDay = null; calUI(); loadJournal(); };
$("jc-all").onclick = () => { jDay = null; loadJournal(); };
$("frbtn").onclick = () => { if (prefs.side && !$("md-friends").classList.contains("hidden")) { prefs.side = false; savePrefs(); sideUI(); } else frOpen(); };
$("sfr-open").onclick = () => view("friends");
/* KING_APPTHEMES: old theme grid click handler removed */
$("helpbtn").onclick = helpDlg; addEventListener("keydown", (e) => { if (e.key === "Escape" && document.querySelector(".tourbox")) { document.querySelectorAll(".tourbox,.tourspot").forEach((x) => x.remove()); prefs.toured = APP_VERSION; savePrefs(); } });
$("chat-send").onclick = sendChat; $("chat-in").onkeydown = (e) => { if (e.key === "Enter") sendChat(); };
// KING_FRIENDS2 wiring
$("chat-plus").onclick = () => $("chat-file").click(); $("chat-file").onchange = (e) => { addFiles([...e.target.files]); e.target.value = ""; };
$("chat-in").addEventListener("paste", (e) => { const fs = [...(e.clipboardData && e.clipboardData.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
$("chat-att").onclick = (e) => { const b = e.target.closest("[data-rm]"); if (b) { chatPending.splice(+b.dataset.rm, 1); drawPending(); } };
(() => { const mic = $("chat-mic"); let downAt = 0, stopUp = false;   // hold to talk, or click to start and click again to send
  mic.addEventListener("pointerdown", () => { downAt = Date.now(); stopUp = !!micRec; if (!micRec) micToggle(); });
  mic.addEventListener("pointerup", () => { if (micRec && (stopUp || Date.now() - downAt > 450)) micRec.stop(); }); })();
$("fch-tabs").onclick = (e) => { const b = e.target.closest("[data-c]"); if (b) chatTab(b.dataset.c); };
$("fr-invite").onclick = (e) => inviteMenu(e.currentTarget); $("fr-sug").onclick = () => frSug($("f-sg").classList.contains("hidden")); $("sg-close").onclick = () => frSug(false);
document.addEventListener("click", (e) => { const t = e.target.closest("[data-pm]"); if (!t || !t.dataset.pm || t.closest(".frpop")) return; if (!t.closest("#v-friends,.fchat,#md-friends")) return; e.preventDefault(); const r = t.getBoundingClientRect(); personMenu(t.dataset.pm, r.left, r.bottom + 6); });
document.addEventListener("contextmenu", (e) => { const t = e.target.closest(".fchat .cn,.fchat .av,#fr-status .frp,#lb-list td"); if (!t) return; const row = t.closest("[data-uid],[data-pm]"), uid = (t.dataset && t.dataset.pm) || (row && (row.dataset.uid || row.dataset.pm)); if (!uid) return; e.preventDefault(); personMenu(uid, e.clientX, e.clientY); });
$("ltabs").onclick = (e) => { const b = e.target.closest("[data-l]"); if (b) ltab(b.dataset.l); }; $("rl-spoil").onchange = renderRL;
$("rl-list").onclick = (e) => { const b = e.target.closest("[data-rday]"); if (b) replayReese(reese.find((r) => r.id === b.dataset.rday)); };
$("qz-go").onclick = quizNext; $("qz-take").onclick = () => quizAnswer(true); $("qz-fade").onclick = () => quizAnswer(false); $("qz-more").onclick = quizNext; $("qz-stop").onclick = quizStop;
$("co-lessons").onclick = (e) => { const b = e.target.closest("[data-les]"); if (b) lessonDlg(+b.dataset.les); };
$("co-weeks").onclick = async (e) => { const b = e.target.closest("[data-wk]"); if (!b) { const c = e.target.closest(".gw"); if (c) c.classList.toggle("open"); return; } if (pos.qty || orders.length) return toast("Close positions and cancel orders first");   // KING_LEARN2: Sunday 18:00 or Monday 9:29
  const d = new Date(b.dataset.wk + "T12:00:00Z"); if (b.dataset.at === "sun") d.setUTCDate(d.getUTCDate() - 1); $("sym").value = "NQ"; $("start").value = d.toISOString().slice(0, 10) + (b.dataset.at === "sun" ? "T17:59" : "T09:29"); view("trade"); await loadReplay(); };
$("ev-list").onclick = (e) => { const b = e.target.closest("[data-buy]"); if (b) buyEval(b.dataset.buy); };
$("dockbtn").onclick = () => { prefs.dockClosed = !prefs.dockClosed; savePrefs(); dockUI(); };
$("tfbar").onclick = (e) => { const b = e.target.closest(".tf"); if (b) setPaneTf(active, b.dataset.tf); };
$("ranges").onclick = (e) => { const b = e.target.closest("[data-r]"); if (b) showRange(+b.dataset.r); };

$("sc-pct").onclick = () => setScale("pct"); $("sc-log").onclick = () => setScale("log"); $("sc-auto").onclick = () => setScale("auto");
$("indbtn").onclick = indMenu; $("shotbtn").onclick = saveShot; $("sidebtn").onclick = () => { prefs.side = !prefs.side; savePrefs(); sideUI(); };
$("fullbtn").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
$("qdn").onclick = () => setLots(prefs.lots - 1); $("qup").onclick = () => setLots(prefs.lots + 1);
$("padmore").onclick = () => { prefs.pad.more = !prefs.pad.more; savePrefs(); padUI(); };
$("padshow").onclick = () => { prefs.pad.show = !prefs.pad.show; savePrefs(); padUI(); }; $("padx").onclick = () => { prefs.pad.show = false; savePrefs(); padUI(); };
$("lots").onclick = (e) => { const n = +e.target.dataset.lot; if (!n) return; setLots(n); };
$("pbuy").onclick = () => market(1); $("psell").onclick = () => market(-1); $("pjb").onclick = joinBid; $("pja").onclick = joinAsk;
$("scancel").onclick = cancelAll; $("sflat").onclick = flatten; $("d-buy").onclick = () => market(1); $("d-sell").onclick = () => market(-1); $("d-jb").onclick = joinBid; $("d-ja").onclick = joinAsk; $("d-close").onclick = () => closeAll(); $("d-rev").onclick = reverse;
let oside = 1;
$("o-buy").onclick = () => { oside = 1; $("o-buy").classList.add("on"); $("o-sell").classList.remove("on"); if (draft) { draft.side = 1; drawOrders(); } };
$("o-sell").onclick = () => { oside = -1; $("o-sell").classList.add("on"); $("o-buy").classList.remove("on"); if (draft) { draft.side = -1; drawOrders(); } };
document.querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => { $("o-qty").value = Math.max(1, (+$("o-qty").value || 1) + +b.dataset.q); refresh(); }));
["o-sl", "o-tp", "o-qty"].forEach((k) => ($(k).oninput = refresh));
$("o-type").onchange = () => { const t = $("o-type").value; $("o-pxrow").classList.toggle("hidden", t === "market"); if (t === "market") draft = null; else if (last() != null) { draft = { side: oside, type: t, price: rnd(+$("o-px").value || last() - oside * 10) }; $("o-px").value = draft.price; } drawOrders(); };
$("o-px").oninput = () => { if (draft) { draft.price = rnd(+$("o-px").value); drawOrders(); } };
$("o-send").onclick = () => { oSize(); const ty = $("o-type").value, q = +$("o-qty").value || 1, slOn = !$("o-slon") || $("o-slon").checked, tpOn = !$("o-tpon") || $("o-tpon").checked, br = { slPts: slOn ? +$("o-sl").value || 0 : 0, tpPts: tpOn ? +$("o-tp").value || 0 : 0, trail: slOn && $("o-trail").checked ? +$("o-sl").value : 0 };   // KING_BRTOGGLE
  if (ty === "market") { if (canTrade()) fill(oside, q, last(), nowT(), br); return; } const p = draft ? draft.price : +$("o-px").value; if (!p) return toast("Set a price (drag the draft line)");
  place(oside, ty, p, q, br); draft = null; $("o-type").value = "market"; $("o-pxrow").classList.add("hidden"); drawOrders(); };
$("b-pos").onclick = (e) => { const a = e.target.dataset.a; if (a === "close") closeAll(); if (a === "rev") reverse(); if (a === "be") toBE(); };
$("b-ord").onclick = (e) => { const c = +e.target.dataset.c; if (c) { const o = orders.find((z) => z.id === c); orders = orders.filter((z) => z.id !== c); const d = o && drawings.find((z) => z.id === o.tool); if (d) d.state = "idle"; drawOrders(); refresh(); repaintAll(); } };
$("s-save").onclick = saveSettings; $("j-sym").onchange = loadJournal; $("j-csv").onclick = exportCsv;
$("j-notion").onclick = async () => { $("j-msg").textContent = "Syncing…"; try { const r = await notion("sync"); $("j-msg").textContent = "Sent " + r.synced + " trades to Notion"; loadJournal(); } catch (e) { $("j-msg").textContent = e.message; } };
$("jrows").addEventListener("change", (e) => { if (e.target.classList.contains("note")) db.note(e.target.closest("tr").dataset.id, e.target.value); });
$("jrows").addEventListener("click", (e) => { if (e.target.classList.contains("cardbtn")) { const t = jT.find((x) => x.id === e.target.closest("tr").dataset.id); if (t) shareCard(t, false); return; } if (!e.target.classList.contains("sharebtn")) return; const t = jT.find((x) => x.id === e.target.closest("tr").dataset.id); if (t) shareTrade(t); });
$("jrows").addEventListener("click", async (e) => { if (!e.target.classList.contains("shotlink")) return; e.preventDefault(); const t = jT.find((x) => x.id === e.target.closest("tr").dataset.id); const { data } = await sb.storage.from("shots").createSignedUrl(t.shots[0], 300); if (data) window.open(data.signedUrl, "_blank"); });
/* KING_CONNSIGNIN (Nov 13 night shift, TEST): the Connections buttons use the same sign-ins as the media panel (Spotify PKCE / Google token, each person's own account) */
function connUI() { for (const b of document.querySelectorAll(".soonbtn")) { const sp = b.dataset.svc === "Spotify", on = !!jget(sp ? "kz-sp" : "kz-yt"), ready = !!MCFG()[sp ? "spotify" : "google"];
  b.textContent = on ? `${b.dataset.svc} connected ✓ (sign out)` : ready ? `Connect ${b.dataset.svc}` : `Connect ${b.dataset.svc} (coming soon)`; b.classList.toggle("ghost", on); } }
document.querySelectorAll(".soonbtn").forEach((b) => (b.onclick = async () => { const sp = b.dataset.svc === "Spotify", key = sp ? "kz-sp" : "kz-yt";
  if (jget(key)) { jset(key, null); toast(b.dataset.svc + " signed out"); return connUI(); }
  if (!MCFG()[sp ? "spotify" : "google"]) return toast(b.dataset.svc + " sign-in is coming soon");
  try { await (sp ? spConnect() : ytConnect()); } catch (e) { toast(e.message); } setTimeout(connUI, 1500); }));
try { connUI(); } catch (e) {}
$("n-src").onchange = async () => { const o = $("n-src").selectedOptions[0]; try { await notion("set_source", { db_id: $("n-src").value, title: o ? o.textContent : "" }); if ($("n-src").value) nImport(); } catch (e) { $("n-impinfo").textContent = e.message; } };
$("n-imp").onclick = () => nImport();
$("n-showreal").onchange = () => { prefs.showReal = $("n-showreal").checked; savePrefs && savePrefs(); panes.forEach((p) => p && (p._mkk = null)); };
$("n-oauth").onclick = async () => { try { const r = await notion("oauth_url"); location.href = r.url; } catch (e) { nmsg(e.message); } };
$("n-save").onclick = async () => { nmsg("Checking token…"); try { await notion("save_token", { token: $("n-token").value }); $("n-token").value = ""; nmsg(""); notionUI(); } catch (e) { nmsg(e.message); } };
$("n-create").onclick = async () => { const id = $("n-pages").value; if (!id) return nmsg("Share a page with your integration first, then reload"); nmsg("Creating…"); try { await notion("setup", { page_id: id }); nmsg("Journal created. New trades will show up there."); notionUI(); } catch (e) { nmsg(e.message); } };
$("n-sync").onclick = async () => { nmsg("Syncing…"); try { const r = await notion("sync"); nmsg("Sent " + r.synced + " trades"); } catch (e) { nmsg(e.message); } };
$("n-auto").onchange = async () => { notionAuto = $("n-auto").checked; await notion("auto", { on: notionAuto }).catch(() => {}); };
$("n-off").onclick = async () => { if (!(await kAsk("Disconnect Notion? Your Notion journal stays in Notion.", { ok: "Disconnect", danger: true }))) return; await notion("disconnect").catch(() => {}); notionUI(); };
$("ad-add").onclick = async () => { const e = $("ad-email").value.trim().toLowerCase(); if (!e) return; const { error } = await sb.from("allowlist").insert({ email: e, role: "waitlist" }); if (error) alert(error.message); $("ad-email").value = ""; loadAdmin(); };
$("ad-list").addEventListener("click", async (e) => { if (e.target.id === "ad-launch") { if (!(await kAsk("Open KAIROS to everyone on the waitlist?", { ok: "Open it" }))) return; await sb.from("allowlist").update({ role: "member" }).eq("role", "waitlist"); return loadAdmin(); }
  if (e.target.dataset.role) { await sb.from("allowlist").update({ role: e.target.dataset.to }).eq("email", e.target.dataset.role); return loadAdmin(); } const em = e.target.dataset.del; if (!em || !(await kAsk("Remove " + em + "? Their saved data stays, they just can't get in.", { ok: "Remove", danger: true }))) return; await sb.from("allowlist").delete().eq("email", em); loadAdmin(); });
$("ad-feat").addEventListener("change", async (e) => { const k = e.target.dataset.feat; if (k) await sb.from("features").update({ enabled: e.target.checked, updated_at: new Date().toISOString() }).eq("key", k); });
document.addEventListener("keydown", (e) => {
  if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName) || $("v-trade").classList.contains("hidden") || !$("dlg").classList.contains("hidden")) return; const k = e.key.toLowerCase(), K = prefs.keys;
  if (e.code === "Space") { e.preventDefault(); play(); } else if (e.key === "ArrowRight") { pause(); stepUnit(); } else if (e.key === "ArrowLeft") { pause(); stepBack(); }
  else if (e.key === "Escape") { setTool(ptTool()); sel = null; hideCtx(); repaintAll(); } else if ((e.key === "Delete" || e.key === "Backspace") && sel) { if (sel.state === "armed") disarmTool(sel); drawings = drawings.filter((d) => d !== sel); sel = null; repaintAll(); }
  else if (k === K.buy) market(1); else if (k === K.sell) market(-1); else if (k === K.joinbid) joinBid(); else if (k === K.joinask) joinAsk(); else if (k === K.reverse) reverse(); else if (k === K.flatten) flatten(); else if (k === K.cancel) cancelAll(); else if (k === K.be) beNow(); else if (k === K.close) closeAll();
  else if (k === K.trend) setTool("trend"); else if (k === K.hline) setTool("hline"); else if (k === K.vline) setTool("vline"); else if (k === K.rect) setTool("rect"); else if (k === K.long) setTool("long"); else if (k === K.short) setTool("short"); else if (k === K.measure) setTool("measure");
});
addEventListener("resize", () => { padUI(); repaintAll(); });
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" && !user) boot(); });
boot();

/* KING_TOOLRAIL (Nov 11, King's Brief 3): Tradesea / TradingView-style tool rail. Tools sit in groups; the group button shows the last tool you used
   from it; the small corner triangle (or right-click... no, right-click stays "add to favorites") opens a flyout with every tool, its name and hot key. */
function tgSync(t) { const it = document.querySelector('#tools .tfly [data-tool="' + t + '"]'); if (!it) { document.querySelectorAll("#tools .tg").forEach((g) => g.classList.toggle("act", !!g.querySelector('[data-tool="' + t + '"]'))); return; }
  const g = it.closest(".tg"), m = g.querySelector(".tgm"); if (m && m.dataset.tool !== t) { m.dataset.tool = t; m.title = it.title; m.innerHTML = it.querySelector(".ti").innerHTML; m.classList.toggle("lp", t === "long"); m.classList.toggle("sp", t === "short"); m.classList.add("on"); }
  try { prefs.tg = prefs.tg || {}; if (prefs.tg[g.dataset.g] !== t) { prefs.tg[g.dataset.g] = t; } } catch (e) {}
  document.querySelectorAll("#tools .tg").forEach((x) => x.classList.toggle("act", x === g)); tgClose(); }
function tgClose() { document.querySelectorAll("#tools .tfly").forEach((f) => f.classList.add("hidden")); document.querySelectorAll("#tools .tgx.open").forEach((b) => b.classList.remove("open")); }
function tgOpen(g) { const f = document.querySelector('#tools .tfly[data-g="' + g + '"]'), x = document.querySelector('#tools .tgx[data-g="' + g + '"]'); if (!f) return; const was = !f.classList.contains("hidden"); tgClose(); if (was) return;
  const r = f.closest(".tg").getBoundingClientRect(); f.classList.remove("hidden"); x && x.classList.add("open"); f.style.left = r.right + 6 + "px"; f.style.top = Math.max(8, Math.min(innerHeight - f.offsetHeight - 8, r.top - 4)) + "px"; }
function tgRestore() { try { const m = (prefs && prefs.tg) || {}; Object.entries(m).forEach(([g, t]) => { const it = document.querySelector('#tools .tfly[data-g="' + g + '"] [data-tool="' + t + '"]'), mb = document.querySelector('#tools .tg[data-g="' + g + '"] .tgm'); if (it && mb) { mb.dataset.tool = t; mb.title = it.title; mb.innerHTML = it.querySelector(".ti").innerHTML; mb.classList.toggle("lp", t === "long"); mb.classList.toggle("sp", t === "short"); } }); } catch (e) {} }
document.addEventListener("click", (e) => { const x = e.target.closest("#tools .tgx"); if (x) { e.stopPropagation(); return tgOpen(x.dataset.g); } if (window.__tgHold && e.target.closest("#tools .tgm")) return; if (!e.target.closest("#tools .tfly")) tgClose(); }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") tgClose(); });
// long-press a group button also opens its flyout (touch + mouse), like Tradesea
// KING_HOLDPICK (Nov 12 walkthrough): hold → the flyout opens and stays open (the release no longer re-picks the old tool and
// closes it); slide onto a tool and let go to pick it, or let go and click one.
(() => { let lp = null, opened = false; document.addEventListener("pointerdown", (e) => { const m = e.target.closest("#tools .tgm"); if (!m) return; const g = m.closest(".tg"); if (!g.querySelector(".tfly")) return; opened = false; lp = setTimeout(() => { lp = null; opened = window.__tgHold = true; tgOpen(g.dataset.g); }, 380); });
  document.addEventListener("pointerup", (e) => { if (lp) { clearTimeout(lp); lp = null; } if (!opened) return;
    const el = document.elementFromPoint(e.clientX, e.clientY), it = el && el.closest("#tools .tfly [data-tool]"); if (it) { opened = window.__tgHold = false; it.click(); } });
  document.addEventListener("click", (e) => { if (opened && e.target.closest("#tools .tgm")) { opened = window.__tgHold = false; e.stopPropagation(); e.preventDefault(); } }, true);
  ["pointercancel"].forEach((k) => document.addEventListener(k, () => { if (lp) { clearTimeout(lp); lp = null; } })); })();

/* KING_LABELS (Nov 11, Brief 3): every drawing gets quick labels (Entry, Stop, Target, Liquidity, FVG…) plus a free text box, on top of presets */
const QUICK_LABELS = ["Entry", "Stop", "Target", "Liquidity", "BSL", "SSL", "FVG", "IFVG", "OB", "PDH", "PDL", "Data H", "Data L", "OTE"];
function labelPop(d, r) { document.getElementById("lblpop")?.remove(); const el = document.createElement("div"); el.id = "lblpop"; el.className = "lblpop";
  const cur = d.type === "text" ? d.text || "" : d.label || "";
  el.innerHTML = `<div class="lp-h">Label</div><div class="lp-chips">${QUICK_LABELS.map((q) => `<button class="lp-c ${cur === q ? "on" : ""}" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>
    <div class="lp-row"><input id="lp-in" maxlength="60" placeholder="Or type your own…" value="${esc(cur)}"><button class="primary" id="lp-ok">Set</button></div>${cur ? '<button class="lp-clr" id="lp-clr">Remove label</button>' : ""}`;
  document.body.appendChild(el); el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, r.left - 40)) + "px"; el.style.top = Math.min(innerHeight - el.offsetHeight - 8, r.bottom + 6) + "px";
  const set = (v) => { v = (v || "").trim().slice(0, 60); if (d.type === "text") { if (v) d.text = v; } else d.label = v; close(); repaintAll(); try { saveDrawings && saveDrawings(); } catch (e) {} };
  const close = () => { el.remove(); removeEventListener("pointerdown", out, true); }, out = (ev) => { if (!el.contains(ev.target)) close(); };
  setTimeout(() => addEventListener("pointerdown", out, true), 0);
  el.querySelectorAll(".lp-c").forEach((b) => (b.onclick = () => set(b.dataset.q))); $("lp-ok").onclick = () => set($("lp-in").value);
  $("lp-in").onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") set($("lp-in").value); if (e.key === "Escape") close(); }; if ($("lp-clr")) $("lp-clr").onclick = () => set("");
  setTimeout(() => $("lp-in") && $("lp-in").focus(), 30); }

/* KING_FIXBUBBLE (Nov 11, Brief 3): a small bubble bottom-right on every screen; tap → Fix / Idea card that goes into the same fix box as Friends → Suggest.
   Tips slide out next to it every few minutes (Settings → Feature tips, or "Don't show tips" on any tip turns them off). */
(() => { const w = document.createElement("div"); w.id = "fxb"; w.innerHTML = `<div id="fxb-tip" class="fxb-tip hidden"><span id="fxb-tt"></span><button id="fxb-tx" title="Hide">×</button><button id="fxb-toff" class="fxb-off">Don't show tips</button></div>
  <div id="fxb-card" class="fxb-card hidden"><div class="fxb-h"><b>Send to Claude</b><button id="fxb-x" title="Close">×</button></div><div class="seg fxb-seg"><button data-k="fix" class="on">🔧 Fix</button><button data-k="idea">💡 Idea</button></div>
  <textarea id="fxb-in" maxlength="1000" placeholder="What should change? Where is it, and what should it do? (Ctrl+V pastes a screenshot)"></textarea>
  <div class="fxb-shot"><button class="ghost small" id="fxb-paste" title="Win+Shift+S, then click here">📋 Paste my last screenshot</button><button class="ghost small" id="fxb-snap" title="Grab the chart as it is now">📷 Snap the chart</button><span id="fxb-imgs"></span></div><div class="fxb-f"><span class="tiny muted" id="fxb-where"></span><button class="primary" id="fxb-go">Send</button></div></div>
  <button id="fxb-b" class="fxb-b" title="Fix or idea → Claude"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 00-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 005.2-5.4l-2.5 2.5-2.3-.5-.5-2.3z"/></svg></button>`;
  document.body.appendChild(w); let kind = "fix", tipT = null, idx = Math.floor(Math.random() * KTIPS.length);
  const where = () => { const v = document.querySelector(".vtab.on[data-view]"); return v ? (v.title || v.dataset.view) : "app"; };
  const open = (on) => { $("fxb-card").classList.toggle("hidden", !on); $("fxb-tip").classList.add("hidden"); if (on) { $("fxb-where").textContent = "From: " + where(); setTimeout(() => $("fxb-in").focus(), 30); } };
  $("fxb-b").onclick = () => open($("fxb-card").classList.contains("hidden")); $("fxb-x").onclick = () => open(false);
  $("fxtop").onclick = () => open($("fxb-card").classList.contains("hidden"));   // KING_FIXTOP (Nov 12 walkthrough): the top-bar button opens the same card
  const setKind = (k) => { kind = k; $("fxb-card").dataset.kind = k; w.querySelectorAll(".fxb-seg button").forEach((x) => x.classList.toggle("on", x.dataset.k === k));   // KING_FBKIND (King): the buttons tag + color the message
    $("fxb-in").placeholder = k === "fix" ? "🔧 What's broken? Where is it, and what should it do instead? (Ctrl+V pastes a screenshot)" : "💡 What's your idea? What should it do and why? (Ctrl+V pastes a screenshot)"; $("fxb-go").textContent = k === "fix" ? "Send fix" : "Send idea"; };
  w.querySelectorAll(".fxb-seg button").forEach((b) => b.addEventListener("pointerdown", (e) => { e.stopPropagation(); setKind(b.dataset.k); })); w.querySelectorAll(".fxb-seg button").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); setKind(b.dataset.k); })); setKind("fix");
  $("fxb-in").onkeydown = (e) => e.stopPropagation();
  /* KING_FIXSHOT (Nov 13): attach a screenshot to a fix (paste the last one from the clipboard, Ctrl+V, or snap the chart) */
  /* KING_FIXSHOT2 (King, Nov 13): up to 3 screenshots; tap one to see it full size, × removes it */
  let shots = []; const MAXS = 3;
  const drawShots = () => { $("fxb-imgs").innerHTML = shots.map((x, i) => `<span class="fxb-img"><img src="${x.u}" data-i="${i}" alt="" title="Tap to see it big"><button data-rm="${i}" title="Remove">×</button></span>`).join("");
    $("fxb-paste").disabled = $("fxb-snap").disabled = shots.length >= MAXS; };
  const setShot = (b) => { if (b === null) { shots.forEach((x) => URL.revokeObjectURL(x.u)); shots = []; return drawShots(); } if (shots.length >= MAXS) return toast("Up to " + MAXS + " screenshots per fix"); shots.push({ b, u: URL.createObjectURL(b) }); drawShots(); };
  $("fxb-imgs").onclick = (e) => { const rm = e.target.closest("[data-rm]"); if (rm) { const [x] = shots.splice(+rm.dataset.rm, 1); URL.revokeObjectURL(x.u); return drawShots(); }
    const im = e.target.closest("img[data-i]"); if (!im) return; const lb = document.createElement("div"); lb.className = "fxb-lb"; lb.innerHTML = `<img src="${im.src}" alt=""><button title="Close">×</button>`; lb.onclick = () => lb.remove();
    const esc = (k) => { if (k.key === "Escape") { lb.remove(); removeEventListener("keydown", esc, true); } }; addEventListener("keydown", esc, true); document.body.appendChild(lb); };
  $("fxb-paste").onclick = async () => { try { const items = await navigator.clipboard.read(); for (const it of items) { const ty = it.types.find((t) => t.startsWith("image/")); if (ty) return setShot(await it.getType(ty)); } toast("No screenshot on the clipboard. Press Win+Shift+S (Mac: Cmd+Ctrl+Shift+4) first."); } catch (e) { toast("Your browser blocked the clipboard. Click in the box and press Ctrl+V instead."); } };
  $("fxb-in").addEventListener("paste", (e) => { const f = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); setShot(f.getAsFile()); } });
  $("fxb-snap").onclick = async () => { try { const cv = kShot(panes[active]); setShot(await new Promise((r) => cv.toBlob(r, "image/png"))); } catch (e) { toast("Couldn't grab the chart"); } };
  const upShot = async () => { if (!shots.length || DEMO || !user) return ""; let out = "";
    for (const [i, x] of shots.entries()) { try { const path = `${user.id}/fix-${Date.now()}-${i + 1}.png`; const up = await sb.storage.from("shots").upload(path, x.b, { contentType: x.b.type || "image/png", upsert: true }); if (up.error) continue;
      const { data } = await sb.storage.from("shots").createSignedUrl(path, 60 * 60 * 24 * 30); if (data && data.signedUrl) out += "\n[screenshot] " + data.signedUrl; } catch (e) {} }
    return out; };
  $("fxb-go").onclick = async () => { const t = $("fxb-in").value.trim(); if (t.length < 3) return toast("Add a few words first"); const body = `[${where()}] ${t}` + await upShot();
    if (DEMO) (mem.sg = mem.sg || []).push({ id: "g" + Date.now(), user_id: "demo", body, kind, status: "new", votes: [], created_at: new Date().toISOString() });
    else { const { error } = await sb.from("suggestions").insert({ body, kind }); if (error) return toast(error.message); }
    $("fxb-in").value = ""; setShot(null); open(false); toast(kind === "fix" ? "🔧 Sent. Claude will look at it." : "💡 Idea sent."); try { renderSg(); } catch (e) {} };
  const tipsOn = () => prefs.tips !== false;
  const showTip = () => { if (!tipsOn() || !$("fxb-card").classList.contains("hidden") || document.hidden) return; idx = (idx + 1) % KTIPS.length; $("fxb-tt").textContent = KTIPS[idx]; const t = $("fxb-tip"); t.classList.remove("hidden"); clearTimeout(tipT); tipT = setTimeout(() => t.classList.add("hidden"), 12000); };
  $("fxb-tx").onclick = () => $("fxb-tip").classList.add("hidden"); $("fxb-toff").onclick = () => { prefs.tips = false; try { savePrefs(); } catch (e) {} $("fxb-tip").classList.add("hidden"); if ($("s-tips")) $("s-tips").checked = false; toast("Tips off. Turn them back on in Settings."); };
  setTimeout(showTip, 90 * 1000); setInterval(showTip, 5 * 60 * 1000); window.kTipNow = showTip; })();

$("s-live1s") && ($("s-live1s").onchange = () => { prefs.live1s = $("s-live1s").checked; savePrefs(); });   // KING_1S
$("s-tips") && ($("s-tips").onchange = () => { prefs.tips = $("s-tips").checked; savePrefs(); if (prefs.tips) window.kTipNow && kTipNow(); });

/* KING_RAIL (Nov 11, Brief 3): the left sidebar expands to show names (button at the bottom) and its edge drags to any width; the width is remembered per user */
(() => { const R = $("rail"); try { const lg = R.querySelector(".rlogo"); if (lg && !lg.querySelector(".kmark")) lg.insertAdjacentHTML("beforeend", '<span class="kmark">K</span><span class="kword">KAIROS</span>'); } catch (e) {}   // KING_MAST: new logo (K square + wordmark) for the masthead
  R.querySelectorAll(".ri").forEach((b) => { if (b.querySelector(".rl")) return; const t = (b.title || "").split(/[:(]/)[0].trim(); if (!t) return; const s = document.createElement("span"); s.className = "rl"; s.textContent = b.id === "railx" ? "Collapse" : ({ "KAIROS helper": "Helper", "Calendar": "Calendar" })[t] || t; b.appendChild(s); });
  const W = (w) => { w = Math.round(w); if (isPhone()) { R.style.width = ""; R.classList.remove("wide"); return; } R.style.width = w + "px"; R.classList.toggle("wide", w >= 120); $("railx").title = w >= 120 ? "Collapse the sidebar" : "Expand the sidebar (drag its edge to resize)"; };
  window.railUI = () => W(prefs.railW || 52);
  $("railx").onclick = () => { const cur = prefs.railW || 52; prefs.railW = cur >= 120 ? 52 : prefs.railWide || 200; savePrefs(); W(prefs.railW); };
  grip($("railgrip"), (e, st) => { if (st.w == null) { st.w = R.offsetWidth; R.style.transition = "none"; } let w = Math.max(52, Math.min(300, st.w + e.clientX - st.x)); if (w < 96) w = 52; prefs.railW = w; W(w); },
    () => { R.style.transition = ""; if (prefs.railW >= 120) prefs.railWide = prefs.railW; savePrefs(); }); railUI(); })();

/* KING_MEDIAWIN (Nov 11, Brief 3): the Spotify / YouTube / Reese window: drag it by its title bar, resize it from the corner (the video grows with it),
   a bigger see-through slider with a % readout, and a pop-out into its own window you can put on a side screen. Size and spot are remembered. */
function mediaLook() { const M = prefs.media || {}, m = $("media"), op = M.op || 100; if (M.pop && !window.kMediaDoc) M.pop = false; m.style.opacity = M.pop ? 1 : op / 100; $("m-op").value = op; if ($("m-opv")) $("m-opv").textContent = op + "%";
  if (M.w && !M.big && !M.pop) { m.style.width = Math.min(M.w, innerWidth - 20) + "px"; m.style.height = M.h ? Math.min(M.h, innerHeight - 20) + "px" : ""; } else if (!M.pop) { m.style.width = ""; m.style.height = ""; }
  if (M.pop) { m.style.width = "100%"; m.style.height = "100%"; }
  fitVideo(); }
// KING_MEDIAFIT (Nov 12 walkthrough): a big window no longer cuts the video off at the bottom. The video keeps 16:9 and
// takes the biggest size that fits both the width and the height left under the title bar (same in the pop-out window).
function fitVideo() { const m = $("media"), M = prefs.media || {}, sized = !!(M.pop || (M.h && !M.big)); m.classList.toggle("sized", sized);
  const f = m.querySelector(".vfr"); if (!f) return; if (!sized) { f.style.maxWidth = ""; return; }
  const vh = m.querySelector(".mvid .vh");   // KING_VIDFIT (King, Jan 1): measure the body itself; adding up the children also counted the window-tall resize edges, so the video was always 200px wide
  const avail = m.querySelector(".mbody").clientHeight - (vh ? vh.offsetHeight + 4 : 0) - 26; f.style.maxWidth = Math.max(200, Math.floor(avail * 16 / 9)) + "px"; }
grip($("mres"), (e, st) => { const m = $("media"); if (!st.r) st.r = m.getBoundingClientRect(); prefs.media.big = false; m.classList.remove("big");
  prefs.media.w = Math.max(300, Math.min(innerWidth - st.r.left - 8, st.r.width + e.clientX - st.x)); prefs.media.h = Math.max(220, Math.min(innerHeight - st.r.top - 8, st.r.height + e.clientY - st.y)); mediaLook(); }, () => savePrefs());
let mediaWin = null;
/* KING_POPFIX (King, Nov 28): popped out, the Media window works like docked (tabs, YouTube, Spotify, Reese), the pop button puts it back,
   closing the window puts it back in KAIROS, and it can be popped out again any time. */
function mediaBack() { const m = window.kMediaEl; if (!m || !window.kMediaDoc) return; const w = mediaWin; mediaWin = null; window.kMediaDoc = null; clearInterval(mediaBack.t);
  try { document.body.appendChild(m); } catch (e) {} m.classList.remove("popped"); prefs.media.pop = false; try { savePrefs(); } catch (e) {}
  try { mediaLook(); mediaUI(); } catch (e) {} const b = $("m-pop"); if (b) b.title = "Pop out into its own window (drag it to a side screen)";
  try { if (w && !w.closed) w.close(); } catch (e) {} }
async function mediaPop() { if (mediaWin || window.kMediaDoc) return mediaBack(); const m = $("media"); if (!m) return; window.kMediaEl = m;
  const w = Math.round(m.offsetWidth || 420), h = Math.round(m.offsetHeight || 560);
  try { if (window.documentPictureInPicture) mediaWin = await documentPictureInPicture.requestWindow({ width: w, height: h }); } catch (e) { mediaWin = null; }
  if (!mediaWin) { mediaWin = window.open("", "kairos-media", `popup=yes,width=${w},height=${h}`); if (!mediaWin) return toast("Pop-out was blocked by the browser"); }
  const d = mediaWin.document; d.title = "KAIROS · Media"; [...document.querySelectorAll('link[rel="stylesheet"], style')].forEach((n) => d.head.appendChild(n.cloneNode(true)));
  d.body.style.cssText = "margin:0;overflow:hidden"; d.body.className = document.body.className + " mpop"; d.documentElement.className = document.documentElement.className;
  prefs.media.pop = true; m.classList.add("popped"); d.body.appendChild(m); window.kMediaDoc = d; mediaLook(); const b = $("m-pop"); if (b) b.title = "Put it back in KAIROS";
  mediaWin.addEventListener("pagehide", mediaBack); mediaWin.addEventListener("resize", fitVideo); clearInterval(mediaBack.t); mediaBack.t = setInterval(() => { if (mediaWin && mediaWin.closed) mediaBack(); }, 600); }
$("m-pop").onclick = mediaPop;

/* KING_GRIDLINES (Nov 11, King's "grid in background toggle"): Chart settings → Canvas → Grid lines (None / Both / Vertical / Horizontal) + strength, like Tradesea's Canvas tab */
/* KING_GRIDCONTRAST (King, Nov 28: "grid lines aren't contrasted anymore"): the grid always reads against the chart's real background:
   dark lines on light charts, light lines on dark charts, whatever color was saved. */
function kLumG(c) { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || "").trim()); if (m) { const n = parseInt(m[1], 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; }
  const r = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(String(c || "")); return r ? (0.2126 * r[1] + 0.7152 * r[2] + 0.0722 * r[3]) / 255 : null; }
function kChartBgLum() { const C = (prefs && prefs.cs) || {}; if (C.bgk === "solid" && kLumG(C.bg1) != null) return kLumG(C.bg1);
  try { const el = document.querySelector(".pane, #charts, #app") || document.body; let n = el; while (n) { const b = getComputedStyle(n).backgroundColor; if (b && !/rgba\(0, 0, 0, 0\)|transparent/.test(b)) return kLumG(b); n = n.parentElement; } } catch (e) {}
  return document.body.classList.contains("ui2-light") ? 0.95 : 0.06; }
function gridOpts() { const g = (prefs && prefs.gridl) || "both"; let bgL = null; try { bgL = kLumG(kChartBg()); } catch (e) {} if (bgL == null) bgL = kChartBgLum(); const light = bgL > 0.5;
  let gc = (prefs && prefs.cs && prefs.cs.gridc) || "#ffffff"; const gl = kLumG(gc); if (gl == null || Math.abs(gl - bgL) < 0.35) gc = light ? "#14120e" : "#ffffff";
  const raw = prefs && prefs.gridA != null ? prefs.gridA : light ? 8 : 5, a = raw <= 0 ? 0 : Math.max(light ? 0.06 : 0.035, Math.min(30, raw) / 100), c = _rgba(gc, a);
  return { vertLines: { visible: g === "both" || g === "vert", color: c }, horzLines: { visible: g === "both" || g === "horz", color: c } }; }
function gridApply() { panes.forEach((p) => { try { p.chart.applyOptions({ grid: gridOpts() }); } catch (e) {} }); if ($("cs-grid")) { $("cs-grid").value = prefs.gridl || "both"; $("cs-grida").value = prefs.gridA != null ? prefs.gridA : 4; } }
$("cs-grid") && ($("cs-grid").onchange = () => { prefs.gridl = $("cs-grid").value; gridApply(); savePrefs(); });
$("cs-grida") && ($("cs-grida").oninput = () => { prefs.gridA = +$("cs-grida").value; gridApply(); }); $("cs-grida") && ($("cs-grida").onchange = savePrefs);

/* KING_RAILX (Nov 11, from King's Tradesea shots): magnet with Weak / Strong (flyout), lock all drawings, hide all drawings */
(() => { const m = $("magnet"), g = $("magg"); g.appendChild(m); m.classList.add("tgm");
  g.insertAdjacentHTML("beforeend", `<button class="tgx" data-g="mag" title="Magnet mode"><svg viewBox="0 0 6 6"><path d="M6 0v6H0z" fill="currentColor"/></svg></button><div class="tfly hidden" data-g="mag"><div class="tfh">Magnet</div>
    <button class="tool fi" data-mag="weak"><span class="ti">${m.innerHTML}</span><span class="tn">Weak magnet</span><kbd>near</kbd></button><button class="tool fi" data-mag="strong"><span class="ti">${m.innerHTML}</span><span class="tn">Strong magnet</span><kbd>always</kbd></button><button class="tool fi" data-mag="off"><span class="ti"></span><span class="tn">Off</span></button></div>`);
  window.magUI = () => { g.querySelectorAll("[data-mag]").forEach((b) => b.classList.toggle("on", prefs.magnet ? b.dataset.mag === (prefs.magMode || "weak") : b.dataset.mag === "off")); m.title = prefs.magnet ? `Magnet: ${prefs.magMode === "strong" ? "strong (always snaps)" : "weak (snaps when close)"}` : "Magnet: off";
    $("lockall").classList.toggle("on", !!(drawings.length && drawings.every((d) => d.locked))); $("hideall").classList.toggle("on", !!prefs.hideDraw); $("hideall").title = prefs.hideDraw ? "Show drawings" : "Hide all drawings"; };
  g.querySelectorAll("[data-mag]").forEach((b) => (b.onclick = () => { const k = b.dataset.mag; prefs.magnet = k !== "off"; if (k !== "off") prefs.magMode = k; m.classList.toggle("on", prefs.magnet); savePrefs(); magUI(); tgClose(); toast(k === "off" ? "Magnet off" : k === "strong" ? "Strong magnet" : "Weak magnet"); }));
  $("lockall").onclick = () => { const all = drawings.length && drawings.every((d) => d.locked); drawings.forEach((d) => (d.locked = !all)); repaintAll(); magUI(); toast(all ? "Drawings unlocked" : "All drawings locked"); };
  $("hideall").onclick = () => { prefs.hideDraw = !prefs.hideDraw; savePrefs(); repaintAll(); magUI(); toast(prefs.hideDraw ? "Drawings hidden" : "Drawings showing"); };
  const tm = toggleMagnet; window.toggleMagnet = function () { tm(); magUI(); }; m.onclick = () => window.toggleMagnet(); setTimeout(() => { try { magUI(); } catch (e) {} }, 0); })();

/* KING_AXISLBL + KING_ADDTEXT (Nov 11, from King's Tradesea shots): a selected drawing shows its prices as blue labels on the price axis; a selected line shows "+ Add text" along it (click it to label the line) */
function axisSync(p) { try { (p._axL || []).forEach((l) => p.series.removePriceLine(l)); } catch (e) {} p._axL = [];
  if (!p._ax) return; for (const v of p._ax) { try { p._axL.push(p.series.createPriceLine({ price: v, color: "#2962ff", lineVisible: false, axisLabelVisible: true, title: "", axisLabelColor: "#2962ff", axisLabelTextColor: "#fff" })); } catch (e) {} } }
document.addEventListener("pointerdown", (e) => { if (!sel || !sel._addAt || e.button !== 0) return; const pe = e.target.closest && e.target.closest(".pane"); if (!pe) return; const p = panes.find((q) => q.el === pe); if (!p || sel.pane !== p.i) return;
  const r = pe.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; if (Math.hypot(x - sel._addAt[0], y - sel._addAt[1]) > 26) return;
  e.stopPropagation(); e.preventDefault(); labelPop(sel, { left: e.clientX - 20, bottom: e.clientY + 6 }); }, true);

/* KING_CSTABS (Nov 12, King's Tradesea shots): Chart settings as tabs on the left */
document.querySelectorAll(".csnav [data-cst]").forEach((b) => (b.onclick = () => { document.querySelectorAll(".csnav [data-cst]").forEach((x) => x.classList.toggle("on", x === b)); document.querySelectorAll(".csp [data-csp]").forEach((s) => s.classList.toggle("hidden", s.dataset.csp !== b.dataset.cst)); }));

/* KING_MFE (Nov 12, night ideas): the trade review shows how far price went for you (MFE) and against you (MAE) between entry and exit, in points and R.
   Only bars you already replayed are used, so it never spoils what comes next. */
function mfeStats(t) { try { const bars = B["1m"].bars, lo = t.t_entry - 60, hi = t.t_exit; let up = 0, dn = 0;
    for (let k = 0; k < bars.length; k++) { const b = bars[k]; if (b.t < lo) continue; if (b.t > hi) break; const fav = t.dir > 0 ? b.h - t.entry : t.entry - b.l, adv = t.dir > 0 ? t.entry - b.l : b.h - t.entry; up = Math.max(up, fav); dn = Math.max(dn, adv); }
    const risk = t.stop != null ? Math.abs(t.entry - t.stop) : null; return { mfe: up, mae: dn, risk }; } catch (e) { return null; } }
function mfeLine(t) { const m = mfeStats(t); if (!m) return ""; const R = (x) => (m.risk ? ` (${(x / m.risk).toFixed(1)}R)` : "");
  const left = t.exit != null ? Math.max(0, m.mfe - Math.abs(t.exit - t.entry) * (Math.sign((t.exit - t.entry) * t.dir) || 0)) : 0;
  return `<div class="mfe"><span title="Most it went your way between entry and exit">▲ ${m.mfe.toFixed(2)} pts${R(m.mfe)}</span><span title="Most it went against you">▼ ${m.mae.toFixed(2)} pts${R(m.mae)}</span>${left > 0.01 ? `<span title="How much of the best move you gave back">left ${left.toFixed(2)} pts</span>` : ""}</div>`; }

/* KING_SPEED (Nov 12, night ideas): speed run = 10 take-or-fade setups in 5 minutes, scored, best kept */
let SPD = null, spdT = null;
function speedBestUI() { const b = (prefs.quiz || {}).speedBest; if ($("qz-best")) $("qz-best").textContent = b ? `Best speed run: ${b.right}/10 in ${Math.floor(b.secs / 60)}:${String(b.secs % 60).padStart(2, "0")}` : ""; }
function speedTick() { if (!SPD) return; const left = Math.max(0, Math.round((SPD.end - Date.now()) / 1000)); $("qz-clock").textContent = `⚡ ${SPD.n}/10 · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`; if (!left) speedEnd(); }
function speedEnd() { if (!SPD) return; clearInterval(spdT); const secs = Math.round((Math.min(Date.now(), SPD.end) - SPD.t0) / 1000), r = SPD.right; SPD = null; $("qz-clock").classList.add("hidden");
  const q = prefs.quiz || (prefs.quiz = { n: 0, right: 0, streak: 0, best: 0 }), b = q.speedBest; const better = !b || r > b.right || (r === b.right && secs < b.secs); if (better) q.speedBest = { right: r, secs }; savePrefs(); speedBestUI();
  quizStop(); view("learn"); toast(`⚡ Speed run: ${r}/10 right in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}${better ? " · new best!" : ""}`); if (better && r >= 7) addXp(20); }
$("qz-speed") && ($("qz-speed").onclick = async () => { SPD = { n: 0, right: 0, t0: Date.now(), end: Date.now() + 5 * 60 * 1000 }; $("qz-clock").classList.remove("hidden"); clearInterval(spdT); spdT = setInterval(speedTick, 500); speedTick(); await quizNext(); });
(() => { const qa = quizAnswer; window.quizAnswer = quizAnswer = async function (take) { const it = QZ && QZ.it; await qa(take); if (!SPD || !it) return; SPD.n++; if ((it.outcome === "win") === take) SPD.right++; speedTick(); if (SPD.n >= 10) return setTimeout(speedEnd, 900); setTimeout(() => SPD && quizNext(), 1100); }; })();
setTimeout(() => { try { speedBestUI(); } catch (e) {} }, 0);

/* KING_APLUS (Nov 12, night ideas): A+ only mode — with it on, a new trade is blocked until a strategy is picked and every one of its rules is ticked */
function aplusOk() { const s = curStrat(); if (!s) { toast("🅰️ A+ only: pick a strategy in the Checklist first"); if (!prefs.chkShow) { prefs.chkShow = true; chkUI(); } return false; }
  const miss = s.rules.filter((_, i) => !chk.has(i)); if (miss.length) { toast(`🅰️ A+ only: ${miss.length} rule${miss.length > 1 ? "s" : ""} not ticked (${miss.slice(0, 2).join(", ")}${miss.length > 2 ? "…" : ""})`); if (!prefs.chkShow) { prefs.chkShow = true; chkUI(); } return false; } return true; }
document.addEventListener("change", (e) => { if (e.target && e.target.id === "chk-ap") { prefs.aplus = e.target.checked; savePrefs(); toast(prefs.aplus ? "🅰️ A+ only is on: tick every rule before you enter" : "A+ only is off"); } });

/* KING_LFSIM (Nov 12, night ideas): runs your trades in the order you took them through a LucidFlex eval's rules
   (end-of-day trailing drawdown that locks at the starting balance, profit target, 50% consistency) and says the day you'd have passed or failed. */
function lfSim(tr, plan) { const [nm, start, R] = LUCID[plan]; const days = {}; for (const t of tr) { const d = sessDay(t.t_exit); days[d] = (days[d] || 0) + (+t.pnl || 0); }
  const order = Object.keys(days).sort(); let bal = start, peak = start, floor = start - R.mdd, best = 0, n = 0;
  for (const d of order) { n++; bal += days[d]; best = Math.max(best, days[d]); if (bal <= floor) return { nm, out: "fail", day: d, n, bal, why: `balance ${money(bal - start)} hit the drawdown line` };
    peak = Math.max(peak, bal); floor = Math.min(start, peak - R.mdd);   // EOD trailing, stops trailing at the starting balance
    const prof = bal - start; if (prof >= R.ptg) { const share = best / prof; if (!R.cons || share <= R.cons / 100) return { nm, out: "pass", day: d, n, bal, why: `hit ${money(prof)} with the biggest day ${Math.round(share * 100)}% of profit` };
      return { nm, out: "cons", day: d, n, bal, why: `hit the target but the biggest day is ${Math.round(share * 100)}% of profit (needs ${R.cons}% or less): keep trading smaller days` }; } }
  return { nm, out: "open", day: order[order.length - 1], n, bal, why: `still going: ${money(bal - start)} of ${money(R.ptg)}, drawdown line ${money(floor - start)}` }; }
function lfUI(tr) { const el = $("st-lf"); if (!el) return; const plan = prefs.lfPlan || "lf50";
  const sel = `<select id="lf-plan">${Object.entries(LUCID).map(([k, v]) => `<option value="${k}" ${k === plan ? "selected" : ""}>${v[0]}</option>`).join("")}</select>`;
  if (!tr.length) { el.innerHTML = `<div class="mcin">${sel}</div><div class="small muted">No trades in this filter yet.</div>`; } else {
    const r = lfSim(tr.slice().sort((a, b) => a.t_exit - b.t_exit), plan), col = r.out === "pass" ? "pos-up" : r.out === "fail" ? "pos-dn" : "";
    el.innerHTML = `<div class="mcin">${sel}</div><div class="lfres"><b class="${col}">${{ pass: "✅ Passed", fail: "❌ Failed", cons: "⚠️ Consistency", open: "⏳ Not done yet" }[r.out]}</b> on trading day ${r.n} (${r.day})</div><div class="small">${esc(r.why)}</div><div class="tiny muted">Uses the eval rules built into KAIROS (end-of-day trailing drawdown that stops at your starting balance, target, consistency). Replay results, not a promise.</div>`; }
  $("lf-plan").onchange = () => { prefs.lfPlan = $("lf-plan").value; savePrefs(); lfUI(tr); }; }

/* KING_PLAYLIST (Nov 12, night ideas): queue 10 sessions by filter and step through them with Next */
function plDays(kind, n = 10) { const a = Date.UTC(2021, 1, 1), z = Date.UTC(2026, 9, 30), out = new Set(); let guard = 0;
  while (out.size < n && guard++ < 20000) { const d = new Date(a + Math.random() * (z - a)), wd = d.getUTCDay(), s = d.toISOString().slice(0, 10);
    if (wd < 1 || wd > 5 || (d.getUTCMonth() === 11 && d.getUTCDate() >= 24) || (d.getUTCMonth() === 0 && d.getUTCDate() <= 2)) continue;
    if (kind === "news" && !econOn(s).length) continue; if (kind === "mon" && wd !== 1) continue; if (kind === "fri" && wd !== 5) continue; out.add(s); }
  return [...out].sort(); }
function plUI() { const P = prefs.pl, el = $("plpill"); if (!el) return; if (!P || !P.days || !P.days.length) { el.classList.add("hidden"); return; }
  el.classList.remove("hidden"); el.title = P.name + " playlist"; el.innerHTML = `${P.i + 1}/${P.days.length}<button class="pb" id="pl-next" title="Next day" ${P.i + 1 >= P.days.length ? "disabled" : ""}>▶</button><button class="pb" id="pl-x" title="End playlist">×</button>`;
  $("pl-next").onclick = () => plGo(P.i + 1); $("pl-x").onclick = () => { prefs.pl = null; savePrefs(); plUI(); }; }
// KING_PLDAY (King, Dec 1: "it shows 1/5 when I'm on Tuesday"): the playlist count follows the day you're actually replaying
// (a session that starts at 6 PM belongs to the next trading day), in the pill and in the date button.
function plSyncDay() { const P = prefs.pl, t = nowT(); if (!P || !P.days || !t) return; try { const d = fmt(loc(t + 6 * 3600)).slice(0, 10), k = P.days.indexOf(d);
    if (k >= 0 && k !== P.i) { P.i = k; savePrefs(); plUI(); dpLabel(); } } catch (e) {} }
setInterval(plSyncDay, 1500);
async function plGo(i) { const P = prefs.pl; if (!P || i >= P.days.length) return; if (pos.qty || orders.length) return toast("Close positions and cancel orders first"); const was = P.days[P.i]; P.i = i; savePrefs(); plUI();
  // KING_ONESESSION (King, Dec 29: "a session should literally be the selected dates"): the next day goes on in the SAME session, so balance and trades carry over
  if (sess && P.sid === sess.id && (sess.account_id || null) === (acct ? acct.id : null)) loadReplay.back = { live: true, day: true, sess, hist, t: nyToUtc(P.days[i] + "T08:30") - 1, ctx: {} };
  else loadReplay.sel = { days: P.days, name: P.name || rangeTitle(P.days) };
  $("start").value = P.days[i] + "T08:30"; loadReplay.fromDate = true; await loadReplay();
  // KING_HOLIDAYSKIP (King, Dec 1: a random week "started me on Monday at 6pm"): Jun 19, 2023 was Juneteenth, so the day had no New York session
  // and the replay jumped to that evening. A day with no session that morning is skipped to the next day's open instead.
  try { const d = P.days[i], nv = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), 8, 30) / 1000, want = nv - nyOffset(nv), at = nowT();
    if (at && at - want > 8 * 3600) { if (i + 1 < P.days.length) { toast(`${new Date(d + "T12:00:00Z").toLocaleDateString([], { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })} was a market holiday. Starting the next day at the open.`); return plGo(i + 1); } } } catch (e) {}
  toast(`Playlist: day ${i + 1} of ${P.days.length}`); try { dpLabel(); } catch (e) {}
  // KING_PLREESE (King, Nov 28: "when you skip one, it doesn't display any of Reese's stuff"): skipping a day shows what Reese did on the day you left
  try { if (was && was !== P.days[i] && prefs.reesePop !== false) { if (!reese.length) await loadReese(); const rs = reese.filter((r) => r.day === was); if (rs.length) { const sn = seen(); rs.forEach((r) => sn.add(r.day + "|" + r.session)); prefs.seenSess = [...sn]; savePrefs();
      const first = rs.find((r) => r.dir) || rs[0]; reesePop(first); if (rs.length > 1) setTimeout(() => toast(`Reese has ${rs.length} entries on ${was}. All of them are in Learn → Reese log.`), 600); } } } catch (e) {} }
$("plbtn") && ($("plbtn").onclick = (e) => { const r = e.target.getBoundingClientRect(), mk = (name, kind) => ({ t: name, f: () => { prefs.pl = { name, days: plDays(kind), i: 0 }; savePrefs(); plGo(0); } });
  menu([{ h: "Session playlist (10 days)" }, mk("Random days", "any"), mk("News days (CPI, jobs, FOMC)", "news"), mk("Mondays", "mon"), mk("Fridays", "fri"), prefs.pl ? "-" : null, prefs.pl ? { t: "End playlist", f: () => { prefs.pl = null; savePrefs(); plUI(); } } : null].filter(Boolean), r.left, r.bottom + 4); });
setTimeout(() => { try { plUI(); } catch (e) {} }, 0);
// KING_IPHONE: the Trade view is the start view, so the replay controls show before any tab is tapped
if (![...document.body.classList].some((c) => c.startsWith("v-"))) document.body.classList.add("v-trade");

// KING_A11Y (Nov 12): Esc closes Chart settings too
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("chartset").classList.contains("hidden")) $("chartset").classList.add("hidden"); });

addEventListener("resize", () => { try { fitVideo(); } catch (e) {} });

/* KING_CS2 (Nov 12 walkthrough): Chart settings with everything from King's Tradesea screenshots: Symbol, Status line, Scales and lines,
   Canvas, Trading (+ Multi-chart). Every change previews live; Ok saves, Cancel puts it back, Apply to all keeps it open, Template saves named sets.
   Not carried over (no such thing in KAIROS): navigation / pane buttons, scale modes A and L, lock price to bar ratio, left price scale. */
function _rgba(hex, a) { const m = /^#([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return hex; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function csDate(d, C) { const y = d.getUTCFullYear(), m = d.getUTCMonth(), n = d.getUTCDate(), yy = String(y).slice(2);
  return C.df === "iso" ? `${y}-${String(m + 1).padStart(2, "0")}-${String(n).padStart(2, "0")}` : C.df === "us" ? `${String(m + 1).padStart(2, "0")}/${String(n).padStart(2, "0")}/${yy}` : (C.df === "tv" ? DOW[d.getUTCDay()] + " " : "") + `${n} ${MON[m]} '${yy}`; }
function csClock(d, C, sec) { let h = d.getUTCHours(); const mm = String(d.getUTCMinutes()).padStart(2, "0"), ss = sec && d.getUTCSeconds() ? ":" + String(d.getUTCSeconds()).padStart(2, "0") : "";
  if (C.hf === "12") { const ap = h >= 12 ? " PM" : " AM"; h = h % 12 || 12; return `${h}:${mm}${ss}${ap}`; } return `${String(h).padStart(2, "0")}:${mm}${ss}`; }
function csHover(t) { const C = csG(), d = new Date(t * 1000); return csDate(d, Object.assign({}, C, { df: C.df === "tv" ? "tv" : C.df })) + "  " + csClock(d, C, true); }
function csTick(t, k) { const C = csG(), d = new Date(t * 1000); if (k === 0) return String(d.getUTCFullYear()); if (k === 1) return MON[d.getUTCMonth()];
  if (k === 2) return (C.dow ? DOW[d.getUTCDay()] + " " : "") + d.getUTCDate(); return csClock(d, C, k === 4); }
function csApply(p) { if (!p || p.dead) return; const C = csG(), up = C.styUp || prefs.up, dn = C.styDn || prefs.dn, clear = "rgba(0,0,0,0)";
  try { p.series.applyOptions({ upColor: C.body ? up : clear, downColor: C.body ? dn : clear, borderVisible: !!C.bord, borderUpColor: C.bu || up, borderDownColor: C.bd || dn, wickVisible: !!C.wick, wickUpColor: C.wu || up, wickDownColor: C.wd || dn,
      priceFormat: { type: "price", precision: C.prec === "0.01" ? 2 : C.prec === "1" ? 0 : 2, minMove: C.prec === "def" ? TICK : +C.prec }, lastValueVisible: C.last === "vl" || C.last === "v", priceLineVisible: C.last === "vl" || C.last === "l" });
    const bg = C.bgk === "solid" ? { type: "solid", color: C.bg1 } : C.bgk === "grad" ? { type: "gradient", topColor: C.bg1, bottomColor: C.bg2 } : { type: "solid", color: "transparent" }, xc = (() => { let bgc = C.bgk === "solid" ? C.bg1 : C.bgk === "grad" ? C.bg1 : null; if (!bgc) { try { bgc = kChartBg(); } catch (e) {} } return _rgba(kReadable(C.xc, bgc), 0.6); })();   // KING_XHAIR (King, Nov 24): the crosshair always contrasts
    // KING_WMUNDER (King, Dec 1: "watermark doesn't show on charts"): the chart color is painted on the pane behind the canvas, so the watermark sits
    // between the background and the candles on every chart (a solid chart color used to cover it)
    try { p.el.style.background = bg.type === "gradient" ? `linear-gradient(${bg.topColor},${bg.bottomColor})` : bg.color; p.el.dataset.bg = bg.type === "gradient" ? bg.topColor : bg.color; } catch (e) {}
    p.chart.applyOptions({ layout: { background: { type: "solid", color: "transparent" }, textColor: C.txc, fontSize: C.font === "Press Start 2P" ? 9 : +C.txs, fontFamily: C.font ? `"${C.font}", ${C.font === "VT323" ? "monospace" : "system-ui, sans-serif"}` : "Geist, -apple-system, Segoe UI, sans-serif" }, grid: gridOpts(), rightPriceScale: { borderColor: C.lnc, scaleMargins: { top: (+C.mt || 0) / 100, bottom: (+C.mb || 0) / 100 } }, timeScale: { borderColor: C.lnc, tickMarkFormatter: blind ? undefined : csTick },
      localization: blind ? {} : { timeFormatter: csHover }, crosshair: { vertLine: { color: xc, style: +C.xs }, horzLine: { color: xc, style: +C.xs } } });
  } catch (e) {}
  const L = p.el.querySelector(".legend"), nm = p.el.querySelector(".lname"), s = paneSym(p), tf = prefs.tfs[p.i] || "5m";
  nm.style.display = C.title ? "" : "none"; nm.textContent = C.titleK === "t" ? s : C.titleK === "ti" ? `${s} · ${tf}` : `${s} · ${tf} · CME`; L.querySelector("i").style.display = C.mstat ? "" : "none";
  p.el.querySelector(".ohlc").style.display = C.vals ? "" : "none"; L.style.background = C.lbg ? `rgba(10,13,19,${(+C.lbga || 0) / 100})` : ""; L.style.padding = C.lbg ? "3px 8px" : ""; L.style.borderRadius = C.lbg ? "8px" : "";
  if (!L.querySelector(".cdn")) L.insertAdjacentHTML("beforeend", '<span class="cdn"></span>'); p.el.querySelector(".wmark").style.display = C.wm ? "" : "none";
  if (C.prevClr) rebuildPane(p); csLines(p); paint(p); }
function csApplyAll() { panes.forEach(csApply); const C = csG(); if ($("prev2")) $("prev2").style.display = C.rev ? "" : "none"; try { drawOrders(); } catch (e) {} }
// previous day close, visible high / low, bid / ask lines + the bar countdown (cheap: existing lines are moved, not rebuilt)
function csLines(p) { if (!p || p.dead || !p.candles.length) return; const C = csG(); p.csl = p.csl || {};
  const set = (k, on, price, color, title) => { const L = p.csl[k]; if (!on || price == null || !isFinite(price)) { if (L) { try { p.series.removePriceLine(L); } catch (e) {} delete p.csl[k]; } return; }
    if (L) { L.applyOptions({ price, color, title }); return; } p.csl[k] = p.series.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: 2, axisLabelVisible: true }); };
  const last = p.candles[p.candles.length - 1], start = Math.floor((last.time - 18 * 3600) / 86400) * 86400 + 18 * 3600; let pc = null; for (let k = p.candles.length - 1; k >= 0; k--) if (p.candles[k].time < start) { pc = p.candles[k].close; break; }
  set("pdc", C.pdc === "l", pc, C.pdcc, "Prev close");
  let hi = null, lo = null; if (C.hl === "l") { const vr = p.chart.timeScale().getVisibleLogicalRange(); if (vr) for (let k = Math.max(0, Math.floor(vr.from)); k <= Math.min(p.candles.length - 1, Math.ceil(vr.to)); k++) { const c = p.candles[k]; hi = hi == null ? c.high : Math.max(hi, c.high); lo = lo == null ? c.low : Math.min(lo, c.low); } }
  set("hi", C.hl === "l", hi, C.hlc, "High"); set("lo", C.hl === "l", lo, C.hlc, "Low");
  set("bid", C.ba === "l", last.close, C.bidc, "Bid"); set("ask", C.ba === "l", last.close + TICK, C.askc, "Ask");
  const cd = p.el.querySelector(".cdn"); if (cd) { if (C.cd && p.sec >= 60 && B["1m"].bars.length) { const now = loc(nowT()), left = p.sec - (((now - (p.sec >= 14400 ? 18 * 3600 : 0)) % p.sec) + p.sec) % p.sec, h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), sx = left % 60;
      cd.textContent = (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(sx).padStart(2, "0"); } else cd.textContent = ""; }
  if (C.chg) { const o = p.el.querySelector(".ohlc"); if (o && !o.innerHTML && p.candles.length > 1) { const pv = p.candles[p.candles.length - 2].close, ch = last.close - pv; o.innerHTML = `<b class="${ch >= 0 ? "pos-up" : "pos-dn"}">${ch >= 0 ? "+" : ""}${px2(ch)} (${((ch / pv) * 100).toFixed(2)}%)</b>`; } }
  csMarks(p); }
/* KING_DAYRECAP (Nov 13 night shift): when a replay day ends, compare your real trades that day (from Notion) with what you just backtested */
const recapDone = new Set();
function dayRecap(last) { if (!realTrades.length || prefs.showReal === false) return; const day = Math.floor(last / 86400) * 86400; if (last < day + 17 * 3600 || recapDone.has(day)) return; recapDone.add(day);
  const real = realTrades.filter((r) => Math.floor(loc(r.t) / 86400) * 86400 === day && (!r.sym || r.sym === symRoot(sym))); if (!real.length) return;
  const seen = new Set(), bt = [...(hist || []), ...(jT || [])].filter((t) => { if (!t.t_entry || Math.floor(loc(t.t_entry) / 86400) * 86400 !== day) return false; const k = t.id || t.t_entry + "|" + t.dir + "|" + t.entry; if (seen.has(k)) return false; seen.add(k); return true; });
  /* KING_RECAP2 (King, Nov 13): win rate + R for both sides, and where real trading went off the backtest (the model you replayed) */
  const sum = (a, f) => a.reduce((s, x) => s + (+f(x) || 0), 0), wr = (a) => { const k = a.filter((x) => x.pnl != null); return k.length ? Math.round((100 * k.filter((x) => x.pnl > 0).length) / k.length) + "%" : "—"; };
  const risk = Math.max(1, Math.abs((prefs.riskp || 1) / 100 * (startBal || prefs.bal || 50000)));
  const rOf = (x) => (x.r != null ? +x.r : x.pnl != null ? x.pnl / risk : null), avgR = (a) => { const v = a.map(rOf).filter((x) => x != null); return v.length ? (v.reduce((s, x) => s + x, 0) / v.length >= 0 ? "+" : "") + (v.reduce((s, x) => s + x, 0) / v.length).toFixed(2) + "R" : "—"; };
  const cls = (v) => (v >= 0 ? "pos-up" : "pos-dn");
  const rp = sum(real, (x) => x.pnl), bp = sum(bt, (x) => x.pnl), side = (d) => (d > 0 ? "long" : d < 0 ? "short" : "?"), hmT = (t) => lhm(loc(t));
  // pair each real trade with the closest backtest trade on the same side within 20 minutes
  const used = new Set(), dev = [];
  for (const r of real.slice().sort((a, b) => a.t - b.t)) { let best = null, bd = 1e9;
    bt.forEach((b, k) => { if (used.has(k) || (r.side && b.dir !== r.side)) return; const d = Math.abs(b.t_entry - r.t); if (d <= 1200 && d < bd) { bd = d; best = k; } });
    if (best == null) { dev.push(`🟡 ${hmT(r.t)} real ${side(r.side)}${r.pnl != null ? " " + money(r.pnl) : ""}: <b>not in your backtest</b> (extra trade)`); continue; }
    used.add(best); const b = bt[best], dp = (r.pnl ?? 0) - (b.pnl ?? 0), late = Math.round((r.t - b.t_entry) / 60);
    const bits = []; if (Math.abs(late) >= 2) bits.push(late > 0 ? `entered ${late} min later` : `entered ${-late} min earlier`);
    if (r.exit != null && b.exit != null && Math.abs(r.exit - b.exit) >= inst.tick * 8) bits.push(`exited at ${px2(r.exit)} vs ${px2(b.exit)}`);
    if (r.pnl != null && b.pnl != null && Math.abs(dp) >= 50) bits.push(dp > 0 ? `made ${money(dp)} more` : `made ${money(-dp)} less`);
    dev.push(bits.length ? `🔀 ${hmT(r.t)} ${side(r.side)}: same trade, ${bits.join(", ")}` : `✅ ${hmT(r.t)} ${side(r.side)}: matched the backtest`); }
  bt.forEach((b, k) => { if (!used.has(k)) dev.push(`⚪ ${hmT(b.t_entry)} backtest ${side(b.dir)} ${money(b.pnl)}: <b>you skipped it live</b>`); });
  const line = `📒 Day done. Real: ${real.length} · ${wr(real)} win · ${avgR(real)}${real.some((x) => x.pnl != null) ? " · " + money(rp) : ""}${bt.length ? ` | Backtest: ${bt.length} · ${wr(bt)} · ${avgR(bt)} · ${money(bp)}` : ""} · tap for details`;
  window._recap = { day, real, bt, dev, line }; toast(line); clearTimeout(toastT); toastT = setTimeout(() => toast(""), 9000); const tEl = $("toast"); tEl.style.cursor = "pointer";
  tEl.onclick = () => { tEl.onclick = null; tEl.style.cursor = ""; toast("");
    dlg(`<h3>Day recap · ${new Date(day * 1000).toISOString().slice(0, 10)}</h3><table class="bt"><tr><th></th><th>Trades</th><th>Win</th><th>Avg R</th><th>P&amp;L</th></tr><tr><td>Real</td><td>${real.length}</td><td>${wr(real)}</td><td>${avgR(real)}</td><td class="${cls(rp)}">${money(rp)}</td></tr><tr><td>Backtest</td><td>${bt.length}</td><td>${wr(bt)}</td><td>${avgR(bt)}</td><td class="${cls(bp)}">${money(bp)}</td></tr></table>
      <h4 style="margin:12px 0 6px">Where you went off the model</h4><div class="recap-dev">${dev.map((x) => `<div>${x}</div>`).join("") || '<div class="muted">Nothing to compare</div>'}</div><div class="tiny muted" style="margin-top:8px">Real R uses your risk setting (${money(risk)} = 1R) unless your journal has an R column.</div>`, () => {});
    $("dl-ok").textContent = "Done"; $("dl-x").classList.add("hidden"); };
  setTimeout(() => { if (tEl.onclick) { tEl.onclick = null; tEl.style.cursor = ""; } }, 9000); }
/* KING_ROLLMK: futures roll seams. Finds jumps in Mar/Jun/Sep/Dec where the gap between one bar's close and the next bar's open is far bigger than normal bar ranges (data-driven, no hardcoded dates). */
function rollMarks(p) { const c = p.candles, n = c.length; if (n < 50) return []; const ck = n + "|" + c[0].time + "|" + c[n - 1].time; if (p._rk === ck) return p._rm; p._rk = ck;
  const rg = []; for (let i = Math.max(1, n - 400); i < n; i++) rg.push(c[i].high - c[i].low); rg.sort((a, b) => a - b); const med = rg[rg.length >> 1] || 1, out = [];
  for (let i = 1; i < n; i++) { const g = Math.abs(c[i].open - c[i - 1].close); if (g < Math.max(8 * med, 6)) continue; const d = new Date(c[i].time * 1000), mo = d.getUTCMonth() + 1, day = d.getUTCDate(); if (mo % 3 || day < 5 || day > 21) continue;
    out.push({ time: c[i].time, position: "aboveBar", color: "#c08bff", shape: "square", text: "ROLL " + (c[i].open > c[i - 1].close ? "+" : "−") + g.toFixed(2) }); }
  return (p._rm = out); }
function csMarks(p) { const C = csG(); const s = paneSym(p), last = p.candles.length ? p.candles[p.candles.length - 1].time : -1;
  // KING_ARROWS (King, Nov 20): buy = blue, sell = red, and fills on the same candle + side merge into ONE arrow (they used to stack into a tower)
  const grp = new Map(); if (C.exm) for (const x of execs) { if (x.sym !== s) continue; const tt = bucket(loc(x.t), p.sec); if (tt > last) continue; const k = tt + "|" + (x.side > 0 ? 1 : -1);
    const g = grp.get(k) || { time: tt, side: x.side > 0 ? 1 : -1, qty: 0, val: 0 }; g.qty += x.qty || 1; g.val += (x.qty || 1) * x.price; grp.set(k, g); }
  const mk = [...grp.values()].map((g) => ({ time: g.time, position: g.side > 0 ? "belowBar" : "aboveBar", color: g.side > 0 ? "#3d8bff" : "#ff4d5e", shape: g.side > 0 ? "arrowUp" : "arrowDown", text: C.exl ? `${g.side > 0 ? "B" : "S"} ${g.qty} @ ${px2(g.val / g.qty)}` : "" }));
  const first = p.candles.length ? p.candles[0].time : Infinity, seenR = new Set();   // KING_REALMARKS: skip trades before the loaded data (they piled on the first candle) + duplicates
  if (prefs.showReal !== false && realTrades.length) for (const r of realTrades) { if (r.sym && r.sym !== symRoot(s)) continue; const lt = loc(r.t), dayEnd = Math.floor(lt / 86400) * 86400 + 17 * 3600; if (dayEnd > last || bucket(lt, p.sec) < first) continue;
    const rk = r.url || [r.t, r.side, r.pnl, r.entry].join("|"), rk2 = [r.t, r.side, r.pnl].join("|"); if (seenR.has(rk) || seenR.has(rk2)) continue; seenR.add(rk); seenR.add(rk2);
    mk.push({ time: bucket(lt, p.sec), position: r.side < 0 ? "aboveBar" : "belowBar", color: "#f5c542", shape: "circle", text: "Real" + (r.side ? (r.side > 0 ? " L" : " S") : "") + (r.pnl != null ? " " + (r.pnl >= 0 ? "+" : "") + Math.round(r.pnl) : "") }); }
  for (const m of reeseMk) { const tt = bucket(m.t, p.sec); if (tt <= last) mk.push({ time: tt, position: m.position, color: m.color, shape: m.shape, text: m.text }); }   // KING_REESEWIN
  if (prefs.rollMk !== false) for (const m of rollMarks(p)) if (m.time <= last) mk.push(m);   // KING_ROLLMK
  dayRecap(last);
  mk.sort((a, b) => a.time - b.time); const key = mk.length + "|" + execs.length + "|" + reeseMk.length + "|" + C.exl + "|" + p.sec; if (p._mkk === key) return; p._mkk = key; p._mk = mk.length; try { p.series.setMarkers(mk); } catch (e) {} }
// the settings window
const CSF = { "cs-prevclr": "prevClr", "cs-body": "body", "cs-bord": "bord", "cs-bu": "bu", "cs-bd": "bd", "cs-wick": "wick", "cs-wu": "wu", "cs-wd": "wd", "cs-prec": "prec", "cs-title": "title", "cs-titlek": "titleK", "cs-mstat": "mstat", "cs-vals": "vals", "cs-chg": "chg", "cs-lbg": "lbg", "cs-lbga": "lbga",
  "cs-cd": "cd", "cs-last": "last", "cs-pdc": "pdc", "cs-pdcc": "pdcc", "cs-hl": "hl", "cs-hlc": "hlc", "cs-ba": "ba", "cs-bidc": "bidc", "cs-askc": "askc", "cs-dow": "dow", "cs-df": "df", "cs-hf": "hf", "cs-keepl": "keepC",
  "cs-bgk": "bgk", "cs-bg1": "bg1", "cs-bg2": "bg2", "cs-gridc": "gridc", "cs-brk": "brk", "cs-brkc": "brkc", "cs-xc": "xc", "cs-xs": "xs", "cs-wm": "wm", "cs-txc": "txc", "cs-txs": "txs", "cs-lnc": "lnc", "cs-mt": "mt", "cs-mb": "mb", "cs-mr": "mr",
  "cs-oneclick": "oneClick", "cs-pos": "pos", "cs-rev": "rev", "cs-pnl": "pnl", "cs-pnlp": "pnlp", "cs-pnlb": "pnlb", "cs-exm": "exm", "cs-exl": "exl", "cs-ext": "ext" };
function csFill() { const C = csG(); try { $("s-up").value = prefs.up; $("s-dn").value = prefs.dn; } catch (e) {}   // KING_CSFILL: body swatches follow the theme too
  for (const [id, k] of Object.entries(CSF)) { const el = $(id); if (!el) continue; if (el.type === "checkbox") el.checked = !!C[k]; else el.value = C[k] === "" && el.type === "color" ? (k[1] === "u" ? prefs.up : prefs.dn) : C[k]; }
  const T = prefs.csT || {}; $("cs-tpl").innerHTML = '<option value="">Template</option>' + Object.keys(T).map((n) => `<option value="t:${esc(n)}">${esc(n)}</option>`).join("") + '<option value="__save">Save as template…</option><option value="__def">Reset to default</option>'; }
function csRead() { const o = {}; for (const [id, k] of Object.entries(CSF)) { const el = $(id); if (!el) continue; o[k] = el.type === "checkbox" ? el.checked : el.type === "number" || el.type === "range" ? +el.value : el.value; } return o; }
$("chartset").addEventListener("input", (e) => { if (!CSF[e.target.id] && !["s-up", "s-dn"].includes(e.target.id)) return; csTmp = csRead(); if (e.target.id === "s-up") prefs.up = e.target.value; if (e.target.id === "s-dn") prefs.dn = e.target.value; csApplyAll(); });
$("chartset").addEventListener("change", (e) => { if (CSF[e.target.id]) { csTmp = csRead(); csApplyAll(); } });
$("chartsetbtn").addEventListener("click", () => { csSnap = { cs: JSON.parse(JSON.stringify(prefs.cs || {})), up: prefs.up, dn: prefs.dn }; csTmp = null; csFill(); try { chThemeUI(); } catch (e) {} });
const csCommit = () => { prefs.cs = Object.assign({}, prefs.cs || {}, csRead()); csTmp = null; savePrefs(); csApplyAll(); };
$("cs-save").addEventListener("click", csCommit, true); $("cs-all").onclick = () => { csCommit(); toast("Applied to all charts"); };
$("cs-cancel").onclick = () => { if (csSnap) { prefs.cs = csSnap.cs; prefs.up = csSnap.up; prefs.dn = csSnap.dn; } csTmp = null; csApplyAll(); $("chartset").classList.add("hidden"); };
$("cs-tpl").onchange = async () => { const v = $("cs-tpl").value; $("cs-tpl").value = "";
  if (v === "__save") { const n = (await ask("Template name") || "").trim().slice(0, 30); if (!n) return; prefs.csT = Object.assign({}, prefs.csT || {}, { [n]: Object.assign(csRead(), { up: $("s-up").value, dn: $("s-dn").value }) }); savePrefs(); csFill(); toast("Template saved"); return; }
  const src = v === "__def" ? Object.assign({}, CS_DEF, { up: "#2bd4a0", dn: "#ff6b7a" }) : v.startsWith("t:") ? (prefs.csT || {})[v.slice(2)] : null; if (!src) return;
  csTmp = Object.assign({}, src); if (src.up) { prefs.up = src.up; prefs.dn = src.dn; $("s-up").value = src.up; $("s-dn").value = src.dn; } const keep = prefs.cs; prefs.cs = csTmp; csFill(); prefs.cs = keep; csApplyAll(); };
// KING_SETPAGE: the group nav highlights the group you're looking at
(() => { const v = $("v-settings"), nav = v && v.querySelector(".setnav"); if (!nav) return;
  nav.addEventListener("click", (e) => { const a = e.target.closest("a[data-sg]"); if (!a) return; e.preventDefault(); $("sg-" + a.dataset.sg).scrollIntoView({ behavior: "smooth", block: "start" }); });
  const mark = () => { let cur = "you"; if (v.classList.contains("hidden") || !v.offsetHeight) return nav.querySelectorAll("a").forEach((a) => a.classList.toggle("on", a.dataset.sg === "you")); v.querySelectorAll(".setg").forEach((g) => { if (g.getBoundingClientRect().top < 140) cur = g.id.slice(3); }); nav.querySelectorAll("a").forEach((a) => a.classList.toggle("on", a.dataset.sg === cur)); };
  v.addEventListener("scroll", mark, { passive: true }); mark(); })();

/* KING_NAMEFX + KING_PROFILE (Nov 12 walkthrough): welcome uses the real name, then a quick profile setup (display name + @username).
   Names with keywords get effects everywhere names show (chat, live, leaderboard, shares). King can also give a name any effect by hand
   (Admin → Usernames & effects); that's stored in profiles.name_fx and only an admin can change it (staged SQL 2026-11-12_usernames.sql). */
const NAME_FX = [["fart", "fart", "wind"], ["poop", "poop", "swirl"], ["poo", "poop", "swirl"], ["juicy", "juicy", "peach"], ["goat", "goat", "horns"], ["king", "king", "crown"], ["sigma", "sigma", ""], ["moon", "moon", "moon"], ["degen", "degen", "dice"], ["money", "money", "cash"], ["cash", "money", "cash"], ["sauce", "juicy", "flame"], ["drip", "juicy", "drop"], ["toot", "fart", "wind"]];   // KING_NOEMOJI: icon names, drawn by kicons.js
function fxFor(name, uid) { const P = profs[uid] || (me && uid === me.user_id ? me : null), set = P && P.name_fx; if (set === "none") return null; if (set) { const f = NAME_FX.find((x) => x[1] === set); return [set, f ? f[2] : ""]; }
  const hay = ((name || "") + " " + ((P && P.username) || "")).toLowerCase(), f = NAME_FX.find(([k]) => hay.includes(k)); return f ? [f[1], f[2]] : null; }
// KING_SIGFX (King, Nov 24): every name gets a look. Keyword and picked effects still win; anyone else gets a signature effect worked out
// from their name (style + two hues from a hash), so it works for any name and stays the same everywhere.
const SIG = ["grad", "glow", "shine", "duo", "wave", "ink"];
function sigFor(name) { let h = 2166136261; for (const c of String(name || "trader").toLowerCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return [SIG[h % SIG.length], h % 360, (h >>> 9) % 360]; }
function nmFx(name, uid) { const n = esc(name || "trader"), f = fxFor(name, uid); if (f) return `<span class="nfx nfx-${f[0]}">${n}${f[1] && window.kIcon ? `<i class="nfxi">${kIcon(f[1])}</i>` : ""}</span>`;
  const P = profs[uid] || (me && uid === me.user_id ? me : null); if (P && P.name_fx === "none") return n;
  const [k, h1, h2] = sigFor((name || "") + ((P && P.username) || "")), body = k === "wave" ? [...(name || "trader")].map((c, i) => `<i style="--i:${i}">${esc(c)}</i>`).join("") : n;
  return `<span class="nfx nfx-sig sig-${k}" style="--h:${h1};--h2:${(h1 + 60 + (h2 % 120)) % 360}">${body}</span>`; }
function who(uid, fb) { return nmFx(names[uid] || fb, uid); }
function profileSetup(force) { if (document.getElementById("psetup")) return; if (!force && (DEMO || !me || me.username)) return; const el = document.createElement("div"); el.id = "psetup"; el.className = "dlgwrap";
  const nm0 = (me && me.name) || ""; el.innerHTML = `<div class="glass dlg pop psbox"><h3>Set up your profile</h3><p class="small muted">This is what friends see in chat, Live and the leaderboard.</p>
    <label>Display name<input id="ps-n" maxlength="24" value="${esc(nm0.charAt(0).toUpperCase() + nm0.slice(1))}"></label>
    <label>Username<div class="psu"><span>@</span><input id="ps-u" maxlength="16" placeholder="3-16 letters, numbers or _" value="${esc((me && me.username) || "")}"></div></label>
    <div class="psprev"><span class="tiny muted">Preview</span><b id="ps-pv"></b></div><div id="ps-msg" class="tiny"></div>
    <div class="row" style="margin-top:12px"><button id="ps-later" class="ghost">Later</button><button id="ps-ok" class="primary">Save</button></div></div>`;
  document.body.appendChild(el);
  const pv = () => { const n = $("ps-n").value.trim() || "You", u = $("ps-u").value.trim().toLowerCase(); profs.__pv = { username: u }; $("ps-pv").innerHTML = nmFx(n, "__pv") + (u ? ` <span class="muted small">@${esc(u)}</span>` : ""); };
  ["ps-n", "ps-u"].forEach((id) => { $(id).oninput = pv; $(id).onkeydown = (e) => e.stopPropagation(); }); pv();
  $("ps-later").onclick = () => { prefs.psLater = Date.now(); savePrefs(); el.remove(); };
  $("ps-ok").onclick = async () => { const n = $("ps-n").value.trim().slice(0, 24), u = $("ps-u").value.trim().toLowerCase(); if (!n) return ($("ps-msg").textContent = "Add a display name");
    if (!/^[a-z0-9_]{3,16}$/.test(u)) return ($("ps-msg").textContent = "Username: 3-16 letters, numbers or _");
    if (!DEMO && me) { const { error } = await sb.from("profiles").update({ name: n, username: u }).eq("user_id", me.user_id); try { localStorage.setItem("kz-name", String(n)); } catch (e) {} if (error) return ($("ps-msg").textContent = /duplicate|unique/i.test(error.message) ? "That username is taken" : /column/i.test(error.message) ? "Usernames turn on after the next update" : "Couldn't save: " + error.message); }
    if (me) { me.name = n; me.username = u; names[me.user_id] = n; profs[me.user_id] = me; } if ($("s-name")) $("s-name").value = n; el.remove(); toast("Profile saved"); }; }
$("s-prof") && ($("s-prof").onclick = () => profileSetup(true));
{ const b = $("s-prof"); if (b) b.insertAdjacentHTML("afterend", ' <button class="small" id="s-prof2" style="margin-top:8px">Customize profile…</button>'); }
$("s-prof2") && ($("s-prof2").onclick = () => profileEditor());
async function adFx() { const box = $("ad-fx"); if (!box || DEMO || !isAdmin) return; const { data } = await sb.from("profiles").select("*"); const opts = ["", "none", ...new Set(NAME_FX.map((x) => x[1]))];
  box.innerHTML = (data || []).map((p) => `<div class="row"><span style="flex:3">${nmFx(p.name, p.user_id)} <span class="muted">${p.username ? "@" + esc(p.username) : "(no username yet)"}</span></span><select data-fx="${p.user_id}" style="flex:2">${opts.map((o) => `<option value="${o}" ${(p.name_fx || "") === o ? "selected" : ""}>${o === "" ? "Auto (keywords)" : o === "none" ? "No effect" : o}</option>`).join("")}</select></div>`).join("") || "No profiles yet";
  box.querySelectorAll("[data-fx]").forEach((s) => (s.onchange = async () => { const { error } = await sb.from("profiles").update({ name_fx: s.value || null }).eq("user_id", s.dataset.fx); toast(error ? "Couldn't save: " + error.message : "Effect saved"); if (!error && profs[s.dataset.fx]) profs[s.dataset.fx].name_fx = s.value || null; })); }
document.addEventListener("click", (e) => { if (e.target.closest('[data-view="admin"]')) setTimeout(adFx, 300); });

/* KING_GETAPP (Nov 12): "Get the app" on the sign-in card and in Settings → App. Picks the right way for the device:
   Windows → the latest installer from GitHub Releases; iPhone → Share → Add to Home Screen; Android / desktop Chrome → install prompt. */
let _bip = null; addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); _bip = e; });
async function latestExe() { try { const r = await fetch(`https://api.github.com/repos/meyerjos004/${(window.REWIND||{}).test ? "Kairos-test" : "rewind"}/releases/latest`, { cache: "no-store" }); const j = await r.json(); const a = (j.assets || []).find((x) => /\.exe$/i.test(x.name)); if (a) return { url: a.browser_download_url, ver: j.tag_name }; } catch (e) {} return { url: `https://github.com/meyerjos004/${(window.REWIND||{}).test ? "Kairos-test" : "rewind"}/releases/latest`, ver: "" }; }
async function getApp() { const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1), android = /Android/.test(ua), win = /Windows/.test(ua);
  const stand = matchMedia("(display-mode: standalone)").matches || navigator.standalone; const ex = win ? await latestExe() : null;
  const step = (n, t) => `<div class="gstep"><b>${n}</b><span>${t}</span></div>`;
  const ios_ = `<h4>iPhone / iPad</h4>${step(1, "Open this page in <b>Safari</b>")}${step(2, "Tap <b>Share</b> (the square with the arrow)")}${step(3, "Tap <b>Add to Home Screen</b> → Add")}`;
  const and_ = `<h4>Android</h4>${_bip ? '<button class="primary" id="ga-pwa">Install KAIROS</button>' : step(1, "Chrome menu <b>⋮</b> → <b>Install app</b> (or Add to Home screen)")}`;
  const win_ = `<h4>Windows</h4><a class="primary gdl" href="${ex ? ex.url : `https://github.com/meyerjos004/${(window.REWIND||{}).test ? "Kairos-test" : "rewind"}/releases/latest`}">Download KAIROS for Windows${ex && ex.ver ? " (" + esc(ex.ver) + ")" : ""}</a><div class="tiny muted">Run the installer. If Windows says "protected your PC": More info → Run anyway. It updates itself.</div>`;
  const pc_ = `<h4>Mac / other computers</h4>${_bip ? '<button class="primary" id="ga-pwa">Install KAIROS</button>' : step(1, "Chrome or Edge: the install icon in the address bar")}`;
  dlg(`<h3>Get the app</h3>${stand ? `<p class="small muted">You're already using the installed app ✓</p>` : ""}${ios ? ios_ : android ? and_ : win ? win_ + `<details class="gmore"><summary>Phone</summary>${ios_}${and_}</details>` : pc_ + `<details class="gmore"><summary>Phone / Windows</summary>${ios_}${and_}${win_}</details>`}
    <p class="tiny muted" style="margin-top:10px">Link for friends: <b>${esc((location.host.endsWith("github.io") ? location.host + location.pathname.replace(/[^/]*$/, "") : location.host + "/") + "go")}</b> (everyone signs in and lands in their own KAIROS)</p>`, () => {});
  setTimeout(() => { const ok = $("dl-ok"); if (ok) ok.textContent = "Done"; const x = $("dl-x"); if (x) x.style.display = "none"; const b = $("ga-pwa"); if (b) b.onclick = async () => { _bip.prompt(); await _bip.userChoice; _bip = null; }; }, 0); }
$("a-get") && ($("a-get").onclick = getApp); $("s-get") && ($("s-get").onclick = getApp);
if (new URLSearchParams(location.search).has("get")) setTimeout(getApp, 1200);

/* KING_CSGRID (Nov 12, Will's fix, King: "a grid of colors, not presets"): every color in Chart settings opens the same color grid as the
   drawing pencil (grays + 10 hues x 6 shades + My colors + custom picker). The hidden color input underneath still carries the value. */
function csSwatches() { document.querySelectorAll("#chartset input.csc").forEach((inp) => { if (inp._sw) return; const b = document.createElement("button"); b.type = "button"; b.className = "cssw"; b.title = "Pick a color";
    inp.after(b); inp._sw = b; inp.classList.add("csc-h"); const sync = () => { b.style.background = inp.value; }; sync(); inp.addEventListener("input", sync); inp.addEventListener("change", sync); inp._sync = sync;
    b.onclick = (e) => { e.stopPropagation(); csColPop(inp, b); }; }); document.querySelectorAll("#chartset input.csc").forEach((i) => i._sync && i._sync()); }
function csColPop(inp, btn) { document.getElementById("cspop")?.remove(); const el = document.createElement("div"); el.id = "cspop"; el.className = "cspop dtb"; el.innerHTML = `<div class="dcols">${colGrid(inp.value)}</div>`; document.body.appendChild(el);
  const r = btn.getBoundingClientRect(); el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, r.left - 10)) + "px"; el.style.top = (r.bottom + el.offsetHeight + 8 > innerHeight ? r.top - el.offsetHeight - 6 : r.bottom + 6) + "px";
  const set = (v) => { inp.value = v; inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true })); };
  el.addEventListener("click", (e) => { const c = e.target.closest("[data-c]"); if (!c) return; set(c.dataset.c); close(); });
  el.addEventListener("change", (e) => { if (e.target.id !== "cpick") return; const v = e.target.value; prefs.myCols = [v, ...(prefs.myCols || []).filter((x) => x !== v)].slice(0, 10); savePrefs(); set(v); close(); });
  el.addEventListener("contextmenu", (e) => { const b = e.target.closest("[data-my]"); if (!b) return; e.preventDefault(); prefs.myCols = (prefs.myCols || []).filter((x) => x !== b.dataset.c); savePrefs(); close(); csColPop(inp, btn); });
  const close = () => { el.remove(); removeEventListener("pointerdown", out, true); }, out = (e) => { if (!el.contains(e.target) && e.target !== btn) close(); }; setTimeout(() => addEventListener("pointerdown", out, true), 0); }
$("chartsetbtn").addEventListener("click", () => setTimeout(csSwatches, 0)); csSwatches();

/* KING_DATEPICK (King, Nov 14): "Choose dates" flow. Years (+ search) → optional day timeline for the year → months (Test this month / month timeline) → weeks (Test this week / choose days). Ranges become a session playlist. */
const DP = { from: Date.UTC(2021, 1, 1) };
const DPM = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function dpLast() { const d = new Date(); d.setUTCDate(d.getUTCDate() - 1); return d.getTime(); }
function dpIso(t) { return new Date(t).toISOString().slice(0, 10); }
function dpTrading(t) { const d = new Date(t), wd = d.getUTCDay(), m = d.getUTCMonth(), dd = d.getUTCDate(); return wd >= 1 && wd <= 5 && !(m === 11 && dd === 25) && !(m === 0 && dd === 1) && t >= DP.from && t <= dpLast(); }
function dpDays(a, z) { const out = []; for (let t = a; t <= z; t += 864e5) if (dpTrading(t)) out.push(dpIso(t)); return out; }
function dpOpen(pre) { let el = $("dpick"); if (!el) { el = document.createElement("div"); el.id = "dpick"; el.className = "dpwrap hidden"; document.body.appendChild(el); el.onclick = (e) => { if (e.target === el) dpClose(); }; } el.classList.remove("hidden"); if (DP.onPick) { DP.acct = undefined; dpYears(); } else { DP.preset = pre && pre.days ? pre : null; dpAcct(); } }
function dpClose() { const el = $("dpick"); if (el) el.classList.add("hidden"); DP.onPick = null; DP.preset = null; }
/* KING_ACCTFIRST (King, Dec 29: "the choose dates button takes you first to account selection. you should be able to use one account through backtesting sessions") */
async function dpAcct() { const my = (dpAcct.n = (dpAcct.n || 0) + 1), pre = DP.preset; DP.acct = undefined; dpShell([["Choose account", dpAcct]], '<div class="dp-hint tiny muted">Loading your accounts</div>');
  let all = []; try { all = await db.allTrades(); } catch (e) {} if (my !== dpAcct.n || $("dpick").classList.contains("hidden")) return;
  const row = (a) => { const S = acctState(a, all), on = acct && acct.id === a.id; return `<button class="dp-ac${on ? " on" : ""}" data-ac="${esc(a.id)}" ${S.blown ? "disabled" : ""}><span class="dp-acn">${esc(a.name)}</span><b>${money(S.run)}</b><span class="tiny muted">${S.blown ? "Blown" : `<i class="${S.pnl >= 0 ? "pos-up" : "pos-dn"}">${S.pnl > 0 ? "+" : ""}${money(S.pnl)}</i> · ${S.tr.length} trade${S.tr.length === 1 ? "" : "s"}`}</span></button>`; };
  dpShell([["Choose account", dpAcct]], `<div class="dp-hint muted">${pre ? esc(pre.name) + ". " : ""}Which account are you trading? Its balance carries over from session to session.</div><div class="dp-acs">${accts.filter((a) => !((a.rules || {}).blownAt && Date.now() - a.rules.blownAt > 7 * 864e5)).map(row).join("")}<button class="dp-ac${acct ? "" : " on"}" data-ac=""><span class="dp-acn">No account</span><b>${money(+prefs.bal)}</b><span class="tiny muted">Starts fresh every session</span></button><button class="dp-ac new" id="dp-newac"><span class="dp-acn">New account</span><span class="tiny muted">Eval or funded, your own rules</span></button></div>`);
  $("dp-newac").onclick = () => { dpClose(); newSessionDlg(null, pre); };
  $("dpick").querySelectorAll("[data-ac]").forEach((b) => b.onclick = () => { DP.acct = accts.find((a) => a.id === b.dataset.ac) || null; if (pre) { dpClose(); return startDates(pre.days, pre.name, DP.acct); } dpYears(); }); }
/* the one way a session starts: an account (or none) + the days you selected */
async function startDates(days, name, a) { if (!days.length) return toast("No trading days there"); if (pos.qty || orders.length || busyElsewhere()) return toast("Close positions and cancel orders first (on every chart)");
  name = name || rangeTitle(days); if ((acct ? acct.id : null) !== (a ? a.id : null)) pickAcct(a ? a.id : null);
  if (a) { const r = { ...(a.rules || {}) }; r.days = [...new Set([...(r.days || []), ...days])].sort(); a.rules = r; try { await db.updAccount(a.id, { rules: r }); } catch (e) {} }
  blind = null; blindUI(); view("trade"); if (days.length > 1) { prefs.pl = { name, days, i: 0 }; savePrefs(); await plGo(0); return dpLabel(); }
  prefs.pl = null; savePrefs(); plUI(); $("start").value = days[0] + "T08:30"; loadReplay.sel = { days, name }; loadReplay.fromDate = true; await loadReplay(); dpLabel(); }
window.startDates = startDates;
function dpShell(crumbs, body) { const ttl = (() => { const c = crumbs.map((x) => x[0]); const y = c.find((x) => /^\d{4}$/.test(x)), m = c.find((x) => DPM.includes(x)); return m ? `${m} ${y || ""}` : y ? (c.includes("Date range") ? `${y} · date range` : y) : c[0]; })();
  if (DP.acct !== undefined && !DP.onPick) crumbs = [[DP.acct ? DP.acct.name : "No account", dpAcct], ...crumbs];
  if (crumbs.length === 1) crumbs = [];
  $("dpick").innerHTML = `<div class="dp"><div class="dp-title">${esc(ttl.toUpperCase())}</div><div class="dp-top"><div class="dp-crumbs">${crumbs.map((c, i) => `<button class="dp-cr" data-cr="${i}">${esc(c[0])}</button>`).join('<span class="dp-sep">›</span>')}</div><button class="dp-x" title="Close">×</button></div>${body}</div>`;
  $("dpick").querySelector(".dp-x").onclick = dpClose; $("dpick").querySelectorAll(".dp-cr").forEach((b) => b.onclick = () => crumbs[+b.dataset.cr][1]()); }
async function dpTest(days, name) { if (!days.length) return toast("No trading days there"); if (DP.onPick) { const cb = DP.onPick; DP.onPick = null; dpClose(); return cb(days, name); } const a = DP.acct === undefined ? acct : DP.acct; dpClose(); return startDates(days, name, a); }
/* KING_DATEPICK2 (King, Nov 14 round 2): any date format + typos, year → months with "Select specific date range" on top, real calendar timelines, random week here */
function dpFuzzyMonth(w) { w = w.toLowerCase().replace(/[^a-z]/g, ""); if (w.length < 3) return -1; let best = -1, bd = 9;
  const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
  DPM.forEach((n, i) => { const full = n.toLowerCase(), cand = Math.min(lev(w, full), lev(w, full.slice(0, Math.max(3, w.length))) + (w.length < full.length ? 0 : 1)); if (cand < bd) { bd = cand; best = i; } });
  return bd <= Math.max(1, Math.floor(w.length / 3)) ? best : -1; }
function dpSearch(q) { q = String(q || "").toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/[,]/g, " ").trim(); if (!q) return null; let y = null, m = -1, d = null;
  let k = q.match(/\b(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?\b/); if (k) return { y: +k[1], m: +k[2] - 1, d: k[3] ? +k[3] : null };
  k = q.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/); if (k) { let a = +k[1], b = +k[2], yy = +k[3]; if (yy < 100) yy += 2000; if (a > 12) [a, b] = [b, a]; return { y: yy, m: a - 1, d: b }; }
  k = q.match(/\b(\d{1,2})[-/.](\d{4})\b/); if (k) return { y: +k[2], m: +k[1] - 1, d: null };
  const ys = q.match(/\b(20\d\d|19\d\d)\b/); if (ys) y = +ys[1]; else { const y2 = q.match(/'(\d\d)\b/); if (y2) y = 2000 + +y2[1]; }
  for (const w of q.split(/\s+/)) { if (/^[a-z]+$/.test(w)) { const mi = dpFuzzyMonth(w); if (mi >= 0) { m = mi; break; } } }
  const nums = q.replace(/\b(20\d\d|19\d\d)\b/, "").match(/\b\d{1,2}\b/g); if (m >= 0 && nums) d = +nums[0];
  if (y == null && m >= 0) { const now = new Date(dpLast()); y = now.getUTCFullYear(); if (Date.UTC(y, m, d || 1) > dpLast()) y--; }
  if (y == null) return null; if (d != null && (d < 1 || d > 31)) d = null; return { y, m, d }; }
function dpRandomWeek() { const a = DP.from, z = dpLast() - 7 * 864e5; for (let g = 0; g < 200; g++) { let t = a + Math.random() * (z - a); t = Math.floor(t / 864e5) * 864e5; const wd = new Date(t).getUTCDay(); t -= ((wd + 6) % 7) * 864e5; const days = dpDays(t, t + 4 * 864e5); if (days.length >= 3) return days; } return []; }
function dpYears() { const y0 = 2021, y1 = new Date(dpLast()).getUTCFullYear(); let ys = ""; for (let y = y1; y >= y0; y--) ys += `<button class="dp-big" data-y="${y}">${y}</button>`;
  dpShell([["Choose dates", dpYears]], `<div class="dp-search"><input id="dp-q" placeholder="Type any date: “jan 1st 2023”, “3/14/24”, “april 2025”, “2025”" autocomplete="off"><button id="dp-qgo" class="primary">Go</button></div>
    ${sess && B["1m"].bars.length ? `<div class="dp-cancel"><span class="tiny muted">In a session on ${esc(($("start").value || "").slice(0, 10))}</span><button id="dp-cancel" class="danger">End this session</button></div>` : ""}
    <div class="row dp-mrow"><button id="dp-rw">🎲 Random week</button><button id="dp-shot" title="Paste or pick a chart screenshot; KAIROS reads the date and time">📋 From screenshot</button></div><div class="dp-hint tiny muted">Pick a year</div><div class="dp-grid">${ys}</div>`);
  const go = () => { const r = dpSearch($("dp-q").value); if (!r) return toast("Couldn't read that date. Try “jan 1 2023” or “2023-01-01”"); if (r.m < 0) return dpMonths(r.y);
    if (r.d) { const t = Date.UTC(r.y, r.m, r.d); if (!dpTrading(t)) { const nx = dpDays(t, t + 6 * 864e5)[0]; if (!nx) return toast("No trading day near that date"); toast(dpIso(t) + " isn't a trading day, so it opens " + nx); return dpTest([nx], ""); } return dpTest([dpIso(t)], ""); }
    dpWeeks(r.y, r.m); };
  $("dp-qgo").onclick = go; $("dp-q").onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") go(); }; setTimeout(() => $("dp-q") && $("dp-q").focus(), 30);
  { const cb = $("dp-cancel"); if (cb) cb.onclick = () => { dpClose(); endAsk(); }; }   // KING_CANCELSESS
  $("dp-shot").onclick = async () => { try { const items = await navigator.clipboard.read(); for (const it of items) { const ty = it.types.find((t) => t.startsWith("image/")); if (ty) { dpClose(); return shotToReplay(await it.getType(ty)); } } } catch (e) {}
    const f = document.createElement("input"); f.type = "file"; f.accept = "image/*"; f.onchange = () => { if (f.files[0]) { dpClose(); shotToReplay(f.files[0]); } }; f.click(); };
  $("dp-rw").onclick = () => { const d = dpRandomWeek(); dpTest(d, "Week of " + new Date(d[0] + "T12:00:00Z").toLocaleDateString([], { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) + " - Random Week"); };   // KING_RWNAME (King, Dec 1)
  $("dpick").querySelectorAll("[data-y]").forEach((b) => b.onclick = () => dpMonths(+b.dataset.y)); }
function dpMonths(y) { let ms = ""; for (let m = 0; m < 12; m++) { const has = dpDays(Date.UTC(y, m, 1), Date.UTC(y, m + 1, 0)).length; ms += `<button class="dp-big" data-m="${m}" ${has ? "" : "disabled"}>${DPM[m]}</button>`; }
  const cr = [["Choose dates", dpYears], [String(y), () => dpMonths(y)]];
  dpShell(cr, `<div class="row dp-mrow"><button id="dp-yr" class="primary">Select specific date range</button></div><div class="dp-hint tiny muted">Or pick a month</div><div class="dp-grid m">${ms}</div>`);
  $("dp-yr").onclick = () => dpLine(y, 0, 11, cr.concat([["Date range", null]]));
  $("dpick").querySelectorAll("[data-m]").forEach((b) => b.onclick = () => dpWeeks(y, +b.dataset.m)); }
function dpAsk(y) { dpMonths(y); }
function dpLine(y, m0, m1, crumbs) { crumbs[crumbs.length - 1][1] = () => dpLine(y, m0, m1, crumbs); let sel = [];
  const row = (m) => { const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); let ds = ""; for (let d = 1; d <= 31; d++) { if (d > n) { ds += '<i class="dp-gap"></i>'; continue; } const t = Date.UTC(y, m, d), ok = dpTrading(t), wd = new Date(t).getUTCDay(), we = wd === 0 || wd === 6;
      ds += `<button class="dp-day${ok ? "" : " off"}${we ? " we" : ""}" data-t="${t}" ${ok ? "" : "disabled"} title="${new Date(t).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}">${d}</button>`; }
    return `<div class="dp-mrowl"><div class="dp-mname">${DPM[m].slice(0, 3)}</div><div class="dp-days31">${ds}</div></div>`; };
  let body = ""; if (m0 === m1) body = row(m0); else { body = '<div class="dp-half">'; for (let m = m0; m <= Math.min(m1, 5); m++) body += row(m); body += '</div><div class="dp-half">'; for (let m = Math.max(m0, 6); m <= m1; m++) body += row(m); body += "</div>"; }
  dpShell(crumbs, `<div class="dp-hint tiny muted" id="dp-st">Click a start day, then an end day</div><div class="dp-cal${m0 === m1 ? " one" : ""}">${body}</div><div class="row dp-foot"><button id="dp-clr">Clear</button><button id="dp-run" class="primary" disabled>Test these days</button></div>`);
  const paint = () => { const [a, z] = sel.length === 2 ? sel : [sel[0], sel[0]]; $("dpick").querySelectorAll(".dp-day").forEach((b) => { const t = +b.dataset.t; b.classList.toggle("in", sel.length > 0 && t >= a && t <= z); b.classList.toggle("end", t === a || (t === z && sel.length === 2)); });
    const n = sel.length ? dpDays(a, z).length : 0; $("dp-st").textContent = !sel.length ? "Click a start day, then an end day" : sel.length === 1 ? `Start ${dpNice(a)}. Now click the end day` : `${dpNice(a)} → ${dpNice(z)} · ${n} trading day${n === 1 ? "" : "s"}`; $("dp-run").disabled = sel.length !== 2; };
  $("dpick").querySelectorAll(".dp-day:not(.off)").forEach((b) => b.onclick = () => { const t = +b.dataset.t; if (sel.length !== 1) sel = [t]; else sel = [Math.min(sel[0], t), Math.max(sel[0], t)]; paint(); });
  $("dp-clr").onclick = () => { sel = []; paint(); }; $("dp-run").onclick = () => dpTest(dpDays(sel[0], sel[1]), `${dpNice(sel[0])} to ${dpNice(sel[1])}`); }
function dpNice(t) { const d = new Date(t), n = d.getUTCDate(), s = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"; return `${DPM[d.getUTCMonth()]} ${n}${s}, ${d.getUTCFullYear()}`; }
function dpWeeks(y, m) { const a = Date.UTC(y, m, 1), z = Date.UTC(y, m + 1, 0), cr = [["Choose dates", dpYears], [String(y), () => dpMonths(y)], [DPM[m], () => dpWeeks(y, m)]];
  const wk = []; let t = a - ((new Date(a).getUTCDay() + 6) % 7) * 864e5; while (t <= z) { const days = dpDays(Math.max(t, a), Math.min(t + 4 * 864e5, z)); if (days.length) wk.push(days); t += 7 * 864e5; }
  const fmtD = (s) => new Date(s + "T12:00:00Z").toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" });
  dpShell(cr, `<div class="row dp-mrow"><button id="dp-tm" class="primary">Test this month</button><button id="dp-ml">Month timeline</button></div><div class="dp-hint tiny muted">Weeks in ${DPM[m]} ${y}</div><div class="dp-weeks">${wk.map((d, i) => `<div class="dp-wk"><div><b>Week ${i + 1}</b><span class="muted"> · ${fmtD(d[0])} – ${fmtD(d[d.length - 1])} · ${d.length} day${d.length === 1 ? "" : "s"}</span></div><div class="dp-wkb"><button data-tw="${i}" class="primary">Test this week</button><button data-cd="${i}">Choose a specific day/days</button></div><div class="dp-chips hidden" id="dp-c${i}">${d.map((s) => `<button class="dp-chip" data-s="${s}">${new Date(s + "T12:00:00Z").toLocaleDateString([], { weekday: "short", day: "numeric", timeZone: "UTC" })}</button>`).join("")}<button class="primary dp-cgo" data-cg="${i}" disabled>Test</button></div></div>`).join("")}</div>`);
  $("dp-tm").onclick = () => dpTest(dpDays(a, z), `${DPM[m]} ${y}`); $("dp-ml").onclick = () => dpLine(y, m, m, cr.concat([["Timeline", null]]));
  $("dpick").querySelectorAll("[data-tw]").forEach((b) => b.onclick = () => dpTest(wk[+b.dataset.tw], `${DPM[m]} ${y} · week ${+b.dataset.tw + 1}`));
  $("dpick").querySelectorAll("[data-cd]").forEach((b) => b.onclick = () => $("dp-c" + b.dataset.cd).classList.toggle("hidden"));
  $("dpick").querySelectorAll(".dp-chip").forEach((b) => b.onclick = () => { b.classList.toggle("on"); const box = b.parentElement; box.querySelector(".dp-cgo").disabled = !box.querySelector(".dp-chip.on"); });
  $("dpick").querySelectorAll("[data-cg]").forEach((b) => b.onclick = () => { const s = [...b.parentElement.querySelectorAll(".dp-chip.on")].map((x) => x.dataset.s); dpTest(s, `${DPM[m]} ${y} · ${s.length} days`); }); }
// KING_CANCELSESS (King, Nov 24): end the session you're in. Trades you already took stay in your journal; the charts clear and the date button resets.
// KING_SWEDISH: English and Swedish copies of the demo next to each other, both fully clickable
function langCompare() { const u = (l) => location.pathname + "?demo=1&lang=" + l; wideDlg(`<h3>English and Swedish, side by side</h3><p class="small muted">Two live copies of the demo. Click around in either one.</p><div class="lcmp"><figure><figcaption>English</figcaption><iframe src="${u("en")}" title="KAIROS in English" loading="lazy"></iframe></figure><figure><figcaption>Svenska</figcaption><iframe src="${u("sv")}" title="KAIROS på svenska" loading="lazy"></iframe></figure></div>`, [{ t: "Close" }]); $("dlgbox").classList.add("lcmpbox"); }
window.langCompare = langCompare;
/* KING_ENDBTN (King, Dec 29: "if youre in a session, it should make the dates button red and add a 'end?' to the right of the dates on the same button") */
function endAsk() { if (duel && !duel.fin) return toast("Finish your 1v1 first (tap the 1v1 pill up top)"); if (pos.qty || orders.length || busyElsewhere()) return toast("Close positions and cancel orders first (on every chart)");
  const net = hist.reduce((s, t) => s + (+t.pnl || 0), 0), n = hist.length, R = (sess && sess.rules) || {};
  wideDlg(`<h3>End this session?</h3><p class="small muted">${blind ? "Mystery day" : esc(R.title || rangeTitle(R.days || [sessDay(nowT())]))}${acct ? " · " + esc(acct.name) : " · No account"}</p><div class="kvs endkv"><div><span>Trades</span><b>${n}</b></div><div><span>Win rate</span><b>${n ? Math.round((100 * hist.filter(isW).length) / n) + "%" : "–"}</b></div><div><span>P&amp;L</span><b class="${net >= 0 ? "pos-up" : "pos-dn"}">${money(net)}</b></div><div><span>Balance</span><b>${money(balance())}</b></div></div><p class="tiny muted">Your trades stay in the Journal.${acct ? " " + esc(acct.name) + " keeps this balance for your next session." : ""}</p>`,
    [{ t: "Keep going" }, { t: "End, pick new dates", f: () => cancelSession() && dpOpen() }, { t: "End session", primary: true, f: () => { cancelSession(); } }]); }
function cancelSession() { if (!DEMO && hist.some((t) => !t.id)) return toast("Your last trade isn't saved yet. Refresh the page, then end the session."), false; if (pos.qty || orders.length || (typeof busyElsewhere === "function" && busyElsewhere())) return toast("Close positions and cancel orders first");
  try { pause(); } catch (e) {} dpClose(); openClear(); loadReplay.mid = false; sess = null; room = null; for (const tf of ["1m", "15s"]) { B[tf].bars = []; B[tf].i = -1; } for (const k of Object.keys(X)) delete X[k]; months = new Set(); cursorT = 0; hist = [];
  prefs.pl = null; prefs.lastStart = null; prefs.ended = true; lock = null; plUI(); savePrefs(); $("start").value = ""; acctStart().then(refresh); try { rebuildAll(); } catch (e) {} try { livePill(); } catch (e) {} dpLabel(); toast("Session ended"); kShowLatest(true); return true; }
window.cancelSession = cancelSession;
/* KING_CHARTGUARD (King, Nov 28: "changed my theme, came back, no candles"): coming back to Trade, any chart whose series lost its candles
   gets them back (and its view if it had none); with no session and nothing loaded, the newest data loads. */
function kChartGuard() { try { if (!sess && !(B["1m"].bars || []).length) return kShowLatest();
    for (const p of panes) { if (!p || p.dead) continue; const have = (() => { try { return p.series.data().length; } catch (e) { return 0; } })();
      if (p.candles.length && !have) { try { p.series.setData(p.candles); } catch (e) {} } else if (!p.candles.length && (B["1m"].bars || []).length) { try { rebuildPane(p); } catch (e) {} }
      const r = p.chart.timeScale().getVisibleLogicalRange(); if (!r || r.to < 0 || r.from > p.candles.length) try { p.chart.timeScale().scrollToRealTime(); } catch (e) {}
      try { p.chart.applyOptions({}); paint(p); } catch (e) {} } } catch (e) {} }
/* KING_CANCELLATEST (King, Nov 28): after cancelling, the chart shows the newest data there is (3 months, no session started) instead of going blank. */
/* KING_SNAPLATEST (King, Jan 1: "after ending a session make all chart symbols snap to the most recent data on the 1 minute"): snap = every chart goes to 1m, its own
   symbol's newest candle, a normal zoom and an automatic price scale. Only right after ending a session; a later refresh keeps the timeframes picked since. */
async function kShowLatest(snap) { try { sym = $("sym").value || sym; inst = INST[sym] || inst; let ym = new Date().toISOString().slice(0, 7), probe = [];
    if (snap) { panes.forEach((p) => (prefs.tfs[p.i] = "1m")); need15 = lock15; savePrefs(); tfUI(); panes.forEach(label); for (const k of [...monthCache.keys()]) if (k.slice(-7) >= addM(ym, -1)) monthCache.delete(k); }   // the newest months are fetched again, in case data came in while the page was open
    for (let k = 0; k < 6 && !probe.length; k++) { probe = await loadMonth(inst.data, "1m", ym); if (!probe.length) ym = addM(ym, -1); } if (!probe.length) return;
    const ms = [-2, -1, 0].map((k) => addM(ym, k)), got = (await Promise.all(ms.map((m) => loadMonth(inst.data, "1m", m)))).flat().sort((a, b) => a.t - b.t);
    if (sess || $("start").value) return;   // a new session started meanwhile: leave it alone
    months = new Set(ms); olderEnd = false; B["1m"].bars = got; B["15s"].bars = []; B["15s"].i = -1;
    B["1m"].i = B["1m"].bars.length - 1; cursorT = B["1m"].bars.length ? B["1m"].bars[B["1m"].i].t : 0;
    await loadOthers(); if (sess || $("start").value) return;
    for (const k of Object.keys(X)) { const b = X[k]["1m"].bars; if (b.length) cursorT = Math.max(cursorT, b[b.length - 1].t); } advOthers();   // each symbol up to its own newest candle
    rebuildAll(); panes.forEach((p) => { try { if (snap) { kManual.delete(p.i); p.auto = true; p.chart.priceScale("right").applyOptions({ autoScale: true }); tfRestore(p, { live: true, w: 120, off: p.chart.timeScale().options().rightOffset || 8 }); } else p.chart.timeScale().scrollToRealTime(); autoOn(p); } catch (e) {} }); if (snap) scaleUI();
    toast(`Showing the newest data (${fmt(loc(cursorT)).slice(0, 16)} NY). Choose dates to start a session`); } catch (e) {} }
function dpLabel() { const b = $("choosedates"); if (!b) return; const on = !!sess, v = $("start").value, P = on && prefs.pl && prefs.pl.sid === sess.id ? prefs.pl : null; b.classList.toggle("insess", on); b.title = on ? "End this session" : "Choose dates"; if (!$("cd-end")) { const e = document.createElement("span"); e.id = "cd-end"; e.textContent = "end?"; b.append(e); } ($("cd-lbl") || b.querySelector("span:last-of-type")).textContent = P && P.days && P.days.length > 1 ? `${P.name} (${P.i + 1}/${P.days.length})` : v ? new Date(v.slice(0, 10) + "T12:00:00Z").toLocaleDateString([], { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "Choose dates"; }
$("choosedates") && ($("choosedates").onclick = () => (sess ? endAsk() : dpOpen())); $("gotobtn") && ($("gotobtn").onclick = dpOpen);
$("start").addEventListener("change", dpLabel); setTimeout(() => { try { dpLabel(); } catch (e) {} }, 300);

/* KING_REESEWIN (King, Nov 14): the end-of-session window is a wide bordered window that fits the screen. Next → Reese's trade on YOUR chart:
   his long/short box, execution arrows, his confluences, and his live notes at their New York times. */
let reeseMk = [], reeseIds = [];
function wideDlg(html, btns) { $("dlgbox").classList.remove("jdbox", "lcmpbox", "stbox"); $("dlgbox").classList.add("wide"); $("dlgbox").innerHTML = html + `<div class="row wbtns">${btns.map((b, i) => `<button id="wb${i}" class="${b.primary ? "primary" : ""}">${b.t}</button>`).join("")}</div>`; $("dlg").classList.remove("hidden");
  btns.forEach((b, i) => $("wb" + i).onclick = () => { $("dlg").classList.add("hidden"); $("dlgbox").classList.remove("wide", "jdbox"); b.f && b.f(); }); }
function nyClock(day, s) { if (!s) return null; const m = String(s).match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i); if (!m) return null; let h = +m[1]; const ap = (m[3] || "").toLowerCase(); if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0;
  let t = Date.parse(day + "T00:00:00Z") / 1000 + h * 3600 + +m[2] * 60; return t; }   // New York wall clock as fake-UTC (same as loc())
function reeseFind(r) { const st = sessEnd(r) - (r.session === "NY" ? 7.5 * 3600 : 4.5 * 3600), z = sessEnd(r), bars = B["1m"].bars.filter((b) => { const l = loc(b.t); return l >= st && l < z; });
  let te = nyClock(r.day, r.entry_t || r.time_et), tx = nyClock(r.day, r.exit_t);
  const hit = (from, px) => { const b = bars.find((b) => loc(b.t) >= from && b.l <= px && b.h >= px); return b ? loc(b.t) : null; };
  if (te == null && r.entry) te = hit(st, +r.entry); if (tx == null && r.exit && te != null) tx = hit(te + 60, +r.exit); return { te, tx, st, z }; }
function reeseClear() { drawings = drawings.filter((d) => !reeseIds.includes(d.id)); reeseIds = []; reeseMk = []; panes.forEach((p) => { p._mkk = null; csMarks(p); }); repaintAll(); const el = $("reesepanel"); if (el) el.remove(); }
const RTRADE = /\b(long|short|buy|sell|entry|entered|stop|sl|tp|target|be|breakeven|partial|runner|r\b|rr|nq|es|mnq|mes|smt|fvg|ifvg|bpr|sweep|swept|liquidity|liq|high|low|open|close|bias|htf|ltf|1m|5m|15m|15s|1h|4h|daily|gap|level|candle|wick|displacement|cisd|po3|manip|pdh|pdl|asia|london|ny|session|news|cpi|fomc|nfp|pts|points|ticks|loss|win|trade|chart|setup|range|premium|discount|eq|orderblock|ob)\b|\d{4,5}(\.\d+)?/i;
const tradeNotes = (r) => { const n = r.notes, L = Array.isArray(n) ? n : n && Array.isArray(n.list) ? n.list : []; return L.filter((x) => x && (n && n.said ? true : RTRADE.test(String(x.x || "")))); };   // KING_RNOTES2 (Nov 28): notes can be a list or {source, list}; "said" entries show every line   // KING_RNOTES (King, Nov 14): only show what he said about trading
async function reeseOnChart(r) { reeseClear(); let p = panes[active] || panes[0]; if (!p) return;
  if (p.sec < 60) { await setPaneTf(p.i, "1m"); p = panes[p.i]; toast("Switched to 1m to show Reese's trade"); }   // KING_REESE1M: 15s/30s → 1m, centred on his entry
  const { te, tx } = reeseFind(r), sec = p.sec;
  if (r.dir && r.entry && te != null) { const s = r.dir > 0 ? 1 : -1, e = +r.entry, ex = r.exit ? +r.exit : null;
    const tp = r.target ? +r.target : (r.result === "win" && ex ? ex : rnd(e + s * prefs.tpPts)), sl = r.stop ? +r.stop : (r.result === "loss" && ex ? ex : rnd(e - s * prefs.slPts));
    const d = { id: did++, type: s > 0 ? "long" : "short", pane: p.i, a: { t: te, p: e }, b: { t: tx != null ? tx : te + sec * 30, p: e }, entry: e, sl, tp, side: s, state: "idle", qty: null, reese: true }; drawings.push(d); reeseIds.push(d.id);
    const conf = (r.confluences || []).length ? r.confluences : [];
    if (conf.length) { const t = { id: did++, type: "text", pane: p.i, a: { t: te, p: s > 0 ? Math.max(tp, e) : Math.min(tp, e) }, b: { t: te, p: e }, text: "Reese: " + conf.join(" · "), reese: true }; drawings.push(t); reeseIds.push(t.id); }
    reeseMk.push({ t: te, position: s > 0 ? "belowBar" : "aboveBar", color: "#c08bff", shape: s > 0 ? "arrowUp" : "arrowDown", text: `Reese ${s > 0 ? "BUY" : "SELL"} @ ${px2(e)}` });
    if (tx != null && ex) reeseMk.push({ t: tx, position: s > 0 ? "aboveBar" : "belowBar", color: "#c08bff", shape: s > 0 ? "arrowDown" : "arrowUp", text: `Reese out @ ${px2(ex)} · ${r.result || ""}` }); }
  tradeNotes(r).forEach((n) => { const t = nyClock(r.day, n.t); if (t != null) reeseMk.push({ t, position: "aboveBar", color: "#8ab4ff", shape: "square", text: "Note · " + String(n.t).replace(/\s+/g, ""), note: n.x }); });
  panes.forEach((q) => { q._mkk = null; csMarks(q); }); repaintAll();
  const inData = (t) => p.candles.length && bucket(t, sec) >= p.candles[0].time && bucket(t, sec) <= p.candles[p.candles.length - 1].time;
  if (te != null && inData(te)) try { const ts = p.chart.timeScale(), k = p.candles.findIndex((c) => c.time >= bucket(te, sec)); if (k >= 0) ts.setVisibleLogicalRange({ from: k - 50, to: k + 50 }); autoOn(p); } catch (e) {}
  let el = $("reesepanel"); if (!el) { el = document.createElement("div"); el.id = "reesepanel"; document.body.appendChild(el); }
  el.innerHTML = `<div class="rp-h"><b>Reese · ${esc(r.day)} · ${esc(r.session)}</b><button id="rp-x" title="Hide Reese's marks">×</button></div>
    ${r.dir ? `<div class="rp-t"><span class="${r.dir > 0 ? "pos-up" : "pos-dn"}">${r.dir > 0 ? "Long" : "Short"}</span>${r.entry ? " @ " + px2(+r.entry) : ""}${r.exit ? " → " + px2(+r.exit) : ""} · <b>${esc(r.result || "")}</b>${te != null ? ` <span class="muted">· ${fmt(te).slice(11, 16)} NY</span>` : ""}</div>` : ""}
    ${(r.confluences || []).length ? `<div class="rp-conf">${r.confluences.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : ""}
    <div class="small muted">${esc(r.summary || "")}</div>
    ${tradeNotes(r).length ? `<div class="rp-notes">${tradeNotes(r).map((n) => `<button class="rp-n" data-nt="${esc(n.t)}"><span>${esc(n.t)}</span> ${esc(n.x)}</button>`).join("")}</div>` : ""}
    ${te == null && r.dir ? '<div class="tiny muted">His exact entry time isn\'t in the data yet, so the box is placed where price first hit his entry.</div>' : ""}`;
  $("rp-x").onclick = reeseClear;
  el.querySelectorAll(".rp-n").forEach((b) => b.onclick = () => { const t = nyClock(r.day, b.dataset.nt); if (t != null) try { p.chart.timeScale().setVisibleRange({ from: bucket(t, sec) - sec * 40, to: bucket(t, sec) + sec * 40 }); } catch (e) {} }); }

/* KING_QM: "?" help circles (hover or tap) */
(() => { let tip = null; const show = (q) => { if (!tip) { tip = document.createElement("div"); tip.id = "qmtip"; document.body.appendChild(tip); } tip.textContent = q.dataset.help; tip.style.display = "block"; const r = q.getBoundingClientRect(); tip.style.left = Math.min(innerWidth - 300, r.left) + "px"; tip.style.top = r.bottom + 6 + "px"; };
  document.addEventListener("mouseover", (e) => { const q = e.target.closest && e.target.closest("i.qm[data-help]"); if (q) show(q); else if (tip) tip.style.display = "none"; });
  document.addEventListener("click", (e) => { const q = e.target.closest && e.target.closest("i.qm[data-help]"); if (q) { e.stopPropagation(); show(q); } }, true); })();

/* KING_HKLABEL (King, Nov 14): show each tool's hotkey right under its icon (not just on hover) */
function hkLabels() { document.querySelectorAll("#tools .tool .hk, #favbar .tool .hk").forEach((x) => x.remove()); return;   // KING_NOHK (Nov 22, King): no key letters on the toolbar or favorites (the keys still work; tooltips still say them)
}
function hkLabelsOld() { const K = prefs.keys || {}, alias = { cursor: "Esc" }; document.querySelectorAll("#tools .tool[data-tool], #favbar .tool[data-tool]").forEach((b) => { if (b.classList.contains("fi") || b.closest(".tfly")) { const o = b.querySelector(".hk"); if (o) o.remove(); b.classList.remove("hashk"); return; }   /* KING_HKFLY: flyout rows already show their key */ const t = b.dataset.tool, k = alias[t] || K[t]; let s = b.querySelector(".hk");
  if (!k) { if (s) s.remove(); return; } if (!s) { s = document.createElement("span"); s.className = "hk"; b.appendChild(s); } const v = k.length === 1 ? k.toUpperCase() : k; if (s.textContent !== v) s.textContent = v; if (!b.classList.contains("hashk")) b.classList.add("hashk"); }); }
setTimeout(hkLabels, 400); for (const id of ["tools", "favbar"]) { const el = document.getElementById(id); if (el) new MutationObserver(() => { clearTimeout(hkLabels.t); hkLabels.t = setTimeout(hkLabels, 60); }).observe(el, { childList: true, subtree: true }); }

/* KING_FOLLOW (King, Nov 14): while playing, keep the newest candle on screen (time + price) */
function followLive() { if (prefs.follow === false) return; for (const p of panes) { if (!p || p.dead || !p.candles.length) continue; try { const ts = p.chart.timeScale(), r = ts.getVisibleLogicalRange(), n = p.candles.length;
  if (r && (r.to < n - 1 || r.from > n - 1)) { const w = r.to - r.from; ts.setVisibleLogicalRange({ from: n - 1 - w * 0.8, to: n - 1 + w * 0.2 }); }
  const c = p.candles[n - 1], y = p.series.priceToCoordinate(c.close), h = p.el.clientHeight; if (y == null || y < 10 || y > h - 40) autoOn(p); } catch (e) {} } }

let rewinds = 0;   // KING_HONEST: rewinds this session
/* KING_REWIND (King, Nov 14): "start the replay from this candle" keeps the exact same screen (no snap, no rescale) and just removes every candle after it */
function rewindTo(ltEnd) { const b = B["1m"]; if (!b.bars.length || b.i < 0) return false; let k = -1; for (let i = b.i; i >= 0; i--) if (loc(b.bars[i].t) <= ltEnd) { k = i; break; } if (k < 0 || k === b.i) return k === b.i;
  const keep = panes.map((p) => { try { return { r: p.chart.timeScale().getVisibleLogicalRange(), auto: p.chart.priceScale("right").options().autoScale, pr: p.series.priceScale ? null : null }; } catch (e) { return null; } });
  panes.forEach((p) => { try { p.el.classList.add("rewinding"); } catch (e) {} });
  b.i = k; cursorT = b.bars[k].t; const f = B["15s"]; while (f.i >= 0 && f.bars[f.i].t > cursorT + 45) f.i--; advOthers(); panes.forEach((p) => { p.keepT = p.candles.length ? p.candles[0].time : null; }); rebuildAll(); panes.forEach((p) => { p.keepT = null; });   // KING_CAP: same window start, so the view doesn't jump
  panes.forEach((p, i) => { const s = keep[i]; if (!s || !s.r) return; try { p.chart.timeScale().setVisibleLogicalRange(s.r); requestAnimationFrame(() => { try { p.chart.timeScale().setVisibleLogicalRange(s.r); } catch (e) {} });   /* KING_CAP: the chart re-anchors after the data change; set it again next frame */ if (s.auto === false) p.chart.priceScale("right").applyOptions({ autoScale: false }); } catch (e) {} setTimeout(() => p.el.classList.remove("rewinding"), 260); });
  toast("⏪ Back to " + fmt(loc(cursorT)).slice(11, 16) + " New York"); setTimeout(() => toast(""), 1800); return true; }

async function skipUntil(ok, name) { pause(); if (!B["1m"].bars.length) return toast("Load a chart first"); toast("Skipping to the " + name + "…"); const l0 = loc(nowT());
  for (let n = 0; n < 40000; n++) { const got = await stepFwd(false); if (got === false || got === undefined) break; if (ok(loc(nowT()), l0)) break; }
  rebuildAll(); panes.forEach((p) => { p.chart.timeScale().scrollToRealTime(); autoOn(p); }); toast(""); }

/* KING_WMDAY (King, Nov 14): watermark = "CME MES [tf]" / weekday / time (seconds only below 1m) */
function wmSet(p, force) { const el = p && p.el && p.el.querySelector(".wmark"); if (!el) return; const tf = prefs.tfs[p.i] || "5m", s = paneSym(p), t = nowT();
  let day = "", hm = ""; if (t) { const lt = loc(t) + (p.sec < 60 ? 0 : 0), d = new Date(lt * 1000); day = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getUTCDay()];
    const hh = d.getUTCHours(), mm = String(d.getUTCMinutes()).padStart(2, "0"), ss = String(d.getUTCSeconds()).padStart(2, "0"); hm = (clock24() ? String(hh).padStart(2, "0") : ((hh + 11) % 12) + 1) + ":" + mm + (p.sec < 60 ? ":" + ss : ""); }
  // KING_WMSHOW (King, Dec 1: "watermark doesn't show on charts"): it sits above the chart's own background (a solid chart color hid it)
  // and takes a color that shows on that background, on every chart.
  try { const lb = kLum(kToRgb(kChartBg())), c = lb != null && lb > 0.4 ? "20,18,14" : "255,255,255"; el.style.setProperty("--wmc", `rgba(${c},${lb > 0.4 ? 0.09 : 0.075})`); el.style.setProperty("--wmb", `rgba(${c},${lb > 0.4 ? 0.11 : 0.09})`); } catch (e) {}
  const key = s + tf + day + hm; if (!force && el.dataset.k === key) return; el.dataset.k = key;
  el.innerHTML = `<div class="wm1">CME ${esc(s)} <span class="wtf">${esc(tf)}</span></div>${day ? `<div class="wm2">${day}</div><div class="wm3">${hm}</div>` : ""}`; }

/* KING_RHOVER (King, Nov 14): hovering Reese's entry/exit arrows shows the exact price */
setTimeout(function rh() { if (!panes.length) return setTimeout(rh, 800); let tip = document.getElementById("rhtip"); if (!tip) { tip = document.createElement("div"); tip.id = "rhtip"; document.body.appendChild(tip); }
  panes.forEach((p) => { if (p._rh) return; p._rh = true; p.chart.subscribeCrosshairMove((pr) => { if (!reeseMk.length || !pr || !pr.time || !pr.point) { tip.style.display = "none"; return; }
    const ms = reeseMk.filter((x) => bucket(x.t, p.sec) === pr.time && (/@/.test(x.text) || x.note)); if (!ms.length) { tip.style.display = "none"; return; } const r = p.el.getBoundingClientRect();   // KING_NOTETIP (Nov 28): notes show what Reese wrote
    tip.innerHTML = ms.map((m) => m.note ? `<div class="rhn"><span>${esc(m.text.replace(/^Note · /, ""))}</span> ${esc(m.note)}</div>` : `<div>${esc(m.text)}</div>`).join(""); tip.style.display = "block"; tip.style.left = r.left + pr.point.x + 14 + "px"; tip.style.top = r.top + pr.point.y - 30 + "px"; }); }); setTimeout(rh, 3000); }, 1500);

["o-slon", "o-tpon"].forEach((id) => { const c = $(id); if (c) { c.checked = id === "o-slon" ? !!prefs.ordSl : !!prefs.ordTp; c.dispatchEvent(new Event("change")); } if (c) c.addEventListener("change", () => { if (id === "o-slon") prefs.ordSl = c.checked; else prefs.ordTp = c.checked; savePrefs(); }); if (c) c.onchange = () => { const inp = $(id === "o-slon" ? "o-sl" : "o-tp"); inp.disabled = !c.checked; inp.style.opacity = c.checked ? "" : ".35"; }; });

/* KING_BANNER: big on-screen result banners */
function bigBanner(text, kind) { if ((prefs.notif || {}).acct === false) return; let el = document.getElementById("bigban"); if (!el) { el = document.createElement("div"); el.id = "bigban"; document.body.appendChild(el); }
  el.className = "bb-" + kind; el.textContent = text; el.style.display = "flex"; el.style.animation = "none"; void el.offsetWidth; el.style.animation = ""; try { sfx && sfx(kind === "up" ? "win" : "loss"); } catch (e) {}
  clearTimeout(bigBanner.t); bigBanner.t = setTimeout(() => (el.style.display = "none"), 2600); }
async function checkAcctPass() { try { if (!acct) return; const S = acctState(acct, await db.allTrades()); if (S.passed && !acct._passShown) { acct._passShown = true; bigBanner("Account passed, good job G", "up"); } if (S.blown && !acct._blownShown) { acct._blownShown = true; bigBanner("Account blown", "dn"); } } catch (e) {} }

/* KING_SESSIONS (King, Nov 14): "New session" = account settings (Eval / Funded) → choose dates → a new account titled by the date range.
   Blown: locked for the session, red card, hidden after 7 days. Passed eval → a funded account in the same session (payout after 5 winning days of $150).
   Cards: blown red outline · passed green outline · funded filled blue · funded with a payout purple outline + payout tally. */
const SESS_PRESETS = { lf25: ["LucidFlex 25K", 25000, { mdd: 1000, dll: 0, ptg: 1250, mxw: 0, eod: true, cons: 50, lock: true, maxMini: 2 }], lf50: ["LucidFlex 50K", 50000, { mdd: 2000, dll: 0, ptg: 3000, mxw: 0, eod: true, cons: 50, lock: true, maxMini: 4 }] };
function rangeTitle(days) { if (!days.length) return "Session"; const a = days[0], z = days[days.length - 1], D = (s) => new Date(s + "T12:00:00Z");
  if (days.length === 1) return `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][D(a).getUTCDay()]}, ${longDate(a)}`;
  const sameMonth = a.slice(0, 7) === z.slice(0, 7), mStart = D(a), mEnd = new Date(Date.UTC(mStart.getUTCFullYear(), mStart.getUTCMonth() + 1, 0));
  if (sameMonth && dpDays(Date.UTC(mStart.getUTCFullYear(), mStart.getUTCMonth(), 1), mEnd.getTime()).join() === days.join()) return `Month of ${DPM[mStart.getUTCMonth()]}, ${mStart.getUTCFullYear()}`;
  const wk = (D(z) - D(a)) / 864e5 <= 6 && D(a).getUTCDay() >= 1; if (wk) { const mon = new Date(D(a) - ((D(a).getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); return `Week of ${longDate(mon)}`; }
  const short = (s) => { const d = D(s); return `${DPM[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; }; return `${short(a)} to ${longDate(z)}`; }
const fundedAlive = () => accts.filter((a) => a.kind === "funded" && !(a.rules || {}).blownAt);
async function newSessionDlg(cont, plan) {   // cont = an existing account to continue on new dates
  const last = prefs.lastSess || null, nf = fundedAlive().length;
  if (cont) { dpPick((days, name) => continueAcct(cont, days, name)); return; }
  const v = (k, d) => (last && last[k] != null ? last[k] : d);
  wideDlg(`<h3>New account</h3><p class="small muted">Set up the account${plan ? "" : ", then pick the dates"}. You can keep using it for every session after this one.</p>
    <div class="ns-grid"><label>Name<input id="ns-name" maxlength="60" value="${esc("Account " + (accts.length + 1))}"></label><label>Account<select id="ns-kind"><option value="eval">Eval</option><option value="funded" ${nf ? "" : "disabled"}>Funded (${nf} available)</option></select></label>
      <label>Preset<select id="ns-pre"><option value="lf50">LucidFlex 50K</option><option value="lf25">LucidFlex 25K</option>${last ? '<option value="last" selected>My last settings</option>' : ""}<option value="custom">Custom</option></select></label>
      <label id="ns-frow" class="hidden">Funded account<select id="ns-fund">${fundedAlive().map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join("")}</select></label>
      <label>Starting balance ($)<input id="ns-bal" type="number" value="${v("bal", 50000)}"></label><label>Max drawdown ($, end of day)<input id="ns-mdd" type="number" value="${v("mdd", 2000)}"></label>
      <label>Daily loss limit ($, 0 = none)<input id="ns-dll" type="number" value="${v("dll", 0)}"></label><label>Daily profit target / max win ($, 0 = none)<input id="ns-mxw" type="number" value="${v("mxw", 0)}"></label>
      <label id="ns-ptgrow">Eval profit target ($)<input id="ns-ptg" type="number" value="${v("ptg", 3000)}"></label></div>
    <p class="tiny muted">LucidFlex evals: end-of-day trailing max loss, no daily loss limit, 50% consistency, the max loss locks at start − $100 once you're up the target. Funded: payout after 5 winning days of $150+.</p>`,
    [{ t: "Cancel" }, { t: plan ? "Start session" : "Next: choose dates", primary: true, f: () => { const kind = $("ns-kind").value, fid = $("ns-fund") && $("ns-fund").value, pre = $("ns-pre").value;
      const R = { bal: +$("ns-bal").value || 50000, mdd: +$("ns-mdd").value || 0, dll: +$("ns-dll").value || 0, mxw: +$("ns-mxw").value || 0, ptg: kind === "eval" ? +$("ns-ptg").value || 0 : 0, pre };
      prefs.lastSess = { ...R }; savePrefs(); R.name = $("ns-name").value.trim();
      if (kind === "funded") { const fa = accts.find((a) => a.id === fid); if (!fa) return toast("No funded account available"); const go = (days, name) => continueAcct(fa, days, name); if (plan) go(plan.days, plan.name); else dpPick(go); return; }
      const mk = (days, name) => createSessionAcct("eval", { ...R, dname: name }, days); if (plan) mk(plan.days, plan.name); else dpPick(mk); } }]);
  const fill = () => { const p = $("ns-pre").value, P = SESS_PRESETS[p]; if (P) { $("ns-bal").value = P[1]; $("ns-mdd").value = P[2].mdd; $("ns-dll").value = P[2].dll; $("ns-mxw").value = P[2].mxw; $("ns-ptg").value = P[2].ptg; } };
  $("ns-pre").onchange = fill; if (!last) fill();
  $("ns-kind").onchange = () => { const f = $("ns-kind").value === "funded"; $("ns-frow").classList.toggle("hidden", !f); $("ns-ptgrow").classList.toggle("hidden", f); ["ns-pre", "ns-bal", "ns-mdd", "ns-dll", "ns-mxw"].forEach((id) => ($(id).disabled = f)); }; }
function dpPick(cb) { DP.onPick = cb; dpOpen(); }
async function createSessionAcct(kind, R, days, extra) { const P = SESS_PRESETS[R.pre] || null, base = P ? P[2] : {};
  const rules = { mdd: R.mdd, dll: R.dll, ptg: R.ptg, mxw: R.mxw || 0, eod: base.eod !== false, cons: kind === "eval" ? (base.cons || 0) : 0, lock: base.lock !== false, maxMini: base.maxMini || null, days, ...(extra || {}) };
  const row = { name: (kind === "funded" ? "Funded · " : "") + (R.name || rangeTitle(days)), kind, start_bal: R.bal, rules };
  try { const n = await db.newAccount(row); accts.push(n); if (days.length) await startDates(days, R.dname, n); else pickAcct(n.id); return n; } catch (e) { toast(e.message); } }
async function continueAcct(a, days, name) { return startDates(days, name, a); }
/* blown → locked, passed eval → funded in the same session */
async function sessCheck() { if (!acct) return; const all = await db.allTrades(), S = acctState(acct, all), r = acct.rules || {};
  if (S.blown && !r.blownAt) { r.blownAt = Date.now(); acct.rules = r; try { await db.updAccount(acct.id, { rules: r }); } catch (e) {} lock = { why: "Account blown", until: Infinity }; blownCard(acct, S); }
  if (acct.kind !== "funded" && S.passed && !r.passedAt) { r.passedAt = Date.now(); acct.rules = r; try { await db.updAccount(acct.id, { rules: r }); } catch (e) {}
    const rest = (prefs.pl && prefs.pl.days ? prefs.pl.days.slice(prefs.pl.i + 1) : []); const R = { name: acct.name, bal: +acct.start_bal, mdd: r.mdd, dll: r.dll, ptg: 0, mxw: r.mxw, pre: null };
    const f = await createSessionAcct("funded", R, rest.length ? rest : [], { fromEval: acct.id, eod: r.eod, lock: r.lock, maxMini: r.maxMini }); if (f) toast("🎉 Funded account created: " + f.name); } }
function blownCard(a, S) { wideDlg(`<div class="blowncard"><h3>Account blown</h3><p class="small">${esc(a.name)}</p><div class="kvs"><div><span>Final balance</span><b>${money(S.run)}</b></div><div><span>P&amp;L</span><b class="pos-dn">${money(S.pnl)}</b></div><div><span>Trades</span><b>${S.tr.length}</b></div><div><span>Win rate</span><b>${S.tr.length ? Math.round((100 * S.tr.filter(isW).length) / S.tr.length) : 0}%</b></div></div><p class="tiny muted">Trading is locked for this session. It stays in your list (red) for 7 days.</p></div>`,
  [{ t: "Close" }, { t: "New session", primary: true, f: () => newSessionDlg() }]); }
function payoutsOf(a, S) { if (a.kind !== "funded") return { n: 0, amt: 0 }; const byDay = {}; for (const t of S.tr) { const d = sessDay(t.t_exit); byDay[d] = (byDay[d] || 0) + (+t.pnl || 0); }
  let wins = 0, cyc = 0, n = 0, amt = 0; for (const d of Object.keys(byDay).sort()) { cyc += byDay[d]; if (byDay[d] >= 150) wins++; if (wins >= 5) { if (cyc > 0) { n++; amt += cyc * 0.9; } wins = 0; cyc = 0; } } return { n, amt }; }

/* KING_TAX (King, Nov 14): Tax tab. Estimate for prop-firm payouts (1099 contractor income → self-employment tax).
   2026 figures: IRS Rev. Proc. 2025-32 brackets + standard deduction, SS wage base $184,500, Utah 4.45% flat (S.B. 60), PA 3.07% flat,
   Sweden: average municipal 32.38%, state 20% above 643,000 kr (skiktgräns), egenavgifter ~28.97% with 25% schablonavdrag. Estimates only. */
const TAXY = { y: 2026, std: { single: 16100, mfj: 32200, mfs: 16100 },
  br: { single: [[12400, .10], [50400, .12], [105700, .22], [201775, .24], [256225, .32], [640600, .35], [Infinity, .37]],
        mfj: [[24800, .10], [100800, .12], [211400, .22], [403550, .24], [512450, .32], [768700, .35], [Infinity, .37]],
        mfs: [[12400, .10], [50400, .12], [105700, .22], [201775, .24], [256225, .32], [384350, .35], [Infinity, .37]] },
  ssBase: 184500, addMed: { single: 200000, mfj: 250000, mfs: 125000 } };
const TAX_DUE = [["Q1", "Jan 1 – Mar 31", "2026-04-15"], ["Q2", "Apr 1 – May 31", "2026-06-15"], ["Q3", "Jun 1 – Aug 31", "2026-09-15"], ["Q4", "Sep 1 – Dec 31", "2027-01-15"]];
function bracketTax(x, br) { let t = 0, lo = 0; for (const [hi, r] of br) { if (x <= lo) break; t += (Math.min(x, hi) - lo) * r; lo = hi; } return t; }
function taxEst(inc, o) {   // inc = net trading profit (payouts) for the year, USD
  const w2 = +o.w2 || 0, st = o.status || "single";
  if (o.loc === "se") { const fx = +o.fx || 10.5, sek = inc * fx, ega = Math.max(0, sek * 0.75) * 0.2897, base = Math.max(0, sek - ega + (+o.w2 || 0) * fx), mun = base * 0.3238, stt = Math.max(0, base - 643000) * 0.20, tot = (ega + mun + stt) / fx;
    return { lines: [["Egenavgifter (Swedish social fees, ~28.97% on 75%)", ega / fx], ["Municipal tax (average 32.38%)", mun / fx], ["State tax (20% above 643,000 kr)", stt / fx]], total: tot, fed: 0, se: ega / fx, state: (mun + stt) / fx }; }
  const seBase = Math.max(0, inc) * 0.9235, ss = Math.min(seBase, Math.max(0, TAXY.ssBase - w2)) * 0.124, med = seBase * 0.029 + Math.max(0, seBase + w2 - TAXY.addMed[st]) * 0.009, se = ss + med;
  const agi = Math.max(0, inc + w2 - se / 2), ti = Math.max(0, agi - TAXY.std[st]), fedAll = bracketTax(ti, TAXY.br[st]), fedW2 = bracketTax(Math.max(0, w2 - TAXY.std[st]), TAXY.br[st]), fed = Math.max(0, fedAll - fedW2);
  const sr = o.loc === "pa" ? 0.0307 : 0.0445, state = Math.max(0, inc) * sr;
  return { lines: [["Self-employment tax (15.3% on 92.35%, Social Security part capped at $184,500)", se], ["Federal income tax (your bracket, after the standard deduction)", fed], [o.loc === "pa" ? "Pennsylvania (3.07% flat; your city may add a local tax)" : "Utah (4.45% flat)", state]], total: se + fed + state, fed, se, state };
}
function taxIncome() { const out = { pay: 0, list: [] };   // KING_TAX2 (King): real payouts only, typed in; nothing from backtesting accounts
  for (const x of taxDraft.extra) { out.pay += +x.amt || 0; out.list.push([x.note || "Payout", +x.amt || 0]); } return out; }
let taxDraft = { extra: [], exp: 0, w2: 0, fx: 10.5 };
async function renderTax(fresh) { const el = $("v-tax"); if (!el) return; if (fresh) taxDraft = { extra: [], exp: 0, w2: 0, fx: 10.5 };   // resets every time the tab opens
  const pt = prefs.tax || {}, o = Object.assign(taxDraft, { loc: pt.loc || "ut", status: pt.status || "single" }), I = taxIncome(), R = taxEst(I.pay - (+o.exp || 0), o), pct = I.pay ? (100 * R.total) / I.pay : 0, keep = I.pay - R.total;
  const q = TAX_DUE.map(([n, per, due]) => [n, per, due, R.total / 4]), cur = o.loc === "se" ? "Skatteverket (F-skatt, paid monthly)" : "IRS Direct Pay · EFTPS";
  const HQ = (t) => `<i class="qm" data-help="${esc(t)}">?</i>`;
  el.innerHTML = `<div class="toolbar"><h2 class="vh">Tax</h2><span class="muted small">Estimates for ${TAXY.y} from your real prop-firm payouts (type them in; this resets every time you open it). Not tax advice; check with a tax pro.</span></div>
  <div class="tax-grid"><div class="card"><h3>You</h3>
    <label>Where you live<select id="tq-loc"><option value="ut">Utah</option><option value="pa">Pennsylvania</option><option value="se">Sweden (estimate)</option></select></label>
    <label><span>Filing status ${HQ("Single: not married. Married filing jointly (MFJ): one return with your spouse, usually lower tax. Married filing separately (MFS): each spouse files alone.")}</span><select id="tq-st"><option value="single">Single</option><option value="mfj">Married filing jointly</option><option value="mfs">Married filing separately</option></select></label>
    <label><span>Other job income this year ($) ${HQ("W-2 pay from a regular job. It uses up the lower brackets and part of the Social Security cap, so your trading income is taxed at your top rate.")}</span><input id="tq-w2" type="number" value="${o.w2 || 0}"></label>
    <label><span>Trading costs this year: evals, resets, data, software ($) ${HQ("These are business expenses. They come off your payouts before tax.")}</span><input id="tq-exp" type="number" value="${o.exp || 0}"></label>
    ${o.loc === "se" ? `<label>USD → SEK rate<input id="tq-fx" type="number" step="0.01" value="${o.fx}"></label>` : ""}
    <div class="row"><input id="tq-amt" type="number" placeholder="Add a payout ($)"><input id="tq-d" type="date" value="${new Date().toISOString().slice(0, 10)}"><button id="tq-add" class="small">Add</button></div>
    <div class="tiny muted">${I.list.length ? I.list.map(([n, a]) => `${esc(n)}: ${money(a)}`).join(" · ") : "Add each real payout above."}</div></div>
  <div class="card tax-big"><div class="tbk"><span>Payouts ${TAXY.y}</span><b>${money(I.pay)}</b></div><div class="tbk"><span>Estimated tax</span><b class="pos-dn">${money(R.total)}</b></div><div class="tbk"><span>Profit after costs</span><b>${money(I.pay - (+o.exp || 0))}</b></div><div class="tbk"><span>Set aside</span><b>${pct.toFixed(1)}%</b></div><div class="tbk"><span>You keep</span><b class="pos-up">${money(keep)}</b></div>
    <div class="tax-lines">${R.lines.map(([n, v]) => `<div><span>${esc(n)}</span><b>${money(v)}</b></div>`).join("")}</div></div>
  <div class="card"><h3>Self-employment tax ${HQ("Prop-firm payouts are paid to you as a contractor (Form 1099), not wages. Nobody withholds tax, so you pay both halves of Social Security + Medicare yourself: 15.3% on 92.35% of your profit. Half of it is deducted from your income tax.")}</h3>
    <p class="small">Funded payouts count as <b>contractor income</b>. You owe <b>15.3%</b> self-employment tax (12.4% Social Security up to $184,500 + 2.9% Medicare) on 92.35% of the profit, <b>plus</b> normal income tax. Nothing is withheld, so you pay during the year.</p></div>
  <div class="card"><h3>${o.loc === "se" ? "When to pay" : "Quarterly payments (Form 1040-ES)"} ${HQ("Pay a quarter of the estimate by each date to avoid an underpayment penalty. The periods aren't equal quarters.")}</h3>
    ${o.loc === "se" ? `<p class="small">Sweden: with F-skatt you pay preliminary tax monthly (the 12th; the 17th in January and August) to your tax account. Roughly ${money(R.total / 12)} a month at this estimate.</p>` :
      `<table class="bt"><tr><th></th><th>Income earned</th><th>Due</th><th>Pay</th></tr>${q.map(([n, per, due, amt]) => `<tr><td>${n}</td><td>${per}</td><td>${longDate(due)}</td><td>${money(amt)}</td></tr>`).join("")}</table>`}
    <p class="tiny muted">Where to pay: ${cur}${o.loc === "ut" ? " · Utah: Taxpayer Access Point (TAP)" : o.loc === "pa" ? " · Pennsylvania: myPATH" : ""}</p></div></div>`;
  $("tq-loc").value = o.loc; $("tq-st").value = o.status; if (o.loc === "se") $("tq-st").disabled = true;
  const save = () => renderTax();
  $("tq-loc").onchange = (e) => { o.loc = e.target.value; prefs.tax = { loc: o.loc, status: o.status }; savePrefs(); save(); }; $("tq-st").onchange = (e) => { o.status = e.target.value; prefs.tax = { loc: o.loc, status: o.status }; savePrefs(); save(); };
  $("tq-exp").onchange = (e) => { o.exp = +e.target.value || 0; save(); };
  $("tq-w2").onchange = (e) => { o.w2 = +e.target.value || 0; save(); }; if ($("tq-fx")) $("tq-fx").onchange = (e) => { o.fx = +e.target.value || 10.5; save(); };
  $("tq-add").onclick = () => { const a = +$("tq-amt").value; if (!a) return; o.extra.push({ amt: a, d: $("tq-d").value, note: "Payout " + $("tq-d").value }); save(); };
}
{ const _v = view; view = function (v) { _v(v); if (v === "tax") renderTax(true); }; }

/* KING_JDETAIL (King, Nov 14): Journal = calendar + trades only (the stats extras live on Stats). Click a day → its trades; click a trade →
   the trade on 15s / 1m / 5m / 15m / 1h / 4h / D (save any as an image), its confluences, what Reese did that day, a journal box, Notion sync. */
const JD_TF = [["15s", 15, 15 * 60], ["1m", 60, 75 * 60], ["5m", 300, 6 * 3600], ["15m", 900, 16 * 3600], ["1h", 3600, 4 * 86400], ["4h", 14400, 14 * 86400], ["D", 86400, 75 * 86400]];
let jdC = null;
async function jdBars(t, tf) { const ds = (INST[t.symbol] || INST.NQ).data, [name, sec, span] = JD_TF.find((x) => x[0] === tf), t0 = t.t_entry - span, t1 = (t.t_exit || t.t_entry) + span;
  const ms = new Set(); for (let x = t0; x <= t1 + 86400 * 31; x += 86400 * 20) { const m = new Date(x * 1000).toISOString().slice(0, 7); if (x <= t1 + 86400 * 28) ms.add(m); }
  const raw = (await Promise.all([...ms].sort().map((m) => loadMonth(ds, sec < 60 ? "15s" : "1m", m)))).flat().filter((b) => b.t >= t0 && b.t <= t1).sort((a, b) => a.t - b.t);
  const out = []; for (const b of raw) { const k = bucket(loc(b.t), sec), lc = out[out.length - 1]; if (lc && lc.time === k) { lc.high = Math.max(lc.high, b.h); lc.low = Math.min(lc.low, b.l); lc.close = b.c; } else out.push({ time: k, open: b.o, high: b.h, low: b.l, close: b.c }); }
  return { c: out, sec }; }
async function jdChart(t, tf) { const el = $("jd-chart"); if (!el) return; if (jdC) { try { jdC.remove(); } catch (e) {} jdC = null; }
  document.querySelectorAll("#jd-tfs button").forEach((b) => b.classList.toggle("on", b.dataset.tf === tf)); el.innerHTML = '<div class="muted small" style="padding:20px">Loading ' + tf + "…</div>";
  const { c, sec } = await jdBars(t, tf); el.innerHTML = ""; if (!c.length) { el.innerHTML = `<div class="muted small" style="padding:20px">No ${tf} data around this trade${sec < 60 ? " (15s covers NY mornings)" : ""}.</div>`; return; }
  jdC = LightweightCharts.createChart(el, { autoSize: true, layout: { background: { type: "solid", color: "transparent" }, textColor: "#8b95a7" }, grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,.04)" } }, timeScale: { timeVisible: sec < 86400, secondsVisible: sec < 60 }, rightPriceScale: { borderVisible: false } });
  const C0 = (typeof csG === "function" ? csG() : {}) || {}, up = prefs.up || "#2bd4a0", dn = prefs.dn || "#ff4d5e", clear = "rgba(0,0,0,0)";   // KING_JDPREF: the user's own candle settings
  const s = jdC.addCandlestickSeries({ upColor: C0.body === false ? clear : up, downColor: C0.body === false ? clear : dn, borderVisible: !!C0.bord, borderUpColor: C0.bu || up, borderDownColor: C0.bd || dn, wickVisible: C0.wick !== false, wickUpColor: C0.wu || up, wickDownColor: C0.wd || dn }); s.setData(c);
  const L = (p, col, title) => p != null && s.createPriceLine({ price: +p, color: col, lineWidth: 1, lineStyle: 2, title, axisLabelVisible: true });
  L(t.entry, "#c9d2df", "Entry"); L(t.stop, "#ff6b7a", "SL"); L(t.target, "#2bd4a0", "TP"); L(t.exit, "#ffc65c", "Exit");
  const BUY = "#3d8bff", SELL = "#ff4d5e";   // KING_JDARROWS (King): buy = blue, sell = red
  const mk = [{ time: bucket(loc(t.t_entry), sec), position: t.dir > 0 ? "belowBar" : "aboveBar", color: t.dir > 0 ? BUY : SELL, shape: t.dir > 0 ? "arrowUp" : "arrowDown", text: (t.dir > 0 ? "Buy " : "Sell ") + px2(t.entry) }];
  if (t.t_exit) mk.push({ time: bucket(loc(t.t_exit), sec), position: t.dir > 0 ? "aboveBar" : "belowBar", color: t.dir > 0 ? SELL : BUY, shape: t.dir > 0 ? "arrowDown" : "arrowUp", text: (t.dir > 0 ? "Sell " : "Buy ") + px2(t.exit) });
  try { s.setMarkers(mk.sort((a, b) => a.time - b.time)); } catch (e) {}
  const k = c.findIndex((x) => x.time >= bucket(loc(t.t_entry), sec)); if (k >= 0) jdC.timeScale().setVisibleLogicalRange({ from: k - 45, to: k + 45 });
  /* KING_JDPOS (King): the trade's position box (reward green, risk red) drawn on every timeframe */
  const cv = document.createElement("canvas"); cv.className = "jd-pos"; el.appendChild(cv); const g = cv.getContext("2d");
  const draw = () => { const W = el.clientWidth, H = el.clientHeight, D = devicePixelRatio || 1; cv.width = W * D; cv.height = H * D; cv.style.width = W + "px"; cv.style.height = H + "px"; g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H);
    const ts = jdC.timeScale(), xa = ts.timeToCoordinate(bucket(loc(t.t_entry), sec)), xe = t.t_exit ? ts.timeToCoordinate(bucket(loc(t.t_exit), sec)) : null, bw = Math.max(6, ts.width() / 90);
    if (xa == null) return; const x1 = xa, x2 = Math.max(x1 + bw * 3, xe != null ? xe : x1 + bw * 20), ye = s.priceToCoordinate(+t.entry);
    const zone = (p, col) => { if (p == null) return; const y = s.priceToCoordinate(+p); if (y == null || ye == null) return; g.fillStyle = col; g.fillRect(x1, Math.min(y, ye), x2 - x1, Math.abs(y - ye)); };
    zone(t.target, UPC(prefs.zA || .16)); zone(t.stop, DNC(prefs.zA || .16));
    const pt = (INST[t.symbol] || inst).pt * (+t.qty || 1), lab = (p, txt, col) => { if (p == null) return; const y = s.priceToCoordinate(+p); if (y == null) return; g.font = "600 11px Geist,sans-serif"; const w = g.measureText(txt).width + 10, yy = Math.max(2, Math.min(el.clientHeight - 18, y - 8)); g.fillStyle = col; g.beginPath(); if (g.roundRect) g.roundRect(x1 + 4, yy, w, 16, 4); else g.rect(x1 + 4, yy, w, 16); g.fill(); g.fillStyle = "#06110c"; g.fillText(txt, x1 + 9, yy + 12); };
    const risk = t.stop != null ? Math.abs(+t.entry - +t.stop) : null, rew = t.target != null ? Math.abs(+t.target - +t.entry) : null;   // KING_JDLABELS: R and $ on the box
    if (rew != null) lab(t.target, `Target ${money(rew * pt)}${risk ? " · " + (rew / risk).toFixed(2) + "R" : ""}`, "#2bd4a0"); if (risk != null) lab(t.stop, `Risk ${money(risk * pt)} · 1R`, "#ff8a96"); if (ye != null) { g.strokeStyle = "rgba(220,226,236,.8)"; g.lineWidth = 1; g.beginPath(); g.moveTo(x1, ye); g.lineTo(x2, ye); g.stroke(); }
    if (t.exit != null && xe != null) { const yx = s.priceToCoordinate(+t.exit); if (yx != null && ye != null) { g.setLineDash([4, 4]); g.strokeStyle = +t.pnl >= 0 ? "#2bd4a0" : "#ff6b7a"; g.beginPath(); g.moveTo(x1, ye); g.lineTo(xe, yx); g.stroke(); g.setLineDash([]); } } };
  jdC.timeScale().subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(draw)); new ResizeObserver(() => requestAnimationFrame(draw)).observe(el); setTimeout(draw, 60); el.addEventListener("wheel", () => requestAnimationFrame(draw), { passive: true }); el.addEventListener("pointermove", (e) => { if (e.buttons) requestAnimationFrame(draw); }); }
function jdConf(t) { const tg = (t.tags || []).map(String), out = [];
  for (const x of tg) { if (x.startsWith("strat:")) out.push("Strategy: " + x.slice(6)); else if (x.startsWith("rules:")) out.push("Checklist " + x.slice(6)); else out.push(x); }
  return out; }
function jdReese(t) { const d = sessDay(t.t_entry), rs = (reese || []).filter((r) => r.day === d); if (!rs.length) return `<p class="small muted">No Reese session logged for ${longDate(d)}.</p>`;
  return rs.map((r) => `<div class="jd-r"><b>${esc(r.session)}</b>${r.dir ? ` · <span class="${r.dir > 0 ? "pos-up" : "pos-dn"}">${r.dir > 0 ? "Long" : "Short"}</span>${r.entry ? " @ " + px2(+r.entry) : ""}${r.exit ? " → " + px2(+r.exit) : ""} · ${esc(r.result || "")}` : tradeNotes(r).length ? " · <span class=\"muted\">traded (details from his messages below; exact levels fill in from his screenshots)</span>" : " · no trade mentioned"}
    ${(r.confluences || []).length ? `<div class="rp-conf">${r.confluences.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : ""}<div class="small muted">${esc(r.summary || "")}</div>
    ${tradeNotes(r).slice(0, 6).map((n) => `<div class="tiny"><span class="muted">${esc(n.t)}</span> ${esc(n.x)}</div>`).join("")}</div>`).join(""); }
async function tradeDetail(t) { if (!reese.length) try { await loadReese(); } catch (e) {}
  const conf = jdConf(t), side = t.dir > 0 ? "Long" : "Short";
  wideDlg(`<div class="jd"><div class="jd-h"><h3><span class="${t.dir > 0 ? "pos-up" : "pos-dn"}">${side} ${t.qty} ${esc(t.symbol)}</span> · <span class="${+t.pnl >= 0 ? "pos-up" : "pos-dn"}">${money(+t.pnl)}</span>${t.r != null ? ` · ${(+t.r).toFixed(2)}R` : ""}</h3>
      <span class="muted small">${longDate(sessDay(t.t_entry))} · in ${fmt(loc(t.t_entry)).slice(11, 16)} → out ${t.t_exit ? fmt(loc(t.t_exit)).slice(11, 16) : "—"} NY · ${px2(t.entry)} → ${px2(t.exit)}${t.stop != null ? ` · SL ${px2(t.stop)}` : ""}${t.target != null ? ` · TP ${px2(t.target)}` : ""}</span></div>
    <div class="seg" id="jd-tfs">${JD_TF.map(([n]) => `<button data-tf="${n}">${n}</button>`).join("")}<button id="jd-png" class="ghost" title="Save this timeframe as an image">📷 Save image</button></div>
    <div id="jd-chart" class="jd-chart"></div>
    <div class="jd-cols"><div><h4>Confluences</h4>${conf.length ? `<div class="rp-conf">${conf.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : '<p class="small muted">None tagged. Turn on a strategy checklist before the trade and its ticks are saved here.</p>'}
      <h4>Reese that day</h4>${jdReese(t)}</div>
      <div><h4>Journal</h4><textarea id="jd-note" rows="7" placeholder="What did you see? What would you do again or differently?">${esc(typeof t.notes === "string" ? t.notes : "")}</textarea><div class="tiny muted" id="jd-msg">Saves as you type.</div></div></div></div>`,
    [{ t: "Close" }, { t: "Sync to Notion", f: async () => { try { const r = await notion("sync", { ids: [t.id] }); toast("Sent to Notion" + (r && r.synced != null ? ` (${r.synced})` : "")); } catch (e) { toast("Notion: " + e.message + " (connect Notion in Settings)"); } } },
     { t: "Replay this trade", primary: true, f: () => { try { view("trade"); takeChallenge({ symbol: t.symbol, start_ts: t.t_entry - 3600 }); } catch (e) { toast(e.message); } } }]);
  $("dlgbox").classList.add("jdbox");
  let tm = null; $("jd-note").oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { t.notes = e.target.value; db.note(t.id, e.target.value); $("jd-msg").textContent = "Saved."; }, 500); };
  $("jd-tfs").onclick = (e) => { const b = e.target.closest("[data-tf]"); if (b) jdChart(t, b.dataset.tf); };
  $("jd-png").onclick = () => { if (!jdC) return; const cv = jdC.takeScreenshot(), a = document.createElement("a"); a.href = cv.toDataURL("image/png"); a.download = `trade-${sessDay(t.t_entry)}-${(document.querySelector("#jd-tfs .on") || {}).dataset?.tf || ""}.png`; a.click(); };
  await jdChart(t, "1m"); }

/* KING_SETTINGS2 (King, Nov 14): Apple-style settings. 11 categories down the left, one category on the right.
   The existing cards move into place (same ids, same handlers), new cards fill the gaps. */
const SET_CATS = [["general", "General", "#8e8e93", "⚙️"], ["look", "Appearance & themes", "#5e5ce6", "🎨"], ["trade", "Trading & order pad", "#30d158", "📈"], ["replay", "Replay & playback", "#ff9f0a", "⏯"],
  ["keys", "Hotkeys", "#64d2ff", "⌨️"], ["sound", "Sounds & haptics", "#ff375f", "🔊"], ["notif", "Notifications", "#ff453a", "🔔"], ["profile", "Profile & account", "#0a84ff", "👤"],
  ["integ", "Integrations", "#bf5af2", "🔗"], ["data", "Data & privacy", "#32d74b", "🛡"], ["admin", "Admin", "#ffd60a", "🔑"]];
// KING_RELLIB (fix 21): release history. [version, name, date, one line, what's new]
const RELEASES = [
  ["1.0", "KAIROS 1.0", "Nov 28, 2026", "The full release: the new Journal and coach, Friends with chat and notes, Reese's trades after every session, and the tour.", []],
  ["0.9.4", "Beta", "Nov 14, 2026", "Sessions (eval → funded), tax tab, trade detail on 7 timeframes, 45 layouts, new stats, undo/redo.", ["New session wizard: Eval or Funded with LucidFlex presets, auto-titled accounts", "Tax tab: Utah / PA / Sweden, filing status, quarterly dates + amounts", "Journal: calendar + trade detail on 15s to D charts", "Layouts: 1 to 8 charts, 45 arrangements, sync toggles", "Stats: equity curve, heat card (MAE/MFE in R), best win / worst loss", "Ghost trades: see what you did last time on this day", "Screenshot → replay that exact moment", "Apple-style Settings with search", "Profiles: name effects, frames, banners, badges", "Undo / redo for drawings (Ctrl/Cmd+Z)"]],
  ["0.9.3", "Beta", "Nov 14, 2026", "Choose dates, Reese end-of-day window, Learn lessons, Play out day.", ["Choose dates: years, search any date, month + week timelines", "Reese's trades, arrows and notes on your own chart after the session", "Learn: real lessons and guided weeks", "Play out day to 3 PM", "Hotkey letters under every tool", "Breakevens count within ±$20", "MNQ + MES contracts"]],
  ["0.9.2", "Beta", "Nov 13, 2026", "Phone fixes and first bug sweep.", ["Phone layout for forms and tabs", "Pinned Save on phone", "Clearer empty states in Stats"]]];
function settings2() { const v = $("v-settings"); if (!v || v.dataset.s2) return; v.dataset.s2 = 1; const cols = v.querySelector(".cols"), nav = v.querySelector(".setnav"); if (!cols || !nav) return;
  const card = (h3) => [...v.querySelectorAll(".setc")].find((c) => { const h = c.querySelector("h3"); return h && h.textContent.trim() === h3; });
  const sec = {}; const side = document.createElement("aside"); side.className = "s2side"; const main = document.createElement("div"); main.className = "s2main";
  side.innerHTML = `<input id="s2-q" placeholder="Search settings">` + SET_CATS.map(([k, n, c, i]) => `<button data-s2="${k}" class="${k === "admin" ? "s2adm" : ""}"><span class="s2i" style="background:${c}">${i}</span>${esc(n)}</button>`).join("");
  const wrap = document.createElement("div"); wrap.className = "s2"; wrap.append(side, main); cols.appendChild(wrap);   // attach first so $() finds moved cards
  for (const [k, n] of SET_CATS) { const s = document.createElement("section"); s.className = "s2sec hidden"; s.dataset.s2 = k; s.innerHTML = `<h2>${esc(n)}</h2><div class="setgrid"></div>`; main.appendChild(s); sec[k] = s.querySelector(".setgrid"); }
  const put = (k, c) => c && sec[k].appendChild(c), mk = (k, html) => { const d = document.createElement("div"); d.className = "setc"; d.innerHTML = html; sec[k].appendChild(d); return d; };
  const os = card("KAIROS OS"), live = $("s-live1s") && $("s-live1s").closest("label");
  put("general", os); put("general", card("Data speed"));
  { const lc = mk("general", `<h3>Language</h3><div class="tiny muted">The whole site in another language. What people type stays as they wrote it.</div><select id="s2-lang"><option value="en">English</option><option value="sv">Svenska (Swedish)</option></select><button class="small" id="s2-langcmp">Compare side by side</button>`);   // KING_SWEDISH
    const sl = lc.querySelector("#s2-lang"); sl.value = prefs.lang || "en"; sl.onchange = () => window.kLang && kLang.set(sl.value); lc.querySelector("#s2-langcmp").onclick = langCompare; }
  mk("general", `<h3>Setup</h3><div class="tiny muted">Run the setup again (colors, favorites, layout, pair, theme, indicators, chat style, language).</div><button class="small" id="s2-setup">Run setup</button>`).querySelector("button").onclick = () => setupWizard(true);
  const relc = mk("general", `<h3>Intros &amp; releases</h3><div class="tiny muted">Every intro and release, replayable any time.</div><div class="rel">${RELEASES.map(([v, n, dt, d, w], i) => `<div class="relr"><b>${esc(n)}</b> <span class="muted small">${v === "next" ? "" : "v" + esc(v)}${dt ? " · " + esc(dt) : ""}</span><div class="small">${esc(d)}</div>${v === "1.0" ? '<button class="small" data-relplay>Play the 1.0 intro</button> <button class="small" data-reltour ' + (typeof releaseTour === "function" ? "" : 'disabled title="The 10 stops come next"') + '>Take the tour</button>' : `<div class="row2">${w.length ? `<button class="small" data-relw="${i}">What's new</button>` : ""}${v === "0.9.4" ? '<span class="relbtn"></span>' : ""}</div>`}</div>`).join("")}</div>`);
  relc.querySelector(".relbtn").appendChild($("s-intro").parentElement);   // KING_RELROW (King): the Beta intro button sits in the current release's row
  relc.querySelectorAll("[data-relplay]").forEach((b) => (b.onclick = () => releaseIntro(true)));   // KING_RELEASE10
  relc.querySelectorAll("[data-reltour]").forEach((b) => (b.onclick = () => { if (typeof releaseTour === "function") releaseTour(null, () => {}); }));
  relc.querySelectorAll("[data-relw]").forEach((b) => (b.onclick = () => { const [v, n, dt, , w] = RELEASES[+b.dataset.relw]; wideDlg(`<h2 style="margin:0 0 4px">What's new · ${esc(n)}${v === "next" ? "" : " v" + esc(v)}</h2><div class="muted small" style="margin-bottom:12px">${esc(dt)}</div><ul class="relw">${w.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`, [{ t: "Close", primary: true }]); }));
  put("look", card("Theme")); put("trade", card("Order pad")); put("keys", card("Hotkeys"));
  const rp = mk("replay", `<h3>Playback</h3>`); if (live) rp.appendChild(live);
  rp.insertAdjacentHTML("beforeend", `<label class="ck"><input id="s2-follow" type="checkbox" ${prefs.follow !== false ? "checked" : ""}> Follow the newest candle while playing</label><label class="ck"><input id="s2-reese" type="checkbox" ${prefs.reesePop !== false ? "checked" : ""}> Show Reese's trade when one of his sessions ends</label><label class="ck"><input id="s2-ghost" type="checkbox" ${prefs.ghosts !== false ? "checked" : ""}> Ghost trades: show what you did last time on this day</label>`);
  put("sound", card("Feel")); put("sound", card("Trade sounds & effects")); put("sound", card("Sounds per event"));
  const nf = mk("notif", `<h3>Notifications</h3>${[["news", "News days (CPI, FOMC, NFP…) when a replay loads"], ["acct", "Account banners: DLL hit, blown, passed, max win"], ["tips", "Feature tips"]].map(([k, t]) => `<label class="ck"><input type="checkbox" data-nt="${k}" ${(prefs.notif || {})[k] !== false ? "checked" : ""}> ${t}</label>`).join("")}`);
  nf.onchange = (e) => { const k = e.target.dataset.nt; if (!k) return; prefs.notif = { ...(prefs.notif || {}), [k]: e.target.checked }; if (k === "tips" && $("s-tips")) $("s-tips").checked = e.target.checked; savePrefs(); };
  put("profile", card("You")); put("integ", $("notioncard")); put("data", card("Privacy"));
  mk("data", `<h3>Your data</h3><div class="tiny muted">Your trades, journal and settings are saved to your account. Export a copy any time.</div><div class="row2"><button class="small" id="s2-csv">Export trades (CSV)</button></div>`);
  mk("admin", `<h3>Admin</h3><div class="tiny muted">Invites, features, data on file, name effects.</div><button class="small primary" id="s2-adm">Open Admin</button>`);
  [...v.querySelectorAll(".setc")].forEach((c) => { if (!main.contains(c)) put("general", c); });   // anything not mapped stays reachable
  v.querySelectorAll(".setg").forEach((s) => s.remove()); nav.querySelectorAll("a[data-sg]").forEach((a) => a.remove());
  const go = (k) => { side.querySelectorAll("[data-s2]").forEach((b) => b.classList.toggle("on", b.dataset.s2 === k)); main.querySelectorAll(".s2sec").forEach((s) => s.classList.toggle("hidden", s.dataset.s2 !== k)); prefs.s2cat = k; };
  side.onclick = (e) => { const b = e.target.closest("[data-s2]"); if (b) { $("s2-q").value = ""; main.querySelectorAll(".setc").forEach((c) => c.classList.remove("s2hide")); go(b.dataset.s2); } };
  $("s2-q").oninput = (e) => { const q = e.target.value.trim().toLowerCase(); if (!q) return go(prefs.s2cat || "general");
    main.querySelectorAll(".s2sec").forEach((s) => s.classList.remove("hidden")); main.querySelectorAll(".setc").forEach((c) => c.classList.toggle("s2hide", !c.textContent.toLowerCase().includes(q)));
    main.querySelectorAll(".s2sec").forEach((s) => s.classList.toggle("hidden", !s.querySelector(".setc:not(.s2hide)"))); };
  $("s2-follow").onchange = (e) => { prefs.follow = e.target.checked; savePrefs(); }; $("s2-ghost").onchange = (e) => { prefs.ghosts = e.target.checked; savePrefs(); panes.forEach((p) => { p._mkk = null; p._gk = null; csMarks(p); }); }; $("s2-reese").onchange = (e) => { prefs.reesePop = e.target.checked; savePrefs(); };
  $("s2-csv").onclick = async () => { if (!jT.length) jT = await db.trades(""); exportCsv(); }; $("s2-adm").onclick = () => view("admin");
  side.querySelector(".s2adm").classList.toggle("hidden", !isAdmin); main.querySelector('[data-s2="admin"]').classList.toggle("s2noadm", !isAdmin);
  go(prefs.s2cat && (prefs.s2cat !== "admin" || isAdmin) ? prefs.s2cat : "general"); }
{ const _v = view; view = function (v) { _v(v); if (v === "settings") { settings2(); const a = document.querySelector(".s2side .s2adm"); if (a) a.classList.toggle("hidden", !isAdmin); } }; }

/* KING_SETUP (King, Nov 14): after the intro, an 8-step setup window. Sound is on by default (toggle in Settings → Sounds & haptics).
   Steps: chart colors, tool colors, favorites bar, chart layout, trade pair, account/session defaults, theme (incl. pixel), connect Notion / Spotify. */
THEMES.pixel = ["Pixel arcade", { "--bg": "#0d0221", "--panel": "#170a33", "--acc": "#ff2a6d", "--acc2": "#05d9e8", "--txt": "#f2f2f2", "--mut": "#9a8fbf", "--line": "rgba(5,217,232,.18)" }];
THEMES.pixelgb = ["Pixel GB", { "--bg": "#0f1a0f", "--panel": "#18281a", "--acc": "#9bbc0f", "--acc2": "#8bac0f", "--txt": "#e0f8d0", "--mut": "#88a878", "--line": "rgba(155,188,15,.18)" }];
// KING_PIXTHEMES (fix 8, King picked all 4): original pixel looks. Fonts: Pixelify Sans + VT323 (both OFL, loaded only when a pixel theme is on).
THEMES.pixelblock = ["Blocky", { "--bg": "#17140f", "--panel": "#262017", "--acc": "#7ccf43", "--acc2": "#b07a3c", "--txt": "#f1ead8", "--mut": "#a89a80", "--line": "rgba(124,207,67,.20)" }];
THEMES.pixelgrid = ["Pixel grid", { "--bg": "#02060b", "--panel": "#06101b", "--acc": "#4df3ff", "--acc2": "#ff9a3c", "--txt": "#e6fbff", "--mut": "#6f93a6", "--line": "rgba(77,243,255,.22)" }];
THEMES.pixel8 = ["8-bit console", { "--bg": "#000000", "--panel": "#161616", "--acc": "#e83a5f", "--acc2": "#3cbcfc", "--txt": "#fcfcfc", "--mut": "#a6a6a6", "--line": "rgba(252,252,252,.16)" }];
THEMES.pixelterm = ["Terminal", { "--bg": "#000800", "--panel": "#001300", "--acc": "#39ff6a", "--acc2": "#1fae45", "--txt": "#b9ffc8", "--mut": "#5aa76c", "--line": "rgba(57,255,106,.20)" }];
function pixFonts() { if (document.getElementById("pixfonts")) return; const l = document.createElement("link"); l.id = "pixfonts"; l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Pixelify+Sans:wght@400;600&family=VT323&display=swap"; document.head.appendChild(l); }
{ const _a = applyTheme; applyTheme = function (k) { _a(k); const px = /^pixel/.test(prefs.theme || ""); document.body.classList.toggle("pix", px); document.body.dataset.pxt = px ? prefs.theme : ""; if (px) pixFonts(); }; }
const SETUP_STEPS = ["Chart colors", "Tool colors", "Favorites bar", "Chart layout", "Trade pair", "Account & session", "Theme", "Your indicators", "Chat style", "Language", "Connect"];   // KING_SETUP2 (King, Nov 24): setup covers the new indicators, chat styles and Swedish
function setupWizard(force) { if (document.getElementById("setupw")) return; if (!force && (prefs.setupDone || DEMO)) return;
  const el = document.createElement("div"); el.id = "setupw"; el.className = "dlgwrap"; document.body.appendChild(el); let i = 1;   /* KING_SETUPNOCHART (King, Nov 28): the chart theme / candle colors step is gone; your theme dresses the chart */
  const CC = [["#2bd4a0", "#ff4d5e", "Kairos"], ["#26a69a", "#ef5350", "TradingView"], ["#ffffff", "#5b5b66", "Mono"], ["#00e5ff", "#ff2a6d", "Neon"], ["#9bbc0f", "#306230", "Pixel"]];
  const TC = ["#2962ff", "#c08bff", "#ffc65c", "#2bd4a0", "#ff6b7a", "#ffffff", "#05d9e8"];
  const favAll = [...document.querySelectorAll("#tools [data-tool]")].map((b) => [b.dataset.tool, b.title || b.dataset.tool]).filter((x, k, a) => x[0] !== "cursor" && a.findIndex((y) => y[0] === x[0]) === k).slice(0, 16);
  const body = () => { const s = SETUP_STEPS[i]; let h = "";
    if (i === 0) h = `<p class="small muted">Pick your candles. You can fine-tune them later in chart settings.</p><div class="sw-grid">${CC.map(([u, d, n]) => `<button class="sw-opt ${prefs.up === u && prefs.dn === d ? "on" : ""}" data-cc="${u}|${d}"><span class="sw-c"><i style="background:${u}"></i><i style="background:${d}"></i><i style="background:${u}"></i></span>${n}</button>`).join("")}</div>
      <div class="row"><label>Up <input type="color" id="sw-up" value="${prefs.up || "#2bd4a0"}"></label><label>Down <input type="color" id="sw-dn" value="${prefs.dn || "#ff4d5e"}"></label></div>`;
    if (i === 1) h = `<p class="small muted">The default color for new drawings (lines, boxes, fibs).</p><div class="sw-grid">${TC.map((c) => `<button class="sw-dot ${prefs.toolCol === c ? "on" : ""}" data-tc="${c}" style="--c:${c};background:${c}" aria-label="Tool color ${c}"></button>`).join("")}</div>`;
    if (i === 2) h = `<p class="small muted">Tap the tools you use most. They sit on the floating favorites bar.</p><div class="sw-chips">${favAll.map(([t, n]) => `<button class="sw-chip ${(prefs.favs || []).includes(t) ? "on" : ""}" data-fv="${t}">${esc(n)}</button>`).join("")}</div>
      <label class="ck"><input type="checkbox" id="sw-favshow" ${prefs.favShow !== false ? "checked" : ""}> Show the favorites bar</label>`;
    if (i === 3) h = `<p class="small muted">How many charts, and how they're arranged. 45 layouts live in the layout menu.</p><div class="sw-grid">${[["g1x1", "1 chart"], ["g2x1", "2 side by side"], ["g1x2", "2 stacked"], ["L3", "1 big + 2"], ["g2x2", "4 grid"], ["g3x2", "6 grid"]].map(([k, n]) => `<button class="sw-opt ${prefs.layout === k ? "on" : ""}" data-ly="${k}">${layIcon(k)}<span>${n}</span></button>`).join("")}</div>`;
    if (i === 4) h = `<p class="small muted">Your main pair. The second chart shows the other one (great for SMT).</p><div class="sw-grid">${[["NQ", "ES"], ["MNQ", "MES"], ["ES", "NQ"], ["MES", "MNQ"]].map(([a, b]) => `<button class="sw-opt ${(prefs.syms || [])[0] === a ? "on" : ""}" data-pr="${a}|${b}"><b>${a}</b> + ${b}</button>`).join("")}</div>`;
    if (i === 5) h = `<p class="small muted">What a New session starts with.</p><div class="sw-grid">${[["lf25", "LucidFlex 25K"], ["lf50", "LucidFlex 50K"]].map(([k, n]) => `<button class="sw-opt ${(prefs.lastSess || {}).pre === k ? "on" : ""}" data-ac="${k}">${n}</button>`).join("")}</div>
      <label>Contracts per click<input id="sw-lots" type="number" min="1" value="${prefs.lots || 1}"></label>`;
    if (i === 6) h = `<p class="small muted">The same looks as Settings → Appearance. Pick one now, change it any time.</p><div class="at-host"></div>`;   // KING_SETUPTHEMES (King, Nov 28): setup shows the new themes, none of the old ones
    if (i === 7) { const I = prefs.ind || (prefs.ind = {}), on = (k) => (k === "opens" ? prefs.opens : k === "smt" ? smtOn() : k === "econ" ? I.econ !== false : !!I[k]);
      h = `<p class="small muted">Turn on what you look at. Every one has a gear for its own settings in the Indicators menu.</p><div class="sw-chips">${[["opens", "Key opens"], ["pd", "Previous day high / low"], ["sess", "Session highs / lows"], ["eq", "Equal highs / lows"], ["fvg", "Fair value gaps"], ["ob", "Order blocks"], ["smt", "SMT divergence"], ["econ", "News events"], ["manip", "Manipulation"], ["amd", "AMD"], ["orng", "Opening range"]].map(([k, n]) => `<button class="sw-chip ${on(k) ? "on" : ""}" data-in="${k}">${n}</button>`).join("")}</div>`; }
    if (i === 8) h = `<p class="small muted">How the group chat looks. Change it any time with the palette button on the chat.</p><div class="sw-chips">${[["imessage", "iMessage"], ["whatsapp", "WhatsApp"], ["telegram", "Telegram"], ["discord", "Discord"], ["slack", "Slack"], ["snapchat", "Snapchat"], ["instagram", "Instagram"], ["messenger", "Messenger"], ["tiktok", "TikTok"], ["signal", "Signal"], ["x", "X"], ["kairos", "KAIROS"]].map(([k, n]) => `<button class="sw-chip ${((prefs.chatLook || {}).p || "imessage") === k ? "on" : ""}" data-cl="${k}">${n}</button>`).join("")}</div>`;
    if (i === 9) h = `<p class="small muted">The language for the whole site.</p><div class="sw-grid">${[["en", "English"], ["sv", "Svenska"]].map(([k, n]) => `<button class="sw-opt ${(prefs.lang || "en") === k ? "on" : ""}" data-lg="${k}">${n}</button>`).join("")}</div>`;
    if (i === 10) h = `<p class="small muted">Optional. You can do this later in Settings → Integrations.</p><div class="sw-grid"><button class="sw-opt" id="sw-notion">📓 Connect Notion<br><span class="tiny muted">your trades go to your journal</span></button><button class="sw-opt" id="sw-spot">🎵 Connect Spotify<br><span class="tiny muted">now playing on your profile</span></button></div>`;
    el.innerHTML = `<div class="glass dlg pop swbox"><div class="sw-top"><span class="tiny muted">Setup · ${i} of ${SETUP_STEPS.length - 1}</span><div class="sw-dots">${SETUP_STEPS.slice(1).map((_, k) => `<i class="${k + 1 === i ? "on" : k + 1 < i ? "done" : ""}"></i>`).join("")}</div></div>
      <h3>${s}</h3>${h}<div class="row sw-btns"><button id="sw-skip" class="ghost">Skip setup</button><span style="flex:1"></span>${i > 1 ? '<button id="sw-back">Back</button>' : ""}<button id="sw-next" class="primary">${i === SETUP_STEPS.length - 1 ? "Done" : "Next"}</button></div></div>`;
    wire(); };
  const close = () => { prefs.setupDone = APP_VERSION; savePrefs(); el.remove(); if (!kRel1() && prefs.toured !== APP_VERSION && !kFlowForce && prefs.tourDone !== "1.0") setTimeout(() => { view("trade"); tour(); }, 500); else toast("You're set. Change any of this in Settings."); };   // KING_FLOW: intro → setup → tour → get the app
  const wire = () => {
    $("sw-next").onclick = () => { if (i === 5 && $("sw-lots")) { prefs.lots = Math.max(1, +$("sw-lots").value || 1); } if (i === SETUP_STEPS.length - 1) return close(); i++; savePrefs(); body(); };
    if ($("sw-back")) $("sw-back").onclick = () => { i--; body(); }; $("sw-skip").onclick = close;
    const follow = () => { prefs.cs = { ...(prefs.cs || {}), bu: null, bd: null, wu: null, wd: null }; };   // KING_SETUPCOL: outlines + wicks default to the body colors
    el.querySelectorAll("[data-cc]").forEach((b) => (b.onclick = () => { const [u, d] = b.dataset.cc.split("|"); prefs.up = u; prefs.dn = d; follow(); try { csApplyAll(); } catch (e) {} body(); }));
    if ($("sw-up")) { $("sw-up").oninput = (e) => { prefs.up = e.target.value; follow(); try { csApplyAll(); } catch (x) {} }; $("sw-dn").oninput = (e) => { prefs.dn = e.target.value; follow(); try { csApplyAll(); } catch (x) {} }; }
    el.querySelectorAll("[data-tc]").forEach((b) => (b.onclick = () => { prefs.toolCol = b.dataset.tc; body(); }));
    el.querySelectorAll("[data-fv]").forEach((b) => (b.onclick = () => { const t = b.dataset.fv, f = prefs.favs = prefs.favs || []; const k = f.indexOf(t); if (k >= 0) f.splice(k, 1); else f.push(t); try { favUI && favUI(); } catch (e) {} body(); }));
    if ($("sw-favshow")) $("sw-favshow").onchange = (e) => { prefs.favShow = e.target.checked; try { favUI && favUI(); } catch (x) {} };
    el.querySelectorAll("[data-ly]").forEach((b) => (b.onclick = () => { try { setLayout(b.dataset.ly); } catch (e) {} body(); }));
    el.querySelectorAll("[data-pr]").forEach((b) => (b.onclick = async () => { const [a, c] = b.dataset.pr.split("|"); prefs.syms = [a, c, a, c, a, c, a, c]; try { await setPaneSym(0, a); if (panes[1]) await setPaneSym(1, c); } catch (e) {} body(); }));
    el.querySelectorAll("[data-ac]").forEach((b) => (b.onclick = () => { const P = SESS_PRESETS[b.dataset.ac]; prefs.lastSess = { bal: P[1], mdd: P[2].mdd, dll: P[2].dll, mxw: P[2].mxw, ptg: P[2].ptg, pre: b.dataset.ac }; body(); }));
    el.querySelectorAll("[data-th2]").forEach((b) => (b.onclick = () => { applyTheme(b.dataset.th2); savePrefs(); body(); }));
    if (el.querySelector(".at-host")) try { appThemeUI(); } catch (e) {}
    el.querySelectorAll("[data-in]").forEach((b) => (b.onclick = () => { const k = b.dataset.in, I = prefs.ind || (prefs.ind = {}); if (k === "opens") prefs.opens = !prefs.opens; else if (k === "smt") { const S = smtCfg(), w = smtOn(); Object.keys(S).forEach((x) => (S[x] = false)); if (!w) S["5m"] = true; } else if (k === "econ") I.econ = I.econ === false; else { I[k] = !I[k]; if ((k === "fvg" || k === "ob") && I[k] && !(I.fvgTfs || []).length) I.fvgTfs = ["5m", "15m"]; } savePrefs(); try { repaintAll(); } catch (e) {} body(); }));
    el.querySelectorAll("[data-cl]").forEach((b) => (b.onclick = () => { prefs.chatLook = { p: b.dataset.cl }; savePrefs(); try { applyChatLook(); } catch (e) {} body(); }));
    el.querySelectorAll("[data-lg]").forEach((b) => (b.onclick = () => { prefs.lang = b.dataset.lg; savePrefs(); try { kLang.apply(); } catch (e) {} body(); }));
    if ($("sw-notion")) $("sw-notion").onclick = () => { close(); view("settings"); try { document.querySelector('.s2side [data-s2="integ"]').click(); } catch (e) {} };
    if ($("sw-spot")) $("sw-spot").onclick = () => { prefs.setupDone = APP_VERSION; savePrefs(); try { spConnect(); } catch (e) { toast(e.message); } };
  };
  body(); }
function trySetup() { if (DEMO || !kFlowDue("setup")) return; if (!user || window.kFlowBusy || document.querySelector("#welcome, #psetup, #krel, #kflowtour, #kprank, #auth:not(.hidden)")) return setTimeout(trySetup, 1500); setupWizard(true); }   // KING_FLOW2: after car + tour   // KING_SETUPAFTERAUTH (Nov 24): never over the sign-in card
setTimeout(trySetup, 4000);

/* KING_PROFILE2 (King, Nov 14): profile = avatar frame (unlocks by level), animated banner, title, badges, name effect (12, unlocks by level),
   stats showcase card, Spotify now playing. Friends see it (profiles table). Admin can give anyone any effect. */
const FX12 = [["neon", "Neon pulse", 1], ["ice", "Ice", 2], ["fire", "Fire", 3], ["gold", "Gold shimmer", 4], ["chrome", "Chrome", 5], ["rainbow", "Rainbow wave", 6], ["sunset", "Sunset", 7], ["glitch", "Glitch", 8], ["aurora", "Aurora", 9], ["tron", "Tron light trail", 10], ["candy", "Candy stripe", 11], ["lightning", "Lightning", 12], ["ember", "Ember", 13], ["matrix", "Matrix rain", 14], ["pixel", "Pixel", 15], ["ocean", "Ocean", 16], ["holo", "Holographic", 17], ["sparkle", "Sparkle", 18], ["outline", "Outline glow", 19], ["galaxy", "Galaxy", 20]];   // KING_SIGFX: 8 new effects
for (const [k] of FX12) NAME_FX.push(["~" + k, k, ""]);   // "~" keys never match a real name, so these are pick-only
const FRAMES = [["none", "None", 1], ["bronze", "Bronze", 2], ["silver", "Silver", 5], ["gold", "Gold", 10], ["neon", "Neon", 15], ["holo", "Holo", 20]];
const BANNERS = [["aurora", "Aurora"], ["grid", "Synth grid"], ["ember", "Ember"], ["galaxy", "Galaxy"], ["waves", "Waves"], ["mono", "Mono"]];
const myLevel = () => Math.floor(Math.sqrt((prefs.xp || 0) / 50)) + 1;
async function myBadges() { let tr = []; try { tr = await db.allTrades(); } catch (e) {} const B = [];
  const wins = tr.filter(isW).length, days = {}; for (const t of tr) { const d = sessDay(t.t_exit || t.t_entry); days[d] = (days[d] || 0) + (+t.pnl || 0); } const greenDays = Object.values(days).filter((v) => v > 0).length;
  if (tr.length) B.push(["first", "🎯", "First trade"]); if (tr.length >= 100) B.push(["c100", "💯", "100 trades"]); if (wins >= 25) B.push(["w25", "🏹", "25 wins"]); if (greenDays >= 5) B.push(["g5", "🟩", "5 green days"]);
  if ((accts || []).some((a) => a.kind === "funded")) B.push(["funded", "🏦", "Funded"]); if ((accts || []).some((a) => { try { return payoutsOf(a, acctState(a, tr)).n; } catch (e) { return 0; } })) B.push(["payout", "💸", "Payout"]);
  if ((prefs.winDays || 0) >= 1) B.push(["maxwin", "🏆", "Max win day"]); if ((reese || []).length && (prefs.seenSess || []).length >= 10) B.push(["reese", "📚", "Reese student"]);
  const net = tr.reduce((s, t) => s + (+t.pnl || 0), 0), wr = tr.length ? Math.round((100 * wins) / tr.length) : 0; return { B, stats: { trades: tr.length, wr, net, greenDays } }; }
const TITLES = (lv, B) => [["", "No title"], ["Rookie", "Rookie"], ...(lv >= 3 ? [["Scalper", "Scalper"]] : []), ...(lv >= 6 ? [["Sniper", "Sniper"]] : []), ...(lv >= 10 ? [["Veteran", "Veteran"]] : []),
  ...(B.some((b) => b[0] === "funded") ? [["Funded trader", "Funded trader"]] : []), ...(B.some((b) => b[0] === "payout") ? [["Paid", "Paid"]] : []), ...(B.some((b) => b[0] === "reese") ? [["Reese student", "Reese student"]] : [])];
function profCardHtml(P, extra) { const nm = P.name || "trader", st = (P.showcase || {}), np = P.now_playing;
  return `<div class="pcard"><div class="pban ban-${esc(P.banner || "aurora")}"></div><div class="pbody"><div class="pav fr-${esc(P.frame || "none")}">${esc((nm[0] || "?").toUpperCase())}</div>
    <div class="pnm">${nmFx(nm, P.user_id)} <span class="plv">Lv ${P.level || 1}</span></div>${P.title ? `<div class="ptitle">${esc(P.title)}</div>` : ""}${P.username ? `<div class="tiny muted">@${esc(P.username)}</div>` : ""}
    <div class="pbadges">${(P.badges || []).map((b) => { const x = (extra && extra.find((y) => y[0] === b)) || [b, "🏅", b]; return `<span title="${esc(x[2])}">${x[1]}</span>`; }).join("")}</div>
    <div class="pstats"><div><b>${st.trades ?? "—"}</b><span>trades</span></div><div><b>${st.wr != null ? st.wr + "%" : "—"}</b><span>win rate</span></div><div><b>${st.greenDays ?? "—"}</b><span>green days</span></div></div>
    ${np && np.name ? `<div class="pnp">🎵 <b>${esc(np.name)}</b> <span class="muted">${esc(np.artist || "")}</span></div>` : ""}</div></div>`; }
async function profileEditor() { if (!me) me = { user_id: "demo", name: "You" }; const lv = myLevel(), { B, stats } = await myBadges();
  const draft = { ...me, level: lv, badges: B.map((b) => b[0]), showcase: stats };
  try { if (jget("kz-sp")) { const r = await spApi("/me/player/currently-playing").catch(() => null); if (r && r.item) draft.now_playing = { name: r.item.name, artist: (r.item.artists || []).map((a) => a.name).join(", ") }; } } catch (e) {}
  const opt = (arr, cur, key) => arr.map(([k, n, need]) => { const lock = need && lv < need; return `<button class="pe-o ${cur === k ? "on" : ""} ${lock ? "lock" : ""}" data-${key}="${k}" ${lock ? `disabled title="Unlocks at level ${need}"` : ""}>${esc(n)}${lock ? ` · Lv ${need}` : ""}</button>`; }).join("");
  const draw = () => { $("pe-prev").innerHTML = profCardHtml(draft, B); };
  wideDlg(`<h3>Your profile</h3><div class="pe"><div id="pe-prev"></div><div class="pe-opts">
    <h4>Name effect</h4><div class="pe-row">${opt([["", "Auto", 0], ...FX12], draft.name_fx || "", "nf")}</div>
    <h4>Avatar frame</h4><div class="pe-row">${opt(FRAMES, draft.frame || "none", "fr")}</div>
    <h4>Banner</h4><div class="pe-row">${opt(BANNERS, draft.banner || "aurora", "bn")}</div>
    <h4>Title</h4><div class="pe-row">${opt(TITLES(lv, B), draft.title || "", "tt")}</div>
    <p class="tiny muted">Level ${lv}. Badges come from what you do (first trade, 5 green days, funded, payout…). Spotify shows what's playing when it's connected.</p></div></div>`,
    [{ t: "Cancel" }, { t: "Save", primary: true, f: async () => { const row = { name_fx: draft.name_fx || null, frame: draft.frame || null, banner: draft.banner || null, title: draft.title || null, badges: draft.badges, showcase: draft.showcase, now_playing: draft.now_playing || null, level: lv };
      Object.assign(me, row); if (profs[me.user_id]) Object.assign(profs[me.user_id], row); if (!DEMO) { const { error } = await sb.from("profiles").update(row).eq("user_id", me.user_id); if (error) return toast("Couldn't save: " + error.message); } toast("Profile saved"); } }]);
  const box = $("dlgbox"); box.onclick = (e) => { const b = e.target.closest(".pe-o"); if (!b || b.disabled) return; const [k, v] = Object.entries(b.dataset)[0]; const map = { nf: "name_fx", fr: "frame", bn: "banner", tt: "title" };
    draft[map[k]] = v; b.parentElement.querySelectorAll(".pe-o").forEach((x) => x.classList.toggle("on", x === b)); if (k === "nf") { profs[draft.user_id] = { ...(profs[draft.user_id] || {}), name_fx: v || null }; } draw(); };
  draw(); }
function profileView(uid) { const P = profs[uid]; if (!P) return; wideDlg(profCardHtml(P), [{ t: "Close" }]); }
$("avatar") && ($("avatar").onclick = () => profileEditor());
document.addEventListener("click", (e) => { const n = e.target.closest("[data-uid].who, .who[data-uid]"); if (n && profs[n.dataset.uid]) profileView(n.dataset.uid); });

/* KING_ADMIN2 (King, Nov 14): feature toggles explain themselves, data on file is a live table (refreshes while Admin is open), all 12 name effects. */
const FEAT_DESC = { dom: "The price ladder (depth of market) next to the chart for clicking orders in.", drawings: "Lines, boxes, fibs, positions and the rest of the drawing toolbar.",
  journal: "Journal calendar, trade detail and the Stats page.", model_overlay: "Shows the AI model's trades on the chart next to yours.", multichart: "More than one chart at once (all 45 layouts).",
  notion: "Send trades to Notion and pull real trades in.", prop_rules: "Account rules: max drawdown, daily loss limit, profit targets, eval → funded.", replay: "Bar replay: play, step, skip, date picker.",
  sec15: "15-second and 30-second timeframes.", trading: "Order panel, scalp pad and placing trades." };
let adLiveT = null;
async function adDataLive() { const el = $("ad-data"); if (!el || DEMO) return; const { data: bf, error } = await sb.from("bar_files").select("symbol,tf,day").order("day"); if (error) { el.textContent = error.message; return; }
  const g = {}; (bf || []).forEach((r) => (g[r.symbol + "|" + r.tf] = g[r.symbol + "|" + r.tf] || []).push(r.day)); const now = new Date().toISOString().slice(0, 7);
  el.innerHTML = `<div class="ad-live"><i></i> Live · updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}</div><table class="bt"><tr><th>Symbol</th><th>TF</th><th>Files</th><th>From</th><th>To</th><th>Missing months</th><th></th></tr>${Object.entries(g).sort().map(([k, d]) => { const [s, tf] = k.split("|"), ms = new Set(d.map((x) => x.slice(0, 7))), a = d[0].slice(0, 7), z = d[d.length - 1].slice(0, 7); let miss = 0;
    for (let m = a; m <= z; m = addM(m, 1)) if (!ms.has(m)) miss++; const fresh = z >= addM(now, -1); return `<tr><td>${esc(s)}</td><td>${esc(tf)}</td><td>${d.length}</td><td>${a}</td><td>${z}</td><td class="${miss ? "pos-dn" : ""}">${miss || "none"}</td><td>${fresh ? '<span class="pos-up">current</span>' : '<span class="pos-dn">behind</span>'}</td></tr>`; }).join("")}</table>`; }
{ const _la = loadAdmin; loadAdmin = async function () { await _la(); try { const box = $("ad-feat"); box.querySelectorAll("label.ck").forEach((l) => { const k = l.querySelector("[data-feat]").dataset.feat; if (FEAT_DESC[k] && !l.querySelector(".fdesc")) l.insertAdjacentHTML("beforeend", `<span class="fdesc">${FEAT_DESC[k]}</span>`); }); } catch (e) {}
  await adDataLive(); clearInterval(adLiveT); adLiveT = setInterval(() => { if ($("app").dataset.v === "admin") adDataLive(); else clearInterval(adLiveT); }, 30000); }; }
{ const _af = adFx; adFx = async function () { await _af(); const box = $("ad-fx"); if (!box) return; box.querySelectorAll("select[data-fx] option").forEach((o) => { const f = FX12.find((x) => x[0] === o.value); if (f) o.textContent = "✨ " + f[1]; }); }; }

/* KING_RISK2 (King, Nov 14): size by contracts, risk $ or risk % (qty comes from the stop distance). SL/TP set in the order panel
   after entry now apply to the open position (and the toggles add/remove them). */
function oSize() { const by = $("o-sizeby") ? $("o-sizeby").value : "ct"; prefs.sizeBy = by; if (by === "ct") return; const sl = +$("o-sl").value || 0, v = +$("o-riskv").value || 0; if (!sl || !v) return;
  const usd = by === "pct" ? (balance() * v) / 100 : v, q = Math.max(1, Math.floor(usd / (sl * inst.pt))); $("o-qty").value = q; try { riskUI(); } catch (e) {} }
function oSizeUI() { const by = $("o-sizeby").value; $("o-riskrow").classList.toggle("hidden", by === "ct"); $("o-risklbl").textContent = by === "pct" ? "Risk (% of balance)" : "Risk ($)";
  if (by === "pct" && +$("o-riskv").value > 10) $("o-riskv").value = prefs.riskp || 1; if (by === "usd" && +$("o-riskv").value < 10) $("o-riskv").value = 200; oSize(); }
if ($("o-sizeby")) { $("o-sizeby").value = prefs.sizeBy || "ct"; $("o-sizeby").onchange = () => { oSizeUI(); savePrefs(); }; ["o-riskv", "o-sl"].forEach((id) => $(id).addEventListener("input", oSize)); oSizeUI(); }
function oLiveBr() { if (!pos.qty) return; const sd = Math.sign(pos.qty), slOn = $("o-slon").checked, tpOn = $("o-tpon").checked, sl = +$("o-sl").value || 0, tp = +$("o-tp").value || 0;
  pos.sl = slOn && sl ? rnd(pos.avg - sd * sl) : null; pos.tp = tpOn && tp ? rnd(pos.avg + sd * tp) : null; pos.risk = pos.sl != null ? Math.abs(pos.avg - pos.sl) : pos.risk; drawOrders(); refresh(); }
["o-sl", "o-tp"].forEach((id) => $(id).addEventListener("change", oLiveBr)); ["o-slon", "o-tpon"].forEach((id) => $(id).addEventListener("change", oLiveBr));

/* KING_FLOW (King, Nov 14): 1.0 order = intro (click through) → setup → tour → "get the app" prompt (encouraged, once per version). */
function dlPrompt(force) { if (!force && (prefs.dlAsked === APP_VERSION || DEMO)) return; if (window.matchMedia("(display-mode: standalone)").matches || /Electron/.test(navigator.userAgent)) return;
  prefs.dlAsked = APP_VERSION; savePrefs();
  wideDlg(`<div class="dlp"><h3>Get KAIROS as an app</h3><p>It's faster, opens full screen, and keeps you signed in. Windows, iPhone and Android.</p><ul class="small"><li>Opens in its own window, no browser tabs</li><li>Loads quicker, data stays cached</li><li>Notifications for your sessions</li></ul></div>`,
    [{ t: "Maybe later" }, { t: "⬇ Get the app", primary: true, f: () => { try { getApp(); } catch (e) { toast(e.message); } } }]); }

/* KING_SCALPPOP (King, Nov 14): the Scalp page in the order panel pops the Scalp Pad out and closes the panel.
   The pad's dock button is an arrow; docking hides the pad and opens the order panel on the Order page. */
{ const sm = document.querySelector('.mode[data-mode="scalp"]'); if (sm) sm.addEventListener("click", (e) => { if (!prefs.side) return; e.stopImmediatePropagation(); e.preventDefault();
    prefs.pad.show = true; prefs.side = false; savePrefs(); padUI(); sideUI(); try { FX.pop($("pad")); } catch (x) {} }, true);
  const dx = $("padx"); if (dx) { dx.title = "Dock into the order panel"; dx.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h12M12 6l6 6-6 6"/><path d="M20 5v14"/></svg>';
    dx.onclick = () => { prefs.pad.show = false; prefs.side = true; savePrefs(); padUI(); sideUI(); const om = document.querySelector('.mode[data-mode="order"]'); if (om) om.click(); }; } }

/* KING_A11Y: every form control and icon-only button gets an accessible name (screen readers + Vercel audit) */
function a11yNames(root = document) { root.querySelectorAll("input:not([type=hidden]),select,textarea,button").forEach((el) => {
  if (el.getAttribute("aria-label") || (el.labels && el.labels.length && el.labels[0].textContent.trim())) return;
  if (el.tagName === "BUTTON" && el.textContent.trim()) return;
  const n = el.title || el.placeholder || (el.closest("label") && el.closest("label").textContent.trim()) || el.dataset.tool || el.id.replace(/^[a-z]+-/, "").replace(/[-_]/g, " ");
  if (n) el.setAttribute("aria-label", n.slice(0, 80)); }); }
setTimeout(a11yNames, 1500); new MutationObserver(() => { clearTimeout(a11yNames.t); a11yNames.t = setTimeout(a11yNames, 400); }).observe(document.body, { childList: true, subtree: true });

/* KING_HEAT (night research #2, FX Replay drawdown analytics): how far trades go against you (MAE) and how much they offered (MFE), in R, over real bars */
async function heatFor(trs) { const out = [];
  for (const t of trs) { if (t.stop == null || !t.t_entry || !t.t_exit) continue; const risk = Math.abs(+t.entry - +t.stop); if (!risk) continue;
    const ds = (INST[t.symbol] || INST.NQ).data, ms = [...new Set([t.t_entry, t.t_exit].map((x) => new Date(x * 1000).toISOString().slice(0, 7)))];
    const bars = (await Promise.all(ms.map((m) => loadMonth(ds, "1m", m)))).flat(); let up = 0, dn = 0, any = false;
    for (const b of bars) { if (b.t < t.t_entry - 59 || b.t > t.t_exit) continue; any = true; const fav = t.dir > 0 ? b.h - t.entry : t.entry - b.l, adv = t.dir > 0 ? t.entry - b.l : b.h - t.entry; up = Math.max(up, fav); dn = Math.max(dn, adv); }
    if (any) out.push({ t, mae: dn / risk, mfe: up / risk, won: isW(t) }); }
  return out; }
async function heatCard(tr) { let el = $("st-heat"); if (!el) { el = document.createElement("div"); el.id = "st-heat"; el.className = "card heatc"; const eq = $("st-eq"); if (!eq) return; eq.insertAdjacentElement("afterend", el); }
  el.innerHTML = `<h4>Heat: how far trades go against you <i class="qm" data-help="MAE = the most a trade went against you before it closed. MFE = the most it went in your favour. Both in R (1R = your stop distance), from the real 1-minute bars.">?</i></h4><div class="muted small">Measuring…</div>`;
  const H = await heatFor(tr.slice(-300)); if (!H.length) { el.innerHTML = el.innerHTML.replace("Measuring…", "Needs trades with a stop loss."); return; }
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0), W = H.filter((h) => h.won), L = H.filter((h) => !h.won && isL(h.t));
  const wMae = avg(W.map((h) => h.mae)), wMax = W.length ? Math.max(...W.map((h) => h.mae)) : 0, p90 = W.length ? W.map((h) => h.mae).sort((a, b) => a - b)[Math.floor(W.length * 0.9) - (W.length > 9 ? 0 : 0)] || wMax : 0;
  const lMfe = avg(L.map((h) => h.mfe)), gaveBack = L.filter((h) => h.mfe >= 1).length, wMfe = avg(W.map((h) => h.mfe));
  const tip = W.length >= 8 && p90 < 0.8 ? `9 out of 10 of your winners never went past <b>−${p90.toFixed(2)}R</b>. A tighter stop around ${(p90 + 0.1).toFixed(1)}R would have kept most of them.` : L.length && gaveBack / L.length > 0.3 ? `<b>${Math.round((100 * gaveBack) / L.length)}%</b> of your losers were up 1R+ first. A move-to-breakeven rule at 1R would have saved them.` : W.length && wMfe > 2.5 ? `Your winners ran <b>${wMfe.toFixed(1)}R</b> on average. A bigger target could pay more.` : "Keep logging stops; the picture sharpens past 20 trades.";
  const bars = (arr, k, col) => { const b = [0, 0, 0, 0, 0, 0]; arr.forEach((h) => b[Math.min(5, Math.floor(h[k] / 0.5))]++); const mx = Math.max(1, ...b); return `<div class="hbars">${b.map((n, i) => `<div><i style="height:${Math.round((60 * n) / mx)}px;background:${col}"></i><span>${i * 0.5}${i === 5 ? "+" : ""}</span></div>`).join("")}</div>`; };
  el.innerHTML = `<h4>Heat: how far trades go against you <i class="qm" data-help="MAE = the most a trade went against you before it closed. MFE = the most it went in your favour. Both in R (1R = your stop distance), from the real 1-minute bars.">?</i></h4>
    <div class="heatk"><div><span>Winners: avg heat</span><b>−${wMae.toFixed(2)}R</b></div><div><span>Winners: worst heat</span><b>−${wMax.toFixed(2)}R</b></div><div><span>Losers: best they got</span><b>+${lMfe.toFixed(2)}R</b></div><div><span>Winners: best they got</span><b>+${wMfe.toFixed(2)}R</b></div></div>
    <div class="heatg"><div><div class="tiny muted">Winners' heat (R against)</div>${bars(W, "mae", ivCol("#2bd4a0"))}</div><div><div class="tiny muted">Losers' best (R in favour)</div>${bars(L, "mfe", ivCol("#ff6b7a"))}</div></div>
    <p class="small">💡 ${tip}</p><div class="tiny muted">${H.length} trades with a stop measured.</div>`; }
{ const _rs = renderStats; renderStats = async function () { await _rs(); try { let tr = (await db.allTrades()).slice(); const A = $("st-acct").value, S = $("st-sym").value; if (A === "none") tr = tr.filter((t) => !t.account_id); else if (A) tr = tr.filter((t) => t.account_id === A); if (S) tr = tr.filter((t) => t.symbol === S); await heatCard(tr); } catch (e) {} }; }

/* KING_RESUME (night research #5, TradingView session restore): reopening KAIROS lands on the exact candle you left, same symbol + layout */
function saveResume() { try { if (DEMO || blind || !nowT() || !B["1m"].bars.length) return; const s = fmt(loc(nowT())).replace(" ", "T"); if (prefs.lastStart === s) return; prefs.lastStart = s; prefs.lastSym = $("sym").value; openSave(true); savePrefs(); } catch (e) {} }
{ const _p = pause; pause = function () { _p(); saveResume(); }; }
addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveResume(); }); addEventListener("pagehide", saveResume); setInterval(saveResume, 60000);

/* KING_GHOSTS (King, Nov 14): your past trades on this same day (earlier backtest sessions + journaled trades) show as faint ghost arrows
   once the replay reaches them, so you can see what you did last time. Settings → Replay & playback → "Ghost trades". */
let ghostT = [], ghostLoaded = 0;
async function ghostLoad(force) { if (!force && Date.now() - ghostLoaded < 60000) return; ghostLoaded = Date.now(); try { ghostT = (await db.allTrades()).filter((t) => t.t_entry); } catch (e) { ghostT = []; } panes.forEach((p) => { p._mkk = null; try { csMarks(p); } catch (e) {} }); }
function ghostMarks(p, last, first) { if (prefs.ghosts === false || !ghostT.length) return []; const s = paneSym(p), mine = new Set((hist || []).map((t) => t.id).filter(Boolean)), out = [];
  for (const t of ghostT) { if (mine.has(t.id) || (sess && t.session_id === sess.id)) continue; if (symRoot(t.symbol) !== symRoot(s)) continue;
    const te = bucket(loc(t.t_entry), p.sec); if (te < first || te > last) continue; const won = +t.pnl > 0;
    out.push({ time: te, position: t.dir > 0 ? "belowBar" : "aboveBar", color: t.dir > 0 ? "rgba(61,139,255,.55)" : "rgba(255,77,94,.55)", shape: t.dir > 0 ? "arrowUp" : "arrowDown", text: `Ghost ${t.dir > 0 ? "B" : "S"} ${px2(t.entry)}` });
    if (t.t_exit) { const tx = bucket(loc(t.t_exit), p.sec); if (tx <= last) out.push({ time: tx, position: t.dir > 0 ? "aboveBar" : "belowBar", color: won ? UPC(.55) : DNC(.55), shape: "circle", text: `Ghost ${won ? "+" : ""}${money(+t.pnl)}` }); } }
  return out; }
{ const _cm = csMarks; csMarks = function (p) { const n0 = ghostMarks.n; _cm(p); try { const last = p.candles.length ? p.candles[p.candles.length - 1].time : -1, first = p.candles.length ? p.candles[0].time : Infinity, g = ghostMarks(p, last, first);
    if (!g.length && !p._ghostN) return; const key = "g" + g.length + "|" + p._mkk + "|" + p.sec; if (p._gk === key) return; p._gk = key; p._ghostN = g.length;
    const base = (p.series.markers ? p.series.markers() : []).filter((m) => !String(m.text || "").startsWith("Ghost ")); p.series.setMarkers([...base, ...g].sort((a, b) => a.time - b.time)); } catch (e) {} }; }
{ const _lr = loadReplay, _f = { n: _lr.n, mid: _lr.mid, back: _lr.back, pick: _lr.pick, fromDate: _lr.fromDate }; loadReplay = async function (...a) { const r = await _lr.apply(this, a); ghostLoad(true).catch(() => {}); return r; }; Object.assign(loadReplay, _f); }
setTimeout(() => ghostLoad(true).catch(() => {}), 3000);

/* KING_SHOT2REPLAY (King, Nov 14, idea K): paste a chart screenshot (Discord, TradingView, X) and KAIROS reads the symbol, date and time from it
   (free OCR in your browser, nothing uploaded) and loads that moment. Ctrl/Cmd+V anywhere on the Trade page, or Date picker → "From screenshot". */
function shotParse(txt) { const T = " " + String(txt).replace(/[|]/g, " ").replace(/\s+/g, " ") + " ", M = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const sym = (T.match(/\b(MNQ|MES|NQ|ES)(?:[A-Z]\d{1,4}|1!)?(?![A-Za-z0-9])/i) || [])[1]; const dates = [], y4 = (y) => (y.length === 2 ? 2000 + +y : +y), add = (y, m, d, i) => { if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2015 && y <= 2035) dates.push({ s: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, i }); };
  for (const m of T.matchAll(/\b(20\d\d)[-./](\d{1,2})[-./](\d{1,2})\b/g)) add(+m[1], +m[2], +m[3], m.index);
  for (const m of T.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g)) add(y4(m[3]), +m[1], +m[2], m.index);
  for (const m of T.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+'?(\d{2,4})\b/gi)) add(y4(m[3]), M[m[1].toLowerCase()], +m[2], m.index);
  for (const m of T.matchAll(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+'?(\d{2,4})\b/gi)) add(y4(m[3]), M[m[2].toLowerCase()], +m[1], m.index);
  let date = null; if (dates.length) { const cnt = {}; dates.forEach((d) => (cnt[d.s] = (cnt[d.s] || 0) + 1)); date = dates.slice().sort((a, b) => cnt[b.s] - cnt[a.s] || b.s.localeCompare(a.s))[0]; }
  const times = [...T.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*(am|pm)?\b/gi)].map((m) => { let h = +m[1]; const ap = (m[3] || "").toLowerCase(); if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0; return { s: `${String(h).padStart(2, "0")}:${m[2]}`, i: m.index }; });
  let time = null; if (times.length) time = date ? times.slice().sort((a, b) => Math.abs(a.i - date.i) - Math.abs(b.i - date.i))[0] : times[0];
  return { sym: sym ? sym.toUpperCase() : null, date: date ? date.s : null, time: time ? time.s : null }; }
let tessP = null;
function tessLoad() { if (window.Tesseract) return Promise.resolve(); if (tessP) return tessP; tessP = new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"; s.onload = ok; s.onerror = () => { tessP = null; no(new Error("Couldn't load the reader")); }; document.head.appendChild(s); }); return tessP; }
async function shotToReplay(blob) { const url = URL.createObjectURL(blob);
  wideDlg(`<h3>Load this chart</h3><div class="s2r"><img src="${url}" alt="Pasted chart"><div><p class="small" id="s2r-st">Reading the screenshot…</p>
    <label>Symbol<select id="s2r-sym"><option>NQ</option><option>MNQ</option><option>ES</option><option>MES</option></select></label><label>Date<input id="s2r-d" type="date"></label><label>Time (New York)<input id="s2r-t" type="time" value="09:30"></label>
    <p class="tiny muted">Read on your computer, nothing is uploaded. Fix anything it got wrong.</p></div></div>`,
    [{ t: "Cancel" }, { t: "Replay this moment", primary: true, f: async () => { const d = $("s2r-d").value, t = $("s2r-t").value || "09:30"; if (!d) return toast("Pick the date");
      if (pos.qty || orders.length) return toast("Close positions and cancel orders first"); const [h, m] = t.split(":").map(Number), mm = h * 60 + m - 30, st = `${d}T${String(Math.floor(Math.max(0, mm) / 60)).padStart(2, "0")}:${String(Math.max(0, mm) % 60).padStart(2, "0")}`;
      $("sym").value = $("s2r-sym").value; $("start").value = st; view("trade"); await loadReplay(); toast(`Loaded ${$("s2r-sym").value} · ${longDate(d)} · 30 min before ${t}`); } }]);
  $("dlgbox").classList.add("jdbox");
  try { await tessLoad(); const r = await Tesseract.recognize(blob, "eng"); const P = shotParse(r.data.text); if (!$("s2r-st")) return;
    if (P.sym) $("s2r-sym").value = P.sym; if (P.date) $("s2r-d").value = P.date; if (P.time) $("s2r-t").value = P.time;
    $("s2r-st").innerHTML = P.date ? `Found <b>${P.sym || "symbol?"}</b> · <b>${longDate(P.date)}</b>${P.time ? " · <b>" + P.time + "</b>" : ""}. Check it and hit Replay.` : "Couldn't find a date in the picture. Type it in and hit Replay."; }
  catch (e) { if ($("s2r-st")) $("s2r-st").textContent = "Couldn't read it (" + e.message + "). Type the date in."; } }
document.addEventListener("paste", (e) => { if ($("app").dataset.v !== "trade" || e.target.closest("input,textarea,[contenteditable]") || !$("dlg").classList.contains("hidden")) return;
  const it = [...(e.clipboardData || {}).items || []].find((x) => x.type.startsWith("image/")); if (!it) return; e.preventDefault(); shotToReplay(it.getAsFile()); });

{ const _vw = view; view = function (v) { _vw(v); try { sessionStorage.setItem("kz-view", v); } catch (e) {} }; }   // KING_SAMESCREEN

/* KING_SPOTREQ (fix 13): Spotify is in dev mode, so King adds each friend by hand. Friends send their name + Spotify email here;
   a database trigger queues a Mac relay job that texts King the Spotify dashboard link. The card hides once Spotify connects. */
let spReqMine;
async function spReqGet() { if (spReqMine !== undefined) return spReqMine; if (DEMO) return (spReqMine = null);
  const { data } = await sb.from("spotify_requests").select("status,full_name,spotify_email").eq("user_id", user.id).maybeSingle(); return (spReqMine = data || null); }
async function spReqCard(open) { const el = $("spreq"); if (!el) return; const r = await spReqGet().catch(() => null);
  if (r && r.status === "pending") { el.innerHTML = `<div class="spreq sent"><b>Request sent ✓</b><span>King is adding <i>${esc(r.spotify_email)}</i>. Tap Connect Spotify again in a bit.</span></div>`; return; }
  if (r && r.status === "added") { el.innerHTML = ""; return; }
  el.innerHTML = `<div class="spreq${open ? " open" : ""}"><button class="linkb" id="spr-t">Not on the Spotify list yet? Ask King to add you</button>
    <div class="spr-f"><span class="tiny muted">KAIROS's Spotify is invite-only for now. Send the email you use for Spotify and King adds you.</span>
    <input id="spr-n" placeholder="Full name" autocomplete="name" maxlength="80"><input id="spr-e" type="email" placeholder="Spotify email" autocomplete="email" maxlength="120">
    <div class="row"><button class="primary small" id="spr-s">Send request</button><span class="tiny" id="spr-m"></span></div></div></div>`;
  if (me && me.name && !$("spr-n").value) $("spr-n").value = me.name;
  $("spr-t").onclick = () => el.querySelector(".spreq").classList.toggle("open");
  $("spr-s").onclick = async () => { const n = $("spr-n").value.trim(), em = $("spr-e").value.trim(), m = $("spr-m");
    if (n.length < 2) return (m.textContent = "Add your full name"); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return (m.textContent = "That email doesn't look right");
    $("spr-s").disabled = true; m.textContent = "Sending…";
    if (DEMO) { spReqMine = { status: "pending", full_name: n, spotify_email: em }; return spReqCard(); }
    const { error } = await sb.from("spotify_requests").upsert({ full_name: n, spotify_email: em, status: "pending" }, { onConflict: "user_id", ignoreDuplicates: true });
    if (error) { $("spr-s").disabled = false; return (m.textContent = error.message); } spReqMine = { status: "pending", full_name: n, spotify_email: em }; sfx("win"); spReqCard(); }; }
async function spReqDone() { try { const r = await spReqGet(); if (r && r.status === "pending" && !DEMO) { await sb.from("spotify_requests").update({ status: "added", added_at: new Date().toISOString() }).eq("user_id", user.id); spReqMine = { ...r, status: "added" }; } } catch (e) {} }

/* KING_SPWIN (fix 14): Spotify volume + resize the media window from every side and corner */
let spVolT;
function spVolUI() { const box = $("sp-now"); if (!box || !box.querySelector(".spc") || box.querySelector(".spvol")) return; const v = prefs.media.spVol ?? 70;
  const l = document.createElement("label"); l.className = "spvol"; l.title = "Volume"; l.innerHTML = `<span aria-hidden="true">${v ? "🔊" : "🔇"}</span><input type="range" min="0" max="100" value="${v}" aria-label="Spotify volume">`; box.appendChild(l);
  l.querySelector("input").oninput = (e) => { const n = +e.target.value; prefs.media.spVol = n; l.firstChild.textContent = n ? "🔊" : "🔇"; clearTimeout(spVolT);
    spVolT = setTimeout(async () => { savePrefs(); const f = spCurve(n); try { if (spSdk && spSdk.setVolume) await spSdk.setVolume(f); else await spApi(`/me/player/volume?volume_percent=${Math.round(f * 100)}`, { method: "PUT" }); } catch (x) {} }, 60); };
  // KING_SPVOL (King, Nov 20): the slider reaches 0 and 100 (the window's resize edge was eating the ends) and volume follows your ears, not a straight line
  const inp = l.querySelector("input"); inp.step = "1"; ["pointerdown", "mousedown", "touchstart"].forEach((ev) => inp.addEventListener(ev, (e) => e.stopPropagation()));
  inp.addEventListener("wheel", (e) => { e.preventDefault(); inp.value = Math.max(0, Math.min(100, +inp.value + (e.deltaY < 0 ? 2 : -2))); inp.oninput({ target: inp }); }, { passive: false }); }
function spCurve(n) { n = Math.max(0, Math.min(100, +n || 0)) / 100; return n <= 0 ? 0 : Math.round(Math.pow(n, 2.2) * 1000) / 1000; }   // 50% on the slider ≈ 22% loudness, small steps stay small
(function mediaEdges() { const m = $("media"); if (!m || m.querySelector(".medge")) return;
  ["n", "s", "e", "w", "ne", "nw", "se", "sw"].forEach((d) => { const h = document.createElement("div"); h.className = "medge medge-" + d; h.dataset.e = d; m.appendChild(h);
    grip(h, (e, st) => { if (prefs.media.pop) return; if (!st.r) st.r = m.getBoundingClientRect(); const r = st.r, dx = e.clientX - st.x, dy = e.clientY - st.y, MW = 300, MH = 220;
      let L = r.left, T = r.top, W = r.width, H = r.height;
      if (d.includes("e")) W = Math.min(innerWidth - L - 4, Math.max(MW, r.width + dx));
      if (d.includes("w")) { W = Math.max(MW, r.width - dx); L = Math.max(4, r.right - W); W = r.right - L; }
      if (d.includes("s")) H = Math.min(innerHeight - T - 4, Math.max(MH, r.height + dy));
      if (d.includes("n")) { H = Math.max(MH, r.height - dy); T = Math.max(4, r.bottom - H); H = r.bottom - T; }
      prefs.media.big = false; m.classList.remove("big"); Object.assign(m.style, { left: L + "px", top: T + "px", right: "auto" }); prefs.media.w = W; prefs.media.h = H; mediaLook(); },
    () => { const r = m.getBoundingClientRect(); prefs.media.x = r.left; prefs.media.y = r.top; savePrefs(); }); }); })();


/* KING_MYTHEME: Chart settings theme picker */
function chThemeUI() { const t = prefs.chTheme || {}, id = t.id || ($("cs-theme") && $("cs-theme").value); if ($("cs-theme")) $("cs-theme").value = prefs.chartFollow !== false ? "follow" : t.id || "";
  document.querySelectorAll("#cs-mode [data-m]").forEach((b) => { b.classList.toggle("on", b.dataset.m === (t.mode || "dark")); if (b.classList.contains("skinm")) { const k = Object.keys(SKINS).find((x) => SKINS[x].owner === id); b.style.display = k ? "" : "none"; if (k) { b.dataset.m = k; b.textContent = SKINS[k].label; b.classList.toggle("on", t.mode === k); } } });
  const w = $("cs-wbg"); if (w) { const on = !!prefs.skin; w.classList.toggle("hidden", !on); const wr = w.closest(".csr"); if (wr) wr.style.display = on ? "" : "none";
    if (on) { const K = SKINS[prefs.skin]; w.querySelectorAll("[data-b]").forEach((b, i) => { b.dataset.b = K.bgs[i]; b.textContent = K.names[i]; }); } }
  { document.querySelectorAll("#chartset input.csc").forEach((i) => i._sync && i._sync()); w.querySelectorAll("[data-b]").forEach((b) => b.classList.toggle("on", b.dataset.b === skinBg())); } }
if ($("cs-theme")) { $("cs-theme").onchange = (e) => { prefs.chartFollow = e.target.value === "follow"; if (prefs.chartFollow) { savePrefs(); ui2Apply(); csApplyAll(); repaintAll(); } else if (e.target.value) applyChartTheme(e.target.value, (prefs.chTheme && prefs.chTheme.mode) || "dark"); else { prefs.chTheme = null; savePrefs(); } try { csFill(); } catch (er) {} chThemeUI(); };
  document.querySelectorAll("#cs-mode [data-m]").forEach((b) => (b.onclick = () => { const id = (prefs.chTheme && prefs.chTheme.id) || $("cs-theme").value; if (id) { prefs.chartFollow = false; applyChartTheme(id, b.dataset.m); } try { csFill(); } catch (er) {} chThemeUI(); }));
  $("chartsetbtn").addEventListener("click", () => setTimeout(chThemeUI, 0)); }
// KING_WAIFU: backdrop picker (shows only in Waifu mode)
document.querySelectorAll("#cs-wbg [data-b]").forEach((b) => (b.onclick = () => { if (!prefs.skin || prefs.skin === "waifu") prefs.waifuBg = b.dataset.b; else { prefs.skinBg = prefs.skinBg || {}; prefs.skinBg[prefs.skin] = b.dataset.b; } savePrefs(); repaintAll(); chThemeUI(); }));

// KING_WAIFUUI (Ben, Nov 20): Waifu mode dresses the whole app (glass panels over his backdrop, pink/blue buttons, a few falling petals).
// KING_SITESKIN (Nov 22, King): chart themes (everyone's own + the specialty ones) only change the chart. They dress the whole site only when
// Settings → Appearance & themes is set to "My chart theme".
function siteSkin() { return prefs.appTheme && prefs.appTheme.id === "person" ? (prefs.skin || (prefs.waifu ? "waifu" : null)) : null; }
function waifuUI() { const k = siteSkin(), b = document.body;
  b.classList.toggle("skinon", !!k); Object.keys(SKINS).forEach((x) => b.classList.toggle(x === "waifu" ? "waifu" : "skin-" + x, k === x));
  if (k) b.style.setProperty("--wbgimg", `url(assets/${SKINS[k].dir}/${skinBg()}.jpg)`); else b.style.removeProperty("--wbgimg");
  let fx = document.getElementById("wpetals"); if (fx && fx.dataset.k !== k) { fx.remove(); fx = null; }
  if (k && !fx) { fx = document.createElement("div"); fx.id = "wpetals"; fx.dataset.k = k; fx.setAttribute("aria-hidden", "true");
    if (k === "rave") { for (let i = 0; i < 6; i++) { const L = document.createElement("b"); L.style.cssText = `left:${8 + i * 17}%;animation-delay:-${(i * 0.7).toFixed(1)}s;--h:${i % 2 ? "#ff3ea5" : "#20f0ff"}`; fx.appendChild(L); } }
    else { const n = k === "sweden" ? 40 : k === "legacy" ? 7 : 14; for (let i = 0; i < n; i++) { const p = document.createElement("i"); const sc = 0.6 + Math.random() * 0.8; if (k === "legacy") p.style.setProperty("--y", (8 + Math.random() * 84).toFixed(1) + "vh");
      p.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;animation-duration:${((k === "sweden" ? 8 : 11) + Math.random() * 12).toFixed(1)}s;animation-delay:-${(Math.random() * 20).toFixed(1)}s;transform:scale(${sc.toFixed(2)});opacity:${(0.35 + Math.random() * 0.45).toFixed(2)}`;
      fx.appendChild(p); } }
    b.appendChild(fx); } }
// KING_SKINS: rave lights go full while KAIROS music is playing
setInterval(async () => { if (prefs.skin !== "rave") return; let live = false; try { const st = (typeof spSdk !== "undefined" && spSdk && spSdk.getCurrentState) ? await spSdk.getCurrentState() : null; live = !!(st && !st.paused); } catch (e) {} document.body.classList.toggle("rave-live", live); }, 3000);
{ const _ct = applyChartTheme; applyChartTheme = function (...a) { _ct(...a); try { waifuUI(); } catch (e) {} }; }
document.querySelectorAll("#cs-wbg [data-b]").forEach((x) => x.addEventListener("click", () => { try { waifuUI(); } catch (e) {} }));
setTimeout(() => { try { waifuUI(); } catch (e) {} }, 0);

// KING_FAVPOP (King, Nov 20): one-click pop out / dock back for the favorites bar (was only in the right-click menu)
{ const pb = $("favpop"); if (pb) { const sync = () => { const fl = prefs.favDock !== true; pb.title = fl ? "Dock the favorites bar back in the top row" : "Pop out the favorites bar"; pb.setAttribute("aria-label", pb.title); pb.classList.toggle("on", fl); };
  pb.onclick = (e) => { e.stopPropagation(); if (prefs.favDock !== true) { prefs.favDock = true; delete prefs.favPos; } else prefs.favDock = false; savePrefs(); favUI(); sync(); try { sfx("tap"); } catch (er) {} };
  const _f = favUI; favUI = function () { _f(); sync(); }; sync(); } }

// KING_POSTAG (King, Nov 20, from his TradingView screenshot): a tag on the position line with ⇅ reverse, TP and SL you drag
// straight out of it (drag again to move them), qty + live P&L, and ✕ to close. Works whether or not auto brackets are on.
const POSTAG = { drag: null };
function posTag(p) { let el = p.el.querySelector(".postag");
  const show = pos.qty && paneSym(p) === sym && !p.dead; const y = show ? yOf(p, pos.avg) : null;
  if (!show || y == null || y < 4 || y > p.el.clientHeight - 30) { if (el) el.classList.add("hidden"); return; }
  if (!el) { el = document.createElement("div"); el.className = "postag"; el.innerHTML = `<span class="ptq"></span><span class="ptpx"></span><span class="ptp"></span><button class="ptbr" data-k="tp" title="Drag up or down to set your target">TP</button><button class="ptbr" data-k="sl" title="Drag up or down to set your stop">SL</button><button class="ptrev" title="Reverse the position" aria-label="Reverse"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></svg></button><button class="ptx" title="Close the position" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;   // KING_POSLOOK
    p.el.appendChild(el);
    el.addEventListener("pointerdown", (e) => e.stopPropagation(), true);
    el.querySelector(".ptrev").onclick = (e) => { e.stopPropagation(); reverse(); };
    el.querySelector(".ptx").onclick = (e) => { e.stopPropagation(); closeAll(); };
    el.querySelectorAll(".ptbr").forEach((b) => { b.addEventListener("pointerdown", (e) => brDragStart(p, b.dataset.k, e)); b.addEventListener("pointermove", brDragMove); b.addEventListener("pointerup", brDragEnd); b.addEventListener("pointercancel", brDragEnd); }); }
  el.classList.remove("hidden");
  const q = Math.abs(pos.qty), pl = openPnl(), ps = (() => { try { return p.chart.priceScale("right").width(); } catch (e) { return 70; } })();
  el.style.top = Math.round(y - 14) + "px"; el.style.right = ps + 10 + "px"; el.style.setProperty("--c", pl >= 0 ? pcol("tp") : pcol("sl")); el.style.setProperty("--ct", onCol(pl >= 0 ? pcol("tp") : pcol("sl")));
  el.classList.toggle("short", pos.qty < 0); el.classList.toggle("win", pl > 0); el.classList.toggle("loss", pl < 0);
  el.querySelector(".ptq").textContent = (pos.qty > 0 ? "LONG " : "SHORT ") + q; el.querySelector(".ptpx").textContent = px2(pos.avg);
  el.querySelector(".ptp").textContent = (pl >= 0 ? "+" : "−") + money(Math.abs(pl)).replace("-", "");
  el.querySelector('[data-k="tp"]').classList.toggle("hidden", pos.tp != null); el.querySelector('[data-k="sl"]').classList.toggle("hidden", pos.sl != null);
  el.querySelector('[data-k="tp"]').classList.toggle("set", pos.tp != null); el.querySelector('[data-k="sl"]').classList.toggle("set", pos.sl != null); }
// KING_BRTAG (Nov 22, King) + KING_POSLOOK (Nov 24, King: "the position thing looks horrible"): entry, target and stop all use ONE tag design
// [name][price][amount] in the position box's own colors (target = the box's reward color, stop = its risk color, entry = the chart ink),
// with readable text on each. Grab a TP/SL tag and drag: the tag, line and amount move together live (no snapping after you let go).
const pcol = (k) => (k === "tp" ? zCols()[0] : zCols()[1]);   // KING_POSTHEME
const onCol = (hex) => { const h = String(hex || "#888").replace("#", ""), n = parseInt((h.length === 3 ? h.split("").map((c) => c + c).join("") : h).slice(0, 6), 16); return (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? "#101215" : "#ffffff"; };
function brAmt(k) { if (!pos.qty || pos[k] == null) return ""; const C = csG(), q = Math.abs(pos.qty), sd = Math.sign(pos.qty), pts = (pos[k] - pos.avg) * sd, mode = C.pnlb;
  if (mode === "pts") return (pts >= 0 ? "+" : "") + pts.toFixed(2) + " pts"; if (mode === "ticks") return (pts >= 0 ? "+" : "") + Math.round(pts / TICK) + " ticks"; if (mode === "r") return pos.risk ? (pts / pos.risk).toFixed(2) + "R" : "R";
  const v = pts * q * inst.pt; return (v >= 0 ? "+" : "−") + money(Math.abs(v)).replace("-", ""); }
function brDragStart(p, k, e) { e.preventDefault(); e.stopPropagation(); POSTAG.drag = { p, k, id: e.pointerId }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch (er) {} document.body.classList.add("ptdragging"); }
function brDragMove(e) { const D = POSTAG.drag; if (!D || D.id !== e.pointerId || !pos.qty) return; const r = D.p.el.getBoundingClientRect(), pr0 = D.p.series.coordinateToPrice(e.clientY - r.top); if (pr0 == null) return;
  const pr = rnd(pr0), d = Math.sign(pos.qty), ok = D.k === "tp" ? (pr - pos.avg) * d >= TICK : (pos.avg - pr) * d >= TICK; if (!ok) return;
  const had = pos[D.k] != null; pos[D.k] = pr; if (D.k === "sl") pos.risk = Math.abs(pos.avg - pr);
  panes.forEach((q) => { const l = q.lines.find((z) => z.kind === D.k); if (had && l) { l.price = pr; try { l.ref.applyOptions({ price: pr }); } catch (er) {} } });
  if (!had) drawOrders(); panes.forEach((q) => { try { brTags(q); posTag(q); } catch (er) {} }); }
function brDragEnd(e) { const D = POSTAG.drag; if (!D || D.id !== e.pointerId) return; POSTAG.drag = null; document.body.classList.remove("ptdragging"); drawOrders(); refresh(); try { sfx("tap"); } catch (er) {} }
function brTags(p) { const on = pos.qty && paneSym(p) === sym && !p.dead; let ps = 70; try { ps = p.chart.priceScale("right").width(); } catch (e) {}
  ["sl", "tp"].forEach((k) => { let el = p.el.querySelector(".brtag." + k); const y = on && pos[k] != null ? yOf(p, pos[k]) : null;
    if (y == null || y < 14 || y > p.el.clientHeight - 40) { if (el) el.classList.add("hidden"); return; }
    if (!el) { el = document.createElement("div"); el.className = "brtag " + k; el.innerHTML = "<b></b><i></i><em></em>"; el.title = "Drag to move your " + (k === "tp" ? "target" : "stop"); p.el.appendChild(el);
      el.addEventListener("pointerdown", (e) => brDragStart(p, k, e)); el.addEventListener("pointermove", brDragMove); el.addEventListener("pointerup", brDragEnd); el.addEventListener("pointercancel", brDragEnd); }
    const c = pcol(k); el.style.setProperty("--c", c); el.style.setProperty("--ct", onCol(c));
    el.classList.remove("hidden"); el.style.top = Math.round(y - 14) + "px"; el.style.right = ps + 10 + "px"; el.children[0].textContent = k === "tp" ? "TP" : pos.trail ? "TRAIL" : "SL"; el.children[1].textContent = px2(pos[k]); el.children[2].textContent = brAmt(k); }); }
{ const _paint = paint; paint = function (p) { const r = _paint.apply(this, arguments); try { posTag(p); brTags(p); } catch (e) {} return r; }; }
/* KING_TAGSWEEP (King, Jan 1: "after hitting tp the long bar still shows"): the position, target and stop tags on screen must belong to an open position on that
   chart. Twice a second any that don't are removed, and the ones that do are put back on their price, whatever drew them last. */
function tagSweep() { document.querySelectorAll(".postag:not(.hidden),.brtag:not(.hidden)").forEach((el) => { const p = panes.find((q) => !q.dead && q.el.contains(el));
    if (!p || !pos.qty || paneSym(p) !== sym) return el.remove(); if (!POSTAG.drag) { posTag(p); brTags(p); } }); }
setInterval(() => { try { tagSweep(); } catch (e) {} }, 500);

// KING_CMDK (Nov 20, from King's Instagram "Websites" saves: the ⌘K quick-actions idea): press Ctrl/⌘+K (or "/" on the chart)
// for one search box that does everything: go to a page, change timeframe, symbol, layout, theme, skin, play/pause, flatten…
// Arrow keys + Enter, Esc closes. Recent picks float to the top.
function cmdkList() { const L = [], add = (g, t, f, k) => L.push({ g, t, f, k: (k || "") + " " + t });
  [["trade", "Trade"], ["tj", "Journal"], ["journal", "Calendar"], ["stats", "Stats"], ["accounts", "Accounts"], ["friends", "Friends"], ["learn", "Learn"], ["tax", "Tax"], ["help", "Helper"], ["settings", "Settings"]]
    .forEach(([v, n]) => add("Go to", n, () => view(v), "page open"));
  TFS.filter(([n]) => features.sec15 !== false || !n.endsWith("s")).forEach(([n]) => add("Timeframe", n === "1D" ? "Daily" : n, () => { view("trade"); setPaneTf(active, n); }, "tf interval chart " + n));
  ["NQ", "MNQ", "ES", "MES"].forEach((s) => add("Symbol", s, () => { view("trade"); $("sym").value = s; $("sym").onchange(); }, "symbol ticker"));
  Object.keys(LAYS || {}).forEach((k) => add("Layout", k === "1" ? "1 chart" : k.replace("h", " side by side") + " charts", () => { view("trade"); setLayout(k); }, "layout grid split"));
  Object.entries(CHART_THEMES).forEach(([id, [nm, modes]]) => Object.keys(modes).forEach((m) => add("Chart theme", `${nm} · ${(SKINS[m] && SKINS[m].label) || (m === "light" ? "Light" : "Dark")}`, () => { applyChartTheme(id, m); try { chThemeUI(); } catch (e) {} }, "theme colors skin " + m)));
  Object.entries(THEMES).forEach(([id, v]) => add("App theme", v[0], () => applyTheme(id), "app theme look"));
  add("Replay", "Play / pause", () => $("play").click(), "play pause space");
  add("Replay", "Step forward", () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })), "next bar");
  add("Trade", "Buy 1 (market)", () => $("pbuy").click(), "long buy");
  add("Trade", "Sell 1 (market)", () => $("psell").click(), "short sell");
  add("Trade", "Flatten everything", () => flatten(), "close all exit");
  add("Trade", "Reverse position", () => reverse(), "flip");
  add("Trade", "Stop to break-even", () => toBE(), "be breakeven");
  add("Chart", "Indicators…", () => { view("trade"); $("indbtn").click(); }, "ema vwap rsi");
  add("Chart", "Chart settings…", () => { view("trade"); $("chartsetbtn").click(); }, "colors candles grid");
  add("Chart", "Pop out / dock favorites bar", () => { const b = $("favpop"); if (b) b.click(); }, "favorites toolbar");
  add("Help", "Start the feature tour", () => kTour(), "tour guide");
  return L; }
function cmdkOpen() { if (document.getElementById("cmdk")) return; const prev = document.activeElement;
  const el = document.createElement("div"); el.id = "cmdk"; el.innerHTML = `<div class="ck-box" role="dialog" aria-label="Quick actions"><input class="ck-in" placeholder="Type a page, timeframe, symbol, theme or action…" aria-label="Search actions" autocomplete="off"><div class="ck-list" role="listbox"></div><div class="ck-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> run</span><span><kbd>Esc</kbd> close</span></div></div>`;
  document.body.appendChild(el); const inp = el.querySelector(".ck-in"), list = el.querySelector(".ck-list"), all = cmdkList(); let sel = 0, shown = [];
  const rec = (prefs.cmdkRecent || []).slice(0, 6);
  const score = (c, q) => { const s = (c.g + " " + c.k).toLowerCase(); let sc = 0; for (const w of q) { const i = s.indexOf(w); if (i < 0) return -1; sc += i === 0 || s[i - 1] === " " ? 3 : 1; } return sc + (rec.includes(c.g + "|" + c.t) ? 2 : 0); };
  const draw = () => { const q = inp.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    shown = q.length ? all.map((c) => [c, score(c, q)]).filter((x) => x[1] >= 0).sort((a, b) => b[1] - a[1]).slice(0, 40).map((x) => x[0])
      : rec.map((r) => all.find((c) => c.g + "|" + c.t === r)).filter(Boolean).concat(all.filter((c) => c.g === "Go to"));
    sel = Math.min(sel, Math.max(0, shown.length - 1)); let lastG = "";
    list.innerHTML = shown.length ? shown.map((c, i) => { const h = c.g !== lastG ? `<div class="ck-g">${q.length ? esc(c.g) : i < rec.length ? "Recent" : esc(c.g)}</div>` : ""; lastG = c.g; return h + `<div class="ck-i${i === sel ? " on" : ""}" role="option" data-i="${i}"><span>${esc(c.t)}</span><em>${esc(c.g)}</em></div>`; }).join("")
      : `<div class="ck-none">Nothing matches "${esc(inp.value)}". Try a page name, "5m", "ES" or "flatten".</div>`;
    const on = list.querySelector(".ck-i.on"); if (on) on.scrollIntoView({ block: "nearest" }); };
  const run = (i) => { const c = shown[i]; if (!c) return; close(); prefs.cmdkRecent = [c.g + "|" + c.t].concat((prefs.cmdkRecent || []).filter((x) => x !== c.g + "|" + c.t)).slice(0, 6); savePrefs(); try { c.f(); } catch (e) { console.warn(e); } };
  const close = () => { el.classList.add("out"); setTimeout(() => el.remove(), 140); try { prev && prev.focus && prev.focus(); } catch (e) {} };
  inp.addEventListener("input", () => { sel = 0; draw(); });
  inp.addEventListener("keydown", (e) => { e.stopPropagation();
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); draw(); } else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === "Enter") { e.preventDefault(); run(sel); } else if (e.key === "Escape") { e.preventDefault(); close(); } });
  list.addEventListener("pointermove", (e) => { const it = e.target.closest(".ck-i"); if (it && +it.dataset.i !== sel) { sel = +it.dataset.i; list.querySelectorAll(".ck-i").forEach((x) => x.classList.toggle("on", +x.dataset.i === sel)); } });
  list.addEventListener("click", (e) => { const it = e.target.closest(".ck-i"); if (it) run(+it.dataset.i); });
  el.addEventListener("pointerdown", (e) => { if (e.target === el) close(); });
  draw(); requestAnimationFrame(() => inp.focus()); }
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); e.stopImmediatePropagation(); cmdkOpen(); return; }
  if (e.key === "/" && !["INPUT", "SELECT", "TEXTAREA"].includes((e.target.tagName || "")) && !e.target.isContentEditable && !document.getElementById("cmdk")) { e.preventDefault(); cmdkOpen(); } }, true);

/* KING_UI2 (Nov 20): King's new look, Daylight (light) + Graphite (dark). Off by default until he confirms it.
   Turn on: Settings > Appearance > New look, or add ?ui2=light / ?ui2=dark to the link. A friend skin (Waifu/Sweden/Rave) wins over it. */
// KING_THEMEALL (Nov 22): a theme changes the whole site, not just the chart. Each theme/mode has a full palette for the new look;
// it is set as inline CSS variables on <body> so it wins over Ivory/Onyx. Custom (no theme) = plain Ivory / Onyx.
const THEME_UI = {
  sandslate: { light: { bg: "#faf8f3", panel: "#fffdf8", panel2: "#f3efe6", txt: "#2b2a26", mut: "#6f6a60", line: "43,42,38", ink: "#2b2a26", inktxt: "#faf8f3" },
               dark: { bg: "#131210", panel: "#1b1a17", panel2: "#22201c", txt: "#ece5d6", mut: "#9a958b", line: "232,217,181", ink: "#e8d9b5", inktxt: "#131210" },
               legacy: { bg: "#07080a", panel: "rgba(8,10,13,.80)", panel2: "rgba(14,17,22,.86)", txt: "#e9f6fb", mut: "#8fa3ad", line: "111,211,230", ink: "#e9f6fb", inktxt: "#07080a", blue: "#6fd3e6", up: "#7fe3c4", dn: "#ff7d8a" } },
  will: { light: { bg: "#ededed", panel: "#f6f6f6", panel2: "#e4e4e4", txt: "#1a1a1a", mut: "#5a5a5a", line: "26,26,26", ink: "#1a1a1a", inktxt: "#f6f6f6" },
          dark: { bg: "#333333", panel: "#3c3c3c", panel2: "#444444", txt: "#ededed", mut: "#b0b0b0", line: "255,255,255", ink: "#ededed", inktxt: "#2c2c2c" },
          sweden: { bg: "#081322", panel: "rgba(8,20,36,.82)", panel2: "rgba(12,28,48,.86)", txt: "#eef3f8", mut: "#a9bdd3", line: "254,204,2", ink: "#fecc02", inktxt: "#0b1a2c", blue: "#3d82cc", up: "#fecc02", dn: "#7fb0e6" } },
  ryan: { light: { bg: "#bcbcbc", panel: "#c8c8c8", panel2: "#b2b2b2", txt: "#101010", mut: "#353535", line: "16,16,16", ink: "#097564", inktxt: "#f2f2f2" },
          dark: { bg: "#1b1e20", panel: "#23272a", panel2: "#2a2f33", txt: "#e6eaec", mut: "#9aa2a6", line: "26,165,141", ink: "#1aa58d", inktxt: "#0d1112" },
          rave: { bg: "#030306", panel: "rgba(6,6,12,.80)", panel2: "rgba(12,12,22,.86)", txt: "#f4f5ff", mut: "#a3a8c6", line: "32,240,255", ink: "#20f0ff", inktxt: "#020309", up: "#5ff6ff", dn: "#ff4fb0" } },
  ben: { light: { bg: "#c6baa3", panel: "#d1c6b1", panel2: "#bcb098", txt: "#16140f", mut: "#463f33", line: "22,20,15", ink: "#1a1a1a", inktxt: "#efe6d4" },
         dark: { bg: "#211e1a", panel: "#2a2722", panel2: "#322e28", txt: "#efe6d4", mut: "#a39a88", line: "239,230,212", ink: "#efe6d4", inktxt: "#211e1a" },
         waifu: { bg: "#15161c", panel: "rgba(21,22,28,.78)", panel2: "rgba(30,31,40,.84)", txt: "#f5efe2", mut: "#c9c1b4", line: "255,209,220", ink: "#ffd1dc", inktxt: "#2a1420", up: "#ffd1dc", dn: "#8fa3c8" } } };
const THEME_VARS = ["--bg", "--bg2", "--panel", "--panel2", "--glass", "--glass2", "--txt", "--mut", "--mut2", "--line", "--edge", "--sel", "--hov", "--chip", "--ink", "--inktxt", "--acc", "--acc2", "--blue", "--up", "--dn"];
function themeUI(on) { const B = document.body, t = prefs.chTheme, P = on && prefs.appTheme && prefs.appTheme.id === "person" && t && THEME_UI[t.id] && THEME_UI[t.id][t.mode];
  THEME_VARS.forEach((v) => B.style.removeProperty(v)); B.classList.toggle("themed", !!P); B.dataset.theme = P ? t.id + "-" + t.mode : ""; if (!P) return;
  const L = (a) => `rgba(${P.line},${a})`, set = (k, v) => v && B.style.setProperty(k, v);
  set("--bg", P.bg); set("--bg2", P.bg); set("--panel", P.panel); set("--glass", P.panel); set("--panel2", P.panel2); set("--glass2", P.panel2);
  set("--txt", P.txt); set("--mut", P.mut); set("--mut2", P.mut); set("--line", L(.10)); set("--edge", L(.14)); set("--sel", L(.09)); set("--hov", L(.07)); set("--chip", L(.05));
  set("--ink", P.ink); set("--inktxt", P.inktxt); set("--acc", P.ink); set("--acc2", P.ink); set("--blue", P.blue); set("--up", P.up); set("--dn", P.dn);
  try { document.documentElement.style.background = /^#/.test(P.bg) ? P.bg : ""; } catch (e) {} }
// KING_APPTHEMES (Nov 22, King): Settings themes rebuilt. The old Kairos/Midnight/Neon grid/... pickers only fed the old look, so they're gone.
// Now: Default (Ivory/Onyx), Original KAIROS (first colors + first logo), 7 rainbow colors (pick a shade, then a vibrancy),
// and 8 style themes that restyle every page: Blocky (Minecraft style), Pixel, 8-bit, Terminal, Luxury, Frutiger Aero, 3D, Animated.
// Specialty chart themes (Legacy, Sweden, Rave, Waifu) still win while they're on.
const RAINBOW = { red: ["Red", 0], orange: ["Orange", 26], yellow: ["Yellow", 48], green: ["Green", 140], blue: ["Blue", 214], indigo: ["Indigo", 242], violet: ["Violet", 275] };
const SHADES = [["pastel", "Pastel"], ["light", "Light"], ["mid", "Mid"], ["deep", "Deep"], ["dark", "Dark"]];
const STYLE_THEMES = {
  kairos: { nm: "Original KAIROS", sub: "First colors + logo", base: "dark", v: { bg: "#0a0a0d", panel: "#111116", panel2: "#16161d", txt: "#ecebf3", mut: "#8b8a99", line: "167,139,250", ink: "#a78bfa", inktxt: "#0a0a0d", blue: "#7c3aed", up: "#2bd4a0", dn: "#ff4d5e" }, sw: ["#0a0a0d", "#a78bfa", "#ff4d5e"] },
  blocky: { nm: "Blocky", sub: "Minecraft style", base: "dark", v: { bg: "#3b3b3b", panel: "#6f6f6f", panel2: "#5a5a5a", txt: "#ffffff", mut: "#d8d8d8", line: "0,0,0", ink: "#5d9b2f", inktxt: "#ffffff", blue: "#3f76e4", up: "#7fd650", dn: "#ff5555" }, sw: ["#866043", "#5d9b2f", "#7d7d7d"], chip: 1 },
  pixel: { nm: "Pixel", sub: "Soft pixel art", base: "light", v: { bg: "#f4efe6", panel: "#fffaf0", panel2: "#efe6d6", txt: "#2d2438", mut: "#6b5f78", line: "45,36,56", ink: "#5b4b8a", inktxt: "#fffaf0", blue: "#3a7bd5", up: "#1c7a4e", dn: "#c0304a" }, sw: ["#fffaf0", "#5b4b8a", "#ffb1c1"], chip: 1 },
  bit8: { nm: "8-bit", sub: "Old console", base: "dark", v: { bg: "#000000", panel: "#0b0b0b", panel2: "#161616", txt: "#fcfcfc", mut: "#bcbcbc", line: "252,252,252", ink: "#f8b800", inktxt: "#000000", blue: "#0078f8", up: "#00b800", dn: "#e40058" }, sw: ["#000000", "#f8b800", "#0078f8"], chip: 1 },
  terminal: { nm: "Terminal", sub: "Green screen", base: "dark", v: { bg: "#030703", panel: "#061006", panel2: "#0a170a", txt: "#3dff7a", mut: "#23a34c", line: "61,255,122", ink: "#3dff7a", inktxt: "#030703", blue: "#3dff7a", up: "#3dff7a", dn: "#ff5f56" }, sw: ["#030703", "#3dff7a", "#23a34c"] },
  luxury: { nm: "Luxury", sub: "Black and gold", base: "dark", v: { bg: "#0b0a08", panel: "#12100c", panel2: "#181510", txt: "#f1e8d4", mut: "#a99c80", line: "201,164,92", ink: "#c9a45c", inktxt: "#0b0a08", blue: "#c9a45c", up: "#b9c98a", dn: "#c9776a" }, sw: ["#0b0a08", "#c9a45c", "#f1e8d4"] },
  aero: { nm: "Frutiger Aero", sub: "Glossy sky + glass", base: "light", v: { bg: "#d8f0ff", panel: "rgba(255,255,255,.72)", panel2: "rgba(255,255,255,.5)", txt: "#0c2c44", mut: "#3f6580", line: "20,90,140", ink: "#0f6fb8", inktxt: "#ffffff", blue: "#0f6fb8", up: "#1b7f27", dn: "#c22f25" }, sw: ["#8fd3ff", "#1690e0", "#7ed957"] },
  d3: { nm: "3D", sub: "Raised, pressable", base: "light", v: { bg: "#e9ebf0", panel: "#f7f8fb", panel2: "#eceef3", txt: "#1c2230", mut: "#5b6478", line: "28,34,48", ink: "#2a5bd7", inktxt: "#ffffff", blue: "#2a5bd7", up: "#15734a", dn: "#c22f3e" }, sw: ["#f7f8fb", "#2a5bd7", "#b8bfcd"] },
  anim: { nm: "Animated", sub: "Moving aurora", base: "dark", v: { bg: "#07070c", panel: "rgba(14,14,24,.72)", panel2: "rgba(22,22,36,.78)", txt: "#eef0ff", mut: "#9ea3c4", line: "140,160,255", ink: "#7cc4ff", inktxt: "#07070c", blue: "#7cc4ff", up: "#5af0b0", dn: "#ff6b8a" }, sw: ["#07070c", "#7cc4ff", "#5af0b0"] } };
function rainbowPal(h, shade, vib) {
  const k = Math.max(0, Math.min(100, vib ?? 60)) / 100, S = (s) => Math.round(6 + (s - 6) * k), c = (s, l) => `hsl(${h} ${S(s)}% ${l}%)`;
  const yl = h > 35 && h < 175;   // KING_READABLE: yellows and greens need darker ink to read
  const P = { pastel: ["light", c(60, 95), c(70, 98), c(50, 91), c(30, 13), c(18, 38), c(70, yl ? 32 : 45), "#ffffff"],
    light: ["light", c(55, 90), c(60, 95), c(50, 85), c(35, 12), c(22, 34), c(80, yl ? 30 : 40), "#ffffff"],
    mid: ["light", c(62, yl ? 64 : 70), c(60, yl ? 72 : 78), c(58, yl ? 58 : 64), c(45, 9), c(30, 22), c(70, 18), c(60, 92)],
    deep: ["dark", c(55, 16), c(50, 21), c(48, 25), c(30, 95), c(22, 74), c(90, yl ? 60 : 68), c(50, 10)],
    dark: ["dark", c(30, 7), c(28, 10), c(26, 13), c(20, 93), c(14, 66), c(92, yl ? 58 : 64), c(40, 6)] }[shade] || null;
  if (!P) return null; const dk = P[0] === "dark";
  const ud = shade === "mid" ? ["#0b4a31", "#7a1820"] : dk ? ["#63d6a4", "#ff8f98"] : ["#176a48", "#a82c35"];   // KING_CONTRAST: win/loss colors that read on each shade
  return { base: P[0], v: { bg: P[1], panel: P[2], panel2: P[3], txt: P[4], mut: P[5], ink: P[6], inktxt: P[7], blue: P[6], up: ud[0], dn: ud[1], lineRaw: dk ? "255,255,255" : "0,0,0" } };
}
function appThemeDef() { const a = prefs.appTheme || {}; if (!a.id || a.id === "def" || a.id === "person") return null;
  if (RAINBOW[a.id]) { const r = rainbowPal(RAINBOW[a.id][1], a.shade || "light", a.vib); return r && { ...r, cls: "rainbow" }; }
  const s = STYLE_THEMES[a.id]; return s ? { base: s.base, v: s.v, cls: a.id } : null; }
function appTheme(on, noUI) { const B = document.body, T = on ? appThemeDef() : null;
  [...B.classList].filter((c) => c.startsWith("at-")).forEach((c) => B.classList.remove(c)); B.classList.toggle("apptheme", !!T);
  // KING_THEMESWAP (Nov 22): leave nothing behind from the last style (vars, page background, fonts cache), so switching never needs a refresh
  (appTheme._set || []).forEach((k) => B.style.removeProperty(k)); appTheme._set = []; if (!T && !B.classList.contains("themed")) document.documentElement.style.background = ""; csStyleOv.k = null;
  if (T) { const P = T.v, L = (a) => P.lineRaw ? `rgba(${P.lineRaw},${a})` : `rgba(${P.line},${a})`, set = (k, v) => { if (v) { B.style.setProperty(k, v); appTheme._set.push(k); } };
    B.classList.add("at-" + T.cls); const lt = T.base === "light";
    B.classList.toggle("ui2-light", lt); B.classList.toggle("ui2-dark", !lt); B.classList.toggle("ui2-ivory", lt); B.classList.toggle("ui2-onyx", !lt);
    set("--bg", P.bg); set("--bg2", P.bg); set("--panel", P.panel); set("--glass", P.panel); set("--panel2", P.panel2); set("--glass2", P.panel2);
    set("--txt", P.txt); set("--mut", P.mut); set("--mut2", P.mut); set("--line", L(.12)); set("--edge", L(.18)); set("--sel", L(.10)); set("--hov", L(.07)); set("--chip", L(.05));
    set("--ink", P.ink); set("--inktxt", P.inktxt); set("--acc", P.ink); set("--acc2", P.ink); set("--blue", P.blue); set("--blue2", P.blue); if (P.up) set("--up", P.up); if (P.dn) set("--dn", P.dn);
    try { document.documentElement.style.background = /^(#|hsl)/.test(P.bg) ? P.bg : ""; } catch (e) {} }
  if (!noUI) appThemeUI(); try { critters(!!T && T.cls === "anim"); } catch (e) {} try { csApplyAll(); repaintAll(); } catch (e) {} try { const cv = [...document.body.classList].find((c) => c.startsWith("v-")); window.k3dView && k3dView(cv ? cv.slice(2) : "trade"); } catch (e) {} }
function appThemeUI() { const hosts = [$("s-themes"), ...document.querySelectorAll(".at-host")].filter(Boolean); if (!hosts.length) return; const el = { set innerHTML(v) { hosts.forEach((h) => (h.innerHTML = v)); } };   /* KING_SETUPTHEMES: also draws into setup */ const a = prefs.appTheme || {}, id = a.id || "def", skin = !!(prefs.skin || prefs.waifu);
  const card = (k, nm, sub, sw) => `<button class="atc ${id === k ? "on" : ""}" data-at="${k}"><i class="atsw">${sw.map((c) => `<b style="background:${c}"></b>`).join("")}</i><span><b>${esc(nm)}</b><em>${esc(sub)}</em></span></button>`;
  const rb = RAINBOW[id];
  const ct = prefs.chTheme && CHART_THEMES[prefs.chTheme.id], cm = ct && ct[1][prefs.chTheme.mode], csw = cm ? [cm.bg || "#222", cm.up || "#2bd4a0", cm.dn || "#ff4d5e"] : ["#444", "#2bd4a0", "#ff4d5e"];
  el.innerHTML = `<div class="atgrid">${card("def", "Default", "Ivory / Onyx · chart keeps your colors", ["#f7f5f0", "#1b1a17", "#121110"])}${card("kairos", ...[STYLE_THEMES.kairos.nm, STYLE_THEMES.kairos.sub, STYLE_THEMES.kairos.sw])}${card("person", "My chart theme", (ct ? ct[0] : "Your chart theme") + " on the whole site", csw)}</div>`
    + (id === "def" ? `<div class="atmode"><span class="atlbl" style="margin:0">Default look</span><div class="seg"><button data-um="ivory" class="${ui2Mode() !== "onyx" ? "on" : ""}">Light (Ivory)</button><button data-um="onyx" class="${ui2Mode() === "onyx" ? "on" : ""}">Dark (Onyx)</button></div></div>` : "")
    + `<div class="atlbl">Colors</div><div class="atrb">${Object.entries(RAINBOW).map(([k, [nm, h]]) => `<button class="atdot ${id === k ? "on" : ""}" data-at="${k}" title="${nm}" style="--h:${h}"><i></i><span>${nm}</span></button>`).join("")}</div>`
    + (rb ? `<div class="atsub"><div class="atlbl">${rb[0]} shade</div><div class="atsh">${SHADES.map(([s, nm]) => { const p = rainbowPal(rb[1], s, a.vib); return `<button class="${(a.shade || "light") === s ? "on" : ""}" data-sh="${s}"><i style="background:${p.v.bg};box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)"><b style="background:${p.v.ink}"></b></i>${nm}</button>`; }).join("")}</div>
       <div class="atlbl">Vibrancy <i class="qm" data-help="Left is calm and gray, right is full color.">?</i></div><label class="atvib"><span>Calm</span><input type="range" id="at-vib" min="0" max="100" step="5" value="${a.vib ?? 60}"><span>Vivid</span></label></div>` : "")
    + `<div class="atlbl">Styles</div><div class="atgrid">${Object.entries(STYLE_THEMES).filter(([k]) => k !== "kairos").map(([k, s]) => card(k, s.nm, s.sub, s.sw)).join("")}</div>`; }
function setAppTheme(p) { prefs.chartFollow = true; prefs.appTheme = Object.assign({}, prefs.appTheme || {}, p); savePrefs(); ui2Apply(); try { waifuUI(); csApplyAll(); repaintAll(); } catch (e) {} sfx("select"); }
document.addEventListener("click", (e) => { const s = e.target.closest && e.target.closest("#s-themes, .at-host"); if (!s) return; const b = e.target.closest("[data-at]"), sh = e.target.closest("[data-sh]");
  const um = e.target.closest("[data-um]"); if (um) { prefs.ui2 = um.dataset.um; window.__ui2m = null; savePrefs(); ui2Apply(); try { csApplyAll(); repaintAll(); } catch (x) {} sfx("select"); return; }
  if (b) setAppTheme({ id: b.dataset.at, shade: RAINBOW[b.dataset.at] ? (prefs.appTheme && prefs.appTheme.shade) || "light" : undefined }); else if (sh) setAppTheme({ shade: sh.dataset.sh }); });
document.addEventListener("input", (e) => { if (e.target.id === "at-vib") { prefs.appTheme = Object.assign({}, prefs.appTheme, { vib: +e.target.value }); try { appTheme(true, true); } catch (x) {} } });
document.addEventListener("change", (e) => { if (e.target.id === "at-vib") savePrefs(); });
(() => { let fx = document.getElementById("atfx"); if (!fx) { fx = document.createElement("div"); fx.id = "atfx"; fx.setAttribute("aria-hidden", "true"); fx.innerHTML = "<i></i><i></i><i></i>"; document.body.prepend(fx); } })();
// KING_ONYX (Nov 22): Ivory (light) and Onyx (dark) replace Daylight and Graphite. Old saved choices map over: light→ivory, dark→onyx. "Off" keeps the old look.
function ui2Norm(v) { return v === "dark" || v === "onyx" ? "onyx" : v === "off" ? "" : v === "light" || v === "ivory" ? "ivory" : null; }
function ui2Mode() { const q = ui2Norm(window.__ui2m || new URLSearchParams(location.search).get("ui2")); if (q != null) return q; const p = ui2Norm(prefs.ui2); return p != null ? p : "ivory"; }
function ui2Apply() { const m = ui2Mode(), skin = !!siteSkin(), on = !!m, B = document.body, base = skin ? "dark" : m === "onyx" ? "dark" : "light";   // KING_THEMEALL: skins (Sweden/Rave/Waifu) now ride on the new look too
  B.classList.toggle("ui2", on); B.classList.toggle("ui2-light", on && base === "light"); B.classList.toggle("ui2-dark", on && base === "dark");
  B.classList.toggle("ui2-iv", on); B.classList.toggle("ui2-ivory", on && base === "light"); B.classList.toggle("ui2-onyx", on && base === "dark");
  try { document.querySelector('meta[name="theme-color"]') && document.querySelector('meta[name="theme-color"]').setAttribute("content", !on ? "#0a0a0d" : m === "onyx" ? "#121110" : "#f7f5f0"); } catch (e) {}
  if ($("s-ui2")) { const p = ui2Norm(prefs.ui2); $("s-ui2").value = p === "" ? "off" : p || "ivory"; }
  if (on && skin === false && prefs.chartFollow !== false && !prefs.skin && !prefs.waifu && prefs.chTheme && prefs.chTheme.id && prefs.chTheme.mode !== base && CHART_THEMES[prefs.chTheme.id] && CHART_THEMES[prefs.chTheme.id][1][base]) { try { applyChartTheme(prefs.chTheme.id, base, true, "sync"); } catch (e) {} }
  try { themeUI(on); } catch (e) {}
  try { appTheme(on); } catch (e) {}
  if (on) B.classList.remove("glass"); else B.classList.toggle("glass", prefs.glass !== false);   // KING_FLAT (Nov 22): no Apple-glass look in the new look; flat bars, frosted glass only on things that float
  try { kLookSync(); } catch (e) {} ui2Banner(on ? m : ""); lookSave(); }
// KING_LOOKSYNC (King, Dec 1: "it always should be readable"): the light/dark classes always follow the TEXT color really in use.
// Popups (rate card, tooltips, menus) pick their surface from ui2-light / ui2-dark; if a theme mix (e.g. "My chart theme" + a skin)
// left dark surfaces with dark text, this flips the classes so surface and text always match. Runs after every look change.
function kToRgb(c) { try { const g = kToRgb.g || (kToRgb.g = document.createElement("canvas").getContext("2d")); g.fillStyle = "#010203"; g.fillStyle = String(c || "").trim(); const v = g.fillStyle; return v === "#010203" && !/^#010203$/i.test(String(c).trim()) ? null : v; } catch (e) { return null; } }
function kLookSync() { const B = document.body; if (!B || !B.classList.contains("ui2") || kLookSync.busy) return; kLookSync.busy = true;
  try { for (let k = 0; k < 2; k++) { const L = kLum(kToRgb(getComputedStyle(B).getPropertyValue("--txt"))); if (L == null) break; const lightUI = L < 0.35;
      if (B.classList.contains("ui2-light") === lightUI && B.classList.contains("ui2-dark") !== lightUI && B.classList.contains("ui2-ivory") === lightUI && B.classList.contains("ui2-onyx") !== lightUI) break;
      B.classList.toggle("ui2-light", lightUI); B.classList.toggle("ui2-dark", !lightUI); B.classList.toggle("ui2-ivory", lightUI); B.classList.toggle("ui2-onyx", !lightUI); } } finally { kLookSync.busy = false; } }
(() => { let q = 0; try { new MutationObserver(() => { if (kLookSync.busy || q) return; q = requestAnimationFrame(() => { q = 0; kLookSync(); }); }).observe(document.body, { attributes: true, attributeFilter: ["class", "style"] }); } catch (e) {} })();
// KING_LOOKSAVE (Nov 22): remember the exact look (classes + colors) per person so a refresh paints it from the first frame (see the inline script in index.html)
function lookSave() { try { const B = document.body, c = [...B.classList].filter((x) => /^(ui2|at-|apptheme|themed|skinon|skin-|waifu)/.test(x)).join(" "), v = {};
  for (let i = 0; i < B.style.length; i++) { const k = B.style[i]; if (k.startsWith("--")) v[k] = B.style.getPropertyValue(k); }
  const L = JSON.stringify({ c, v, bg: document.documentElement.style.background || "", i: B.style.getPropertyValue("--wbgimg") }), u = localStorage.getItem("kz-uid") || "";
  localStorage.setItem("kz-look:" + u, L); localStorage.setItem("kz-look", L); } catch (e) {} }
function ui2Banner(m) { let b = document.getElementById("ui2banner"); const want = !!new URLSearchParams(location.search).get("ui2");
  if (!want || !m) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement("div"); b.id = "ui2banner"; document.body.appendChild(b); }
  b.innerHTML = `Look <button data-m="ivory" class="${m === "ivory" ? "on" : ""}">Ivory</button><button data-m="onyx" class="${m === "onyx" ? "on" : ""}">Onyx</button>`;
  b.querySelectorAll("button").forEach((x) => (x.onclick = () => { window.__ui2m = x.dataset.m; ui2Apply(); })); }
// KING_UI2: the mockups' "Search or jump to… ⌘K" box in the top bar (opens the same quick-actions search)
(() => { const T = document.querySelector("header.top"); if (!T || $("ui2search")) return; const b = document.createElement("button"); b.id = "ui2search"; b.type = "button";
  b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.2-4.2"/></svg><span>Search or jump to…</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl "}K</kbd>`;
  b.onclick = () => { try { cmdkOpen(); } catch (e) {} }; const g = T.querySelector(".grp.replay"); T.insertBefore(b, g || null); })();
if ($("s-ui2")) $("s-ui2").onchange = (e) => { prefs.ui2 = e.target.value || "ivory"; savePrefs(); ui2Apply(); };
ui2Apply(); setTimeout(ui2Apply, 1500); setTimeout(ui2Apply, 4000);
/* KING_PHONENOTRADE (King, Nov 22, #363): no Trade/chart side on phones. Phones open on the Journal and any jump to Trade lands there too.
   Journal, Calendar, Stats, Accounts, Learn, Friends, Tax, Helper and Settings stay. */
(function () {
  const ph = () => matchMedia("(max-width:900px) and (pointer:coarse)").matches, orig = view;
  view = function (v) { return orig(v === "trade" && ph() ? "tj" : v); };
  const go = () => setTimeout(() => { if (ph() && document.body.classList.contains("v-trade")) view("tj"); }, 400);   // after journal.js is ready
  if (document.readyState === "complete") go(); else window.addEventListener("load", go);
})();
/* KING_BTCAL (King, Nov 24): the backtest (replay trades) calendar lives on the Stats page now; the Journal has its own calendar of entries.
   The old Calendar tab is gone; anything that opens "journal" lands on Stats at the calendar. */
(function () {
  const cal = $("v-journal"), st = $("v-stats"); if (!cal || !st) return;
  cal.classList.remove("view", "hidden", "scroll"); cal.classList.add("stcal");
  const h = cal.querySelector(".toolbar .vh"); if (h) h.textContent = "Backtest calendar";
  st.appendChild(cal);
  const t = document.querySelector('.vtab[data-view="journal"]'); if (t) t.classList.add("hidden");
  const ov = view;
  view = function (v) {
    if (v === "journal") { ov("stats"); setTimeout(() => cal.scrollIntoView({ behavior: "smooth", block: "start" }), 350); return; }
    const r = ov(v); if (v === "stats") { try { loadJournal(); } catch (e) {} } return r;
  };
})();
/* KING_NAVGROUPS (King, Nov 24): the nav in sections instead of one long row. Desktop: Trade, Accounts | Journal, Stats, Tax | Learn, Helper | Friends | Settings.
   Phones: Journal, Stats, Learn, Friends + More (Accounts, Tax, Helper, Settings), nothing to scroll. */
(function () {
  const rail = $("rail"); if (!rail) return;
  const btn = (v) => rail.querySelector(`.vtab[data-view="${v}"]`), logo = rail.querySelector(".rlogo"); if (!logo) return;
  const tj = btn("tj"); if (tj) tj.title = "Journal";
  const G = [["trade", "accounts"], ["tj", "stats", "tax"], ["learn", "help"], ["friends"], ["settings", "admin"]];
  let at = logo;
  G.forEach((g, gi) => {
    if (gi) { const sp = document.createElement("i"); sp.className = "vsep"; sp.setAttribute("aria-hidden", "true"); at.after(sp); at = sp; }
    g.forEach((v) => { const b = btn(v); if (b) { at.after(b); at = b; b.classList.add("vg" + gi); } });
  });
  const more = document.createElement("button"); more.className = "ri vtab vmore"; more.type = "button"; more.title = "More";
  more.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg><span class="rl">More</span>';
  at.after(more);
  const sheet = document.createElement("div"); sheet.id = "vmore"; sheet.className = "vmoresheet hidden"; sheet.setAttribute("role", "menu");
  sheet.innerHTML = [["accounts", "Accounts"], ["tax", "Tax"], ["help", "Helper"], ["settings", "Settings"]].map(([v, n]) => `<button type="button" data-go="${v}">${n}</button>`).join("");
  document.body.appendChild(sheet);
  more.onclick = (e) => { e.stopPropagation(); sheet.classList.toggle("hidden"); };
  sheet.onclick = (e) => { const b = e.target.closest("[data-go]"); if (!b) return; sheet.classList.add("hidden"); morphView(() => view(b.dataset.go)); };
  document.addEventListener("click", (e) => { if (!sheet.contains(e.target) && e.target !== more) sheet.classList.add("hidden"); });
})();
/* KING_JTOOLS (King, Nov 24): Journal bar keeps only what you use daily; Backup, Notion, Customize and Edit layout sit behind "⋯" */
(function () {
  const ids = ["tj-bk", "tj-notion", "tj-custom", "tj-editbtn"], first = $(ids[0]); if (!first) return;
  const wrap = document.createElement("span"); wrap.className = "jmorewrap";
  const b = document.createElement("button"); b.type = "button"; b.className = "ghost jmoreb"; b.title = "More journal tools"; b.textContent = "⋯";
  const menu = document.createElement("span"); menu.className = "jmoremenu";
  first.before(wrap); wrap.append(b, menu); ids.forEach((id) => { const x = $(id); if (x) menu.appendChild(x); });
  b.onclick = (e) => { e.stopPropagation(); wrap.classList.toggle("open"); };
  menu.addEventListener("click", () => wrap.classList.remove("open"));
  document.addEventListener("click", (e) => { if (!wrap.contains(e.target)) wrap.classList.remove("open"); });
})();
/* KING_TOUR10 (King, Nov 14 layout; Nov 23: plain click-through pages): the KAIROS 1.0 feature tour. A note from Josh, ten stops, then the app.
   Forced the first time (the release intro calls it with its host: no close, no Esc); from Settings → "Take the tour" it can be closed any time. */
window.releaseTour = function (host, done, opts) {   // opts.noCar (KING_FLOW2): the car already played before the tour
  const forced = !!host, I = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const STOPS = [
    ["Reese in the app", "Learn from the trader whose model KAIROS is built around.", I('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1.2-3.6 4-5.5 7-5.5s5.8 1.9 7 5.5"/>'),
      [["Reese log", "Every session he traded. Replay it first, then see what he took and how yours compares."], ["His videos", "His breakdowns open right next to the chart."], ["His 1-minute view", "The same timeframe he uses for entries."]], "Learn → Reese log"],
    ["Ghost trades + day recap", "After a replay day, see the trades Reese really took that day, and how yours compare.", I('<path d="M7 20V10a5 5 0 0 1 10 0v10l-2.5-1.8L12 20l-2.5-1.8z"/><circle cx="10" cy="10" r=".8"/><circle cx="14" cy="10" r=".8"/>'),
      [["Reese's real trades", "When the session ends, the trades Reese actually took that day appear on your chart: his entries, exits and notes. If he took one you missed, you'll see it."], ["Day recap", "When a replay day ends: your backtest trades next to your real ones, side by side."]], "Trade → finish a replay day"],
    ["Screenshot → replay", "Saw a chart on Discord or X? Jump straight to that moment.", I('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 15l5-5 4 4 3-3 6 6"/><path d="M15 3v4M13 5h4"/>'),
      [["Paste it", "Ctrl/Cmd+V on the Trade page, or Date picker → From screenshot."], ["KAIROS reads it", "Symbol, date and time, read in your browser. Nothing is uploaded."], ["Replay from there", "The chart loads at that exact candle."]], "Trade → paste a screenshot"],
    ["Your real journal", "Live, backtest and Reese trades in one calendar.", I('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 9h16M9 4v16"/>'),
      [["Calendar of entries", "Tap a day to see its trades; sort by newest, biggest win, best R."], ["Notion, both ways", "Import your Notion journal and send new live trades back."], ["Backups on your computer", "Your journal also lives in a folder you own, plus a file that opens with no site at all."]], "Journal"],
    ["Your vibe", "Make the workspace feel like yours.", I('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a3 3 0 0 0 3-3"/><circle cx="8" cy="11" r="1"/><circle cx="11" cy="7.5" r="1"/><circle cx="15.5" cy="8" r="1"/>'),
      [["Spotify + YouTube", "Music and videos in a pop-out window beside the chart."], ["Themes", "Ivory and Onyx, pixel themes and candle skins."], ["Templates", "Save your chart setup and switch in one click."]], "Settings → Appearance & themes"],
    ["Prop firm mode", "Practice the way your funded account actually scores you.", I('<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>'),
      [["Eval and funded accounts", "Daily loss limit and trailing drawdown, tracked live."], ["LucidFlex sim", "The rules of the firm you trade, built in."], ["Tax", "What to set aside from every payout, worked out for you."]], "Accounts · Tax"],
    ["The crew", "Backtest with your friends instead of alone.", I('<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c.8-3.2 3.2-5 6-5s5.2 1.8 6 5"/><path d="M15 15.3c2.6.2 4.4 1.8 5 4.7"/>'),
      [["Invite", "Bring friends into your dates while you're both on. Not in a session? Pick the dates and invite. It counts like any backtest."], ["1v1", "Same hidden day, highest P&L wins. Every result goes on the leaderboard."], ["Leaderboard, chat, trades, notes", "Who's on, everyone's recent sessions, shared screenshots, the group's notes, and a chat you can style your way."]], "Friends"],
    ["Discipline", "Only take the trades you'd be proud of.", I('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".9"/>'),
      [["A+ only", "A checklist before the click. No setup name, no trade."], ["Risk sizing", "Contracts worked out from your stop and risk."], ["MAE / MFE", "How far each trade went against you and for you, so you set better stops and targets."]], "Trade → order pad"],
    ["Your coach", "An AI coach that knows KAIROS and your journal.", I('<path d="M4 5h16v11H9l-5 4z"/><path d="M8.5 10h.01M12 10h.01M15.5 10h.01"/>'),
      [["Ask anything", "How a feature works, why a trade failed, what to work on next."], ["Coaching from your numbers", "It reads your journal: win rate, R, best and worst setups and times, the leaks you keep repeating."], ["Learns with the group", "Useful patterns it notices get shared, so it gets sharper for everyone."]], "The chat bubble in the sidebar · Help"],   // KING_TOURCOACH (King, Nov 24): coach replaces Level up, which moved to the last card
    ["Training", "A real path from new to consistent.", I('<path d="M3 8l9-4 9 4-9 4z"/><path d="M7 10v5c1.5 1.5 3.2 2 5 2s3.5-.5 5-2v-5"/><path d="M21 8v6"/>'),
      [["Course + guided weeks", "Short lessons, then trade the same week Reese did."], ["Take it or fade it", "Real setups, paused before the entry. Speed run: 10 in 5 minutes."], ["Fix my mistakes", "Daily practice built from the mistakes you tag."]], "Learn"],
    ["The little things", "Small stuff that makes it fun.", I('<path d="M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.8z"/>'),
      [["XP, levels and your profile", "Earned from lessons, drills and clean trades. Avatar frames, banners, titles and badges unlock as you level."], ["Name effects", "Your name shows up in style in chat, Live and the leaderboard."], ["Hotkeys, templates, screenshots", "Press ? for every shortcut, save chart setups, and share a trade card with one click."]], "All over KAIROS"],   // KING_TOURLITTLE
  ];
  // KING_TOURNAME (King, Nov 24): the tour talks to each person by name
  const nm = (((me && me.name) || (user && user.email) || "").split(/[@ ]/)[0] || "").replace(/^./, (c) => c.toUpperCase()), you = nm && !/^(you|demo|guest|trader)$/i.test(nm) ? nm : "";
  const mates = Object.entries(names || {}).filter(([k]) => !(me && k === me.user_id) && k !== "demo").map(([, v]) => String(v || "").split(" ")[0]).filter(Boolean).slice(0, 3);
  const crew = mates.length > 1 ? mates.slice(0, -1).join(", ") + " and " + mates[mates.length - 1] : mates[0] || "your friends";
  const LEAD = you ? [`${you}, this is the trader KAIROS is built around.`, `After a replay day, ${you}, see the trades Reese really took that day and how yours compare.`, `Saw a chart on Discord or X, ${you}? Jump straight to that moment.`,
    `Your journal, ${you}: live, backtest and Reese trades in one calendar.`, `Make the workspace feel like yours, ${you}.`, `Practice the way your funded account actually scores you, ${you}.`, `Backtest with ${crew} instead of alone.`,
    `Only take the trades you'd be proud of, ${you}.`, `An AI coach that knows KAIROS and your journal, ${you}.`, `A real path from new to consistent, ${you}.`, `Small stuff that makes it yours, ${you}.`] : null;
  if (LEAD) STOPS.forEach((st, k) => { if (LEAD[k]) st[1] = LEAD[k]; });
  window.__tourNames = { you: you || "You", mate: mates[0] || "Ben" };
  const N = STOPS.length; let i = 1;   // KING_NONOTE (King, Nov 24): sticky note scrapped everywhere; the tour always starts at stop 1
  if (!document.getElementById("rt-font")) { const l = document.createElement("link"); l.id = "rt-font"; l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Caveat:wght@600&display=swap"; document.head.appendChild(l); }
  const el = document.createElement("div"); el.id = "rtour"; el.className = "rtour"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "KAIROS 1.0 tour");
  document.body.appendChild(el);
  const finishTour = () => { removeEventListener("keydown", key); el.classList.add("out"); setTimeout(() => el.remove(), 380); try { prefs.tourDone = "1.0"; savePrefs(); } catch (e) {} try { done && done(); } catch (e) {} };
  /* KING_TOURORDER (King, Nov 24): the 1.0 intro = note → Frutiger Aero video into orbit → 1.0 title → paywall prank → 10 stops → the drift car, then the app.
     From the intro ("Open KAIROS" on the last page) the full drift-car reveal plays as the finale; from Settings the tour just closes. */
  const close = () => {
    if (!forced || !window.kReveal || el.dataset.car || (opts && opts.noCar)) return finishTour();
    el.dataset.car = "1"; removeEventListener("keydown", key); el.innerHTML = ""; el.classList.add("rtcar");
    let ended = false; const end = () => { if (ended) return; ended = true; setTimeout(finishTour, 1100); };
    kReveal(el, { sound: prefs.sound === false ? null : 1, onEnd: end }); setTimeout(end, 9000);   // safety: never stuck on the car
  };
  const dots = () => `<div class="rtdots" aria-hidden="true">${Array.from({ length: N }, (_, k) => `<i class="${k === i - 1 ? "on" : k < i - 1 ? "past" : ""}"></i>`).join("")}</div>`;
  const draw = (dir) => {
    let body;
    if (i > N) body = `<div class="rtfin"><span class="kmark">K</span><h2>KAIROS 1.0</h2><p>${you ? `That's the tour, ${esc(you)}.` : "That's the tour."} Every stop lives in the app now; this tour is in Settings → Intros &amp; releases whenever you want it again.</p></div><div class="rtnav"><button class="ghost" data-t="b">Back</button><button class="primary rtnext" data-t="x">Open KAIROS</button></div>`;
    else { const [t, lead, ic, items, where] = STOPS[i - 1];
      body = `<div class="rtstep">Stop ${i} of ${N}</div><div class="rthead"><div class="rtart">${ic}</div><div><h2>${t}</h2><p class="rtlead">${lead}</p></div></div>${window.tourDemo ? tourDemo(i) : ""}
        <ul class="rtlist">${items.map(([a, b]) => `<li><b>${a}</b><span>${b}</span></li>`).join("")}</ul><div class="rtwhere">Find it: <b>${where}</b></div>
        <div class="rtnav"><button class="ghost" data-t="b">Back</button>${dots()}<button class="primary rtnext" data-t="n">${i === N ? "Finish" : "Next"}</button></div>`; }
    el.innerHTML = `<div class="rtcard ${dir || ""}${i <= N && STOPS[i - 1] && STOPS[i - 1][0] === "Your vibe" ? " rtvibe" : ""}">${forced ? "" : '<button class="rtx" data-t="x" aria-label="Close the tour">×</button>'}${body}</div>`;
    { const vc = el.querySelector(".rtcard.rtvibe"); if (vc) { const CS = ["#4696ff", "#2bd4a0", "#ff3ea5", "#fecc02", "#20c4f0", "#ff7a59"], tint = (h) => `color-mix(in srgb,${h} 17%,var(--panel,#fff))`; let k = 0;   // KING_VIBEWAVE v2: each wave brings the next colour
      vc.style.setProperty("--vb", tint(CS[0])); vc.addEventListener("animationiteration", (e) => { if (e.animationName !== "vibeSweep") return; vc.style.setProperty("--va", tint(CS[k % CS.length])); k++; vc.style.setProperty("--vb", tint(CS[k % CS.length])); }); } }
    try { el.querySelector(".rtnext").focus({ preventScroll: true }); } catch (e) {}
    try { tone("click"); } catch (e) {}
  };
  const go = (d) => { const j = Math.max(1, Math.min(N + 1, i + d)); if (j === i) return; i = j; draw(d > 0 ? "fwd" : "back"); };
  el.onclick = (e) => { const b = e.target.closest("[data-t]"); if (!b) return; const t = b.dataset.t; if (t === "n") go(1); else if (t === "b") go(-1); else if (t === "x") { if (i > N || !forced) close(); } };
  const key = (e) => { if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); if (i > N) close(); else go(1); } else if (e.key === "ArrowLeft") go(-1); else if (e.key === "Escape" && !forced) close(); };
  addEventListener("keydown", key);
  let sx = null; el.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; }, { passive: true }); el.addEventListener("touchend", (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); });
  draw();
};
if (new URLSearchParams(location.search).has("tour10")) setTimeout(() => releaseTour(null, () => {}), 1500);   // KING_TOUR10 test link: ?tour10 (Settings version)
if (new URLSearchParams(location.search).has("tour10f")) setTimeout(() => { const h = document.createElement("div"); document.body.appendChild(h); releaseTour(h, () => h.remove()); }, 1500);   // KING_TOURORDER test: ?tour10f = the intro version (stops → car)

/* KING_PREFSYNC (King, Nov 28: "make sure data and settings are synced between browser and app for everybody"):
   settings, trades, sessions and journal already live in the account (Supabase). What was missing: a device that stayed open kept its old copy
   and could write it back over changes made on the other device. Now every time KAIROS comes back to the front it checks the account copy,
   and if another device saved something newer it pulls it in and repaints (no reload, nothing lost). */
(() => { let busy = false, lastChk = 0;
  async function pull() { if (DEMO || !user || busy || Date.now() - lastChk < 4000) return; busy = true; lastChk = Date.now();
    try { const { data } = await sb.from("prefs").select("updated_at").maybeSingle(); if (!data || !data.updated_at || !prefsAt || data.updated_at <= prefsAt) return;
      await loadPrefs();
      for (const f of [() => applyTheme(prefs.theme), () => ui2Apply(), () => csApplyAll(), () => gridApply(), () => fillSettings(), () => window.kLang && kLang.apply()]) { try { f(); } catch (e) {} }
      try { toast("Settings updated from your other device"); } catch (e) {}
    } catch (e) {} finally { busy = false; } }
  window.kPrefsPull = pull;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pull(); });
  window.addEventListener("focus", pull); setInterval(() => { if (document.visibilityState === "visible") pull(); }, 60000);
})();

/* KING_FRESHRUN (King, Nov 28: "make a test account that resets every time we use it so we can go through everything 100%"). TEST only.
   Sign-in card -> "Use the fresh test account": the server wipes that account (trades, sessions, settings, profile, chats...) and signs you in,
   then the whole first-open chain runs: KAIROS 1.0 car -> tour -> name -> setup. Start a full run at ?release=1&freshrun=1 (video first). */
(() => { if (!(window.REWIND && REWIND.test)) return; const card = document.querySelector("#auth .authcard"); if (!card || document.getElementById("a-fresh")) return;
  const b = document.createElement("button"); b.id = "a-fresh"; b.type = "button"; b.className = "freshbtn"; b.innerHTML = "Use the fresh test account<span>Resets every time you use it. Test site only.</span>";
  const msg = $("a-msg"); card.insertBefore(b, msg);
  b.onclick = async () => { b.disabled = true; b.firstChild.textContent = "Resetting the test account..."; try {
      const { data, error } = await sb.functions.invoke("fresh-run", { body: {} }); if (error || !data || !data.token_hash) throw new Error((data && data.error) || (error && error.message) || "no answer");
      const v = await sb.auth.verifyOtp({ token_hash: data.token_hash, type: "magiclink" }); if (v.error) throw v.error;
      try { Object.keys(localStorage).filter((k) => /^(kz-|rw-)/.test(k)).forEach((k) => localStorage.removeItem(k)); sessionStorage.removeItem("kz-freshrun"); } catch (e) {}
      location.replace(location.pathname + "?fresh=1");
    } catch (e) { b.disabled = false; b.firstChild.textContent = "Use the fresh test account"; msg.textContent = "Fresh test account: " + (e.message || e); } };
})();

/* KING_FORGOTPW (Nov 28): "Forgot password?" on the sign-in card. Sends a reset link to the email in the box; opening that link brings you
   back here with a box to set a new password. */
(() => { const f = document.getElementById("a-forgot"); if (!f) return;
  f.onclick = async () => { const em = ($("a-email").value || "").trim(), msg = $("a-msg"); if (!/@/.test(em)) { msg.textContent = "Type your email above first, then tap Forgot password."; $("a-email").focus(); return; }
    f.disabled = true; const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname }); f.disabled = false;
    msg.textContent = error ? "Couldn't send the reset email: " + error.message : "Check " + em + " for a link to set a new password."; };
  sb.auth.onAuthStateChange((ev) => { if (ev !== "PASSWORD_RECOVERY") return;
    const ask = () => wideDlg(`<h3>Set a new password</h3><p class="small muted">8 characters or more.</p><input id="pw-new" type="password" autocomplete="new-password" placeholder="New password" style="width:100%">`,
      [{ t: "Save", primary: true, f: async () => { const p = ($("pw-new").value || ""); if (p.length < 8) { toast("At least 8 characters"); return setTimeout(ask, 50); }
          const { error } = await sb.auth.updateUser({ password: p }); if (error) { toast(error.message); return setTimeout(ask, 50); } toast("Password saved. You're signed in."); setTimeout(() => location.replace(location.pathname), 800); } }]);
    setTimeout(ask, 300); });
})();

/* KING_POPCENTER (King, Dec 1: "make sure all pop outs open completely inside the window. just make them open centered"):
   the floating windows (Media, Checklist, Chart settings) open centered and fully inside the window every time; every other
   floating panel (order pad, favorites bar, bot + template pops, rate card) is pulled back inside when it would hang off the edge. */
(() => { const CENTER = ["media", "chk", "chartset"], KEEP = ["botpop", "tplpop", "pad", "favbar", "replaybar", "review"], M = 12;
  const shown = (el) => el && !el.classList.contains("hidden") && !el.classList.contains("popped") && getComputedStyle(el).display !== "none";
  const place = (el, x, y) => { el.style.left = Math.round(x) + "px"; el.style.top = Math.round(y) + "px"; el.style.right = "auto"; el.style.bottom = "auto"; el.style.transform = "none"; };
  function center(el) { if (!shown(el) || (el.id === "media" && prefs.media && prefs.media.big)) return;
    if (el.offsetWidth > innerWidth - 2 * M) el.style.width = innerWidth - 2 * M + "px"; if (el.offsetHeight > innerHeight - 2 * M) el.style.height = innerHeight - 2 * M + "px";
    place(el, (innerWidth - el.offsetWidth) / 2, (innerHeight - el.offsetHeight) / 2);
    if (el.id === "media" && prefs.media) { const r = el.getBoundingClientRect(); prefs.media.x = r.left; prefs.media.y = r.top; } }
  function keep(el) { if (!shown(el) || el.classList.contains("docked")) return; const r = el.getBoundingClientRect(); if (!r.width) return;
    const x = Math.max(M, Math.min(r.left, innerWidth - r.width - M)), y = Math.max(M, Math.min(r.top, innerHeight - r.height - M));
    if (Math.abs(x - r.left) > 1 || Math.abs(y - r.top) > 1) place(el, x, y); }
  window.kCenterPop = center; window.kKeepPop = keep;
  const was = {}; const watch = () => { [...CENTER, ...KEEP].forEach((id) => { const el = document.getElementById(id); if (!el || el._kpc) return; el._kpc = 1; was[id] = shown(el);
      new MutationObserver(() => { const now = shown(el); if (now && !was[id]) requestAnimationFrame(() => (CENTER.includes(id) ? center : keep)(el)); was[id] = now; }).observe(el, { attributes: true, attributeFilter: ["class"] }); }); };
  watch(); setTimeout(watch, 2000); setTimeout(() => KEEP.forEach((id) => keep(document.getElementById(id))), 2500);
  addEventListener("resize", () => [...CENTER, ...KEEP].forEach((id) => keep(document.getElementById(id)))); })();

/* KING_HELPBEHIND (King, Dec 1: "the position helper needs to be in the back and unclickable/hoverable when there's a tool on top of it"):
   the quick-actions button by the latest candle steps behind and ignores the mouse while you drag anything, draw, or a drawing covers it. */
setInterval(() => { const el = document.getElementById("chelp"); if (!el) return; let behind = !!(typeof drag !== "undefined" && drag) || !!(typeof pend !== "undefined" && pend);
  if (!behind) try { const r = el.getBoundingClientRect(), cx = r.left + 12, cy = r.top + 12;
    for (const p of panes) { const R = p.el.getBoundingClientRect(); if (cx < R.left || cx > R.right || cy < R.top || cy > R.bottom) continue; const x = cx - R.left, y = cy - R.top;
      for (const d of drawings) { if (d.pane !== p.i || !d.a || !d.b) continue; const x1 = xOf(p, d.a.t), x2 = xOf(p, d.b.t); if (x1 == null || x2 == null) continue;
        const ys = (d.type === "long" || d.type === "short") ? [d.entry, d.sl, d.tp] : [d.a.p, d.b.p], yy = ys.map((v) => yOf(p, v)).filter((v) => v != null); if (!yy.length) continue;
        if (x >= Math.min(x1, x2) - 14 && x <= Math.max(x1, x2) + 14 && y >= Math.min(...yy) - 14 && y <= Math.max(...yy) + 14) { behind = true; break; } } if (behind) break; } } catch (e) {}
  el.classList.toggle("behind", behind); }, 120);
