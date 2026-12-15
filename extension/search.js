// Slide search. Pure functions, also loaded by the Node tests.
const SlideSearch = (() => {
  // Lowercase, accents off ("Café" -> "cafe"): \p{M} drops every combining mark after NFD.
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  // Letters and digits of any script count as word characters ("Überblick", "Обзор", "概要").
  const clean = s => s.replace(/[^\p{L}\p{N}% ]+/gu, " ");
  const idWords = id => norm(id).replace(/^s\d+-/, "").replace(/-/g, " ");

  // slides: [{ n, id?, title? }]
  function buildIndex(slides) {
    return slides.map(s => {
      const text = clean(idWords(s.id) + " " + norm(s.title)).replace(/\s+/g, " ").trim();
      return { n: s.n, id: s.id || null, title: s.title || null, text, words: text ? text.split(" ") : [] };
    });
  }

  // Words of a query, cleaned the same way as the slide text ("hands-on" -> "hands", "on").
  const termsOf = query => clean(norm(query)).trim().split(/\s+/).filter(Boolean);

  // Every word of the query must match the slide (AND).
  // No query: every slide, in order. A query: the best `limit` matches.
  function search(index, query, limit = 60) {
    const terms = termsOf(query);
    if (!terms.length) return index.map(s => ({ ...s, score: 0 }));
    const onlyNumber = terms.length === 1 && /^\d+$/.test(terms[0]);
    const score = s => {
      let total = 0;
      for (const t of terms) {
        let pts = 0;
        if (/^\d+$/.test(t)) {
          if (onlyNumber && s.n === Number(t)) pts = 100;        // "28" -> slide 28
          else if (s.words.includes(t)) pts = 2;                  // "lab 1" -> "lab 1 agents"
        } else if (s.words.includes(t)) pts = 4;                  // whole word
        else if (s.words.some(w => w.startsWith(t))) pts = 3;     // word start
        else if (s.text.includes(t)) pts = 1;                     // anywhere
        if (!pts) return 0;                                       // one word missing: not a match
        total += pts;
      }
      // Query words side by side and in order ("code mode") weigh more than the same words apart.
      for (let i = 0; i + 1 < terms.length; i++) {
        for (let k = 0; k + 1 < s.words.length; k++) {
          if (s.words[k].startsWith(terms[i]) && s.words[k + 1].startsWith(terms[i + 1])) { total += 6; break; }
        }
      }
      if (terms.length > 1 && (" " + s.text + " ").includes(" " + terms.join(" ") + " ")) total += 4;   // the exact phrase
      return total;
    };
    return index
      .map(s => ({ ...s, score: score(s) }))
      .filter(s => s.score > 0)
      .sort((a, b) => b.score - a.score || a.n - b.n)
      .slice(0, limit);
  }

  // Fewest key presses to reach slide t. c = current slide (may be null).
  // Home/End work in edit and presenter mode; digit keys no longer jump in presenter mode.
  function planKeys(c, t, count, forwardOnly) {
    const rep = (k, n) => Array(Math.max(0, n)).fill(k);
    const plans = [["Home", ...rep("PageDown", t - 1)]];
    if (c && t >= c) plans.push(rep("PageDown", t - c));
    if (!forwardOnly) {
      if (c && t < c) plans.push(rep("PageUp", c - t));
      if (count && t <= count) plans.push(["End", ...rep("PageUp", count - t)]);
    }
    return plans.sort((a, b) => a.length - b.length)[0];
  }

  // Pace against a time plan. Every slide gets an equal slot of the session:
  // slide n owns [(n-1)/count, n/count). While the clock is inside that slot you
  // are on time; before it you are ahead, after it you are behind.
  // Returns ms: ahead > 0, behind < 0, 0 = on time. timeFrac = share of the session gone.
  function pace(n, count, startAt, endAt, now) {
    const dur = endAt - startAt;
    const timeFrac = (now - startAt) / dur;
    const slotStart = (n - 1) / count, slotEnd = n / count;
    let ahead = 0;
    if (timeFrac < slotStart) ahead = (slotStart - timeFrac) * dur;
    else if (timeFrac > slotEnd) ahead = -(timeFrac - slotEnd) * dur;
    return { ahead, timeFrac, remaining: endAt - now };
  }

  // "16:30" -> today's timestamp at that time; after `after` (rolls to the next day if needed).
  function timeOfDay(hhmm, base, after) {
    const hm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm));
    if (!hm) return null;
    const h = Number(hm[1]), m = Number(hm[2]);
    const d = new Date(base); d.setHours(h, m, 0, 0);
    // The next day by the calendar, not +24 h, so a daylight saving change keeps the clock time.
    if (after != null && d.getTime() <= after) { d.setDate(d.getDate() + 1); d.setHours(h, m, 0, 0); }
    return d.getTime();
  }

  // Position among the slides that are shown (rush mode leaves out skipped ones):
  // [place of slide n, how many are shown]. A skipped slide counts as the last shown one before it.
  function shownPosition(n, count, isSkip) {
    let k = 0, c = 0;
    for (let i = 1; i <= count; i++) if (!isSkip(i)) { c++; if (i <= n) k++; }
    return [Math.max(1, k), Math.max(1, c)];
  }

  return { buildIndex, search, planKeys, norm, clean, termsOf, pace, timeOfDay, shownPosition };
})();
