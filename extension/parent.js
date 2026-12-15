// Runs on the top page that hosts the deck. Two jobs:
// 1. Ctrl+E (Cmd+E on a Mac) while the keyboard focus is on this page, not in the deck:
//    move the focus into the deck and ask it to open the search box.
// 2. While one of our panels is open in fullscreen, hold the Esc key, so Esc
//    closes the panel and does not leave fullscreen. Only the top page can.
(() => {
  if (window !== window.top) return;
  const slugOfFrame = f => {
    try { const m = DXConfig.frameHost.exec(new URL(f.src, location.href).hostname); return m ? m[1] : null; } catch (e) { return null; }
  };
  // The artifact frame: the largest frame from the artifact domain.
  function deckFrame() {
    let best = null, area = 0;
    for (const f of document.querySelectorAll("iframe")) {
      if (!slugOfFrame(f)) continue;
      const r = f.getBoundingClientRect(), a = r.width * r.height;
      if (!best || a > area) { best = f; area = a; }
    }
    return best;
  }
  function focusFrame() {
    const f = deckFrame();
    if (f && document.activeElement !== f) f.focus();
    return f;
  }
  try {
    chrome.runtime.onMessage.addListener((msg, sender) => {
      if (DXValidate.runtimeMessage(msg, sender, chrome.runtime.id) !== "toggle") return;
      const f = deckFrame(), slug = f && slugOfFrame(f);
      if (slug && DXPresence.recent(slug)) focusFrame();  // only a deck that reports its slides
    });
  } catch (e) {}

  // The deck slug whose Esc lock this tab holds (null: none).
  let locked = null;
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      const mine = DXEph.mine(changes, area);       // this tab's values only
      for (const key of Object.keys(mine)) {
        if (!key.startsWith("esclock:")) continue;
        const slug = key.slice(8), v = mine[key].newValue;
        try {
          if (!navigator.keyboard) continue;
          // Removed, or switched off: let go, but only of a lock this tab took for that deck.
          if (!v || typeof v !== "object" || v.on !== true) {
            if (locked === slug) { navigator.keyboard.unlock(); locked = null; }
            continue;
          }
          // Lock only for the deck in this tab, while this tab has the focus,
          // and only for a fresh request.
          const f = deckFrame();
          if (!f || slugOfFrame(f) !== slug || !document.hasFocus()) continue;
          if (!DXValidate.isTime(v.at) || Math.abs(Date.now() - v.at) > 3000) continue;
          locked = slug;
          navigator.keyboard.lock(["Escape"]).catch(() => { if (locked === slug) locked = null; });
        } catch (e) {}
      }
    });
  } catch (e) {}

  // A deck frame that reloads or closes with a panel open never says "unlock".
  // The lock only matters in fullscreen, so let go whenever fullscreen ends,
  // and on entering fullscreen when the locked deck is no longer on the page.
  document.addEventListener("fullscreenchange", () => {
    if (locked == null) return;
    if (document.fullscreenElement) {
      const f = deckFrame();
      if (f && slugOfFrame(f) === locked) return;
    }
    try { navigator.keyboard.unlock(); } catch (e) {}
    locked = null;
  });

  window.addEventListener("keydown", e => {
    if (!e.isTrusted) return;                       // only a real key press counts
    if (!DXKeys.isSearchKey(e)) return;
    const f = deckFrame();
    const slug = f && slugOfFrame(f);
    if (!slug || !DXPresence.recent(slug)) return;  // only while that deck reports its slides

    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;                           // a held key toggles once
    focusFrame();
    const now = Date.now();
    try { chrome.storage.local.set({ ["armed:" + slug]: now }); } catch (err) {}
    DXEph.set({ ["toggle:" + slug]: now });
  }, true);
})();
