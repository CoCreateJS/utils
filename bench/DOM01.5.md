# DOM01.5 Native-compatible attribute collection

## Revisions and scope

- Previous experimental revision: `1156b83511f14294997c61775c469045d4cf131a` (`experiment/dom-compatibility`).
- Implementation and tests are in the working tree based on that revision. The commit SHA and remote check are recorded after commit below.
- Protected `dev` remains `3a6d3f004ba3de627fb6091e035d8f6cc85070fb`.
- No consuming module or Render source was changed.

## Implementation

The parser still eagerly parses each element's unique attribute names and raw values into the existing internal `HTMLAttributes extends Map`. Source-encoded names remain tracked by the same per-store Set. The authoritative maps now live in a `WeakMap`, separate from the public `element.attributes` property (`src/modules/html/html-parser.js:25–27,271–318,364–370,658–665`).

`element.attributes` lazily creates and caches one stable `HTMLNamedNodeMap` facade per element (`html-parser.js:72–80,320–362`). The facade implements `length`, numeric indexing through a Proxy, iteration, `item()`, and exact-name `getNamedItem()`. It exposes Attr objects rather than Map tuples and has no public `set`, `delete`, `clear`, `get`, or `has` Map methods.

Attr objects are allocated and cached only when an indexed, named, or iteration access asks for one. While attached, `value` and `nodeValue` read/write the authoritative Map; they do not store a second copy of the value. Repeated access returns the cached Attr identity. Removing an attribute detaches its cached Attr, preserving its last value and owner document; a later attribute with the same name receives a new Attr object (`html-parser.js:231–318`). Attribute additions and removals immediately change collection length, numeric indices, and iteration order.

The element methods `getAttribute`, `hasAttribute`, `setAttribute`, `removeAttribute`, and `getAttributes` now read or mutate internal storage directly (`html-parser.js:90–139`). `getAttributeAsync()` delegates to `getAttribute()` so the shared async value-transform API can operate on persistent nodes. The serializer consumes `getInternalAttributes()` directly and retains its source-entity flags without allocating public Attr objects (`html-serializer.js:1,110–120`). `html-scanner.js` needed no production changes because it uses the persistent node methods and returns those node objects.

HTML names are still normalized to lowercase during parsing and setAttribute; foreign-content source spelling is retained and newly added foreign attributes keep the requested spelling. `getNamedItem()` performs exact collection-name lookup, as NamedNodeMap does. The legacy element `getAttribute()` method keeps its existing case-folding behavior. Existing encoded source values still serialize without double-escaping; assigning through Attr clears source-encoded status and serializes the value as a logical write.

## Shared Utils and Render compatibility

The existing shared `valueHandler.js` was left unchanged. Its regex loop already consumes `length` plus numeric Attr records, and its raw getter already uses `getNamedItem()`. The public collection now satisfies both paths for persistent elements while browser `NamedNodeMap` and legacy plain-object branches remain intact.

Focused tests cover the collection's identity, Attr identity, indexed and named access, iteration, missing and empty entries, order, liveness, value mutation, removal and detachment, ownership, HTML/SVG casing, serializer consistency, entity preservation, and shared `transformValue`, `transformValueAsync`, `getValueAttribute(raw)`, `queryElements`, `getData`, and `getAttributes` callers (`test/htmlAttributes.test.js`).

Render was copied into `/tmp/dom01.5-render-verify-2027-01-01` and run against a copied candidate Utils package. Command:

```sh
cd /tmp/dom01.5-render-verify-2027-01-01
node --test test/server/*.test.js
```

Result: **24 passed, 0 failed**. This includes all four CP01.1 `value-replace` regressions. Render source in the workspace is unchanged.

Focused Utils suites:

```sh
node --test test/htmlAttributes.test.js test/htmlParser.test.js test/htmlSerializer.test.js \
  test/htmlScanner.test.js test/htmlScannerDom.test.js test/htmlScanner-regression.test.js \
  test/valueHandler.test.js test/queryElements.test.js test/dom-get-data-selection.test.js
```

Result: **74 passed, 0 failed, 1 existing TODO**.

The full discovery suite ran with the existing staged consumer fixtures, once at DOM01.4 and once at DOM01.5:

```sh
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references node --test --test-force-exit
```

DOM01.4: 570 tests, 559 passed, 10 failed, 1 TODO. DOM01.5: 576 tests, 565 passed, 10 failed, 1 TODO. The six added tests all pass. The same ten existing failures appeared at both revisions:

1. `registry preserves every original MIME mapping in both directions`
2. `registry has one record per MIME type and one MIME association per extension`
3. `File Server reference: XML host replacement`
4. `shared MIME map exactly matches the File server reference lookup`
5. `URL Uploader reference: fetch response, raw Base64, metadata, and server envelope`
6. `native filesystem writes and HTTP responses preserve the same binary file bytes`
7. `resolves nested curly values from the innermost expression outward`
8. `resolves data and AST placeholders without a node`
9. `escapes final string values without corrupting nested path evaluation`
10. `allows Render to provide its nested-scope value lookup`

No new full-suite failures were introduced. `fileContentCompatibility.test.js` needs staged sibling module sources; `/tmp/dom01.5-suite-references` supplies the available File sources for both revisions. The missing URL Uploader source and the other listed fixture failures reproduce identically. Browser validation was unavailable: no Chromium or Chrome executable is installed in this environment.

## Performance and memory

Raw benchmark records and environment are in [dom01.5-attribute-comparison-node26-linux-x64.json](results/dom01.5-attribute-comparison-node26-linux-x64.json). Both revisions used Node v26.15.0, Linux x64, and the same updated runners. The scanner comparison used five trials plus one warmup at 1k; parser used 15 trials plus two warmups with explicit GC before each timed parse; serializer used five trials plus one warmup. The memory scenario processed 50 documents and retained 20 per profile after explicitly enumerating every attribute, which intentionally materializes the public collections and Attrs.

### Eager parser medians

Milliseconds for 1k profiles, DOM01.4 → DOM01.5:

| Profile | DOM01.4 | DOM01.5 | Change |
|---|---:|---:|---:|
| Realistic | 14.868 | 16.846 | +13% |
| Wide | 14.021 | 10.605 | -24% |
| Deep | 12.797 | 9.076 | -29% |
| Attribute-heavy | 18.623 | 14.459 | -22% |
| Text/raw | 21.221 | 19.697 | -7% |

The parser benchmark times `parseHTML()` before inspecting the tree, so these timings do not include lazy collection or Attr creation. First measured heap deltas were similar between revisions: 1.85/1.86 MB realistic, 1.76/1.76 MB wide, 2.88/2.77 MB attribute-heavy, and 4.85/4.82 MB text/raw. The 1k scanner constructor medians varied more (realistic 10.436/11.552 ms; attribute-heavy 15.282/14.890 ms), so the isolated parser run is the better construction signal.

### Public collection costs

Milliseconds for 1k documents, DOM01.4 → DOM01.5:

| Operation | No attributes | Realistic | Attribute-heavy |
|---|---:|---:|---:|
| First collection access across elements | 0.057 → 2.412 | 0.152 → 2.315 | 0.251 → 2.449 |
| Enumerate all attributes as records | 0.313 → 3.831 | 1.246 → 7.232 | 2.750 → 12.633 |
| Named lookup | 0.007 → 0.006 | 0.248 → 1.870 | 0.247 → 1.939 |
| Add, update, remove one attribute per element | 1.608 → 2.220 | 1.877 → 2.467 | 3.250 → 3.032 |
| Unmodified scanner serialization | 1.221 → 1.480 | 3.633 → 3.286 | 6.394 → 5.927 |

First public collection access costs more because DOM01.5 creates one facade per accessed element. Enumeration also creates and caches Attr objects, which explains most of the time and heap increase. Named lookup's comparison includes the first collection and Attr creation for each selected element. Mutation and serialization are close; neither routes through Attr wrappers in the serializer.

Four full scanner workloads at 1k (milliseconds, DOM01.4 → DOM01.5) were: selective `14.757 → 19.884`, typical `19.676 → 26.208`, extensive `20.248 → 24.983`, and five repeated independent documents `83.398 → 111.621`. These are Render-like scanner workloads, not a wall-clock benchmark of the Render test suite. Small process-level medians are directional; the complete raw samples are preserved in the JSON artifact.

The memory probe deliberately enumerated every element's attributes. In a single 50-document run, throughput was 46.5/32.5 docs/s for no-attribute documents, 47.1/27.5 for realistic, and 39.4/32.7 for attribute-heavy. After retaining 20 such documents and forcing GC, heap use was 25.5/32.4 MB, 26.7/43.5 MB, and 34.7/59.8 MB respectively. After releasing documents and forcing GC, measured heap was 7.2/11.3 MB, 7.4/15.2 MB, and 8.3/16.9 MB. RSS remained high after release in both revisions. These single-run figures include process and allocator effects; they show the cost of materialized collection/Attr caches and are not a leak diagnosis.

The tradeoff is explicit: parse time stays broadly comparable, while first collection access and attribute iteration become more expensive and allocate more objects. That cost follows the requested stable collection and Attr identities. The lazy design keeps those objects unallocated for elements whose public collection is never accessed. No unrelated optimization was added.

## Remaining native DOM limits

The implemented subset does not include namespace-aware methods such as `getNamedItemNS`, `setNamedItemNS`, or `removeNamedItemNS`; `setNamedItem` and `removeNamedItem` are also absent. Namespace URIs and full SVG/MathML attribute integration remain deferred. The collection currently supports the requested read surface and live document-driven updates; mutation is performed through element methods or Attr `.value`/`.nodeValue`. The lightweight DOM still differs from a browser in HTML recovery, template content, document fragments, live child collections, and broader Document/Window interfaces as recorded in CP01.1.

## Commit and remote verification

The requested single commit is `DOM01.5 Establish native-compatible attribute collections`. Final commit SHA and verified `origin/experiment/dom-compatibility` SHA are added after commit and push.
