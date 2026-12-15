// Listens for the deck's slide reports ("presence" messages) in whichever frame
// receives them, and publishes the current slide for the deck's own frames.
// The slide index (titles and ids) is saved only for decks you switched on: in
// chrome.storage.local, or in chrome.storage.session (memory only) when
// "Keep slide titles in memory only" is on.
const DXPresence = (() => {
  const seenAt = new Map();           // slug -> time of its last valid report
  const RECENT_MS = 30 * 60 * 1000;
  // seen: valid reports so far; recent(slug): that deck reported in the last 30 minutes.
  const api = { seen: 0, recent: slug => Date.now() - (seenAt.get(slug) || 0) < RECENT_MS };
  const last = new Map();             // slug -> { sig, at }: skip writes that change nothing
  const armed = new Map();            // slug -> switched on (cached)
  let writes = [], dropped = 0;       // rate limit: a page could post thousands of reports
  let memonly = null;                 // "Keep slide titles in memory only" (cached)

  async function memOnly() {
    if (memonly !== null) return memonly;
    try { memonly = (await chrome.storage.local.get("memonly")).memonly === true; } catch (e) { memonly = false; }
    return memonly;
  }

  async function isArmed(slug) {
    if (armed.has(slug)) return armed.get(slug);
    let on = false;
    try { const got = await chrome.storage.local.get("armed:" + slug); on = typeof got["armed:" + slug] === "number"; } catch (e) {}
    armed.set(slug, on);
    return on;
  }
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.memonly) memonly = changes.memonly.newValue === true;
      for (const k of Object.keys(changes)) {
        if (!k.startsWith("armed:")) continue;
        const slug = k.slice(6), on = typeof changes[k].newValue === "number";
        armed.set(slug, on);
        const prev = last.get(slug);                // switched on: index the slide on screen now
        if (on && prev) remember(JSON.parse(prev.sig));
      }
    });
  } catch (e) {}

  // Add this slide to the deck's index. Only for decks that are switched on.
  // One write at a time per frame, so two quick reports cannot overwrite each other.
  let queue = Promise.resolve();
  const remember = s => { queue = queue.then(() => save(s)); };
  async function save(s) {
    if (!(await isArmed(s.slug))) return;
    const key = "deck:" + s.slug;
    try {
      const mem = await memOnly();
      const area = mem ? chrome.storage.session : chrome.storage.local;
      const got = await area.get(key);
      const deck = DXValidate.deck(got[key]);
      // Slides added or removed: a slide reported at a new number drops its old one.
      // Otherwise two numbers may share an id (a deck can repeat one), so both stay.
      if (deck.count !== s.count) {
        for (const n of Object.keys(deck.slides)) {
          if (deck.slides[n].id === s.id && Number(n) !== s.n) delete deck.slides[n];
        }
      }
      const cur = deck.slides[s.n];
      if (cur && cur.id === s.id && cur.title === s.title && deck.count === s.count) return;
      deck.slides[s.n] = { id: s.id, title: s.title };
      deck.count = s.count;
      for (const n of Object.keys(deck.slides)) if (Number(n) > s.count) delete deck.slides[n];
      // Byte budgets: one deck cannot grow past DECK_BYTES, and no deck grows once
      // local storage holds TOTAL_BYTES, so a hostile deck cannot fill the quota.
      const L = DXValidate.LIMITS;
      if (new TextEncoder().encode(JSON.stringify(deck)).length > L.DECK_BYTES) return;
      let used = 0;
      try { used = await area.getBytesInUse(null); } catch (e) { if (!mem) return; }
      if (used > L.TOTAL_BYTES) return;
      if (armed.get(s.slug) !== true) return;      // switched off (Forget, Clear all) while this ran
      if (memonly !== mem) return;                 // the setting changed while this ran
      await area.set({ [key]: deck });
    } catch (e) {}
  }

  window.addEventListener("message", e => {
    // A page can build its own MessageEvent with any origin and dispatch it; our listener
    // would see it. Only a real postMessage (isTrusted, origin set by the browser) counts.
    if (!e.isTrusted) return;
    // Cheap checks first; the full check is in DXValidate.presence.
    if (typeof e.data !== "object" || e.data === null || e.data.method !== "presence") return;
    const s = DXValidate.presence(e.data, e.origin, DXConfig);
    if (!s) return;
    api.seen++;
    const now = Date.now();
    if (seenAt.size > 50 && !seenAt.has(s.slug)) seenAt.clear();
    seenAt.set(s.slug, now);
    const sig = JSON.stringify(s), prev = last.get(s.slug);
    // The deck repeats its report; refresh the stored copy every 2 s, not on every message.
    if (prev && prev.sig === sig && now - prev.at < 2000) return;
    writes = writes.filter(t => now - t < 1000);
    if (writes.length >= 20) { dropped++; return; }
    writes.push(now);
    if (last.size > 50 && !last.has(s.slug)) last.clear();
    last.set(s.slug, { sig, at: now });
    remember(s);                                    // cheap when the slide is already indexed
    DXEph.setMem({ ["state:" + s.slug]: { ...s, at: now } });
  }, true);

  return api;
})();
