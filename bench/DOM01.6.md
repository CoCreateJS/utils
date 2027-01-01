# DOM01.6 — Native DOM content properties

## Implementation

`HTMLNode` now exposes synchronous `innerHTML`, `outerHTML` and `textContent` accessors. The legacy `getInnerHTML()`, `setInnerHTML()`, `getOuterHTML()` and markup-based `replaceWith(string)` methods are implemented on the same node model and use the existing serializer and structural replacement helpers.

`innerHTML` replaces children through `replaceChildren`; `outerHTML` replaces a connected element through `replaceNode`. Detached `outerHTML` assignment is a no-op. Replacing a document child checks the single-root, doctype-order and text-node constraints and throws `HierarchyRequestError` for invalid results. Text assignment creates one literal text node and does not parse markup. Text aggregation walks iteratively in document order and includes script/style text while excluding comments and doctypes.

Parsed text and attribute storage retains source spelling for serialization. Public `Text.data`, `nodeValue`, `textContent`, `getAttribute()`, `getAttributes()` and Attr value access expose decoded logical values. Mutations clear source tracking and serialize from logical values, preventing double encoding. The decoder is dependency-free and supports numeric decimal/hex references, the named-reference subset in `src/modules/html/entities.js`, and the Windows-1252 C1 numeric mapping. Unknown names and malformed references remain literal and serialize with their ampersands escaped. This is not a complete WHATWG named-reference table.

Raw-text (`script`, `style`) content remains literal. `title` and `textarea` fragment assignment is handled as RCDATA. SVG and MathML fragment roots preserve foreign tag and attribute case. The existing fragment parser does not implement full WHATWG tree building, including table foster parenting, select filtering, template `.content` semantics, or the complete SVG/MathML integration-point rules.

## Validation

Focused command:

```sh
node --test test/htmlContent.test.js test/htmlParser.test.js test/htmlSerializer.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js test/htmlScannerDom.test.js test/htmlAttributes.test.js
```

Result: 57 passed, 0 failed, 1 existing TODO.

Full Utils command:

```sh
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references timeout 50s node --test --test-force-exit
```

Result on DOM01.6: 564 passed, 10 failed, 1 existing TODO (575 total). The standalone DOM01.5 worktree run had 544 passed, 10 failed, 1 TODO (555 total). Both revisions failed the same ten named assertions: two MIME registry/reference assertions, XML host replacement, shared MIME reference, URL Uploader reference, native filesystem/HTTP, and four nested curly RenderValue tests. The candidate adds the focused content-property cases, so aggregate test counts differ; no new failure names appeared.

Isolated Render server command (with the candidate Utils source copied to the isolated `@cocreate/utils` checkout):

```sh
node --test test/server/*.test.js
```

Result: **24 passed, 0 failed**. Render production files were not changed. Chromium was unavailable in the environment, so browser-native comparison was not run.

## Performance snapshot

Reproduce both runs at DOM01.5 and DOM01.6 with the same benchmark file and settings:

```sh
BENCH_TRIALS=5 BENCH_WIDTH=100 BENCH_DEPTH=100 node --expose-gc bench/html-content.js
```

The saved output files are `results/dom01.6-content-dom01.5-node26-linux-x64.json` and `results/dom01.6-content-candidate-node26-linux-x64.json`. Environment: Node v26.15.0, Linux x64, 100 repeated wide sections, depth 100, four attributes per section. The DOM01.5 → DOM01.6 median milliseconds were: construction 6.222 → 6.008; innerHTML read 3.475 → 2.908; innerHTML assignment 9.189 → 6.716; outerHTML read 3.046 → 2.633; outerHTML assignment 0.341 → 0.344; deep text read 0.112 → 0.389; 100 repeated content reads 144.387 → 106.673; full serialization 2.188 → 1.534; render-like read/write 15.339 → 11.412. `textContent` assignment is not comparable at DOM01.5 because that revision has no setter (the baseline script's fallback is only a property assignment).

This is a single small smoke profile with five trials, not a broad performance claim. Results varied between successive candidate runs, so apparent gains should not be treated as stable. The operation-level cost in this profile is deep `textContent` aggregation, which now decodes logical text: 0.389 ms versus 0.112 ms for baseline's hand-written aggregation, about 0.28 ms additional time at depth 100. Repeated-read post-GC heap deltas were 1,936 bytes at both revisions. Per-operation memory deltas are in the JSON files; they include runtime allocation noise and do not establish retained-node memory. No measurable eager-construction overhead appeared in this profile.
