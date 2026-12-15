// Service worker. It does three small things:
// - the keyboard command (Ctrl+Shift+E by default) asks the active tab to open slide search;
// - it opens chrome.storage.session to the content scripts (memory only, for the current slide);
// - on install and at browser startup it removes expired and unknown data (see store.js);
//   the daily pass runs in frame.js when a deck frame loads.
importScripts("store.js", "validate.js");

// Returns when the access level is set, so a frame that asks is told only once it can use it.
function openSession() {
  try { return chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" }).catch(() => {}); } catch (e) { return Promise.resolve(); }
}
openSession();

async function housekeeping() {
  try {
    const all = await chrome.storage.local.get(null);
    const drop = DXStore.cleanup(all, Date.now());
    if (drop.length) await chrome.storage.local.remove(DXStore.recheck(drop, all, await chrome.storage.local.get(null)));
    await chrome.storage.local.set({ hk: Date.now() });
  } catch (e) {}
}

chrome.runtime.onInstalled.addListener(() => { openSession(); housekeeping(); });
chrome.runtime.onStartup.addListener(() => { openSession(); housekeeping(); });

chrome.commands.onCommand.addListener(async command => {
  if (command !== "toggle-search") return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab && tab.id != null) await chrome.tabs.sendMessage(tab.id, { t: "toggle", via: "command" });
  } catch (e) {}                                   // no deck in this tab
});

// Content scripts send only "hello": it wakes this worker and tells the frame its tab id,
// which keeps short-lived values apart per tab (see common.js). Nothing else is accepted.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (DXValidate.runtimeMessage(msg, sender, chrome.runtime.id) !== "hello") return;
  // Reply only after session storage is open to content scripts. A worker that has just
  // woken up would otherwise answer first, and the frame would find session storage closed.
  const tab = sender.tab && Number.isInteger(sender.tab.id) ? sender.tab.id : null;
  openSession().then(() => reply({ ok: true, tab }));
  return true;                                     // the reply comes later
});
