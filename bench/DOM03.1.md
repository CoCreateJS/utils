# DOM03.1 — Correct Node relationship edge behavior

## Result

Implemented native-compatible self-containment, disconnected comparison direction, and the verified Attr position cases. The persistent child representation and mutation code remain unchanged. The work is limited to the Utils DOM implementation, its relationship tests, and benchmark artifacts.

- Parent / DOM02.4: `7673672054cde358822fdd88472200db62fb2a78`
- Original scanner reference: `3a6d3f004ba3de627fb6091e035d8f6cc85070fb`
- `origin/dev` recorded and left untouched: `d428497cdb2b3713bbffc7b49b9a9b220da9eb61`
- Experimental remote before this commit: `7673672054cde358822fdd88472200db62fb2a78`
- Commit and pushed revision: recorded in the final response / Git commit metadata.

## Changes

`HTMLNode.contains()` now returns true for self, keeps null and explicit `undefined` false, and throws `TypeError` when called without the required argument. Invalid non-Node values continue to throw. No structural storage or extra traversal was added for the self case.

`compareDocumentPosition()` now returns `DISCONNECTED | IMPLEMENTATION_SPECIFIC` plus a complementary `PRECEDING` or `FOLLOWING` bit for disconnected node pairs. A module-local `WeakMap` assigns monotonically increasing order IDs only when a disconnected pair or same-owner Attr pair is compared. Repeated comparisons stay stable; reversed pairs get the opposite direction. Weak keys do not keep nodes alive, and there is no strong node registry or tree index.

Connected tree order retains direction and containment bits through moves, removal, and adoption. Attr comparisons use their owner element for connected-tree order rather than treating Attr nodes as ordinary children. Chromium confirmed attached Attr versus owner/owner ancestors as `PRECEDING | CONTAINS` (`10`), and the reverse as `FOLLOWING | CONTAINED_BY` (`20`). Attr versus ordinary descendants or another connected owner follows document order without containment bits. Same-owner Attr pairs use `IMPLEMENTATION_SPECIFIC` and a complementary direction; the particular order is not assumed to match Chromium. Detached Attrs and Attrs with disconnected owners receive disconnected flags and a stable direction. `ownerElement`, `ownerDocument`, null Attr `parentNode`, and Attr identity remain covered.

DocumentFragment descendants follow their fragment's connected tree order. Template content stays a separate root: the template host and a child of its content compare as disconnected, while the content fragment contains its child. Moving the child out updates its root and connectedness. Focused checks also cover `isSameNode()`, `isEqualNode()`, `getRootNode()`, `parentNode`, `parentElement`, `ownerDocument`, and `isConnected`; these methods were not changed.

## Chromium differential

Used the existing binary at `/home/ubuntu/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome`, Google Chrome for Testing `161.0.8219.4`. The probe covered self, ancestor/descendant, sibling, Attr owner/ancestor/descendant/sibling, same-owner Attr pairs, template host/content, fragment child, disconnected direction, and `contains()` arguments.

Chromium observations: `contains(self)` is true; null and explicit `undefined` return false; omission throws `TypeError`; a plain object throws `TypeError`. Connected ancestor positions are `20`/`10`; adjacent siblings are `4`/`2`. Disconnected ordinary nodes returned `37`/`35` in this Chromium build; only the required flags and complementary direction are treated as portable. Same-owner Attrs returned `36`/`34` here, with implementation-specific direction. The full native probe is retained in the JSON artifact.

## Performance

Compared DOM02.4 and the candidate in one Node `v26.15.0`, Linux x64 process, with `--expose-gc`, 2 warmups, 10 trials, alternating revision order and matched fixtures. Timings below are medians with the observed min–max range. Pair timings are milliseconds per 50,000 comparisons, except the fresh disconnected case (10,000 pairs). The raw samples for every record are in `bench/results/dom03.1-node26-linux-x64.json`.

| Workload | DOM02.4 median [min–max] ms | Candidate median [min–max] ms |
|---|---:|---:|
| Parse 100 elements | 2.02 [1.30–9.67] | 2.60 [1.17–5.79] |
| Parse 1,000 elements | 17.09 [13.87–23.11] | 17.26 [12.55–26.69] |
| Parse 10,000 elements | 96.14 [86.69–113.88] | 90.10 [81.21–100.72] |
| Create 10,000 detached elements | 32.27 [25.18–37.00] | 33.78 [24.33–38.22] |
| Append 10,000 detached elements | 20.94 [4.78–22.39] | 20.43 [6.67–24.12] |
| Move 10,000 nodes across parents | 103.54 [84.53–115.91] | 100.04 [91.54–104.39] |
| Self-containment, 50k calls | 2.72 [1.06–6.07] | 2.61 [1.81–6.58] |
| Shallow containment, 50k calls | 5.94 [2.63–8.20] | 6.46 [2.45–10.11] |
| Deep containment, 50k calls | 29.15 [26.34–31.84] | 27.42 [25.95–30.78] |
| Connected position, 50k calls | 45.87 [14.69–52.50] | 46.98 [34.51–50.19] |
| Disconnected same pair, 50k calls | 12.12 [2.62–17.01] | 13.61 [4.37–31.82] |
| Fresh disconnected pairs, 10k comparisons | 6.82 [3.78–8.60] | 13.91 [6.76–17.52] |
| Attr vs owner, 50k calls | 12.68 [3.13–19.09] | 17.99 [5.11–30.25] |
| Same-owner Attrs, 50k calls | 7.86 [4.72–14.14] | 18.51 [17.18–22.06] |
| Attr vs child, 50k calls | 17.47 [6.80–23.06] | 32.38 [15.09–41.70] |

The fresh-pair and Attr cases cost more because the corrected implementation must allocate/use weak ordering metadata and resolve owner-aware positions; the largest increase is about 15 ms across 50,000 Attr-versus-child comparisons. Repeated disconnected comparisons are much closer than first comparisons of 10,000 fresh pairs. Parser, detached append, movement, containment, and connected-position medians remain close to the matched baseline. Host noise is visible in several min–max ranges, so these are directional measurements rather than a throughput claim.

## Memory

Separate serial processes, five runs per revision, `--expose-gc`: create and dispose 100 independent documents of 101 elements, then compare 10,000 fresh disconnected pairs (20,000 nodes), drop the nodes and collect. For the independent-document case, post-disposal heap-delta medians were 15,000 bytes for DOM02.4 and 13,952 bytes for the candidate. For disconnected comparisons, comparison heap-delta medians were 2,254,592 bytes and 2,815,664 bytes respectively, about 0.56 MB additional transient heap for 20,000 lazily weak-mapped nodes. Post-disposal heap-delta medians were 41,272 and 43,488 bytes. Single outliers and RSS variation are retained in the raw JSON; these runs do not establish an exact per-node retained size. The weak-key design itself does not strongly retain nodes.

## Validation

- Focused relationship + document/window tests: **15 passed, 0 failed**.
- DOM, HTMLScanner regression, serializer, fragment/template, and structural mutation suites: **117 passed, 0 failed, 1 TODO** (118 total).
- Full Utils run: **636 tests, 512 passed, 123 failed, 1 TODO** in the final run. A same-revision DOM02.4 run against the same external reference paths had 638 tests, 510 passed, 127 failed, 1 TODO. Node test discovery varied between repeated runs (an earlier candidate pass discovered 644 tests); compare failure names rather than treating raw counts as fixed. Failure-name comparison found **0 candidate-only** failures; four unrelated baseline failure names were absent in the candidate run. Existing File/reference, MIME-map, URL-reference, filesystem, and nested-render compatibility failures remain. The candidate reference checkout was File revision `582c26c9af02719e2e21dde0f73974be0bfc71cf`; `client.js` and `server.js` resolve to its live client sources and `/tmp/dom01.5-suite-references/url.js` is absent.
- Unchanged Render server suite: **24/24** on both DOM02.4 and candidate; no Render files changed.
- Repeated five Render workloads against the original scanner and candidate: **all output hashes equal**. SHA-256 values are in the JSON artifact; timings are included as contextual observations only.
- Syntax checks passed for the implementation and benchmark scripts; `git diff --check` passed.

## Files

- `src/modules/html/html-parser.js`
- `test/htmlDocumentWindow.test.js`
- `test/htmlNodeRelationships.test.js`
- `bench/html-node-relationships.js`
- `bench/html-node-relationships-memory.js`
- `bench/DOM03.1.md`
- `bench/results/dom03.1-node26-linux-x64.json`

CP01, CP02, and CP03 artifacts remain untouched. No consumer module, unrelated Utils functionality, dependency manifest, parent repository, or dev branch was modified.

## Reproduction

```sh
node --test test/htmlNodeRelationships.test.js test/htmlDocumentWindow.test.js
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references node --test --test-force-exit test/htmlAttributes.test.js test/htmlContent.test.js test/htmlDocumentCreation.test.js test/htmlDocumentWindow.test.js test/htmlFragmentTemplate.test.js test/htmlNodeRelationships.test.js test/htmlParser.test.js test/htmlScanner-regression.test.js test/htmlScanner.test.js test/htmlScannerDom.test.js test/htmlSerializer.test.js test/htmlStructuralMutation.test.js
git worktree add --detach /tmp/dom031-baseline 7673672054cde358822fdd88472200db62fb2a78
node --expose-gc bench/html-node-relationships.js /tmp/dom031-baseline /home/ubuntu/Dev/CoCreateJS/modules/utils
node --expose-gc bench/html-node-relationships-memory.js /home/ubuntu/Dev/CoCreateJS/modules/utils
```
