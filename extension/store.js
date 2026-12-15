// Storage keys, limits and clean-up rules. Pure functions, shared by the
// extension and the Node tests.
//
// Long-lived keys (chrome.storage.local), written only for decks you switched on:
//   armed:<slug>   time the extension was last used on this deck
//   deck:<slug>    slide index { count, slides: { n: { id, title } } }
//   skip:<slug>    ids of slides marked optional
//   rush:<slug>    the short version is on
//   plan:<slug>    session start and end time
//   track:<slug>   the run being recorded
//   runs:<slug>    finished runs
// Short-lived keys (chrome.storage.session when available, else local; state: is session only).
// Each tab has its own copy, so the same deck open in two tabs cannot mix them up:
//   state:<slug>@<tab>, toggle:<slug>@<tab>, esclock:<slug>@<tab>, trackcmd:<slug>@<tab>, clockreset:<slug>@<tab>
//   hk             time of the last clean-up (local)
//   memonly        true when "Keep slide titles in memory only" is on (local). The slide
//                  index then lives in chrome.storage.session, and skip:, runs: and track:
//                  hold salted hashes of slide ids and no titles (see hash.js)
//   salt           the random salt for those hashes (local)
const DXStore = (() => {
  const DAY = 24 * 3600 * 1000;
  const LONG = ["armed", "deck", "skip", "rush", "plan", "track", "runs"];
  const SHORT = ["state", "toggle", "esclock", "trackcmd", "clockreset"];
  const EXPIRE_MS = 90 * DAY;      // a deck not used for this long is forgotten
  const SHORT_MS = DAY;            // short-lived keys left in local storage
  const MAX_DECKS = 100;           // switched-on decks kept; the least recently used go first
  const SLUG = /^[a-z0-9-]{1,63}$/;
  const SETTINGS = ["hk", "memonly", "salt"];   // global keys, kept by the clean-up

  const key = (kind, slug) => kind + ":" + slug;
  const TAB = /^(?:\d{1,10}|x)$/;   // a tab id; "x" when the tab is not known
  // "deck:abc" -> { kind: "deck", slug: "abc" }; "state:abc@7" -> { ..., tab: "7" }; null for keys that are not ours.
  function parse(k) {
    const i = k.indexOf(":");
    if (i < 0) return null;
    const kind = k.slice(0, i);
    let slug = k.slice(i + 1), tab = null;
    const at = slug.indexOf("@");
    if (at >= 0) {
      if (!SHORT.includes(kind) || !TAB.test(slug.slice(at + 1))) return null;
      tab = slug.slice(at + 1); slug = slug.slice(0, at);
    }
    if (!SLUG.test(slug) || (!LONG.includes(kind) && !SHORT.includes(kind))) return null;
    return tab == null ? { kind, slug } : { kind, slug, tab };
  }
  const keysFor = slug => [...LONG, ...SHORT].map(kind => key(kind, slug));
  // Every key of `items` that belongs to `slug`, the per-tab copies included.
  const keysIn = (items, slug) => Object.keys(items).filter(k => { const p = parse(k); return !!p && p.slug === slug; });

  // Time a short-lived value was written (they all carry one).
  const stamp = v => typeof v === "number" ? v : v && typeof v === "object" && typeof v.at === "number" ? v.at : 0;

  // Which keys of `items` (everything in chrome.storage.local) to remove at `now`.
  function cleanup(items, now) {
    const drop = new Set();
    const armed = new Map();                 // slug -> last used
    for (const k of Object.keys(items)) {
      const p = parse(k);
      if (p && p.kind === "armed") {
        const t = items[k];
        if (typeof t === "number" && t > 0 && t <= now + DAY && now - t < EXPIRE_MS) armed.set(p.slug, t);
      }
    }
    // Too many decks: forget the ones used longest ago.
    const byAge = [...armed.entries()].sort((a, b) => b[1] - a[1]);
    for (const [slug] of byAge.slice(MAX_DECKS)) armed.delete(slug);

    for (const k of Object.keys(items)) {
      if (SETTINGS.includes(k)) continue;
      const p = parse(k);
      if (!p) { drop.add(k); continue; }                            // not ours: an old version, or junk
      if (SHORT.includes(p.kind)) {
        if (!(now - stamp(items[k]) < SHORT_MS)) drop.add(k);
      } else if (!armed.has(p.slug)) drop.add(k);                   // deck switched off, forgotten or expired
    }
    return [...drop];
  }

  // The clean-up reads storage, then removes. A deck switched on in between keeps its data:
  // drop only keys of decks whose "armed" value is still what `before` saw.
  function recheck(drop, before, after) {
    return drop.filter(k => {
      const p = parse(k);
      if (!p) return true;
      const a = key("armed", p.slug);
      return after[a] === before[a];
    });
  }

  return { DAY, SETTINGS, recheck, LONG, SHORT, EXPIRE_MS, SHORT_MS, MAX_DECKS, key, parse, keysFor, keysIn, cleanup };
})();
