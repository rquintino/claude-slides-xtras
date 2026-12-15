// Lists the decks the extension keeps data for, with "Forget" per deck and "Clear all data".
// Also: the "Keep slide titles in memory only" switch, and what is held in memory.
// Text from storage is shown with textContent only.
(() => {
  const local = chrome.storage.local, session = chrome.storage.session;
  const H = DXHash;
  const $ = id => document.getElementById(id);
  const NAME = chrome.runtime.getManifest().name;         // the name lives in manifest.json only
  document.title = NAME + ": saved data";
  $("heading").textContent = NAME + ": saved data";
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const day = t => new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

  // Everything stored for one deck, in both areas, the per-tab copies included.
  async function wipe(slug) {
    for (const area of [local, chrome.storage.session]) {
      try { await area.remove([...DXStore.keysFor(slug), ...DXStore.keysIn(await area.get(null), slug)]); } catch (e) {}
    }
  }

  function confirmButton(label, again, fn) {
    const b = el("button", "warn", label);
    b.type = "button";
    let armed = false, t = 0;
    b.addEventListener("click", e => {
      if (!e.isTrusted) return;
      if (!armed) { armed = true; b.textContent = again; t = setTimeout(() => { armed = false; b.textContent = label; }, 3000); return; }
      clearTimeout(t);
      armed = false; b.textContent = label;          // the next click asks again
      fn();
    });
    return b;
  }

  async function memAll() { try { return await session.get(null); } catch (e) { return {}; } }

  async function render() {
    const all = await local.get(null), mem = await memAll();
    $("memonly").checked = all.memonly === true;
    const decks = [];
    for (const k of Object.keys(all)) {
      const p = DXStore.parse(k);
      if (!p || p.kind !== "armed" || !DXValidate.isTime(all[k])) continue;
      const dk = DXStore.key("deck", p.slug);
      const d = DXValidate.deck(all.memonly === true ? mem[dk] : all[dk]);
      const runs = DXValidate.runs(all[DXStore.key("runs", p.slug)]);
      decks.push({ slug: p.slug, last: all[k], count: d.count, first: d.slides[1] ? d.slides[1].title || d.slides[1].id : "", runs: runs.length });
    }
    decks.sort((a, b) => b.last - a.last);
    const body = $("decks").querySelector("tbody");
    body.textContent = "";
    $("empty").hidden = decks.length > 0;
    $("decks").hidden = decks.length === 0;
    const memKeys = Object.keys(mem), idx = memKeys.filter(k => k.startsWith("deck:")).length;
    $("mem-summary").textContent = memKeys.length
      ? "In memory now: " + (idx ? idx + " slide index" + (idx === 1 ? "" : "es") + " and " : "") + (memKeys.length - idx) + " short-lived value" + (memKeys.length - idx === 1 ? "" : "s") + "."
      : "Nothing in memory now.";
    for (const d of decks) {
      const tr = el("tr");
      tr.append(el("td", "slug", d.slug), el("td", null, d.first || "(not indexed)"), el("td", "num", String(d.count || "–")),
                el("td", "num", String(d.runs)), el("td", null, day(d.last)));
      const td = el("td");
      td.append(confirmButton("Forget", "Click again", async () => { await wipe(d.slug); render(); }));
      tr.append(td);
      body.append(tr);
    }
  }

  // Memory only on: the index moves to memory, and marks and runs keep hashed ids and no titles.
  async function scrub() {
    const got = await local.get("salt");
    const salt = H.isSalt(got.salt) ? got.salt : H.newSalt();
    const all = await local.get(null), toMem = {}, set = { salt, memonly: true }, remove = [];
    for (const k of Object.keys(all)) {
      const p = DXStore.parse(k);
      if (!p || p.tab) continue;
      const f = id => H.sid(salt, p.slug, id);
      if (p.kind === "deck") { toMem[k] = DXValidate.deck(all[k]); remove.push(k); }
      else if (p.kind === "skip") set[k] = H.mapSkips(DXValidate.skips(all[k]), f);
      else if (p.kind === "runs") set[k] = DXValidate.runs(all[k]).map(r => H.mapRun(r, f, true));
      else if (p.kind === "track") { const r = DXValidate.run(all[k]); if (r) set[k] = H.mapRun(r, f, true); }
    }
    try { if (Object.keys(toMem).length) await session.set(toMem); } catch (e) {}
    await local.set(set);
    if (remove.length) await local.remove(remove);
  }
  // Memory only off: indexes still in memory are saved again, for decks that are switched on.
  async function unscrub() {
    const all = await local.get(null), mem = await memAll(), set = { memonly: false }, gone = [];
    for (const k of Object.keys(mem)) {
      const p = DXStore.parse(k);
      if (!p || p.kind !== "deck" || p.tab) continue;
      if (DXValidate.isTime(all[DXStore.key("armed", p.slug)])) set[k] = DXValidate.deck(mem[k]);
      gone.push(k);
    }
    await local.set(set);
    try { await session.remove(gone); } catch (e) {}
  }
  $("memonly").addEventListener("change", async e => {
    if (!e.isTrusted) return;
    const on = e.target.checked;
    e.target.disabled = true;
    try {
      if (on) {
        await scrub();
        // A deck open right now may save once more before it sees the change: scrub again.
        await new Promise(r => setTimeout(r, 2000));
        if ((await local.get("memonly")).memonly === true) await scrub();
      } else await unscrub();
      $("memonly-status").textContent = on ? "On. Saved slide titles were removed and slide ids were replaced by hashes."
                                            : "Off. Slide indexes still in memory were saved again. Marks and runs saved while it was on keep their hashed ids; they still work.";
    } catch (err) { $("memonly-status").textContent = "Could not change the setting. Try again."; }
    e.target.disabled = false;
    render();
  });

  $("clear-mem").replaceWith((() => {
    const b = confirmButton("Clear memory", "Click again to clear memory", async () => {
      try { await session.clear(); $("mem-status").textContent = "Memory cleared."; }
      catch (e) { $("mem-status").textContent = "Could not clear memory."; }
      render();
    });
    b.id = "clear-mem";
    return b;
  })());

  $("clear").replaceWith((() => {
    const b = confirmButton("Clear all data", "Click again to clear everything", async () => {
      const keepMem = (await local.get("memonly")).memonly === true;   // a choice, not data
      await local.clear();
      try { await session.clear(); } catch (e) {}
      if (keepMem) await local.set({ memonly: true, salt: H.newSalt() });
      $("status").textContent = "All " + NAME + " data was removed.";
      render();
    });
    b.id = "clear";
    return b;
  })());
  $("version").textContent = NAME + " " + (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version) + ". Unofficial. Not made by or affiliated with Anthropic.";
  let renderT = 0;                                  // a deck can write often; redraw at most every 300 ms
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" ? !Object.keys(changes).some(k => /^(armed|deck|runs):|^memonly$/.test(k)) : area !== "session") return;   // only what the page shows
    if (!renderT) renderT = setTimeout(() => { renderT = 0; render(); }, 300);
  });
  render();
})();
