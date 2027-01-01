# DOM01.9 — Document fragments and template content

## Revision and scope

Previous experiment: `2fe7a89689b72f0cebba51dcdfb46815b1852ef4` (DOM01.8). At implementation start, both local and remote `experiment/dom-compatibility` matched that SHA. Protected `origin/dev` was and remains `3a6d3f004ba3de627fb6091e035d8f6cc85070fb`.

Added DocumentFragment as node type 11 within the existing `HTMLNode` model. Documents create fragments with `createDocumentFragment()`. Fragments share persistent child relationships, frozen collection snapshots, mutation methods, traversal, ownership, cloning, import/adopt, and serialization. Fragment insertion expands its children by identity, preserves order, empties the source fragment, validates the effective child list before detaching anything, and runs the shared destination relationship update once. When a fragment is combined with an explicit duplicate node argument, the final occurrence determines its position.

HTML namespace template elements own one persistent `content` DocumentFragment. Parsed template children are attached eagerly to that fragment; a template's ordinary children remain empty. Template innerHTML reads and writes content, outerHTML serializes content in place, and textContent remains based on the ordinary child collection. Cloning, importing, adoption, cross-document moves, namespaces, entities, and attributes retain the persistent model.

The content fragment owner document is a lightweight internal HTMLDocument allocated lazily and shared by templates belonging to the same document. It supplies the existing DOM creation and ownership behavior without a browsing context or defaultView. Nested templates use the corresponding inert owner document for their owner document. Scanner selection explicitly descends into template content to retain the legacy CoCreate selection contract; ordinary node traversal does not.

## Validation

| Check | Result |
| --- | ---: |
| Focused HTML, attribute, creation, content, scanner, parser, serializer, structural, and fragment/template suites | 90 passed, 0 failed, 1 existing TODO (91 total) |
| Full Utils suite, final run | 606 passed, 10 failed, 1 existing TODO (617 total) |
| Render server integration against the candidate Utils source | 24 passed, 0 failed |
| `git diff --check` | clean |

The full Utils failures are the same ten documented DOM01.5 environment/reference failures: two MIME registry/reference checks, XML host replacement, shared MIME reference, URL Uploader reference, native filesystem/HTTP, and four nested-curly RenderValue cases. No new failing test appeared. A prior full run in this work session discovered 610 tests; the final run discovered 617, so totals varied by seven between runs in addition to the two added fragment/template tests. Both runs had the same ten failing test names.

Chromium was not installed in the environment, so browser-native comparison was unavailable. The Render suite used an isolated staging Utils source tree; production Render source was not changed. The new scanner probe checks declarative attributes inside nested template content while confirming the template's ordinary child list stays empty.

## Performance

Measured on Node v26.15.0, Linux x64 with `--expose-gc`. The benchmark separates parsing, fragment creation/population, destination insertion, cloning, and serialization. There are three samples at 100 and 1,000 nodes. At 10,000 nodes, individual destination insertion is one sample because it takes tens of seconds; most other cases are one sample, and node creation records seven. Raw samples and heap/RSS snapshots are in [`results/dom01.9-fragment-template-node26-linux-x64.json`](results/dom01.9-fragment-template-node26-linux-x64.json).

| Operation | 100 | 1,000 | 10,000 |
| --- | ---: | ---: | ---: |
| Ordinary eager parse | 3.364 ms | 24.908 ms | 263.483 ms |
| Template-heavy eager parse | 7.587 ms | 87.491 ms | 1,037.219 ms |
| Create fragments | 0.232 ms | 0.848 ms | 5.412 ms |
| Populate fragment with a batch | 0.422 ms | 2.701 ms | 23.783 ms |
| Insert nodes individually into destination | 8.524 ms | 303.070 ms | 24,409.951 ms |
| Batched destination append | 0.394 ms | 2.845 ms | 22.098 ms |
| Insert populated fragment | 0.434 ms | 2.072 ms | 17.355 ms |
| Replace one child with populated fragment | 0.417 ms | 2.024 ms | 17.450 ms |
| Deep-clone fragment tree | 3.040 ms | 67.186 ms | 1,235.939 ms |
| Deep-clone template content | 10.086 ms | 125.503 ms | 733.973 ms |
| Serialize template | 1.557 ms | 25.662 ms | 106.926 ms |
| Serialize complete document | 1.324 ms | 17.971 ms | 115.109 ms |
| Process independent one-node documents | 8.088 ms | 86.436 ms | 356.431 ms |

In this 10,000-node run, inserting a populated fragment took about **1,407 times less** than individual destination insertion. Batched append took about **1,105 times less**. At 10,000 nodes, the DOM01.8 run measured 31,347 ms for individual append and 23.751 ms for batched append. The DOM01.9 matrix measured 24,410 ms and 22.098 ms respectively. These are one-run values and varied with workload order; the stable conclusion is the scaling difference between repeated snapshot rebuilds and one batched destination update.

The 10,000-node insertion memory snapshots showed about 14.3 MB heap growth and 26.4 MB RSS growth for individual insertion, versus about 4.0 MB heap and 0.39 MB RSS for batched append, and about 4.4 MB heap and 0.13 MB RSS for fragment insertion. These are transient process snapshots. The harness releases prepared contexts before its post-GC reading, so negative post-GC heap deltas include reclamation of the prepared trees and are not retained-memory estimates. Template-heavy parse retained substantially more heap during its operation than ordinary parsing, as expected for the additional content nodes and inert ownership records.

The matrix's 10,000-node `node_create_only` timing was 1,381 ms despite seven samples. A separate exact seven-sample workload in a fresh process measured 118.810 ms median on DOM01.8 and 136.362 ms on DOM01.9; sample ranges overlapped substantially (DOM01.8 107.255–208.236 ms, DOM01.9 68.425–156.318 ms). The discrepancy with the long matrix run remains unresolved and should be revisited in CP02 under controlled process and memory conditions. No speedup claim is made for isolated node creation.

## Compatibility limits

- Template parsing is eager, including nested templates, comments, raw text, RCDATA, SVG, MathML, entities, and CoCreate attributes. Complete WHATWG template insertion modes, malformed-markup recovery, and context-sensitive fragment parsing remain deferred.
- Template contents use the lightweight inert document described above; a complete browsing context and browser window behavior are outside this model.
- The legacy `HTMLScanner.querySelectorAll()` intentionally traverses template contents for Render compatibility. This differs from native document query behavior; the persistent DOM's ordinary child traversal still excludes template content.
- Live collections, CSS selectors, DocumentFragment `getElementById`, full namespace-aware attribute APIs, and the other DOM features listed as deferred in DOM01.9 were not added. The existing markup-based string `replaceWith()` contract is unchanged.

## Reproduction

```sh
node --test test/htmlFragmentTemplate.test.js test/htmlDocumentCreation.test.js test/htmlContent.test.js test/htmlParser.test.js test/htmlSerializer.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js test/htmlScannerDom.test.js test/htmlAttributes.test.js test/htmlStructuralMutation.test.js
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references timeout 50s node --test --test-force-exit
node --expose-gc bench/html-fragment-template.js
```

For Render integration, copy the candidate `src/` into the isolated Utils staging tree linked by `/tmp/dom01.5-render-verify-2027-01-01`, then run `node --test test/server/*.test.js` from that Render checkout.
