// Checks for everything that comes from outside the extension: messages from
// the page, messages from other extension parts, and values read back from
// storage. Pure functions, also loaded by the Node tests.
const DXValidate = (() => {
  const LIMITS = Object.freeze({
    ID: 128,          // slide id
    TITLE: 160,       // slide title
    RUN_TITLE: 80,    // title copy kept inside a run
    SLIDES: 500,      // slides per deck
    SKIPS: 500,       // optional marks per deck
    RUNS: 30,         // saved runs per deck
    RUN_SLIDES: 500,  // slides counted per run
    RUNS_BYTES: 300000,  // rough JSON size of all runs of one deck
    DECK_BYTES: 160000,  // stored slide index of one deck, in bytes
    TOTAL_BYTES: 5000000, // all of local storage; Chrome allows 10 MB
  });
  const BAD_KEYS = new Set(["__proto__"]);       // the one key that changes an object's prototype
  // Control characters, and the bidi overrides that can make text read in a different order.
  const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

  const HAS_CONTROL = new RegExp(CONTROL.source);
  const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;   // half of an emoji pair
  const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
  const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const isTime = v => Number.isFinite(v) && v > 0 && v < 1e14;

  // Text for display: no control characters, trimmed, cut to `max` characters.
  function text(v, max) {
    if (typeof v !== "string") return "";
    return cut(v.slice(0, max * 8).replace(LONE, "").replace(CONTROL, " ").replace(/\s+/g, " ").trim(), max);
  }
  // Cut to `max` UTF-16 units without splitting an emoji (a surrogate pair) in half.
  function cut(v, max) {
    if (v.length <= max) return v;
    const c = v.charCodeAt(max - 1);
    return v.slice(0, c >= 0xD800 && c <= 0xDBFF ? max - 1 : max);
  }
  // A slide id is used as a key. Rejected, not repaired, when it looks wrong.
  function id(v) {
    if (typeof v !== "string" || v.length < 1 || v.length > LIMITS.ID) return null;
    if (HAS_CONTROL.test(v) || BAD_KEYS.has(v) || v.trim() !== v) return null;
    return v;
  }

  // The slug of an artifact frame origin ("https://abc.frame.claudeusercontent.com" -> "abc").
  function slugOf(origin, cfg) {
    if (typeof origin !== "string" || origin.length > 200) return null;
    const m = cfg.frameOrigin.exec(origin);
    return m ? m[1] : null;
  }

  // A slide report the deck posts with window.postMessage. The format is not
  // documented; this accepts only the shape seen on real decks, and the slug
  // always comes from the sender's origin, never from the message.
  function presence(data, origin, cfg) {
    if (!isObj(data) || data.__frame_cap !== true || data.cap !== "room" || data.method !== "presence") return null;
    const slug = slugOf(origin, cfg);
    if (!slug) return null;
    if (!Array.isArray(data.args) || data.args.length < 1 || data.args.length > 4 || !isObj(data.args[0])) return null;
    const c = data.args[0].context;
    if (!isObj(c)) return null;
    const sid = id(c.slideId);
    if (!sid) return null;
    // While the deck is loading it reports slide 0 of 0; that fails here too.
    if (!isInt(c.slideCount, 1, LIMITS.SLIDES) || !isInt(c.slideIndex, 1, c.slideCount)) return null;
    return {
      slug,
      mode: c.mode === "present" ? "present" : "other",
      id: sid,
      title: text(c.slideTitle, LIMITS.TITLE),
      n: c.slideIndex,
      count: c.slideCount,
    };
  }

  // Messages between the extension's own parts. Anything else is dropped.
  // Web pages cannot reach chrome.runtime here (no externally_connectable);
  // this is a second line of defence.
  function runtimeMessage(msg, sender, selfId) {
    if (!sender || sender.id !== selfId || !isObj(msg)) return null;
    const keys = Object.keys(msg);
    if (msg.t === "toggle" && msg.via === "command" && keys.length === 2) return "toggle";
    if (msg.t === "hello" && keys.length === 1) return "hello";
    return null;
  }

  // ---- values read back from storage: cleaned, or null when unusable ----
  function state(v, slug) {
    if (!isObj(v) || v.slug !== slug || !isTime(v.at)) return null;
    const sid = id(v.id);
    if (!sid || !isInt(v.count, 1, LIMITS.SLIDES) || !isInt(v.n, 1, v.count)) return null;
    return { slug, mode: v.mode === "present" ? "present" : "other", id: sid, title: text(v.title, LIMITS.TITLE), n: v.n, count: v.count, at: v.at };
  }
  function deck(v) {
    const out = { count: 0, slides: {} };
    if (!isObj(v)) return out;
    if (isInt(v.count, 1, LIMITS.SLIDES)) out.count = v.count;
    if (isObj(v.slides)) {
      for (const k of Object.keys(v.slides)) {
        const n = Number(k), s = v.slides[k];
        if (!isInt(n, 1, LIMITS.SLIDES) || String(n) !== k || !isObj(s)) continue;
        const sid = id(s.id);
        if (sid) out.slides[n] = { id: sid, title: text(s.title, LIMITS.TITLE) };
      }
    }
    return out;
  }
  function skips(v) {
    if (!Array.isArray(v)) return [];
    const out = new Set();
    for (const x of v.slice(0, LIMITS.SKIPS)) { const sid = id(x); if (sid) out.add(sid); }
    return [...out];
  }
  function plan(v) {
    if (!isObj(v) || !isTime(v.startAt) || !isTime(v.endAt) || v.endAt <= v.startAt || v.endAt - v.startAt > 24 * 3600 * 1000) return null;
    return { startAt: v.startAt, endAt: v.endAt };
  }
  function run(v) {
    if (!isObj(v) || !isTime(v.start) || !isTime(v.last) || !isObj(v.slides) || !Array.isArray(v.order)) return null;
    const out = { start: v.start, last: v.last, total: 0, short: v.short === true, slides: {}, order: [] };
    if (isTime(v.end)) out.end = v.end;
    if (isInt(v.tab, 0, 1e10)) out.tab = v.tab;          // the tab recording it (in-progress runs)
    for (const k of v.order.slice(0, LIMITS.RUN_SLIDES)) {
      const sid = id(k), s = sid && Object.prototype.hasOwnProperty.call(v.slides, sid) ? v.slides[sid] : null;
      if (!isObj(s) || Object.prototype.hasOwnProperty.call(out.slides, sid)) continue;
      const ms = Number.isFinite(s.ms) && s.ms >= 0 && s.ms < 1e9 ? Math.round(s.ms) : 0;
      out.slides[sid] = {
        n: isInt(s.n, 1, LIMITS.SLIDES) ? s.n : null,
        title: text(s.title, LIMITS.RUN_TITLE),
        ms,
        visits: isInt(s.visits, 0, 1e6) ? s.visits : 0,
      };
      out.order.push(sid);
      out.total += ms;
    }
    return out;
  }
  // Newest runs win when the list is too long or too large.
  function runs(v) {
    if (!Array.isArray(v)) return [];
    let out = v.slice(-LIMITS.RUNS).map(run).filter(Boolean);
    const bytes = x => new TextEncoder().encode(JSON.stringify(x)).length;   // real UTF-8 bytes, not characters
    while (out.length > 1 && bytes(out) > LIMITS.RUNS_BYTES) out = out.slice(1);
    return out;
  }

  return { LIMITS, text, id, slugOf, presence, runtimeMessage, state, deck, skips, plan, run, runs, isTime };
})();
