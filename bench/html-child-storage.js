import os from "node:os";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

const baselineRoot = process.argv[2];
if (!baselineRoot) throw new Error("Usage: node --expose-gc bench/html-child-storage.js <DOM01.10-worktree>");
const roots = [
  { name: "DOM01.10", root: baselineRoot },
  { name: "DOM02.1", root: process.cwd() }
];
const revisions = [];
for (const revision of roots) {
  const module = await import(pathToFileURL(`${revision.root}/src/modules/html/html-parser.js`));
  revisions.push({ ...revision, createDocumentEnvironment: module.createDocumentEnvironment });
}

const defaultSizes = [10, 100, 500, 1000, 2000, 5000, 10000];
const sizes = process.env.DOM02_SIZES
  ? process.env.DOM02_SIZES.split(",").map(Number)
  : defaultSizes;
const snapshotModes = ["none", "every_100_discard", "every_100_retain", "every_append_discard", "every_append_retain"];
const records = [];

function trialsFor(count, operation, mode) {
  if (process.env.DOM02_TRIALS) return Number(process.env.DOM02_TRIALS);
  if (count <= 2000) return 10;
  if (count === 5000) return 3;
  if (operation === "appendChild" && mode === "none") return 10;
  if (operation === "appendBatch" || operation === "populatedFragmentInsertion") return 10;
  return 3;
}

function prepare(revision, count, operation) {
  const document = revision.createDocumentEnvironment().document;
  const parent = document.createElement("main");
  const nodes = Array.from({ length: count }, () => document.createElement("i"));
  const fragment = operation === "fragmentPopulation" || operation === "populatedFragmentInsertion"
    ? document.createDocumentFragment() : null;
  if (operation === "populatedFragmentInsertion") fragment.append(...nodes);
  return { document, parent, nodes, fragment };
}

function observe(context, mode, index, retained) {
  if (mode === "none") return;
  const afterOperation = mode.startsWith("after_operation");
  const everyAppend = mode.startsWith("every_append");
  if (!afterOperation && !everyAppend && (index + 1) % 100 !== 0) return;
  const snapshot = { childNodes: context.parent.childNodes, children: context.parent.children };
  if (mode.endsWith("retain")) retained.push(snapshot);
}

function perform(context, operation, mode, retained) {
  const { parent, nodes, fragment } = context;
  switch (operation) {
    case "appendChild":
      for (let i = 0; i < nodes.length; i++) { parent.appendChild(nodes[i]); observe(context, mode, i, retained); }
      break;
    case "insertBeforeNull":
      for (let i = 0; i < nodes.length; i++) { parent.insertBefore(nodes[i], null); observe(context, mode, i, retained); }
      break;
    case "appendSingle":
      for (let i = 0; i < nodes.length; i++) { parent.append(nodes[i]); observe(context, mode, i, retained); }
      break;
    case "appendBatch":
      parent.append(...nodes);
      if (mode !== "none") observe(context, mode, nodes.length - 1, retained);
      break;
    case "fragmentPopulation":
      for (let i = 0; i < nodes.length; i++) { fragment.appendChild(nodes[i]); observe({ ...context, parent: fragment }, mode, i, retained); }
      break;
    case "populatedFragmentInsertion":
      parent.appendChild(fragment);
      if (mode !== "none") observe(context, mode, nodes.length - 1, retained);
      break;
    default: throw new Error(`Unknown operation: ${operation}`);
  }
}

function verify(context, operation, count, mode, retained) {
  const parent = operation === "fragmentPopulation" ? context.fragment : context.parent;
  const children = parent.childNodes;
  const expected = operation === "populatedFragmentInsertion" ? context.nodes : context.nodes;
  if (children.length !== count) throw new Error(`${operation}: expected ${count} children, got ${children.length}`);
  if (children[0] !== expected[0] || children.at(-1) !== expected.at(-1)) throw new Error(`${operation}: child identity/order mismatch`);
  for (let i = 0; i < Math.min(count, 10); i++) if (children[i] !== expected[i]) throw new Error(`${operation}: child order mismatch at ${i}`);
  if (count > 10 && children[Math.floor(count / 2)] !== expected[Math.floor(count / 2)]) throw new Error(`${operation}: middle child order mismatch`);
  if (retained.length) {
    const expectedFirstLength = mode.startsWith("after_operation") ? count : mode.startsWith("every_append") ? 1 : Math.min(100, count);
    if (!Object.isFrozen(retained[0].childNodes) || retained[0].childNodes.length !== expectedFirstLength) {
      throw new Error(`${operation}: retained snapshot was changed or is mutable`);
    }
    if (retained.at(-1).childNodes.length !== count) throw new Error(`${operation}: final retained snapshot has the wrong length`);
  }
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return {
    median_ms: sorted.length % 2 ? sorted[Math.floor(sorted.length / 2)] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2,
    min_ms: sorted[0], max_ms: sorted.at(-1),
    stdev_ms: Math.sqrt(samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / samples.length),
    samples_ms: samples
  };
}

for (const count of sizes) {
  const cases = [
    ["appendChild", snapshotModes],
    ["insertBeforeNull", ["none"]],
    ["appendSingle", ["none"]],
    ["appendBatch", ["none", "after_operation_discard", "after_operation_retain"]],
    ["fragmentPopulation", ["none"]],
    ["populatedFragmentInsertion", ["none", "after_operation_discard", "after_operation_retain"]]
  ];
  for (const [operation, modes] of cases) {
    for (const mode of modes) {
      const trials = Math.max(...revisions.map(revision => trialsFor(count, operation, mode)));
      const warmups = count <= 1000 ? 1 : 0;
      const samples = Object.fromEntries(revisions.map(revision => [revision.name, []]));
      const memory = Object.fromEntries(revisions.map(revision => [revision.name, []]));
      for (let warmup = 0; warmup < warmups; warmup++) {
        for (const revision of revisions) {
          const context = prepare(revision, count, operation);
          const retained = [];
          perform(context, operation, mode, retained);
        }
      }
      for (let trial = 0; trial < trials; trial++) {
        const order = trial % 2 ? [...revisions].reverse() : revisions;
        for (const revision of order) {
          const context = prepare(revision, count, operation);
          const retained = [];
          globalThis.gc?.();
          const before = process.memoryUsage();
          const start = performance.now();
          perform(context, operation, mode, retained);
          const elapsed = performance.now() - start;
          const during = process.memoryUsage();
          globalThis.gc?.();
          const postGcRetained = process.memoryUsage();
          verify(context, operation, count, mode, retained);
          memory[revision.name].push({
            transient_heap_bytes: during.heapUsed - before.heapUsed,
            post_gc_with_retained_snapshots_heap_bytes: postGcRetained.heapUsed - before.heapUsed,
            transient_rss_bytes: during.rss - before.rss,
            post_gc_with_retained_snapshots_rss_bytes: postGcRetained.rss - before.rss,
            retained_snapshot_count: retained.length
          });
          samples[revision.name].push(elapsed);
          retained.length = 0;
          globalThis.gc?.();
        }
      }
      const record = {
        count, operation, snapshot_mode: mode, trials, warmups,
        timings: Object.fromEntries(revisions.map(revision => [revision.name, stats(samples[revision.name])])),
        memory: Object.fromEntries(revisions.map(revision => [revision.name, memory[revision.name]]))
      };
      records.push(record);
      process.stderr.write(`${operation} ${mode} ${count}: DOM01.10 ${record.timings["DOM01.10"].median_ms.toFixed(3)} ms, DOM02.1 ${record.timings["DOM02.1"].median_ms.toFixed(3)} ms (${trials} trials)\n`);
    }
  }
}

const independentDocumentRecords = [];
for (const revision of revisions) {
  const samples = [];
  const memory = [];
  for (let trial = 0; trial < 10; trial++) {
    globalThis.gc?.();
    const before = process.memoryUsage();
    const documents = [];
    const start = performance.now();
    for (let index = 0; index < 1000; index++) documents.push(revision.createDocumentEnvironment());
    const elapsed = performance.now() - start;
    const during = process.memoryUsage();
    globalThis.gc?.();
    const retained = process.memoryUsage();
    documents.length = 0;
    globalThis.gc?.();
    const reclaimed = process.memoryUsage();
    samples.push(elapsed);
    memory.push({
      transient_heap_bytes: during.heapUsed - before.heapUsed,
      post_gc_while_retained_heap_bytes: retained.heapUsed - before.heapUsed,
      post_release_gc_heap_bytes: reclaimed.heapUsed - before.heapUsed,
      transient_rss_bytes: during.rss - before.rss,
      post_release_gc_rss_bytes: reclaimed.rss - before.rss
    });
  }
  independentDocumentRecords.push({
    revision: revision.name,
    count_per_trial: 1000,
    trials: 10,
    timings: stats(samples),
    memory
  });
}

console.log(JSON.stringify({
  schema: "dom02.1-child-storage-v1",
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  kernel: os.release(),
  cpu: os.cpus()[0]?.model,
  logical_cpus: os.cpus().length,
  total_memory_bytes: os.totalmem(),
  flags: process.execArgv,
  revisions: { DOM01_10: "b1d0eb7087e169b90b93d8b8addaf0ac16ca1c52", DOM02_1: "working tree at benchmark time" },
  gc: typeof globalThis.gc === "function" ? "explicit GC before timed operation and after operation for retained-heap sample" : "unavailable",
  records,
  independent_document_creation_and_disposal: independentDocumentRecords
}, null, 2));
