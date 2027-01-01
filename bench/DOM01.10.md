# DOM01.10 — Document and Window interfaces

## Revision and scope

Previous experiment: `60d895da8eac668fbe6fc68dee19f13c417c1fd2` (DOM01.9). At implementation start, local and remote `experiment/dom-compatibility` matched this revision. Protected `origin/dev` remained `3a6d3f004ba3de627fb6091e035d8f6cc85070fb`.

This checkpoint adds native-shaped Document and Window relationships around the persistent parser tree. `parseHTML()` returns an active Document with a stable per-document `defaultView`; `createDocumentEnvironment({ html, metadata })` is an experimental internal-module factory for the same pair. Neither is added to package-level exports. Temporary documents used internally to parse markup for content replacement are inactive. The Window has self references and interface constructors, but no script evaluator, browser globals, or process-wide document singleton.

Existing persistent nodes are used directly. Their prototype chains now include Node, Element, HTMLElement, Document, HTMLDocument, CharacterData, Text, Comment, Attr, DocumentType, DocumentFragment, HTMLTemplateElement, SVGElement, and MathMLElement as applicable. `new window.Text()` and `new window.Comment()` work; the other exposed interfaces reject construction. Interface constructor functions and prototypes are shared between these lightweight Window instances. This keeps environment setup small and preserves `instanceof`, but it does not provide separate JavaScript realms or isolate prototype edits between windows.

Node constants are available on `window.Node` and nodes. Document metadata accepts `metadata.contentType`, `characterSet`/`charset`, `compatMode`, `url`/`URL`, `documentURI`, and `baseURI`. Unspecified URL values are empty strings; no navigation URL is inferred. The parser defaults `contentType` to `text/html`, `characterSet` to `UTF-8`, and `compatMode` to `CSS1Compat`; these are parser defaults, not browser-derived state. Existing `documentElement`, `head`, and `body` behavior is retained, and `doctype` reads the persistent doctype node.

Documents and Elements provide `getElementById`, `getElementsByTagName`, `getElementsByClassName`, and `getElementsByName`. Results are fresh ordered arrays (snapshots); mutations are visible on the next call. Ordinary traversal excludes template content. Node relationship methods implement identity, structural equality, containment, and connected-tree ordering. Disconnected roots and Attr comparisons return `DISCONNECTED | IMPLEMENTATION_SPECIFIC` without a directional bit.

Inert template owner documents remain inactive with `defaultView === null`. They are still lazily shared per active owner document, and nested template contents retain their existing inert ownership model. Existing eager parsing, HTMLScanner behavior, serialization, fragments, mutations, cloning, imports, and adoption remain in place.

## Consumer compatibility findings

- **Render server:** currently uses HTMLScanner's object-based selection and string replacement workflow. The candidate supports the underlying persistent traversal, attributes, synchronous mutation, and serialization needed by those operations. Render's existing server suite passes unchanged.
- **Elements:** document lookup, persistent creation, attributes, content properties, node identity, structural mutation, and `contains` can work with this model. Browser flows also require CSS selectors, NodeList, events/CustomEvent, storage, history, navigation, and in places MutationObserver and layout; those remain unavailable.
- **State:** lookup and containment are available. Its active client path also needs CSS selection, event registration, MutationObserver, storage, history/location, media queries, navigator service worker, and browser lifecycle events.
- **Evaluate:** its selector handling depends on NodeList checks and browser-produced collections. No NodeList/HTMLCollection implementation or selector engine is provided here.

This distinction leaves document manipulation primitives ready for a later server reuse study while keeping actual browser-runtime features deferred. No consuming module source was changed.

## Validation

| Check | Result |
| --- | ---: |
| Focused HTML, attributes, creation, content, parser, scanner, serialization, mutation, template, and environment suites | 99 passed, 0 failed, 1 existing TODO (100 total) |
| Render server integration against the candidate Utils source | 24 passed, 0 failed |
| Full Utils suite | 615 passed, 10 failed, 1 existing TODO (626 total) |
| `git diff --check` | clean |

The ten full-suite failures match the previously documented DOM01.5 environment/reference failures: two MIME reference checks, XML host replacement, shared MIME reference, URL Uploader reference, native filesystem/HTTP, and four nested-curly RenderValue cases. No new failing test appeared. DOM01.9 discovered 617 full-suite tests; DOM01.10 discovered 626, reflecting the nine new environment tests. Chromium was not installed, so browser-native comparison was unavailable.

## Performance

Measured on Node v26.15.0, Linux x64, with `--expose-gc`. DOM01.9 and DOM01.10 used the same harness and node counts with three samples per operation, including 10,000 independent empty documents. The benchmark covers document parsing, repeated independent empty documents (Document plus Window initialization), document lookup batches, node relationships, and a complete tree traversal plus serialization. It records raw samples, transient heap/RSS deltas, and post-GC deltas. Raw candidate and baseline records are in [`results/dom01.10-node26-linux-x64.json`](results/dom01.10-node26-linux-x64.json) and [`results/dom01.10-baseline-dom01.9-node26-linux-x64.json`](results/dom01.10-baseline-dom01.9-node26-linux-x64.json).

| Operation | Count | DOM01.9 median | DOM01.10 median |
| --- | ---: | ---: | ---: |
| Eager parse | 100 | 3.60 ms | 3.19 ms |
| Eager parse | 1,000 | 16.96 ms | 24.14 ms |
| Eager parse | 10,000 | 223.69 ms | 190.59 ms |
| Independent empty Documents and Windows | 100 | 0.37 ms | 0.45 ms |
| Independent empty Documents and Windows | 1,000 | 2.18 ms | 2.79 ms |
| Independent empty Documents and Windows | 10,000 | 22.26 ms | 21.98 ms |
| Traversal and serialization | 100 | 1.14 ms | 1.02 ms |
| Traversal and serialization | 1,000 | 11.04 ms | 9.23 ms |
| Traversal and serialization | 10,000 | 51.58 ms | 54.26 ms |

DOM01.10's 20-round four-method lookup batch measured 9.21/55.21/678.72 ms at 100/1,000/10,000 matching elements. The 100,000-iteration relationship batch measured 91.20/174.91/878.77 ms. DOM01.9 does not have these new APIs, so those are candidate-only measurements. Runs are small and timing ranges overlap; these figures establish an initial baseline rather than a performance claim. At 10,000 parsed nodes, transient heap deltas were 14.29 MB on DOM01.9 and 14.27 MB on DOM01.10. Both returned to within 0.06 MB of their pre-operation heap after explicit GC. Window setup adds a per-document fixed allocation but no measurable per-node retained allocation in this matrix. Empty-document creation transient heap was 10.47 MB on DOM01.9 and 11.93 MB on DOM01.10 at 10,000 environments; both returned close to baseline after GC. RSS deltas varied in both directions and are not reliable retained-memory measures.

Window and constructor interfaces add one Window allocation and a small fixed set of document metadata references per active document; the node model adds no per-node realm or wrapper object. Template owner documents do not initialize Windows. Repeated-document setup exposed avoidable per-window constructor setup, so constructor definitions and Node constants are created once at module initialization while each document retains its own Window object and tree. Constructor/prototype identity is consequently shared across windows, as noted above. Timing and memory readings are process-level observations; small-run timings vary, and RSS does not reliably reflect reclamation. See the raw samples before drawing comparisons.

DOM01.9's large mutation disparity remains a high-priority CP02 investigation: 10,000 individual insertions took 24,410 ms, batched append took 22 ms, and populated-fragment insertion took 17 ms. DOM01.10 does not change those mutation algorithms. CP02 should isolate child collection rebuilding, sibling updates, snapshot creation, ownership traversal, connectedness checks, repeated allocation, and node creation timing variability.

## Compatibility limits

- Collections returned by lookup methods are snapshots, not live NodeList or HTMLCollection instances.
- CSS selectors, events, complete event propagation, MutationObserver, layout, navigation, storage, history, and JavaScript execution are absent from the minimal Window.
- Window constructors/prototypes are shared across environments; separate realms and prototype mutation isolation are not modeled.
- The parser does not perform full WHATWG HTML normalization or quirks-mode detection. Metadata defaults are explicit parser defaults.
- Tag lookup is implemented for the supported HTML document tree and does not provide a full namespace-aware XML collection model.
- CharacterData editing APIs beyond the existing data/text behavior, CDATA nodes, processing instructions, and specialized HTML element interfaces remain unsupported.
- `compareDocumentPosition()` does not invent an order for disconnected roots or Attr nodes.
- The legacy HTMLScanner selection interface and markup-based string `replaceWith()` behavior are unchanged.

## Reproduction

```sh
node --test test/htmlDocumentWindow.test.js test/htmlAttributes.test.js test/htmlDocumentCreation.test.js test/htmlFragmentTemplate.test.js test/htmlContent.test.js test/htmlParser.test.js test/htmlSerializer.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js test/htmlScannerDom.test.js test/htmlStructuralMutation.test.js
COCREATE_FILE_CANDIDATES=/tmp/dom01.5-suite-references timeout 50s node --test --test-force-exit
node --expose-gc bench/html-document-window.js src/modules/html/html-parser.js
```

For the baseline benchmark, run the same harness at commit `60d895da8eac668fbe6fc68dee19f13c417c1fd2`. Render integration was run from the isolated `/tmp/dom01.5-render-verify-2027-01-01` checkout after staging the candidate Utils `src/` there.
