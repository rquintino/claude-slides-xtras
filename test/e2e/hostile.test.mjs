// A hostile deck tries to drive and read the extension. Every attempt must fail.
// The page script is test/mock/hostile.js; it records what it could observe in window.__hostile.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { launch, sleep } from "./harness.mjs";
import { uiText, waitText, waitGone, focusDeck, uiEval } from "./ui.mjs";

let h;
before(async () => { h = await launch(); });
after(async () => { await h?.close(); });
beforeEach(async () => {
  for (const p of h.ctx.pages()) await p.close();
  await h.sw.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.session.clear(); });
});

const attack = (deck, opts) => deck.evaluate(o => window.hostileAttack(o), opts || {});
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
  const { page, deck } = await h.open("evil", "start=4");   // slide 4 has pictures, for the gallery attempt
  await sleep(800);
  await focusDeck(page, deck);
  await page.keyboard.press("Control+e");             // a real key press switches it on
  await waitText(page, /Slide 4 of/);
  await page.keyboard.press("Escape");
  await waitGone(page, /Enter to jump/);
  const before = await h.storage("local");
  const seen = await attack(deck);
  await sleep(1500);
  const after = await h.storage("local");
  assert.ok(seen.ourHosts > 0, "the extension's host elements are on the page");
  assert.equal(seen.hostsWithOpenShadow, 0, "and none has an open shadow root");
  for (const k of ["skip:evil", "rush:evil", "runs:evil", "track:evil", "plan:evil"]) {
    assert.deepEqual(after[k], before[k], k + " unchanged");
  }
  assert.equal(await h.slide(deck), 4, "scripted wheel and keys did not change the slide");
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
  // First the forged reports alone, so the flood cannot hide what they stored.
  await attack(deck, { flood: false });
  await sleep(1500);
  let index = (await h.storage("local"))["deck:evil"] || { slides: {} };
  const ids = Object.values(index.slides).map(s => s.id);
  assert.ok(ids.length > 0, "the deck's own slides are indexed");
  for (const id of ids) {
    assert.ok(id.length <= 200, "no oversized slide id stored");
    assert.notEqual(id, "__proto__");
    assert.doesNotMatch(id, /\u202e/, "no bidi control characters");
  }
  assert.ok(!ids.some(id => /^forged-/.test(id)), "made-up message events are ignored");
  assert.ok(index.count <= 1000, "slide count is capped");
  // Then the flood.
  await attack(deck, { reports: false });
  await sleep(2500);
  const local = await h.storage("local"), session = await h.storage("session");
  index = local["deck:evil"] || { slides: {} };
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

test("a slide preview copies no script, frame, handler or outside address", async () => {
  const { page, deck } = await h.open("evil", "start=2");
  await sleep(800);
  // The slide fills itself with active content before the extension copies it.
  await deck.evaluate(() => {
    const s = document.querySelector(".slide.on, .slide.active, section:not([hidden])") || document.body;
    const box = document.createElement("div");
    box.style.backgroundImage = "url(https://bg.invalid/x.png)";
    const bad = `
      <img src="https://img.invalid/a.png" onerror="window.__ran=1" width="80" height="60">
      <a href="https://link.invalid/" onclick="window.__ran=1">a link</a>
      <iframe src="https://frame.invalid/"></iframe>
      <script>window.__ran = 1</script>
      <object data="https://obj.invalid/x"></object>
      <form action="https://form.invalid/"><input value="secret-ish"><button formaction="https://btn.invalid/">go</button></form>
      <svg width="40" height="40" onload="window.__ran=1"><script>window.__ran=1</script>
        <a href="https://svglink.invalid/"><rect width="40" height="40" fill="url(https://fill.invalid/#p)"/></a>
        <image href="https://svgimg.invalid/x.png" width="10" height="10"/>
        <foreignObject width="10" height="10"><div>fo</div></foreignObject>
        <animate attributeName="x" to="1"/><use href="https://use.invalid/#a"/></svg>`;
    box.setHTMLUnsafe ? box.setHTMLUnsafe(bad) : box.append(document.createRange().createContextualFragment(bad));
    s.append(box);
  });
  await focusDeck(page, deck);
  await page.keyboard.press("Control+e");
  await waitText(page, /Enter to jump/);
  await sleep(2500);
  await page.keyboard.press("Escape");
  await waitGone(page, /Enter to jump/);
  await page.keyboard.press("Control+e");
  await waitText(page, /Enter to jump/);
  const found = await uiEval(page, function () {
    const pics = [...this.querySelectorAll(".pv .pic")];
    if (!pics.length) return null;
    const all = pics.flatMap(p => [...p.querySelectorAll("*")]);
    const attrs = all.flatMap(e => [...e.attributes].map(a => a.name + "=" + a.value));
    return {
      pics: pics.length,
      tags: [...new Set(all.map(e => e.localName))].filter(t => /^(script|iframe|object|embed|form|input|button|a|foreignobject|animate|set|link|meta|base|style)$/i.test(t)),
      uses: all.filter(e => e.localName === "use" && !/^#/.test(e.getAttribute("href") || "")).length,
      handlers: attrs.filter(a => /^on/i.test(a)),
      outside: attrs.filter(a => /\.invalid|https?:/i.test(a)),
      imgs: [...this.querySelectorAll(".pv .pic img")].map(i => i.getAttribute("src").slice(0, 11)),
    };
  });
  assert.ok(found && found.pics >= 1, "a preview was taken");
  assert.deepEqual(found.tags, [], "no active or interactive elements");
  assert.equal(found.uses, 0, "an SVG <use> survives only with a reference inside the copy");
  assert.deepEqual(found.handlers, [], "no event handler attributes");
  assert.deepEqual(found.outside, [], "no outside address in any attribute or style");
  assert.ok(found.imgs.every(s => s.startsWith("data:image")), "pictures are data: copies");
});
