// Where decks live. The test build replaces this file (see scripts/build-test-ext.mjs);
// the shipped extension uses these values only.
const DXConfig = Object.freeze({
  // Origin of an artifact frame. The first group is the artifact's slug.
  frameOrigin: /^https:\/\/([a-z0-9-]{1,63})\.frame\.claudeusercontent\.com$/,
  // Host name of the same frames, for frames whose origin is opaque.
  frameHost: /^([a-z0-9-]{1,63})\.frame\.claudeusercontent\.com$/,
});
