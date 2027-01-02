# DOM03.3 — Correct contextual fragment parsing

## Scope and implementation

`innerHTML` and `outerHTML` already use the eager parser and persistent node factories. This change passes an explicit `contextualFragment` option through those operations, so context rules apply in the shared parser without adding an intermediate tree or changing standalone `parseHTML()` and `HTMLScanner` source parsing.

For HTML table contexts, a direct `tr` now gets an implied `tbody`; direct `td`/`th` gets an implied `tbody` and `tr`; and direct `col` gets an implied `colgroup`. Consecutive rows share the same implied section. Explicit sections remain intact. Caption fragments discard table structure tags in the verified case and retain their text. Implied nodes use the normal persistent element factory and attachment path, so their identity, ownership, parent/sibling links, collections, mutation and serialization use the existing model.

`outerHTML` parses against the parent element. When the parent is a `DocumentFragment`, its parsing fallback is an HTML body context, matching Chromium; the replaced element's own namespace does not choose the replacement namespace.

## Context and compatibility findings

- **Table:** Chromium-confirmed implied containers for rows, direct cells and columns. Multiple rows/cells, explicit table sections, section contexts, row contexts, comments and leading whitespace match the browser fixture. Nested tables inside ordinary and SVG `foreignObject` fragments also receive the implied section.
- **OuterHTML:** Row replacement under `tbody` preserves the section. Replacing a section under `table` with row markup creates the implied `tbody`. Ordinary and detached replacements keep their prior behavior. Fragment-parent replacement uses HTML context.
- **Select:** The tested `select`, `option` and `optgroup` structures match, including multiple options, comments, selected/disabled attributes, text and nested markup. No broader select correction was indicated by these probes.
- **Raw text and RCDATA:** `script` and `style` values and serialization match. `title` and `textarea` text trees match, but their serialized `innerHTML` retains the existing source spelling (`A&amp;<b>B</b>`) where Chromium returns escaped text (`A&amp;&lt;b&gt;B&lt;/b&gt;`). This pre-existing serialization behavior is preserved in this checkpoint.
- **Templates and foreign content:** Template content remains a separate inert `DocumentFragment`; nested templates and table markup in a template context match native behavior. SVG/MathML names, namespaces, foreign attributes and integration points continue to match the DOM03.2 tests.
- **HTMLScanner:** Scanner-created documents carry a private marker so their content helpers keep legacy fragment parsing, including for inert template contents. Standalone scanner parsing, table `innerHTML`/`outerHTML` mutations and serialization therefore remain unchanged. Nodes created outside `HTMLScanner` use contextual DOM behavior. The existing markup-string `replaceWith()` path remains unchanged as well.

The native fixture compares 21 cases. All 21 tree structures match Chromium; 19 serialized strings match. The only two serialization differences are the documented `title` and `textarea` cases. Table `outerHTML` serialization and fragment-parent replacement trees also match.

## Validation

- Focused DOM, namespace, fragment, HTMLScanner, serializer and mutation suites: **138 tests, 137 passed, 0 failed, 1 TODO**.
- New contextual fragment suite: **12 passed, 0 failed**.
- Full Utils, matched DOM03.2 baseline and candidate: baseline **652 tests / 528 passed / 123 failed / 1 TODO**; candidate **664 / 540 / 123 / 1 TODO**. The candidate adds 12 passing contextual tests. Failure-name sets are identical, with **0 candidate-only failures**.
- The staged external File references used by both full runs are `client.js`, `http.js` and `server.js` under `/tmp/dom01.5-suite-references`; their File checkout is `582c26c9af02719e2e21dde0f73974be0bfc71cf`. `url.js` is absent at that staged path, so URL Uploader reference tests remain part of the baseline-matching failures.
- Unchanged Render server suite: **24/24 passed**. All five established workload hashes match the DOM03.2 and original HTMLScanner records.
- Chromium: **Google Chrome for Testing 161.0.8219.4**.
- Parser, test and benchmark syntax checks and `git diff --check` pass.

The full Utils failures are retained as observed baseline failures; no unrelated reference or utility code was changed.

## Performance and memory

The committed Node matrix uses 100, 1,000 and 10,000 units, one warmup and three trials for ordinary parsing, table-heavy document parsing, table-context fragment parsing, `innerHTML` replacement, repeated replacement, `outerHTML` replacement, large row insertion and serialization. It records output hashes. A separate paired 10,000-unit run used two warmups and seven trials per operation; every baseline/candidate timing range overlapped. Its median milliseconds (DOM03.2 → DOM03.3) were:

| Operation | Baseline | Candidate |
| --- | ---: | ---: |
| Ordinary eager parse | 179.1 | 186.7 |
| Table-heavy document parse | 378.2 | 394.0 |
| Table-context fragment parse | 389.3 | 430.8 |
| `innerHTML` replacement | 358.6 | 348.8 |
| Three repeated `innerHTML` replacements | 1148.1 | 954.1 |
| `outerHTML` replacement | 443.7 | 451.0 |
| Large row insertion | 339.0 | 364.0 |
| Serialization | 416.4 | 418.7 |

These samples are noisy and do not establish a material timing regression. The paired seven-run 10,000-unit memory comparison measured transient heap medians of **68.3 MB → 77.7 MB** for three repeated table replacements; post-GC retained medians were **152 KB → 132 KB**, with wide outliers in both revisions. Single replacement and ordinary/table parse retained deltas were also close relative to their sample spread. The transient increase merits a more controlled allocation profile if this path becomes a performance target; these measurements do not show retained growth.

## Limitations and follow-up

This is a narrow contextual fragment correction, not a complete WHATWG tree builder. Full foster parenting, malformed table recovery and all table insertion-mode transitions remain unsupported or unverified. Standalone full-document `parseHTML()` and legacy `HTMLScanner` parsing intentionally retain their existing tree construction. Namespace-aware attribute CRUD and `getElementsByTagNameNS` remain deferred from DOM03.2. Native-compatible RCDATA serialization can be considered separately because changing it would alter established scanner output.

## Reproduction

```sh
node --test --test-force-exit test/htmlAttributes.test.js test/htmlContent.test.js test/htmlContextualParsing.test.js test/htmlDocumentCreation.test.js test/htmlDocumentWindow.test.js test/htmlFragmentTemplate.test.js test/htmlNamespaceSemantics.test.js test/htmlNodeRelationships.test.js test/htmlParser.test.js test/htmlScanner-regression.test.js test/htmlScanner.test.js test/htmlScannerDom.test.js test/htmlSerializer.test.js test/htmlStructuralMutation.test.js
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references node --test --test-force-exit
node --test --test-force-exit test/server/*.test.js
node --expose-gc bench/html-contextual-performance.js
/home/ubuntu/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome --headless --no-sandbox --disable-gpu --allow-file-access-from-files --dump-dom file:///home/ubuntu/Dev/CoCreateJS/modules/utils/bench/dom033-native-probe.html
```

Raw native/candidate trees, test summaries and failure names, performance trials, heap samples and Render workload hashes are in [dom03.3-node26-linux-x64.json](results/dom03.3-node26-linux-x64.json). No consuming component or unrelated Utils functionality was changed.
