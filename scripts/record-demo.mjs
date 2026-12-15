// Records the README demo video from the local mock deck: one take, every feature, with captions.
//   node scripts/record-demo.mjs   -> dist/demo/demo.mp4 (needs ffmpeg) and dist/demo/poster.png
// The video is not committed: upload it by hand where the README marks the spot.
// Everything shown is synthetic: the "Growing Herbs Indoors" demo deck and made-up run times.
// Captions, key labels and the pointer are drawn by this script on the test page, not by the extension.
import { mkdirSync, rmSync, renameSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { launch, sleep } from "../test/e2e/harness.mjs";
import { waitText, pointAt } from "../test/e2e/ui.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "dist", "demo"), RAW = join(OUT, "raw");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(RAW, { recursive: true });
const W = 1280, H = 720;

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

// Drawn on the top page only. pointer-events: none, so nothing here takes a click or the focus.
function installOverlay() {
  const css = document.createElement("style");
  css.textContent = `
    #dm-cap { position: fixed; left: 50%; top: 14px; transform: translateX(-50%); z-index: 2147483647; pointer-events: none;
      background: rgba(12,16,20,.92); color: #fff; font: 600 26px/1.3 system-ui, sans-serif; padding: 12px 26px; border-radius: 14px;
      box-shadow: 0 6px 24px rgba(0,0,0,.35); opacity: 0; transition: opacity .35s; white-space: nowrap; }
    #dm-cap small { display: block; font-weight: 400; font-size: 19px; color: #c9d4dc; }
    #dm-keys { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); z-index: 2147483647; pointer-events: none;
      display: flex; gap: 10px; opacity: 0; transition: opacity .2s; }
    #dm-keys kbd { background: #fff; color: #111; font: 700 24px/1 system-ui, sans-serif; padding: 12px 18px; border-radius: 10px;
      border: 1px solid #bbb; box-shadow: 0 4px 0 #999, 0 8px 20px rgba(0,0,0,.35); }
    #dm-ptr { position: fixed; left: 0; top: 0; width: 22px; height: 22px; z-index: 2147483647; pointer-events: none; opacity: 0;
      transition: opacity .3s; margin: -3px 0 0 -3px; }
    #dm-card { position: fixed; inset: 0; z-index: 2147483646; pointer-events: none; background: #0c1014; color: #fff;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; text-align: center;
      font-family: system-ui, sans-serif; transition: opacity .6s; }
    header { display: none !important; } iframe#artifact { top: 0 !important; height: 100% !important; }
    #dm-card h1 { font-size: 56px; margin: 0; } #dm-card p { font-size: 26px; margin: 0; color: #c9d4dc; }`;
  document.head.append(css);
  const cap = Object.assign(document.createElement("div"), { id: "dm-cap" });
  const keys = Object.assign(document.createElement("div"), { id: "dm-keys" });
  const card = Object.assign(document.createElement("div"), { id: "dm-card" });
  const ptr = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  ptr.id = "dm-ptr"; ptr.setAttribute("viewBox", "0 0 22 22");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M3 2 L3 18 L7.5 14 L10.5 20.5 L13 19.4 L10.1 13 L16 13 Z");
  path.setAttribute("fill", "#111"); path.setAttribute("stroke", "#fff"); path.setAttribute("stroke-width", "1.5");
  ptr.append(path);
  document.body.append(cap, keys, card, ptr);
  window.dm = {
    caption(title, sub) {
      cap.replaceChildren(document.createTextNode(title));
      if (sub) { const s = document.createElement("small"); s.textContent = sub; cap.append(s); }
      cap.style.opacity = title ? "1" : "0";
    },
    keys(list) {
      keys.replaceChildren(...list.map(k => Object.assign(document.createElement("kbd"), { textContent: k })));
      keys.style.opacity = list.length ? "1" : "0";
    },
    card(title, lines) {
      const h = document.createElement("h1"); h.textContent = title;
      card.replaceChildren(h, ...lines.map(l => Object.assign(document.createElement("p"), { textContent: l })));
      card.style.opacity = "1";
    },
    hideCard() { card.style.opacity = "0"; },
    pointer(x, y, show = true) { ptr.style.transform = `translate(${x}px, ${y}px)`; ptr.style.opacity = show ? "1" : "0"; },
  };
}

const h = await launch({ viewport: { width: W, height: H }, recordVideo: { dir: RAW, size: { width: W, height: H } } });
const probe = await h.open("demo");
const slides = await probe.deck.evaluate(() => window.deckApi.slides.map(s => ({ id: s.id, t: s.t })));
await probe.page.close();
const index = { count: slides.length, slides: {} };
slides.forEach((s, i) => { index.slides[i + 1] = { id: s.id, title: s.t }; });
await h.setStorage({ "armed:demo": Date.now(), "deck:demo": index, "runs:demo": seedRuns(slides) });

const t0 = Date.now();
const { page, deck } = await h.open("demo", "start=30");
await page.evaluate(installOverlay);
await page.evaluate(() => dm.card("Xtras for Claude Slides", ["Presenter tools for slide decks in Claude artifacts", "Unofficial. Not made by or affiliated with Anthropic."]));
await sleep(400);
const start = (Date.now() - t0) / 1000;                   // trim the page load from the video
await sleep(1200);

const caption = (t, s) => page.evaluate(([t, s]) => dm.caption(t, s), [t, s || ""]);
const keys = async (list, ms = 900) => { await page.evaluate(l => dm.keys(l), list); if (ms) { await sleep(ms); await page.evaluate(() => dm.keys([])); } };
let px = W / 2, py = H / 2 + 120;
async function moveTo(x, y, ms = 700) {
  const steps = Math.max(1, Math.round(ms / 30));
  for (let i = 1; i <= steps; i++) {
    const k = i / steps, e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    const cx = px + (x - px) * e, cy = py + (y - py) * e;
    await page.mouse.move(cx, cy);
    await page.evaluate(([a, b]) => dm.pointer(a, b), [cx, cy]);
    await sleep(30);
  }
  px = x; py = y;
}
const press = async (key, label) => { page.evaluate(l => dm.keys(l), label || [key]).catch(() => {}); await page.keyboard.press(key); await sleep(900); await page.evaluate(() => dm.keys([])); };
const deckBox = await (await deck.frameElement()).boundingBox();
const focusDeck = async () => { await moveTo(deckBox.x + 40, deckBox.y + deckBox.height - 40, 500); await page.mouse.click(px, py); };

await page.evaluate(() => dm.pointer(0, 0, false));
await page.evaluate(() => dm.hideCard());
await sleep(700);
await page.evaluate(([x, y]) => dm.pointer(x, y), [px, py]);
await focusDeck();

// 1. Search and jump.
await caption("Someone asks about the basil slide", "You are on slide 30. Find it without paging back.");
await sleep(1800);
await press("Control+e", ["Ctrl", "E"]);
await waitText(page, /Slide 30 of/);
await sleep(400);
await page.evaluate(() => dm.keys(["basil"]));
await page.keyboard.type("basil", { delay: 140 });
await waitText(page, /Watering basil/);
await sleep(1600);
await page.evaluate(() => dm.keys([]));
await caption("Enter jumps there behind a curtain", "The room does not watch 21 slides flash past.");
await press("Enter");
for (let i = 0; i < 60 && await h.slide(deck) !== 9; i++) await sleep(50);
if (await h.slide(deck) !== 9) throw new Error("the jump did not reach slide 9");
await sleep(2200);

// 2. Image gallery.
await caption("Show a picture big", "Rest the pointer on the corner of an image. Arrow keys move between images.");
const r = await deck.evaluate(() => { const b = document.querySelector("figure img").getBoundingClientRect(); return [b.right - 12, b.top + 12]; });
await moveTo(deckBox.x + r[0] - 140, deckBox.y + r[1] + 140, 700);
await sleep(500);
await moveTo(deckBox.x + r[0], deckBox.y + r[1], 700);
await waitText(page, /1 \/ 2/, 4000);
await sleep(1800);
await press("ArrowRight", ["→"]);
await waitText(page, /2 \/ 2/);
await sleep(1600);
await press("Escape", ["Esc"]);
await sleep(600);

// 3. Clock and session plan.
await caption("Am I on time?", "Click the clock, type when the session ends. It shows minutes left and your pace.");
const clock = await pointAt(page, deck, ".clock");
await moveTo(clock.x, clock.y, 900);
await sleep(300);
await page.mouse.click(px, py);
await waitText(page, /Session time/);
const end = new Date(Date.now() + 25 * 60000);
const hhmm = String(end.getHours()).padStart(2, "0") + String(end.getMinutes()).padStart(2, "0");
await page.evaluate(t => dm.keys([t.slice(0, 2) + ":" + t.slice(2)]), hhmm);
await page.keyboard.type(hhmm, { delay: 160 });
await sleep(600);
await press("Enter");
await waitText(page, /min left/);
await moveTo(clock.x - 260, clock.y - 160, 600);
await sleep(2600);

// 4. Short version.
await focusDeck();
await caption("Running late? Mark slides as optional", "S marks the current slide. Q turns the short version on and off.");
await press("PageDown");
await sleep(500);
await press("s", ["S"]);
await waitText(page, /optional/);
await sleep(1500);
await press("PageUp");
await press("q", ["Q"]);
await waitText(page, /short/);
await sleep(1200);
await caption("The short version skips them", "Slide 10 is optional, so the next slide is 11.");
await sleep(800);
await press("PageDown");
await sleep(1800);

// 5. Wheel.
await caption("One wheel turn, one slide", "Scroll through the deck at your own pace.");
await moveTo(deckBox.x + deckBox.width / 2, deckBox.y + deckBox.height / 2, 600);
for (const n of [12, 13]) {
  await page.mouse.wheel(0, 120);
  for (let i = 0; i < 40 && await h.slide(deck) !== n; i++) await sleep(50);
  await sleep(1100);
}

// 6. Runs.
await caption("After the talk: how long each part took", "Every rehearsal is saved on your computer. Compare runs, export a CSV.");
await press("Control+e", ["Ctrl", "E"]);
await waitText(page, /Runs \(/);
const runs = await pointAt(page, deck, "button", "Runs (");
await moveTo(runs.x, runs.y, 900);
await sleep(300);
await page.mouse.click(px, py);
await waitText(page, /Total/);
await moveTo(runs.x + 200, runs.y + 120, 600);
await sleep(3800);
await press("Escape", ["Esc"]);

// End card.
await caption("");
await page.evaluate(() => { dm.pointer(0, 0, false); dm.card("Xtras for Claude Slides", ["One permission: storage. No network requests. Open source, MIT."]); });
await sleep(3200);
const length = (Date.now() - t0) / 1000 - start;

const video = page.video();
await page.close();
const webm = await video.path();
await h.close();

const mp4 = join(OUT, "demo.mp4");
execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", start.toFixed(2), "-i", webm, "-t", length.toFixed(2),
  "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", mp4]);
execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", "9", "-i", mp4, "-frames:v", "1", join(OUT, "poster.png")]);
rmSync(RAW, { recursive: true, force: true });
console.log("dist/demo/demo.mp4", Math.round(length), "s");
