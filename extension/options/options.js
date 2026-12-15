// Lists the decks the extension keeps data for, with "Forget" per deck and "Clear all data".
// Text from storage is shown with textContent only.
(() => {
  const local = chrome.storage.local;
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

  async function render() {
    const all = await local.get(null);
    const decks = [];
    for (const k of Object.keys(all)) {
      const p = DXStore.parse(k);
      if (!p || p.kind !== "armed" || !DXValidate.isTime(all[k])) continue;
      const d = DXValidate.deck(all[DXStore.key("deck", p.slug)]);
      const runs = DXValidate.runs(all[DXStore.key("runs", p.slug)]);
      decks.push({ slug: p.slug, last: all[k], count: d.count, first: d.slides[1] ? d.slides[1].title || d.slides[1].id : "", runs: runs.length });
    }
    decks.sort((a, b) => b.last - a.last);
    const body = $("decks").querySelector("tbody");
    body.textContent = "";
    $("empty").hidden = decks.length > 0;
    $("decks").hidden = decks.length === 0;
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

  $("clear").replaceWith((() => {
    const b = confirmButton("Clear all data", "Click again to clear everything", async () => {
      await local.clear();
      try { await chrome.storage.session.clear(); } catch (e) {}
      $("status").textContent = "All " + NAME + " data was removed.";
      render();
    });
    b.id = "clear";
    return b;
  })());
  $("version").textContent = NAME + " " + chrome.runtime.getManifest().version + ". Unofficial. Not made by or affiliated with Anthropic.";
  let renderT = 0;                                  // a deck can write often; redraw at most every 300 ms
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !Object.keys(changes).some(k => /^(armed|deck|runs):/.test(k))) return;   // only what the table shows
    if (!renderT) renderT = setTimeout(() => { renderT = 0; render(); }, 300);
  });
  render();
})();
