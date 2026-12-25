// check-deck-present-signal.mjs — packaging guard (W17 V3): a wicked-deck bundle must carry the `ui.present` signal.
//
//   node scripts/check-deck-present-signal.mjs <path/to/editors/wicked-deck/index.html> [more.html ...]
//
// Exit 0 when every file contains a `ui.present` emit with an `{on: ...}` payload; exit 1 (and says which) when one does
// not. Without the signal the host (which hides its private panels only on `ui.present`) hides nothing: Present would
// leave the speaker notes, chat drawer and page line on the shared screen. Run it on the bundle a package ships.
// Static, no network, reads only the files named. (The behaviour of a built bundle is asserted in
// tests/deckBundlePresentSignal.test.ts.)
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** True when the bundle text emits `ui.present` with an `on` payload (minified or not). */
export function hasPresentSignal(html) {
  return /["'`]ui\.present["'`]\s*,\s*\{\s*on\s*:/.test(html);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (files.length === 0) { console.error('usage: check-deck-present-signal.mjs <wicked-deck/index.html> ...'); process.exit(2); }
  let bad = 0;
  for (const f of files) {
    const ok = hasPresentSignal(readFileSync(f, 'utf8'));
    console.log(`${ok ? 'PASS' : 'FAIL'} ${f}: ${ok ? 'emits ui.present' : 'no ui.present signal (host cannot hide private panels while presenting)'}`);
    if (!ok) bad += 1;
  }
  process.exit(bad === 0 ? 0 : 1);
}
