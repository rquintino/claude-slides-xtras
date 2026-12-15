import test from "node:test";
import assert from "node:assert/strict";
import { SlideRuns as R } from "./load.mjs";

const deck = [{ n: 1, id: "a", title: "Intro" }, { n: 2, id: "b", title: "Middle" }, { n: 3, id: "c", title: "End" }];

test("fmt", () => {
  assert.equal(R.fmt(0), "0:00");
  assert.equal(R.fmt(61000), "1:01");
  assert.equal(R.fmt(3723000), "1:02:03");
});
test("addVisit ignores short flips and bad ids", () => {
  const r = R.newRun(1000, false);
  assert.equal(R.addVisit(r, { id: "a", n: 1, title: "Intro" }, 500), false);
  assert.equal(R.addVisit(r, { id: "__proto__", n: 1 }, 5000), false);
  assert.equal(R.addVisit(r, { id: 5, n: 1 }, 5000), false);
  assert.equal(R.addVisit(r, { id: "a", n: 1, title: "Intro" }, 5000), true);
  assert.equal(R.addVisit(r, { id: "a", n: 1, title: "Intro" }, 3000), true);
  assert.deepEqual(r.slides.a, { n: 1, title: "Intro", ms: 8000, visits: 2 });
  assert.equal(r.total, 8000);
  assert.equal(Object.getPrototypeOf(r.slides), Object.prototype);
});
test("addVisit stops at MAX_SLIDES and cuts titles", () => {
  const r = R.newRun(1, false);
  for (let i = 0; i < R.MAX_SLIDES + 5; i++) R.addVisit(r, { id: "s" + i, n: 1, title: "x".repeat(200) }, 1000);
  assert.equal(r.order.length, R.MAX_SLIDES);
  assert.equal(r.slides.s0.title.length, 80);
});
test("table has deck rows, then removed slides, and averages", () => {
  const r1 = R.newRun(1, false), r2 = R.newRun(2, false);
  R.addVisit(r1, { id: "a", n: 1, title: "Intro" }, 10000);
  R.addVisit(r1, { id: "gone", n: 4, title: "Old slide" }, 2000);
  R.addVisit(r2, { id: "a", n: 1, title: "Intro" }, 20000);
  const t = R.table(deck, [r1, r2]);
  assert.deepEqual(t.rows.map(x => x.id), ["a", "b", "c", "gone"]);
  assert.equal(t.rows[0].avg, 15000);
  assert.deepEqual(t.rows[1].times, [null, null]);
  assert.equal(t.rows[1].avg, null);
  assert.equal(t.rows[3].n, null);
  assert.deepEqual(t.totals, [12000, 20000]);
});
test("cell neutralises formula starts", () => {
  for (const s of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"]) assert.ok(R.cell(s).replace(/^"/, "").startsWith("'"), s);
  assert.equal(R.cell("=HYPERLINK(\"x\")"), '"\'=HYPERLINK(""x"")"');
  assert.equal(R.cell("plain"), "plain");
  assert.equal(R.cell("a,b"), '"a,b"');
  assert.equal(R.cell("line\nbreak"), '"line\nbreak"');
  assert.equal(R.cell(-5), "-5");          // our own numbers stay numbers
  assert.equal(R.cell(null), "");
});
test("csv: header, rows, totals, CRLF, no live formulas", () => {
  const r = R.newRun(new Date(2026, 2, 4, 9, 5).getTime(), false);
  R.addVisit(r, { id: "a", n: 1, title: "=cmd|' /C calc'!A0" }, 61000);
  const out = R.csv([{ n: 1, id: "a", title: "=cmd|' /C calc'!A0" }, { n: 2, id: "@b", title: "+Total" }], [r]);
  const lines = out.split("\r\n");
  assert.equal(lines.length, 4);
  assert.equal(lines[0], "slide,id,title,4 Mar 09:05,average");
  assert.equal(lines[1], "1,a,'=cmd|' /C calc'!A0,61,61");
  assert.equal(lines[2], "2,'@b,'+Total,,");
  assert.equal(lines[3], ",,total (seconds),61,");
  for (const l of lines) for (const c of l.split(",")) assert.ok(!/^[=+@]/.test(c), c);
});

test("a slide id used twice gets its times on the first row only", () => {
  const run = { start: 1, last: 2, total: 5000, short: false, order: ["a"], slides: { a: { n: 1, title: "A", ms: 5000, visits: 1 } } };
  const t = R.table([{ n: 1, id: "a", title: "A" }, { n: 2, id: "a", title: "A again" }], [run]);
  assert.deepEqual(t.rows.map(r => r.times[0]), [5000, null]);
});
