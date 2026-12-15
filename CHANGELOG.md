# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## 0.9.0 beta (unreleased)

First public version.

### Features

- Slide search with Ctrl+E (Cmd+E on a Mac) or /, jump by title or number, behind a curtain.
- "Index all slides" to make every slide searchable.
- Slide previews next to the search results: small copies of each slide shown or indexed, kept in the tab's memory only, never saved. Click one to jump there.
- A dim clock in presenter mode, with an optional session time, minutes left, ahead or behind, and a progress bar.
- Short version: S marks a slide optional, Q skips optional slides.
- Track mode: T records time per slide as runs; a runs table with averages and Copy CSV.
- Image gallery: rest the pointer on an image's top-right corner to open it large.
- Mouse wheel: one slide per scroll in presenter mode.
- Options page listing saved decks, with Forget per deck and Clear all data.
- A one-time notice when a deck is switched on, saying what is saved.
- "Keep slide titles in memory only" (off by default): the index stays in memory; marks and runs are saved with salted id hashes and no titles.
- A Memory section on the options page with Clear memory.

### Security

- Only the `storage` permission. No `debugger`, no `unlimitedStorage`, no toolbar action.
- Content scripts only on `https://claude.ai/*` (top frame) and `https://*.frame.claudeusercontent.com/*`.
- Off on a deck until you switch it on with a real Ctrl+E.
- Closed shadow roots; `isTrusted` checks on every key, pointer, click and wheel handler.
- Origin, shape, size and rate checks on every message from the deck; strict checks on runtime messages.
- Storage limits, 90-day expiry, a 100-deck cap and a daily clean-up.
- CSV export neutralises formula characters.
- Screenshot previews (which needed `debugger`) were removed. The new previews are copies built from the page: plain elements and text only, no scripts, frames, links or attributes, pictures redrawn as in-memory `data:` images, no network, nothing saved.
- See [SECURITY.md](SECURITY.md) for details.
- After an independent review: the keyboard command no longer switches on a frame that did not get the focus; the current slide is never written to disk; per-deck and total byte budgets; the Esc lock is tied to the deck in the focused tab; `match_origin_as_fallback` was removed.
- After two code review rounds: per-tab short-lived keys; search works for any alphabet; made-up slide messages (`isTrusted` false) are ignored; Cmd+E on a Mac; the keyboard unlocks when fullscreen ends; keys are ignored while an input method is composing; a deck's own wheel handler no longer moves two slides; tracking saves when the tab is hidden or closed, and a run stays with the tab that started it; the options page resets its confirm button.
- After the final review round: Ctrl+E from the chat page opens search in the deck frame, not in a wrapper frame around it; a run is saved about every second while recording (frequent slide reports had kept delaying the save); a run left open is kept when a new one starts; a large video or map on a slide no longer hides the clock; the clock keeps a reset after a reload; titles are not cut in the middle of an emoji; slides that share an id stay searchable.

### Changed

- Renamed to Xtras for Claude Slides.
