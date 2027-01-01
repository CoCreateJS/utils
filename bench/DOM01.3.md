# DOM01.3 HTML serialization

## Architecture and behavior

`src/modules/html/html-serializer.js` serializes the existing persistent nodes directly. `serializeHTML(node)`, `serializeNodes(iterable)`, and `serializeChildren(element)` share one iterative work-stack engine. It does not read `document.source`, reparse markup, or create replacement node objects. Document children retain order; document types, elements, text, and comments are supported. HTML void elements have no end tag. Deep trees are handled without recursion.

The parser still retains encoded entity spellings. Parsed text nodes are tracked in a private `WeakSet`, and parsed attribute values in an internal `Map` subclass mark which values remain source-encoded. Assigning character data or using `attributes.set()` clears that marker for the assigned value. Serialization preserves entity-looking references in source-encoded values; for logical assigned values it escapes `&`. Normal text also escapes `<`; quoted attribute values escape `&` as needed and their selected quote character. The serializer does not decode entities. This keeps the existing deferred-decoding contract and avoids using `escapeHtml()`, which is an encoder rather than a decoder.

`script` and `style` data is emitted as raw text. Parsed `textarea` and `title` data retains its RCDATA source spelling; assigned RCDATA data escapes `<` and `&`. Comments are emitted as comment data. Serialization does not sanitize content: raw-text elements and comment data changed to contain their closing delimiters can change how the output is parsed. Do not use this serializer as a security boundary.

## Normalization and limits

The output represents the current node structure and data, rather than promising byte-for-byte source reproduction. Attribute values use quotes selected to reduce escaping; boolean attributes serialize with an empty value (`disabled=""`). HTML tag names serialize in lowercase. The current parser lowercases attribute names even in foreign content, so SVG `viewBox` serializes as `viewbox`; foreign namespaces and browser integration-point behavior remain unsupported. Doctype identifiers are quoted, and an identifier containing both quote kinds is rejected. No implied elements or browser tree-building repair is added. Entity spellings are preserved without verifying whether a name is in the HTML entity table.

## Tests and regression

`node --test test/htmlParser.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js test/htmlSerializer.test.js` passes **35 tests**, fails **0**, with the existing scanner TODO (**1 TODO**). The serializer suite compares the comprehensive fixture's parsed structure after serialization and reparsing, checks mutable data and identity, and verifies 12,000 nested elements serialize without recursion failure.

The full `node --test` run reports **562 tests: 551 passed, 10 failed, 0 skipped, 1 TODO**. All ten failures match the DOM01.2 baseline: MIME registry assertions (2), XML host replacement, shared MIME comparison, missing URL Uploader checkout, local filesystem/HTTP fetch, and four `renderValue` tests. No serializer, parser, or scanner test failed.

## Performance

Raw results for all 21 cases and seven operations per case are in [`results/dom01.3-node26-linux-x64.json`](results/dom01.3-node26-linux-x64.json). The run used Node v26.15.0 on Linux x64 (AMD EPYC 7571, 2 logical CPUs), one warm-up and five measured trials, with explicit GC between trials outside each timed operation. Median, minimum, maximum, and p95, input/output bytes, actual node/attribute/depth counts, and first-trial process heap/RSS deltas are recorded. With five trials p95 is the maximum. Memory deltas are snapshots, not allocation totals; for example, text/raw 50k document serialization reported about 85.4 MB heap and 61.6 MB RSS growth on its first measured sample.

Representative median timings (ms):

| Profile / requested elements | Actual elements / nodes | Input / output bytes | Parse | Document serialize | Element serialize | Children serialize | Repeat 3x | Parse + serialize | Scanner unchanged round-trip |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| realistic / 1,000 | 1,003 / 1,505 | 62,577 / 62,577 | 15.956 | 4.543 | 4.257 | 3.741 | 8.816 | 17.950 | .064 |
| realistic / 50,000 | 50,003 / 75,005 | 3,174,736 / 3,174,736 | 574.348 | 173.376 | 175.305 | 162.479 | 534.421 | 1,177.092 | .101 |
| deep / 50,000 | 50,000 / 50,002 | 1,799,981 / 1,799,981 | 467.012 | 69.457 | 66.722 | 71.559 | 239.318 | 577.336 | .062 |
| attribute-heavy / 50,000 | 50,003 / 75,005 | 6,162,235 / 6,162,235 | 888.517 | 366.016 | 356.775 | 333.241 | 1,033.223 | 1,214.439 | .061 |
| text/raw / 50,000 | 100,001 / 175,001 | 19,969,062 / 19,969,062 | 1,287.816 | 463.791 | 471.186 | 498.926 | 1,483.720 | 1,796.846 | .061 |
| comprehensive fixture | 83 / 177 | 3,786 / 3,809 | 2.249 | .583 | .341 | .348 | .836 | 4.731 | .057 |

DOM01.2 parsing medians used the same generated profiles and five-trial method. At 50k, parse changes were: realistic 591.477 to 574.348 ms (-2.9%); wide 489.504 to 578.389 ms (+18.2%); deep 434.748 to 467.012 ms (+7.4%); attribute-heavy 717.313 to 888.517 ms (+23.9%); text/raw 1,065.698 to 1,287.816 ms (+20.8%). Fixture parsing changed 2.241 to 2.249 ms (+0.4%). Smaller cases varied more, so these measurements do not indicate a uniform parser regression; source-encoding metadata adds per-text-node and per-attribute bookkeeping where relevant. The scanner operation only checks the existing unmodified-source round trip, while parse-and-serialize builds and traverses the node tree; their times perform different amounts of work and are not equivalent throughput claims.

## Reproduction

```sh
node --test test/htmlParser.test.js test/htmlScanner.test.js test/htmlScanner-regression.test.js test/htmlSerializer.test.js
node --test
SERIALIZER_TRIALS=5 SERIALIZER_WARMUPS=1 SERIALIZER_MAX_SIZE=50000 node --expose-gc bench/html-serializer.js > bench/results/dom01.3-node26-linux-x64.json
```
