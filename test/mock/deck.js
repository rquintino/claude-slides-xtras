// A synthetic slide deck for tests and demo recordings.
// It reports its slides with the same postMessage shape the extension reads on
// real decks, and moves on PageDown/PageUp/Home/End/arrows/space like a deck does.
// All content is made up.
(() => {
  const params = new URLSearchParams(location.search);
  const S = [
    { t: "Growing Herbs Indoors", sub: "A beginner workshop · demo deck", kind: "cover" },
    { t: "What we will cover", b: ["Light, water and soil", "Twelve herbs that like a windowsill", "Harvesting without killing the plant", "Questions"] },
    { t: "Part 1: Light", kind: "section" },
    { t: "How much light herbs need", b: ["Most herbs want 6 hours of bright light", "A south window is the easy option", "Rotate pots once a week"], img: "sun-hours" },
    { t: "Reading a window", b: ["North: low light, leafy herbs only", "East: soft morning sun", "West: hot afternoons", "South: the most light"] },
    { t: "Grow lights in one slide", b: ["Full-spectrum LED strips", "15 to 30 cm above the leaves", "A timer does the remembering"], img: "lamp" },
    { t: "Signs of too little light", b: ["Long thin stems", "Pale small leaves", "Plants leaning hard toward the glass"] },
    { t: "Part 2: Water and soil", kind: "section" },
    { t: "Watering basil", b: ["Keep the soil just moist", "Water at the base, not the leaves", "Never leave the pot standing in water"], img: "basil" },
    { t: "The finger test", b: ["Push a finger 2 cm into the soil", "Dry: water now", "Damp: check again tomorrow"] },
    { t: "Pots and drainage", b: ["Every pot needs a hole", "Terracotta dries faster than plastic", "A saucer catches the rest"], img: "pots" },
    { t: "Soil mix", b: ["Potting mix, not garden soil", "Add perlite for rosemary and thyme", "Refresh the top layer each spring"] },
    { t: "Feeding", b: ["Half-strength liquid feed", "Every two weeks in summer", "Stop in winter"] },
    { t: "Watering schedule at a glance", kind: "chart", img: "water-chart" },
    { t: "Part 3: Twelve windowsill herbs", kind: "section" },
    { t: "Basil", b: ["Loves warmth and light", "Pinch the tips to keep it bushy", "Remove flower buds early"], img: "basil" },
    { t: "Parsley", b: ["Slow to start from seed", "Happy in an east window", "Cut outer stems first"] },
    { t: "Mint", b: ["Grows fast and spreads", "Give it its own pot", "Likes more water than most"], img: "mint" },
    { t: "Chives", b: ["Very forgiving", "Cut to 3 cm and it regrows", "The flowers are edible too"] },
    { t: "Thyme", b: ["Likes dry soil", "Needs the brightest spot", "Trim after it flowers"] },
    { t: "Rosemary", b: ["Water less in winter", "Good airflow prevents mildew", "A gritty soil mix helps"], img: "rosemary" },
    { t: "Coriander", b: ["Bolts in heat", "Sow a few seeds every three weeks", "Harvest young"] },
    { t: "Oregano", b: ["Strong flavour when grown dry", "Cut back by a third in spring"] },
    { t: "Sage", b: ["Soft grey leaves", "Do not overwater", "Replace woody plants every few years"] },
    { t: "Dill", b: ["Tall: give it a deep pot", "Stake it if it flops"] },
    { t: "Lemon balm", b: ["Related to mint", "Cut often to keep leaves tender"] },
    { t: "Tarragon", b: ["Use French tarragon for cooking", "Needs a rest period in winter"] },
    { t: "A timelapse of the windowsill", kind: "video", b: ["Four weeks in four seconds"] },
    { t: "Part 4: Harvest", kind: "section" },
    { t: "Harvest without killing the plant", b: ["Never take more than a third", "Cut just above a pair of leaves", "Harvest in the morning"], img: "scissors" },
    { t: "Drying and freezing", b: ["Air-dry woody herbs in bunches", "Freeze soft herbs in oil", "Label every jar"] },
    { t: "Common pests", b: ["Aphids: rinse with water", "Fungus gnats: let the soil dry", "Spider mites: raise the humidity"], kind: "code",
      code: ["# weekly check", "for pot in windowsill:", "    look_under(pot.leaves)", "    if aphids(pot):", "        rinse(pot)", "    if gnats(pot.soil):", "        skip_watering(days=3)", "    if mites(pot):", "        mist(pot)", "    log(pot.name, pot.height)", "", "# monthly", "for pot in windowsill:", "    turn(pot, degrees=90)", "    top_up_soil(pot)", "    feed(pot, strength=0.5)", "", "# twice a year", "repot(fastest_growers)", "clean(saucers)", "replace(old_woody_plants)"] },
    { t: "Troubleshooting yellow leaves", b: ["Too much water is the usual cause", "Check the drainage hole", "Old lower leaves yellow naturally"] },
    { t: "A seasonal plan", kind: "chart", img: "season-chart" },
    { t: "Your first week", b: ["Pick three herbs", "Find the brightest window", "Set a watering reminder"] },
    { t: "Your first month", b: ["First small harvest", "Pinch basil tips", "Turn the pots weekly"] },
    { t: "Shopping list", b: ["Three pots with holes", "Potting mix and perlite", "Seeds or young plants", "A small watering can"] },
    { t: "Further reading", b: ["Your local library's gardening shelf", "Seed packet instructions", "A neighbour with a green windowsill"] },
    { t: "Questions?", sub: "Thank you", kind: "cover" },
    { t: "Appendix: light hours by month", kind: "chart", img: "sun-hours" },
    { t: "Appendix: herb pairings", b: ["Basil with tomato", "Mint with peas", "Rosemary with potatoes", "Dill with fish"] },
  ];
  const slides = S.map((s, i) => ({ ...s, id: "s" + String(i + 1).padStart(2, "0") + "-" + s.t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) }));
  const count = slides.length;
  let n = Math.min(count, Math.max(1, Number(params.get("start")) || 1));
  let mode = params.get("mode") === "edit" ? "edit" : "present";
  const ignoreKeys = params.get("deaf") === "1";      // for tests: a deck that ignores scripted keys

  const stage = document.getElementById("stage");
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function render() {
    const s = slides[n - 1];
    stage.textContent = "";
    const slide = el("section", "slide " + (s.kind || "plain"));
    slide.dataset.id = s.id;
    if (s.kind === "cover" || s.kind === "section") {
      slide.append(el("h1", null, s.t));
      if (s.sub) slide.append(el("p", "sub", s.sub));
    } else {
      slide.append(el("h2", null, s.t));
      const body = el("div", "body");
      if (s.b) { const ul = el("ul"); s.b.forEach(x => ul.append(el("li", null, x))); body.append(ul); }
      if (s.kind === "code") {
        const pre = el("pre", "code"); pre.textContent = s.code.join("\n"); body.append(pre);
      }
      if (s.kind === "video") {
        const v = el("video"); v.src = "/media/clip.webm"; v.controls = true; v.loop = true; v.muted = true; v.width = 640; v.height = 360;
        body.append(v);
      }
      if (s.img) {
        const fig = el("figure");
        const img = el("img"); img.src = "/media/" + s.img + ".svg"; img.alt = "";
        fig.append(img);
        body.append(fig);
        if (s.kind !== "chart" && s.img !== "lamp" && s.img !== "scissors") {   // a second picture on some slides
          const img2 = el("img", "small"); img2.src = "/media/" + (s.img === "pots" ? "basil" : "pots") + ".svg"; img2.alt = "";
          fig.append(img2);
        }
      }
      slide.append(body);
    }
    slide.append(el("div", "num", n + " / " + count));
    stage.append(slide);
  }
  function report() {
    const s = slides[n - 1];
    const msg = { __frame_cap: true, cap: "room", method: "presence", args: [{ context: { mode, slideId: s.id, slideTitle: s.t, slideIndex: n, slideCount: count } }] };
    window.parent.postMessage(msg, "*");
    if (window.top !== window.parent) window.top.postMessage(msg, "*");
  }
  function go(t) {
    t = Math.max(1, Math.min(count, t));
    if (t === n) return;
    n = t; render(); report();
  }
  document.addEventListener("keydown", e => {
    if (ignoreKeys && !e.isTrusted) return;
    const k = e.key;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === "PageDown" || k === "ArrowRight" || k === "ArrowDown" || k === " ") { e.preventDefault(); go(n + 1); }
    else if (k === "PageUp" || k === "ArrowLeft" || k === "ArrowUp") { e.preventDefault(); go(n - 1); }
    else if (k === "Home") go(1);
    else if (k === "End") go(count);
    else if (k === "m") { mode = mode === "present" ? "edit" : "present"; document.body.classList.toggle("edit", mode === "edit"); report(); }
  });
  // For tests: a deck with its own wheel handler (one notch, one slide).
  if (params.get("wheel") === "1") {
    let quiet = 0;
    window.addEventListener("wheel", e => {
      if (Date.now() < quiet) return;
      quiet = Date.now() + 300;
      go(n + (e.deltaY > 0 ? 1 : -1));
    });
  }
  window.deckApi = { go, get n() { return n; }, count, slides, get mode() { return mode; } };
  document.body.classList.toggle("edit", mode === "edit");
  render();
  report();
  setInterval(report, 1000);
})();
