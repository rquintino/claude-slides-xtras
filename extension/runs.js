// Track mode: time per slide, kept as runs. Pure functions, shared by the
// content script and the Node tests.
//
// run = { start, last, end?, total, short, slides: { [slideId]: { n, title, ms, visits } }, order: [slideId] }
//   total: ms counted on slides; short: the short version was on when the run started.
const SlideRuns = (() => {
  // Cut to `max` UTF-16 units without splitting an emoji (a surrogate pair) in half.
  const cut = (v, max) => v.length <= max ? v
    : v.slice(0, v.charCodeAt(max - 1) >= 0xD800 && v.charCodeAt(max - 1) <= 0xDBFF ? max - 1 : max);
  const MIN_VISIT_MS = 1000;    // flipping past a slide is not presenting it
  const MAX_SLIDES = 500;       // slides counted in one run
  const TITLE = 80;             // title copy kept in a run
  const pad = n => String(n).padStart(2, "0");
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  function fmt(ms) {
    const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return h ? h + ":" + pad(m) + ":" + pad(s % 60) : m + ":" + pad(s % 60);
  }
  function label(run) {
    const d = new Date(run.start);
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  const newRun = (now, short) => ({ start: now, last: now, total: 0, short: !!short, slides: {}, order: [] });

  // Count a visit of `ms` on slide v = { id, n, title }. Returns false if not counted.
  function addVisit(run, v, ms) {
    if (!(ms >= MIN_VISIT_MS) || typeof v.id !== "string" || v.id === "__proto__") return false;
    if (!has(run.slides, v.id)) {
      if (run.order.length >= MAX_SLIDES) return false;
      run.slides[v.id] = { n: v.n, title: "", ms: 0, visits: 0 };
      run.order.push(v.id);
    }
    const s = run.slides[v.id];
    s.ms += ms; s.visits++; s.n = v.n; s.title = cut(String(v.title || ""), TITLE);
    run.total += ms;
    return true;
  }

  // One row per slide of the deck, in deck order, then slides that are only in runs
  // (removed since). times[i] = ms in runs[i], or null if the slide was not shown.
  function table(deckSlides, runs) {
    // A deck may use one id on two slides. Times are kept per id, so only the first such row gets them.
    const seen = new Set();
    const row = (n, id, title) => {
      const first = !seen.has(id);
      seen.add(id);
      const times = runs.map(r => first && has(r.slides, id) ? r.slides[id].ms : null);
      const got = times.filter(t => t != null);
      return { n, id, title, times, avg: got.length ? got.reduce((a, b) => a + b, 0) / got.length : null };
    };
    const rows = deckSlides.map(s => row(s.n, s.id, s.title));
    const known = new Set(deckSlides.map(s => s.id));
    for (const r of runs) {
      for (const id of r.order) {
        if (known.has(id) || !has(r.slides, id)) continue;
        known.add(id);
        rows.push(row(null, id, r.slides[id].title));
      }
    }
    return { rows, totals: runs.map(r => r.total) };
  }

  // One CSV cell. Text that a spreadsheet would read as a formula (= + - @, or a
  // leading tab or carriage return) gets a leading apostrophe, so it stays text.
  // Numbers we produce ourselves are left alone.
  function cell(v) {
    if (typeof v === "number") return String(v);
    let s = String(v == null ? "" : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function csv(deckSlides, runs) {
    const secs = ms => ms == null ? "" : Math.round(ms / 1000);
    const { rows, totals } = table(deckSlides, runs);
    const lines = [["slide", "id", "title", ...runs.map(label), "average"].map(cell).join(",")];
    for (const r of rows) lines.push([r.n == null ? "" : r.n, r.id, r.title || "", ...r.times.map(secs), secs(r.avg)].map(cell).join(","));
    lines.push(["", "", "total (seconds)", ...totals.map(secs), ""].map(cell).join(","));
    return lines.join("\r\n");
  }

  return { MIN_VISIT_MS, MAX_SLIDES, fmt, label, newRun, addVisit, table, cell, csv };
})();
