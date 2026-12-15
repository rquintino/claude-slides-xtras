// Records the README demo video from the local mock deck: one take, six presenting problems.
//   node scripts/record-demo.mjs [--music track.m4a] [--drop 9.05]
//     -> dist/demo/demo.mp4 (1920x1080, needs ffmpeg) and dist/demo/poster.png
// --music adds a soundtrack, normalised to about -15 LUFS and faded at both ends.
// --drop is the second in the track where the beat comes in; it is lined up with the
// moment the opening card lifts and the deck appears. No track is part of this repository: use one you have the rights to.
// The video is not committed: upload it by hand where the README marks the spot.
// Everything shown is synthetic: the "Growing Herbs Indoors" demo deck and made-up run times.
// The backdrop, captions, key labels and pointer are drawn by this script on the test page,
// around the deck window, so they cannot be mistaken for the deck or for the extension.
import { mkdirSync, rmSync, renameSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { launch, sleep } from "../test/e2e/harness.mjs";
import { waitText, waitGone, pointAt, clickUi } from "../test/e2e/ui.mjs";

const { values: arg } = parseArgs({ options: { music: { type: "string" }, drop: { type: "string", default: "0" } } });
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "dist", "demo"), RAW = join(OUT, "frames");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(RAW, { recursive: true });
const W = 1920, H = 1080;
// The deck window on the stage. Chapters sit above it, captions in the band below it.
const WIN = { x: 250, y: 92, w: 1420, h: 799, bar: 40 };
const CHAPTERS = ["Find", "Show", "Time", "Shorten", "Scroll", "Review"];

// Two made-up rehearsals, so the runs table has something to show.
function seedRuns(slides) {
  const day = 24 * 3600 * 1000, base = Date.now() - 2 * day;
  const secs = [[40, 75, 12, 95, 80, 70, 55, 10, 110, 65, 90, 60], [35, 60, 8, 80, 85, 50, 45, 8, 95, 70, 70, 55]];
  return secs.map((list, r) => {
    const run = { start: base + r * day, total: 0, short: false, slides: {}, order: [] };
    list.forEach((s, i) => {
      const sl = slides[i];
      run.slides[sl.id] = { n: i + 1, title: sl.t, ms: s * 1000, visits: 1 };
      run.order.push(sl.id);
      run.total += s * 1000;
    });
    run.last = run.end = run.start + run.total;
    return run;
  });
}

// Turns the mock host page into a stage. Runs in the top page only. Everything it adds has
// pointer-events: none, so nothing here takes a click or the focus from the deck.
function installStage([WIN, CHAPTERS]) {
  const ease = "cubic-bezier(.2,.8,.2,1)";
  const css = document.createElement("style");
  css.textContent = `
    html, body { background: #0d1530 !important; overflow: hidden; margin: 0; }
    header { display: none !important; }
    #dm-sky { position: fixed; inset: 0; pointer-events: none;
      background: radial-gradient(ellipse 55% 40% at 78% 96%, rgba(255,170,90,.6), rgba(255,140,80,0) 70%),
                  linear-gradient(180deg, #0b1230 0%, #1b2858 42%, #4e4677 70%, #b8745e 100%); }
    #dm-sun { position: fixed; left: 1400px; top: 860px; width: 260px; height: 260px; border-radius: 50%; pointer-events: none;
      background: radial-gradient(circle, #ffe0aa 0%, #ffb36b 40%, rgba(255,160,90,0) 70%); }
    #dm-hills { position: fixed; left: 0; bottom: 0; width: 100%; height: 340px; pointer-events: none; }
    iframe#artifact { position: fixed !important; left: ${WIN.x}px !important; top: ${WIN.y + WIN.bar}px !important;
      width: ${WIN.w}px !important; height: ${WIN.h - WIN.bar}px !important; z-index: 2; border: 0 !important;
      background: #fff; transition: transform 1s ${ease}, clip-path 1s ${ease}; clip-path: inset(0px 0px 0px 0px round 0 0 14px 14px); }
    #dm-shadow { position: fixed; left: ${WIN.x}px; top: ${WIN.y}px; width: ${WIN.w}px; height: ${WIN.h}px; z-index: 1;
      border-radius: 14px; box-shadow: 0 34px 90px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.1); }
    #dm-bar { position: fixed; left: ${WIN.x}px; top: ${WIN.y}px; width: ${WIN.w}px; height: ${WIN.bar}px; z-index: 2;
      background: #e9ebf0; border-radius: 14px 14px 0 0; display: flex; align-items: center; gap: 9px; padding: 0 18px;
      box-sizing: border-box; font: 500 17px/1 system-ui, sans-serif; color: #50586a; }
    #dm-bar i { width: 13px; height: 13px; border-radius: 50%; display: inline-block; }
    #dm-bar span { margin-left: 16px; }
    #dm-top { position: fixed; left: ${WIN.x}px; width: ${WIN.w}px; top: 0; height: ${WIN.y}px; z-index: 3;
      display: flex; align-items: center; justify-content: space-between; color: #fff; font-family: system-ui, sans-serif; }
    #dm-top b { font-size: 27px; font-weight: 700; }
    #dm-top b em, #dm-card h1 em { font-style: normal; color: #ffb36b; }
    #dm-steps { display: flex; gap: 30px; font-size: 20px; color: rgba(255,255,255,.5); }
    #dm-steps div { display: flex; align-items: center; gap: 10px; transition: color .4s; }
    #dm-steps div::before { content: ""; width: 12px; height: 12px; border-radius: 50%; border: 2px solid currentColor;
      box-sizing: border-box; transition: all .4s; }
    #dm-steps div.done { color: rgba(255,255,255,.75); }
    #dm-steps div.done::before { background: currentColor; }
    #dm-steps div.on { color: #fff; font-weight: 700; }
    #dm-steps div.on::before { background: #ffb36b; border-color: #ffb36b; box-shadow: 0 0 0 6px rgba(255,179,107,.28); }
    #dm-band { position: fixed; left: 0; right: 0; top: ${WIN.y + WIN.h + 22}px; z-index: 3;
      display: flex; flex-direction: column; align-items: center; gap: 12px; font-family: system-ui, sans-serif; }
    #dm-pill { background: #fff; color: #111827; font: 700 38px/1 system-ui, sans-serif; padding: 17px 36px; border-radius: 999px;
      box-shadow: 0 12px 34px rgba(0,0,0,.4); opacity: 0; transform: translateY(16px) scale(.96);
      transition: opacity .3s, transform .5s ${ease}; white-space: nowrap; }
    #dm-pill.on { opacity: 1; transform: none; }
    #dm-sub { color: #fff; font: 500 26px/1.2 system-ui, sans-serif; text-shadow: 0 2px 12px rgba(0,0,0,.7);
      opacity: 0; transition: opacity .4s .15s; white-space: nowrap; }
    #dm-sub.on { opacity: .95; }
    #dm-keys { position: fixed; left: ${WIN.x + WIN.w + 22}px; top: ${WIN.y + WIN.h - 74}px; z-index: 4; display: flex;
      flex-direction: column; align-items: flex-start; gap: 10px; opacity: 0; transform: translateX(-10px);
      transition: opacity .18s, transform .25s ${ease}; }
    #dm-keys.on { opacity: 1; transform: none; }
    #dm-keys div { display: flex; gap: 8px; }
    #dm-keys kbd { background: #fff; color: #111; font: 700 28px/1 system-ui, sans-serif; padding: 13px 16px; border-radius: 11px;
      border: 1px solid #c9ced8; box-shadow: 0 5px 0 #9aa1ae, 0 12px 26px rgba(0,0,0,.45); min-width: 26px; text-align: center; }
    #dm-ptr { position: fixed; left: 0; top: 0; width: 38px; height: 38px; z-index: 6; opacity: 0;
      transition: opacity .3s; margin: -5px 0 0 -6px; filter: drop-shadow(0 3px 4px rgba(0,0,0,.5)); }
    .dm-ripple { position: fixed; width: 20px; height: 20px; margin: -10px 0 0 -10px; border-radius: 50%; z-index: 5;
      border: 3px solid #ffb36b; animation: dm-rip .6s ease-out forwards; }
    @keyframes dm-rip { to { transform: scale(4); opacity: 0; } }
    #dm-card { position: fixed; inset: 0; z-index: 7; color: #fff; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 22px; text-align: center; font-family: system-ui, sans-serif;
      background: radial-gradient(ellipse 70% 50% at 50% 112%, rgba(255,170,90,.55), rgba(255,140,80,0) 70%),
                  linear-gradient(180deg, #0b1230, #25305f); transition: opacity .7s; }
    #dm-card > * { transition: opacity .8s, transform .9s ${ease}; }
    #dm-card.hide { opacity: 0; }
    #dm-card.hide > * { transform: translateY(-20px); }
    #dm-card h1 { font-size: 96px; margin: 0; letter-spacing: -1px; }
    #dm-card p { font-size: 36px; margin: 0; color: #dfe5f2; }
    #dm-card small { font-size: 24px; color: #aeb7cb; margin-top: 30px; }
    #dm-card .row { display: flex; gap: 16px; margin-top: 10px; }
    #dm-card .row span { border: 2px solid rgba(255,255,255,.32); border-radius: 999px; padding: 12px 26px; font-size: 27px; }
    /* Cold open: a moment from a real talk, set like a film subtitle, not a title slide. */
    #dm-card.cold { align-items: flex-start; text-align: left; padding: 0 0 0 230px; gap: 0;
      background: radial-gradient(ellipse 60% 45% at 78% 110%, rgba(255,150,80,.35), rgba(255,140,80,0) 70%), #070b1c; }
    #dm-card.cold .over { font: 600 26px/1 ui-monospace, Menlo, monospace; letter-spacing: 4px; color: #9aa6c4;
      display: flex; align-items: center; gap: 16px; margin-bottom: 44px; animation: dm-up .6s ${ease} both; }
    #dm-card.cold .over i { width: 16px; height: 16px; border-radius: 50%; background: #ff5a4f;
      box-shadow: 0 0 0 6px rgba(255,90,79,.18); animation: dm-blink 1.2s steps(1) infinite; }
    #dm-card.cold .q { font: 700 104px/1.04 system-ui, sans-serif; letter-spacing: -2.5px; max-width: 1400px; margin: 0; }
    #dm-card.cold .q span { display: inline-block; animation: dm-up .55s ${ease} both; }
    #dm-card.cold .ans { font: 500 40px/1.3 system-ui, sans-serif; color: #c9d1e6; margin-top: 46px; animation: dm-up .7s ${ease} both; }
    #dm-card.cold .ans b { color: #ffb36b; font-weight: 700; }
    @keyframes dm-up { from { opacity: 0; transform: translateY(26px); } }
    @keyframes dm-blink { 50% { opacity: .25; } }
    #dm-sky, #dm-sun, #dm-hills, #dm-shadow, #dm-bar, #dm-top, #dm-band, #dm-keys, #dm-ptr, .dm-ripple, #dm-card { pointer-events: none; }`;
  document.head.append(css);

  const div = (id, ...kids) => { const e = document.createElement("div"); if (id) e.id = id; e.append(...kids); return e; };
  const text = (tag, s) => Object.assign(document.createElement(tag), { textContent: s });
  const brand = () => { const b = document.createElement("b"); b.append("Xtras ", text("em", "for Claude Slides")); return b; };
  const NS = "http://www.w3.org/2000/svg";
  const svg = (id, box) => { const s = document.createElementNS(NS, "svg"); s.id = id; s.setAttribute("viewBox", box); return s; };
  const path = (d, attrs) => { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); for (const k in attrs) p.setAttribute(k, attrs[k]); return p; };

  const hills = svg("dm-hills", "0 0 1920 340");
  hills.setAttribute("preserveAspectRatio", "none");
  hills.append(
    path("M0 150 C 260 70 520 100 760 140 S 1240 210 1500 130 S 1800 90 1920 120 V340 H0 Z", { fill: "#3b3667" }),
    path("M0 220 C 300 160 600 190 900 230 S 1500 280 1920 200 V340 H0 Z", { fill: "#242b54" }),
    path("M0 285 C 400 245 800 265 1200 295 S 1700 315 1920 285 V340 H0 Z", { fill: "#141a38" }));
  const bar = div("dm-bar");
  for (const c of ["#ff6159", "#ffbd2e", "#28c941"]) { const i = document.createElement("i"); i.style.background = c; bar.append(i); }
  bar.append(text("span", "Growing Herbs Indoors  ·  a slide deck in a Claude artifact (local test page)"));
  const steps = div("dm-steps", ...CHAPTERS.map(c => text("div", c)));
  const top = div("dm-top", brand(), steps);
  const pill = div("dm-pill"), sub = div("dm-sub");
  const band = div("dm-band", pill, sub);
  const keys = div("dm-keys");
  const card = div("dm-card");
  const ptr = svg("dm-ptr", "0 0 22 22");
  ptr.append(path("M3 2 L3 18 L7.5 14 L10.5 20.5 L13 19.4 L10.1 13 L16 13 Z", { fill: "#111", stroke: "#fff", "stroke-width": "1.4" }));
  document.body.prepend(div("dm-sky"), div("dm-sun"), hills, div("dm-shadow"));
  document.body.append(bar, top, band, keys, card, ptr);
  const frame = document.getElementById("artifact");

  window.dm = {
    chapter(n) { [...steps.children].forEach((s, k) => { s.className = k < n ? "done" : k === n ? "on" : ""; }); },
    say(main, small) {
      const had = pill.classList.contains("on");
      pill.classList.remove("on"); sub.classList.remove("on");
      if (!main) return;
      setTimeout(() => {
        pill.textContent = main; sub.textContent = small || "";
        pill.classList.add("on"); if (small) sub.classList.add("on");
      }, had ? 260 : 0);
    },
    // A list of key groups, e.g. [["Ctrl", "E"]]; one group per row.
    keys(groups) {
      keys.replaceChildren(...groups.map(g => div(null, ...g.map(k => text("kbd", k)))));
      keys.classList.toggle("on", groups.length > 0);
    },
    card(lines, chips, note) {
      const h = document.createElement("h1"); h.append("Xtras ", text("em", "for Claude Slides"));
      const out = [h, ...lines.map(l => text("p", l))];
      if (chips) { const row = div(null, ...chips.map(c => text("span", c))); row.className = "row"; out.push(row); }
      if (note) out.push(text("small", note));
      card.replaceChildren(...out);
      card.className = "";
    },
    // over: small label; quote: words that rise in one by one; ans: [before, highlight, after].
    cold(over, quote, ans, delay) {
      const o = div(null, document.createElement("i"), over); o.className = "over";
      const q = document.createElement("p"); q.className = "q";
      quote.split(" ").forEach((w, k) => { const sp = text("span", w); sp.style.animationDelay = (0.5 + k * 0.11) + "s"; q.append(sp, " "); });
      const a = document.createElement("p"); a.className = "ans"; a.style.animationDelay = delay + "s";
      a.append(ans[0], text("b", ans[1]), ans[2]);
      card.replaceChildren(o, q, a);
      card.className = "cold";
    },
    hideCard() { card.classList.add("hide"); },
    pointer(x, y, show = true) { ptr.style.transform = `translate(${x}px, ${y}px)`; ptr.style.opacity = show ? "1" : "0"; },
    ripple(x, y) {
      const r = document.createElement("div"); r.className = "dm-ripple";
      r.style.left = x + "px"; r.style.top = y + "px";
      document.body.append(r); setTimeout(() => r.remove(), 700);
    },
    // A slow camera push towards (x, y) in page coordinates, inside the window; zoom(1) goes back.
    // The clip keeps the enlarged deck within the window's own edges.
    zoom(s, x, y) {
      const w = WIN.w, hgt = WIN.h - WIN.bar;
      if (s === 1) { frame.style.transform = ""; frame.style.clipPath = "inset(0px 0px 0px 0px round 0 0 14px 14px)"; return; }
      const ox = x - WIN.x, oy = y - WIN.y - WIN.bar;
      frame.style.transformOrigin = `${ox}px ${oy}px`;
      const l = ox - ox / s, t = oy - oy / s, r = w - (ox + (w - ox) / s), b = hgt - (oy + (hgt - oy) / s);
      const k = 14 / s;
      frame.style.clipPath = `inset(${t}px ${r}px ${b}px ${l}px round 0 0 ${k}px ${k}px)`;
      frame.style.transform = `scale(${s})`;
    },
  };
}

const h = await launch({ viewport: { width: W, height: H } });
const probe = await h.open("demo");
const slides = await probe.deck.evaluate(() => window.deckApi.slides.map(s => ({ id: s.id, t: s.t })));
await probe.page.close();
const index = { count: slides.length, slides: {} };
slides.forEach((s, i) => { index.slides[i + 1] = { id: s.id, title: s.t }; });
await h.setStorage({ "armed:demo": Date.now(), "deck:demo": index, "runs:demo": seedRuns(slides) });

const { page, deck } = await h.open("demo", "start=30");
await page.evaluate(installStage, [WIN, CHAPTERS]);
await page.evaluate(() => dm.cold("PRESENTING · SLIDE 30 OF 41", "“Can you go back to the basil slide?”",
  ["It is on slide ", "9", ". Paging back means 21 slides on the big screen."], 2.3));
await sleep(1500);                                        // the deck settles into its new window size

// Previews live only in the tab's memory, so index the deck once before filming,
// hidden behind the opening card (which lets clicks through while it does).
{
  await page.evaluate(() => { document.getElementById("dm-card").style.pointerEvents = "none"; });
  const b = await (await deck.frameElement()).boundingBox();
  await page.mouse.click(b.x + 70, b.y + b.height - 70);
  await page.keyboard.press("Control+e");
  await waitText(page, /Slide 30 of/);
  await clickUi(page, deck, "button", "Re-index");        // the seeded index is complete, so the button reads Re-index
  await waitText(page, /Indexed 41 slides/, 120000);
  await page.keyboard.press("Escape");
  await waitGone(page, /Enter to jump/);
  await waitGone(page, /Indexed 41 slides/, 15000);
  await sleep(1500);                                      // the preview of slide 30 is taken again
  await page.evaluate(() => { document.getElementById("dm-card").style.pointerEvents = ""; });
}

// Frames come straight from the compositor, each with its own timestamp.
const cdp = await page.context().newCDPSession(page);
const frames = [];
cdp.on("Page.screencastFrame", f => {
  const file = join(RAW, String(frames.length).padStart(6, "0") + ".jpg");
  writeFileSync(file, Buffer.from(f.data, "base64"));
  frames.push({ file, t: f.metadata.timestamp });
  cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
});
const t0 = Date.now() / 1000;
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
const at = () => Date.now() / 1000 - t0;

const say = (t, s) => page.evaluate(([t, s]) => dm.say(t, s), [t, s || ""]);
const chapter = n => page.evaluate(n => dm.chapter(n), n);
const showKeys = (...groups) => page.evaluate(g => dm.keys(g), groups).catch(() => {});
const pointer = show => page.evaluate(([x, y, s]) => dm.pointer(x, y, s), [px, py, show]);
let px = WIN.x + WIN.w / 2, py = WIN.y + WIN.h - 120;
async function moveTo(x, y, ms = 700) {
  const n = Math.max(1, Math.round(ms / 25)), fx = px, fy = py;
  for (let i = 1; i <= n; i++) {
    const k = i / n, e = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
    const cx = fx + (x - fx) * e, cy = fy + (y - fy) * e;
    await page.mouse.move(cx, cy);
    await page.evaluate(([a, b]) => dm.pointer(a, b), [cx, cy]);
    await sleep(25);
  }
  px = x; py = y;
}
async function click() { await page.evaluate(([x, y]) => dm.ripple(x, y), [px, py]); await page.mouse.click(px, py); }
async function press(key, label, hold = 800) {
  showKeys(label || [key]);
  await page.keyboard.press(key);
  await sleep(hold);
  await showKeys();
}
const zoom = (s, x = 0, y = 0) => page.evaluate(([s, x, y]) => dm.zoom(s, x, y), [s, x, y]);
async function waitSlide(n) {
  for (let i = 0; i < 80 && await h.slide(deck) !== n; i++) await sleep(50);
  if (await h.slide(deck) !== n) throw new Error("not on slide " + n);
}
const deckBox = await (await deck.frameElement()).boundingBox();
const focusDeck = async () => { await moveTo(deckBox.x + 70, deckBox.y + deckBox.height - 70, 450); await page.mouse.click(px, py); };

// Cold open, then the stage opens on the beat.
await sleep(2700);
const reveal = at();
await page.evaluate(() => dm.hideCard());
await sleep(700);
await pointer(true);
await focusDeck();

// 1. Find.
await chapter(0);
await say("Press Ctrl+E to search the deck", "By title or slide number, from any slide.");
await sleep(2400);
await press("Control+e", ["Ctrl", "E"], 600);
await waitText(page, /Slide 30 of/);
await sleep(300);
await showKeys(["b", "a", "s", "i", "l"]);
await page.keyboard.type("basil", { delay: 150 });
await waitText(page, /Watering basil/);
await sleep(400);
await showKeys();
await say("Previews show which slide is which", "Copied from the slides, kept in this tab’s memory only.");
await sleep(2600);
await say("Type a few letters. Press Enter.", "A dark curtain hides the slides flying past.");
await sleep(1500);
await press("Enter", ["Enter"], 600);
await waitSlide(9);
await sleep(1900);

// 2. Show.
await chapter(1);
await say("“I can’t see that from the back”", "Rest the pointer on an image’s corner. It opens large.");
const r = await deck.evaluate(() => { const b = document.querySelector("figure img").getBoundingClientRect(); return [b.right - 12, b.top + 12]; });
await moveTo(deckBox.x + r[0] - 170, deckBox.y + r[1] + 160, 700);
await sleep(500);
await moveTo(deckBox.x + r[0], deckBox.y + r[1], 700);
await waitText(page, /1 \/ 2/, 4000);
await sleep(1700);
await press("ArrowRight", ["→"], 600);
await waitText(page, /2 \/ 2/);
await sleep(1600);
await press("Escape", ["Esc"], 500);
await sleep(400);

// 3. Time.
await chapter(2);
await say("“Am I running over?”", "Click the clock. Type when your slot ends.");
const clock = await pointAt(page, deck, ".clock");
await moveTo(clock.x, clock.y, 800);
await sleep(250);
await click();
await waitText(page, /Session time/);
const end = new Date(Date.now() + 25 * 60000);
const hhmm = String(end.getHours()).padStart(2, "0") + String(end.getMinutes()).padStart(2, "0");
await showKeys([...hhmm]);
await page.keyboard.type(hhmm, { delay: 170 });
await sleep(400);
await press("Enter", ["Enter"], 600);
await waitText(page, /min left/);
await moveTo(clock.x - 340, clock.y - 240, 450);
await pointer(false);
await say("Minutes left, and whether you are ahead or behind", "It stays in the corner while you talk.");
await zoom(2.1, WIN.x + WIN.w - 2, WIN.y + WIN.h - 2);     // anchored on the corner, so the clock stays whole
await sleep(3300);
await zoom(1);
await sleep(1000);
await pointer(true);

// 4. Shorten.
await focusDeck();
await chapter(3);
await say("“We’re ten minutes behind”", "Press S on slides you can drop. Q turns on the short version.");
await sleep(600);
await press("PageDown", ["PgDn"], 600);
await waitSlide(10);
await press("s", ["S"], 700);
await waitText(page, /optional/);
await sleep(1100);
await press("PageUp", ["PgUp"], 600);
await waitSlide(9);
await press("q", ["Q"], 700);
await waitText(page, /short/);
await say("The short version passes over them", "Slide 10 is optional, so the next slide is 11.");
await sleep(1300);
await press("PageDown", ["PgDn"], 600);
await waitSlide(11);
await sleep(1500);

// 5. Scroll.
await chapter(4);
await say("No clicker? Use the mouse wheel.", "One turn, one slide. No racing ahead by accident.");
await moveTo(deckBox.x + deckBox.width / 2, deckBox.y + deckBox.height / 2, 600);
for (const n of [12, 13]) {
  await showKeys(["Wheel ↓"]);
  await page.mouse.wheel(0, 120);
  await waitSlide(n);
  await sleep(1300);
}
await showKeys();

// 6. Review.
await chapter(5);
await say("“Where did the time go?”", "Press T to time a rehearsal. Compare runs, copy a CSV.");
await press("Control+e", ["Ctrl", "E"], 600);
await waitText(page, /Runs \(/);
const runs = await pointAt(page, deck, "button", "Runs (");
await moveTo(runs.x, runs.y, 800);
await sleep(250);
await click();
await waitText(page, /Total/);
await moveTo(runs.x + 280, runs.y + 170, 450);
await pointer(false);
await say("Time per slide, for every rehearsal", "Kept in your browser. Nothing leaves it.");
await sleep(4300);
await press("Escape", ["Esc"], 500);

// End card.
await say("");
await chapter(6);
await page.evaluate(() => dm.card(["Find, show, time, shorten, scroll and review."],
  ["Beta", "One permission: storage", "No network requests", "Open source · MIT"],
  "Unofficial. Not made by or affiliated with Anthropic."));
await sleep(4500);
const length = at();
await cdp.send("Page.stopScreencast");
await sleep(200);
await page.close();
await h.close();

// Frames to a 30 fps video: each frame lasts until the next one arrives.
if (frames.length < 10) throw new Error("too few frames captured: " + frames.length);
const list = [];
frames.forEach((f, i) => {
  const next = i + 1 < frames.length ? frames[i + 1].t : t0 + length;
  list.push(`file '${f.file}'`, `duration ${Math.max(0.001, next - f.t).toFixed(4)}`);
});
list.push(`file '${frames[frames.length - 1].file}'`);
const listFile = join(OUT, "frames.txt");
writeFileSync(listFile, list.join("\n") + "\n");
const lead = Math.max(0, frames[0].t - t0);               // time before the first frame arrived
const silent = join(OUT, "video.mp4"), mp4 = join(OUT, "demo.mp4");
execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", listFile,
  "-vf", `tpad=start_duration=${lead.toFixed(3)}:start_mode=clone,fps=30,format=yuv420p`,
  "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-movflags", "+faststart", silent]);

if (arg.music) {
  // The beat comes in as the opening card lifts. Fade in and out, then normalise loudness.
  const offset = Math.max(0, Number(arg.drop) - reveal), fadeOut = 3;
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", silent, "-ss", offset.toFixed(3), "-i", resolve(arg.music),
    "-filter_complex", `[1:a]atrim=0:${length.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.6,` +
      `afade=t=out:st=${(length - fadeOut).toFixed(3)}:d=${fadeOut},loudnorm=I=-15:TP=-1.5:LRA=11,aresample=48000[a]`,
    "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", mp4]);
  rmSync(silent);
} else {
  renameSync(silent, mp4);
}
execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", (reveal + 5).toFixed(2), "-i", mp4, "-frames:v", "1", join(OUT, "poster.png")]);
rmSync(RAW, { recursive: true, force: true });
rmSync(listFile);
console.log("dist/demo/demo.mp4", Math.round(length), "s,", frames.length, "frames,", arg.music ? "with music" : "silent");
