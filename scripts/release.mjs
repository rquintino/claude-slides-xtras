// Builds dist/<package name>-<version>.zip from extension/ and prints its SHA-256.
// The zip is reproducible with the same Node version: same files in, same bytes out (sorted names,
// fixed dates, fixed compression). Another Node version may compress differently.
// No dependencies: Node's zlib does the compression.
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import zlib from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "extension");
const manifest = JSON.parse(readFileSync(join(src, "manifest.json"), "utf8"));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

// Guard rails: the store build must be the shipped manifest, never the test variant.
const fail = msg => { console.error("release: " + msg); process.exit(1); };
if (manifest.version !== pkg.version) fail(`manifest version ${manifest.version} differs from package.json ${pkg.version}`);
const text = JSON.stringify(manifest);
if (/localhost|127\.0\.0\.1|"debugger"|unlimitedStorage|<all_urls>/.test(text)) fail("manifest has a test host or a permission it must not have");
if (JSON.stringify(manifest.permissions) !== JSON.stringify(["storage"])) fail("permissions must be exactly [\"storage\"]");

function files(dir) {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    if (name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}
const list = files(src).map(p => ({ path: p, name: relative(src, p).split(sep).join("/") }))
  .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
// Only the kinds of file the extension uses; anything else left in extension/ stops the build.
for (const f of list) if (!/\.(js|json|html|css|png)$/.test(f.name)) fail("unexpected file in extension/: " + f.name);

// 1980-01-01 00:00, the earliest date a zip can hold.
const DOS_TIME = 0, DOS_DATE = (0 << 9) | (1 << 5) | 1;
const locals = [], centrals = [];
let offset = 0;
for (const f of list) {
  const data = readFileSync(f.path);
  const deflated = zlib.deflateRawSync(data, { level: 9 });
  const name = Buffer.from(f.name, "utf8");
  const crc = zlib.crc32(data);
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
  head.writeUInt16LE(DOS_TIME, 10); head.writeUInt16LE(DOS_DATE, 12); head.writeUInt32LE(crc, 14);
  head.writeUInt32LE(deflated.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(name.length, 26); head.writeUInt16LE(0, 28);
  locals.push(head, name, deflated);
  const cen = Buffer.alloc(46);
  cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
  cen.writeUInt16LE(DOS_TIME, 12); cen.writeUInt16LE(DOS_DATE, 14); cen.writeUInt32LE(crc, 16);
  cen.writeUInt32LE(deflated.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(name.length, 28);
  cen.writeUInt32LE(0o100644 * 65536, 38); cen.writeUInt32LE(offset, 42);
  centrals.push(cen, name);
  offset += head.length + name.length + deflated.length;
}
const central = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10);
end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
const zip = Buffer.concat([...locals, central, end]);

mkdirSync(join(root, "dist"), { recursive: true });
const pkgName = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name;
const out = join(root, "dist", `${pkgName}-${manifest.version}.zip`);
writeFileSync(out, zip);
const sha = createHash("sha256").update(zip).digest("hex");
writeFileSync(out + ".sha256", `${sha}  ${pkgName}-${manifest.version}.zip\n`);
console.log(`${relative(root, out)}  ${list.length} files, ${zip.length} bytes`);
console.log(`SHA-256  ${sha}`);
