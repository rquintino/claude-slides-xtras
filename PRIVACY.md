# Privacy policy

Xtras for Claude Slides is a browser extension that adds presenter tools to slide decks in Claude artifacts. This policy covers version 0.9.0 and later.

## Summary

Xtras for Claude Slides collects no personal data. It sends nothing over the network. Everything it saves stays in your browser, and you can delete it at any time.

## What is saved, and where

The extension saves data only for a deck you switched it on for (Ctrl+E on that deck). For that deck it keeps, in Chrome's extension storage on your computer (`chrome.storage.local`):

- the slide numbers, slide ids and slide titles the deck reports (the "index"), so search works;
- which slides you marked optional, and whether the short version is on;
- the session start and end time you set;
- the time spent on each slide in runs you recorded with T (up to 30 runs);
- when you last used the extension on that deck.

The first time you switch a deck on, a notice says that its titles, marks and timings are saved in this browser, and how to forget them.

### Keep slide titles in memory only

This option on the options page is off by default. When it is on:

- the index is kept in `chrome.storage.session` (memory) instead, and is gone when Chrome closes;
- optional marks and runs are still saved in `chrome.storage.local`, but each slide id is replaced by a salted SHA-256 hash and runs keep no titles;
- a random salt and the setting itself are saved in `chrome.storage.local`.

Turning it on removes the titles and plain ids already saved. Turning it off saves any index still in memory to local storage again. The salt is stored next to the data, so the hashes keep titles from being readable but do not stop someone with access to the Chrome profile from testing a title they already know.

Each deck is identified by the artifact's frame address (for example `abc123` in `abc123.frame.claudeusercontent.com`).

The current slide is kept in `chrome.storage.session`, which Chrome keeps in memory only and clears when the browser closes. It is never written to disk. A few short signals between the deck's frames (such as "open the search box") use the same area. In the rare case that area is not ready, they go to local storage and are removed within a day.

Any content script of the extension can read this storage. That includes the copies running inside other decks. Each copy only reads the keys of its own deck, but a bug in Chrome's isolation of a deck frame could expose the other decks' saved titles.

### Slide previews (memory only)

On a deck you switched on, the extension makes a small copy of each slide you show, and of every slide when you click "Index all slides", to show previews in search. The copy is built inside the deck's frame from the slide's elements, text, styles and pictures. It is kept only in the memory of that tab. It is never written to `chrome.storage` or anywhere else, never leaves the browser, and is gone when the tab is reloaded or closed.

The extension does not read your chats, your account details or anything on other websites. Of a deck's content it saves only the titles and ids the deck reports.

## What is sent

Nothing. The extension makes no network requests, has no analytics and no error reporting, and does not use Chrome sync. "Copy CSV" puts the runs table on your clipboard only when you click it.

## How long it is kept

- A deck you have not used for 90 days is deleted automatically.
- At most 100 decks are kept; the ones used longest ago are deleted first.
- Short-lived values left in local storage are deleted after a day.

## How to delete it

- **One deck:** "Forget this deck" in the search box, or "Forget" on the options page.
- **Everything:** "Clear all data" on the options page. It keeps only the memory-only choice.
- **Memory only:** "Clear memory" on the options page empties `chrome.storage.session`.
- **Removing the extension** deletes all its data.

## Permissions

- `storage`: to save the data above in your browser.
- Site access to `https://claude.ai/*` and `https://*.frame.claudeusercontent.com/*`: to show the tools on decks in Claude artifacts. No other sites.

## Contact

Open an issue in the project repository. For security problems, see [SECURITY.md](SECURITY.md).

The extension is unofficial. It is not made by or affiliated with Anthropic.
