# DOM02.4 — Optimize persistent node initialization

## Scope and revisions

- Experimental baseline: `0fcb5d1a2489435cbb112f02a981dff410abc418` (DOM02.3), verified on local and remote `experiment/dom-compatibility` before changes.
- Original experimental baseline: `3a6d3f004ba3de627fb6091e035d8f6cc85070fb`.
- Initial eager parser: `c1f17b93f7f67a7d5bb586f2bff468ebeee18cc2`.
- `origin/dev` at verification: `d428497cdb2b3713bbffc7b49b9a9b220da9eb61`. It was not modified.

DOM02.4 changes only how `createElementNode()` defines its four own metadata properties. One `Object.defineProperties()` call is now four sequential `Object.defineProperty()` calls. The exact property values and descriptor flags stay the same. A regression test verifies the descriptors and HTML/SVG/template interface identities.

## Initialization inventory

- `HTMLNode` holds private node type/name, owner document, parent and sibling links, private child/element-child storage, and snapshot references. These are required for persistent identity and synchronous structural operations. The class and interface methods are already shared on prototypes.
- Text/comment data is stored in a module WeakMap, with source-encoded membership in a WeakSet. This preserves decoded reads and source-preserving serialization. A separate private-field diagnostic is described below; it was not promoted.
- Elements require own `tagName`, `localName`, namespace and prefix values with the existing descriptors. Optional attribute Maps remain lazy from DOM02.3. NamedNodeMap wrappers and Attr objects remain lazy.
- Documents retain source, metadata and their default Window interface. Fragments retain owner-document and child relationships. Templates require an inert content fragment, host/owner mappings, and an own `content` accessor. Shared interface prototypes and constants are configured once at module load.
- Parser construction already creates persistent nodes directly, attaches each node to its final parent, and avoids public collection snapshots. `parseOpenTag()` uses one temporary opening-tag record and creates attribute storage only when an attribute is present.

## Previous DOM02.3 findings

DOM02.3’s attribute-storage optimization remains in place. It removed per-element empty `HTMLAttributes` Maps and their private source-encoded Sets while retaining a stable mutable Map when `getInternalAttributes()` is called in its existing one-argument form. Its 10k attribute-free fixture showed roughly 10–12 MB less transient heap and about 7 MB less post-GC heap in the earlier controlled comparison. Descriptor changes were not measured then; they were deferred because property semantics had to remain unchanged.

## Controlled ablations

The new harness runs each variant in independent Node processes. It randomizes process order from a recorded seed, applies the same `--expose-gc` settings, warms each process, uses identical fixtures, checks structure and output SHA-256, and records each process’s trial distribution. This removes the strong within-process first/second-variant effect found in DOM02.3. Raw output includes process order, samples, medians, ranges, variability, heap and RSS.

### Per-instance property definitions — selected

Diagnostic change: replace one `Object.defineProperties(element, descriptorMap)` with four `Object.defineProperty()` calls. Five randomized process pairs were run, with ten parse/serialization trials per fixture in each process, six warmups, and 1k/10k fixtures for attribute-free, realistic, attribute-heavy, and template-heavy HTML. A separate detached-element benchmark used five trials per process.

Descriptor reflection and constructor checks matched. All candidate process outputs and tree shapes matched DOM02.3.

At 10,000 requested elements, parse medians in milliseconds (DOM02.3 / diagnostic) were:

| Fixture | DOM02.3 | Diagnostic | Change |
|---|---:|---:|---:|
| Attribute-free | 135.4 | 102.4 | -24.4% |
| Realistic | 96.6 | 85.7 | -11.3% |
| Attribute-heavy | 138.2 | 135.2 | -2.2% |
| Template-heavy | 422.8 | 357.2 | -15.5% |

At 1,000 elements, parse medians were 15.8/13.1 ms for attribute-free, 12.2/11.7 ms realistic, 15.1/15.3 ms attribute-heavy, and 47.9/41.4 ms template-heavy. For the 10k realistic fixture, serializer medians were 38.1/38.6 ms; for the 10k template fixture, 86.5/86.6 ms. Serialization did not show a consistent material change.

Independent node creation at 10,000 elements measured:

| Node setup | DOM02.3 median | Diagnostic median | Heap delta median |
|---|---:|---:|---:|
| Element, no attributes | 45.7 ms | 35.8 ms | 10.8 MB / 6.7 MB |
| Element, three attributes | 63.2 ms | 47.4 ms | 22.7 MB / 16.7 MB |

The property definitions have the same final own descriptors and values. The diagnostic consistently reduced node-construction time across the five process pairs, with the strongest gains at 10k nodes. It also reduced measured heap growth in this detached creation fixture.

There is a transient-memory tradeoff: the attribute-free 10k parse showed 27.6 MB transient heap on the diagnostic versus 14.1 MB on DOM02.3, while post-GC heap was effectively equal. Realistic and attribute-heavy parse transient heap was lower on the diagnostic, while template-heavy was higher. These values were sensitive to GC state. The change is accepted for the repeatable node-creation and parse-time gains, with the attribute-free transient-heap increase recorded as a material risk. A future profile should count natural collections without forced GC inside the timed interval.

Raw results: [descriptor ablation](results/dom02.4-descriptor-ablation-node26-linux-x64.json).

### Empty child arrays — rejected

Diagnostic change: keep empty element, document and fragment child storage on the shared frozen empty array, allocating private arrays on the first attachment. The detached implementation passed the focused DOM suites.

Four randomized independent process pairs used ten trials and six warmups for seven fixtures at 1k and 10k. There was no consistent parse-time benefit: at 10k, no-attribute changed by +0.4%, realistic by -9.3%, wide by -7.4%, deep by +2.8%, attribute-heavy by +3.0%, text/raw by -2.6%, and template-heavy by +12.3%. The no-attribute transient heap delta was about 0.5 MB; direct 10k no-attribute element creation varied and saved about 0.6 MB in that run. This was not a reliable enough improvement for the additional lazy-storage branches, so no child-array change was retained.

Raw results: [child-storage ablation](results/dom02.4-child-storage-ablation-node26-linux-x64.json).

### Character-data WeakMap/WeakSet — rejected

Diagnostic change: replace the module WeakMap and WeakSet entries with private fields on `HTMLCharacterData`, while keeping exported raw-data/source-encoded helpers and serialization behavior. The detached implementation passed the focused suites.

Three randomized process pairs used ten trials and six warmups. At 10k, text/raw parsing improved 10.0%, but transient heap increased from 25.4 MB to 30.7 MB. Deep parsing regressed 26.1%; template-heavy parsing regressed 11.4%; other cases were mixed. The evidence did not justify changing character-data storage.

Raw results: [character-data ablation](results/dom02.4-character-data-ablation-node26-linux-x64.json).

## Property and prototype behavior

The selected change preserves own `tagName`/`localName` descriptors as non-writable, enumerable, non-configurable properties, and `_namespaceURI`/`_prefix` as non-writable, non-enumerable, non-configurable properties. HTML, SVG and HTMLTemplateElement constructor/prototype identity remains unchanged. No per-instance closures, prototype layout, document ownership or Window interfaces changed.

## Structural regression

The DOM02.3-to-DOM02.4 comparison used pre-created 1,000-node contexts and ten trials. The legacy harness labels baseline/current DOM02.1/DOM02.2; those paths were the exact DOM02.3 worktree and the DOM02.4 candidate.

| Operation | DOM02.3 | DOM02.4 | Change |
|---|---:|---:|---:|
| Detached append at end | 3.193 ms | 0.862 ms | -73.0% |
| Cross-parent move | 6.614 ms | 3.150 ms | -52.4% |
| Single replacement | 10.992 ms | 7.051 ms | -35.9% |
| Batch append | 4.108 ms | 1.677 ms | -59.2% |
| Fragment insertion | 4.709 ms | 2.059 ms | -56.3% |

Mutation memory at 1,000 nodes was effectively unchanged for movement, ownership and snapshot retention. These initialization edits do not modify mutation code.

Raw results: [structural regression](results/dom02.4-structural-regression-node26-linux-x64.json) and [mutation memory](results/dom02.4-mutation-memory-node26-linux-x64.json).

## Render and profile results

The unchanged Render suite passed **24/24**. All five CP02 workload output hashes matched across original HTMLScanner, DOM02.3 and DOM02.4. Medians in milliseconds:

| Workload | Original scanner | DOM02.3 | DOM02.4 | Change vs DOM02.3 |
|---|---:|---:|---:|---:|
| Mixed plain HTML | 4.371 | 81.308 | 66.255 | -18.5% |
| Recursive includes | 2.563 | 10.881 | 9.856 | -9.4% |
| Database rendering | 1.319 | 3.118 | 3.004 | -3.6% |
| Translation/state replacement | 0.748 | 2.370 | 2.352 | -0.7% |
| Stylesheet/head updates | 4.959 | 44.260 | 40.750 | -7.9% |

DOM02.4 remained 2.3–15.2× slower than original HTMLScanner. The 2× target is not met.

A pooled CPU profile recorded 4,629 samples: garbage collector 30.9%, `parseHTML` 13.1%, `createElementNode` 9.3%, and `parseOpenTag` 4.4%. The benchmark explicitly calls GC between samples and pools the three revisions, so the GC percentage includes forced collection and is not a natural-GC rate. Parser construction remains the largest sampled application hotspot after GC.

Raw results and hashes: [Render workloads](results/dom02.4-render-node26-linux-x64.json). The CPU profile itself was diagnostic under `/tmp/dom024-cpuprofile` and was not committed.

## Validation

- Focused DOM, parser, serializer, HTMLScanner and shared attribute/document suites: **112 tests, 111 passed, 0 failed, 1 TODO**.
- Full Utils suite: **638 tests, 627 passed, 10 failed, 1 TODO**. The ten failures are the same documented baseline: two MIME registry reference cases, XML host replacement, shared MIME map, URL Uploader reference, native filesystem/HTTP binary reference, and four nested RenderValue cases. No new failure was observed. As in DOM02.3, `--test-force-exit` discovery varied across runs; the same ten failures remained.
- Render server suite: **24 passed, 0 failed**.
- `node --check` passed for the changed source and benchmark script. `git diff --check` passed.
- No consumers or unrelated Utils files changed; no dependencies were added.

## Reproduction

From the Utils repository root:

```sh
DOM24_PROFILES=no-attributes,realistic,attribute-heavy,template-heavy \
DOM24_PROCESS_RUNS=5 DOM24_TRIALS=10 DOM24_WARMUPS=6 \
DOM24_SIZES=1000,10000 DOM24_SEED=2406 \
  node bench/html-node-init-ablation.js /tmp/dom024-baseline /tmp/dom024-descriptor-ablation \
  > bench/results/dom02.4-descriptor-ablation-node26-linux-x64.json

DOM22_SIZES=1000 DOM22_TRIALS=10 \
DOM22_OPERATIONS=insertEnd,crossParentMove,singleReplacement,batchAppend,fragmentInsert \
  node --expose-gc bench/html-structural-mutation.js /tmp/dom024-baseline

node --test test/htmlDocumentCreation.test.js test/htmlAttributes.test.js \
  test/htmlParser.test.js test/htmlSerializer.test.js test/htmlStructuralMutation.test.js \
  test/htmlFragmentTemplate.test.js test/htmlContent.test.js test/htmlScanner.test.js \
  test/htmlScanner-regression.test.js test/htmlScannerDom.test.js test/htmlDocumentWindow.test.js
```

The five Render workload harness is `/tmp/dom22-render-workload.mjs`; the unchanged server tests were run from the isolated Render candidate with `node --test --test-force-exit test/server/*.test.js`.

## CP03 recommendation

Proceed to CP03 with separate profiles for parse construction, structural attachment, and serialization. Keep the descriptor change’s transient-heap tradeoff visible, and measure natural GC activity without forced collections in the timed parse interval. Do not expand the next checkpoint into selectors or consumer migration; the current evidence still points to parser and serializer work as the main distance from the 2× Render target.
