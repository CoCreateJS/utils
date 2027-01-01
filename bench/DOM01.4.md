# DOM01.4 HTMLScanner migration

## Persistent scanner and public methods

`HTMLScanner` now calls `parseHTML()` once during construction and stores the resulting document. Selection walks that tree iteratively and returns its actual `HTMLNode` elements in document order. There are no regex rescans, per-query handles, selection caches, or source-offset edits. Tags and exclusions are case-insensitive; attribute filters retain the old OR behavior. Comments and text are never elements, so markup-like text in comments, script, and style is not selected. Repeated queries return identical node objects.

The scanner’s elements retain `getAttribute()`, `getAttributes()`, `hasAttribute()`, `setAttribute()`, `removeAttribute()`, `getInnerHTML()`, `setInnerHTML()`, `getOuterHTML()`, and `replaceWith()`. Attribute reads and writes are synchronous. Attribute values remain encoded as parsed, and values assigned through `setAttribute()` remain the assigned string; the serializer escapes them on output. No full entity decoding was added.

Content reads and `toString()` use DOM01.3’s serializer. `setInnerHTML()` parses the supplied string as standalone fragment content and replaces the element’s children; `replaceWith()` parses its string as fragment markup and inserts all resulting element, text, and comment nodes at the original position. This keeps the scanner’s HTML-string replacement behavior, which differs from native `Element.replaceWith(string)` treating the string as text. Context-sensitive fragment parsing, implied elements, and full WHATWG recovery remain unsupported. The native `innerHTML` and `outerHTML` properties are not exposed.

## Structural updates and compatibility

The parser exports two internal mutation helpers, `replaceChildren()` and `replaceNode()`. Scanner content methods share those helpers. They detach removed nodes, attach inserted nodes, recursively update owner-document references, and rebuild sibling and element-sibling relationships. Detached nodes retain their identity and owner document, while `isConnected` becomes false. Parent/child collection getters return frozen snapshots; a mutation publishes new snapshots immediately, while prior snapshots remain unchanged. Live NodeList and HTMLCollection behavior is deferred.

The old `ElementHandle`, `rawHtml`, pending mutation records, source-index sorting, comment masking, regex tag matching, and deferred string-splice reconstruction are removed from the scanner. Parser provenance fields remain available on parser nodes, but scanner reads, writes, selection, and serialization do not use offsets or the initial source string as authority. Offsets on inserted fragment nodes refer to their fragment input only. `toString()` reflects the current node tree and can be called repeatedly without mutation.

Source byte formatting may normalize: HTML tag names are lowercase, boolean attributes serialize with `=""`, and attribute quote style can change. HTML attributes are case-insensitive. In SVG and MathML content, parsed attribute spelling such as `viewBox` and `preserveAspectRatio` is retained through serialization; foreign element spelling such as `linearGradient` is also retained. Namespace objects, foreign integration points, and complete namespace-aware attribute behavior are not implemented. The constructor `selfClosingElements` option is applied during eager parsing; a query-level `selfClosingElements` argument remains accepted but cannot reshape an already parsed tree. `frame` remains part of the scanner’s legacy default self-closing set.

## Tests

The focused parser, serializer, HTMLScanner, DOM01.0.1 regression, and DOM01.4 migration suites pass **43 of 44 tests**, fail **0**, with the existing future-DOM TODO (**1 TODO**). Coverage includes stable identity, source-encoded and assigned attributes, replacement with mixed nodes, removal, stale-read fixes, ancestor/descendant mutations, detached-node state, owner documents, sibling relationships, Render-style state/head/resource/i18n/JSON-LD operations, repeated serialization, and SVG casing.

The full Utils suite reports **570 tests: 559 passed, 10 failed, 1 TODO**. The same ten DOM01.2 baseline failures remain: two MIME registry assertions, XML host replacement, shared MIME comparison, the missing URL Uploader checkout, local filesystem/HTTP fetch, and four `renderValue` tests. No parser, scanner, serializer, or migration test failed.

## Preliminary benchmark

The migrated runner reuses the DOM01.0.1 fixture and generated realistic, wide, deep, attribute-heavy, and text/raw profiles. It measures construction, tag/attribute/combined selection, repeated selection, attribute mutation, inner content read/replacement, element replacement, independent and nested updates, serialization, and selective/typical/extensive/repeated-document rendering-style workloads. Mutation workloads include final serialization and verify their output. The unmodified serialization case reparses the result and compares node structure. The full matrix and first-trial heap/RSS snapshots are in [`results/dom01.4-node26-linux-x64.json`](results/dom01.4-node26-linux-x64.json).

DOM01.0.1 used Node v26.15.0 with one warm-up and five trials without forced GC. DOM01.4 uses the same input generator, profiles, and trial counts, with explicit GC between samples outside the timed operations; the runtime and memory methodology difference should be considered when reading timing deltas. Selection-only cases are closest to operation-for-operation comparisons. DOM01.4 mutation timings include serialization and therefore do more work than the old handle-mutation-only measurements. Both versions’ end-to-end A/B/C/D workloads include final serialization.

Representative realistic 1,003-element results (median ms; min–max in parentheses):

| Operation | DOM01.0.1 | DOM01.4 | DOM01.4 throughput |
|---|---:|---:|---:|
| Construction | .001 (.001–.002) | 14.300 (13.090–15.876) | 69.93 runs/s |
| First tag selection | 9.734 (5.579–11.723) | .385 (.278–.459) | 2,598.37 runs/s |
| Attribute selection | 34.616 (26.082–53.179) | .706 (.469–4.842) | 1,417.05 runs/s |
| Combined selection | 5.665 (5.598–6.103) | .392 (.366–.420) | 2,554.17 runs/s |
| Three repeated selections | 24.405 (18.448–40.838) | .657 (.612–.901) | 1,521.16 runs/s |
| Unmodified serialization | .001 (.001–.002) | 3.807 (3.337–3.988) | 262.67 runs/s |
| Attribute update + serialization | .008 (.008–.037) | 3.923 (3.395–4.125) | 254.91 runs/s |
| Inner replacement + serialization | .007 (.007–.007) | 4.002 (3.565–11.647) | 249.87 runs/s |
| Element replacement + serialization | .006 (.006–.008) | 4.990 (4.510–5.523) | 200.40 runs/s |

The eager constructor now pays for parsing the complete input. On this 1k case, repeated selections are substantially faster because they traverse existing nodes instead of rescanning strings and calculating source bounds. Serialization now walks and emits the full structure; DOM01.0.1’s unmodified `toString()` returned its input string. Mutation comparisons likewise include final serialization only in DOM01.4.

End-to-end rendering-style results at each realistic input size (median ms / documents per second):

| Requested elements | Selective | Typical | Extensive | Five independent documents |
|---:|---:|---:|---:|---:|
| 100 | 8.708 / 114.84 | 7.790 / 128.37 | 3.652 / 273.82 | 20.700 / 241.55 |
| 1,000 | 29.311 / 34.12 | 22.769 / 43.92 | 20.534 / 48.70 | 119.551 / 41.82 |
| 10,000 | 210.477 / 4.75 | 238.320 / 4.20 | 181.699 / 5.50 | 958.984 / 5.21 |
| 50,000 | 898.570 / 1.11 | 906.494 / 1.10 | 835.157 / 1.20 | 4,301.377 / 1.16 |

At 1k, the DOM01.0.1 baselines were selective **5.711 ms / 175.10 documents/s**, typical **30.816 / 32.45**, extensive **22.479 / 44.49**, and five independent documents **28.205 / 177.27**. The selective and repeated-document paths pay the newly required eager parse cost; typical and extensive remain close while now completing structural mutations and serialization. All four workloads ran at each listed size; their min/max, p95, output bytes, and memory deltas are in the result JSON.

At 50,000 requested realistic elements, the document contains 50,003 elements and 75,005 total nodes (3,174,736 input/output bytes). Construction measured **574.596 ms**, first-tag selection **25.033 ms**, attribute selection **23.986 ms**, and unmodified serialization **198.474 ms**. For wide, attribute-heavy, and text/raw 50k inputs, construction medians were **539.867**, **822.078**, and **1,274.281 ms**; serialization medians were **156.259**, **355.054**, and **494.902 ms**. The text/raw profile contains 100,001 parsed elements, 175,001 total nodes, and 19,969,062 bytes; its fixture’s lexical counter includes apparent tags that are text.

The first-sample process deltas at 50k realistic were about **60.0 MB heap / 3.0 MB RSS** for construction and **29.8 MB heap / 31.7 MB RSS** for unmodified serialization. Attribute-heavy serialization reported **79.4 MB heap** (its RSS snapshot fell by 47.2 MB during that sample); text/raw construction reported **182.8 MB heap / 81.4 MB RSS**, and serialization **85.4 MB heap / 58.1 MB RSS**. These are process snapshots, not total allocations. During the full run, sampled process RSS peaked at approximately **1.2 GB**. For the 20-document retention snapshot, heap measured 332.6 MB before, 336.3 MB retained, and 28.3 MB after explicit GC; RSS measured 553.6 MB, 564.0 MB, and 475.5 MB at those points.

## Reproduction

```sh
node --test test/htmlParser.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js test/htmlScannerDom.test.js test/htmlSerializer.test.js
node --test
BENCH_TRIALS=5 BENCH_WARMUPS=1 BENCH_MAX_SIZE=50000 node --expose-gc bench/html-scanner.js > bench/results/dom01.4-node26-linux-x64.json
```

## CP01 recommendations

Use CP01 for controlled side-by-side runs with the exact same Node/runtime, GC mode, input fixtures, and workload outputs. Report eager construction separately from selection and full Render-style workloads. Include peak and retained memory, allocation/GC behavior, 50k feasibility, and correctness checks for structural equivalence. Keep parser recovery, context-sensitive fragments, entity decoding, SVG/MathML namespaces, and live collections as explicit compatibility dimensions when selecting future optimization targets.
