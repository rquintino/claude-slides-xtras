import test from "node:test";
import assert from "node:assert/strict";
import { SlideSearch as S } from "./load.mjs";

const slides = [
  { n: 1, id: "s01-cover", title: "Growing Herbs Indoors" },
  { n: 2, id: "s02-why-herbs", title: "Why grow herbs?" },
  { n: 5, id: "s05-basilisk", title: "Basilisk myths" },
  { n: 9, id: "s09-watering-basil", title: "Watering basil" },
  { n: 16, id: "s16-basil", title: "Basil" },
  { n: 20, id: "s20-cafe", title: "Café corner: mint tea" },
  { n: 28, id: "s28-lab-1-agents", title: "Lab 1" },
  { n: 30 },
];
const idx = S.buildIndex(slides);
const ns = q => S.search(idx, q).map(r => r.n);

test("norm lowercases and drops accents", () => {
  assert.equal(S.norm("Café ÀÉÎ"), "cafe aei");
  assert.equal(S.norm(null), "");
});
test("termsOf splits on punctuation", () => {
  assert.deepEqual(S.termsOf("Hands-on, LAB!"), ["hands", "on", "lab"]);
  assert.deepEqual(S.termsOf("   "), []);
});
test("empty query lists slides in order", () => {
  assert.deepEqual(ns(""), [1, 2, 5, 9, 16, 20, 28, 30]);
});
test("a whole word ranks above a word inside a longer title", () => {
  assert.deepEqual(ns("basil"), [9, 16, 5]);   // whole words first, slide order breaks the tie
  assert.deepEqual(ns("bas"), [5, 9, 16]);     // all word starts: slide order
});
test("all words must match", () => {
  assert.deepEqual(ns("watering basil"), [9]);
  assert.deepEqual(ns("basil mint"), []);
});
test("accents do not matter", () => {
  assert.deepEqual(ns("cafe"), [20]);
  assert.deepEqual(ns("CAFÉ"), [20]);
});
test("a bare number goes to that slide first", () => {
  assert.equal(ns("16")[0], 16);
  assert.equal(ns("28")[0], 28);
  assert.deepEqual(ns("lab 1"), [28]);
});
test("a slide without id or title is not a text match", () => {
  assert.ok(!ns("slide").includes(30));
});
test("the limit caps results", () => {
  const many = S.buildIndex(Array.from({ length: 200 }, (_, i) => ({ n: i + 1, id: "s" + (i + 1) + "-herb", title: "Herb" })));
  assert.equal(S.search(many, "herb").length, 60);
  assert.equal(S.search(many, "herb", 5).length, 5);
});

test("planKeys picks the fewest presses", () => {
  assert.deepEqual(S.planKeys(3, 5, 40, false), ["PageDown", "PageDown"]);
  assert.deepEqual(S.planKeys(5, 3, 40, false), ["PageUp", "PageUp"]);
  assert.deepEqual(S.planKeys(30, 2, 40, false), ["Home", "PageDown"]);
  assert.deepEqual(S.planKeys(2, 39, 40, false), ["End", "PageUp"]);
  assert.deepEqual(S.planKeys(null, 4, 40, false), ["Home", "PageDown", "PageDown", "PageDown"]);
  assert.deepEqual(S.planKeys(7, 7, 40, false), []);
});
test("planKeys forward only never goes back or to End", () => {
  const k = S.planKeys(30, 2, 40, true);
  assert.deepEqual(k, ["Home", "PageDown"]);
  for (const [c, t] of [[2, 39], [10, 5], [1, 40]]) {
    const p = S.planKeys(c, t, 40, true);
    assert.ok(!p.includes("PageUp") && !p.includes("End"), JSON.stringify(p));
  }
});

test("pace: on time inside the slide's slot, ahead before, behind after", () => {
  const start = 0, end = 40 * 60000, count = 40;          // one minute per slide
  assert.equal(S.pace(10, count, start, end, 9.5 * 60000).ahead, 0);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1, a + " vs " + b);
  near(S.pace(10, count, start, end, 7 * 60000).ahead, 2 * 60000);
  near(S.pace(10, count, start, end, 12 * 60000).ahead, -2 * 60000);
  const p = S.pace(1, count, start, end, 10 * 60000);
  assert.equal(p.remaining, 30 * 60000);
  assert.equal(p.timeFrac, 0.25);
});

test("timeOfDay parses HH:MM and rolls past midnight", () => {
  const base = new Date(2026, 0, 10, 8, 0).getTime();
  assert.equal(S.timeOfDay("09:30", base), new Date(2026, 0, 10, 9, 30).getTime());
  assert.equal(S.timeOfDay("07:00", base, base), new Date(2026, 0, 11, 7, 0).getTime());
  for (const bad of ["9:30", "24:00", "12:60", "", "ab:cd", null]) assert.equal(S.timeOfDay(bad, base), null);
});

test("shownPosition counts only shown slides", () => {
  const skip = n => n === 2 || n === 3;
  assert.deepEqual(S.shownPosition(1, 5, skip), [1, 3]);
  assert.deepEqual(S.shownPosition(3, 5, skip), [1, 3]);
  assert.deepEqual(S.shownPosition(5, 5, skip), [3, 3]);
  assert.deepEqual(S.shownPosition(1, 2, () => true), [1, 1]);
});

test("empty query lists every slide, past the result limit", () => {
  const many = S.buildIndex(Array.from({ length: 200 }, (_, i) => ({ n: i + 1, id: "s" + (i + 1), title: "Herb" })));
  assert.equal(S.search(many, "").length, 200);
});
test("non-Latin words are searchable", () => {
  const u = S.buildIndex([{ n: 1, id: "a", title: "Привет мир" }, { n: 2, id: "b", title: "植物の世話" }, { n: 3, id: "c", title: "Ελληνικά" }]);
  assert.deepEqual(S.search(u, "мир").map(r => r.n), [1]);
  assert.deepEqual(S.search(u, "植物").map(r => r.n), [2]);
  assert.deepEqual(S.search(u, "ελλην").map(r => r.n), [3]);
});
test("timeOfDay rolls to the next calendar day, not 24 hours later", () => {
  // Whatever the local zone, the result is the given wall-clock time on the next day.
  const base = new Date(2026, 2, 28, 23, 0).getTime();
  const t = new Date(S.timeOfDay("01:30", base, base));
  assert.equal(t.getHours(), 1); assert.equal(t.getMinutes(), 30); assert.equal(t.getDate(), 29);
});
