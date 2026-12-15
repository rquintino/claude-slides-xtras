// Each presenter feature, driven with real (trusted) keys, clicks and wheel events,
// against the local mock deck. One browser for the file; storage is cleared per test.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { launch, sleep } from "./harness.mjs";
import { uiText, waitText, waitGone, clickUi, focusDeck, uiEval } from "./ui.mjs";

let h;
before(async () => { h = await launch(); });
after(async () => { await h?.close(); });
beforeEach(async () => {
  for (const p of h.ctx.pages()) await p.close();
  await h.sw.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.session.clear(); });
});

const waitSlide = async (deck, n, ms = 5000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (await h.slide(deck) === n) return; await sleep(50); }
  assert.equal(await h.slide(deck), n, "slide");
};
// Open a deck, click it and press Ctrl+E: search opens and the deck is switched on.
async function armed(qs = "", slug = "demo") {
  const { page, deck } = await h.open(slug, qs);
  await sleep(600);
  await focusDeck(page, deck);
  await page.keyboard.press("Control+e");
  await waitText(page, /Search|Slide \d+ of \d+/);
  return { page, deck };
}
async function closeSearch(page) {
  await page.keyboard.press("Escape");
  await waitGone(page, /Enter to jump/);
}
const local = () => h.storage("local");
async function waitStored(pred, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (pred(await local())) return;
  throw new Error("storage did not reach the expected state");
}
const pageXY = async (deck, fn) => {
  const box = await (await deck.frameElement()).boundingBox();
  const r = await deck.evaluate(fn);
  return { x: box.x + r[0], y: box.y + r[1] };
};

test("nothing is saved until Ctrl+E switches the deck on", async () => {
  const { page, deck } = await h.open("demo");
  await sleep(600);
  await focusDeck(page, deck);
  await page.keyboard.press("PageDown");
  await waitSlide(deck, 2);
  await page.mouse.wheel(0, 300);                     // not switched on: the wheel is left alone
  await sleep(500);
  assert.equal(await h.slide(deck), 2);
  assert.deepEqual(Object.keys(await local()).filter(k => k !== "hk"), []);
  await page.keyboard.press("Control+e");
  await waitText(page, /Slide 2 of 41/);
  const after = await local();
  assert.ok(after["armed:demo"], "armed:demo is set");
});

test("type a number and Enter jumps there", async () => {
  const { page, deck } = await armed();
  await page.keyboard.type("16");
  await page.keyboard.press("Enter");
  await waitSlide(deck, 16);
  await waitGone(page, /Enter to jump/);
});

test("Ctrl+E on the chat page opens search in the deck, and jumping works", async () => {
  const { page, deck } = await h.open("demo");
  await sleep(600);
  await page.mouse.click(300, 20);                    // the chat page header, outside the artifact
  await page.keyboard.press("Control+e");
  await waitText(page, /Slide \d+ of 41/);
  await page.keyboard.type("16");
  await page.keyboard.press("Enter");
  await waitSlide(deck, 16);
  await waitGone(page, /Enter to jump/);
  assert.equal(await deck.evaluate(() => document.hasFocus()), true, "the deck frame has the focus");
});

test("index all slides, then search by words", async () => {
  const { page, deck } = await armed("start=5");
  await clickUi(page, deck, "button", "Index all slides");
  await waitText(page, /Indexed 41 slides/, 30000);
  await waitSlide(deck, 5);                           // back where it started
  assert.equal(Object.keys((await local())["deck:demo"].slides).length, 41);
  await focusDeck(page, deck);
  await page.keyboard.press("Control+e");
  await page.keyboard.type("basil");
  const text = await waitText(page, /Watering basil/);
  assert.match(text, /\b16\b[^]*Basil/);
  await page.keyboard.press("Enter");
  await waitSlide(deck, 9);
});

// What the preview grid shows, read from our shadow root.
const tiles = page => uiEval(page, function () {
  const pv = this.querySelector(".pv");
  if (!pv) return null;
  return { hidden: pv.hidden, tiles: pv.children.length, pics: pv.querySelectorAll(".tile .pic").length,
           rows: this.querySelectorAll(".list .row").length,
           have: [...pv.querySelectorAll(".tile")].filter(t => t.querySelector(".pic")).map(t => t.querySelector(".tn").textContent),
           imgs: [...pv.querySelectorAll(".pic img")].map(i => i.getAttribute("src").slice(0, 15)) };
});

test("indexing keeps a preview of each slide in memory, shown beside the results", async () => {
  const { page, deck } = await armed("start=3");
  await clickUi(page, deck, "button", "Index all slides");
  await waitText(page, /Indexed 41 slides/, 60000);
  await waitSlide(deck, 3);
  await focusDeck(page, deck);
  await page.keyboard.press("Control+e");
  await waitText(page, /Enter to jump/);
  let t = await tiles(page);
  assert.equal(t.hidden, false, "the grid shows");
  assert.equal(t.pics, 41, "one preview per slide");
  // Slide 28 holds a video: its preview is the frame on screen, or a box with a play mark. Never a video.
  await page.keyboard.type("28");
  await sleep(300);
  const v = await uiEval(page, function () {
    const pic = this.querySelector(".pv .tile .pic");
    return pic && { video: pic.querySelectorAll("video").length, mark: pic.textContent.includes("\u25B6"),
                    frame: [...pic.querySelectorAll("img")].some(i => i.getAttribute("src").startsWith("data:image/")) };
  });
  assert.ok(v, "slide 28 has a preview");
  assert.equal(v.video, 0, "no video element in a preview");
  assert.ok(v.mark || v.frame, "the video shows as its frame or a play mark");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("basil");
  await sleep(300);
  t = await tiles(page);
  assert.equal(t.tiles, t.rows, "one tile per result, in the same order");
  assert.ok(t.imgs.length > 0 && t.imgs.every(s => s.startsWith("data:image/")), "pictures are redrawn copies, not links");
  // Nothing about the previews is saved anywhere.
  const saved = JSON.stringify(await local()) + JSON.stringify(await h.storage("session"));
  assert.ok(!/data:image|preview|thumb/i.test(saved), "no preview in storage");
  await clickUi(page, deck, ".tile .tn", "16");        // the number badge of slide 16 (Basil)
  await waitSlide(deck, 16);
});

test("a slide that was shown gets a preview without indexing", async () => {
  const { page, deck } = await armed("start=2");
  await sleep(2500);                                   // a preview is taken once the slide has settled
  await page.keyboard.press("Escape");
  await waitGone(page, /Enter to jump/);
  await focusDeck(page, deck);
  await page.keyboard.press("PageDown");
  await waitSlide(deck, 3);
  await sleep(2500);
  await page.keyboard.press("Control+e");
  await waitText(page, /Enter to jump/);
  const t = await tiles(page);
  assert.equal(t.hidden, false, JSON.stringify(t));
  assert.deepEqual(t.have, ["2", "3"], "previews of the slides shown so far: " + JSON.stringify(t.have));
});

test("the panel buttons work from the keyboard", async () => {
  const { page, deck } = await armed();
  await page.keyboard.press("Tab");                   // from the box to the first button: Index all slides
  await page.keyboard.press("Enter");
  await waitText(page, /Indexing slide|Indexed 41 slides/, 10000);
  await waitText(page, /Indexed 41 slides/, 30000);
  await waitSlide(deck, 1);
});

test("a deck that ignores scripted keys gets a clear message", async () => {
  const { page, deck } = await armed("deaf=1");
  await page.keyboard.type("20");
  await page.keyboard.press("Enter");
  await waitText(page, /did not respond to scripted keys/, 8000);
  assert.equal(await h.slide(deck), 1);
});

test("clock and progress bar show only in presenter mode", async () => {
  const { page, deck } = await armed("mode=edit");
  await closeSearch(page);
  await sleep(300);
  assert.doesNotMatch(await uiText(page), /\d\d:\d\d/);
  await focusDeck(page, deck);
  await page.keyboard.press("m");                     // the mock deck's own key for presenter mode
  await waitText(page, /\d\d:\d\d/);
  await page.keyboard.press("m");
  await waitGone(page, /\d\d:\d\d/);
});

test("set a session end time and see time left and pace", async () => {
  const { page, deck } = await armed();
  await closeSearch(page);
  await waitText(page, /\d\d:\d\d/);
  await clickUi(page, deck, ".clock");
  await waitText(page, /Session time/);
  const end = new Date(Date.now() + 30 * 60000);
  const hhmm = String(end.getHours()).padStart(2, "0") + String(end.getMinutes()).padStart(2, "0");
  await page.keyboard.type(hhmm);                     // the End field has focus
  await page.keyboard.press("Enter");
  const text = await waitText(page, /min left/);
  assert.match(text, /on time|ahead|behind/);
  assert.ok((await local())["plan:demo"], "plan saved");
  assert.equal(await h.slide(deck), 1, "typing a time did not move the deck");
});

test("short version: S marks a slide optional, Q skips optional slides", async () => {
  const { page, deck } = await armed("start=3");
  await closeSearch(page);
  await page.keyboard.press("s");
  await waitText(page, /Slide 3 is optional/);
  assert.equal((await local())["skip:demo"].length, 1);
  await page.keyboard.press("PageUp");
  await waitSlide(deck, 2);
  await page.keyboard.press("q");
  await waitText(page, /short −1/);
  await page.keyboard.press("PageDown");
  await waitSlide(deck, 4);                           // 3 is skipped
  await page.keyboard.press("PageUp");
  await waitSlide(deck, 2);
  await page.keyboard.press("q");                     // back to the full deck
  await waitGone(page, /short −1/);
  await page.keyboard.press("PageDown");
  await waitSlide(deck, 3);
});

test("track mode saves a run with time per slide", async () => {
  const { page, deck } = await armed();
  await closeSearch(page);
  await page.keyboard.press("t");
  await waitStored(v => v["track:demo"]);
  for (let i = 0; i < 3; i++) { await sleep(4000); await page.keyboard.press("PageDown"); }
  await sleep(1200);
  await page.keyboard.press("t");
  await waitStored(v => !v["track:demo"] && v["runs:demo"]);
  const runs = (await local())["runs:demo"];
  assert.equal(runs.length, 1);
  const slides = Object.values(runs[0].slides);
  assert.ok(slides.length >= 3, "three or more slides timed");
  assert.ok(runs[0].total >= 10000);
  await page.keyboard.press("Control+e");
  await clickUi(page, deck, "button", "Runs (1)");
  const text = await waitText(page, /Total/);
  assert.match(text, /What we will cover/, "a timed slide is listed by title");
  await clickUi(page, deck, "button", "Copy CSV");
  await waitText(page, /Copied 1 runs as CSV|Press Ctrl\+C to copy the CSV/);
});

test("a reload keeps the time spent on the slide that was showing", async () => {
  const { page } = await armed();
  await closeSearch(page);
  await page.keyboard.press("t");
  await waitText(page, /●/);
  await sleep(4000);                                  // no slide change: the time is only in the open visit
  await page.reload();
  await sleep(500);
  const run = (await local())["track:demo"];
  assert.ok(run, "the run is still saved");
  assert.ok(run.total >= 3000, "time on the current slide was kept: " + run.total);
});

test("a run left open by a closed browser is kept when T starts a new one", async () => {
  const { page } = await armed();
  await closeSearch(page);
  const t0 = Date.now() - 3600 * 1000;
  await h.setStorage({ "track:demo": { start: t0, last: t0 + 60000, total: 60000, short: false, tab: 999999,
    order: ["s1"], slides: { s1: { n: 1, title: "Old run", ms: 60000, visits: 1 } } } });
  await sleep(300);
  await page.keyboard.press("t");
  await waitText(page, /●/);
  await sleep(1500);
  const got = await local();
  const runs = got["runs:demo"] || [];
  assert.equal(runs.length, 1, "the old run is in the runs list");
  assert.equal(runs[0].start, t0);
  assert.equal(runs[0].end, t0 + 60000, "ended where it stopped");
  assert.ok(got["track:demo"] && got["track:demo"].start > t0, "a new run is recording: " + JSON.stringify(got["track:demo"]));
});

test("rest the pointer on an image corner to open the gallery", async () => {
  const n = await (await h.open("demo")).deck.evaluate(() => window.deckApi.slides.findIndex(s => s.t === "Watering basil") + 1);
  const { page, deck } = await armed("start=" + n);
  await closeSearch(page);
  const corner = await pageXY(deck, () => { const r = document.querySelector("figure img").getBoundingClientRect(); return [r.right - 12, r.top + 12]; });
  await page.mouse.move(corner.x - 120, corner.y + 120);
  await page.mouse.move(corner.x, corner.y, { steps: 8 });
  await waitText(page, /1 \/ 2/, 4000);
  await page.keyboard.press("ArrowRight");
  await waitText(page, /2 \/ 2/);
  assert.equal(await h.slide(deck), n, "the gallery keeps the deck still");
  await page.keyboard.press("Escape");
  await waitGone(page, /\d \/ 2/);
  assert.equal(await h.slide(deck), n);
});

test("one wheel scroll moves one slide", async () => {
  const { page, deck } = await armed();
  await closeSearch(page);
  const box = await (await deck.frameElement()).boundingBox();
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.wheel(0, 120);
  await waitSlide(deck, 2);
  await sleep(500);
  await page.mouse.wheel(0, 120);
  await waitSlide(deck, 3);
  await sleep(500);
  await page.mouse.wheel(0, -120);
  await waitSlide(deck, 2);
});

test("a deck with its own wheel handler still moves one slide per turn", async () => {
  const { page, deck } = await armed("wheel=1");
  await closeSearch(page);
  const box = await (await deck.frameElement()).boundingBox();
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.wheel(0, 120);
  await waitSlide(deck, 2);
  await sleep(1500);
  assert.equal(await h.slide(deck), 2, "the deck's own handler did not move it again");
});

test("a scrollable code block keeps the wheel", async () => {
  const n = await (await h.open("demo")).deck.evaluate(() => window.deckApi.slides.findIndex(s => s.kind === "code") + 1);
  const { page, deck } = await armed("start=" + n);
  await closeSearch(page);
  const p = await pageXY(deck, () => { const r = document.querySelector("pre").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.move(p.x, p.y);
  await page.mouse.wheel(0, 120);
  await sleep(600);
  assert.equal(await h.slide(deck), n, "slide unchanged");
  assert.ok(await deck.evaluate(() => document.querySelector("pre").scrollTop) > 0, "the code scrolled");
});

test("after clicking a video, jumping still works", async () => {
  const n = await (await h.open("demo")).deck.evaluate(() => window.deckApi.slides.findIndex(s => s.kind === "video") + 1);
  const { page, deck } = await armed("start=" + n);
  await closeSearch(page);
  const v = await pageXY(deck, () => { const r = document.querySelector("video").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.click(v.x, v.y);                   // the video takes focus, as after pressing play
  await sleep(300);
  assert.equal(await deck.evaluate(() => document.activeElement && document.activeElement.tagName), "VIDEO");
  await page.keyboard.press("Control+e");
  await waitText(page, /Enter to jump/);
  await page.keyboard.type(String(n + 3));
  await page.keyboard.press("Enter");
  await waitSlide(deck, n + 3);
});

test("Forget this deck removes everything saved for it", async () => {
  const { page, deck } = await armed("start=3");
  await closeSearch(page);
  await page.keyboard.press("s");
  await waitText(page, /optional/);
  assert.ok((await local())["skip:demo"]);
  await page.keyboard.press("Control+e");
  await clickUi(page, deck, "button", "Forget this deck");
  await clickUi(page, deck, "button", "Click again to forget");
  await waitText(page, /forgot this deck/);
  const left = Object.keys(await local()).filter(k => k.endsWith(":demo"));
  assert.deepEqual(left, []);
  await page.mouse.wheel(0, 300);                     // switched off again: the wheel is the page's
  await sleep(500);
  assert.equal(await h.slide(deck), 3);
});

test("the options page lists decks and clears all data", async () => {
  const { page } = await armed();
  await closeSearch(page);
  const id = new URL(h.sw.url()).host;
  const opt = await h.ctx.newPage();
  await opt.goto(`chrome-extension://${id}/options/options.html`);
  await opt.waitForSelector("#decks:not([hidden]) td.slug");
  assert.equal(await opt.textContent("#decks td.slug"), "demo");
  await opt.click("#clear");
  await opt.click("#clear");
  await opt.waitForSelector("text=/^All Xtras for Claude Slides( \\(test build\\))? data was removed\.$/");
  assert.equal(await opt.textContent("#clear"), "Clear all data", "the next click asks again");
  assert.deepEqual(Object.keys(await local()).filter(k => k !== "hk"), []);
});
