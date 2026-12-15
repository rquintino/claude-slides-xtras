import test from "node:test";
import assert from "node:assert/strict";
import { DXStore as S } from "./load.mjs";

const now = 1_800_000_000_000, DAY = S.DAY;

test("parse and keysFor", () => {
  assert.deepEqual(S.parse("deck:abc-1"), { kind: "deck", slug: "abc-1" });
  assert.equal(S.parse("deck:ABC"), null);
  assert.equal(S.parse("share:abc"), null);
  assert.equal(S.parse("hk"), null);
  const keys = S.keysFor("abc");
  assert.ok(keys.includes("armed:abc") && keys.includes("runs:abc") && keys.includes("state:abc"));
  assert.equal(keys.length, S.LONG.length + S.SHORT.length);
});
test("cleanup drops expired, unarmed and foreign keys", () => {
  const items = {
    hk: now,
    "armed:live": now - DAY, "deck:live": {}, "runs:live": [],
    "armed:old": now - 91 * DAY, "deck:old": {},
    "deck:never": {},
    "state:live": { at: now - 1000 }, "state:stale": { at: now - 2 * DAY }, "toggle:x": now - 2 * DAY,
    "something-else": 1, "share:abc": 1,
    "armed:future": now + 10 * DAY,
  };
  const drop = new Set(S.cleanup(items, now));
  for (const k of ["armed:old", "deck:old", "deck:never", "state:stale", "toggle:x", "something-else", "share:abc", "armed:future"]) assert.ok(drop.has(k), k);
  for (const k of ["hk", "armed:live", "deck:live", "runs:live", "state:live"]) assert.ok(!drop.has(k), k);
});
test("cleanup keeps only the most recent MAX_DECKS decks", () => {
  const items = {};
  for (let i = 0; i < S.MAX_DECKS + 10; i++) { items["armed:d" + i] = now - i * 1000; items["deck:d" + i] = {}; }
  const drop = new Set(S.cleanup(items, now));
  assert.equal(drop.size, 20);
  assert.ok(drop.has("armed:d" + (S.MAX_DECKS + 9)) && !drop.has("armed:d0"));
});
test("per-tab short keys", () => {
  assert.deepEqual(S.parse("state:abc@7"), { kind: "state", slug: "abc", tab: "7" });
  assert.deepEqual(S.parse("toggle:abc@x"), { kind: "toggle", slug: "abc", tab: "x" });
  assert.equal(S.parse("deck:abc@7"), null, "long keys have no tab");
  assert.equal(S.parse("state:abc@"), null);
  assert.equal(S.parse("state:abc@-1"), null);
  assert.equal(S.parse("state:abc@1@2"), null);
  const items = { "state:abc@7": 1, "esclock:abc@x": 1, "deck:abc": 1, "deck:abcd": 1, "state:other@7": 1, junk: 1 };
  assert.deepEqual(S.keysIn(items, "abc").sort(), ["deck:abc", "esclock:abc@x", "state:abc@7"]);
  const drop = new Set(S.cleanup({ "state:abc@7": { at: now - 2 * DAY }, "state:abc@8": { at: now - 1000 } }, now));
  assert.ok(drop.has("state:abc@7") && !drop.has("state:abc@8"));
});
test("recheck keeps data of a deck switched on during clean-up", () => {
  const before = { "armed:a": 1, "deck:a": {}, "deck:b": {}, "junk": 1 };
  const after = { "armed:a": 2, "deck:a": {}, "armed:b": 5, "deck:b": {}, "junk": 1 };
  assert.deepEqual(S.recheck(["deck:a", "deck:b", "junk"], before, after), ["junk"]);
  assert.deepEqual(S.recheck(["deck:a", "junk"], before, before), ["deck:a", "junk"]);
});
