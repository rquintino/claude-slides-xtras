# Chrome Web Store listing

Text and answers to paste into the Chrome Web Store developer dashboard. Visibility: **Unlisted**.

Check every answer against the current dashboard before you submit. The form changes from time to time.

## Store listing tab

**Name**

```
Xtras for Claude Slides
```

**Short description** (the dashboard limit is 132 characters; this is 125, the same text as the manifest)

```
Presenter tools for slide decks in Claude artifacts: find any slide, keep time, shorten a talk, zoom images. Unofficial beta.
```

**Category:** Productivity (Workflow & Planning).

**Language:** English.

**Detailed description**

```
Xtras for Claude Slides adds presenter tools to slide decks that run as Claude artifacts.

It is off until you press Ctrl+E (Cmd+E on a Mac) on a deck. Then:

- Find any slide. Type a few letters of a title or a slide number and press Enter. Small previews of the slides show next to the results. A curtain hides the deck while it moves, so the room does not see slides flick past.
- Keep time. A small clock shows the time, how long you have spoken and how much is left. Set the session start and end and it tells you if you are ahead or behind.
- Shorten a talk. Mark slides as optional with S and press Q. The arrows then skip them and the clock plans the time for the short version.
- See how long each part took. Track mode records the time per slide. Compare runs and copy them as CSV.
- Zoom images. Rest the pointer on the top-right corner of an image to open its images full size, one by one.
- Present with a mouse. The wheel moves one slide per turn.

Privacy and security:
- One permission: storage. No network access, no analytics, no remote code.
- Runs on claude.ai and on the artifact frames only.
- Everything stays in your browser. Data you do not use for 90 days is deleted. You can forget one deck or clear all data from the options page.
- The source code is public under the MIT licence.

Limits: The extension reads a small undocumented message that decks post with the current slide. If that format changes, the tools stop working until an update. Some decks ignore keys sent by a script. The extension then says so, and you use the deck's own keys.

Xtras for Claude Slides is unofficial. It is not made by or affiliated with Anthropic. Claude is a trademark of Anthropic.
```

**Icon:** `extension/icons/icon128.png`.

**Screenshots** (1280x800, PNG, in `docs/store/`), in this order:

1. `1-search.png`: search box with matching slides.
2. `2-clock.png`: the clock and the session time box.
3. `3-short-version.png`: optional slides and the short version.
4. `4-runs.png`: the runs table from track mode.
5. `5-gallery.png`: an image opened full size.

These come from a local mock deck with made-up content (`node scripts/record-media.mjs`). They show the extension's real interface on that mock, not on claude.ai.

**Homepage URL:** the public GitHub repository.

**Support URL:** the repository's Issues page.

## Privacy practices tab

**Single purpose**

```
The extension helps people present slide decks that run as Claude artifacts: it finds and jumps to slides, keeps time, skips optional slides, records time per slide and zooms slide images.
```

**Permission justification: storage**

```
Saves, on the user's computer only, the slide titles of decks the user has switched on (for search), the slides marked optional, the session times, the per-slide timing runs and settings. The current slide is kept in session storage in memory. Data is deleted after 90 days without use and can be cleared at any time from the options page. An option keeps slide titles in memory only and saves ids as salted hashes.
```

**Host permission justification**

```
https://claude.ai/* and https://*.frame.claudeusercontent.com/*: the slide decks run as artifacts in frames on these sites. The extension reads the deck's current slide, shows its search box and clock inside the deck frame, makes small slide previews for the search box that are kept in memory only, and sends arrow and page keys to the deck to move between slides. It does not run on any other site.
```

**Remote code**

```
No, I am not using remote code.
```

All JavaScript is in the package. There is no `eval`, no `new Function` and no network request.

**Data usage**

The extension sends nothing off the device. It reads slide titles from the deck and stores them locally for search. Slide previews are built from the page in memory and never stored. Whether local-only storage counts as "collecting" for the dashboard's checkboxes is your call:

- The strict reading: tick **Website content** (slide titles are read from the page, and slide previews are copied from it in memory) and nothing else.
- If the dashboard counts only data that leaves the device: tick nothing.

The project's choice: tick **Website content**, to be safe. Then tick all three statements:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** the public link to `PRIVACY.md` in the repository.

## Distribution tab

- Visibility: **Unlisted**.
- Regions: all.
- Pricing: free.

## Before you submit

- [ ] Run `npm run release` and upload `dist/claude-slides-xtras-0.9.0.zip`. Check its SHA-256 against the one printed.
- [ ] Put the store link in `README.md` (replace the line that says `link coming soon`).
- [ ] Run `docs/TEST-PLAN.md` in your own Chrome first.
