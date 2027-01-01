# DOM01.7 — Native document creation APIs

## Implementation

Parsed documents now provide `createElement()`, `createElementNS()`, `createTextNode()`, `createComment()` and `createAttribute()`. All methods return the existing persistent element, character-data or Attr implementation. Created nodes carry their owner document immediately; attached descendants inherit that document through the shared `replaceChildren()` path. Detached subtrees remain disconnected and report their own root.

Element setup is shared through one internal factory used by the eager parser and document creation methods. Namespace URI and prefix are stored on the same `HTMLNode`; parsed SVG and MathML nodes now expose their namespace URI, and fragment assignment inherits its element's namespace. HTML `createElement()` lowercases `localName` and uppercases `tagName`; `createElementNS()` preserves the qualified-name casing. The parser retains its existing HTML `nodeName`/`tagName` conventions.

`createTextNode()` and `createComment()` store supplied values literally. A created text node containing `&amp;` serializes as `&amp;amp;`. `createAttribute()` uses DOM01.5's Attr implementation and detached value storage; its name is lowercased for the HTML document and it has no namespace or owner element.

Missing required arguments throw `TypeError`. Names are string-converted and checked with an XML-name subset; invalid characters throw `InvalidCharacterError`. Namespace prefix restrictions throw `NamespaceError`. Empty namespace strings normalize to null. This does not implement a general Web IDL conversion layer or every XML Name production/edge case. Namespace-aware attributes, attribute attachment, and full foreign-content integration rules remain deferred.

## Validation

Focused command:

```sh
node --test test/htmlDocumentCreation.test.js test/htmlContent.test.js test/htmlParser.test.js test/htmlSerializer.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js test/htmlScannerDom.test.js test/htmlAttributes.test.js
```

Result: 64 passed, 0 failed, 1 existing TODO.

Full Utils command:

```sh
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references timeout 50s node --test --test-force-exit
```

Final run: 580 passed, 10 failed, 1 existing TODO (591 total). The failures are the same ten documented baseline failures: the two MIME registry/reference assertions, XML host replacement, shared MIME reference, URL Uploader reference, native filesystem/HTTP, and four nested curly RenderValue tests. No new failure names appeared. Repeated `--test-force-exit` runs in this workspace reported different aggregate totals, so the stable comparison is the unchanged ten failure names.

The isolated Render server suite passed **24/24**. Chromium was unavailable, so browser-native behavior comparisons were not run.

## Performance

DOM01.6 content benchmark comparison used Node v26.15.0, five trials, width 100, depth 100 and four attributes per repeated section. Median milliseconds (DOM01.6 → DOM01.7): eager construction 6.285 → 6.072; innerHTML read 2.618 → 3.499; innerHTML assignment 12.175 → 6.357; outerHTML read 1.750 → 2.621; outerHTML assignment 0.314 → 0.310; deep text read 0.480 → 0.365; full serialization 2.418 → 2.468; render-like read/write 15.056 → 11.186. The eager parse profile shows no material added cost from shared namespace initialization. Content timing differences vary across runs and should be treated as a small smoke profile.

The creation benchmark ran five trials at batches of 100, 1,000 and 10,000. Median milliseconds at 10,000 were: element creation 56.689; text creation 168.608; comment creation 165.124; Attr creation 5.439; namespace-aware element creation 43.786; detached subtree construction 478.246; created-node serialization 41.620; and render-like creation plus serialization 2,433.069. Post-GC heap deltas and RSS deltas are in the result JSON. GC and RSS samples are noisy, so they show no reliable retained-memory comparison; the batches released their temporary nodes after each measured operation.

Results: `results/dom01.7-dom01.6-content-baseline-node26-linux-x64.json`, `results/dom01.7-dom01.7-content-candidate-node26-linux-x64.json` and `results/dom01.7-document-creation-node26-linux-x64.json`.

Reproduction:

```sh
BENCH_TRIALS=5 BENCH_WIDTH=100 BENCH_DEPTH=100 node --expose-gc bench/html-content.js
BENCH_TRIALS=5 node --expose-gc bench/html-document-creation.js
```
