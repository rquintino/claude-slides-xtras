import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DXHash as H, DXStore as S } from "./load.mjs";

const node = s => createHash("sha256").update(s, "utf8").digest("hex");

test("sha256 matches known vectors and Node's crypto", () => {
  assert.equal(H.sha256(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(H.sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  for (const s of ["a".repeat(55), "a".repeat(56), "a".repeat(64), "a".repeat(1000), "Água e solo ✓ 🌱", "x\ny\n"]) {
    assert.equal(H.sha256(s), node(s), JSON.stringify(s.slice(0, 20)));
  }
});

test("salts and hashed ids have a fixed shape", () => {
  const a = H.newSalt(), b = H.newSalt();
  assert.ok(H.isSalt(a) && H.isSalt(b));
  assert.notEqual(a, b);
  assert.ok(!H.isSalt("ABC") && !H.isSalt(a + "0") && !H.isSalt(null));
  const id = H.sid(a, "demo", "slide-7");
  assert.match(id, /^h:[0-9a-f]{32}$/);
  assert.ok(H.isHashed(id) && !H.isHashed("slide-7"));
});

test("sid is stable, depends on salt and deck, and leaves hashed ids alone", () => {
  const salt = "0".repeat(32);
  const id = H.sid(salt, "demo", "slide-7");
  assert.equal(H.sid(salt, "demo", "slide-7"), id);
  assert.equal(id, "h:" + node(salt + "\ndemo\nslide-7").slice(0, 32));
  assert.notEqual(H.sid("1".repeat(32), "demo", "slide-7"), id);
  assert.notEqual(H.sid(salt, "other", "slide-7"), id);
  assert.equal(H.sid(salt, "demo", id), id);
});

test("mapSkips maps and removes duplicates", () => {
  assert.deepEqual(H.mapSkips(["a", "b", "a2"], x => x[0]), ["a", "b"]);
});

test("mapRun maps ids, drops titles and adds up ids that collide", () => {
  const run = {
    start: 1, total: 9,
    order: ["a", "b", "c", "missing"],
    slides: { a: { title: "One", ms: 1000, visits: 1 }, b: { title: "Two", ms: 500, visits: 2 }, c: { title: "Three", ms: 10, visits: 1 } },
  };
  const out = H.mapRun(run, id => id === "b" ? "a" : "x" + id, true);
  assert.deepEqual(out.order, ["xa", "a", "xc"], "order kept, the missing slide dropped");
  assert.equal(out.start, 1);
  assert.equal(out.total, 9);
  assert.deepEqual(Object.keys(out.slides).sort(), ["a", "xa", "xc"].sort());
  assert.deepEqual(out.slides.a, { title: "", ms: 500, visits: 2 });
  assert.ok(Object.values(out.slides).every(s => s.title === ""));
  assert.equal(run.slides.a.title, "One", "the input is not changed");

  const merged = H.mapRun(run, () => "same", false);
  assert.deepEqual(merged.order, ["same"]);
  assert.deepEqual(merged.slides.same, { title: "One", ms: 1510, visits: 4 });
});

test("mapRun skips an id that maps to __proto__", () => {
  const run = { order: ["a"], slides: { a: { title: "", ms: 1, visits: 1 } } };
  const out = H.mapRun(run, () => "__proto__", true);
  assert.deepEqual(out.order, []);
  assert.equal(Object.getPrototypeOf(out.slides), Object.prototype);
});

test("store cleanup keeps the memory-only settings", () => {
  const items = { memonly: true, salt: "0".repeat(32), hk: 1, "stray": 1 };
  const drop = new Set(S.cleanup(items, 1_800_000_000_000));
  for (const k of ["memonly", "salt", "hk"]) assert.ok(!drop.has(k), k);
  assert.ok(drop.has("stray"));
});
