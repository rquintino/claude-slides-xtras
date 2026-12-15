// Records the README pictures and the store screenshots from the local mock deck.
//   node scripts/record-media.mjs          -> docs/media/*.png (README) and docs/store/*.png (1280x800)
// Everything shown is synthetic: the "Growing Herbs Indoors" demo deck and made-up run times.
// Dev only: needs Playwright and the test harness.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "../test/e2e/harness.mjs";
import { waitText, waitGone, clickUi, focusDeck } from "../test/e2e/ui.mjs";
import { apng } from "./apng.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MEDIA = join(root, "docs", "media"), STORE = join(root, "docs", "store");
mkdirSync(MEDIA, { recursive: true }); mkdirSync(STORE, { recursive: true });

// Two made-up rehearsals, so the runs table has something to show.
function seedRuns(slides) {
  const day = 24 * 3600 * 1000, base = Date.now() - 2 * day;
  const secs = [[40, 75, 12, 95, 80, 70, 55, 10, 110, 65, 90, 60], [35, 60, 8, 80, 85, 50, 45, 8, 95, 70, 70, 55]];
  return secs.map((list, r) => {
    const run = { start: base + r * day, last: base + r * day, total: 0, short: false, slides: {}, order: [] };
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

async function session({ width, height, scale }) {
  const h = await launch({ viewport: { width, height }, scale });
  const reset = async () => {
    for (const p of h.ctx.pages()) await p.close();
    await h.sw.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.session.clear(); });
  };
  // A deck that is switched on, fully indexed, with the search box closed.
  const ready = async (qs = "", extra = {}) => {
    await reset();
    const probe = await h.open("demo");
    const slides = await probe.deck.evaluate(() => window.deckApi.slides.map(s => ({ id: s.id, t: s.t })));
    await probe.page.close();
    const index = { count: slides.length, slides: {} };
    slides.forEach((s, i) => { index.slides[i + 1] = { id: s.id, title: s.t }; });
    await h.setStorage({ "armed:demo": Date.now(), "deck:demo": index, ...extra(slides) });
    const { page, deck } = await h.open("demo", qs);
    await sleep(900);
    await focusDeck(page, deck);
    return { page, deck, slides };
  };
  return { h, ready, extra: () => ({}) };
}

const shot = (page, clip) => page.screenshot(clip ? { clip, scale: "device" } : { scale: "css" });
const save = (dir, name, buf) => { writeFileSync(join(dir, name), buf); console.log(join(dir, name).slice(root.length + 1), buf.length, "bytes"); };

async function readme() {
  const W = 960, H = 600;
  const { h, ready } = await session({ width: W, height: H, scale: 1 });
  const none = () => ({});
  const corner = { x: W - 480, y: H - 300, width: 480, height: 300 };

  // Search and jump, with the curtain.
  {
    const { page, deck } = await ready("start=30", none);
    const frames = [{ png: await shot(page), ms: 1200 }];
    await page.keyboard.press("Control+e");
    await waitText(page, /Slide 30 of/);
    await page.keyboard.type("water", { delay: 60 });
    await waitText(page, /Watering basil/);
    frames.push({ png: await shot(page), ms: 2200 });
    save(MEDIA, "hero.png", frames[1].png);
    await page.keyboard.press("Enter");
    await sleep(120);
    frames.push({ png: await shot(page), ms: 700 });
    await waitGone(page, /Enter to jump/);
    for (let i = 0; i < 40 && await h.slide(deck) !== 9; i++) await sleep(50);
    await sleep(500);
    frames.push({ png: await shot(page), ms: 2000 });
    save(MEDIA, "search.png", apng(frames));
  }

  // Clock, session plan and pace.
  {
    const { page, deck } = await ready("start=12", none);
    await clickUi(page, deck, ".clock");
    await waitText(page, /Session time/);
    const end = new Date(Date.now() + 25 * 60000);
    await page.keyboard.type(String(end.getHours()).padStart(2, "0") + String(end.getMinutes()).padStart(2, "0"), { delay: 60 });
    const frames = [{ png: await shot(page, corner), ms: 1800 }];
    await page.keyboard.press("Enter");
    await waitText(page, /min left/);
    await sleep(300);
    frames.push({ png: await shot(page, corner), ms: 2600 });
    save(MEDIA, "clock.png", apng(frames));
  }

  // Short version: mark optional, then skip.
  {
    const { page } = await ready("start=3", none);
    await page.keyboard.press("s");
    await waitText(page, /Slide 3 is optional/);
    const frames = [{ png: await shot(page), ms: 2200 }];
    await page.keyboard.press("PageUp");
    await sleep(600);
    await page.keyboard.press("q");
    await waitText(page, /short −1/);
    await sleep(2700);                                    // let the toast fade
    frames.push({ png: await shot(page), ms: 1500 });
    await page.keyboard.press("PageDown");
    await sleep(900);
    frames.push({ png: await shot(page), ms: 2200 });
    save(MEDIA, "short.png", apng(frames));
  }

  // Runs table.
  {
    const { page, deck } = await ready("start=1", slides => ({ "runs:demo": seedRuns(slides) }));
    await page.keyboard.press("Control+e");
    await clickUi(page, deck, "button", "Runs (2)");
    await waitText(page, /Total/);
    await sleep(300);
    save(MEDIA, "runs.png", await shot(page));
  }

  // Image gallery.
  {
    const { page, deck } = await ready("start=9", none);
    const box = await (await deck.frameElement()).boundingBox();
    const r = await deck.evaluate(() => { const b = document.querySelector("figure img").getBoundingClientRect(); return [b.right - 12, b.top + 12]; });
    await page.mouse.move(box.x + r[0] - 120, box.y + r[1] + 120);
    const frames = [{ png: await shot(page), ms: 1000 }];
    await page.mouse.move(box.x + r[0], box.y + r[1], { steps: 8 });
    await sleep(350);
    frames.push({ png: await shot(page), ms: 900 });
    await waitText(page, /1 \/ 2/, 4000);
    await sleep(400);
    frames.push({ png: await shot(page), ms: 2000 });
    await page.keyboard.press("ArrowRight");
    await waitText(page, /2 \/ 2/);
    await sleep(400);
    frames.push({ png: await shot(page), ms: 2000 });
    save(MEDIA, "gallery.png", apng(frames));
  }

  // Wheel: one scroll, one slide.
  {
    const { page, deck } = await ready("start=4", none);
    const box = await (await deck.frameElement()).boundingBox();
    await page.mouse.move(box.x + 200, box.y + 200);
    const frames = [{ png: await shot(page), ms: 1100 }];
    for (const n of [5, 6]) {
      await page.mouse.wheel(0, 120);
      for (let i = 0; i < 40 && await h.slide(deck) !== n; i++) await sleep(50);
      await sleep(500);
      frames.push({ png: await shot(page), ms: 1100 });
    }
    save(MEDIA, "wheel.png", apng(frames));
  }

  // Data controls on the options page.
  {
    await h.setStorage({ "armed:demo": Date.now() });
    const page = await h.ctx.newPage();
    await page.goto(`chrome-extension://${new URL(h.sw.url()).host}/options/options.html`);
    await sleep(500);
    save(MEDIA, "options.png", await page.screenshot({ scale: "css" }));
  }
  await h.close();
}

async function store() {
  const { h, ready } = await session({ width: 1280, height: 800, scale: 1 });
  const none = () => ({});
  {
    const { page } = await ready("start=30", none);
    await page.keyboard.press("Control+e");
    await page.keyboard.type("water");
    await waitText(page, /Watering basil/);
    save(STORE, "1-search.png", await shot(page));
  }
  {
    const { page, deck } = await ready("start=12", none);
    await clickUi(page, deck, ".clock");
    await waitText(page, /Session time/);
    const end = new Date(Date.now() + 25 * 60000);
    await page.keyboard.type(String(end.getHours()).padStart(2, "0") + String(end.getMinutes()).padStart(2, "0"), { delay: 60 });
    await sleep(300);
    save(STORE, "2-clock.png", await shot(page));
  }
  {
    const { page } = await ready("start=3", none);
    await page.keyboard.press("q");
    await page.keyboard.press("s");
    await waitText(page, /Slide 3 is optional/);
    save(STORE, "3-short-version.png", await shot(page));
  }
  {
    const { page, deck } = await ready("start=1", slides => ({ "runs:demo": seedRuns(slides) }));
    await page.keyboard.press("Control+e");
    await clickUi(page, deck, "button", "Runs (2)");
    await waitText(page, /Total/);
    save(STORE, "4-runs.png", await shot(page));
  }
  {
    const { page, deck } = await ready("start=9", none);
    const box = await (await deck.frameElement()).boundingBox();
    const r = await deck.evaluate(() => { const b = document.querySelector("figure img").getBoundingClientRect(); return [b.right - 12, b.top + 12]; });
    await page.mouse.move(box.x + r[0] - 120, box.y + r[1] + 120);
    await page.mouse.move(box.x + r[0], box.y + r[1], { steps: 8 });
    await waitText(page, /1 \/ 2/, 4000);
    await sleep(400);
    save(STORE, "5-gallery.png", await shot(page));
  }
  await h.close();
}

const which = process.argv[2];
if (!which || which === "readme") await readme();
if (!which || which === "store") await store();
