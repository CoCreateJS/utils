# DOM03.5 — Foundational namespace-aware DOM APIs

## Implementation

DOM03.4 stored attributes by qualified name, with the logical value as the Map value and namespace metadata as an optional side record. That cannot represent two attributes with the same qualified name in different namespaces. DOM03.5 uses one authoritative expanded-name Map per element: null-namespace names use their qualified name as the key, and namespaced attributes use a serialized `(namespaceURI, localName)` key. Each Map value is a compact attribute record containing its current qualified name, logical/raw value and source-reference state. Namespace, local-name and prefix fields are stored only when they differ from the null-namespace defaults. Public Attr instances are cached weakly by record and remain stable while the owning element retains that record.

Ordered qualified-name and local-name indexes are created only when two different expanded-name records collide by qualified name or local name. Namespace-aware lookup uses the authoritative expanded-name Map directly. Elements with non-colliding namespace attributes use an ordered scan for qname/local-name lookup; attribute-free elements allocate no attribute store, and ordinary attributes do not allocate secondary indexes. Chromium showed that ordinary `setAttribute()` can update the first same-local-name Attr after namespace operations have changed its prefix, while `getAttribute()` and NamedNodeMap qname lookup still follow qualified names. The collision-only indexes preserve that behavior and the attribute's existing collection position.

The implementation adds `Document.createAttributeNS()`, Element namespace-aware value and Attr-node operations, namespace-aware NamedNodeMap lookup/set/removal, and Document/Element `getElementsByTagNameNS()` snapshots. It reuses namespace validation, ownership and node factories. Empty namespaces normalize to null, local-name comparisons are case-sensitive, and Symbol arguments fail DOMString conversion with TypeError. Attr replacement, prefix changes, removal/reinsertion, cloning, importing and adoption preserve expanded-name identity and ownership rules.

Serialization iterates the authoritative records, so duplicate qualified names in distinct namespaces are retained. It serializes element prefixes and changed Attr prefixes while escaping logical values. It does not synthesize namespace declarations or provide XMLSerializer. Cloning copies namespace and source-reference metadata; adoption and cross-document Attr insertion update ownerDocument. Template content remains outside ordinary document lookup, including after clone/import.

## Validation

- Previous experimental revision: `e609e8077409ecc5285bc81bf4a5b92730d8dd48` (DOM03.4). Original experimental baseline: `3a6d3f004ba3de627fb6091e035d8f6cc85070fb`.
- Protected `origin/dev` recorded as `d428497cdb2b3713bbffc7b49b9a9b220da9eb61`.
- Environment: Node.js v26.15.0, Linux x64. Chromium: Google Chrome for Testing 161.0.8219.4.
- Chromium-backed namespace tests cover Attr construction and validation, empty/null and XML/XMLNS namespaces, same-qname namespace collisions, prefix changes, ordinary/namespace operation sequences, Attr identity and ownership, collection order/errors, wildcards, snapshots, template boundaries, serialization, clone/import/adopt, literal assignments and parsed character references.
- HTML focused suites, full Utils comparison and Render integration results are recorded below after the final exact-revision run.
- Render workloads include the established five fixtures. Raw timing samples and output hashes are in the machine-readable result.

## Performance and memory

`bench/html-namespace-apis.js` compares the exact DOM03.4 worktree with DOM03.5 using one warmup and three measured samples. It covers 100, 1,000 and 10,000 elements across attribute-free HTML, ordinary HTML attributes, 12-attribute-heavy HTML, SVG, MathML, mixed namespaces, and SVG elements carrying XLink/XML attributes plus programmatically added custom namespace collisions. Timed operations include eager parsing, ordinary reads/writes, namespace reads/writes, Attr enumeration, ordinary and namespace-aware element lookup, and serialization. The namespace-aware API is absent from DOM03.4, so those operation timings are reported for DOM03.5 only.

The first implementation pass showed a substantial ordinary attribute lookup/write slowdown and extra allocation from eager per-element secondary maps. Those were removed by making the indexes lazy and using direct expanded-name keys for ordinary attributes. The record shape was also compacted so ordinary records derive null namespace, local name and prefix defaults instead of storing duplicate fields. Final matched timings and live-document post-GC heap samples are summarized here:

At 10,000 elements, ordinary HTML parsing measured 132.94 ms on DOM03.4 and 145.37 ms on DOM03.5. Repeated 25,000 ordinary reads measured 6.65 and 6.34 ms; 5,000 writes measured 1.42 and 2.11 ms. The 12-attribute-heavy fixture measured 228.60 ms and 404.90 ms for parsing, with 6.78 and 6.61 ms for reads and 1.37 and 1.95 ms for writes. This leaves a material parse cost for highly attribute-dense input: the candidate is about 1.77× slower there, although the ordinary two-attribute HTML fixture is about 9% slower and ordinary read time is comparable. This is reported as a remaining tradeoff of storing persistent per-attribute namespace/value records.

For the namespace-heavy SVG fixture, 10,000-element parsing measured 127.47 ms and 282.08 ms. The collision-only indexes kept 10,000-element post-GC live-document heap at 10.85 MiB in the candidate versus 12.60 MiB in DOM03.4. For 12-attribute-heavy HTML, retained heap measured 20.40 MiB versus 17.57 MiB; attribute-free retained heap was 11.47 MiB in both. Namespace-aware timings are candidate-only because DOM03.4 does not expose those APIs. For the namespace-heavy case, 25,000 namespace reads measured 20.74 ms and 5,000 writes 7.13 ms. These three-sample medians are directional; the JSON preserves every sample and all sizes.

The raw 21 profile/size timing rows and 42 profile/size/revision heap rows, plus five Render workload records and hashes, are in [dom03.5-node26-linux-x64.json](results/dom03.5-node26-linux-x64.json). Heap figures are sampled `heapUsed` deltas; they are not allocation-profiler peaks.

## Regression and consumer results

The final focused HTML suites passed **152 tests, 0 failed, 1 existing TODO**. The `htmlNamespaceApis` suite has six tests, including Chromium 161 comparisons for prefix/qname collision behavior and validation/conversion errors.

The full Utils suite on DOM03.5 had **679 tests: 555 passed, 123 failed, 1 TODO**. The exact DOM03.4 worktree had **673 tests: 549 passed, 123 failed, 1 TODO**. Failure-name sets were identical: **0 candidate-only failures**. The shared failures include two stale MIME-registry expectations and external File reference cases. Both runs used `COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references` with File checkout revision `582c26c9af02719e2e21dde0f73974be0bfc71cf`; the reference directory supplies `client.js`, `http.js` and `server.js`, while `url.js` is unavailable.

The unchanged Render server suite passed **24/24** on Render revision `14da4dc18653cd7c0d892ed6d2a0a16bc73f450e`. All five established workload hashes match across original HTMLScanner, DOM03.4 and DOM03.5: `plain_mixed_200`, `recursive_includes`, `database_array`, `state_translation_replace` and `stylesheet_head`. No Render source was modified. Syntax checks for the parser, serializer and benchmark passed; `git diff --check` passed.

No Render or other consuming source was changed. The parent workspace's existing dirty state and the untracked CP01–CP03 artifacts were preserved. CSS selectors, CSS namespace-prefix resolution, live collections, XML parsing/serialization and full WHATWG tree construction remain outside scope.

## Reproduction

```sh
# From the Utils worktree; baseline is the exact DOM03.4 revision.
git worktree add --detach /tmp/dom035-baseline e609e8077409ecc5285bc81bf4a5b92730d8dd48
ln -s /home/ubuntu/Dev/CoCreateJS/modules/utils/node_modules /tmp/dom035-baseline/node_modules
DOM035_WARMUPS=1 DOM035_TRIALS=3 node --expose-gc bench/html-namespace-apis.js /tmp/dom035-baseline /home/ubuntu/Dev/CoCreateJS/modules/utils
node --test test/html*.test.js
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references node --test --test-force-exit
# From /home/ubuntu/Dev/CoCreateJS/modules/render
node --test --test-force-exit test/server/*.test.js
node --check src/modules/html/html-parser.js
node --check src/modules/html/html-serializer.js
git diff --check
```
