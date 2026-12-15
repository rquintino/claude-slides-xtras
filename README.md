# Xtras for Claude Slides

Presenter tools for slide decks in Claude artifacts. Find any slide in a second, see if you are on time, skip what you do not need, and learn how long each part really took.

> **Beta.** Version 0.9.0 is the first public test release. Expect rough edges, and please [report problems](../../issues).
>
> Unofficial. Not made by or affiliated with Anthropic. Works with slide decks in Claude artifacts.

<!-- Demo video goes on the next line. Make it with `npm run demo` (see CONTRIBUTING.md for the soundtrack options), drag dist/demo/demo.mp4 into the GitHub editor for this file, and paste the link it gives here. The video is not committed. -->


https://github.com/user-attachments/assets/94a9c42e-3bd8-4e22-b7c9-1319048866ac



Xtras for Claude Slides is a Chrome extension. It runs only on `claude.ai` and on the frames that show artifacts. It has one permission (`storage`), makes no network requests and keeps everything in your browser.

**Contents:** [Install](#install-in-60-seconds) · [Problems it solves](#problems-it-solves) · [Keyboard](#keyboard) · [Security and privacy](#security-and-privacy) · [Limits](#limits) · [Development](#development)

## Install in 60 seconds

**From the Chrome Web Store:** _link coming soon (unlisted item)._

**Load unpacked (for testing or if you prefer to read the code first):**

1. Download this repository (Code → Download ZIP) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `extension` folder.
4. Open a slide deck in a Claude artifact, go to presenter mode and press **Ctrl+E** (**Cmd+E** on a Mac).

Ctrl+E switches the extension on for that deck. Until you do that, it does nothing on the deck and saves nothing to disk.

## Problems it solves

### "Someone asks about a slide 40 back"

Press **Ctrl+E** or **/**, type a word from the title, press **Enter**. The extension moves the deck to that slide behind a dark curtain, so the room does not watch 40 slides flash past. Type a number and press Enter to go to that slide number.

![Search for "water", pick a result, the curtain shows "8 Part 2: Water and soil" while the deck moves](docs/media/search.png)

- Search needs every word you type, matches the start of words and ignores accents.
- Next to the results, a grid shows a small preview of each slide you have shown or indexed. Click a preview to go there. See [Slide previews](#slide-previews) for how they are made.
- Slides are indexed as you present. **Index all slides** in the search box walks the whole deck once, so search knows every slide.
- The deck is moved with the same keys you would press (PageDown, PageUp, Home, End). See [Limits](#limits) for decks that ignore them.

### "Am I on time?"

In presenter mode a small, dim clock sits in the bottom-right corner: the time of day and how long you have been presenting. Press **R** to restart the count.

Click the clock to set a session time (start and end). The clock then shows the minutes left and whether you are ahead or behind. A thin bar along the bottom shows how far through the deck you are, with a tick for where you should be by now. Each slide gets an equal share of the time.

![The clock in the corner changes from "09:08 0:01" to "09:08 24 min left 6 min ahead"](docs/media/clock.png)

### "My slot got cut to 20 minutes"

Before the talk, go through the deck and press **S** on each slide you can drop. It is marked optional. During the talk, press **Q** to switch on the short version. Your usual next and previous keys and the mouse wheel now skip the optional slides, behind the same curtain. Press **Q** again to go back to the full deck. To show an optional slide anyway, hold **Shift** with the arrow key (the key goes to the deck unchanged), or pick the slide in search.

![Pressing S marks slide 3 optional, then Q turns on the short version and the deck skips slide 3](docs/media/short.png)

The clock shows **SHORT −n** while the short version is on, where n is the number of slides it skips.

### "How long did each part really take?"

Press **T** in presenter mode to start tracking time per slide, and **T** again to stop. Each stop saves a run. Time counts only while the deck is in presenter mode and the tab is in front. Slides shown for less than a second are not counted. A run shorter than 10 seconds is not saved.

Open the search box and click **Runs** to see a table: one row per slide, one column per run, and the average. **Copy CSV** copies it for a spreadsheet. **Delete newest run** removes the last one. Up to 30 runs are kept per deck.

![Runs table with two runs side by side and an average column](docs/media/runs.png)

### "The picture is too small for the back row"

In presenter mode, rest the pointer on the top-right corner of an image. A magnifier appears; keep the pointer there for under a second and the image opens large. If the slide has more images, the arrow keys, the wheel or the arrows on screen move between them. **Esc** closes it.

![Pointer rests on the image corner, the image opens large, the arrow key moves to the second image](docs/media/gallery.png)

### "I am walking around with a mouse"

In presenter mode, one turn of the mouse wheel moves one slide, however hard you flick it. A part of the slide that scrolls itself, such as a long code block, keeps the wheel until it reaches its end.

![Two wheel turns move the deck from slide 4 to slide 6](docs/media/wheel.png)

## Keyboard

Keys marked *presenter mode* work only after Ctrl+E has switched the extension on for the deck, while the deck is in presenter mode and you are not typing in a field.

| Key | What it does |
|---|---|
| **Ctrl+E** / **Cmd+E** | Open or close slide search. The first time, it also switches the extension on for this deck. |
| **Ctrl+Shift+E** / **Cmd+Shift+E** | Same, from anywhere in the tab. You can change it at `chrome://extensions/shortcuts`. |
| **/** | Open slide search (presenter mode). |
| type, then **Enter** | Go to the selected result. A number goes to that slide number. |
| **↑** **↓** | Move through results. |
| **Tab** | Move between the buttons of the search box. |
| **Esc** | Close the search box, the session time box or the image. |
| **R** | Restart the presenting time (presenter mode). |
| **S** | Mark this slide optional, or not (presenter mode). |
| **Q** | Short version on or off (presenter mode). |
| **Shift** + arrow | Pass the arrow to the deck as is, so an optional slide is not skipped. |
| **T** | Start or stop tracking time per slide (presenter mode). |

## Your data

The options page (`chrome://extensions` → Xtras for Claude Slides → **Details** → **Extension options**) lists the decks the extension keeps data for. It has **Forget** for each deck and **Clear all data**. Both ask you to click twice. The search box also has **Forget this deck**.

The same page has two privacy controls:

- **Keep slide titles in memory only.** Off by default. When on, the slide index is kept in Chrome's memory and is gone when Chrome closes; index again after a restart. Optional marks and runs are still saved, but with salted hashes of the slide ids and no titles. The runs table shows titles while the index is in memory. Turning it on removes the titles already saved; turning it off saves the index again.
- **Memory.** Shows what the extension holds in memory now, with **Clear memory** to empty it.

![Options page listing one deck, with Forget and Clear all data buttons](docs/media/options.png)

A deck you have not used for 90 days is forgotten automatically. At most 100 decks are kept; the ones used longest ago go first.

## Security and privacy

What the extension can and cannot do, checked in the code and in the tests in this repository:

- **One permission: `storage`.** No access to tabs, history, downloads or other sites. It does not use the `debugger` permission, so Chrome never shows the "is debugging this browser" bar.
- **Two sites only:** `https://claude.ai/*` and `https://*.frame.claudeusercontent.com/*`.
- **No network.** No `fetch`, no analytics, no remote code, no `eval`. The extension pages have a strict content security policy.
- **Data stays in your browser.** Slide titles and ids, optional marks, session times and runs are saved in Chrome's extension storage on your computer. The current slide is kept in memory only. Nothing is synced or sent.
- **It tells you when it starts saving.** The first Ctrl+E on a deck shows a notice that says what is saved and how to forget it.
- **Titles can stay off the disk.** With "Keep slide titles in memory only", no slide title is written to disk. The hashes keep titles from being readable in storage. They do not stop someone with access to your Chrome profile from testing a title they already know.
- **Off until you switch it on.** Before Ctrl+E on a deck, the extension writes nothing about it to disk (the current slide is held in memory only) and does not touch keys, the wheel or the pointer.
- **Storage is capped.** One deck's slide index stops growing at 160 KB, and no deck's slide index grows once the extension holds 5 MB. A hostile deck cannot fill the browser's quota.
- **The page cannot drive it.** Every key, pointer, click and wheel handler ignores events made by scripts. The buttons and boxes live in closed shadow roots that the page cannot read or reach. Messages from the deck are checked for origin, shape and size, and rate-limited.
- **Text is shown as text.** Slide titles are never inserted as HTML.
- **CSV is safe to open.** Cells that a spreadsheet could run as a formula (starting with `=`, `+`, `-`, `@`, tab or carriage return) get a leading apostrophe.

Tests in [`test/e2e/hostile.test.mjs`](test/e2e/hostile.test.mjs) load the extension next to a hostile page that sends fake keys and clicks, forged and oversized messages, and floods of reports, and check that none of it changes the extension's state. See [SECURITY.md](SECURITY.md) for the threat model and how to report a problem, and [PRIVACY.md](PRIVACY.md) for the privacy policy.

## Limits

Be aware of these before you rely on it in front of a room:

- **It depends on an undocumented message.** Decks in Claude artifacts post a small message with the current slide. The extension reads it. The format is not documented and can change at any time. If it changes, the search box, clock and tracking stop working until the extension is updated.
- **It moves the deck with scripted keys.** Some decks ignore keys that a script sends. When that happens, the extension tells you ("The deck did not respond to scripted keys") and you use the deck's own keys. Search, the clock and the image gallery still work; jumping, the short version and the wheel do not.
- **It runs inside the artifact's frames.** It has no control over the deck's own code, and a deck that redraws itself in unusual ways can confuse the image gallery or the index. If the deck changes after indexing, the extension says so; index again.
- **Tested on a local copy only.** The automated tests run against a mock deck that behaves like the real one. The real site was not part of these tests. Please report what does not work.
- **Tracking stays in one tab.** A run belongs to the tab that started it. Another tab with the same deck does not add to it. Pressing T in that other tab ends the first run, keeps it in the runs list and starts a new one. After a browser restart, an open run is not resumed; the next T, or opening the deck 3 hours later, keeps it, ended where it stopped.
- **Reports stop at 500 slides.** A deck with more than 500 slides gets no per-slide report from the deck, so search and tracking do not work on it.
- **Mac and input methods are not in the automated tests.** The tests run on Linux. On a Mac the shortcut is Cmd+E. Keys typed while an input method (for example for Japanese) is composing are ignored.
- **Previews are copies, not screenshots.** Some videos, embedded frames, 3D and some pictures show as boxes. See [Slide previews](#slide-previews).
- **Chrome 120 or later.** Other Chromium browsers may work; they are not tested.

### Slide previews

The previews in search are not screenshots. A screenshot would need the `debugger` permission or access to all sites. Instead, when a slide has been on screen for about a second (or while **Index all slides** walks the deck), the extension builds a small copy of it from the page:

- Only plain layout elements and their text are copied, with the styles that change how they look. Scripts, frames, links, forms, event handlers and attributes are left out.
- Pictures are redrawn into a small image held in memory (`data:` address). The copy never loads anything from the network.
- The copies live only in the memory of that tab. They are never written to storage and are gone when you reload or close the tab. Index all slides again to get them back.
- A slide that has not changed since its last copy is not copied again.

Limits of the previews:

- A video shows the frame on screen when the copy was made, if the browser lets a page read it. A video from another site, or one that has not loaded a frame yet, shows as a box with a play mark. So does an embedded frame, such as a YouTube player.
- 3D drawings and pictures from another site that the browser will not let a page read show as empty boxes.
- Fonts, animations and effects may not match the slide exactly.
- Previews were tested on the mock deck only, not on real decks in Claude artifacts.

## Development

No build step: the `extension` folder is the extension. Node 22.12 or later is needed for the tests and scripts.

```sh
npm ci --ignore-scripts
npm run lint
npm test                 # unit tests, then end-to-end tests in Chromium
npm run mock             # the mock deck at http://app.localhost:4173/?deck=demo
npm run release          # dist/claude-slides-xtras-<version>.zip and its SHA-256
```

The end-to-end tests use Playwright with Chromium. They load a test copy of the extension in `.test-ext` (built by `npm run build:test`) that also matches the mock deck on `localhost`. To try the mock deck by hand, load `.test-ext` unpacked instead of `extension`. The shipped `manifest.json` is never changed for tests. The pictures in this README are recorded from the mock deck by `scripts/record-media.mjs`.

See [CONTRIBUTING.md](CONTRIBUTING.md), [docs/TEST-PLAN.md](docs/TEST-PLAN.md) for the manual checks in real Chrome, and [CHANGELOG.md](CHANGELOG.md).

## Licence

[MIT](LICENSE). Xtras for Claude Slides is an independent project. It is not made by, endorsed by or affiliated with Anthropic. "Claude" is a trademark of Anthropic, used here only to say what the extension works with.
