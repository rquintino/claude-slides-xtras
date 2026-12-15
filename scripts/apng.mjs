// Joins same-size PNG screenshots into one animated PNG (APNG). No dependencies.
// Each frame: { png: Buffer, ms: number }. Browsers and GitHub show APNG in a plain <img>.
import zlib from "node:zlib";

function chunks(png) {
  const out = [];
  for (let i = 8; i < png.length;) {
    const len = png.readUInt32BE(i), type = png.toString("ascii", i + 4, i + 8);
    out.push({ type, data: png.subarray(i + 8, i + 8 + len) });
    i += 12 + len;
  }
  return out;
}
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0); head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

export function apng(frames, loops = 0) {
  const first = chunks(frames[0].png);
  const ihdr = first.find(c => c.type === "IHDR").data;
  const w = ihdr.readUInt32BE(0), h = ihdr.readUInt32BE(4);
  const parts = [frames[0].png.subarray(0, 8), chunk("IHDR", ihdr)];
  const actl = Buffer.alloc(8); actl.writeUInt32BE(frames.length, 0); actl.writeUInt32BE(loops, 4);
  parts.push(chunk("acTL", actl));
  let seq = 0;
  frames.forEach((f, i) => {
    const cs = chunks(f.png);
    const hd = cs.find(c => c.type === "IHDR").data;
    if (hd.readUInt32BE(0) !== w || hd.readUInt32BE(4) !== h) throw new Error("frame " + i + " has a different size");
    const fc = Buffer.alloc(26);
    fc.writeUInt32BE(seq++, 0); fc.writeUInt32BE(w, 4); fc.writeUInt32BE(h, 8);
    fc.writeUInt16BE(Math.round(f.ms / 10), 20); fc.writeUInt16BE(100, 22);   // delay in 1/100 s
    parts.push(chunk("fcTL", fc));
    for (const c of cs.filter(c => c.type === "IDAT")) {
      if (i === 0) parts.push(chunk("IDAT", c.data));
      else { const s = Buffer.alloc(4); s.writeUInt32BE(seq++, 0); parts.push(chunk("fdAT", Buffer.concat([s, c.data]))); }
    }
  });
  parts.push(chunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(parts);
}
