import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { countDocument, makeDocument } from "./html-scanner-fixtures.js";

const baselineRoot = process.argv[2];
if (!baselineRoot) throw new Error("Usage: node --expose-gc bench/html-parse-comparison.js <DOM01.10-worktree>");
const revisions = [];
for (const [name, root] of [["DOM01.10", baselineRoot], ["DOM02.1", process.cwd()]]) {
  revisions.push({
    name,
    parser: await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`)),
    serializer: await import(pathToFileURL(`${root}/src/modules/html/html-serializer.js`))
  });
}

function shape(document) {
  const pending = [document];
  let elements = 0, text = 0, comments = 0;
  const tags = {};
  while (pending.length) {
    const node = pending.pop();
    if (node.nodeType === 1) { elements++; tags[node.localName] = (tags[node.localName] || 0) + 1; }
    else if (node.nodeType === 3) text++;
    else if (node.nodeType === 8) comments++;
    for (const child of node.childNodes) pending.push(child);
    if (node.content) for (const child of node.content.childNodes) pending.push(child);
  }
  return { elements, text, comments, tags };
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    median_ms: (sorted[4] + sorted[5]) / 2,
    min_ms: sorted[0], max_ms: sorted.at(-1),
    stdev_ms: Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length),
    samples_ms: values
  };
}

const records = [];
for (const count of [100, 1000, 10000]) {
  const html = makeDocument("realistic", count);
  const expectedShape = shape(revisions[0].parser.parseHTML(html));
  const expectedSerialization = revisions[0].serializer.serializeHTML(revisions[0].parser.parseHTML(html));
  const samples = Object.fromEntries(revisions.map(revision => [revision.name, []]));
  const memory = Object.fromEntries(revisions.map(revision => [revision.name, []]));
  for (let warmup = 0; warmup < 2; warmup++) for (const revision of revisions) revision.parser.parseHTML(html);
  for (let trial = 0; trial < 10; trial++) {
    for (const revision of trial % 2 ? [...revisions].reverse() : revisions) {
      globalThis.gc?.();
      const before = process.memoryUsage();
      const start = performance.now();
      let document = revision.parser.parseHTML(html);
      const elapsed = performance.now() - start;
      const during = process.memoryUsage();
      if (JSON.stringify(shape(document)) !== JSON.stringify(expectedShape)) throw new Error(`${revision.name}: parser shape mismatch at ${count}`);
      const serialization = revision.serializer.serializeHTML(document);
      if (serialization !== expectedSerialization) throw new Error(`${revision.name}: serialization mismatch at ${count}`);
      document = null;
      globalThis.gc?.();
      const after = process.memoryUsage();
      samples[revision.name].push(elapsed);
      memory[revision.name].push({
        transient_heap_bytes: during.heapUsed - before.heapUsed,
        transient_rss_bytes: during.rss - before.rss,
        post_gc_heap_bytes: after.heapUsed - before.heapUsed,
        post_gc_rss_bytes: after.rss - before.rss
      });
    }
  }
  records.push({
    requested_elements: count,
    fixture: countDocument(html),
    trials: 10,
    warmups: 2,
    timings: Object.fromEntries(revisions.map(revision => [revision.name, stats(samples[revision.name])])),
    memory: Object.fromEntries(revisions.map(revision => [revision.name, memory[revision.name]])),
    equivalent_shape_and_serialization: true
  });
}
console.log(JSON.stringify({ node: process.version, flags: process.execArgv, records }, null, 2));
