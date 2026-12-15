// The checks that keep a slide preview from loading anything. The copy itself needs
// a browser; it is tested end to end in test/e2e (features and hostile).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DXPreview } from "./load.mjs";

const { loads, safeData } = DXPreview;

test("a style value that would fetch something is caught", () => {
  for (const v of [
    'url("https://a.invalid/x.png")', "url('//a.invalid/x.png')", "url(https://a.invalid/x.png)",
    'url( "x.png")', 'linear-gradient(red, blue), url("https://a.invalid/x.png")',
    'url("data:image/png;base64,AAAA"), url("https://a.invalid/x.png")',
    'URL("https://a.invalid/x.png")', 'image-set(url("https://a.invalid/x.png") 1x)', 'image-set("x.png" 1x)',
  ]) assert.equal(loads(v), true, v);
});

test("plain values, data: pictures and references inside the copy are kept", () => {
  for (const v of [
    "none", "rgb(0, 0, 0)", "linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))", '"Inter", sans-serif',
    'url("data:image/png;base64,AAAA")', "url(data:image/png;base64,AAAA)", 'url("#grad")', "url(#grad)",
  ]) assert.equal(loads(v), false, v);
});

test("only base64 raster data: pictures count as safe", () => {
  assert.equal(safeData("data:image/webp;base64,UklGRg=="), true);
  assert.equal(safeData("data:image/png;base64,iVBORw0KGgo="), true);
  assert.equal(safeData("data:image/svg+xml;base64,PHN2Zz4="), false, "SVG can carry references");
  assert.equal(safeData("data:text/html;base64,PGI+"), false);
  assert.equal(safeData("https://a.invalid/x.png"), false);
  assert.equal(safeData("data:image/png;base64,AA AA"), false);
  assert.equal(safeData(null), false);
});
