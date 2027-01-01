# DOM02.2 — Incremental structural mutation

## 1. Scope and revisions

DOM02.2 extends the private mutable child arrays and cached frozen snapshots from DOM02.1 to single-node insertion, removal, movement, adoption detachment, and replacement. It preserves eager parsing and persistent node objects. Batch and fragment changes retain the validated whole-list path.

- Previous experimental revision: `2cec17dbd8abff4d86e1bbc03ca6f885696ae976` (DOM02.1).
- Protected `origin/dev` verified at `3a6d3f004ba3de627fb6091e035d8f6cc85070fb`.
- Matched baseline worktree: exact DOM02.1 revision above.
- Benchmark environment: Node v26.15.0, Linux x64, AMD EPYC 7571, two exposed CPUs; commands and raw samples are included below.

Production changes are limited to `src/modules/html/html-parser.js`. Tests and benchmark artifacts are in the existing Utils DOM structure. No consumer module, unrelated Utils functionality, dependency manifest, or parent repository was changed.

## 2. Shared mutation architecture

One private ordered child array and one private element-only array remain authoritative. Added module-private incremental insert and detach operations update array positions, parent pointers, adjacent sibling links, adjacent element-sibling links, and affected snapshot caches. The arrays still shift for arbitrary positions; no second tree or index structure was introduced.

Element-sibling pointers are maintained for every child node, including intervening text and comment nodes. Insertion or removal of an element updates the adjacent non-element run up to the nearest elements. Parser attachment shares the same relationship rules. Full replacement still validates the complete requested tree and is retained for large batches, fragment drains, and multi-node replacements.

Single-node insertion validates the parent, node type, reference membership, cycles, and document restrictions before detaching anything. A same-parent move that is already in place is a no-op and preserves snapshot identity. Otherwise it detaches the node from its source and inserts it at the target array index. Removal clears the removed node’s parent and external sibling links while preserving identity, descendants, and owner document. Cross-document insertion transfers ownership only when the owner changes; the existing iterative traversal includes nested template contents.

`replaceChild()` and legacy one-node `replaceNode()` reuse the incremental primitives. Empty legacy `outerHTML` replacement detaches directly. Document hierarchy validation constructs a proposed list only for document parents, where root and doctype constraints require checking the resulting sequence. Invalid operations leave both trees unchanged.

`childNodes` invalidates on every child-list change. `children` invalidates only when its element sequence changes. Retained snapshots remain frozen and unchanged. Internal traversal continues to access the authoritative arrays without materializing public snapshots.

## 3. Matched mutation performance

The raw matrix pre-created nodes and fixtures outside timed regions, interleaved DOM02.1 and DOM02.2, used explicit GC before each sample, and verified identities, child counts, endpoints, fragment drain, and ownership after each operation. It includes insertion at the beginning, middle, end, and arbitrary retained references; removal at beginning, middle, and end; same-parent rotation; cross-parent movement; single replacement; batch append and movement; fragment insertion and replacement; and deep cross-document ownership transfer.

Medians are milliseconds. Counts through 1,000 have ten trials; 5,000 has three; 10,000 has one and is a scale observation rather than a stable estimate. The single replacement rows were rerun after removing an unnecessary temporary full-list copy.

| Operation | Nodes | DOM02.1 | DOM02.2 | Trials |
|---|---:|---:|---:|---:|
| insert at beginning | 1,000 | 498.258 | 2.336 | 10 |
| insert at middle | 1,000 | 471.076 | 1.841 | 10 |
| arbitrary insertion | 1,000 | 489.781 | 1.800 | 10 |
| remove beginning | 1,000 | 179.450 | 2.394 | 10 |
| same-parent rotation | 1,000 | 309.742 | 4.408 | 10 |
| cross-parent movement | 1,000 | 568.804 | 2.797 | 10 |
| single replacement | 1,000 | 300.091 | 6.652 | 10 |
| insert at beginning | 10,000 | 62,657.393 | 82.941 | 1 |
| arbitrary insertion | 10,000 | 71,548.720 | 91.168 | 1 |
| insert at end (existing wide parent) | 10,000 | 33.878 | 4.402 | 1 |
| remove beginning | 10,000 | 15,093.075 | 114.670 | 1 |
| same-parent rotation | 10,000 | 31,630.061 | 225.527 | 1 |
| cross-parent movement | 10,000 | 66,058.990 | 122.126 | 1 |
| single replacement | 10,000 | 32,202.921 | 443.044 | 1 |

The matrix confirms the intended reduction in full-parent rebuilding. In CP02, individual cross-parent movement of 1,000 nodes was 377 ms versus 1.54 ms for batched movement. This matched DOM02.1 fixture reports 568.804 ms for repeated individual movement; DOM02.2 measures 2.797 ms. These fixtures are separate and should not be treated as one continuous ratio series.

The remaining repeated-operation cost is array shifting. Arbitrary insertion, removal, movement, and replacement each shift the affected suffix, so repeating them across a wide array remains O(n²) in total. At 10,000, repeated front removal took 114.670 ms, and repeated same-parent rotation took 225.527 ms. Element-child array insertion/removal also shifts that array. Runs of text/comments adjacent to an element edit require updating their element-sibling pointers. Detached tail append remains amortized O(1) excluding hierarchy checks.

## 4. Batch, fragments, eager parsing, and serialization

At 10,000 nodes, single-trial medians were:

| Operation | DOM02.1 | DOM02.2 |
|---|---:|---:|
| batch append | 28.070 ms | 13.812 ms |
| batch movement | 29.428 ms | 16.773 ms |
| populated fragment insertion | 26.488 ms | 10.988 ms |
| fragment replacement | 19.415 ms | 11.131 ms |

The five-thousand-node rows also favored DOM02.2. No tested batch or fragment case exceeded the provisional 20% regression tolerance.

The DOM02.1/DOM02.2 parser and serializer comparison used ten trials and two warmups per fixture, and the serialized bytes matched exactly.

| Elements | Parse DOM02.1 | Parse DOM02.2 | Serialize DOM02.1 | Serialize DOM02.2 |
|---:|---:|---:|---:|---:|
| 100 | 9.530 ms | 5.809 ms | 2.584 ms | 1.305 ms |
| 1,000 | 92.362 ms | 53.905 ms | 23.220 ms | 16.451 ms |
| 10,000 | 645.741 ms | 666.462 ms | 211.912 ms | 179.209 ms |

The 10,000-element parse result is about 3.2% slower, below the provisional 20% tolerance. Serialization was faster in these fixtures. Small-fixture timing varies substantially across trials and should be read with the raw spread, not as a general speed claim.

## 5. Memory observations

The separate memory run measured transient heap growth, post-GC heap delta, and RSS before, during, and after representative repeated movement, removal/reinsertion, deep cross-document ownership transfer, and retained-snapshot workloads. At 10,000 nodes, median transient heap growth for repeated cross-parent movement was 59.72 MB on DOM02.1 and 2.62 MB on DOM02.2. Repeated removal/reinsertion was 4.25 MB and 2.19 MB. Deep ownership transfer was 29.67 MB and 26.40 MB; ownership traversal remains necessary when documents differ.

Retaining all 10,000 public snapshots used about 410.45 MB transient heap growth and 382.03 MB post-GC heap delta on DOM02.1, versus 383.30 MB transient and 382.00 MB post-GC on DOM02.2. That retained memory consists of caller-held historical snapshots. RSS values varied independently of post-GC heap; they are reported in the raw JSON and are not used alone to infer leaks. No unintended post-GC retained growth was observed in movement or removal cases.

## 6. Regression and Render integration

- Focused DOM and HTMLScanner suites: **110 tests, 109 pass, 0 fail, 1 TODO**.
- Full Utils suite: **636 tests, 625 pass, 10 fail, 1 TODO**. All ten failures match the documented baseline: two MIME registry reference cases, XML host replacement, shared MIME map, URL Uploader reference, native filesystem/HTTP binary reference, and four nested RenderValue cases. No new failures were observed.
- Unchanged Render server suite: **24/24 pass**.
- All five Render workload hashes matched across original HTMLScanner, DOM02.1, and DOM02.2.

Three-way median latency in milliseconds (original / DOM02.1 / DOM02.2):

| Render workload | Original | DOM02.1 | DOM02.2 |
|---|---:|---:|---:|
| plain mixed 200 | 4.527 | 76.620 | 70.092 |
| recursive includes | 2.651 | 11.282 | 12.049 |
| database array | 1.322 | 3.085 | 3.095 |
| state/translation/replacement | 0.702 | 4.659 | 4.847 |
| stylesheet/head | 5.199 | 45.105 | 42.548 |

Compared with DOM02.1, the largest increase was 0.767 ms (6.8%) for recursive includes; other workloads changed by less than 6%. The table gives absolute and relative DOM02.2 differences against both references.

| Render workload | DOM02.2 vs original | DOM02.2 vs DOM02.1 |
|---|---:|---:|
| plain mixed 200 | +65.565 ms, 15.49x | -6.528 ms, -8.5% |
| recursive includes | +9.398 ms, 4.54x | +0.767 ms, +6.8% |
| database array | +1.773 ms, 2.34x | +0.010 ms, +0.3% |
| state/translation/replacement | +4.145 ms, 6.90x | +0.188 ms, +4.0% |
| stylesheet/head | +37.349 ms, 8.18x | -2.557 ms, -5.7% |

The broader Render latency gap from original HTMLScanner remains and is not resolved by structural mutation work.

Syntax checks passed for the parser and three benchmark scripts. `git diff --check` passed.

## 7. Reproduction

The benchmark baseline is a detached worktree at the exact DOM02.1 SHA:

```sh
git worktree add --detach /tmp/dom02.2-baseline 2cec17dbd8abff4d86e1bbc03ca6f885696ae976
ln -s /home/ubuntu/Dev/CoCreateJS/modules/utils/node_modules /tmp/dom02.2-baseline/node_modules
node --expose-gc bench/html-structural-mutation.js /tmp/dom02.2-baseline \
  > bench/results/dom02.2-structural-node26-linux-x64.json
node --expose-gc bench/html-mutation-memory.js /tmp/dom02.2-baseline \
  > bench/results/dom02.2-mutation-memory-node26-linux-x64.json
node --expose-gc bench/html-mutation-parse-serialization.js /tmp/dom02.2-baseline \
  > bench/results/dom02.2-parse-serialization-node26-linux-x64.json
node --test test/htmlStructuralMutation.test.js test/htmlFragmentTemplate.test.js \
  test/htmlContent.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js \
  test/htmlScannerDom.test.js test/htmlSerializer.test.js test/htmlParser.test.js \
  test/htmlDocumentCreation.test.js test/htmlDocumentWindow.test.js test/htmlAttributes.test.js
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references \
  node --test --test-force-exit
```

The Render server suite was run from the isolated Render candidate worktree with `node --test --test-force-exit test/server/*.test.js`. The three-way workload raw results and hashes are in `results/dom02.2-render-node26-linux-x64.json`.

## 8. Completion

DOM02.2 removes unnecessary complete-parent reconstruction for single-node structural edits while retaining array-shift costs for arbitrary positions and validated bulk operations for batches and fragments. Snapshot semantics, synchronous persistent identity, document hierarchy checks, cross-document ownership, and template ownership remain covered. No consuming components or unrelated Utils functionality changed.
