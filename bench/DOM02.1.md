# DOM02.1 — Efficient child storage and detached append

## Summary

DOM02.1 replaces exposed/frozen child backing arrays with private mutable arrays and lazily cached frozen snapshots. Same-document detached tail insertion now updates only the appended node and the prior tail, eliminating repeated full-parent reconstruction for ordinary individual appends. The implementation retains eager parsing, persistent node identity, synchronous updates, and the validated general mutation path.

The focused suites pass. The full Utils suite adds four DOM tests and retains the same ten documented baseline failures. Render remains 24/24, with byte-identical output in all five comparison workloads. Ordinary 10,000-node append is 2.469 ms median (10 trials), down from 23,284.851 ms. Snapshot reads after every append add expected materialization cost; retaining all snapshots also retains their historical arrays.

## Revisions and scope

- Previous experimental revision: `b1d0eb7087e169b90b93d8b8addaf0ac16ca1c52` (DOM01.10).
- Protected `origin/dev` at validation start: `3a6d3f004ba3de627fb6091e035d8f6cc85070fb`.
- Candidate source revision for the raw run: working tree based on DOM01.10; the final commit SHA is recorded in the raw JSON after commit.
- Only the experimental Utils DOM implementation, its regression test, and DOM02.1 benchmark/report artifacts are in scope. No consumer module or unrelated Utils functionality was changed.

## Implementation

`HTMLNode` owns one private ordered `#childNodes` array and one private element-only `#children` array. These remain the authoritative stores; no wrappers or parallel tree were added. Public `childNodes` and `children` getters create a frozen copy only on first access after invalidation, then return the same object until the relevant collection changes. Previously returned snapshots are independent and retain their old contents.

Appending any node invalidates `childNodes`; appending an element also invalidates `children`. General replacement invalidates both. Module-local internal access symbols let parser and mutation code use the backing arrays without materializing public snapshots. Scanner and serializer traversal use sibling links; serialization of children no longer asks for a public snapshot.

The shared attachment primitive appends to the authoritative arrays and updates parent, owner, previous/next sibling, and previous/next element-sibling links. `appendChild`, `insertBefore(node, null)`, and one-node `append(node)` use the fast path when the node is detached and belongs to the same document. Applicable hierarchy restrictions are still checked. Cross-document insertion, connected moves, fragments, and non-tail or multi-node changes continue through the validated general path.

Ordinary detached append is amortized O(1), excluding hierarchy validation. The prior implementation copied/revalidated and rewrote relationships over the growing parent, making repeated appends quadratic. Reading either public snapshot copies O(n) elements at that read; reading after every append is therefore quadratic in total, and retaining every snapshot deliberately retains O(n²) references. Batch append and populated-fragment insertion remain linear in the inserted nodes.

## Controlled insertion benchmarks

Node creation was outside the timed interval. DOM01.10 and DOM02.1 were interleaved with deterministic inputs, output/order checks, explicit GC, and the same harness. Medians below are milliseconds; trial counts are shown in parentheses.

| Operation / snapshot access | Count | DOM01.10 | DOM02.1 |
|---|---:|---:|---:|
| appendChild, none | 1,000 | 256.215 (10) | 1.920 (10) |
| appendChild, none | 10,000 | 23,284.851 (10) | 2.469 (10) |
| appendChild, every 100, discard | 10,000 | 23,352.437 (3) | 5.034 (3) |
| appendChild, every 100, retain | 10,000 | 23,206.887 (3) | 4.910 (3) |
| appendChild, every append, discard | 10,000 | 22,763.912 (3) | 132.026 (3) |
| appendChild, every append, retain | 10,000 | 26,307.508 (3) | 1,564.870 (3) |
| insertBefore(node, null), none | 10,000 | 24,478.554 (3) | 2.811 (3) |
| append(node), none | 10,000 | 25,247.746 (3) | 2.845 (3) |
| append(...nodes), batch | 10,000 | 21.471 (10) | 5.754 (10) |
| fragment population by individual appendChild | 10,000 | 22,998.341 (3) | 3.123 (3) |
| populated fragment insertion | 10,000 | 18.660 (10) | 5.310 (10) |

No-snapshot append scales from 1,000 to 10,000 by 1.29x, satisfying both provisional targets. The no-snapshot candidate is about 9,430x faster at 10,000. Candidate batch append and populated fragment insertion are faster than baseline in this run, within the provisional 20% non-regression tolerance. At 5,000, no-snapshot append was 1.730 ms (3 trials). The complete 98-record matrix, per-trial samples, memory observations, and environment details are in `results/dom02.1-node26-linux-x64.json`.

Snapshots every 100 insertions add modest costs. Snapshot access on every append grows with collection copying: at 10,000, discarding each snapshot took 132.026 ms; retaining all 10,000 snapshots took 1,564.870 ms and about 802 MB post-GC heap in the candidate. That retained memory is the requested public history, not evidence of an internal leak. The corresponding prior implementation used about 882 MB post-GC heap. RSS varies and is recorded without treating RSS alone as a leak measure.

Independent creation/disposal measured 1,000 documents per trial across ten trials. Candidate median was 0.839 ms (baseline 1.226 ms); post-release heap returned near the measured baseline. Per-trial transient/post-GC heap and RSS deltas are in the raw JSON. These short-run allocation and RSS deltas are noisy and should not be read as leak proof.

## Eager parsing and Render

The eager parser comparison used ten measured trials and two warmups per size, validated tree shape and serialized bytes, and compared the same fixtures:

| Requested elements | DOM01.10 median | DOM02.1 median |
|---:|---:|---:|
| 100 | 3.764 ms | 3.811 ms |
| 1,000 | 27.794 ms | 28.249 ms |
| 10,000 | 176.563 ms | 153.985 ms |

There is no material eager parsing regression in this comparison.

The unchanged Render server suite passed **24/24**. All five Render workload output hashes matched. Median original-dev / candidate times and absolute differences were: plain mixed 200, 3.620 / 72.576 ms (+68.957); recursive includes, 2.611 / 10.627 ms (+8.016); database array, 1.347 / 3.036 ms (+1.689); state/translation/replacement, 0.741 / 2.351 ms (+1.610); stylesheet/head, 4.953 / 42.858 ms (+37.905). The detached append optimization does not remove the broader Render latency gap; it remains a separate parser/serialization investigation.

## Regression and validation

- Focused DOM suites: **104 tests, 103 pass, 0 fail, 1 TODO**.
- Full Utils: **630 tests, 619 pass, 10 fail, 1 TODO**. All ten names match the documented DOM01.10/original-dev baseline: two MIME registry reference cases, XML host replacement, shared MIME map, URL Uploader reference, native filesystem/HTTP binary reference, and four nested RenderValue cases. No new full-suite failures were observed.
- Render server suite: **24/24 pass**.
- `node --check` passed for the changed parser, scanner, serializer, and both benchmark scripts.
- `git diff --check` passed.

## Reproduction

Run from the Utils repository root. The baseline directory below is the exact DOM01.10 worktree used for the comparison.

```sh
node --test test/htmlStructuralMutation.test.js test/htmlFragmentTemplate.test.js \
  test/htmlContent.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js \
  test/htmlScannerDom.test.js test/htmlSerializer.test.js test/htmlParser.test.js \
  test/htmlDocumentCreation.test.js test/htmlDocumentWindow.test.js test/htmlAttributes.test.js
node --expose-gc bench/html-child-storage.js /tmp/dom02.1-baseline \
  > bench/results/dom02.1-node26-linux-x64.json
node --expose-gc bench/html-parse-comparison.js /tmp/dom02.1-baseline
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references \
  node --test --test-force-exit
```

The Render suite command was run in an isolated Render candidate worktree as `node --test --test-force-exit test/server/*.test.js`; the five workload harness output is included in the raw JSON.

## Completion

DOM02.1 implements efficient same-document detached tail append and cached immutable snapshots. General incremental edits, broad movement optimization, parser descriptor optimization, attribute-container optimization, CSS selectors, and live collections remain outside this checkpoint. No consumers were modified.
