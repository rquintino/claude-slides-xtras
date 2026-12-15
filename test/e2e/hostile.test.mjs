// A hostile deck tries to drive and read the extension. Every attempt must fail.
// The page script is test/mock/hostile.js; it records what it could observe in window.__hostile.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { launch, sleep } from "./harness.mjs";
import { uiText, waitText, waitGone, focusDeck } from "./ui.mjs";

let h;
before(async () => { h = await launch(); });
after(async () => { await h?.close(); });
beforeEach(async () => {
  for (const p of h.ctx.pages()) await p.close();
  await h.sw.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.session.clear(); });
});

const attack = deck => deck.evaluate(() => window.hostileAttack());
const keysFor = (all, slug) => Object.keys(all).filter(k => k.slice(k.indexOf(":") + 1).split("@")[0] === slug);
const sizeOf = obj => JSON.stringify(obj).length;

test("a deck that is not switched on cannot switch itself on or save anything", async () => {
  const { page, deck } = await h.open("evil");
  await sleep(800);
  const seen = await attack(deck);
  await sleep(1500);
  assert.deepEqual(keysFor(await h.storage("local"), "evil"), [], "nothing saved for the deck");
  assert.equal(await h.slide(deck), 1, "the slide did not change");
  assert.equal(seen.hostsWithOpenShadow, 0, "no open shadow root to read");
  assert.equal(seen.ourNodesFound, 0, "none of our elements are in the page's DOM tree");
  assert.equal(await uiText(page), "", "no search box, clock or gallery");
});

test("a switched-on deck still cannot open search, the gallery or change settings", async () => {
  const { page, deck } = await h.open("evil");
  await sleep(800);
  await focusDeck(page, deck);
  await page.keyboard.press("Control+e");             // a real key press switches it on
  await waitText(page, /Slide 1 of/);
  await page.keyboard.press("Escape");
  await waitGone(page, /Enter to jump/);
  const before = await h.storage("local");
  await attack(deck);
  await sleep(1500);
  const after = await h.storage("local");
  for (const k of ["skip:evil", "rush:evil", "runs:evil", "track:evil", "plan:evil"]) {
    assert.deepEqual(after[k], before[k], k + " unchanged");
  }
  assert.equal(await h.slide(deck), 1, "scripted wheel and keys did not change the slide");
  const text = await uiText(page);
  assert.doesNotMatch(text, /Enter to jump|optional|short|●|\d+ \/ \d+/, "no panel, toast, short version, tracking or gallery");
  const session = await h.storage("session");
  assert.ok(!Object.keys(session).some(k => k.startsWith("trackcmd:evil")), "track mode was not started");
});

test("what is typed in the search box never reaches the page", async () => {
  const { page, deck } = await h.open("evil");
  await sleep(800);
  await focusDeck(page, deck);
  await page.keyboard.press("Control+e");             // the page may see the Ctrl key itself, before the box opens
  await waitText(page, /Slide 1 of/);
  await deck.evaluate(() => { window.__hostile.keys.length = 0; window.__hostile.inputs = 0; });
  await page.keyboard.type("secret words 42");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await waitGone(page, /Enter to jump/);
  const seen = await deck.evaluate(() => window.__hostile);
  assert.deepEqual(seen.keys, [], "no key events");
  assert.equal(seen.inputs, 0, "no input events");
});

test("forged, oversized and flooding slide reports are rejected or capped", async () => {
  const { page, deck } = await h.open("evil");
  await sleep(800);
  await focusDeck(page, deck);
  await page.keyboard.press("Control+e");
  await waitText(page, /Slide 1 of/);
  await page.keyboard.press("Escape");
  await attack(deck);
  await sleep(2500);
  const local = await h.storage("local"), session = await h.storage("session");
  const index = local["deck:evil"] || { slides: {} };
  for (const s of Object.values(index.slides)) {
    assert.ok(s.id.length <= 200, "no oversized slide id stored");
    assert.notEqual(s.id, "__proto__");
    assert.doesNotMatch(s.id, /‮/, "no bidi control characters");
  }
  assert.ok(index.count <= 1000, "slide count is capped");
  assert.ok(sizeOf(local) < 20000, "local storage stays small: " + sizeOf(local));
  assert.ok(sizeOf(session) < 20000, "session storage stays small: " + sizeOf(session));
  assert.deepEqual(keysFor(local, "demo"), [], "a forged report cannot write for another deck");
});

test("another deck's data is out of reach of the hostile deck", async () => {
  await h.setStorage({ "armed:demo": Date.now(), "skip:demo": ["s03-part-1-light"] });
  const { deck } = await h.open("evil");
  await sleep(800);
  await attack(deck);
  await sleep(1000);
  const local = await h.storage("local");
  assert.deepEqual(local["skip:demo"], ["s03-part-1-light"]);
  assert.equal(local["deck:demo"], undefined, "a made-up message event cannot index another deck");
  const session = await h.storage("session");
  assert.ok(!Object.keys(session).some(k => k.startsWith("state:demo")), "nor set its current slide");
  assert.deepEqual(keysFor(local, "evil"), []);
});
