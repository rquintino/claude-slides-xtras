# Security

## Reporting a problem

Please report security problems privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue.

Say what you found, how to reproduce it, and which version you used. You should get a first answer within a week. Fixes are released as a new version, with credit in the changelog if you want it.

Supported version: the latest release only.

## What the extension can reach

- **Permission:** `storage` only.
- **Sites:** content scripts run on `https://claude.ai/*` and `https://*.frame.claudeusercontent.com/*`, in all frames of those origins, including `about:srcdoc` and `blob:` frames they create. The key handler in `parent.js` acts only in the top frame.
- **No network.** No `fetch`, XHR, WebSocket or beacons. No remote code, no `eval`, no `new Function`, no `innerHTML`.
- **No** `web_accessible_resources`, `externally_connectable`, toolbar action or `debugger`.
- **Extension pages** (the options page) run under a strict content security policy: `default-src 'none'; script-src 'self'; ...`.
- **No runtime dependencies** and no build step. The shipped files are the files in `extension/`.

## Threat model

Who might attack, and what they could want:

1. **A hostile deck.** Anyone can publish an artifact. Its code runs in the same frame as the extension's content scripts. It can post fake slide reports, send fake keys, clicks and wheel events, create nested frames and try to read the extension's UI. Goal: drive the extension, read data of other decks, fill storage, or trick the user.
2. **Another frame on the page.** Any other frame can post messages to the deck's frame.
3. **The claude.ai page.** The extension's top-frame script trusts nothing from the page except the position of the artifact frame.
4. **Someone with access to the browser profile.** They can read what is stored. The extension stores titles only (no pictures; slide previews stay in the tab's memory), expires them and lets the user delete them. With "Keep slide titles in memory only" no title is written to disk and slide ids are saved as salted hashes. The salt is stored next to them, so this hides titles from casual reading; it does not stop someone from testing a title they already know.

Out of scope: a compromised browser or operating system, and the contents of decks themselves.

## What was hardened

These items come from a review of the earlier private version (R1 to R7). Each is fixed in 0.9.0.

| | Problem in the earlier version | What 0.9.0 does |
|---|---|---|
| R1 | Used the `debugger` permission for trusted keys and screenshots. | Removed. Slides move with scripted keys only. If the deck ignores them, Xtras for Claude Slides says so. Screenshot previews were dropped; previews are now copies built from the page (see below). |
| R2 | Open shadow roots and no `isTrusted` checks on buttons: a page could drive the UI. | Closed shadow roots. Every key, pointer, click and wheel handler ignores events where `isTrusted` is false. The deck's slug comes from the frame's own origin, never from the message. |
| R3 | Unrelated code and broad match patterns in the same package. | That code is gone. Two match patterns only. |
| R4 | Data kept forever with `unlimitedStorage`. | No `unlimitedStorage`. 90-day expiry, at most 100 decks, size limits per field, byte budgets, a daily clean-up, "Forget this deck" and "Clear all data". |
| R5 | Any page could make the extension take keys and the wheel. | Nothing happens on a deck until the user switches it on with a real Ctrl+E (or opens search with the keyboard command). |
| R6 | CSV cells could carry spreadsheet formulas. | Cells starting with `=`, `+`, `-`, `@`, tab or carriage return get a leading `'`. |
| R7 | Name could read as an official product; fragile dependency not stated. | Neutral name, an "unofficial" notice in the README, store text and options page. The README states the dependency on an undocumented message. |

Messages from the deck (`presence.js`, `validate.js`) are checked for:

- origin: it must match `https://<slug>.frame.claudeusercontent.com` exactly;
- shape: only known fields, of the right type;
- size: ids up to 128 characters, titles cut to 160, at most 500 slides;
- rate: at most 20 accepted reports per second per frame.

Text is stripped of control and bidi characters and is only shown with `textContent`. Runtime messages are accepted only from the extension itself and only in two exact shapes.

## Independent review of 0.9.0

Before release, a separate reviewer read `extension/` and the release zip. They confirmed R1 to R7 as fixed and found the issues below. All of them were fixed in 0.9.0.

| | Finding | Fix |
|---|---|---|
| M1 | The keyboard command could open search, and so switch Xtras for Claude Slides on, in a frame that never got the focus, such as a hostile artifact next to the real deck. | The fallback for a frame without focus now only works on a deck that is already switched on and reports a slide. It never switches a frame on. |
| M2 | A switched-on hostile deck could grow its slide index to 1–2 MB and, with two or three such decks, fill the 10 MB storage quota. | Lower limits (500 slides, 160-character titles, 300 KB of runs). One deck's index stops at 160 KB. No deck index grows once local storage holds 5 MB. The options page redraws at most every 300 ms. |
| L1 | The current slide of a deck that was not switched on could reach local (disk) storage when session storage was not ready. | The current slide is written to session storage only, never to local. |
| L2 | The Esc key lock reacted to any deck in any tab. | It now locks only for the deck in this tab, only while the tab has the focus, and only for a request less than 3 s old. |
| L3 | "Open search" written by one tab could open search on the same deck in another tab. | A request read from storage opens search only in a frame that actually has the focus. |
| L4 | `match_origin_as_fallback` gave no benefit: the main script exits in such frames. It only added more message listeners. | Removed in 0.9.0, then restored: see the note below. |

Note on L4. The finding assumed the deck never runs in an `about:srcdoc` or `blob:` frame. That cannot be checked here. The original extension, which works on real decks, ran in such frames and read the deck from `self.origin`. Both are back. In such a frame `self.origin` is the origin of the artifact frame that made it, set by the browser, so the slug check is unchanged.

A related bug was fixed at the same time. The current slide travels through session storage, which the service worker opens to content scripts. A worker that had just woken up could answer a frame before it had opened session storage. The frame then found it closed and never published the slide, so nothing showed. The worker now replies only once session storage is open, and a frame asks again a few times before it gives up.

Accepted risks, stated plainly:

- Content scripts can read the extension's storage. That includes the copies running in other decks' frames. Each copy reads only its own deck's keys. Isolation between decks rests on Chrome keeping frames of different origins apart.
- A hostile deck can draw over or hide the extension's UI inside its own frame. The harm is limited to that deck's own data. Deleting needs two clicks.
- The extension relies on an undocumented message format. A change on the claude.ai side can break it. Such a change cannot give a page more control.

## Review rounds before release

Automated reviews were run on the whole `extension/` tree, then the tests, again after each set of fixes.

| Round | Review | Findings | Result |
|---|---|---|---|
| 1 | Code review | 24 (16 important, 1 of them security; 8 minor) | All fixed except one minor: a deck with more than 500 slides gets no reports. That limit is listed in the README. |
| 1 | Security review | 1 medium: a page could post a made-up slide message with a forged origin. | Fixed: messages with `isTrusted` false are ignored. A hostile test covers it. |
| 2 | Code review | 15 (8 important, 7 minor), none security | All fixed. New tests cover the wheel and saving on reload. |
| 3 | Code review (highest level requested) | 11 (4 important, 7 minor), none security | All fixed. New tests cover Ctrl+E from the chat page and a run left open. A new test also found that runs were saved only when the tab was hidden; fixed. |
| 3 | Security review | 0. Checked: message checks, storage keys per deck, DOM sinks, runtime messages, workflows. | Nothing to fix. |
| 4 | Code review, substitute for the multi-reviewer mode: 5 reviewers in parallel, each blind to the others, every finding checked by hand | Code: 3 important (store description over 132 characters; a wrapper frame could skip a slide and take the focus from the deck; R kept a plan whose end had passed), 13 minor, none security. Tests: 6 weak or missing checks, 3 minor. | Code: all fixed except one minor, a full storage quota makes saves fail without a message. Tests: hostile and search tests tightened. Not automated, so in the manual test plan: two tabs, Esc lock in fullscreen, the keyboard command, a held Ctrl+E, a click on an open image. One finding was wrong: the short version steps through an optional slide behind the curtain by design. |
| 4 | Security review | 0. Checked: message checks, storage keys per deck, DOM sinks, runtime messages, CSV export, options page, workflows, scripts. | Nothing to fix. |

Notes, stated plainly:

- Rounds 1 to 3 ran as a single reviewer, including round 3, where the highest level was requested. The multi-reviewer mode needs a tool that was not available inside the review. Round 4 is the closest substitute, not that mode.
- Some fixes cannot be tested here: the Mac shortcut, input methods, and two tabs tracking one deck. They are in the manual test plan.

## Tests

`test/e2e/hostile.test.mjs` loads the extension in Chromium next to a hostile mock deck. It checks five things:

- A deck that is not switched on cannot switch itself on or save anything.
- A switched-on deck cannot open search or the gallery, or change settings, with scripted events.
- What is typed in the search box never reaches the page.
- Forged, oversized and flooding slide reports are rejected or capped.
- A hostile deck cannot reach another deck's data.

Removing the `isTrusted` checks makes these tests fail (checked with `DX_KEEP_BUILD`).

These tests use a local mock of the deck. They were not run against claude.ai.

## Slide previews

Previews in search are built by `extension/preview.js` inside the deck frame, from the deck's own DOM, which a hostile deck controls. The copy is made so that it cannot run or load anything:

- Elements are created fresh with `createElement` from an allowlist of layout tags. No attribute is copied; only computed styles are set, one property at a time.
- A style value with `url(...)` is dropped unless it is a `data:` address or a reference inside the copy (`#id`). `image-set()` is always dropped. `test/unit/preview.test.mjs` covers this check.
- Pictures and canvases are drawn into a small canvas and turned into a `data:image/webp` address. A picture the browser marks as cross-origin (tainted) becomes an empty box. A video is handled the same way: its current frame is drawn and read back, and a tainted video becomes a box with a play mark. No video element is ever copied.
- SVG is cloned, then `script`, `style`, `foreignObject`, `a`, animation elements and `iframe` are removed, along with every `on*` attribute, every attribute that loads something, and any `href` that is not `#id` or a `data:` picture.
- At most 2,500 elements and 24 pictures per slide, and at most 400 previews per deck frame.
- The copy is shown in the closed shadow root of the search box, under `contain: strict`, and is never saved.

`test/e2e/hostile.test.mjs` fills a slide with scripts, frames, handlers, forms, links and outside addresses and checks that none of them reach the copy.
