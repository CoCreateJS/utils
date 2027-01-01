# DOM01.0.1 baseline notes

## Contents

- `test/fixtures/html-scanner-document.html` is the deterministic mixed HTML fixture. It contains 88 recognized opening elements, 3,786 UTF-8 bytes, an approximate maximum nesting depth of 11, and 102 attributes by the lightweight fixture counter.
- `test/htmlScanner-regression.test.js` covers supported behavior and records present limitations. `test/htmlScanner.test.js` remains unchanged.
- `bench/html-scanner-fixtures.js` generates deterministic realistic-tag, wide, deep, attribute-heavy, and text/raw-content documents.
- `bench/html-scanner.js` measures scanner operations and four end-to-end workloads. It writes JSON to stdout and verifies each result outside the timed region where possible.
- `bench/results/dom01.0.1-fixture-shapes.json` records approximate element counts, UTF-8 sizes, maximum depth, and attribute counts for every profile at all four requested scales.

Representative CoCreate attributes were checked against `../render/docs/index.html`, `../state/docs/index.html`, and State demo/test markup. The fixture uses established `array`, `object`, `key`, `render-query`, `state-id`, `state-key`, `state-value`, `onload-query`, dotted `data-expression`, and ordinary resource attributes. No fixture resource is fetched or script executed.

## Functional suites

The baseline suite tests behavior that currently works and explicitly characterizes limitations instead of making those limitations desired API behavior. Native compatibility expectations remain separate: a future DOM implementation should provide stable identity for the same node, immediate read-after-write consistency, coherent ancestor/descendant mutations, raw-text parsing that does not create elements from script/style text, a detached-node model, and native document/tree relationships. Those expectations are intentionally TODO, not current passing contracts.

## Benchmark method

Run with Node.js native `node:perf_hooks`; no added dependencies. Fixture generation occurs before timers. Each timed case has one warm-up and five measured samples by default; median, minimum, maximum and nearest-rank p95 are emitted. With five observations, p95 is the maximum and should be read as a range endpoint, not a stable tail estimate. Individual method timings prepare fresh scanner/handles before timing where possible. Whole-workload timings include construction, selection, mutation, and serialization. Selection cases use fresh instances. Inputs and expected output conditions are deterministic.

Commands:

```sh
node --test test/htmlScanner.test.js test/htmlScanner-regression.test.js
node --test
BENCH_TRIALS=5 BENCH_WARMUPS=1 BENCH_MAX_SIZE=1000 node bench/html-scanner.js
BENCH_TRIALS=5 BENCH_WARMUPS=1 BENCH_MAX_SIZE=10000 node bench/html-scanner.js
```

The generator can describe up to 50,000 requested elements per ordinary profile (and 50,000 deeply nested nodes). The benchmark matrix defaults to at most 1,000 requested elements. Larger full matrices are opt-in because the current scanner repeatedly searches for matching closing tags and wide inputs grow quadratically. The earlier standalone measurement at 10,000 sibling divs took about two seconds for one selection; a 50,000-element full matrix was therefore not run in this baseline. This is an execution limit, not a timeout result.

`countDocument()` provides reproducible approximate counts and sizes. Its depth and attribute counts are regex-based fixture descriptors, not a conforming HTML parser's tree metrics. The text/raw profile intentionally embeds tag-like text, so recognized opening-token count and intended element count differ by design.

The benchmark reports process memory snapshots and a short retention probe. It does not claim precise allocation sizes. Explicit GC is disabled unless Node is launched with `--expose-gc`; no forced GC is needed for the standard run.

## Recorded run

Captured in `bench/results/dom01.0.1-node26-linux-x64.json`. Environment: Node `v26.15.0`, Linux x64, AMD EPYC 7571, 2 visible CPUs, 5 measured trials, 1 warm-up, explicit GC disabled. The full matrix was run with `BENCH_MAX_SIZE=1000`; it includes the static fixture and generated 103/1,003-element profiles. Values below are median milliseconds, with min–max in parentheses. The p95 for five observations equals the maximum.

| Profile / elements | Construct | Tag select | Attribute select | Combined select | Attribute read/write | Inner read/write | Outer read/replace | Independent edits | Nested edits | Serialize unchanged | Serialize edited | Repeat serialize |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Comprehensive fixture / 88 | .011 (.005–.042) | .339 (.281–.571) | .768 (.382–3.120) | .178 (.156–2.553) | .016 (.013–.018) | .012 (.011–.023) | .012 (.010–.013) | .019 (.006–1.730) | .031 (.019–.036) | .002 (.002–.005) | .026 (.021–.180) | .026 (.024–1.215) |
| Realistic / 103 | .002 (.001–.009) | .354 (.294–2.469) | 1.780 (.811–3.713) | .208 (.192–.279) | .005 (.002–.015) | .011 (.004–.041) | .012 (.004–.023) | .007 (.007–.008) | .042 (.026–.345) | .002 (.001–.012) | .047 (.027–.064) | .058 (.042–.153) |
| Realistic / 1,003 | .001 (.001–.002) | 9.734 (5.579–11.723) | 34.616 (26.082–53.179) | 5.665 (5.598–6.103) | .008 (.008–.037) | .007 (.007–.007) | .006 (.006–.008) | .021 (.020–.023) | .012 (.011–.014) | .001 (.001–.002) | .051 (.049–1.876) | .074 (.067–.391) |
| Wide / 1,003 | .001 (.001–.001) | 37.971 (25.648–43.416) | 26.317 (19.540–37.658) | 18.296 (17.955–26.110) | .009 (.008–.011) | .007 (.007–.023) | .006 (.006–.008) | .022 (.020–.074) | .011 (.011–.051) | .001 (.001–.133) | .090 (.077–.216) | .121 (.095–.409) |
| Attribute-heavy / 1,003 | .001 (.000–.001) | 47.300 (46.583–66.151) | 46.315 (45.346–49.831) | 45.152 (44.892–51.874) | .008 (.007–.009) | .007 (.006–.008) | .006 (.006–.007) | .019 (.018–.024) | .012 (.011–.013) | .001 (.001–.002) | .105 (.090–.142) | .167 (.155–1.470) |

End-to-end results use the generated realistic 1,003-element document (62,577 bytes, depth 5, 2,495 counted attributes):

| Workload | Median ms (min–max) | Documents/run | Throughput |
|---|---:|---:|---:|
| A selective | 5.711 (5.638–5.925) | 1 | 175.10 docs/s |
| B typical | 30.816 (30.344–31.251) | 1 | 32.45 docs/s |
| C extensive | 22.479 (22.204–23.755) | 1 | 44.49 docs/s |
| D five independent documents | 28.205 (27.957–28.389) | 5 | 177.27 docs/s |

Memory snapshots after the workload matrix were: before retention probe heap 10.7 MB / RSS 160.9 MB; after constructing 20 independent 1,003-element scanners heap 23.8 MB / RSS 160.9 MB; after dropping references heap 23.8 MB / RSS 160.9 MB. Automatic GC happened during the run, so these values are noisy process snapshots, not allocation or leak measurements.

Generators were shape-checked, but 10,000- and 50,000-element full benchmark matrices were not run. A prior 10,000-sibling selection took about 2 seconds for one selection. The full matrix performs repeated selections over several profiles and nested scans, so larger sizes are opt-in and can take substantially longer. 50,000 remains a documented generator target only in this baseline.

## Known limitations captured

- `getInnerHTML()` and `getOuterHTML()` read the original source even after queued writes.
- Repeated queries return fresh handles.
- Overlapping ancestor and descendant mutations can corrupt output.
- Opening tags inside script/style raw text can be selected.
- Replaced elements leave handles that still read original source; detached nodes are not represented.
- HTML is not normalized according to browser parsing rules.

These are baseline observations only. DOM01.0.1 does not change production behavior.
