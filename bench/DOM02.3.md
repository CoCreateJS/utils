# DOM02.3 — Eager parser and node initialization

## Scope and decision

Previous experimental revision: `c4a41ef603559f53ce13354401840fd4f0570d25` (DOM02.2). The protected `origin/dev` revision remained `3a6d3f004ba3de627fb6091e035d8f6cc85070fb` during this work.

DOM02.3 defers creation of element attribute storage until the first attribute is parsed or written. An attribute-free element no longer retains an `HTMLAttributes` Map and its private source-encoded Set. Parsing stays eager and creates every persistent node and relationship. When the exported `getInternalAttributes(element)` helper is called with its existing one-argument form, it still returns a stable, mutable, per-element Map. The serializer requests a non-allocating empty view for read-only traversal.

This change is justified by repeatable heap reduction for a large attribute-free document. Parse latency and several broad fixture timings moved substantially with benchmark order and warmup; those timing deltas are recorded but are not claimed as a reliable general speedup. No property descriptor, prototype, node identity, child storage, or structural mutation architecture changed.

## Source review

- `src/modules/html/html-parser.js:180-224`: attribute reads use an empty internal view; `setAttribute()` creates per-element storage on first write; removing a missing attribute is allocation-free.
- `src/modules/html/html-parser.js:526-652`: existing `HTMLAttributes` retains source-entity tracking and lazy Attr-object creation. `getInternalAttributes()` still gives callers a stable Map; empty storage used by read-only internals is a frozen, immutable empty view.
- `src/modules/html/html-parser.js:1158-1175,1290-1300,1370-1425`: cloning and parsing preserve the same rule. Source attributes are all parsed eagerly and their order, duplicate handling, entity metadata, and namespace casing remain unchanged.
- `src/modules/html/html-serializer.js:124`: serialization traverses without forcing a Map allocation on an attribute-free element.
- `createElementNode()` still defines the same own `tagName`, `localName`, `_namespaceURI`, and `_prefix` descriptors. Template initialization still creates its inert fragment and own `content` getter. Those per-instance descriptors and template closures were retained because changing them would alter observable descriptors or reflection; no descriptor-only timing ablation justified that semantic risk.
- `parseHTML()` still copies `HTML_VOID_ELEMENTS` for each parse. The exported Set is mutable and parse options can add names, so this was left unchanged.
- `HTMLNode` still stores authoritative child/relationship state. Text and comment nodes still use their existing WeakMap/WeakSet metadata. No shared mutable authoritative state was introduced.

## Controlled attribute-storage ablation

The diagnostic change was first tested in `/tmp/dom023-ablation`, outside the production worktree. It removed per-element attribute Map/Set allocation until an attribute was seen, then was adjusted to retain stable mutable Maps for calls to the existing helper. Focused tests passed before promotion. The benchmark used Node `v26.15.0`, `--expose-gc`, ten to twelve measured trials, explicit GC before each sample, warmed variants, equivalent fixtures, tree shape checks, and serialized SHA-256 equality checks.

The same-revision control and reverse-order runs exposed a strong first/second-variant timing effect. At 10,000 requested elements in the no-attribute fixture (about 20,000 element nodes), parse medians ranged from a 1% difference to a 34% apparent reduction depending on variant order. That is not reliable enough to claim a parse-time gain. Attribute-heavy and template-heavy times also moved despite retaining attribute storage, confirming that the latency harness is sensitive to runtime order and GC state.

The memory result was consistent across orderings: transient heap growth fell by about 10–12 MB, and post-GC heap by about 7 MB, for the same no-attribute fixture. The broader matrix measured 25.6 MB versus 14.1 MB median transient heap growth for DOM02.2 and DOM02.3. A separate detached-node run at 10,000 attribute-free elements measured 15.3 MB versus 11.0 MB median heap growth. Creating elements with three attributes per node showed no comparable memory reduction, as expected.

Raw controlled results:

- [Forward-order ablation](results/dom02.3-attribute-lazy-forward-node26-linux-x64.json)
- [Reverse-order ablation](results/dom02.3-attribute-lazy-reverse-node26-linux-x64.json)
- The integrated matched matrix is [here](results/dom02.3-initialization-node26-linux-x64.json).

## Matched parsing and serialization matrix

The matrix used identical deterministic fixtures at 100, 1,000, and 10,000 requested elements; seven profiles covered attribute-free, realistic, wide, deep, attribute-heavy, text/raw-text, and template-heavy HTML. It used ten measured trials and four warmups. Structural counts and DOM02.2/DOM02.3 output hashes matched in all 21 fixture/size combinations.

At 10,000 requested elements, median parse milliseconds (DOM01.1 / DOM02.2 / DOM02.3) were:

| Fixture | DOM01.1 | DOM02.2 | DOM02.3 |
|---|---:|---:|---:|
| Attribute-free | 59.2 | 219.0 | 141.6 |
| Realistic | 69.4 | 168.7 | 99.8 |
| Wide | 65.8 | 182.7 | 100.6 |
| Deep | 54.6 | 127.0 | 81.4 |
| Attribute-heavy | 98.1 | 233.6 | 141.5 |
| Text/raw text | 103.4 | 291.0 | 226.2 |
| Template-heavy | 98.9 | 470.4 | 385.6 |

These medians are descriptive only: observed ranges and order controls were broad enough that they do not support claims of a uniform 18–45% parser improvement. The no-attribute retained-heap change is the reliable result. DOM02.1/DOM02.2/DOM02.3 output equivalence was checked within the matrix; the initial eager parser is a reference for cost, not a substitute for DOM02.2 compatibility.

For the realistic 1,000/10,000-element fixtures, serializer medians were 10.0/67.9 ms on DOM02.2 and 4.3/41.4 ms on DOM02.3. These also show order sensitivity and are not used as a standalone performance claim. The raw matrix contains min, max, mean, standard deviation, all samples, heap/RSS deltas, and parse-time GC observations.

Original HTMLScanner construction, first full object-criteria query, and unchanged `toString()` were measured at 100 and 1,000 elements only. At 1,000, medians were 0.01 ms, 39.56 ms, and 0.20 ms respectively. Larger full-query scanner runs were impractical in the earlier CP02 investigation and are not extrapolated here.

## Node creation and allocation profile

The integrated matrix creates 1,000 and 10,000 detached elements with zero or three attributes, text, comments, templates, and document/window environments. At 10,000 attribute-free elements, the observed creation median was 61.6 ms on DOM02.2 and 45.7 ms on DOM02.3, with median heap delta 15.3 MB and 11.0 MB. Because the node benchmark runs variants in a fixed sequence and other node kinds show obvious order noise, the timing is descriptive; the heap reduction agrees with the controlled parser ablation. The three-attribute case was 85.2/85.7 ms and 22.4/22.9 MB, showing no material change.

A pooled CPU profile of the five Render workloads recorded 5,561 samples: `parseHTML` 13.0%, `createElementNode` 10.4%, `parseOpenTag` 3.3%, and the garbage collector 30.6%. The profile includes explicit GC calls made by the benchmark and pools original, DOM02.2, and DOM02.3 executions, so it is hotspot context rather than workload-only attribution. The profile was diagnostic and is not committed as a raw artifact.

## Structural mutation regression

The DOM02.2-to-DOM02.3 run pre-created 1,000-node fixtures and used ten trials for the five representative operations below. The benchmark script labels its baseline/current columns DOM02.1/DOM02.2; in this run those paths were the exact DOM02.2 worktree and the DOM02.3 working tree.

| Operation | DOM02.2 median | DOM02.3 median | Change |
|---|---:|---:|---:|
| Detached append at end | 3.208 ms | 0.743 ms | -76.8% |
| Cross-parent move | 7.895 ms | 3.376 ms | -57.2% |
| Single replacement | 11.407 ms | 7.780 ms | -31.8% |
| Batch append | 4.832 ms | 2.055 ms | -57.5% |
| Populated fragment insertion | 4.296 ms | 2.027 ms | -52.8% |

These results are within the provisional 20% regression limit. A separate memory run repeated cross-parent movement, removal/reinsertion, cross-document ownership transfer, and retained snapshots at 1,000 nodes. Median transient and post-GC heap values were effectively equal between revisions; retained snapshots remain caller-held allocations.

Raw results: [structural regression](results/dom02.3-structural-regression-node26-linux-x64.json) and [mutation memory](results/dom02.3-mutation-memory-node26-linux-x64.json).

## Render comparison

The unchanged Render suite passed **24/24**. The five CP02 workloads were run with ten measured trials and three warmups. All three revisions produced identical output hashes. DOM02.2 is the baseline column below.

| Workload | Original scanner | DOM02.2 | DOM02.3 | DOM02.3 vs DOM02.2 |
|---|---:|---:|---:|---:|
| Mixed plain HTML | 3.971 ms | 78.658 ms | 70.518 ms | -10.3% |
| Recursive includes | 2.658 ms | 14.086 ms | 14.019 ms | -0.5% |
| Database rendering | 1.450 ms | 3.320 ms | 3.256 ms | -1.9% |
| Translation/state replacement | 0.763 ms | 2.329 ms | 2.251 ms | -3.4% |
| Stylesheet/head updates | 5.363 ms | 45.583 ms | 45.413 ms | -0.4% |

Render timing remained variable across runs. The exact-revision final comparison shows lower medians on all five workloads, from 0.4% to 10.3%; only the mixed plain HTML difference is clearly larger than small timing noise. The broader result does not establish a general Render latency gain. DOM02.3 remains 2.25–17.76× slower than the original scanner depending on workload. The near-term allocation objective is met, but the longer-term 2× Render target is not. Raw results and hashes are in [dom02.3-render-node26-linux-x64.json](results/dom02.3-render-node26-linux-x64.json).

## Validation

- Focused HTML/DOM/HTMLScanner/shared attribute suites: **110 passed, 0 failed, 1 TODO** (111 discovered).
- Full Utils suite: **631 tests, 620 passed, 10 failed, 1 TODO** in the final run. The ten failures match the documented baseline: two MIME registry reference cases, XML host replacement, shared MIME map, URL Uploader reference, native filesystem/HTTP binary reference, and four nested RenderValue cases. No new failure was observed. Test discovery varied by six cases across `--test-force-exit` runs, while the same ten named tests failed each time.
- Render server suite: **24 passed, 0 failed**.
- Structural mutation tests are included in the focused suites. All benchmark output hashes and shape checks passed.
- `node --check` passed for parser, serializer, and benchmark scripts. `git diff --check` passed.

## Reproduction

From the Utils repository:

```sh
DOM23_TRIALS=10 DOM23_WARMUPS=4 DOM23_SIZES=100,1000,10000 \
  node --expose-gc bench/html-initialization.js \
  /tmp/dom023-dom011 /tmp/dom023-dom022 "$PWD" /tmp/cp02-worktrees/dev \
  > bench/results/dom02.3-initialization-node26-linux-x64.json

DOM23_ABLATION_PROFILES=no-attributes,realistic \
DOM23_ABLATION_SIZES=1000,10000 DOM23_ABLATION_TRIALS=12 DOM23_ABLATION_WARMUPS=12 \
  node --expose-gc bench/html-parser-ablation.js /tmp/dom023-dom022 "$PWD"

DOM22_SIZES=1000 DOM22_TRIALS=10 \
DOM22_OPERATIONS=insertEnd,crossParentMove,singleReplacement,batchAppend,fragmentInsert \
  node --expose-gc bench/html-structural-mutation.js /tmp/dom023-dom022

node --test test/htmlStructuralMutation.test.js test/htmlFragmentTemplate.test.js \
  test/htmlContent.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js \
  test/htmlScannerDom.test.js test/htmlSerializer.test.js test/htmlParser.test.js \
  test/htmlDocumentCreation.test.js test/htmlDocumentWindow.test.js test/htmlAttributes.test.js
```

The Render workload harness used for the three-way comparison is `/tmp/dom22-render-workload.mjs`; the unchanged server suite was run from the isolated Render candidate with `node --test --test-force-exit test/server/*.test.js`.

## Completion

Only the experimental parser, its serializer integration, the attribute regression test, and DOM02.3 benchmark artifacts changed. Render, Elements, State, Evaluate, parent CoCreateJS, dependencies, and `origin/dev` were untouched. Existing untracked CP01/CP02 artifacts were preserved.
