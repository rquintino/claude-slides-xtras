// Slide previews for search: a small copy of what the deck frame shows, kept in
// memory only. Nothing here is saved, sent or written as HTML.
//
// How a copy is made:
// - The visible page is walked node by node. Each element is rebuilt with
//   createElement from a short list of plain tags; no attribute is copied, so no
//   event handler, link, id or class comes along. Text is copied as text nodes.
// - The look is copied from getComputedStyle into style properties, one by one.
//   Any value that would load something (url(...) other than data:) is left out.
// - Pictures are redrawn into a small canvas and kept as a data: URL, so the
//   copy never asks the network for anything. A picture the browser will not let
//   us read (another site's image) becomes a plain box.
// - Scripts, styles, frames, embeds and form fields are left out. A video becomes
//   its current frame when the browser lets us read it; otherwise video and frames
//   become boxes with a play mark. SVG is cloned, then stripped of scripts, links, animation,
//   foreign content and external references.
// - A copy is limited in elements, text and picture size.
const DXPreview = (() => {
  const MAX_ELEMENTS = 2500, MAX_TEXT = 4000, MAX_PIC = 480, MAX_PICS = 24;
  const TAGS = new Set(["div", "span", "p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "dl", "dt", "dd",
    "section", "article", "header", "footer", "main", "aside", "nav", "figure", "figcaption", "blockquote", "pre", "code",
    "b", "i", "u", "s", "em", "strong", "small", "sub", "sup", "mark", "kbd", "samp", "q", "cite", "abbr", "time",
    "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption", "colgroup", "col", "br", "hr", "label", "del", "ins"]);
  const DROP = new Set(["script", "style", "link", "meta", "noscript", "template", "slot", "title", "head", "base",
    "input", "textarea", "select", "option", "datalist", "audio", "source", "track", "map", "area", "param", "dialog"]);
  const BOX = new Set(["iframe", "frame", "frameset", "object", "embed", "video", "portal", "fencedframe"]);
  // Inherited properties are written only where they differ from the parent.
  const INHERITED = ["color", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing",
    "word-spacing", "text-align", "text-transform", "text-indent", "white-space", "word-break", "overflow-wrap",
    "list-style-type", "list-style-position", "visibility", "font-variant-numeric", "text-shadow", "fill", "stroke",
    "border-collapse", "border-spacing", "direction", "-webkit-text-fill-color"];
  // Other properties are written only where they differ from the initial value.
  const OWN = {
    "display": "inline", "position": "static", "top": "auto", "right": "auto", "bottom": "auto", "left": "auto",
    "z-index": "auto", "box-sizing": "content-box", "float": "none", "clear": "none",
    "width": "auto", "height": "auto", "min-width": "auto", "min-height": "auto", "max-width": "none", "max-height": "none",
    "margin-top": "0px", "margin-right": "0px", "margin-bottom": "0px", "margin-left": "0px",
    "padding-top": "0px", "padding-right": "0px", "padding-bottom": "0px", "padding-left": "0px",
    "border-top-width": "0px", "border-right-width": "0px", "border-bottom-width": "0px", "border-left-width": "0px",
    "border-top-style": "none", "border-right-style": "none", "border-bottom-style": "none", "border-left-style": "none",
    "border-top-color": "", "border-right-color": "", "border-bottom-color": "", "border-left-color": "",
    "border-top-left-radius": "0px", "border-top-right-radius": "0px", "border-bottom-right-radius": "0px", "border-bottom-left-radius": "0px",
    "background-color": "rgba(0, 0, 0, 0)", "background-image": "none", "background-size": "auto",
    "background-position": "0% 0%", "background-repeat": "repeat", "background-clip": "border-box",
    "opacity": "1", "transform": "none", "transform-origin": "", "box-shadow": "none", "filter": "none",
    "overflow-x": "visible", "overflow-y": "visible", "text-overflow": "clip", "vertical-align": "baseline",
    "text-decoration-line": "none", "text-decoration-color": "", "text-decoration-style": "solid",
    "flex-direction": "row", "flex-wrap": "nowrap", "justify-content": "normal", "align-items": "normal",
    "align-content": "normal", "align-self": "auto", "justify-items": "normal", "justify-self": "auto",
    "flex-grow": "0", "flex-shrink": "1", "flex-basis": "auto", "order": "0", "row-gap": "normal", "column-gap": "normal",
    "grid-template-columns": "none", "grid-template-rows": "none", "grid-template-areas": "none", "grid-auto-flow": "row",
    "grid-auto-columns": "auto", "grid-auto-rows": "auto",
    "grid-column-start": "auto", "grid-column-end": "auto", "grid-row-start": "auto", "grid-row-end": "auto",
    "object-fit": "fill", "object-position": "50% 50%", "aspect-ratio": "auto", "clip-path": "none",
    "outline-style": "none", "outline-width": "", "outline-color": "", "outline-offset": "0px",
    "mix-blend-mode": "normal", "-webkit-line-clamp": "none", "-webkit-box-orient": "horizontal",
    "-webkit-background-clip": "", "stroke-width": "1px", "text-anchor": "start", "stop-color": "rgb(0, 0, 0)",
  };
  const OWN_KEYS = Object.keys(OWN);

  // A value that would make the browser fetch something.
  // Computed styles quote the address: url("..."). Only data: and #id are kept; image-set() is dropped.
  const loads = v => /url\(\s*(?:"(?!data:|#)|'(?!data:|#)|(?!["']|data:|#))/i.test(v) || /image-set\(/i.test(v);
  const safeData = v => typeof v === "string" && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(v);

  function style(dst, cs, parentCs, extra) {
    const s = dst.style;
    for (const p of INHERITED) {
      const v = cs.getPropertyValue(p);
      if (v && (!parentCs || v !== parentCs.getPropertyValue(p)) && !loads(v)) s.setProperty(p, v);
    }
    for (const p of OWN_KEYS) {
      const v = cs.getPropertyValue(p);
      if (!v || v === OWN[p] || loads(v)) continue;
      if (/^border-.*-(color|style|width)$/.test(p) && !/radius/.test(p)) {
        const side = p.split("-")[1];
        if (cs.getPropertyValue("border-" + side + "-style") === "none") continue;
      }
      if (/^outline-(width|color)$/.test(p) && cs.getPropertyValue("outline-style") === "none") continue;
      s.setProperty(p, v);
    }
    if (extra) for (const [p, v] of extra) s.setProperty(p, v);
    s.setProperty("pointer-events", "none");
    s.setProperty("animation", "none");
    s.setProperty("transition", "none");
  }

  // A picture, redrawn small. Returns a data: URL or null.
  function picture(src, w, h, budget) {
    if (budget.pics >= MAX_PICS || !w || !h) return null;
    try {
      const k = Math.min(1, MAX_PIC / Math.max(w, h));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/webp", 0.72);   // throws for a picture we may not read
      if (!safeData(url)) return null;
      budget.pics++;
      return url;
    } catch (e) { return null; }
  }

  // An empty box in the element's place. A video or frame gets a play mark, so it reads
  // as "a video is here", not as a black hole in the slide.
  function box(cs, parentCs, mark) {
    const d = document.createElement("div");
    style(d, cs, parentCs, [["background-color", "#1c2028"], ["background-image", "none"]]);
    if (cs.display === "inline") d.style.setProperty("display", "inline-block");
    if (mark) {
      d.style.setProperty("display", "flex");
      d.style.setProperty("align-items", "center");
      d.style.setProperty("justify-content", "center");
      const m = document.createElement("span");
      m.textContent = "\u25B6";
      for (const [p, v] of [["color", "rgba(255,255,255,0.55)"], ["font", "400 48px sans-serif"], ["line-height", "1"]]) m.style.setProperty(p, v);
      d.append(m);
    }
    return d;
  }

  // SVG: clone, then strip everything that could act or load.
  const SVG_DROP = "script, style, foreignObject, a, animate, animateMotion, animateTransform, set, discard, iframe";
  function svg(src, parentCs) {
    const copy = src.cloneNode(true);
    const from = [src, ...src.querySelectorAll("*")], to = [copy, ...copy.querySelectorAll("*")];
    if (from.length > MAX_ELEMENTS) return null;
    for (let i = 0; i < to.length; i++) {
      const cs = getComputedStyle(from[i]);
      for (const p of ["fill", "stroke", "stroke-width", "opacity", "font-size", "font-family", "font-weight", "stop-color", "color"]) {
        const v = cs.getPropertyValue(p);
        if (v && !loads(v)) to[i].style.setProperty(p, v);
      }
    }
    for (const n of copy.querySelectorAll(SVG_DROP)) n.remove();
    for (const n of [copy, ...copy.querySelectorAll("*")]) {
      for (const a of [...n.attributes]) {
        const name = a.name.toLowerCase(), v = a.value;
        if (name.startsWith("on") || loads(v) || /javascript:/i.test(v)) { n.removeAttributeNode(a); continue; }
        if (/(^|:)href$/.test(name) && !v.startsWith("#") && !(n.localName === "image" && safeData(v))) n.removeAttributeNode(a);
      }
      // A picture or a reference that pointed outside has nothing left to show.
      if ((n.localName === "image" || n.localName === "use") && !n.getAttribute("href") && !n.getAttribute("xlink:href")) n.remove();
    }
    const cs = getComputedStyle(src), r = src.getBoundingClientRect();
    style(copy, cs, parentCs, [["width", r.width + "px"], ["height", r.height + "px"]]);
    return copy;
  }

  function pseudo(el, which, parentCs) {
    let cs;
    try { cs = getComputedStyle(el, which); } catch (e) { return null; }
    const c = cs && cs.content;
    if (!c || c === "none" || c === "normal") return null;
    const sp = document.createElement("span");
    const m = /^"((?:[^"\\]|\\.)*)"$/.exec(c);
    if (m) sp.textContent = m[1].replace(/\\(.)/g, "$1").slice(0, 200);
    style(sp, cs, parentCs);
    return sp;
  }

  function walk(src, dst, parentCs, skip, budget) {
    for (const n of src.childNodes) {
      if (budget.elements > MAX_ELEMENTS) return;
      if (n.nodeType === 3) {
        if (budget.text <= 0) continue;
        const t = n.data.slice(0, budget.text);
        budget.text -= t.length;
        if (t) dst.append(document.createTextNode(t));
        continue;
      }
      if (n.nodeType !== 1 || skip(n)) continue;
      const tag = n.localName;
      if (DROP.has(tag)) continue;
      let cs;
      try { cs = getComputedStyle(n); } catch (e) { continue; }
      if (cs.display === "none" || cs.opacity === "0") continue;
      const r = n.getBoundingClientRect();
      if (r.width && r.height && (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight)) continue;
      budget.elements++;
      if (tag === "svg") { const c = svg(n, parentCs); if (c) dst.append(c); continue; }
      if (n.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
      if (tag === "img" || tag === "canvas") {
        const url = tag === "img" ? (n.complete && n.naturalWidth ? picture(n, n.naturalWidth, n.naturalHeight, budget) : null)
                                  : picture(n, n.width, n.height, budget);
        if (!url) { dst.append(box(cs, parentCs)); continue; }
        const img = document.createElement("img");
        img.alt = ""; img.draggable = false;
        style(img, cs, parentCs, [["width", r.width + "px"], ["height", r.height + "px"]]);
        img.src = url;
        dst.append(img);
        continue;
      }
      if (tag === "video") {
        // The frame on screen now, if the video has one and the browser lets us read it.
        // A video from another site is tainted: drawing works but reading throws, so it stays a box.
        const url = n.readyState >= 2 && n.videoWidth ? picture(n, n.videoWidth, n.videoHeight, budget) : null;
        if (!url) { dst.append(box(cs, parentCs, true)); continue; }
        const img = document.createElement("img");
        img.alt = ""; img.draggable = false;
        style(img, cs, parentCs, [["width", r.width + "px"], ["height", r.height + "px"],
          ["object-fit", cs.objectFit === "fill" ? "contain" : cs.objectFit], ["background-color", "#000"]]);
        img.src = url;
        dst.append(img);
        continue;
      }
      if (BOX.has(tag)) { dst.append(box(cs, parentCs, /^(iframe|frame|object|embed)$/.test(tag))); continue; }
      const inline = /^inline/.test(cs.display);
      const out = document.createElement(TAGS.has(tag) ? tag : inline ? "span" : "div");
      style(out, cs, parentCs);
      const before = pseudo(n, "::before", cs);
      if (before) out.append(before);
      walk(n.shadowRoot || n, out, cs, skip, budget);
      const after = pseudo(n, "::after", cs);
      if (after) out.append(after);
      dst.append(out);
    }
  }

  // A copy of what the frame shows now, at its own size. `skip(el)` leaves out our own UI.
  function capture(doc, skip) {
    const body = doc.body;
    if (!body) return null;
    const html = getComputedStyle(doc.documentElement), bcs = getComputedStyle(body);
    const root = document.createElement("div");
    const w = innerWidth, h = innerHeight;
    style(root, bcs, null, [["position", "relative"], ["width", w + "px"], ["height", h + "px"], ["overflow", "hidden"],
      ["margin", "0px"], ["box-sizing", "border-box"]]);
    let bg = bcs.backgroundColor;
    if (!bg || bg === "rgba(0, 0, 0, 0)") bg = html.backgroundColor;
    root.style.setProperty("background-color", bg && bg !== "rgba(0, 0, 0, 0)" ? bg : "#ffffff");
    const budget = { elements: 0, text: MAX_TEXT * 10, pics: 0 };
    walk(body, root, bcs, skip, budget);
    return { node: root, w, h };
  }

  // A cheap fingerprint of what the frame shows: tags, text and picture sources,
  // hashed (FNV-1a). Equal fingerprints mean the copy can be reused.
  function signature(doc, skip) {
    let h1 = 0x811c9dc5, h2 = 0x01000193, count = 0;
    const add = s => {
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
        h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
      }
    };
    const visit = n => {
      for (const c of n.childNodes) {
        if (++count > 20000) return;
        if (c.nodeType === 3) { add(c.data); continue; }
        if (c.nodeType !== 1 || skip(c)) continue;
        add("<" + c.localName + (c.getAttribute("class") || "") + (c.getAttribute("style") || "") + (c.currentSrc || c.getAttribute("src") || "") + ">");
        visit(c.shadowRoot || c);
      }
    };
    if (doc.body) visit(doc.body);
    add("|" + innerWidth + "x" + innerHeight);
    return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
  }

  return { capture, signature, loads, safeData };
})();
