// Local mock of the pages the extension runs on, for tests and demo recordings.
//   http://app.localhost:PORT/?deck=<slug>     the host page (stands in for the chat app)
//   http://<slug>.frame.localhost:PORT/wrapper the artifact wrapper frame
//   http://<slug>.frame.localhost:PORT/deck    the deck itself (synthetic content)
// The slug "evil" serves a hostile deck (see hostile.js).
// *.localhost resolves to the loopback address in Chromium, so no DNS set-up is needed.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const file = name => readFileSync(join(here, name));

const page = (title, head, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${body}</body></html>`;

const APP = slug => page("Demo workspace", `<style>
  html, body { margin: 0; height: 100%; background: #f4f4f2; font-family: system-ui, sans-serif; }
  header { height: 44px; display: flex; align-items: center; gap: 12px; padding: 0 16px; font-size: 16px; color: #333; border-bottom: 1px solid #e2e2de; box-sizing: border-box; }
  header b { font-weight: 600; }
  iframe { position: absolute; top: 44px; left: 0; width: 100%; height: calc(100% - 44px); border: 0; }
  body.full header { display: none; } body.full iframe { top: 0; height: 100%; }
</style>`, `<header><b>Demo workspace</b><span>Synthetic page for tests</span></header>
<iframe id="artifact" src="http://${slug}.frame.localhost:${"$PORT"}/wrapper${"$QS"}" allow="fullscreen; clipboard-write"></iframe>
<script>if (new URLSearchParams(location.search).get("full") === "1") document.body.classList.add("full");</script>`);

const WRAPPER = page("Artifact", `<style>html, body { margin: 0; height: 100%; overflow: hidden; background: #0b1416; }
  iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }</style>`,
  `<iframe id="deck" src="/deck${"$QS"}" allow="fullscreen; clipboard-write"></iframe>`);

const DECK = hostile => page("Deck", `<link rel="stylesheet" href="/deck.css">`,
  `<div id="stage"></div><script src="/deck.js"></script>${hostile ? `<script src="/hostile.js"></script>` : ""}`);

// ---- simple synthetic illustrations ----
const svg = (w, h, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`;
const bg = (w, h, a) => `<rect width="${w}" height="${h}" rx="24" fill="${a}"/>`;
const pot = (x, y, s, leaf) => `<g transform="translate(${x} ${y}) scale(${s})">
  <path d="M-60 0 L60 0 L46 90 L-46 90 Z" fill="#c2410c"/><rect x="-66" y="-14" width="132" height="22" rx="6" fill="#ea580c"/>
  ${[[-30, -70, -25], [0, -100, 0], [30, -70, 25], [-14, -45, -40], [16, -45, 40]].map(([lx, ly, r]) => `<ellipse cx="${lx}" cy="${ly}" rx="18" ry="34" transform="rotate(${r} ${lx} ${ly})" fill="${leaf}"/>`).join("")}
  <path d="M0 -10 L0 -90" stroke="#166534" stroke-width="6"/></g>`;
const bars = (w, h, vals, color, labels) => {
  const max = Math.max(...vals), bw = (w - 120) / vals.length;
  return vals.map((v, i) => {
    const bh = (h - 140) * v / max, x = 70 + i * bw, y = h - 60 - bh;
    return `<rect x="${x + 6}" y="${y}" width="${bw - 12}" height="${bh}" rx="6" fill="${color}"/>` +
      `<text x="${x + bw / 2}" y="${h - 30}" font-size="20" fill="#cfe9e5" text-anchor="middle" font-family="sans-serif">${labels[i]}</text>`;
  }).join("");
};
const ART = {
  "basil": svg(800, 600, bg(800, 600, "#14532d", "#0f766e") + pot(400, 380, 2.2, "#4ade80")),
  "mint": svg(800, 600, bg(800, 600, "#134e4a", "#065f46") + pot(400, 380, 2.2, "#6ee7b7")),
  "rosemary": svg(800, 600, bg(800, 600, "#1e3a3a", "#334155") + pot(400, 380, 2.2, "#86b6a0")),
  "pots": svg(800, 600, bg(800, 600, "#3f2a1d", "#7c2d12") + pot(220, 400, 1.4, "#4ade80") + pot(400, 400, 1.6, "#a3e635") + pot(580, 400, 1.4, "#6ee7b7")),
  "lamp": svg(800, 600, bg(800, 600, "#1f2937", "#0f172a") + `<rect x="150" y="120" width="500" height="34" rx="17" fill="#e5e7eb"/><path d="M170 154 L110 520 L690 520 L630 154 Z" fill="#fde68a" opacity=".28"/>` + pot(400, 430, 1.3, "#4ade80")),
  "scissors": svg(800, 600, bg(800, 600, "#0f766e", "#134e4a") + `<g fill="none" stroke="#fbb315" stroke-width="18"><circle cx="300" cy="420" r="60"/><circle cx="500" cy="420" r="60"/><path d="M340 375 L560 140 M460 375 L240 140"/></g>`),
  "sun-hours": svg(1000, 560, bg(1000, 560, "#0f2a2e", "#0b1d20") + `<text x="60" y="70" font-size="30" fill="#fff" font-family="sans-serif">Light hours per day (illustrative)</text>` +
    bars(1000, 560, [8, 9, 11, 13, 14, 15, 15, 14, 12, 10, 9, 8], "#fbb315", ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"])),
  "water-chart": svg(1000, 560, bg(1000, 560, "#0f2a2e", "#0b1d20") + `<text x="60" y="70" font-size="30" fill="#fff" font-family="sans-serif">Days between watering (illustrative)</text>` +
    bars(1000, 560, [2, 3, 2, 6, 7, 5, 4], "#2dd4bf", ["Basil", "Parsley", "Mint", "Thyme", "Rosemary", "Sage", "Chives"])),
  "season-chart": svg(1000, 560, bg(1000, 560, "#0f2a2e", "#0b1d20") + `<text x="60" y="70" font-size="30" fill="#fff" font-family="sans-serif">Harvest per season (illustrative)</text>` +
    bars(1000, 560, [3, 9, 10, 4], "#5eead4", ["Spring", "Summer", "Autumn", "Winter"])),
};

export function startMock(port = 0) {
  const server = createServer((req, res) => {
    const host = String(req.headers.host || "").replace(/:\d+$/, "");
    const url = new URL(req.url, "http://x");
    const send = (type, body, code = 200) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    const qs = url.search || "";
    const actualPort = server.address().port;
    const fill = s => s.replaceAll("$PORT", actualPort).replaceAll("$QS", qs.replace(/[<>"']/g, ""));
    if (host === "app.localhost") {
      const slug = (url.searchParams.get("deck") || "demo").replace(/[^a-z0-9-]/g, "").slice(0, 40) || "demo";
      return send("text/html", fill(APP(slug)));
    }
    const m = /^([a-z0-9-]+)\.frame\.localhost$/.exec(host);
    if (!m) return send("text/plain", "not found", 404);
    const hostile = m[1] === "evil";
    if (url.pathname === "/wrapper") return send("text/html", fill(WRAPPER));
    if (url.pathname === "/deck") return send("text/html", DECK(hostile));
    if (url.pathname === "/deck.js") return send("text/javascript", file("deck.js"));
    if (url.pathname === "/deck.css") return send("text/css", file("deck.css"));
    if (url.pathname === "/hostile.js" && hostile) return send("text/javascript", file("hostile.js"));
    if (url.pathname === "/media/clip.webm") return send("video/webm", file("media/clip.webm"));
    const art = /^\/media\/([a-z-]+)\.svg$/.exec(url.pathname);
    if (art && ART[art[1]]) return send("image/svg+xml", ART[art[1]]);
    send("text/plain", "not found", 404);
  });
  return new Promise(resolve => server.listen(port, "127.0.0.1", () => resolve({ port: server.address().port, close: () => new Promise(r => server.close(r)) })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await startMock(Number(process.argv[2]) || 4173);
  console.log(`mock deck: http://app.localhost:${port}/?deck=demo`);
}
