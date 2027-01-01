# DOM01.2 persistent node model

## Node model

DOM01.2 reuses each node allocated by DOM01.1's eager parser. There is no second tree, adapter wrapper, lazy node creation, or public node factory. The parser's `HTMLNode` is the common node base; internal CharacterData, DocumentType, and Document subclasses add only their applicable data and document properties.

The nodes expose native-named `nodeType`, `nodeName`, `nodeValue`, element `tagName`/`localName`, `data`, `length`, `ownerDocument`, `isConnected`, `getRootNode()`, and the requested parent, child, sibling, and count properties. The parser attaches one set of node objects and stores direct parent/owner and sibling references. Element-only child arrays are finalized with child arrays when their parent closes. Arrays are frozen and stable after parsing; repeated access returns the same collection and same node objects.

`documentElement` resolves to the first element child. `head` and `body` resolve only as direct children of an existing `<html>` root. No implied document structure is added. For fragment input, `documentElement` is the first top-level element, while `head` and `body` remain null unless that root is `<html>` with those direct children. `getRootNode()` has no shadow-root behavior; its options do not change the result in this model.

## Differences still deferred

- `childNodes` and `children` are frozen arrays, not live `NodeList`/`HTMLCollection` objects. They cannot be structurally changed in this phase.
- `attributes` remains the parser's insertion-ordered `Map`, not a live `NamedNodeMap`.
- Foreign element spelling is retained, but namespaces, foreign attribute casing, and HTML integration points are not implemented.
- Template contents remain ordinary child nodes rather than a `DocumentFragment` exposed by `template.content`.
- There is no public window, creation API, structural mutation, event model, layout, element `textContent`, selector API, or serialization.
- Text and comment `data`/`nodeValue` assignments update the same node synchronously. Entity references stay encoded as DOM01.1 established; there is no entity decoding.
- `isConnected` is derived from the root being a Document. Parsed nodes are connected; detached-node mutation behavior remains for a later phase.

## Tests and regression

The parser suite passes **15/15**. Combined parser, HTMLScanner, and DOM01.0.1 scanner regression suites pass **25**, fail **0**, with the prior HTMLScanner TODO preserved (**1 TODO**).

The full Utils suite reports **552 tests: 541 passed, 10 failed, 0 skipped**. The same ten baseline failures remain: two MIME registry assertions, XML host replacement, a shared MIME comparison, a missing URL Uploader checkout, a local filesystem/HTTP fetch failure, and four `renderValue` tests. No new failures were introduced.

## Parsing performance comparison

Raw results and traversal trials are in `bench/results/dom01.2-node26-linux-x64.json`. Parsing uses the same five generated profiles, fixture generator, one warm-up, five measured trials, and Node `perf_hooks` method as DOM01.1 (`bench/results/dom01.1-node26-linux-x64.json`). Both runs used Node `v26.15.0`, Linux x64, AMD EPYC 7571, and two logical CPUs; explicit GC was off. The timer covers `parseHTML()` only. The p95 of five trials equals the maximum. Per-case heap/RSS deltas are first-measured process snapshots and may be distorted by automatic GC.

| Profile | Requested | Elements | Total nodes | Attributes | Bytes | Depth | DOM01.1 median ms | DOM01.2 median ms | Change |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| realistic | 100 | 103 | 155 | 245 | 6,186 | 5 | 1.112 | 2.261 | +103.3% |
| realistic | 1,000 | 1,003 | 1,505 | 2,495 | 62,577 | 5 | 6.475 | 10.558 | +63.1% |
| realistic | 10,000 | 10,003 | 15,005 | 24,995 | 631,041 | 5 | 52.834 | 112.207 | +112.4% |
| realistic | 50,000 | 50,003 | 75,005 | 124,995 | 3,174,736 | 5 | 364.919 | 591.477 | +62.1% |
| wide | 100 | 103 | 155 | 196 | 5,043 | 5 | .474 | 1.074 | +126.6% |
| wide | 1,000 | 1,003 | 1,505 | 1,996 | 50,994 | 5 | 3.329 | 8.859 | +166.1% |
| wide | 10,000 | 10,003 | 15,005 | 19,996 | 515,058 | 5 | 41.000 | 85.211 | +107.8% |
| wide | 50,000 | 50,003 | 75,005 | 99,996 | 2,594,753 | 5 | 259.235 | 489.504 | +88.8% |
| deep | 100 | 100 | 102 | 99 | 3,581 | 100 | .321 | .798 | +148.6% |
| deep | 1,000 | 1,000 | 1,002 | 999 | 35,981 | 1,000 | 2.762 | 7.372 | +166.9% |
| deep | 10,000 | 10,000 | 10,002 | 9,999 | 359,981 | 10,000 | 29.428 | 66.257 | +125.1% |
| deep | 50,000 | 50,000 | 50,002 | 49,999 | 1,799,981 | 50,000 | 239.760 | 434.748 | +81.3% |
| attribute-heavy | 100 | 103 | 155 | 637 | 12,036 | 5 | .968 | 1.757 | +81.5% |
| attribute-heavy | 1,000 | 1,003 | 1,505 | 6,487 | 122,193 | 5 | 9.466 | 16.732 | +76.8% |
| attribute-heavy | 10,000 | 10,003 | 15,005 | 64,987 | 1,228,452 | 5 | 122.819 | 131.670 | +7.2% |
| attribute-heavy | 50,000 | 50,003 | 75,005 | 324,987 | 6,162,235 | 5 | 518.366 | 717.313 | +38.4% |
| text/raw | 100 | 201 | 351 | 196 | 39,102 | 6 | .644 | 1.518 | +135.7% |
| text/raw | 1,000 | 2,001 | 3,501 | 1,996 | 397,803 | 6 | 8.002 | 16.540 | +106.7% |
| text/raw | 10,000 | 20,001 | 35,001 | 19,996 | 3,989,367 | 6 | 96.733 | 185.226 | +91.5% |
| text/raw | 50,000 | 100,001 | 175,001 | 99,996 | 19,969,062 | 6 | 591.670 | 1,065.698 | +80.1% |
| comprehensive fixture | — | 83 | 177 | 105 | 3,786 | 9 | .798 | 2.241 | +180.8% |

The native relationship model adds measurable parsing cost, generally 38–167% in these trials. The largest relative changes are in small and deep inputs, where object/link setup dominates. This is the direct eager parser cost; DOM01.1's old construction number is not used because it measured a different parser stage. Correctness and stable references remain the priority for this model.

## Traversal performance

The same parsed document was reused within each traversal case. Timings include the traversal or property-access loop, not parsing. Representative realistic 1,003-element results (median; min–max ms):

| Operation | Median ms | Min–max ms |
|---|---:|---:|
| Complete `childNodes` traversal | .246 | .227–.253 |
| Element-only `children` traversal | .171 | .165–.175 |
| Parent reference access over all nodes | .060 | .053–.068 |
| Previous/next sibling access over all nodes | .177 | .157–.191 |
| Three repeated complete traversals | .667 | .657–.810 |
| Text-node enumeration | .253 | .244–.287 |

The result JSON records those operations for every profile and size. The comprehensive 83-element fixture measured .023 ms complete traversal, .012 ms element-only traversal, .006 ms parent access, .057 ms sibling access, .064 ms for three complete traversals, and .024 ms for text-node enumeration.

## Memory notes

The result JSON records heap and RSS deltas for every parse sample. Examples vary with GC and runtime allocation history: at realistic 50,003 elements the first measured deltas were about 36.6 MB heap and 48.4 MB RSS; at attribute-heavy 50,003 elements, about 56.7 MB heap and 6.8 MB RSS. Negative deltas occurred in some large cases, confirming that these are noisy process snapshots rather than exact allocations. No forced GC or isolated subprocess was used.

## Reproduction

```sh
node --test test/htmlParser.test.js
node --test test/htmlParser.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js
node --test
PARSER_TRIALS=5 PARSER_WARMUPS=1 PARSER_MAX_SIZE=50000 node bench/html-parser.js
```

## DOM01.3 considerations

Keep these same node objects as the targets of future APIs. Before structural mutation, specify how stable frozen collections transition to live collections, and how insertion/removal updates child arrays, element-only arrays, sibling links, owner documents, and connectedness without replacing node objects. Establish text/attribute logical-value and serialization rules together so entity spellings cannot be double-decoded or double-encoded. Template fragments, namespace-aware foreign parsing, and browser-style recovery need explicit compatibility choices before being layered onto this model.
