# Manual test plan (real Chrome)

The automated tests use a local mock deck. These checks cover what they cannot: the real site, real decks and real hardware. It takes about 20 minutes. Use a deck with at least 15 slides, a few images, and one slide with a video.

Note the Chrome version and the operating system. For each step, record pass, fail or "not applicable", with a short note.

## 1. Install

- [ ] `chrome://extensions` → Developer mode → **Load unpacked** → pick the `extension` folder. No errors on the card.
- [ ] Click **Details**. Site access lists only `claude.ai` and `frame.claudeusercontent.com`. Permissions show nothing beyond storage.
- [ ] Open a deck in a Claude artifact. Nothing from Xtras for Claude Slides shows yet. The deck's own keys and the wheel behave as before.

## 2. Switch on and search

- [ ] In presenter mode press **Ctrl+E** (Cmd+E). The search box opens.
- [ ] Type a word from a slide title you have already shown. It is listed with the word highlighted. **Enter** jumps there behind the dark curtain.
- [ ] **Index all slides**. The deck walks through every slide under the curtain and returns to where you were. Search now finds any slide.
- [ ] Type a slide number and press **Enter**. The deck goes to that slide.
- [ ] After indexing, the box shows a grid of slide previews next to the list. Compare a few with the real slides: layout, text and pictures should be close. Note any slide whose preview is empty or very wrong (3D and pictures from another site are expected to be empty boxes; a video shows its current frame or a box with a play mark).
- [ ] Click a preview. The deck jumps to that slide.
- [ ] Reload the tab and open the box. Previews are gone until slides are shown or indexed again.
- [ ] DevTools → Application → Extension storage (local and session): no preview or picture is stored.
- [ ] Close the box with **Esc**. Press **/**. The box opens again.
- [ ] Press **Ctrl+E** with the focus on the chat page outside the deck (click the page first). The focus moves to the deck and the box opens.
- [ ] Try **Ctrl+Shift+E** (the keyboard command).
- [ ] Hold **Ctrl+E** (Cmd+E) down for two seconds. The box opens once and stays open.
- [ ] If a jump fails, note the message that appears. Record whether the deck reacts to scripted keys at all.
- [ ] On a Mac: **Cmd+E** opens the box; **Ctrl+E** does nothing.
- [ ] With a non-Latin keyboard layout (for example Greek or Russian), Ctrl+E (Cmd+E) still opens the box.
- [ ] With a Japanese or Chinese input method on, type in the box. While a word is being composed, Enter and Esc go to the input method, not to the extension.
- [ ] Open the search box in fullscreen, then leave fullscreen with F11. Afterwards **Esc** behaves as usual in the browser.

## 3. Clock and pacing

- [ ] In presenter mode the clock shows in the bottom-right corner. It is hidden outside presenter mode.
- [ ] **R** restarts the elapsed time.
- [ ] Click the clock. Set an end time 20 minutes from now and press **Enter**. The clock shows minutes left and ahead or behind; the bar at the bottom moves as you change slides.
- [ ] Wait until that end time has passed, then press **R**. The plan is cleared and the clock counts up from 0:00.

## 4. Short version

- [ ] On two slides press **S**. A message says the slide is optional.
- [ ] Press **Q**. The clock shows SHORT −2. Moving forward and back with arrows, PageDown and the wheel skips both slides behind the curtain.
- [ ] Press an arrow key while the curtain is up. The deck does not land on an optional slide.
- [ ] **Shift**+arrow reaches an optional slide. **Q** again shows all slides.

## 5. Track mode

- [ ] Press **T**, present a few slides for at least 15 seconds in all, press **T** again.
- [ ] Search box → **Runs (1)**. The table shows times per slide. **Copy CSV** and paste into a spreadsheet: numbers in columns, no formulas run.
- [ ] **Delete newest run** removes it.

## 6. Images and wheel

- [ ] Rest the pointer on an image's top-right corner. A magnifier shows; after under a second the image opens large. Arrows move between images on the slide; **Esc** closes it.
- [ ] With an image open large, click it. The deck stays on the same slide.
- [ ] Repeat in browser fullscreen (F11 or the deck's fullscreen button). **Esc** closes the image without leaving fullscreen.
- [ ] One flick of the wheel moves one slide. A long code block scrolls first.
- [ ] Open the deck in two tabs. Start tracking (**T**) in one. Moving slides in the other tab does not add time to that run.

## 7. Video slide (open bug from the earlier version)

The earlier version had an unfinished fix for a slide with a video. Check carefully:

- [ ] Go to the slide with the video and click play. The video plays.
- [ ] While it plays, scroll the wheel once. The deck moves one slide (or the video area keeps the wheel if it scrolls). The page does not scroll or jump.
- [ ] Come back to the video slide, click the video, then use search to jump elsewhere. The jump works.
- [ ] After clicking the video, the arrow keys and **S**, **Q**, **T** still act on the deck.

## 8. Security checks

- [ ] At no point does Chrome show the bar "Xtras for Claude Slides started debugging this browser".
- [ ] Open a deck you have never switched on. Open `chrome://extensions` → Xtras for Claude Slides → Details → **Extension options**. That deck is not listed.
- [ ] On the options page, **Forget** a deck (click twice). Back on the deck, the clock and keys are off until **Ctrl+E**.
- [ ] **Clear all data** (click twice). The list is empty.
- [ ] With the search box open, open DevTools → Elements and find the box's host element at the end of the deck frame's `<body>`. It shows `#shadow-root (closed)`.

## 9. Privacy options

- [ ] Switch on a new deck with **Ctrl+E**. A notice says its titles, marks and timings are saved in this browser. Reload and press **Ctrl+E** again: no notice.
- [ ] On the options page, tick **Keep slide titles in memory only**. The status says saved titles were removed. The **Memory** section lists one slide index.
- [ ] Back on the deck, search still finds titles. **S** marks a slide; **Q** skips it.
- [ ] Close Chrome completely and open the deck again. Search knows only the slides shown since; the earlier optional mark still works on arrival.
- [ ] **Clear memory** (click twice). The Memory section says nothing is in memory.
- [ ] Untick the option. Marks made while it was on still work.

## 10. Report

Note the deck (do not share private titles), what failed, and any message shown. Screenshots help; blur private content.
