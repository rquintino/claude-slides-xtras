import test from "node:test";
import assert from "node:assert/strict";
import { V, DXConfig } from "./load.mjs";

const ORIGIN = "https://abc-123.frame.claudeusercontent.com";
const msg = (ctx, extra = {}) => ({ __frame_cap: true, cap: "room", method: "presence", args: [{ context: ctx }], ...extra });
const good = { mode: "present", slideId: "s03-soil", slideTitle: "Soil", slideIndex: 3, slideCount: 41 };

test("config accepts only artifact frame origins", () => {
  assert.equal(V.slugOf(ORIGIN, DXConfig), "abc-123");
  for (const o of ["http://abc.frame.claudeusercontent.com", "https://abc.frame.claudeusercontent.com.evil.test",
                   "https://a.b.frame.claudeusercontent.com", "https://claude.ai", "https://ABC.frame.claudeusercontent.com",
                   "https://abc.frame.claudeusercontent.com:8443", "null", "", null, "x".repeat(300)]) {
    assert.equal(V.slugOf(o, DXConfig), null, String(o));
  }
});
test("presence: a real report", () => {
  assert.deepEqual(V.presence(msg(good), ORIGIN, DXConfig),
    { slug: "abc-123", mode: "present", id: "s03-soil", title: "Soil", n: 3, count: 41 });
  assert.equal(V.presence(msg({ ...good, mode: "edit" }), ORIGIN, DXConfig).mode, "other");
});
test("presence: the slug comes from the origin, never the message", () => {
  const r = V.presence(msg(good, { slug: "other" }), ORIGIN, DXConfig);
  assert.equal(r.slug, "abc-123");
  assert.equal(V.presence(msg(good), "https://evil.test", DXConfig), null);
});
test("presence: wrong shapes are dropped", () => {
  const bad = [
    null, "x", [], {}, { ...msg(good), __frame_cap: "true" }, { ...msg(good), cap: "other" }, { ...msg(good), method: "x" },
    { ...msg(good), args: [] }, { ...msg(good), args: "x" }, { ...msg(good), args: [1, 2, 3, 4, 5] }, { ...msg(good), args: [null] },
    msg(null), msg([]),
    msg({ ...good, slideId: "" }), msg({ ...good, slideId: "x".repeat(129) }), msg({ ...good, slideId: "__proto__" }),
    msg({ ...good, slideId: "a‮b" }), msg({ ...good, slideId: "a\nb" }),
    msg({ ...good, slideId: " pad" }), msg({ ...good, slideId: 5 }),
    msg({ ...good, slideIndex: 0 }), msg({ ...good, slideIndex: 42 }), msg({ ...good, slideIndex: 1.5 }), msg({ ...good, slideIndex: "3" }),
    msg({ ...good, slideCount: 0, slideIndex: 0 }), msg({ ...good, slideCount: 1e9 }), msg({ ...good, slideCount: 2001 }),
  ];
  for (const b of bad) assert.equal(V.presence(b, ORIGIN, DXConfig), null, JSON.stringify(b));
});
test("presence: a 1 MB id is dropped and a long title is cut", () => {
  assert.equal(V.presence(msg({ ...good, slideId: "x".repeat(1 << 20) }), ORIGIN, DXConfig), null);
  const r = V.presence(msg({ ...good, slideTitle: "t".repeat(1 << 20) }), ORIGIN, DXConfig);
  assert.equal(r.title.length, V.LIMITS.TITLE);
});
test("text strips control and bidi characters", () => {
  assert.equal(V.text("a‮b⁦c\u0000d\n e", 50), "a b c d e");
  assert.equal(V.text(5, 10), "");
  assert.equal(V.text("abcdef", 3), "abc");
  assert.equal(V.text("ab\u{1F389}", 3), "ab", "an emoji is not cut in half");
});
test("runtimeMessage: only our own two messages", () => {
  const me = { id: "self" };
  assert.equal(V.runtimeMessage({ t: "toggle", via: "command" }, me, "self"), "toggle");
  assert.equal(V.runtimeMessage({ t: "hello" }, me, "self"), "hello");
  assert.equal(V.runtimeMessage({ t: "toggle", via: "command" }, { id: "other" }, "self"), null);
  assert.equal(V.runtimeMessage({ t: "toggle", via: "command", x: 1 }, me, "self"), null);
  assert.equal(V.runtimeMessage({ t: "toggle" }, me, "self"), null);
  assert.equal(V.runtimeMessage({ t: "jump", n: 3 }, me, "self"), null);
  assert.equal(V.runtimeMessage("toggle", me, "self"), null);
  assert.equal(V.runtimeMessage({ t: "hello" }, null, "self"), null);
});
test("state: read back from storage", () => {
  const s = { slug: "abc", mode: "present", id: "s1", title: "T", n: 1, count: 2, at: 1700000000000 };
  assert.deepEqual(V.state(s, "abc"), s);
  assert.equal(V.state(s, "xyz"), null);
  assert.equal(V.state({ ...s, at: 0 }, "abc"), null);
  assert.equal(V.state({ ...s, n: 3 }, "abc"), null);
});
test("deck: keeps only clean entries", () => {
  const raw = { count: 3, slides: { 1: { id: "a", title: "A" }, 2: { id: "__proto__" }, "03": { id: "c" }, 9999: { id: "d" }, x: { id: "e" }, 3: "no" } };
  assert.deepEqual(V.deck(raw), { count: 3, slides: { 1: { id: "a", title: "A" } } });
  assert.deepEqual(V.deck("junk"), { count: 0, slides: {} });
});
test("skips: unique clean ids, capped", () => {
  assert.deepEqual(V.skips(["a", "a", "__proto__", 5, "b"]), ["a", "b"]);
  assert.equal(V.skips(Array.from({ length: 5000 }, (_, i) => "s" + i)).length, V.LIMITS.SKIPS);
  assert.deepEqual(V.skips("a"), []);
});
test("plan: end after start, at most a day", () => {
  assert.deepEqual(V.plan({ startAt: 1e12, endAt: 1e12 + 3600e3 }), { startAt: 1e12, endAt: 1e12 + 3600e3 });
  assert.equal(V.plan({ startAt: 1e12, endAt: 1e12 }), null);
  assert.equal(V.plan({ startAt: 1e12, endAt: 1e12 + 25 * 3600e3 }), null);
  assert.equal(V.plan({ startAt: "1", endAt: 2 }), null);
});
test("runs: cleaned, newest kept, size capped", () => {
  const run = i => ({ start: 1e12 + i, last: 1e12 + i, slides: { a: { n: 1, title: "A", ms: 5000, visits: 1 }, __proto__x: {} }, order: ["a", "__proto__", "a"] });
  const out = V.runs(Array.from({ length: 50 }, (_, i) => run(i)));
  assert.equal(out.length, V.LIMITS.RUNS);
  assert.equal(out[out.length - 1].start, 1e12 + 49);
  assert.deepEqual(out[0].order, ["a"]);
  assert.equal(out[0].total, 5000);
  const big = Array.from({ length: 30 }, (_, i) => {
    const slides = {}, order = [];
    for (let k = 0; k < 500; k++) { slides["s" + k] = { n: 1, title: "x".repeat(80), ms: 1 }; order.push("s" + k); }
    return { start: 1e12 + i, last: 1e12 + i, slides, order };
  });
  const capped = V.runs(big);
  assert.ok(JSON.stringify(capped).length <= V.LIMITS.RUNS_BYTES);
  assert.equal(capped[capped.length - 1].start, 1e12 + 29);
  assert.deepEqual(V.runs({}), []);
});
test("presence: ordinary words such as constructor are valid ids", () => {
  const r = V.presence(msg({ ...good, slideId: "constructor" }), ORIGIN, DXConfig);
  assert.equal(r.id, "constructor");
});

test("an in-progress run keeps the tab recording it, if valid", () => {
  const base = { start: 1e12, last: 1e12 + 1, slides: {}, order: [] };
  assert.equal(V.run({ ...base, tab: 7 }).tab, 7);
  for (const tab of [-1, 1.5, "7", 1e11, null]) assert.equal("tab" in V.run({ ...base, tab }), false);
});

test("text keeps a title behind long whitespace, drops half emoji, counts run bytes", () => {
  assert.equal(V.text(" ".repeat(400) + "Title", 160), "Title");
  assert.equal(V.text("a\uD83D", 160), "a");
  const title = "漢".repeat(160);
  const many = Array.from({ length: 30 }, (_, i) => ({ start: i + 1, last: i + 2, total: 1000, short: false,
    order: Array.from({ length: 40 }, (_, k) => "s" + k),
    slides: Object.fromEntries(Array.from({ length: 40 }, (_, k) => ["s" + k, { n: k + 1, title, ms: 1, visits: 1 }])) }));
  const kept = V.runs(many);
  assert.ok(new TextEncoder().encode(JSON.stringify(kept)).length <= V.LIMITS.RUNS_BYTES);
  assert.ok(kept.length >= 1 && kept.length < 30);
});
