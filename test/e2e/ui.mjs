// Reads and clicks the extension's own UI. It lives in closed shadow roots, which the
// page cannot open; a test can, through the DevTools protocol (DOM.getDocument with pierce).
import { sleep } from "./harness.mjs";

const sessions = new WeakMap();
// The deck frame shares a renderer with its wrapper frame, so the wrapper's session sees both.
async function session(page) {
  if (sessions.has(page)) return sessions.get(page);
  const wrapper = page.frames().find(f => /\/wrapper/.test(f.url()));
  let s;
  try { s = await page.context().newCDPSession(wrapper); }
  catch (e) { s = await page.context().newCDPSession(page); }
  sessions.set(page, s);
  return s;
}

// Every closed shadow root in the deck's frames, with its text. Slide previews (.pic) are
// copies of deck content, not our UI, so their text is left out.
export async function overlays(page) {
  let s = await session(page), root;
  // A reload replaces the wrapper frame and ends its session: open a new one.
  try { ({ root } = await s.send("DOM.getDocument", { depth: -1, pierce: true })); }
  catch (e) {
    if (!/closed|detached/i.test(String(e && e.message))) throw e;
    sessions.delete(page);
    s = await session(page);
    ({ root } = await s.send("DOM.getDocument", { depth: -1, pierce: true }));
  }
  const found = [];
  (function walk(n) {
    for (const r of n.shadowRoots || []) { if (r.shadowRootType === "closed") found.push(r.backendNodeId); walk(r); }
    for (const c of n.children || []) walk(c);
    if (n.contentDocument) walk(n.contentDocument);
  })(root);
  const out = [];
  for (const id of found) {
    try {
      const { object } = await s.send("DOM.resolveNode", { backendNodeId: id });
      const r = await s.send("Runtime.callFunctionOn", {
        objectId: object.objectId, returnByValue: true,
        functionDeclaration: `function () {
          const shown = this.host.isConnected;
          return { shown, text: shown ? [...this.querySelectorAll("*")].filter(e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest("mark") && !e.closest(".pic") && [...e.children].every(c => c.tagName === "MARK"))
            .map(e => e.textContent).join(" | ") : "" };
        }`,
      });
      out.push({ id, objectId: object.objectId, ...r.result.value });
    } catch (e) {}
  }
  return out;
}

export async function uiText(page) {
  return (await overlays(page)).filter(o => o.shown).map(o => o.text).join("\n");
}

export async function waitText(page, re, ms = 5000) {
  const until = Date.now() + ms;
  let last = "";
  while (Date.now() < until) {
    last = await uiText(page);
    if (re.test(last)) return last;
    await sleep(100);
  }
  throw new Error(`UI text did not match ${re}. Last seen:\n${last}`);
}

export async function waitGone(page, re, ms = 5000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (!re.test(await uiText(page))) return;
    await sleep(100);
  }
  throw new Error(`UI text still matches ${re}`);
}

// Centre of the first element in our UI that matches `selector` (and `text`, if given), in page coordinates.
export async function pointAt(page, deck, selector, text) {
  const s = await session(page);
  for (const o of await overlays(page)) {
    if (!o.shown) continue;
    const r = await s.send("Runtime.callFunctionOn", {
      objectId: o.objectId, returnByValue: true, arguments: [{ value: selector }, { value: text || "" }],
      functionDeclaration: `function (sel, text) {
        for (const e of this.querySelectorAll(sel)) {
          if (text && !e.textContent.includes(text)) continue;
          const b = e.getBoundingClientRect();
          if (b.width && b.height) return [b.x + b.width / 2, b.y + b.height / 2];
        }
        return null;
      }`,
    });
    if (r.result.value) {
      const box = await (await deck.frameElement()).boundingBox();
      return { x: box.x + r.result.value[0], y: box.y + r.result.value[1] };
    }
  }
  throw new Error(`no ${selector} ${text || ""} in the extension UI`);
}

export async function clickUi(page, deck, selector, text) {
  const p = await pointAt(page, deck, selector, text);
  await page.mouse.click(p.x, p.y);
}

// A real (trusted) click on the slide, away from images, so the deck frame has focus.
export async function focusDeck(page, deck) {
  const box = await (await deck.frameElement()).boundingBox();
  await page.mouse.click(box.x + 30, box.y + box.height - 30);
}

// Runs `fn(arg)` with `this` set to each shown shadow root of our UI; returns the first non-null result.
export async function uiEval(page, fn, arg) {
  const s = await session(page);
  for (const o of await overlays(page)) {
    if (!o.shown) continue;
    const r = await s.send("Runtime.callFunctionOn", {
      objectId: o.objectId, returnByValue: true, arguments: [{ value: arg === undefined ? null : arg }],
      functionDeclaration: fn.toString(),
    });
    if (r.result.value != null) return r.result.value;
  }
  return null;
}
