# DOM03.2 — Element names and namespace semantics

## Scope

This change aligns parser-created HTML, SVG, and MathML element names with native DOM casing and namespace transitions. It applies the HTML parser's SVG/MathML name adjustments, models SVG and MathML integration points, adjusts foreign-content attribute names, retains namespaced attribute metadata, and applies namespace-appropriate lookup behavior. Explicit `createElement()` and `createElementNS()` casing remains unchanged. The legacy `HTMLScanner` attribute filter remains case-insensitive.

The implementation covers parsed names and namespace metadata. Namespace-specific attribute CRUD methods (`getAttributeNS`, `setAttributeNS`, `hasAttributeNS`, and `removeAttributeNS`), namespace-aware `NamedNodeMap` operations, and `getElementsByTagNameNS` remain outside this checkpoint. A broader HTML tree builder, including table foster parenting, remains future work.

## Correctness

- Focused DOM/HTMLScanner/serializer/mutation suites: **126 tests, 125 passed, 0 failed, 1 TODO**.
- Namespace semantics test file: **8 top-level tests passed** (Node reports 9 tests including a nested subtest).
- Full Utils comparison against DOM03.1: baseline **644 tests / 127 failed**; candidate **652 tests / 123 failed**. All 123 candidate failures also occur on baseline; there are **0 candidate-only failures**. Four baseline-only dispatch failures are unrelated to this change.
- Render server suite: baseline and candidate each **24/24 passed**.
- Five representative Render workload output hashes match baseline exactly. The hashes and raw timing records are in the machine-readable results file.
- Native differential fixture was run in Chromium **161.0.8219.4**. Parsed element names, namespace boundaries, tag lookup casing, adjusted SVG/MathML attributes, namespaced attribute metadata, and serialization were compared with the native browser output.

The full Utils suite uses staged File Server reference paths under `/tmp/dom01.5-suite-references`; 123 failures remain shared with the DOM03.1 baseline. Those failures are not attributed to this patch.

## Performance and memory

The Node benchmark compares DOM03.1 and DOM03.2 with six content profiles, sizes of 100, 1,000, and 10,000 units, and parse/create/mutate/lookup/attribute-access/serialization operations. It uses one warmup and three timed trials. Output hashes match for all benchmark records.

At 10,000 units, median parse times (baseline → candidate) were: HTML **129.31 → 119.39 ms**, SVG **185.89 → 155.35 ms**, MathML **253.09 → 246.70 ms**, mixed **557.84 → 519.22 ms**, attribute-heavy **238.46 → 238.43 ms**, and attribute-free **127.60 → 116.47 ms**. Tag lookup also improved in the tested HTML, SVG, MathML, and mixed fixtures. Other operations varied between trials; treat these samples as directional, not precise performance guarantees. Cross-parent mutation was comparable in a separate ten-sample follow-up (baseline median **89.95 ms**, candidate **88.65 ms**).

Memory runs use isolated processes, three repetitions, and forced GC. Transient heap medians across the complete matrix were approximately **19.23 MB** baseline and **19.18 MB** candidate. Post-GC measurements were noisy, with large outliers on both revisions; they do not establish a leak or a reliable retained-heap change. Namespaced attribute metadata is created lazily per attribute collection.

## Artifacts and reproduction

- `html-namespace-semantics.js` — matched Node benchmark matrix.
- `html-namespace-memory.js` — isolated heap/RSS comparison.
- `dom032-native-probe.html` — reproducible native Chromium fixture.
- `results/dom03.2-node26-linux-x64.json` — raw benchmark records, memory samples, native probe results, test summaries, failure names, and Render hashes.

Benchmark runtime: Node **v26.15.0**, Linux x64, `--expose-gc`. The machine-readable results record the baseline revision, original scanner reference, and environment details.
