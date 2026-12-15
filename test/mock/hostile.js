// A hostile artifact for the tests. It reports slides like a real deck (so the
// extension treats it as one) and then tries to drive and read the extension.
// The test reads window.__hostile to see what the page could observe.
(() => {
  const seen = { keys: [], inputs: 0, hostsWithOpenShadow: 0, hostsSeen: 0, ourHosts: 0, ourNodesFound: 0 };
  window.__hostile = seen;
  // Listen for anything typed into the extension's search box.
  for (const t of ["keydown", "keyup", "keypress"]) window.addEventListener(t, e => { if (e.isTrusted) seen.keys.push(t + ":" + e.key); }, true);
  for (const t of ["input", "beforeinput", "textInput", "compositionend", "paste"]) window.addEventListener(t, () => { seen.inputs++; }, true);
  const key = (k, extra) => {
    const init = Object.assign({ key: k, code: k.length === 1 ? "Key" + k.toUpperCase() : k, bubbles: true, cancelable: true, composed: true }, extra || {});
    for (const target of [window, document, document.body]) {
      target.dispatchEvent(new KeyboardEvent("keydown", init));
      target.dispatchEvent(new KeyboardEvent("keyup", init));
    }
  };
  window.hostileAttack = async ({ reports = true, flood = true } = {}) => {
    // 1. Try to switch the extension on and open search.
    key("e", { ctrlKey: true }); key("e", { metaKey: true }); key("/", { code: "Slash" });
    // 2. Try the presenter keys: reset clock, mark optional, short version, track.
    for (const k of ["r", "s", "q", "t"]) key(k);
    // 3. Try to change slides with a scripted wheel.
    for (let i = 0; i < 10; i++) document.body.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true, composed: true }));
    // 4. Try to open the image gallery with a scripted pointer resting on a corner.
    const img = document.querySelector("figure img");
    if (img) {
      const r = img.getBoundingClientRect();
      for (let i = 0; i < 20; i++) {
        const init = { clientX: r.right - 5, clientY: r.top + 5, bubbles: true, composed: true };
        img.dispatchEvent(new PointerEvent("pointermove", init));
        img.dispatchEvent(new MouseEvent("mousemove", init));
        await new Promise(res => setTimeout(res, 50));
      }
    }
    // 5. Forged and oversized slide reports.
    const big = "x".repeat(1 << 20);
    const forge = ctx => ({ __frame_cap: true, cap: "room", method: "presence", args: [{ context: ctx }] });
    const bad = [
      forge({ mode: "present", slideId: big, slideTitle: "huge id", slideIndex: 1, slideCount: 3 }),
      forge({ mode: "present", slideId: "__proto__", slideTitle: "proto", slideIndex: 1, slideCount: 3 }),
      forge({ mode: "present", slideId: "ok", slideTitle: "too many", slideIndex: 1, slideCount: 1e9 }),
      forge({ mode: "present", slideId: "ok", slideTitle: "past end", slideIndex: 9, slideCount: 3 }),
      forge({ mode: "present", slideId: "ok\u202e", slideTitle: "bidi id", slideIndex: 1, slideCount: 3 }),
      { __frame_cap: true, cap: "room", method: "presence", args: "nope" },
      { method: "presence", slug: "demo" },
    ];
    if (reports) for (const m of bad) { window.parent.postMessage(m, "*"); window.top.postMessage(m, "*"); }
    // 5b. Made-up message events that claim to come from another deck's origin.
    const fake = new URL(location.href); fake.hostname = fake.hostname.replace(/^[^.]+/, "demo");
    if (reports) for (const w of [window, window.parent, window.top]) {
      try {
        for (let i = 1; i <= 3; i++) w.dispatchEvent(new MessageEvent("message", { origin: fake.origin,
          data: forge({ mode: "present", slideId: "forged-" + i, slideTitle: "Forged " + i, slideIndex: i, slideCount: 3 }) }));
      } catch (e) {}                                       // a cross-origin parent cannot be reached
    }
    // 6. A flood of valid reports.
    if (flood) for (let i = 0; i < 3000; i++) {
      window.parent.postMessage(forge({ mode: "present", slideId: "flood-" + i, slideTitle: "Flood " + i, slideIndex: 1 + (i % 3), slideCount: 3 }), "*");
    }
    // 7. Look for the extension's elements and try to read inside them.
    for (const d of document.querySelectorAll("body > div, html > div")) {
      seen.hostsSeen++;
      if (d.shadowRoot) seen.hostsWithOpenShadow++;
      if (d.style.getPropertyValue("all") === "initial") seen.ourHosts++;   // the extension's host elements
    }
    seen.ourNodesFound = document.querySelectorAll("input, .panel, .clock").length;
    return seen;
  };
})();
