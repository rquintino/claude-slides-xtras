// Builds a copy of extension/ for the tests in .test-ext/.
// The copy matches local mock pages (http://app.localhost and http://<slug>.frame.localhost)
// instead of the real sites. The shipped manifest in extension/ is never changed.
import { cpSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "extension"), out = join(root, ".test-ext");
rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true });

const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
const swap = { "https://claude.ai/*": "http://app.localhost/*", "https://*.frame.claudeusercontent.com/*": "http://*.frame.localhost/*" };
for (const cs of manifest.content_scripts) {
  cs.matches = cs.matches.map(m => {
    if (!swap[m]) throw new Error("unexpected match pattern " + m);
    return swap[m];
  });
}
manifest.name += " (test build)";
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
writeFileSync(join(out, "config.js"), `// Test build only. See scripts/build-test-ext.mjs.
const DXConfig = Object.freeze({
  frameOrigin: /^http:\\/\\/([a-z0-9-]{1,63})\\.frame\\.localhost(?::\\d{1,5})?$/,
  frameHost: /^([a-z0-9-]{1,63})\\.frame\\.localhost$/,
});
`);
console.log("test extension built in " + out);
