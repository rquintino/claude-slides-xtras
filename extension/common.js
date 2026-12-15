// Small helpers shared by the content scripts: where short-lived values live.
//
// Short-lived values (the current slide, "open the search box", ...) go to
// chrome.storage.session, which Chrome keeps in memory only. The service worker
// opens that area to content scripts. A "hello" wakes the worker and tells this
// frame which tab it is in; if the area still is not open, local storage is used
// and the clean-up removes those keys after a day. The current slide (setMem)
// never goes to local storage.
//
// Each key is stored per tab ("state:abc" is saved as "state:abc@7"), so the same
// deck open in two tabs keeps two separate copies. Callers use the plain key.
const DXEph = (() => {
  let area = null, suffix = null, tabId = null;
  const ready = (async () => {
    const ok = async () => { try { await chrome.storage.session.get("probe"); return true; } catch (e) { return false; } };
    const wait = ms => new Promise(r => setTimeout(r, ms));
    // "hello" wakes the worker, which opens session storage before it replies.
    // If the worker was busy starting, ask again a few times before giving up.
    let tab = null, open = false;
    for (let i = 0; i < 5 && !open; i++) {
      try {
        const r = await chrome.runtime.sendMessage({ t: "hello" });
        if (r && Number.isInteger(r.tab) && r.tab >= 0 && r.tab < 1e10) tab = r.tab;
      } catch (e) {}
      open = await ok();
      if (!open) await wait(250 * (i + 1));
    }
    tabId = tab;
    suffix = "@" + (tab == null ? "x" : tab);
    area = open ? chrome.storage.session : chrome.storage.local;
    return area;
  })();
  const scoped = k => k + suffix;
  const scopeAll = items => Object.fromEntries(Object.entries(items).map(([k, v]) => [scoped(k), v]));
  const get = async keys => {
    await ready;
    try {
      const got = await area.get(keys.map(scoped));
      return Object.fromEntries(keys.filter(k => scoped(k) in got).map(k => [k, got[scoped(k)]]));
    } catch (e) { return {}; }
  };
  const set = async items => { await ready; try { await area.set(scopeAll(items)); } catch (e) {} };
  // Memory only: skipped when session storage is not open to content scripts.
  const setMem = async items => { await ready; if (area !== chrome.storage.session) return; try { await area.set(scopeAll(items)); } catch (e) {} };
  const remove = async keys => {
    await ready;
    for (const a of [chrome.storage.session, chrome.storage.local]) { try { await a.remove(keys.map(scoped)); } catch (e) {} }
  };
  // The changes in a storage event that belong to this tab, under their plain keys.
  // Empty until the tab is known, and for changes made in other tabs.
  function mine(changes, areaName) {
    const out = {};
    if (suffix == null || (areaName !== "session" && areaName !== "local")) return out;
    for (const k of Object.keys(changes)) if (k.endsWith(suffix)) out[k.slice(0, -suffix.length)] = changes[k];
    return out;
  }
  // This frame's tab id once known; null before that or if the worker did not answer.
  const tab = () => tabId;
  return { ready, get, set, setMem, remove, mine, tab };
})();

// The search shortcut, the same in the deck and on the top page: Cmd+E on a Mac,
// Ctrl+E elsewhere. On a Mac, Ctrl+E stays "end of line" in text fields.
const DXKeys = (() => {
  const mac = (() => {
    try {
      const p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
      return /mac/i.test(p);
    } catch (e) { return false; }
  })();
  // The letter the key types (so Q is Q on an AZERTY keyboard too); the key's place
  // when it types no Latin letter (Cyrillic, Greek, ...).
  const letterOf = e => typeof e.key === "string" && /^[a-z]$/i.test(e.key) ? e.key.toLowerCase()
                      : typeof e.code === "string" && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : "";
  const isSearchKey = e => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)
                           && !e.shiftKey && !e.altKey && letterOf(e) === "e";
  return { mac, letterOf, isSearchKey };
})();
