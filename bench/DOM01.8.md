# DOM01.8 — Native structural mutation APIs

## Scope

Implemented Node structural methods (`appendChild`, `insertBefore`, `removeChild`, `replaceChild`), ParentNode and ChildNode convenience methods, persistent subtree cloning, and document `importNode`/`adoptNode`. Node arguments move by identity without serialization or reparsing. String arguments to variadic methods become text nodes. The existing `replaceWith(string)` markup behavior remains intact.

Mutation checks cover node type, reference membership, cycles, document child rules, and ownership changes. Batched moves remove nodes from each source parent as a group and update the destination once. Deep cloning and owner-document reassignment use iterative traversal.

## Validation

| Check | Result |
| --- | ---: |
| Focused Utils HTML suites (structural mutation, creation, content, parser, serializer, scanner, regression, DOM, attributes) | 76 passed, 0 failed, 1 existing TODO |
| Full Utils suite (`COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references timeout 50s node --test --test-force-exit`) | 580 passed, 10 failed, 1 existing TODO (591 total) |
| Render server integration using the candidate Utils source | 24 passed, 0 failed |
| `git diff --check` | clean |

The ten full-suite failures match the previously documented DOM01.5 environment/reference failures: two MIME registry/reference tests, XML host replacement, shared MIME reference, URL Uploader reference, native fs/HTTP, and four nested-curly RenderValue tests. Full-suite aggregate totals varied between runs under `--test-force-exit`; the listed totals are from the final run. Chromium was unavailable in this environment, so no browser-native comparison was run.

## Performance

Measured on Node v26.15.0, Linux x64, with `--expose-gc`. The benchmark uses three trials for 100 and 1,000 nodes and one trial for 10,000-node cases. Timings are milliseconds; the benchmark JSON includes all cases and noisy heap/RSS observations.

| Operation | 100 | 1,000 | 10,000 |
| --- | ---: | ---: | ---: |
| Repeated individual append | 8.434 | 251.373 | 31,347.257 |
| Batched append | 0.276 | 1.827 | 23.751 |
| Same-parent move | 0.242 | 1.642 | 22.514 |
| Cross-parent batch move | 0.344 | 3.086 | 43.706 |
| Batched removal of all children | 0.086 | 0.360 | 1.200 |
| Deep clone, attribute-heavy sibling tree | 2.222 | 15.264 | 270.110 |
| Import attribute-heavy subtree | 2.353 | 16.366 | 248.826 |
| Adopt attribute-heavy subtree | 0.357 | 1.755 | 22.353 |
| Serialize attribute-heavy tree | 1.251 | 25.401 | 145.560 |
| Build and serialize programmatic tree | 2.227 | 11.359 | 149.133 |

Batched append is about 1,320 times faster than repeated append at 10,000 nodes in this run. The repeated path has quadratic behavior because every individual persistent mutation makes a new child-list snapshot. Callers building a large sibling list should use `append(...nodes)` or another batched operation. Clone/import/adopt and batch mutation results scale with the affected tree size. A 3,000-level deep clone plus serialization measured 360.422 ms.

The DOM01.7 benchmark recorded 2,433.069 ms for its 10,000-item `render_like_creation_serialization` workload. The DOM01.8 harness's similar detached create/textContent/serialize loop measured 382.800 ms in its 10,000-item run, while a separate direct five-sample run had a 184.605 ms median. A five-trial run in the older creation harness measured 2,718.362 ms. These harness runs disagree substantially, so they are recorded as workload evidence rather than a reliable speedup claim. The exact direct-loop samples were 184.508, 202.054, 157.792, 184.605, and 264.701 ms.

Memory deltas in the JSON are snapshots around individual operations and include GC/runtime noise. They are not retained-memory estimates.

## Compatibility boundaries

This change supports the node types and document constraints represented by the persistent HTML model. It does not add DocumentFragment, live collections, a full browser namespace-aware attribute model, or full template-content behavior. `replaceWith(string)` deliberately retains the project’s existing markup semantics.

## Reproduction

```sh
node --test test/htmlStructuralMutation.test.js test/htmlDocumentCreation.test.js test/htmlContent.test.js test/htmlParser.test.js test/htmlSerializer.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js test/htmlScannerDom.test.js test/htmlAttributes.test.js
node --test --test-force-exit
node --expose-gc bench/html-structural-mutation.js
```

Raw benchmark output: [`results/dom01.8-structural-node26-linux-x64.json`](results/dom01.8-structural-node26-linux-x64.json).
