// What is saved, and where: the switch-on notice, "Keep slide titles in memory only",
// and the Memory section of the options page. Local mock deck; storage cleared per test.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { launch, sleep } from "./harness.mjs";
import { uiText, waitText, waitGone, clickUi, focusDeck } from "./ui.mjs";

let h;
before(async () => { h = await launch(); });
after(async () => { await h?.close(); });
beforeEach(async () => {
  for (const p of h.ctx.pages()) await p.close();
  await h.sw.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.session.clear(); });
});

const local = () => h.storage("local");
const mem = () => h.storage("session");
const HASHED = /^h:[0-9a-f]{32}$/;
// Slide titles of the mock deck that must never reach local storage in memory-only mode.
const TITLES = ["Watering basil", "What we will cover", "Part 2: Water and soil"];
const noTitles = all => { const j = JSON.stringify(all); return TITLES.every(t => !j.includes(t)); };

const waitSlide = async (deck, n, ms = 5000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (await h.slide(deck) === n) return; await sleep(50); }
  assert.equal(await h.slide(deck), n, "slide");
};
async function until(fn, what, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await fn()) return;
  throw new Error("timed out: " + what);
}
async function open(qs = "") {
  const { page, deck } = await h.open("demo", qs);
  await sleep(600);
  await focusDeck(page, deck);
  return { page, deck };
}
async function search(page) {
  await page.keyboard.press("Control+e");
  await waitText(page, /Enter to jump/);
}
async function closeSearch(page) {
  await page.keyboard.press("Escape");
  await waitGone(page, /Enter to jump/);
}
async function options() {
  const id = new URL(h.sw.url()).host;
  const opt = await h.ctx.newPage();
  await opt.goto(`chrome-extension://${id}/options/options.html`);
  await opt.waitForSelector("#mem-summary:not(:empty)");
  return opt;
}

test("switching a deck on says what is saved, once", async () => {
  const { page } = await open();
  await search(page);
  await waitText(page, /Switched on for this deck\. Its slide titles, marks and timings are saved in this browser only/);
  await closeSearch(page);
  await page.reload();
  await sleep(800);
  await focusDeck(page, await h.deckFrame(page));
  await search(page);
  await sleep(800);
  assert.doesNotMatch(await uiText(page), /Switched on for this deck/, "no notice for a deck already switched on");
});

test("memory only: no titles or plain ids in local storage, and search survives a reload", async () => {
  await h.setStorage({ memonly: true });
  const { page, deck } = await open("start=5");
  await search(page);
  await waitText(page, /Slide titles stay in memory until Chrome closes/);
  await clickUi(page, deck, "button", "Index all slides");
  await waitText(page, /Indexed 41 slides\.(?! Returning)/, 30000);   // done, back on the start slide
  await waitSlide(deck, 5);
  await closeSearch(page);
  await page.keyboard.press("s");                     // mark slide 5 optional
  await waitText(page, /Slide 5 is optional/);

  const l = await local();
  assert.equal(l["deck:demo"], undefined, "no slide index in local storage");
  assert.ok(/^[0-9a-f]{32}$/.test(l.salt), "a salt was made");
  assert.equal(l["skip:demo"].length, 1);
  assert.match(l["skip:demo"][0], HASHED, "the optional mark is saved as a hash");
  assert.ok(noTitles(l), "no slide title in local storage");
  assert.equal(Object.keys((await mem())["deck:demo"].slides).length, 41, "the index is in memory");

  // The mark still works: the short version skips slide 5.
  await page.keyboard.press("PageUp");
  await waitSlide(deck, 4);
  await page.keyboard.press("q");
  await waitText(page, /short −1/);
  await page.keyboard.press("PageDown");
  await waitSlide(deck, 6);

  // Same Chrome session: the index is still in memory after a reload.
  await page.reload();
  await sleep(800);
  await focusDeck(page, await h.deckFrame(page));
  await search(page);
  await page.keyboard.type("basil");
  await waitText(page, /Watering basil/);
});

test("memory only: runs are saved without titles and shown with them while the index knows them", async () => {
  await h.setStorage({ memonly: true });
  const { page, deck } = await open();
  await search(page);
  await closeSearch(page);
  await page.keyboard.press("t");
  await until(async () => (await local())["track:demo"], "a run is recording");
  for (let i = 0; i < 3; i++) { await sleep(4000); await page.keyboard.press("PageDown"); }
  await sleep(1200);
  await page.keyboard.press("t");
  await until(async () => { const l = await local(); return !l["track:demo"] && l["runs:demo"]; }, "the run is saved");
  const l = await local();
  const run = l["runs:demo"][0];
  assert.ok(run.order.length >= 3, "three or more slides timed");
  assert.ok(run.order.every(id => HASHED.test(id)), "slide ids are hashes");
  assert.ok(Object.values(run.slides).every(s => s.title === ""), "no titles in the run");
  assert.ok(noTitles(l), "no slide title in local storage");
  await search(page);
  await clickUi(page, deck, "button", "Runs (1)");
  const text = await waitText(page, /Total/);
  assert.match(text, /What we will cover/, "titles come from the index in memory");
});

test("options: turning memory only on removes saved titles; Clear memory empties memory", async () => {
  const { page, deck } = await open("start=3");
  await search(page);
  await clickUi(page, deck, "button", "Index all slides");
  await waitText(page, /Indexed 41 slides\.(?! Returning)/, 30000);   // done, back on the start slide
  await waitSlide(deck, 3);
  await closeSearch(page);
  await page.keyboard.press("s");
  await waitText(page, /Slide 3 is optional/);
  assert.ok(!noTitles(await local()), "default mode saves titles");
  await page.close();

  const opt = await options();
  await opt.click("#memonly");
  await opt.waitForSelector("text=/^On\\. Saved slide titles were removed/", { timeout: 10000 });
  const l = await local();
  assert.equal(l.memonly, true);
  assert.equal(l["deck:demo"], undefined);
  assert.match(l["skip:demo"][0], HASHED);
  assert.ok(noTitles(l), "no slide title left in local storage");
  assert.ok((await mem())["deck:demo"], "the index moved to memory");
  await opt.waitForSelector("text=/^In memory now: 1 slide index/");

  await opt.click("#clear-mem");
  await opt.click("#clear-mem");
  await opt.waitForSelector("text=Memory cleared.");
  assert.deepEqual(await mem(), {});
  await opt.waitForSelector("text=Nothing in memory now.");

  // Off again: the saved hashed mark keeps working. Memory was cleared, so the index
  // is gone and the clock cannot count skips ahead; the mark is checked on arrival.
  await opt.click("#memonly");
  await opt.waitForSelector("text=/^Off\\./");
  assert.equal((await local()).memonly, false);
  const back = await open("start=2");
  await back.page.keyboard.press("q");
  await waitText(back.page, /short −/);
  await back.page.keyboard.press("PageDown");
  await waitSlide(back.deck, 4);                      // 3 is still optional
});

test("Clear all data keeps the memory-only choice", async () => {
  await h.setStorage({ memonly: true });
  const { page } = await open();
  await search(page);
  await closeSearch(page);
  await page.close();
  const opt = await options();
  assert.equal(await opt.isChecked("#memonly"), true);
  await opt.click("#clear");
  await opt.click("#clear");
  await opt.waitForSelector("text=/data was removed\\.$/");
  const l = await local();
  assert.equal(l.memonly, true);
  assert.deepEqual(Object.keys(l).filter(k => !["memonly", "salt", "hk"].includes(k)), []);
});
