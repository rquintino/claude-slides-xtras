// Checks with no dependencies: syntax, banned APIs, and the shipped manifest.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const ext = join(root, "extension");
const fails = [];
const fail = (file, msg) => fails.push(relative(root, file) + ": " + msg);
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

// 1. Syntax of every script we ship or run.
const scripts = [...walk(ext), ...walk(join(root, "scripts")), ...walk(join(root, "test"))].filter(f => /\.(m?js)$/.test(f));
for (const f of scripts) {
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); }
  catch (e) { fail(f, "syntax error\n" + e.stderr); }
}

// 2. Things the extension must never do.
const banned = [
  [/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/, "HTML from strings"],
  [/\beval\s*\(|new\s+Function\b|setTimeout\s*\(\s*["'`]|setInterval\s*\(\s*["'`]/, "code from strings"],
  [/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|navigator\.connection/, "network access"],
  [/https?:\/\/(?!(www\.)?w3\.org\/)/, "a URL in code (no network, no remote resources)"],
  [/chrome\.debugger|chrome\.scripting|chrome\.tabs\.(captureVisibleTab|executeScript)|chrome\.downloads/, "an API we do not ship"],
  [/mode:\s*["']open["']/, "an open shadow root"],
  [/share(-core)?\.js|batch.?share|["'`]share[:"'`]/i, "a trace of the removed share tool"],
];
for (const f of walk(ext)) {
  if (![".js", ".html", ".css", ".json"].includes(extname(f))) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const [re, why] of banned) {
      if (extname(f) === ".json" && why.startsWith("a URL")) continue;   // the manifest's match patterns are checked below
      if (re.test(line.replace(/^\s*\/\/.*$/, ""))) fail(f, `line ${i + 1}: ${why}`);
    }
    if (/[​-‏‪-‮⁦-⁩﻿]/.test(line)) fail(f, `line ${i + 1}: invisible character`);
  });
}
// Every listener on a user-input event checks isTrusted.
for (const f of walk(ext).filter(f => f.endsWith(".js"))) {
  const src = readFileSync(f, "utf8");
  // A literal input-event name, or a variable (a loop over event names) is checked the same way.
  const re = /addEventListener\(\s*(?:["'](keydown|keyup|keypress|click|pointerdown|pointermove|pointerenter|mousedown|wheel)["']|([A-Za-z_$][\w$]*))\s*,\s*([^\n]*(?:\n[^\n]*){0,6})/g;
  for (let m; (m = re.exec(src));) {
    const rest = m[3];
    const named = /^(\w+)\s*,/.exec(rest);
    const body = named ? (new RegExp("function " + named[1] + "\\s*\\([^)]*\\)\\s*\\{([\\s\\S]{0,200})").exec(src) || [])[1] || "" : rest;
    const first = rest.split("\n")[0];
    if (!/isTrusted/.test(body) && !/stopPropagation\(\)\);?\s*$/.test(first)) fail(f, `a ${m[1] || m[2]} listener without an isTrusted check: ${rest.slice(0, 60)}`);
  }
}

// 3. The shipped manifest.
const man = JSON.parse(readFileSync(join(ext, "manifest.json"), "utf8"));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const mf = join(ext, "manifest.json");
if (man.manifest_version !== 3) fail(mf, "manifest_version must be 3");
if (!eq(man.permissions, ["storage"])) fail(mf, "permissions must be exactly [\"storage\"]");
for (const k of ["host_permissions", "optional_permissions", "optional_host_permissions", "externally_connectable", "web_accessible_resources", "action", "update_url", "key"]) {
  if (k in man) fail(mf, k + " must not be set");
}
const matches = man.content_scripts.flatMap(c => c.matches).sort();
if (!eq(matches, ["https://*.frame.claudeusercontent.com/*", "https://claude.ai/*"])) fail(mf, "unexpected match patterns: " + matches);
const csp = man.content_security_policy && man.content_security_policy.extension_pages;
if (!csp || !/script-src 'self'(;|$)/.test(csp) || /unsafe|http|\*/.test(csp)) fail(mf, "weak extension CSP: " + csp);
// "Claude" may appear only to say what the extension works with ("... for Claude ..."), never first.
if (/anthropic/i.test(man.name) || /^\s*claude/i.test(man.name) || (/claude/i.test(man.name) && !/\bfor claude\b/i.test(man.name))) {
  fail(mf, "the name must not lead with Claude or use Anthropic");
}
// Chrome Web Store limits: name 45 characters, description 132.
if ([...man.name].length > 45) fail(mf, "name is longer than 45 characters");
if ([...man.description].length > 132) fail(mf, "description is longer than 132 characters");
for (const c of man.content_scripts) for (const js of c.js) {
  try { statSync(join(ext, js)); } catch (e) { fail(mf, "missing script " + js); }
}
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (pkg.version !== man.version) fail(mf, `version ${man.version} differs from package.json ${pkg.version}`);
if (pkg.dependencies && Object.keys(pkg.dependencies).length) fail(join(root, "package.json"), "no runtime dependencies");
for (const [n, v] of Object.entries(pkg.devDependencies || {})) if (!/^\d+\.\d+\.\d+$/.test(v)) fail(join(root, "package.json"), `${n} must be pinned exactly`);

if (fails.length) { console.error(fails.join("\n")); console.error(`\n${fails.length} problem(s)`); process.exit(1); }
console.log(`lint ok: ${scripts.length} scripts, manifest checked`);
