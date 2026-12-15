// Starts the mock pages and a Chromium with the test build of the extension.
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { startMock } from "../mock/server.mjs";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const sleep = ms => new Promise(r => setTimeout(r, ms));

function loadPlaywright() {
  try { return require("playwright"); } catch (e) {}
  return require(process.env.PLAYWRIGHT_PATH || "/opt/node-tools/node_modules/playwright");
}

export async function launch({ viewport = { width: 1280, height: 800 }, scale = 1, recordVideo } = {}) {
  // DX_KEEP_BUILD=1 keeps a hand-edited .test-ext (for checking that a test catches a broken guard).
  if (!process.env.DX_KEEP_BUILD) execFileSync(process.execPath, [join(root, "scripts", "build-test-ext.mjs")], { stdio: "ignore" });
  const ext = join(root, ".test-ext");
  const mock = await startMock(0);
  const profile = mkdtempSync(join(tmpdir(), "dx-profile-"));
  const { chromium } = loadPlaywright();
  let ctx, sw;
  try {
    ctx = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      headless: true,
      viewport,
      locale: "en-GB",
      env: { ...process.env, LANG: "en_GB.UTF-8" },   // 24-hour time inputs, whatever the machine uses
      deviceScaleFactor: scale,
      ...(recordVideo ? { recordVideo } : {}),          // only the demo recorder sets this
      args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
    });
    [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent("serviceworker");
  } catch (e) {                                       // fail fast: nothing left running or on disk
    if (ctx) await ctx.close().catch(() => {});
    await mock.close().catch(() => {});
    rmSync(profile, { recursive: true, force: true });
    throw e;
  }
  const base = `http://app.localhost:${mock.port}`;
  const h = {
    ctx, sw, mock, base,
    // Everything the extension stored, read from inside the extension.
    storage: (area = "local") => sw.evaluate(a => chrome.storage[a].get(null), area),
    setStorage: items => sw.evaluate(i => chrome.storage.local.set(i), items),
    async open(slug = "demo", qs = "") {
      const page = await ctx.newPage();
      await page.goto(`${base}/?deck=${slug}${qs ? "&" + qs : ""}`);
      const deck = await h.deckFrame(page);
      return { page, deck };
    },
    async deckFrame(page) {
      for (let i = 0; i < 100; i++) {
        const f = page.frames().find(f => /\/deck/.test(f.url()));
        if (f) { await f.waitForFunction(() => window.deckApi); return f; }
        await sleep(50);
      }
      throw new Error("deck frame not found");
    },
    slide: deck => deck.evaluate(() => window.deckApi.n),
    async close() {
      await ctx.close();
      await mock.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
  return h;
}
