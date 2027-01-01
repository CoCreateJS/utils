# DOM01.1 eager parser baseline

## Implementation

`src/modules/html/html-parser.js` exports `parseHTML`, `HTMLNode`, `NODE_TYPES`, and the HTML void-element set. It is independently importable by path and is deliberately not re-exported from `src/server.js`; HTMLScanner and public package exports remain untouched.

`parseHTML()` creates the document and persistent node objects immediately. One forward cursor tokenizes text, comments, doctypes, start tags, and end tags. A stack attaches each new node to its final parent. Closing tags pop the matching open element and any unclosed descendants above it. Void and explicitly self-closing elements are not pushed. Each node is the sole public/internal object for its tree position, with `parentNode`, ordered `childNodes`, node type/name, source offsets, and type-specific data. Elements carry an insertion-ordered `Map` of attributes, `tagName`, and `localName`.

The expected cost is **O(source length + node count + attribute bytes)** for normal input, with **O(depth + node count + attribute count + source length)** memory. A malformed closing tag can scan back through the current open-element stack; ordinary well-nested closes match the top of the stack. A lowercase ASCII comparison buffer is built once when raw-text parsing is first needed, preserving source offsets.

## Supported syntax and limits

The parser preserves complete-document or fragment order, top-level text/elements, comments, doctype name and public/system IDs, nested/sibling elements, quoted and unquoted attributes, boolean/empty values, and `>`/`<` within quoted values. `script` and `style` contents are text; `title` and `textarea` contents are RCDATA-like text. Listed HTML void elements remain childless. Template children and SVG/MathML content are retained in the hierarchy; foreign element spelling is retained, but no namespace or template-fragment objects are built.

Entity decoding is deferred. Existing `escapeHtml()` encodes text and is not an entity decoder; it also cannot be used to recover a parsed logical value. The parser leaves entity references in their original spelling in text `data` and attribute values, and the document retains the complete original source. That preserves encoded content without double encoding or irreversible decoding.

This is not a WHATWG tree builder. It does not imply `html`/`head`/`body`, repair malformed nesting, foster-parent table content, or model namespaces. Unmatched close tags are consumed but not represented as nodes; malformed input is retained in `document.source`. Explicit `/>` closes any parsed element, although browser HTML parsing ignores that marker on non-void HTML elements. Duplicate attributes keep the first occurrence. Unclosed elements end at EOF. These rules are deterministic and make forward progress, but differ from native browser normalization.

`template` content is currently attached as normal child nodes. The node class exposes only the fields required by this parser stage; it is not yet a public DOM class hierarchy. No selectors, mutation operations, content getters/setters, creation APIs, or serialization were added.

## Tests

`node --test test/htmlParser.test.js` passes **12/12**. The combined parser and scanner suites pass **22**, fail **0**, with the existing scanner compatibility TODO preserved (**1 TODO**).

The full Utils run reports **549 tests: 538 passed, 10 failed, 0 skipped**. The ten failures match the prior DOM01.0.1 baseline: two MIME registry assertions, XML host replacement, a shared MIME comparison, a URL Uploader reference blocked by a missing checkout, a local filesystem/HTTP fetch failure, and four `renderValue` tests. No parser or scanner test failed.

## Parsing benchmarks

Raw results are in `bench/results/dom01.1-node26-linux-x64.json`. Run methodology: Node `v26.15.0`, Linux x64, AMD EPYC 7571, two logical CPUs, one warm-up and five timed trials per case, no explicit GC. Timers cover only `parseHTML`; iterative tree inspection and validation happen afterward. The p95 with five observations is the maximum. The reported heap/RSS deltas are first-measured process snapshots, not isolated allocation sizes; automatic GC can make them negative.

| Profile | Requested | Elements | Nodes | Attrs | Bytes | Depth | Median ms | Min–max ms | Heap delta bytes | RSS delta bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| realistic | 100 | 103 | 155 | 245 | 6,186 | 5 | 1.112 | .822–1.709 | 160,480 | 131,072 |
| realistic | 1,000 | 1,003 | 1,505 | 2,495 | 62,577 | 5 | 6.475 | 5.440–7.637 | 184,912 | 393,216 |
| realistic | 10,000 | 10,003 | 15,005 | 24,995 | 631,041 | 5 | 52.834 | 42.739–64.406 | 12,717,200 | 1,060,864 |
| realistic | 50,000 | 50,003 | 75,005 | 124,995 | 3,174,736 | 5 | 364.919 | 321.245–393.397 | 35,497,920 | 34,209,792 |
| wide | 100 | 103 | 155 | 196 | 5,043 | 5 | .474 | .339–.513 | 120,784 | 0 |
| wide | 1,000 | 1,003 | 1,505 | 1,996 | 50,994 | 5 | 3.329 | 3.306–3.643 | 1,174,488 | 0 |
| wide | 10,000 | 10,003 | 15,005 | 19,996 | 515,058 | 5 | 41.000 | 35.709–47.948 | 11,762,744 | 524,288 |
| wide | 50,000 | 50,003 | 75,005 | 99,996 | 2,594,753 | 5 | 259.235 | 244.693–312.775 | 32,729,072 | 2,621,440 |
| deep | 100 | 100 | 102 | 99 | 3,581 | 100 | .321 | .273–.955 | 98,584 | 0 |
| deep | 1,000 | 1,000 | 1,002 | 999 | 35,981 | 1,000 | 2.762 | 2.751–24.949 | 966,608 | 0 |
| deep | 10,000 | 10,000 | 10,002 | 9,999 | 359,981 | 10,000 | 29.428 | 26.891–38.922 | 9,649,616 | 0 |
| deep | 50,000 | 50,000 | 50,002 | 49,999 | 1,799,981 | 50,000 | 239.760 | 201.205–352.283 | 33,621,648 | 24,772,608 |
| attribute-heavy | 100 | 103 | 155 | 637 | 12,036 | 5 | .968 | .950–.984 | 196,600 | 0 |
| attribute-heavy | 1,000 | 1,003 | 1,505 | 6,487 | 122,193 | 5 | 9.466 | 7.167–9.630 | 1,944,136 | 0 |
| attribute-heavy | 10,000 | 10,003 | 15,005 | 64,987 | 1,228,452 | 5 | 122.819 | 95.551–298.959 | 19,503,088 | 1,310,720 |
| attribute-heavy | 50,000 | 50,003 | 75,005 | 324,987 | 6,162,235 | 5 | 518.366 | 471.124–551.608 | 54,915,616 | 6,422,528 |
| text/raw | 100 | 201 | 351 | 196 | 39,102 | 6 | .644 | .628–.673 | 360,232 | 0 |
| text/raw | 1,000 | 2,001 | 3,501 | 1,996 | 397,803 | 6 | 8.002 | 6.728–21.320 | 3,805,672 | 1,310,720 |
| text/raw | 10,000 | 20,001 | 35,001 | 19,996 | 3,989,367 | 6 | 96.733 | 86.702–126.669 | 22,328,424 | 0 |
| text/raw | 50,000 | 100,001 | 175,001 | 99,996 | 19,969,062 | 6 | 591.670 | 577.021–798.958 | -248,899,568 | -127,512,576 |
| comprehensive fixture | — | 83 | 177 | 105 | 3,786 | 9 | .798 | .711–2.707 | 110,360 | 0 |

The fixture's lexical counter reports 88 opening-tag-looking sequences, while the parser builds 83 element nodes: apparent tags inside script/style/textarea/comments are not ordinary element nodes. The generated text/raw profile also intentionally embeds `<fake>`/`<tag>` text; its fixture-counter estimate diverges from the actual parser tree for the same reason.

Times scale close to input/node growth across the generated profiles. Attribute-heavy cases cost more because they tokenize and retain many more attributes. The 50,000 requested text/raw case actually creates 100,001 element nodes and a 19.97 MB source. The negative memory deltas in that case show GC occurred during the sample and must not be read as negative allocation.

Reproduction:

```sh
node --test test/htmlParser.test.js
node --test test/htmlParser.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js
node --test
PARSER_TRIALS=5 PARSER_WARMUPS=1 PARSER_MAX_SIZE=50000 node bench/html-parser.js
```

## DOM01.2 considerations

Before exposing this tree as a DOM surface, settle entity decoding while retaining source spelling, HTML versus foreign namespaces and integration points, template fragment behavior, and malformed-markup recovery policy. Then define parent/child traversal and node identity contracts against this persistent tree before adding mutation or serialization; those operations must update the same node objects and keep source/serialization state coherent.
