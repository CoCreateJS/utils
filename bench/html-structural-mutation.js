import os from "node:os";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

const baselineRoot = process.argv[2];
if (!baselineRoot) throw new Error("Usage: node --expose-gc bench/html-structural-mutation.js <DOM02.1-worktree>");
const revisions = [];
for (const revision of [{ name: "DOM02.1", root: baselineRoot }, { name: "DOM02.2", root: process.cwd() }]) {
  const module = await import(pathToFileURL(`${revision.root}/src/modules/html/html-parser.js`));
  revisions.push({ ...revision, createDocumentEnvironment: module.createDocumentEnvironment, parseHTML: module.parseHTML });
}

const sizes = (process.env.DOM22_SIZES || "100,1000,5000,10000").split(",").map(Number);
const records = [];
const allOperations = ["insertBeginning", "insertMiddle", "insertEnd", "insertArbitrary", "removeBeginning",
  "removeMiddle", "removeEnd", "sameParentRotate", "crossParentMove", "singleReplacement", "batchAppend",
  "batchMove", "fragmentInsert", "fragmentReplace", "crossDocumentDeepMove"];
const operations = process.env.DOM22_OPERATIONS ? process.env.DOM22_OPERATIONS.split(",") : allOperations;

function trialsFor(count) {
  if (process.env.DOM22_TRIALS) return Number(process.env.DOM22_TRIALS);
  return count <= 1000 ? 10 : count === 5000 ? 3 : 1;
}

function makeNodes(document, count, mixed = false) {
  return Array.from({ length: count }, (_, index) => {
    if (mixed && index % 3 === 1) return document.createTextNode(`text-${index}`);
    if (mixed && index % 3 === 2) return document.createComment(`comment-${index}`);
    return document.createElement(`n${index}`);
  });
}

function makeContext(revision, count, operation) {
  const document = revision.createDocumentEnvironment().document;
  const parent = document.createElement("main");
  const initial = makeNodes(document, count, true);
  const fresh = makeNodes(document, count, true);
  const source = document.createElement("source");
  const destination = document.createElement("destination");
  const sourceNodes = makeNodes(document, count, true);
  const destinationNodes = makeNodes(document, count, true);
  const fragment = document.createDocumentFragment();
  const fragmentNodes = makeNodes(document, count, true);
  parent.append(...initial);
  source.append(...sourceNodes);
  destination.append(...destinationNodes);
  fragment.append(...fragmentNodes);
  const references = initial.filter(node => node.parentNode === parent);
  const context = { document, parent, initial, fresh, source, destination, sourceNodes, destinationNodes, fragment, fragmentNodes, references };

  if (operation === "crossDocumentDeepMove") {
    const otherDocument = revision.createDocumentEnvironment().document;
    const nesting = "<deep>".repeat(count) + "end" + "</deep>".repeat(count);
    const sourceDocument = revision.parseHTML(nesting);
    context.deepRoot = sourceDocument.documentElement;
    context.deepParent = otherDocument.createElement("target");
    context.deepDocument = otherDocument;
  }
  return context;
}

function perform(context, operation, count) {
  const { parent, fresh, initial, source, destination, sourceNodes, fragment } = context;
  switch (operation) {
    case "insertBeginning": for (const node of fresh) parent.insertBefore(node, parent.firstChild); break;
    case "insertMiddle": {
      const reference = initial[Math.floor(initial.length / 2)];
      for (const node of fresh) parent.insertBefore(node, reference);
      break;
    }
    case "insertEnd": for (const node of fresh) parent.insertBefore(node, null); break;
    case "insertArbitrary":
      for (let index = 0; index < fresh.length; index++) parent.insertBefore(fresh[index], context.references[(index * 31) % context.references.length]);
      break;
    case "removeBeginning": for (let index = 0; index < count; index++) parent.removeChild(parent.firstChild); break;
    case "removeMiddle": for (let index = 0; index < count; index++) parent.removeChild(parent.childNodes[Math.floor(parent.childNodes.length / 2)]); break;
    case "removeEnd": for (let index = 0; index < count; index++) parent.removeChild(parent.lastChild); break;
    case "sameParentRotate": for (let index = 0; index < count; index++) parent.appendChild(parent.firstChild); break;
    case "crossParentMove": for (let index = 0; index < count; index++) destination.appendChild(source.firstChild); break;
    case "singleReplacement": for (let index = 0; index < count; index++) parent.replaceChild(fresh[index], parent.firstChild); break;
    case "batchAppend": parent.append(...fresh); break;
    case "batchMove": destination.append(...sourceNodes); break;
    case "fragmentInsert": parent.insertBefore(fragment, initial[Math.floor(initial.length / 2)]); break;
    case "fragmentReplace": parent.replaceChild(fragment, initial[Math.floor(initial.length / 2)]); break;
    case "crossDocumentDeepMove": context.deepParent.appendChild(context.deepRoot); break;
    default: throw new Error(`Unknown operation: ${operation}`);
  }
}

function verify(context, operation, count) {
  const parent = context.parent;
  const first = parent.firstChild;
  const last = parent.lastChild;
  if (operation === "insertBeginning" || operation === "insertMiddle" || operation === "insertEnd" || operation === "insertArbitrary") {
    if (parent.childNodes.length !== count * 2) throw new Error(`${operation}: wrong child count`);
    if (new Set(parent.childNodes).size !== count * 2) throw new Error(`${operation}: duplicate child identity`);
  }
  if (["removeBeginning", "removeMiddle", "removeEnd"].includes(operation) && parent.childNodes.length !== 0) throw new Error(`${operation}: children remain`);
  if (operation === "sameParentRotate" && parent.childNodes.length !== count) throw new Error("sameParentRotate: child count changed");
  if (operation === "crossParentMove" && (context.source.childNodes.length !== 0 || context.destination.childNodes.length !== count * 2)) throw new Error("crossParentMove: wrong child count");
  if (operation === "singleReplacement" && parent.childNodes.length !== count) throw new Error("singleReplacement: wrong child count");
  if (operation === "batchAppend" && parent.childNodes.length !== count * 2) throw new Error("batchAppend: wrong child count");
  if (operation === "batchMove" && (context.source.childNodes.length !== 0 || context.destination.childNodes.length !== count * 2)) throw new Error("batchMove: wrong child count");
  if (operation === "fragmentInsert" && (fragmentLength(context.fragment) !== 0 || parent.childNodes.length !== count * 2)) throw new Error("fragmentInsert: wrong child count");
  if (operation === "fragmentReplace" && (fragmentLength(context.fragment) !== 0 || parent.childNodes.length !== count * 2 - 1)) throw new Error("fragmentReplace: wrong child count");
  if (operation === "crossDocumentDeepMove" && (context.deepRoot.parentNode !== context.deepParent || context.deepRoot.ownerDocument !== context.deepDocument)) throw new Error("crossDocumentDeepMove: ownership mismatch");
  if (operation !== "crossDocumentDeepMove") {
    for (const node of [first, last]) if (node && node.parentNode !== parent) throw new Error(`${operation}: endpoint relationship mismatch`);
    if (first?.previousSibling || last?.nextSibling) throw new Error(`${operation}: boundary sibling mismatch`);
  }
}

function fragmentLength(fragment) { return fragment.childNodes.length; }
function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((sum, item) => sum + item, 0) / samples.length;
  const variance = samples.reduce((sum, item) => sum + (item - mean) ** 2, 0) / samples.length;
  return { median_ms: sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2,
    min_ms: sorted[0], max_ms: sorted.at(-1), mean_ms: mean, stdev_ms: Math.sqrt(variance), samples_ms: samples };
}

for (const count of sizes) for (const operation of operations) {
  const trials = trialsFor(count);
  const warmups = count <= 1000 ? 2 : 1;
  const samples = { DOM02_1: [], DOM02_2: [] };
  for (let warmup = 0; warmup < warmups; warmup++) {
    for (const revision of revisions) {
      const context = makeContext(revision, Math.min(count, 100), operation);
      perform(context, operation, Math.min(count, 100));
      verify(context, operation, Math.min(count, 100));
    }
  }
  for (let trial = 0; trial < trials; trial++) {
    const order = trial % 2 === 0 ? revisions : [...revisions].reverse();
    for (const revision of order) {
      const context = makeContext(revision, count, operation);
      if (global.gc) global.gc();
      const start = performance.now();
      perform(context, operation, count);
      samples[revision.name.replace(".", "_")].push(performance.now() - start);
      verify(context, operation, count);
    }
  }
  records.push({ operation, count, trials, warmups, timings: { DOM02_1: stats(samples.DOM02_1), DOM02_2: stats(samples.DOM02_2) } });
  console.error(`completed ${operation} at ${count} nodes (${trials} trials)`);
}

console.log(JSON.stringify({ schema: "dom02.2-structural-mutation-v1", node: process.version,
  platform: process.platform, arch: process.arch, kernel: os.release(), cpu: os.cpus()[0]?.model,
  logical_cpus: os.cpus().length, total_memory_bytes: os.totalmem(), flags: process.execArgv,
  revisions: { DOM02_1: "2cec17dbd8abff4d86e1bbc03ca6f885696ae976", DOM02_2: "working tree" },
  explicit_gc: Boolean(global.gc), records }, null, 2));
