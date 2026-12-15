// Runs in the artifact frames. Shows the slide search, the clock, the image
// gallery and the runs table, and moves the deck by sending it the same keys a
// presenter would press (PageDown, PageUp, Home, End).
//
// Safety rules in this file:
// - Every handler for keys, pointer, clicks and the wheel ignores events the
//   page made up (isTrusted is false). The page cannot press our buttons.
// - All our UI lives in closed shadow roots; the page cannot read or reach it.
// - Nothing happens on a deck until you switch the extension on there yourself
//   (Ctrl+E or the toolbar shortcut). Until then no key, wheel or pointer
//   event is touched and nothing about the deck is saved.
// - Text from the deck is only ever shown with textContent.
(() => {
  // self.origin, not location.origin: a deck drawn in an about:srcdoc or blob: frame
  // has the artifact's origin, but its location.origin reads "null".
  const SLUG = DXValidate.slugOf(self.origin, DXConfig);
  if (!SLUG) return;

  const V = DXValidate, L = V.LIMITS;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const KEYCODES = { PageDown: 34, PageUp: 33, Home: 36, End: 35 };
  const VERSION = (() => { try { const m = chrome.runtime.getManifest(); return m.version_name || m.version; } catch (e) { return "?"; } })();
  const K = kind => kind + ":" + SLUG;
  const local = chrome.storage.local;
  // "Keep slide titles in memory only" (options page): the slide index is read from
  // memory, and optional marks and runs are saved with salted id hashes, no titles.
  let memonly = false, salt = "";
  const hashes = new Map();                   // slide id -> its saved hash
  const hid = id => {
    if (!salt || typeof id !== "string") return null;
    if (!hashes.has(id)) { if (hashes.size > 2000) hashes.clear(); hashes.set(id, DXHash.sid(salt, SLUG, id)); }
    return hashes.get(id);
  };
  const keep = id => memonly && salt ? hid(id) : id;   // the id as saved
  const idxArea = () => memonly ? chrome.storage.session : local;

  let state = null;            // { slug, mode, id, title, n, count } from the deck's slide reports
  let deck = { slides: {}, count: 0 };
  let busy = false;
  let armed = false;           // switched on for this deck (see header)
  let armedAt = 0;

  let host, root, panel, input, list, pv, foot, bodyEl, runsBox, toastHost, toastEl;
  // Slide previews: n -> { id, sig, node, w, h }. Memory only; never saved (see preview.js).
  const previews = new Map();
  const MAX_PREVIEWS = 400;
  let viewRuns = false;
  let open = false, results = [], sel = 0, selMoved = false, prevActive = null;
  const KEY_E = DXKeys.mac ? "Cmd+E" : "Ctrl+E";

  // ---------- styles: one constructed sheet, shared by all our shadow roots ----------
  // A constructed sheet is not subject to the page's style CSP; a <style> element is the fallback.
  let sheet = null;
  function shadow(hostEl) {
    const r = hostEl.attachShadow({ mode: "closed" });
    try {
      if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); }
      r.adoptedStyleSheets = [sheet];
    } catch (e) {
      const st = document.createElement("style"); st.textContent = CSS; r.append(st);
    }
    return r;
  }
  // Moving a host (into or out of the fullscreen element) drops the keyboard focus.
  // Give it back to the field that had it, so Esc and typing still reach the box.
  function remount(h, r) {
    const had = r && r.activeElement;
    mount().append(h);
    if (had && had.isConnected && document.activeElement !== h) { try { had.focus(); } catch (e) {} }
  }
  const uiHosts = new WeakSet();                  // our own UI hosts: left out of slide previews
  const isOurs = n => uiHosts.has(n);
  const newHost = () => {
    const h = document.createElement("div");
    uiHosts.add(h);
    h.style.setProperty("all", "initial", "important");
    return h;
  };

  // ---------- switched on / off ----------
  function arm() {
    const now = Date.now();
    if (!armed) toast(memonly
      ? "Switched on for this deck. Slide titles stay in memory until Chrome closes. Marks and timings are saved in this browser without titles."
      : "Switched on for this deck. Its slide titles, marks and timings are saved in this browser only. Forget this deck in search removes them.", 7000);
    if (!armed) setTimeout(snapSoon, 0);
    armed = true;
    if (now - armedAt > 3600 * 1000) { armedAt = now; local.set({ [K("armed")]: now }).catch(() => {}); }
  }
  async function forget() {
    const keys = DXStore.keysFor(SLUG);
    armed = false; armedAt = 0;
    previews.clear(); clearTimeout(snapT); snapT = 0;
    deck = { slides: {}, count: 0 }; skips = new Set(); rush = false; plan = null; runs = []; run = null; visit = null;
    clearTimeout(runSaveT); runSaveT = 0;
    close(); closePlan(); zoomOff(); updateClock();
    try { await local.remove(keys); } catch (e) {}
    try { await chrome.storage.session.remove(K("deck")); } catch (e) {}
    await DXEph.remove(keys.filter(k => !k.startsWith("state:")));
    toast(chrome.runtime.getManifest().name + " forgot this deck. Press " + KEY_E + " to switch it on again.", 4000);
  }

  // ---------- short version: slides marked optional are passed over while it is on ----------
  let skips = new Set(), rush = false;
  const idAt = n => state && n === state.n ? state.id : deck.slides[n] && deck.slides[n].id;
  // Marked optional, saved either way (plain id, or its hash in memory-only mode).
  const optional = id => !!id && (skips.has(id) || (!!salt && skips.has(hid(id))));
  const isSkip = n => optional(idAt(n));
  function rushTarget(from, dir, count) {
    for (let t = from + dir; t >= 1 && t <= count; t += dir) if (!isSkip(t)) return t;
    return null;
  }

  // ---------- reading what is stored ----------
  async function load() {
    try {
      const got = await local.get([K("armed"), K("deck"), K("skip"), K("rush"), K("plan"), K("runs"), K("track"), "memonly", "salt"]);
      const a = got[K("armed")];
      armed = V.isTime(a); armedAt = armed ? a : 0;
      memonly = got.memonly === true;
      if (DXHash.isSalt(got.salt)) salt = got.salt;
      else if (memonly) { salt = DXHash.newSalt(); local.set({ salt }).catch(() => {}); }   // removed by hand: make a new one
      hashes.clear();
      let idx = memonly ? undefined : got[K("deck")];
      if (memonly) { try { idx = (await chrome.storage.session.get(K("deck")))[K("deck")]; } catch (e) {} }
      deck = V.deck(idx);
      if (memonly && run) { closeVisit(Date.now()); run = DXHash.mapRun(run, keep, true); }
      skips = new Set(V.skips(got[K("skip")]));
      rush = got[K("rush")] === true;
      plan = V.plan(got[K("plan")]);
      runs = V.runs(got[K("runs")]);
      const r = V.run(got[K("track")]);
      if (r && armed) resumeRun(r);
      const eph = await DXEph.get([K("state"), K("clockreset")]);
      if (V.isTime(eph[K("clockreset")])) resetAt = eph[K("clockreset")];   // before setState starts the clock
      if (resetAt && presentSince && presentSince > resetAt && Date.now() - resetAt < STALE) presentSince = resetAt;
      const s = V.state(eph[K("state")], SLUG);
      if (!state && s && Date.now() - s.at < 4000) setState(s);     // only a fresh report counts
      if (open) render();
      refreshClock();
    } catch (e) {}
    housekeeping();
  }
  // A run was recording when the page closed. Which frame shows the deck (and so
  // keeps the run) is known only once the page is laid out.
  async function resumeRun(r) {
    if (document.readyState !== "complete") await new Promise(ok => addEventListener("load", ok, { once: true }));
    await sleep(300);
    if (!armed || run || !trackerFrame()) return;
    await DXEph.ready;
    const stale = Date.now() - r.last >= STALE_RUN;
    // A run another tab is recording stays with that tab.
    if (!stale && r.tab != null && DXEph.tab() != null && r.tab !== DXEph.tab()) return;
    run = r;
    if (run.tab == null) run.tab = DXEph.tab();
    if (Date.now() - r.last < STALE_RUN) trackSync();
    else finishRun(r.last);
  }
  // At most once a day, drop expired and unknown data (the service worker also does this).
  async function housekeeping() {
    try {
      const { hk } = await local.get("hk");
      if (V.isTime(hk) && Date.now() - hk < DXStore.DAY) return;
      await local.set({ hk: Date.now() });
      const all = await local.get(null);
      const drop = DXStore.cleanup(all, Date.now());
      if (drop.length) await local.remove(DXStore.recheck(drop, all, await local.get(null)));
    } catch (e) {}
  }

  function setState(s) {
    const prev = state;
    const moved = !state || state.n !== s.n || state.mode !== s.mode;
    const changed = moved || state.id !== s.id || state.title !== s.title || state.count !== s.count;
    state = s;
    if (open && changed) render();                  // the deck repeats its report; a redraw would reset the list
    updateClock();
    if (moved) zoomOff();                           // a zoomed image belongs to the slide it came from
    if (prev && prev.n !== s.n) rushPast(prev.n);
    if (moved || !previews.has(s.n)) snapSoon();    // keep a preview of each slide shown
    trackSync();
  }
  // Landed on an optional slide anyway (a click, a key we did not catch): carry on, behind the curtain.
  function rushPast(from) {
    if (!armed || !rush || busy || state.mode !== "present" || !optional(state.id)) return;
    if (!trackerFrame()) return;                     // a wrapper frame must not jump, nor take the focus from the deck
    const dir = state.n > from ? 1 : -1;
    const t = rushTarget(state.n, dir, state.count) || rushTarget(state.n, -dir, state.count);
    if (t) jump(t, true);
  }
  let lastToggle = 0;
  // `fallback`: only the keyboard command may open search in a frame that never got
  // the focus. A request read from storage can come from another tab and never does.
  function toggleOnce(fallback) {                       // the same request can arrive by two routes
    if (Date.now() - lastToggle < 400) return;
    lastToggle = Date.now();
    toggleWhenFocused(fallback);
  }

  try {
    chrome.runtime.onMessage.addListener((msg, sender) => {
      // Only the extension's own keyboard command, sent by the service worker.
      if (V.runtimeMessage(msg, sender, chrome.runtime.id) === "toggle") toggleOnce(true);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      const nv = k => changes[k] && changes[k].newValue;
      if (area === "local" && (changes.memonly || changes.salt)) load();   // switched in the options page
      if (area === (memonly ? "session" : "local") && changes[K("deck")]) { deck = V.deck(nv(K("deck"))); if (open) render(); }
      if (area === "local") {
        if (changes[K("armed")]) {
          const a = nv(K("armed"));
          armed = V.isTime(a); armedAt = armed ? a : 0;
          if (!armed) {                               // forgotten here or in another tab, or Clear all
            run = null; visit = null; clearTimeout(runSaveT); runSaveT = 0;
            close(); closePlan(); updateClock(); zoomOff();
          }
        }
        if (changes[K("skip")]) skips = new Set(V.skips(nv(K("skip"))));
        if (changes[K("rush")]) rush = nv(K("rush")) === true;
        if (changes[K("skip")] || changes[K("rush")]) { if (open) render(); refreshClock(); }
        if (changes[K("plan")]) { plan = V.plan(nv(K("plan"))); refreshClock(); }
        if (changes[K("runs")]) { runs = V.runs(nv(K("runs"))); if (open && viewRuns) render(); }
        if (changes[K("track")] && run) {               // ended elsewhere, or replaced by a newer run
          const t = V.run(nv(K("track")));
          if (!t ? run.start === (changes[K("track")].oldValue || {}).start
                 : t.start > run.start || (t.start === run.start && t.tab != null && t.tab !== run.tab)) {
            run = null; visit = null; clearTimeout(runSaveT); runSaveT = 0; refreshClock();
          }
        }
      }
      const mine = DXEph.mine(changes, area);       // short-lived values of this tab
      const mv = k => mine[k] && mine[k].newValue;
      if (mine[K("state")]) { const s = V.state(mv(K("state")), SLUG); if (s) setState(s); }
      if (V.isTime(mv(K("toggle")))) toggleOnce(false);
      if (V.isTime(mv(K("clockreset")))) { resetAt = mv(K("clockreset")); presentSince = resetAt; refreshClock(); }
      if (V.isTime(mv(K("trackcmd"))) && armed && trackerFrame()) toggleTrack();
    });
  } catch (e) {}

  // ---------- which frame handles the hotkey ----------
  const ownFocus = () => document.hasFocus() && !(document.activeElement && document.activeElement.tagName === "IFRAME");
  async function toggleWhenFocused(fallback) {
    if (open) return close();
    if (!state && !DXPresence.seen) return;            // no deck reports here: not a deck
    for (let i = 0; i < 14; i++) {
      if (ownFocus()) {
        const f = deckChildFrame();                      // a wrapper: the deck frame inside takes it
        if (!f) return show();
        try { f.focus(); } catch (e) {}
      }
      await sleep(30);
    }
    // Nobody has focus yet: the frame directly under claude.ai takes it, unless a
    // frame nested inside this one already did. Only a deck you already switched on
    // and that reports a slide: the fallback never switches a frame on by itself.
    if (!fallback || !armed || !state) return;
    const childHasFocus = document.hasFocus() && document.activeElement && document.activeElement.tagName === "IFRAME";
    if (window.parent === window.top && !childHasFocus && !handToDeckFrame()) show();
  }

  // ---------- keys sent to the deck ----------
  // A focused button, link, video or frame (say, after clicking a video's play button)
  // can keep the deck from acting on keys sent to it. Send them to the page instead.
  const INTERACTIVE = /^(BUTTON|A|VIDEO|AUDIO|IFRAME|INPUT|TEXTAREA|SELECT|SUMMARY)$/;
  const interactive = n => n && (INTERACTIVE.test(n.tagName) || n.isContentEditable);
  function keyTarget() {
    const pick = prevActive && prevActive.isConnected && prevActive !== host ? prevActive : document.activeElement;
    if (!pick || pick === host || interactive(pick)) {
      if (pick && pick !== host && pick.blur) pick.blur();
      return document.body || document.documentElement;
    }
    return pick;
  }
  let keyHook = null;          // called after each scripted key: (done, total)
  async function syntheticKeys(keys) {
    const target = keyTarget();
    let done = 0;
    for (const name of keys) {
      if (!Object.prototype.hasOwnProperty.call(KEYCODES, name)) continue;   // only these four keys, ever
      const code = KEYCODES[name];
      const init = { key: name, code: name, keyCode: code, which: code, bubbles: true, cancelable: true, composed: true, view: window };
      target.dispatchEvent(new KeyboardEvent("keydown", init));
      target.dispatchEvent(new KeyboardEvent("keyup", init));
      if (keyHook) keyHook(++done, keys.length);
      await sleep(12);
    }
  }
  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (fn()) return true; await sleep(40); }
    return fn();
  }
  // Press keys and wait until the deck reports slide `want`. Scripted keys only:
  // if the deck ignores them, the caller says so on screen.
  async function pressUntil(keys, want, ms) {
    await syntheticKeys(keys);
    return waitFor(() => state && state.n === want, ms);
  }

  let pending = null;          // a jump asked for while another is still running: { t, quiet }
  // quiet: a short-version skip. Plain black curtain at once, so skipped slides never show.
  async function jump(t, quiet) {
    if (busy) { pending = { t, quiet }; close(); return; }
    busy = true;
    const prevN = state ? state.n : 0;
    try {
      close();
      await sleep(30);
      const S = SlideSearch;
      if (!state) {                                   // no slide reports: go blind
        await syntheticKeys(S.planKeys(null, t, null, true));
        return;
      }
      if (state.n === t) return;
      const count = state.count;
      const keys = S.planKeys(state.n, t, count, false);
      const covered = quiet || keys.length > 1;
      if (covered) {
        await coverOn(t, quiet);
        keyHook = (done, total) => coverBar(0.08 + 0.8 * done / total);
      }
      const before = state.n;
      let ok = await pressUntil(keys, t, 2500);
      for (let i = 0; i < 3 && !ok && state.n !== before; i++) {   // landed elsewhere: correct, forward keys only
        ok = await pressUntil(S.planKeys(state.n, t, count, true), t, 2500);
      }
      keyHook = null;
      if (covered && ok) { coverBar(1); await sleep(170); }
      if (quiet) {}                                   // a skip in the short version never shows a message
      else if (!ok && state.n === before) toast("The deck did not respond to scripted keys. Use the deck's own keys or arrows for this one.", 5000);
      else if (!ok) toast("Could not reach slide " + t + ". The deck is on slide " + state.n + ".", 4000);
      else {
        const want = deck.slides[t];
        if (want && want.id && state.id !== want.id) toast("The deck changed since it was indexed. Open search and index again.", 5000);
      }
    } finally {
      keyHook = null;
      coverOff();
      if (!release() && quiet && state && prevN !== state.n) rushPast(prevN);   // a skip that landed on an optional slide
    }
  }
  let queuedStep = 0;
  // The deck is free again (after a jump, an index run or a wheel step): take what
  // was asked for meanwhile. Returns true when it started another move.
  function release() {
    busy = false;
    snapSoon();
    if (pending != null) { const next = pending; pending = null; jump(next.t, next.quiet); return true; }
    if (queuedStep) {                                   // an arrow pressed while the curtain was up
      const d = queuedStep, want = state ? state.n + d : 0;
      queuedStep = 0;
      if (want >= 1 && state && want <= state.count) {
        if (rush && isSkip(want)) { const t2 = rushTarget(state.n, d, state.count); if (t2) { jump(t2, true); return true; } }
        else { jump(want); return true; }
      }
    }
    return false;
  }

  // ---------- slide previews (memory only) ----------
  // Wait until the slide has finished moving in: no running finite animation
  // outside our own UI, or at most `ms`.
  async function settle(ms) {
    await sleep(60);
    const end = Date.now() + ms;
    while (Date.now() < end) {
      let moving = false;
      try {
        moving = document.getAnimations().some(a => {
          if (a.playState !== "running") return false;
          const t = a.effect && a.effect.getTiming ? a.effect.getTiming() : null;
          if (!t || t.iterations === Infinity) return false;
          const r = a.effect.target && a.effect.target.getRootNode ? a.effect.target.getRootNode() : null;
          return !(r && r.host && uiHosts.has(r.host));
        });
      } catch (e) {}
      if (!moving) break;
      await sleep(50);
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  // Copy what the deck shows now, unless the copy for this slide is still the same.
  function snap() {
    if (!armed || !state || !document.body || document.hidden || wrapsDeckFrame()) return false;
    const n = state.n, id = state.id;
    if (!previews.has(n) && previews.size >= MAX_PREVIEWS) return false;
    let sig, c;
    try {
      sig = DXPreview.signature(document, isOurs);
      const old = previews.get(n);
      if (old && old.id === id && old.sig === sig) return false;
      c = DXPreview.capture(document, isOurs);
    } catch (e) { return false; }
    if (!c || !state || state.n !== n) return false;
    previews.set(n, { id, sig, node: c.node, w: c.w, h: c.h });
    return true;
  }
  let snapT = 0, snapN = 0;
  // The deck repeats its report: a repeat for the same slide keeps the timer that is already set.
  function snapSoon() {
    if (!armed || !state) return;
    const n = state.n;
    if (snapT && snapN === n) return;
    clearTimeout(snapT);
    snapN = n;
    snapT = setTimeout(async () => {
      snapT = 0;
      if (busy || !state || state.n !== n) return;
      await settle(1000);
      if (!busy && state && state.n === n && snap() && open && !viewRuns) render();
    }, 500);
  }

  // Walk every slide once so the index knows each title, and keep a preview of each in memory.
  async function scan() {
    if (busy) return;
    if (!state) return toast("No slide report from the deck yet. Move one slide, then try again.", 4000);
    busy = true;
    const start = state.n, count = state.count;
    try {
      close();
      await sleep(30);
      toast("Indexing slide 1 of " + count + "…", 0, 0.02);
      if (state.n !== 1 && !(await pressUntil(["Home"], 1, 3000))) {
        return toast("Indexing failed: the deck did not go to slide 1 with the Home key.", 5000);
      }
      await settle(800); snap();
      for (let i = 2; i <= count; i++) {
        toast("Indexing slide " + i + " of " + count + "…", 0, i / count);
        let ok = await pressUntil(["PageDown"], i, 2500);
        if (!ok && state.n === i - 1) ok = await pressUntil(["PageDown"], i, 2500);
        if (!ok) return toast("Indexing stopped at slide " + state.n + " of " + count + ".", 5000);
        await settle(800); snap();
      }
      await sleep(150);
      toast("Indexed " + count + " slides. Returning to slide " + start + "…", 0, 1);
      await pressUntil(SlideSearch.planKeys(state.n, start, count, false), start, 3000);
      toast("Indexed " + count + " slides.", 2500);
    } finally {
      release();
    }
  }

  // ---------- UI ----------
  const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const CSS = `
    :host { all: initial; }
    .wrap { position: fixed; inset: 0; z-index: 2147483647; display: flex; justify-content: center; align-items: flex-start;
            padding-top: 10vh; background: rgba(0,0,0,.45); font-family: ${FONT}; }
    .panel { width: min(760px, 92vw); background: #16181d; color: #f2f4f7; border: 1px solid #3a3f4a; border-radius: 14px;
             box-shadow: 0 20px 60px rgba(0,0,0,.6); overflow: hidden; }
    .panel.wide { width: min(1300px, 96vw); }
    input { width: 100%; box-sizing: border-box; border: 0; outline: 0; background: #1f232b; color: #fff;
            font: 500 26px/1.3 ${FONT}; padding: 18px 22px; border-bottom: 1px solid #3a3f4a; }
    input::placeholder { color: #9aa3b2; }
    .list { max-height: 56vh; overflow-y: auto; }
    .body { display: flex; }
    .body .list { flex: 1 1 0; min-width: 0; }
    .panel.pics .body .list { flex: 0 0 34%; }
    /* Previews: a live copy of each slide in the results, in the same order (memory only). */
    .pv { flex: 1 1 0; min-width: 0; box-sizing: border-box; max-height: 56vh; overflow-y: auto; padding: 12px;
          border-left: 1px solid #3a3f4a; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
          grid-auto-rows: max-content; gap: 10px; align-content: start; align-self: flex-start; }
    .tile { position: relative; border-radius: 6px; background: #0b0d11; outline: 2px solid transparent; outline-offset: 1px; cursor: pointer; }
    .tile .pic { position: relative; overflow: hidden; border-radius: 6px; contain: strict; width: 100%; aspect-ratio: 16 / 9; }
    .tile .tn { position: absolute; left: 6px; top: 6px; font: 700 13px/1 ${FONT}; color: #fff; background: rgba(0,0,0,.65);
                border-radius: 4px; padding: 3px 6px; }
    .tile .tt { aspect-ratio: 16 / 9; box-sizing: border-box; display: flex; align-items: center; justify-content: center; padding: 10px;
                text-align: center; font-size: 13px; color: #9aa3b2; overflow: hidden; }
    .tile.hov { outline-color: #4a505c; }
    .tile.sel { outline-color: #2dd4bf; }
    .tile.cur .tn { background: #fbb315; color: #111; }
    .tile.rushed { opacity: .4; }
    .row { display: flex; align-items: center; gap: 12px; padding: 7px 16px; cursor: pointer; font-size: 17px; line-height: 1.3; }
    .row.hov { background: #232832; }
    .row.sel { background: #0f766e; }
    .row.cur .num { outline: 2px solid #fbb315; }
    .num { flex: 0 0 auto; min-width: 34px; text-align: center; font-weight: 700; font-size: 15px; background: #2b303a;
           border-radius: 6px; padding: 3px 5px; }
    .txt { min-width: 0; flex: 1; }
    .title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .id { font-size: 14px; color: #b6bfcc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .row.sel .id { color: #d9f5f1; }
    .tag { flex: 0 0 auto; font-size: 14px; font-weight: 600; color: #fbbf24; border: 1px solid rgba(251,191,36,.5);
           border-radius: 6px; padding: 1px 8px; }
    .row.rushed { opacity: .45; }
    .btns { display: flex; gap: 8px; flex: 0 0 auto; flex-wrap: wrap; justify-content: flex-end; }
    .runs { max-height: 62vh; overflow: auto; padding: 6px 16px 12px; }
    .runs table { border-collapse: collapse; width: 100%; font-size: 15px; font-variant-numeric: tabular-nums; }
    .runs th, .runs td { padding: 5px 10px; border-bottom: 1px solid #2b303a; text-align: right; white-space: nowrap; }
    .runs th { position: sticky; top: 0; background: #16181d; color: #b6bfcc; font-weight: 600; vertical-align: bottom; }
    .runs th .sub { font-size: 13px; font-weight: 400; color: #9aa3b2; }
    .runs .c { text-align: center; color: #9aa3b2; width: 32px; }
    .runs .t { text-align: left; max-width: 380px; overflow: hidden; text-overflow: ellipsis; }
    .runs td.long { color: #fbbf24; }
    .runs td.avg { color: #5eead4; }
    .runs tr.cur td { background: rgba(251,179,21,.08); }
    .runs tr.tot td { font-weight: 700; border-bottom: 0; }
    .runs .csv { width: 100%; height: 120px; box-sizing: border-box; margin: 8px 0; background: #1f232b; color: #e6e9ee;
                 border: 1px solid #4a505c; border-radius: 8px; font: 13px/1.4 ui-monospace, Consolas, monospace; }
    .empty { padding: 18px 22px; font-size: 18px; color: #b6bfcc; }
    .foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 22px;
            border-top: 1px solid #3a3f4a; font-size: 15px; color: #b6bfcc; }
    button { font: 600 15px/1.2 ${FONT}; color: #fff; background: #2b303a; border: 1px solid #4a505c;
             border-radius: 8px; padding: 8px 14px; cursor: pointer; }
    button:hover { background: #3a404c; }
    button:focus-visible, .plan input:focus-visible { outline: 2px solid #fbbf24; outline-offset: 2px; }
    button.warn { border-color: #b45309; }
    mark { background: #fbb315; color: #111; border-radius: 3px; padding: 0 1px; }
    .cover { position: fixed; inset: 0; z-index: 2147483646; background: #000; opacity: 0; transition: opacity .14s ease;
             display: flex; align-items: center; justify-content: center; gap: 22px; color: #f2f4f7;
             font: 600 34px/1.3 ${FONT}; padding: 0 8vw; text-align: center; }
    .cover.on { opacity: 1; }
    .cover.quiet { transition: none; } .cover.quiet .box { display: none; }
    .cover .n { font-size: 30px; background: #0f766e; border-radius: 10px; padding: 4px 16px; flex: 0 0 auto; }
    .bar { height: 4px; border-radius: 4px; background: rgba(255,255,255,.14); overflow: hidden; }
    .bar i { display: block; height: 100%; width: 0%; border-radius: 4px;
             background: linear-gradient(90deg, #0f766e, #2dd4bf 55%, #fbb315); background-size: 200% 100%;
             transition: width .28s cubic-bezier(.22,.8,.3,1); animation: dxflow 1.6s linear infinite; }
    @keyframes dxflow { from { background-position: 100% 0; } to { background-position: -100% 0; } }
    @media (prefers-reduced-motion: reduce) { .bar i { transition: none; animation: none; } .cover { transition: none; } }
    .cover .box { display: flex; flex-direction: column; align-items: center; gap: 26px; max-width: 84vw; }
    .cover .line { display: flex; align-items: center; justify-content: center; gap: 22px; }
    .cover .bar { width: min(420px, 60vw); }
    .toast .bar { margin-top: 10px; min-width: 260px; }
    .toast { position: fixed; left: 50%; bottom: 5vh; transform: translateX(-50%); z-index: 2147483647; background: #16181d;
             color: #f2f4f7; border: 1px solid #3a3f4a; border-radius: 10px; padding: 12px 20px; font: 500 18px/1.3 ${FONT};
             box-shadow: 0 8px 30px rgba(0,0,0,.5); max-width: 90vw; }
    /* Clock and bar stay quiet: readable at a glance, not where the eye goes. */
    .clock { position: fixed; bottom: 8px; right: 12px; z-index: 2147483640; display: flex; align-items: baseline; gap: 8px;
             background: rgba(0,0,0,.22); color: #e6e9ee; border-radius: 6px; padding: 2px 8px;
             font: 500 15px/1.3 ${FONT}; font-variant-numeric: tabular-nums; opacity: .45; cursor: pointer;
             user-select: none; transition: opacity .2s; }
    .clock:hover { opacity: .9; }
    .clock .el, .clock .left, .clock .pace, .clock .rec, .clock .opt, .clock .rush { font-size: 13px; }
    .clock .el, .clock .left, .clock .pace, .clock .opt { color: #b6bfcc; }
    .clock .pace.ahead { color: #5eead4; }
    .clock .pace.behind { color: #fbbf24; }
    .clock .pace.late { color: #f87171; }
    .clock .rec { color: #f87171; }
    .clock .opt { font-style: italic; }
    .clock .rush { font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #fbbf24; }
    [hidden] { display: none !important; }
    .prog { position: fixed; left: 0; right: 0; bottom: 0; height: 2px; z-index: 2147483640; background: rgba(255,255,255,.05);
            pointer-events: none; }
    .prog i { position: absolute; left: 0; top: 0; bottom: 0; background: rgba(45,212,191,.4); transition: width .3s ease; }
    .prog i.behind { background: rgba(245,158,11,.5); }
    .prog i.late { background: rgba(239,68,68,.55); }
    .prog b { position: absolute; top: -2px; width: 1px; height: 6px; background: rgba(255,255,255,.5); display: none; }
    .plan { position: fixed; bottom: 40px; right: 12px; z-index: 2147483643; background: #16181d; color: #f2f4f7;
            border: 1px solid #3a3f4a; border-radius: 12px; padding: 14px 16px; box-shadow: 0 12px 40px rgba(0,0,0,.6);
            font: 500 16px/1.3 ${FONT}; display: grid; gap: 10px; min-width: 280px; }
    .plan .hd { font-weight: 700; font-size: 18px; }
    .plan label { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .plan input { font: 600 18px/1.2 ${FONT}; background: #1f232b; color: #fff; border: 1px solid #4a505c;
                  border-radius: 8px; padding: 5px 8px; color-scheme: dark; width: auto; }
    .plan .row2 { display: flex; gap: 8px; justify-content: flex-end; }
    .plan .hint { font-size: 14px; color: #9aa3b2; }
    .plan button.go { background: #0f766e; border-color: #0f766e; }
    .zhint { position: fixed; z-index: 2147483644; display: none; align-items: center; justify-content: center;
             border-radius: 0 6px 0 10px; background: rgba(0,0,0,.28); pointer-events: none; }
    .zhint.on { display: flex; }
    .zhint.arming { background: rgba(15,118,110,.6); transition: background .7s linear; }
    .lens { position: relative; width: 12px; height: 12px; border: 2px solid rgba(255,255,255,.75); border-radius: 50%; margin: -3px 0 0 -3px; }
    .lens::after { content: ""; position: absolute; left: 11px; top: 11px; width: 7px; height: 2px; background: rgba(255,255,255,.75);
                   transform: rotate(45deg); transform-origin: left center; }
    .zoom { position: fixed; inset: 0; z-index: 2147483645; display: flex; align-items: center; justify-content: center;
            background: rgba(0,0,0,.9); opacity: 0; visibility: hidden; pointer-events: none;
            transition: opacity .15s ease, visibility 0s linear .15s; }
    .zoom.on { opacity: 1; visibility: visible; pointer-events: auto; transition: opacity .15s ease; }
    .stage { display: flex; flex-direction: column; align-items: center; gap: 12px; }
    .main { position: relative; transform: scale(.96); transition: transform .15s ease; }
    .zoom.on .main { transform: none; }
    .main img { display: block; border-radius: 6px; box-shadow: 0 20px 60px rgba(0,0,0,.6); cursor: pointer; }
    .arrow { position: absolute; top: 50%; transform: translateY(-50%); width: 44px; height: 44px; padding: 0; border: 0;
             border-radius: 50%; background: rgba(0,0,0,.45); display: flex; align-items: center; justify-content: center;
             opacity: .5; cursor: pointer; transition: opacity .15s; }
    .arrow:hover { opacity: .95; background: rgba(0,0,0,.6); }
    .arrow.prev { left: 10px; } .arrow.next { right: 10px; }
    .arrow::before { content: ""; width: 11px; height: 11px; border-top: 2.5px solid #fff; border-right: 2.5px solid #fff; }
    .arrow.next::before { transform: translateX(-3px) rotate(45deg); }
    .arrow.prev::before { transform: translateX(3px) rotate(-135deg); }
    .strip { display: flex; align-items: center; gap: 8px; max-width: 94vw; overflow-x: auto; padding: 4px; }
    .strip img { display: block; height: 56px; width: auto; max-width: 120px; object-fit: cover; border-radius: 4px;
                 opacity: .45; outline: 2px solid transparent; outline-offset: 1px; cursor: pointer; transition: opacity .15s; }
    .strip img:hover { opacity: .8; }
    .strip img.cur { opacity: 1; outline-color: #2dd4bf; }
    .count { font: 500 14px/1 ${FONT}; color: #9aa3b2; font-variant-numeric: tabular-nums; }
    @media (prefers-reduced-motion: reduce) { .zoom, .main { transition: none; } }
  `;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const mount = () => document.fullscreenElement || document.body || document.documentElement;
  const path = e => { try { return e.composedPath(); } catch (err) { return []; } };
  // A button that reacts only to a real press.
  // Keyboard users reach the same actions: Tab moves between our controls, Enter or Space runs one.
  const actions = new WeakMap();
  function keyButton(e, r) {
    const a = r && r.activeElement;
    const fn = a && actions.get(a);
    if (!fn || (e.key !== "Enter" && e.key !== " ")) return false;
    e.preventDefault();
    const at = [...r.querySelectorAll("button")].indexOf(a);
    fn(a);
    // The action may redraw the buttons ("Click again to forget"): keep the focus in place.
    if (!a.isConnected && at >= 0) { const b = r.querySelectorAll("button")[at]; if (b) b.focus(); }
    return true;
  }
  function tabWithin(e, r, box) {
    const items = [...box.querySelectorAll("input, button")].filter(x => !x.hidden && !x.closest("[hidden]"));
    if (!items.length) return;
    let i = items.indexOf(r.activeElement);
    i = (i + (e.shiftKey ? -1 : 1) + items.length) % items.length;
    items[i].focus();
  }
  // Mouse and pen act on press (and keep the focus in the box); touch acts on click,
  // so a finger that starts a scroll does not press anything. Main button only.
  function onPress(node, fn) {
    node.addEventListener("pointerdown", e => {
      if (!e.isTrusted || e.pointerType === "touch") return;
      e.preventDefault();
      if (e.button === 0) fn();
    });
    node.addEventListener("click", e => { if (e.isTrusted && e.pointerType === "touch") fn(); });
  }
  const button = (text, fn, cls) => {
    const b = el("button", cls || null, text);
    b.type = "button";
    onPress(b, () => fn(b));
    actions.set(b, fn);
    return b;
  };

  function build() {
    host = newHost();
    root = shadow(host);
    const wrap = el("div", "wrap");
    panel = el("div", "panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Slide search");
    input = el("input");
    input.type = "text"; input.placeholder = "Search slides or type a number"; input.spellcheck = false; input.autocomplete = "off";
    input.maxLength = 200;
    input.setAttribute("aria-label", "Search slides");
    list = el("div", "list");
    list.setAttribute("role", "listbox");
    pv = el("div", "pv");
    pv.setAttribute("aria-hidden", "true");          // the list says the same, in words
    pv.hidden = true;
    bodyEl = el("div", "body");
    bodyEl.append(list, pv);
    try { new ResizeObserver(() => fitPreviews()).observe(pv); } catch (e) {}
    runsBox = el("div", "runs");
    runsBox.hidden = true;
    foot = el("div", "foot");
    panel.append(input, bodyEl, runsBox, foot);
    wrap.append(panel);
    root.append(wrap);
    wrap.addEventListener("pointerdown", e => { if (e.isTrusted && e.target === wrap) close(); });
  }

  // Wrap the parts of `text` that match the search terms in <mark>.
  function marked(cls, text, terms) {
    const box = el("div", cls);
    // Normalise one character at a time and remember where each normalised unit came
    // from, so a match maps back to the original text (emoji, Hangul and accents included).
    let flat = "";
    const from = [], to = [];
    for (let k = 0; k < text.length;) {
      const ch = String.fromCodePoint(text.codePointAt(k));
      const n = SlideSearch.norm(ch);
      for (let u = 0; u < n.length; u++) { from.push(k); to.push(k + ch.length); }
      flat += n;
      k += ch.length;
    }
    const hit = new Array(text.length).fill(false);
    for (const t of terms) {
      const numeric = /^\d+$/.test(t);
      for (let i = flat.indexOf(t); i !== -1; i = flat.indexOf(t, i + 1)) {
        const wordEdge = !/[\p{L}\p{N}]/u.test(flat[i - 1] || " ") && !/[\p{L}\p{N}]/u.test(flat[i + t.length] || " ");
        if (numeric && !wordEdge) continue;
        for (let j = from[i]; j < to[i + t.length - 1]; j++) hit[j] = true;
      }
    }
    for (let i = 0; i < text.length;) {
      let j = i;
      while (j < text.length && hit[j] === hit[i]) j++;
      box.append(hit[i] ? el("mark", null, text.slice(i, j)) : document.createTextNode(text.slice(i, j)));
      i = j;
    }
    return box;
  }

  function slides() {
    const count = (state && state.count) || deck.count || 0;
    const out = [];
    for (let n = 1; n <= count; n++) {
      const s = deck.slides[n] || {};
      out.push({ n, id: s.id || null, title: s.title || null });
    }
    return out;
  }

  let confirmForget = false, confirmDelete = false;
  function render(resetScroll) {
    bodyEl.hidden = viewRuns; runsBox.hidden = !viewRuns;
    const pics = !viewRuns && previews.size > 0;
    panel.classList.toggle("wide", viewRuns || pics);
    panel.classList.toggle("pics", pics);
    pv.hidden = !pics;
    if (viewRuns) return renderRuns();
    const all = slides();
    const q = input.value;
    results = SlideSearch.search(SlideSearch.buildIndex(all), q);
    if (!q.trim() && state && !resetScroll && !selMoved) sel = Math.max(0, results.findIndex(r => r.n === state.n));
    sel = Math.min(sel, Math.max(0, results.length - 1));
    const terms = SlideSearch.termsOf(q);
    list.textContent = "";
    if (!results.length) {
      list.append(el("div", "empty", all.length ? (terms.length > 1 ? "No slide has all of these words." : "No slide matches.") : "No slides known yet. Move one slide in the deck, then open search again."));
    }
    results.forEach((r, i) => {
      const skip = isSkip(r.n);
      const row = el("div", "row" + (i === sel ? " sel" : "") + (state && r.n === state.n ? " cur" : "") + (skip && rush ? " rushed" : ""));
      row.setAttribute("role", "option");
      const txt = el("div", "txt");
      txt.append(r.title ? marked("title", r.title, terms) : el("div", "title", r.id ? r.id : "Slide " + r.n + " (not indexed yet)"));
      if (r.id) txt.append(marked("id", r.id, terms));
      row.append(el("div", "num", String(r.n)), txt);
      if (skip) row.append(el("div", "tag", "optional"));
      onPress(row, () => jump(r.n));
      row.addEventListener("pointerenter", e => { if (e.isTrusted) hover(i); });
      list.append(row);
    });
    const selRow = list.children[sel];
    if (selRow && selRow.scrollIntoView) selRow.scrollIntoView({ block: "nearest" });
    if (pics) renderPreviews(results);

    const known = all.filter(s => s.id).length;
    foot.textContent = "";
    const where = state ? "Slide " + state.n + " of " + state.count + " · " + known + " indexed" + (rush ? " · short version" : "") + " · Enter to jump · Esc to close"
                        : "No slide report from the deck yet. Press Esc, move one slide, and open search again.";
    foot.append(el("div", null, where + " · v" + VERSION));
    const btns = el("div", "btns");
    if (runs.length || run) btns.append(button("Runs (" + runs.length + ")", () => { viewRuns = true; render(); }));
    if (state) btns.append(button(known < state.count ? "Index all slides" : "Re-index", scan));
    btns.append(button(confirmForget ? "Click again to forget" : "Forget this deck", () => {
      if (!confirmForget) { confirmForget = true; render(); setTimeout(() => { confirmForget = false; if (open && !viewRuns) render(); }, 3000); return; }
      confirmForget = false;
      forget();
    }, "warn"));
    foot.append(btns);
  }

  // Runs side by side: one row per slide, one column per run (the newest five), and the average.
  function renderRuns() {
    runsBox.textContent = "";
    const R = SlideRuns;
    const deckList = slides().filter(s => s.id);
    const SHOW = 5, from = Math.max(0, runs.length - SHOW), shown = runs.slice(from);
    if (!runs.length) runsBox.append(el("div", "empty", run
      ? "Tracking now. The run is saved when you press T again in presenter mode."
      : "No runs yet. In presenter mode, press T to start tracking time per slide, and T again to stop."));
    else {
      const { rows, totals } = R.table(deckList, shownRuns());
      const tbl = el("table"), head = el("tr");
      head.append(el("th", "c", "#"), el("th", "t", "Slide"));
      shown.forEach(r => {
        const th = el("th");
        th.append(el("div", null, R.label(r)), el("div", "sub", R.fmt(r.total) + (r.short ? " · short" : "")));
        head.append(th);
      });
      head.append(el("th", null, "Average"));
      tbl.append(head);
      for (const r of rows) {
        const tr = el("tr", state && r.n === state.n ? "cur" : "");
        tr.append(el("td", "c", r.n == null ? "–" : String(r.n)), el("td", "t", r.title || (DXHash.isHashed(r.id) ? "Slide not in the index" : r.id)));
        r.times.slice(from).forEach(t => {
          const long = t != null && runs.length > 1 && r.avg && t > r.avg * 1.3;
          tr.append(el("td", long ? "long" : "", t == null ? "–" : R.fmt(t)));
        });
        tr.append(el("td", "avg", r.avg == null ? "–" : R.fmt(r.avg)));
        tbl.append(tr);
      }
      const tot = el("tr", "tot");
      tot.append(el("td", "c", ""), el("td", "t", "Total"));
      totals.slice(from).forEach(t => tot.append(el("td", null, R.fmt(t))));
      tot.append(el("td", "avg", R.fmt(totals.reduce((a, b) => a + b, 0) / totals.length)));
      tbl.append(tot);
      runsBox.append(tbl);
    }
    foot.textContent = "";
    foot.append(el("div", null, runs.length + " run" + (runs.length === 1 ? "" : "s") + " saved" + (runs.length > SHOW ? " (newest " + SHOW + " shown)" : "")
      + (run ? " · tracking now" : "") + " · minutes:seconds · T in presenter mode starts and stops a run"));
    const btns = el("div", "btns");
    btns.append(button("Slides", () => { viewRuns = false; render(); }));
    if (runs.length) {
      btns.append(button("Copy CSV", copyCsv));
      btns.append(button(confirmDelete ? "Click again to delete" : "Delete newest run", () => {
        if (!confirmDelete) { confirmDelete = true; render(); setTimeout(() => { confirmDelete = false; if (open && viewRuns) render(); }, 3000); return; }
        confirmDelete = false;
        runs = runs.slice(0, -1);
        local.set({ [K("runs")]: runs }).catch(() => {});
        render();
      }, "warn"));
    }
    foot.append(btns);
  }
  // Runs with hashed ids matched back to the slides the index knows, for display only.
  function shownRuns() {
    if (!salt) return runs;
    const plain = new Map();
    for (const s of Object.values(deck.slides)) plain.set(hid(s.id), s.id);
    return runs.map(r => DXHash.mapRun(r, id => plain.get(id) || id, false));
  }
  async function copyCsv() {
    const text = SlideRuns.csv(slides().filter(s => s.id), shownRuns());
    try { await navigator.clipboard.writeText(text); toast("Copied " + runs.length + " runs as CSV.", 2500); }
    catch (e) {                                       // no clipboard in this frame: select it for Ctrl+C
      const old = runsBox.querySelector("textarea.csv");
      if (old) old.remove();
      const ta = el("textarea", "csv");
      ta.value = text; ta.readOnly = true;
      runsBox.prepend(ta);
      ta.focus(); ta.select();
      toast("Press Ctrl+C to copy the CSV.", 3000);
    }
  }
  // Previews beside the list: same order, same selection. A click on a tile jumps there.
  function renderPreviews(rs) {
    pv.textContent = "";
    rs.forEach((r, i) => {
      const tile = el("div", "tile" + (i === sel ? " sel" : "") + (state && r.n === state.n ? " cur" : "") + (rush && isSkip(r.n) ? " rushed" : ""));
      const p = previews.get(r.n);
      if (p && (!r.id || p.id === r.id)) {
        const pic = el("div", "pic");
        pic.style.aspectRatio = p.w + " / " + p.h;
        p.node.style.setProperty("position", "absolute");
        p.node.style.setProperty("left", "0px"); p.node.style.setProperty("top", "0px");
        p.node.style.setProperty("transform-origin", "0 0");
        pic.append(p.node);
        tile.append(pic);
      } else tile.append(el("div", "tt", r.title || "No preview yet"));
      tile.append(el("div", "tn", String(r.n)));
      onPress(tile, () => jump(r.n));
      tile.addEventListener("pointerenter", e => { if (e.isTrusted) hover(i, true); });
      pv.append(tile);
    });
    fitPreviews();
    const t = pv.children[sel];
    if (t && t.scrollIntoView) t.scrollIntoView({ block: "nearest" });
  }
  // Scale each copy to its tile.
  function fitPreviews() {
    if (!pv || pv.hidden) return;
    for (const pic of pv.querySelectorAll(".pic")) {
      const node = pic.firstChild, w = parseFloat(node.style.width) || 1;
      node.style.setProperty("transform", "scale(" + (pic.clientWidth / w) + ")");
    }
  }
  // Pointer over a row or a tile: mark its partner on the other side too.
  function hover(i, fromTile) {
    for (const box of [list, pv]) if (box) [...box.children].forEach((c, k) => c.classList.toggle("hov", k === i));
    const other = fromTile ? list.children[i] : !pv.hidden && pv.children[i];
    if (other && other.scrollIntoView) other.scrollIntoView({ block: "nearest" });
  }

  function show() {
    if (open) return;
    arm();                                            // opening search switches the extension on for this deck
    if (!host) build();
    prevActive = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    mount().append(host);
    open = true;
    escLock(true);
    input.value = ""; sel = 0; selMoved = false; viewRuns = false; confirmForget = false;
    render();
    input.focus({ preventScroll: true });
    updateClock();
  }
  function close() {
    if (!open) return;
    open = false;
    setTimeout(() => { if (!open && !planOpen && !gallery) escLock(false); }, 600);   // after the Esc key is released
    host.remove();
    if (prevActive && prevActive.isConnected && prevActive.focus) { try { prevActive.focus({ preventScroll: true }); } catch (e) {} }
    else { try { window.focus(); } catch (e) {} }
  }

  // In true fullscreen the browser itself acts on Esc. The top page can hold the key for us.
  // Switched off (Forget): remove the value instead, which also lets go of the key.
  function escLock(on) {
    if (!on && !armed) return DXEph.remove([K("esclock")]);
    DXEph.set({ [K("esclock")]: { on, at: Date.now() } });
  }

  let toastTimer = 0, toastText, toastBar, toastFill;
  function toast(text, ms, fraction) {
    if (!toastHost) {
      toastHost = newHost();
      const r = shadow(toastHost);
      toastEl = el("div", "toast");
      toastEl.setAttribute("role", "status");
      toastText = el("div");
      toastBar = el("div", "bar"); toastFill = el("i"); toastBar.append(toastFill);
      toastEl.append(toastText, toastBar);
      r.append(toastEl);
    }
    toastText.textContent = text;
    toastBar.style.display = fraction == null ? "none" : "";
    toastFill.style.width = fraction == null ? "0%" : Math.round(Math.min(1, Math.max(0, fraction)) * 100) + "%";
    mount().append(toastHost);
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => toastHost.remove(), ms);
  }

  // ---------- curtain: fade to black while several slides flip past ----------
  let coverHost, coverEl, coverFill, coverTimer = 0;
  function coverBar(f) { if (coverFill) coverFill.style.width = Math.round(Math.min(1, Math.max(0, f)) * 100) + "%"; }
  async function coverOn(t, quiet) {
    if (!coverHost) {
      coverHost = newHost();
      const r = shadow(coverHost);
      coverEl = el("div", "cover");
      r.append(coverEl);
    }
    clearTimeout(coverTimer);
    const s = deck.slides[t] || {};
    coverEl.textContent = "";
    coverEl.classList.toggle("quiet", !!quiet);
    const box = el("div", "box"), line = el("div", "line"), bar = el("div", "bar");
    coverFill = el("i"); bar.append(coverFill);
    line.append(el("div", "n", String(t)), el("div", null, s.title || s.id || "Slide " + t));
    box.append(line, bar);
    coverEl.append(box);
    mount().append(coverHost);
    coverEl.getBoundingClientRect();                   // let the browser register opacity 0 first
    coverEl.classList.add("on");
    coverBar(0.08);
    await sleep(quiet ? 20 : 150);
  }
  function coverOff() {
    if (!coverHost || !coverHost.isConnected) return;
    coverEl.classList.remove("on");
    clearTimeout(coverTimer);
    coverTimer = setTimeout(() => coverHost.remove(), 200);
  }

  // ---------- clock, progress bar and time plan: presenter mode only ----------
  let clockHost, clockBox, clockTime, clockElapsed, clockLeft, clockPace, clockRush, clockOpt, clockRec, progFill, progTick;
  let clockTimer = 0, presentSince = 0, resetAt = 0;
  let clockRoot = null;
  let plan = null, planBox = null, planOpen = false, planStart, planEnd;
  const pad = n => String(n).padStart(2, "0");
  const hhmm = t => { const d = new Date(t); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
  const STALE = 6 * 3600 * 1000;                       // a plan that ended hours ago is from another day
  const livePlan = () => plan && Date.now() < plan.endAt + STALE ? plan : null;

  // A wrapper frame whose child frame fills it is not the one that shows the deck.
  // Only a child loaded over http(s) from the artifact's own origin or the artifact
  // domain counts (not a video, map, srcdoc or blob frame the deck embeds), and only
  // the part of it that is on screen. A frame from any other site does not run this
  // script, so this frame stays the one that shows the deck.
  const deckChild = f => {
    try {
      if (f.hasAttribute("srcdoc") || !f.getAttribute("src")) return false;
      const u = new URL(f.src, location.href);
      if (!/^https?:$/.test(u.protocol)) return false;
      return u.origin === self.origin || DXConfig.frameHost.test(u.hostname);
    } catch (e) { return false; }
  };
  const deckChildFrame = () => [...document.querySelectorAll("iframe")].find(f => {
    if (!deckChild(f)) return false;
    const r = f.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return w > 0 && h > 0 && w * h / (innerWidth * innerHeight) > 0.5;
  }) || null;
  const wrapsDeckFrame = () => !!deckChildFrame();
  // In a wrapper frame, search belongs to the deck frame inside it: move the focus
  // there and ask again; the deck frame opens the box once it has the focus.
  function handToDeckFrame() {
    const f = deckChildFrame();
    if (!f) return false;
    try { f.focus(); } catch (e) {}
    DXEph.set({ [K("toggle")]: Date.now() });
    return true;
  }
  const mins = ms => Math.max(1, Math.round(Math.abs(ms) / 60000));
  function tickClock() {
    if (!state || !clockHost) return;
    const now = Date.now();
    clockTime.textContent = hhmm(now);
    const p = livePlan();
    const [n, count] = rush ? SlideSearch.shownPosition(state.n, state.count, isSkip) : [state.n, state.count];
    clockRec.hidden = !run;
    if (run) clockRec.textContent = "● " + SlideRuns.fmt(slideTimeNow());
    clockRush.hidden = !rush;
    clockRush.textContent = "short −" + (state.count - count);
    clockRush.title = "Short version: " + (state.count - count) + " optional slides skipped (Q to show all)";
    clockOpt.hidden = !optional(state.id);
    progFill.style.width = (100 * n / Math.max(1, count)) + "%";
    clockElapsed.hidden = !!p; clockLeft.hidden = clockPace.hidden = !p;
    let level = "";
    if (!p) {
      const s = Math.max(0, Math.floor((now - presentSince) / 1000)), m = Math.floor(s / 60);
      clockElapsed.textContent = (m >= 60 ? Math.floor(m / 60) + ":" + pad(m % 60) : String(m)) + ":" + pad(s % 60);
      progTick.style.display = "none";
    } else {
      const { ahead, timeFrac, remaining } = SlideSearch.pace(n, count, p.startAt, p.endAt, now);
      clockLeft.textContent = remaining >= 0 ? mins(remaining) + " min left" : mins(remaining) + " min over";
      if (now < p.startAt) clockPace.textContent = "starts " + hhmm(p.startAt);
      else if (Math.abs(ahead) < 60000) clockPace.textContent = "on time";
      else clockPace.textContent = mins(ahead) + " min " + (ahead > 0 ? "ahead" : "behind");
      level = remaining < 0 || ahead <= -5 * 60000 ? "late" : ahead <= -60000 ? "behind" : ahead >= 60000 ? "ahead" : "";
      progTick.style.display = "block";
      progTick.style.left = "calc(" + (100 * Math.min(1, Math.max(0, timeFrac))) + "% - 1px)";
    }
    clockPace.className = "pace " + level;
    progFill.className = level;
  }

  function buildClock() {
    clockHost = newHost();
    const r = clockRoot = shadow(clockHost);
    clockBox = el("div", "clock");
    clockBox.title = "Click to set the session start and end times";
    clockTime = el("span"); clockElapsed = el("span", "el"); clockLeft = el("span", "left"); clockPace = el("span", "pace");
    clockRush = el("span", "rush", "short");
    clockOpt = el("span", "opt", "optional");
    clockRec = el("span", "rec");
    clockRec.title = "Tracking time per slide (T to stop)";
    clockBox.append(clockRec, clockTime, clockElapsed, clockLeft, clockPace, clockOpt, clockRush);
    const prog = el("div", "prog");
    progFill = el("i"); progTick = el("b");
    prog.append(progFill, progTick);
    planBox = el("div", "plan");
    planBox.hidden = true;
    planStart = el("input"); planStart.type = "time";
    planEnd = el("input"); planEnd.type = "time";
    const lab = (text, inp) => { const l = el("label"); l.append(el("span", null, text), inp); return l; };
    const row = el("div", "row2");
    row.append(button("Clear", () => { local.remove(K("plan")).catch(() => {}); plan = null; closePlan(); refreshClock(); }),
               button("Start now", () => { planStart.value = hhmm(Date.now()); }),
               button("Save", savePlan, "go"));
    planBox.append(el("div", "hd", "Session time"), lab("Start", planStart), lab("End", planEnd), row,
                   el("div", "hint", "Each slide gets an equal share of the time. Enter saves, Esc closes."));
    for (const box of [clockBox, planBox]) {             // clicks here must not reach the deck
      for (const t of ["pointerdown", "mousedown", "click"]) box.addEventListener(t, e => e.stopPropagation());
    }
    clockBox.addEventListener("click", e => { if (e.isTrusted) planOpen ? closePlan() : openPlan(); });
    r.append(prog, clockBox, planBox);
  }
  function openPlan() {
    const p = livePlan();
    planStart.value = hhmm(p ? p.startAt : presentSince || Date.now());
    planEnd.value = p ? hhmm(p.endAt) : "";
    arm();
    planBox.hidden = false; planOpen = true;
    escLock(true);
    (planEnd.value ? planStart : planEnd).focus();
  }
  function closePlan() {
    if (!planOpen) return;
    planBox.hidden = true; planOpen = false;
    setTimeout(() => { if (!planOpen && !open && !gallery) escLock(false); }, 600);
    try { window.focus(); } catch (e) {}
  }
  function savePlan() {
    if (!planStart.value || !planEnd.value) return (planEnd.value ? planStart : planEnd).focus();
    if (planStart.value === planEnd.value) return toast("Use times like 09:30, with the end after the start.", 3000);
    const base = Date.now() - 12 * 3600 * 1000;
    const startAt = SlideSearch.timeOfDay(planStart.value, base, base);
    const endAt = startAt == null ? null : SlideSearch.timeOfDay(planEnd.value, startAt, startAt);
    const p = V.plan({ startAt, endAt });
    if (!p) return toast("Use times like 09:30, with the end after the start.", 3000);
    plan = p;
    local.set({ [K("plan")]: p }).catch(() => {});
    closePlan();
    refreshClock();
  }
  window.addEventListener("pointerdown", e => { if (e.isTrusted && planOpen && !path(e).includes(clockHost)) closePlan(); }, true);

  function updateClock() {
    const on = armed && state && state.mode === "present" && innerWidth >= 300 && !wrapsDeckFrame();
    if (!on) {
      presentSince = 0;
      clearInterval(clockTimer); clockTimer = 0;
      closePlan();
      if (clockHost) clockHost.remove();
      return;
    }
    if (!clockHost) buildClock();
    if (!presentSince) presentSince = resetAt && Date.now() - resetAt < STALE ? resetAt : Date.now();
    if (clockHost.parentNode !== mount()) remount(clockHost, clockRoot);
    if (!clockTimer) clockTimer = setInterval(tickClock, 1000);
    tickClock();
  }
  const refreshClock = () => { if (clockTimer) tickClock(); };

  // ---------- track mode: time per slide, saved as runs ----------
  // T starts a run and T again ends it. Time counts only in presenter mode with the
  // tab in front. The frame that shows the deck (the clock's frame) does the counting.
  const STALE_RUN = 3 * 3600 * 1000;     // a run left open this long (browser closed) is ended where it stopped
  let run = null, visit = null, runs = [], runSaveT = 0;
  const trackerFrame = () => innerWidth >= 300 && !wrapsDeckFrame();
  const counting = () => armed && run && state && state.mode === "present" && !document.hidden && trackerFrame();
  document.addEventListener("visibilitychange", () => trackSync());

  function closeVisit(now) {
    if (visit && run) SlideRuns.addVisit(run, visit, now - visit.since);
    visit = null;
  }
  function trackSync() {
    if (!run) return;
    if (!armed) { run = null; visit = null; clearTimeout(runSaveT); runSaveT = 0; return; }   // forgotten: keep nothing
    const now = Date.now();
    if (visit && (!counting() || visit.id !== keep(state.id))) closeVisit(now);
    if (!visit && counting()) visit = { id: keep(state.id), n: state.n, title: memonly ? "" : state.title, since: now };
    run.last = now;
    // Only the frame that shows the deck saves the run; a wrapper frame must not overwrite it.
    // Hidden: save now, the page may be closing and a timer would never fire.
    // The deck repeats its report often, so a pending save is kept, not restarted.
    if (trackerFrame()) {
      if (document.hidden) saveRun();
      else if (!runSaveT) runSaveT = setTimeout(saveRun, 1000);
    }
  }
  // Save the run, with the time on the slide showing now (the open visit) counted in.
  function saveRun() {
    clearTimeout(runSaveT); runSaveT = 0;
    if (!run || !armed || !trackerFrame()) return;
    const snap = V.run(run);
    if (!snap) return;
    if (visit) SlideRuns.addVisit(snap, visit, Date.now() - visit.since);
    snap.last = Date.now();
    local.set({ [K("track")]: snap }).catch(() => {});
  }
  // Reload or close: keep what was counted so far. A reload starts a new visit.
  addEventListener("pagehide", () => {
    saveRun();
    if (open || planOpen || gallery) escLock(false);   // the delayed release would die with the page
  });
  let trackBusy = false;
  async function toggleTrack() {
    if (trackBusy) return;
    trackBusy = true;
    try {
      const now = Date.now();
      if (run) { closeVisit(now); await finishRun(now); return; }
      // A run left open by a closed browser or by another tab is kept in the runs
      // list, ended where it stopped, before the new run takes its place.
      let prev = null;
      try { prev = V.run((await local.get(K("track")))[K("track")]); } catch (e) {}
      if (run || !armed) return;
      if (prev) keepRun(prev, prev.last);
      run = SlideRuns.newRun(Date.now(), rush); run.tab = DXEph.tab(); trackSync();
    } finally { trackBusy = false; refreshClock(); }
  }
  async function finishRun(now) {
    const done = run;
    run = null; visit = null;
    clearTimeout(runSaveT); runSaveT = 0;
    // Remove the stored run only if it is this one; a newer run from another tab stays.
    try {
      const cur = V.run((await local.get(K("track")))[K("track")]);
      if (!cur || !done || cur.start === done.start) await local.remove(K("track"));
    } catch (e) {}
    keepRun(done, now);
  }
  function keepRun(done, end) {
    if (!done || done.total < 10000) return;         // a stray T: nothing worth keeping
    if (runs.some(r => r.start === done.start)) return;
    done.end = Math.max(done.start, end);
    delete done.tab;
    runs = V.runs([...runs, done]);
    local.set({ [K("runs")]: runs }).catch(() => {});
  }
  const slideTimeNow = () => {
    const s = run && state && Object.prototype.hasOwnProperty.call(run.slides, state.id) ? run.slides[state.id] : null;
    return (s ? s.ms : 0) + (visit ? Date.now() - visit.since : 0);
  };

  // ---------- image gallery: rest the pointer on an image's top-right corner ----------
  let zoomRoot = null;
  let zoomHost, zoomHint, zoomBox, mainImg, prevBtn, nextBtn, strip, countEl, zoomRaf = 0, lastPt = null;
  let gallery = null;          // { items: [{ img, src }], i }
  let rearm = true;            // the pointer must leave a corner before it can open the gallery again
  const ZOOM_MIN_SIDE = 100;   // px; smaller images are icons and logos
  const ZOOM_MIN_AREA = 0.03;  // share of the screen
  const DWELL_MS = 700;
  let dwellTimer = 0, dwellImg = null;

  function buildZoom() {
    zoomHost = newHost();
    zoomHost.style.setProperty("pointer-events", "none", "important");
    const r = zoomRoot = shadow(zoomHost);
    zoomHint = el("div", "zhint"); zoomHint.append(el("span", "lens"));
    zoomBox = el("div", "zoom");
    const stage = el("div", "stage"), main = el("div", "main");
    mainImg = el("img"); mainImg.alt = ""; mainImg.dataset.act = "next";
    prevBtn = el("button", "arrow prev"); prevBtn.dataset.act = "prev"; prevBtn.setAttribute("aria-label", "Previous image");
    nextBtn = el("button", "arrow next"); nextBtn.dataset.act = "next"; nextBtn.setAttribute("aria-label", "Next image");
    main.append(mainImg, prevBtn, nextBtn);
    strip = el("div", "strip");
    countEl = el("div", "count");
    stage.append(main, strip, countEl);
    zoomBox.append(stage);
    r.append(zoomBox, zoomHint);
  }

  function pictureRect(img) {
    const r = img.getBoundingClientRect();
    const fit = getComputedStyle(img).objectFit;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    if (!(fit === "contain" || fit === "scale-down") || !nw || !nh) return r;
    const s = Math.min(r.width / nw, r.height / nh, fit === "scale-down" ? 1 : Infinity);
    const w = nw * s, h = nh * s;
    const left = r.left + (r.width - w) / 2, top = r.top + (r.height - h) / 2;
    return { left, top, width: w, height: h, right: left + w, bottom: top + h };
  }
  const bigEnough = r => Math.min(r.width, r.height) >= ZOOM_MIN_SIDE
    && r.width * r.height >= ZOOM_MIN_AREA * innerWidth * innerHeight
    && !(r.width >= innerWidth * 0.85 && r.height >= innerHeight * 0.85);
  const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  const onScreen = r => r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  function faded(img) {
    let o = 1;
    for (let n = img; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
    return o < 0.5;
  }
  const solid = n => {
    const cs = getComputedStyle(n);
    if (cs.backgroundImage !== "none") return true;
    const c = cs.backgroundColor.match(/[\d.]+/g);
    return !!c && (c.length < 4 || Number(c[3]) >= 0.5);
  };
  const ours = n => n === zoomHost || n === clockHost || n === host || n === toastHost || n === coverHost;
  function onTop(img, r) {
    for (const [fx, fy] of [[.5, .5], [.25, .25], [.75, .25], [.25, .75], [.75, .75]]) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      for (const n of document.elementsFromPoint(x, y)) {
        if (n === img || n.contains(img)) return true;
        if (ours(n)) continue;
        if (solid(n)) break;
      }
    }
    return false;
  }
  const visible = img => !img.checkVisibility || img.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const shown = img => img.complete && (img.currentSrc || img.src) && visible(img) && !faded(img);
  function imageAt(x, y) {
    for (const img of [...document.images].reverse()) {
      const r = pictureRect(img);
      if (inside(r, x, y) && bigEnough(r) && shown(img) && onTop(img, r)) return { img, r };
    }
    return null;
  }
  function slideImages() {
    const seen = new Set(), out = [];
    for (const img of document.images) {
      const src = img.currentSrc || img.src, r = pictureRect(img);
      if (seen.has(src) || !onScreen(r) || !bigEnough(r) || !shown(img) || !onTop(img, r)) continue;
      seen.add(src);
      out.push({ img, src, top: r.top, left: r.left });
      if (out.length >= 40) break;
    }
    return out.sort((a, b) => Math.abs(a.top - b.top) > 40 ? a.top - b.top : a.left - b.left);
  }
  const zoneOf = r => {
    const size = Math.round(Math.min(90, Math.max(40, 0.22 * Math.min(r.width, r.height))));
    return { left: r.right - size, top: r.top, right: r.right, bottom: r.top + size, size };
  };
  const hideHint = () => { disarm(); if (zoomHint) zoomHint.classList.remove("on"); };

  function zoomCheck() {
    zoomRaf = 0;
    if (gallery) {
      if (gallery.items.length === 1 && lastPt) {
        if (inside(mainImg.getBoundingClientRect(), lastPt[0], lastPt[1])) gallery.armed = true;
        else if (gallery.armed) zoomOff();
      }
      return;
    }
    const active = armed && state && state.mode === "present" && !open && !planOpen && !busy && lastPt;
    const found = active ? imageAt(lastPt[0], lastPt[1]) : null;
    if (!found) { rearm = true; disarm(); return hideHint(); }
    if (!zoomHost) buildZoom();
    if (zoomHost.parentNode !== mount()) mount().append(zoomHost);
    const z = zoneOf(found.r);
    Object.assign(zoomHint.style, { left: z.left + "px", top: z.top + "px", width: z.size + "px", height: z.size + "px" });
    zoomHint.classList.add("on");
    if (!inside(z, lastPt[0], lastPt[1])) { rearm = true; return disarm(); }
    if (!rearm || dwellImg === found.img) return;
    disarm();
    dwellImg = found.img;
    zoomHint.classList.add("arming");
    dwellTimer = setTimeout(() => {
      const img = dwellImg;
      disarm();
      const now = lastPt && imageAt(lastPt[0], lastPt[1]);
      if (!gallery && now && now.img === img && inside(zoneOf(now.r), lastPt[0], lastPt[1])) openGallery(img);
    }, DWELL_MS);
  }
  function disarm() {
    clearTimeout(dwellTimer); dwellTimer = 0; dwellImg = null;
    if (zoomHint) zoomHint.classList.remove("arming");
  }

  function openGallery(img) {
    const items = slideImages();
    const src = img.currentSrc || img.src;
    let i = items.findIndex(it => it.img === img);
    if (i < 0) i = items.findIndex(it => it.src === src);        // the same picture shown twice
    if (i < 0) { items.unshift({ img, src }); i = 0; }
    arm();
    gallery = { items, i: -1 };
    strip.textContent = "";
    items.forEach((it, k) => {
      const t = el("img"); t.src = it.src; t.alt = ""; t.dataset.act = "thumb"; t.dataset.i = String(k);
      strip.append(t);
    });
    const many = items.length > 1;
    strip.hidden = countEl.hidden = prevBtn.hidden = nextBtn.hidden = !many;
    hideHint();
    showImage(i);
    zoomBox.classList.add("on");
    escLock(true);
  }
  function showImage(i) {
    const items = gallery.items;
    i = Math.max(0, Math.min(items.length - 1, i));
    if (i === gallery.i) return;
    gallery.i = i;
    const { img, src } = items[i];
    const r = img.getBoundingClientRect();
    const nw = img.naturalWidth || r.width, nh = img.naturalHeight || r.height;
    const room = items.length > 1 ? 110 : 0;
    const s = Math.min(innerWidth * 0.94 / nw, (innerHeight * 0.94 - room) / nh);
    mainImg.src = src;
    mainImg.style.width = Math.round(nw * s) + "px";
    mainImg.style.height = Math.round(nh * s) + "px";
    prevBtn.title = i === 0 ? "Close gallery (←)" : "Previous image (←)";
    nextBtn.title = i === items.length - 1 ? "Close gallery (→)" : "Next image (→)";
    countEl.textContent = (i + 1) + " / " + items.length;
    [...strip.children].forEach((t, k) => t.classList.toggle("cur", k === i));
    const cur = strip.children[i];
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  const step = d => {
    if (!gallery) return;
    const i = gallery.i + d;
    if (i < 0 || i >= gallery.items.length) zoomOff();
    else showImage(i);
  };
  function zoomOff() {
    hideHint();
    if (!gallery) return;
    gallery = null;
    rearm = false;
    zoomBox.classList.remove("on");
    wheelQuietUntil = Date.now() + 600;                // the rest of a wheel flick must not change the slide
    setTimeout(() => { if (!gallery && !open && !planOpen) escLock(false); }, 600);
  }

  // Clicks in the gallery are ours: the deck must not see them (it would change slide).
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu"]) {
    window.addEventListener(type, e => {
      if (!gallery || !path(e).includes(zoomHost)) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (type !== "click" || !e.isTrusted) return;
      // The page only sees our host element; ask our closed root what was clicked.
      let hit = zoomRoot.elementFromPoint(e.clientX, e.clientY);
      while (hit && hit !== zoomBox && !(hit.dataset && hit.dataset.act)) hit = hit.parentElement;
      if (!hit || hit === zoomBox) return zoomOff();                // dark background
      if (hit.dataset.act === "prev") step(-1);
      else if (hit.dataset.act === "next") step(1);
      else if (hit.dataset.act === "thumb") showImage(Number(hit.dataset.i));
    }, true);
  }
  window.addEventListener("pointermove", e => {
    if (!e.isTrusted || !armed) return;
    lastPt = [e.clientX, e.clientY];
    if (!zoomRaf) zoomRaf = requestAnimationFrame(zoomCheck);
  }, { capture: true, passive: true });
  window.addEventListener("mouseout", e => { if (e.isTrusted && !e.relatedTarget) { lastPt = null; hideHint(); } }, true);
  window.addEventListener("blur", hideHint);

  // ---------- mouse wheel: one slide per scroll, presenter mode only ----------
  // Something on the slide that scrolls (a code block, a long list) keeps the wheel.
  function scrollsItself(e) {
    for (const n of path(e)) {
      if (!(n instanceof Element) || n === document.documentElement || n === document.body) continue;
      const cs = getComputedStyle(n);
      const dy = e.deltaY, dx = e.deltaX;
      if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) {
        if ((dy > 0 && n.scrollTop + n.clientHeight < n.scrollHeight - 1) || (dy < 0 && n.scrollTop > 0)) return true;
      }
      if (Math.abs(dx) > Math.abs(dy) && /(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 1) return true;
    }
    return false;
  }
  let wheelAcc = 0, wheelQuietUntil = 0, wheelLast = 0;
  window.addEventListener("wheel", async e => {
    if (!e.isTrusted || !armed || e.ctrlKey) return;
    if (gallery) e.stopImmediatePropagation();
    else if (!state || state.mode !== "present" || open || planOpen || scrollsItself(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();                       // or a deck with its own wheel handler moves twice
    const now = Date.now();
    if (now - wheelLast > 250) wheelAcc = 0;           // a pause ends a gesture: start counting again
    wheelLast = now;
    // One scroll gesture = one slide (or one image). A trackpad flick keeps sending
    // events for a while; each one stretches the quiet time until the flick ends.
    if (busy || now < wheelQuietUntil) { wheelQuietUntil = Math.max(wheelQuietUntil, now + 150); return; }
    wheelAcc += e.deltaY;
    if (Math.abs(wheelAcc) < 30) return;
    const down = wheelAcc > 0;
    wheelAcc = 0;
    wheelQuietUntil = now + 350;
    arm();
    if (gallery) return step(down ? 1 : -1);
    const want = state.n + (down ? 1 : -1);
    if (want < 1 || want > state.count) return;
    if (rush && isSkip(want)) {
      const t = rushTarget(state.n, down ? 1 : -1, state.count);
      return t ? jump(t, true) : undefined;
    }
    busy = true;
    try { await pressUntil([down ? "PageDown" : "PageUp"], want, 1200); }
    finally { wheelQuietUntil = Math.max(wheelQuietUntil, Date.now() + 150); wheelAcc = 0; release(); }
  }, { capture: true, passive: false });

  // ---------- keyboard: registered first, in the capture phase ----------
  const inHost = e => open && host && path(e).includes(host);
  const inPlan = e => planOpen && clockHost && path(e).includes(clockHost);
  const editable = t => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ""));
  const { letterOf } = DXKeys;
  const isCtrlE = DXKeys.isSearchKey;                  // Cmd+E on a Mac, Ctrl+E elsewhere
  const held = new Set();                              // keys pressed while our box had focus
  function onKey(e) {
    if (!e.isTrusted) return;                          // our own scripted keys, and the page's, pass straight through
    if (gallery) {                                     // the gallery takes every key; the deck stays put
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.type === "keydown") held.add(e.code);
      else if (e.type === "keyup") held.delete(e.code);
      if (e.type !== "keydown") return;
      const k = e.key;
      if (k === "Escape") zoomOff();
      else if (k === "ArrowRight" || k === "ArrowDown" || k === "PageDown" || k === " " || k === "Enter") step(1);
      else if (k === "ArrowLeft" || k === "ArrowUp" || k === "PageUp" || k === "Backspace") step(-1);
      else if (k === "Home") showImage(0);
      else if (k === "End") showImage(gallery.items.length - 1);
      return;
    }
    const boxed = inHost(e), planned = inPlan(e);
    if (!boxed && !planned && held.has(e.code)) {      // box closed mid-press: hide the rest of that press
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.type === "keyup") held.delete(e.code);
      return;
    }
    if (boxed) {
      e.stopImmediatePropagation();                    // the page must not see what is typed in the box
      if (e.type === "keydown") held.add(e.code);
      else if (e.type === "keyup") held.delete(e.code);
      if (e.type !== "keydown") return;
      if (e.isComposing || e.keyCode === 229) return;  // the input method's Enter, Esc and arrows
      if (keyButton(e, root)) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "Enter") { e.preventDefault(); const r = !viewRuns && results[sel]; if (r) jump(r.n); }
      else if (!viewRuns && (e.key === "ArrowDown" || e.key === "ArrowUp")) {   // the runs view keeps its arrows
        e.preventDefault();
        sel = Math.max(0, Math.min(results.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1))); selMoved = true;
        render(true);
      } else if (e.key === "Tab") { e.preventDefault(); tabWithin(e, root, panel); }
      else if (isCtrlE(e)) { e.preventDefault(); close(); }
      return;
    }
    if (planned) {                                     // typing a time must not move the deck
      e.stopImmediatePropagation();
      if (e.type === "keydown") held.add(e.code);
      else if (e.type === "keyup") held.delete(e.code);
      if (e.type !== "keydown") return;
      if (e.isComposing || e.keyCode === 229) return;
      if (keyButton(e, clockRoot)) return;
      if (e.key === "Escape") { e.preventDefault(); closePlan(); }
      else if (e.key === "Enter") { e.preventDefault(); savePlan(); }
      else if (e.key === "Tab") { e.preventDefault(); tabWithin(e, clockRoot, planBox); }
      return;
    }
    if (e.type !== "keydown") return;
    // Ctrl+E (Cmd+E on a Mac) works only where a deck reports its slides; elsewhere the browser keeps it.
    if (isCtrlE(e) && (state || DXPresence.seen)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;                            // a held key toggles once
      if (open) close();
      else if (!handToDeckFrame()) show();
      return;
    }
    if (!armed) return;                                // not switched on here: leave every key alone
    const presenting = state && state.mode === "present" && !editable(path(e)[0] || e.target);
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!presenting || !plain) return;
    const own = fn => { e.preventDefault(); e.stopImmediatePropagation(); held.add(e.code); arm(); fn(); };
    const letter = letterOf(e);
    if (e.key === "/") return own(() => { if (!handToDeckFrame()) show(); });
    if (letter === "r" && !e.shiftKey) return own(resetClock);
    if (letter === "s" && !e.shiftKey) return own(toggleSkip);
    if (letter === "q" && !e.shiftKey) return own(toggleRush);
    if (letter === "t" && !e.shiftKey) return own(() => DXEph.set({ [K("trackcmd")]: Date.now() }));
    if (!rush || e.shiftKey) return;
    const dir = { PageDown: 1, ArrowRight: 1, ArrowDown: 1, " ": 1, PageUp: -1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (dir && busy) return own(() => { queuedStep = dir; });   // mid-skip: take this step once it lands
    if (!dir || !isSkip(state.n + dir)) return;
    own(() => {
      const t = rushTarget(state.n, dir, state.count);
      if (t) jump(t, true);
    });
  }
  for (const type of ["keydown", "keypress", "keyup"]) window.addEventListener(type, onKey, true);

  // Typing in our box makes more events than keys. The page must see none of them.
  // These run first (capture, at window), so our own handling is done here too.
  for (const type of ["beforeinput", "input", "textInput", "compositionstart", "compositionupdate", "compositionend",
                      "paste", "cut", "copy", "select", "selectstart", "change"]) {
    window.addEventListener(type, e => {
      const boxed = inHost(e), planned = inPlan(e);
      if (!boxed && !planned) return;
      e.stopImmediatePropagation();
      if (boxed && type === "input" && e.isTrusted) { sel = 0; selMoved = true; viewRuns = false; render(true); }
    }, true);
  }

  function resetClock() {
    const now = Date.now();
    DXEph.set({ [K("clockreset")]: now });             // every frame of this deck, the clock's included
    presentSince = resetAt = now;
    const p = livePlan();
    if (p && now < p.endAt) { plan = { startAt: now, endAt: p.endAt }; local.set({ [K("plan")]: plan }).catch(() => {}); }
    else if (p) { plan = null; local.remove(K("plan")).catch(() => {}); }   // the end time has passed: a new rehearsal counts up again
    refreshClock();
  }
  function toggleSkip() {
    if (optional(state.id)) { skips.delete(state.id); skips.delete(hid(state.id)); }
    else if (skips.size < L.SKIPS) skips.add(keep(state.id));
    else return toast("You can mark at most " + L.SKIPS + " slides as optional.", 3000);
    local.set({ [K("skip")]: [...skips] }).catch(() => {});
    refreshClock();
    toast(optional(state.id) ? "Slide " + state.n + " is optional: the short version skips it. S to undo."
                              : "Slide " + state.n + " is no longer optional. S to undo.", 2500);
  }
  function toggleRush() {
    rush = !rush;
    local.set({ [K("rush")]: rush }).catch(() => {});
    refreshClock();
    if (rush && optional(state.id)) rushPast(state.n - 1);
  }
  window.addEventListener("pointerdown", e => { if (e.isTrusted && open && !path(e).includes(host)) close(); }, true);
  window.addEventListener("blur", () => held.clear());
  document.addEventListener("fullscreenchange", () => { if (open) remount(host, root); updateClock(); zoomOff(); });

  load();
})();
