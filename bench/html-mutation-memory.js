import os from "node:os";
import { pathToFileURL } from "node:url";

const baselineRoot = process.argv[2];
if (!baselineRoot) throw new Error("Usage: node --expose-gc bench/html-mutation-memory.js <DOM02.1-worktree>");
const revisions = [];
for (const revision of [{ name: "DOM02.1", root: baselineRoot }, { name: "DOM02.2", root: process.cwd() }]) {
  const module = await import(pathToFileURL(`${revision.root}/src/modules/html/html-parser.js`));
  revisions.push({ ...revision, ...module });
}
const sizes = (process.env.DOM22_MEMORY_SIZES || "1000,10000").split(",").map(Number);
const operations = ["crossParentMove", "removeAndReinsert", "crossDocumentOwnership", "retainedSnapshots"];

function fixture(revision, count, operation) {
  const document = revision.createDocumentEnvironment().document;
  const parent = document.createElement("main");
  const source = document.createElement("source");
  const target = document.createElement("target");
  const nodes = Array.from({ length: count }, (_, i) => document.createElement(`n${i}`));
  const parentNodes = Array.from({ length: count }, (_, i) => document.createElement(`p${i}`));
  const destinationNodes = Array.from({ length: count }, (_, i) => document.createElement(`d${i}`));
  source.append(...nodes);
  target.append(...destinationNodes);
  if (operation !== "retainedSnapshots") parent.append(...parentNodes);
  if (operation === "crossDocumentOwnership") {
    const foreignDocument = revision.createDocumentEnvironment().document;
    const sourceDocument = revision.parseHTML("<root>" + "<branch>".repeat(count) + "x" + "</branch>".repeat(count) + "</root>");
    return { document, parent, source, target, nodes, foreignDocument, sourceDocument, deepRoot: sourceDocument.documentElement, deepTarget: foreignDocument.createElement("target") };
  }
  return { document, parent, source, target, nodes, parentNodes, destinationNodes };
}

function mutate(context, operation, count) {
  switch (operation) {
    case "crossParentMove": for (let index = 0; index < count; index++) context.target.appendChild(context.source.firstChild); break;
    case "removeAndReinsert":
      for (let index = 0; index < count; index++) {
        const node = context.parent.removeChild(context.parent.firstChild);
        context.parent.appendChild(node);
      }
      break;
    case "crossDocumentOwnership":
      for (let index = 0; index < 10; index++) {
        context.deepTarget.appendChild(context.deepRoot);
        context.sourceDocument.appendChild(context.deepRoot);
      }
      break;
    case "retainedSnapshots":
      context.snapshots = [];
      for (const node of context.nodes) {
        context.parent.appendChild(node);
        context.snapshots.push(context.parent.childNodes);
      }
      break;
    default: throw new Error(operation);
  }
}

const records = [];
for (const count of sizes) for (const operation of operations) {
  const trials = count <= 1000 ? 5 : 1;
  const byRevision = {};
  for (const revision of revisions) {
    const samples = [];
    for (let trial = 0; trial < trials; trial++) {
      const context = fixture(revision, count, operation);
      if (global.gc) global.gc();
      const before = process.memoryUsage();
      mutate(context, operation, count);
      const transient = process.memoryUsage();
      if (global.gc) global.gc();
      const after = process.memoryUsage();
      samples.push({
        heap_before_bytes: before.heapUsed,
        heap_transient_bytes: transient.heapUsed,
        heap_post_gc_bytes: after.heapUsed,
        heap_transient_growth_bytes: transient.heapUsed - before.heapUsed,
        heap_post_gc_delta_bytes: after.heapUsed - before.heapUsed,
        rss_before_bytes: before.rss,
        rss_transient_bytes: transient.rss,
        rss_post_gc_bytes: after.rss,
        retained_snapshot_count: context.snapshots?.length ?? 0
      });
      context.snapshots = null;
    }
    byRevision[revision.name.replace(".", "_")] = samples;
  }
  records.push({ operation, count, trials, measurements: byRevision });
}
console.log(JSON.stringify({ schema: "dom02.2-mutation-memory-v1", node: process.version,
  platform: process.platform, arch: process.arch, kernel: os.release(), cpu: os.cpus()[0]?.model,
  logical_cpus: os.cpus().length, flags: process.execArgv,
  revisions: { DOM02_1: "2cec17dbd8abff4d86e1bbc03ca6f885696ae976", DOM02_2: "working tree" }, records }, null, 2));
