# DOM03.4 — Complete character reference and RCDATA compatibility

## Implementation

The old decoder used a hand-written list of common names and a global replacement expression. DOM03.4 replaces it with a bounded reference consumer shared by persistent text, attribute access, and serialization. Strings without `&` return immediately. Named lookup scans no more than 32 name characters, checks the full terminated name first, then searches possible legacy semicolonless prefixes. The immutable table is imported once and shared by every document and node.

The generated table comes from the [WHATWG named character reference dataset](https://html.spec.whatwg.org/entities.json), retrieved 2027-01-02. It has 2,231 entries: 2,125 semicolon terminated spellings, 106 legacy semicolonless spellings, 93 multi-codepoint values, and a maximum name length of 32. The checked-in source is 46,111 bytes. `scripts/generate-html-entities.js` consumes a locally downloaded copy, validates its code-point values and entry count, sorts the keys, and emits the shared module; runtime access never uses the network. The source hash and retrieval date are embedded in the generated file. Attribution and SPDX information are also in that file, following the [WHATWG IPR policy](https://whatwg.org/ipr-policy).

Numeric references accept decimal and `x`/`X` hexadecimal forms with or without a semicolon. They handle supplementary code points, the Windows-1252 C1 replacements, and replacement characters for zero, surrogates, and values above U+10FFFF. Overflow scanning stops accumulating once out of range but continues to the end of the digit run. A numeric reference without digits stays literal. Unknown names stay literal. Attribute decoding rejects legacy semicolonless matches before ASCII letters, digits, or `=`, while text decoding uses the longest valid match.

The existing source-encoded markers continue to separate source markup from assigned logical values. `Text.data`, `nodeValue`, `textContent`, `getAttribute()`, `Attr.value`, and `Attr.nodeValue` expose decoded values; collection access uses the same attribute-context decoder. Assignments remain literal logical characters and the serializer escapes them. Script and style text and comments are not decoded. Ordinary text, title, textarea, template content, SVG, and MathML use the existing parser paths with the appropriate text or attribute context.

## RCDATA and legacy serialization

Chromium 161.0.8219.4 confirmed both DOM03.3 differences: title and textarea retain text-node values such as `<b>title</b>`, but native serialization escapes those characters because they are text in RCDATA. The persistent DOM now serializes both as `&lt;b&gt;title&lt;/b&gt;`; it also escapes `&`, `>`, nonbreaking spaces, and closing-tag-like text according to native HTML serialization. Programmatically assigned values and multiple text nodes use the same path. Empty and template-contained RCDATA were checked as well. Script and style serialization stays raw.

The private legacy-scanner document marker selects the established HTMLScanner policy. Scanner documents retain source reference spelling, their prior attribute quoting and escaping, and RCDATA source serialization. The five established Render workload hashes still match both the DOM03.3 release record and original HTMLScanner. No consumer or unrelated Utils code changed.

## Validation

- Focused DOM, contextual parsing, namespace, document, fragment/template, mutation, serializer, and HTMLScanner suites: **147 tests, 146 passed, 0 failed, 1 TODO**.
- Character-reference tests: **9 passed**. Chromium comparisons cover every named table entry in text and attribute parsing, plus numeric and semicolonless edge cases, title/textarea values and serialization, and unchanged raw-text values.
- Full Utils suite: candidate **550 passed, 247 failed, 1 TODO**; DOM03.3 baseline **541 passed, 247 failed, 1 TODO**. Failure-name sets are identical; there are **0 candidate-only failures**. Candidate adds nine passing tests.
- External File references for both full-suite runs: client, HTTP, and server links under `/tmp/dom01.5-suite-references`; File checkout `582c26c9af02719e2e21dde0f73974be0bfc71cf`. The staged `url.js` reference is absent. No reference or unrelated suite failures were repaired.
- Render server suite: **24/24 passed**. All five output hashes match DOM03.3 and the original HTMLScanner.
- Syntax checks and `git diff --check` pass.

## Performance and memory

`bench/html-character-references.js` compares DOM03.3 and DOM03.4 for no-reference, sparse, reference-heavy text and attributes, mixed numeric/named, malformed/unknown, RCDATA-heavy, and raw-text-heavy fixtures at 100, 1,000, and 10,000 repeated elements. It records decode, parse, attribute access, serialization, and parse-plus-serialize times, along with five raw samples, pre-GC heap samples, and post-GC retained deltas. GC runs outside each timed sample. A repeat serialization check on 10,000 plain-text elements measured medians of 19.7 ms at DOM03.3 and 19.1 ms at DOM03.4 after nine samples.

In the refreshed 10,000-element matrix, no-reference parse-plus-serialize measured 82.1 ms at DOM03.3 and 88.9 ms at DOM03.4. RCDATA-heavy parse-plus-serialize measured 332.1 ms and 404.6 ms; raw-text-heavy measured 229.0 ms and 228.9 ms. The candidate parse sample for raw-text-heavy varied from 191.9 to 296.5 ms, so these results still reflect substantial runtime variance. Reference-heavy text and attribute parse-plus-serialize medians were lower in the candidate matrix, while plain-text and RCDATA samples were slower. The separate repeated attribute-read check (10,000 elements, seven warmups, nine trials) measured medians of 50.29 ms and 53.49 ms after bounding named lookup to one full-name check plus legacy-prefix checks. These measurements identify a potential cost in the no-reference and RCDATA paths; the retained scanner-mode cache makes plain-text serialization comparable in the repeated serialization check, but a steadier runner is needed before claiming overall throughput parity.

Fresh-process imports of the decoder in seven runs measured median initialization of 1.40 ms for DOM03.3 and 8.24 ms for DOM03.4. Median retained heap deltas after forced GC were -31,296 bytes and +308,792 bytes, an incremental estimate of about 340 KB for the full shared table and decoder. The generated JavaScript adds 46,111 source bytes. Pre-GC values are sampled heap deltas, not peak allocation profiles; the report does not treat them as peak transient memory.

## Scope and limitations

All standardized named references are included and checked against Chromium. Remaining limitations come from the existing eager HTML parser and its intentionally incomplete malformed-document/tree-construction recovery; this change does not add a second parser, full WHATWG tree construction, or CSS selectors.

## Reproduction

```sh
node --test --test-force-exit test/htmlAttributes.test.js test/htmlContent.test.js test/htmlDocumentCreation.test.js test/htmlDocumentWindow.test.js test/htmlFragmentTemplate.test.js test/htmlNamespaceSemantics.test.js test/htmlNodeRelationships.test.js test/htmlParser.test.js test/htmlContextualParsing.test.js test/htmlEntities.test.js test/htmlScanner-regression.test.js test/htmlScanner.test.js test/htmlScannerDom.test.js test/htmlSerializer.test.js test/htmlStructuralMutation.test.js
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references node --test
node --test --test-force-exit test/server/*.test.js  # from /tmp/cp02-render-candidate
node --expose-gc bench/html-character-references.js bench/results/dom03.4-node26-linux-x64.json
```

The paired DOM03.3/candidate measurements, raw workload matrix, initialization samples, heap samples, and Render workload hashes are in [dom03.4-node26-linux-x64.json](results/dom03.4-node26-linux-x64.json). Chromium tests use `CHROME_BIN` when set, otherwise the recorded installation path.
