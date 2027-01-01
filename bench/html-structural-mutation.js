import { performance } from "node:perf_hooks";
import { HTMLScanner } from "../src/server.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

const trials = Number(process.env.BENCH_TRIALS || 3);
const batches = [100, 1000, 10000];

function median(values) {
  values.sort((a, b) => a - b);
  return Number(values[Math.floor(values.length / 2)].toFixed(3));
}

function measure(name, count, prepare, operation) {
  const trialCount = count >= 10000 ? 1 : trials;
  const timings = [];
  let memory = null;
  let resultBytes = null;
  for (let trial = 0; trial < trialCount; trial++) {
    const context = prepare(count);
    globalThis.gc?.();
    const before = process.memoryUsage();
    const start = performance.now();
    const result = operation(context, count);
    timings.push(performance.now() - start);
    const after = process.memoryUsage();
    globalThis.gc?.();
    const reclaimed = process.memoryUsage();
    if (trial === trialCount - 1) memory = {
      heap_delta_bytes: after.heapUsed - before.heapUsed,
      rss_delta_bytes: after.rss - before.rss,
      post_gc_heap_delta_bytes: reclaimed.heapUsed - before.heapUsed,
      post_gc_rss_delta_bytes: reclaimed.rss - before.rss
    };
    if (typeof result === "string") resultBytes = Buffer.byteLength(result);
  }
  const medianMs = median(timings);
  return { name, count, trials: trialCount, median_ms: medianMs, us_per_node: Number((medianMs * 1000 / count).toFixed(3)), output_bytes: resultBytes, memory };
}

function document() { return new HTMLScanner("").document; }
function makeNodes(doc, count, attributes = false) {
  const nodes = [];
  for (let index = 0; index < count; index++) {
    const node = doc.createElement("section");
    if (attributes) {
      node.setAttribute("data-index", index);
      node.setAttribute("class", "row item");
      node.setAttribute("aria-label", `item ${index}`);
    }
    node.textContent = `row ${index} & value`;
    nodes.push(node);
  }
  return nodes;
}
function parentWithChildren(count, attributes = false) {
  const doc = document();
  const parent = doc.createElement("main");
  parent.append(...makeNodes(doc, count, attributes));
  return { doc, parent };
}

const results = [];
results.push(measure("eager_parse", 1, () => "<main><p>text &amp; value</p></main>", source => new HTMLScanner(source).toString()));
results.push(measure("single_node_insertion", 1, () => {
  const doc = document();
  return { parent: doc.createElement("main"), node: doc.createElement("p") };
}, ({ parent, node }) => { parent.appendChild(node); return parent.childNodes.length; }));

for (const count of batches) {
  results.push(measure("create_nodes_only", count, () => document(), (doc, size) => makeNodes(doc, size).length));
  results.push(measure("repeated_individual_append", count, () => {
    const doc = document();
    return { parent: doc.createElement("main"), nodes: makeNodes(doc, count) };
  }, ({ parent, nodes }) => { for (const node of nodes) parent.appendChild(node); return parent.childNodes.length; }));
  results.push(measure("batched_append", count, () => {
    const doc = document();
    return { parent: doc.createElement("main"), nodes: makeNodes(doc, count) };
  }, ({ parent, nodes }) => { parent.append(...nodes); return parent.childNodes.length; }));
  results.push(measure("same_parent_move", count, () => parentWithChildren(count), ({ parent }) => {
    const first = parent.firstChild;
    parent.appendChild(first);
    return parent.lastChild === first;
  }));
  results.push(measure("cross_parent_move_batch", count, () => {
    const doc = document();
    const source = doc.createElement("source");
    const destination = doc.createElement("destination");
    source.append(...makeNodes(doc, count, true));
    return { source, destination };
  }, ({ source, destination }) => {
    const moving = source.childNodes;
    destination.append(...moving);
    return `${source.childNodes.length}:${destination.childNodes.length}`;
  }));
  results.push(measure("remove_all_batched", count, () => parentWithChildren(count), ({ parent }) => {
    parent.replaceChildren();
    return parent.childNodes.length;
  }));
  results.push(measure("replace_one", count, () => {
    const { doc, parent } = parentWithChildren(count);
    return { parent, replacement: doc.createElement("replacement") };
  }, ({ parent, replacement }) => {
    const old = parent.firstChild;
    parent.replaceChild(replacement, old);
    return old.parentNode === null;
  }));
  results.push(measure("shallow_clone_batch", count, () => {
    const { parent } = parentWithChildren(1, true);
    return parent.firstChild;
  }, (source, size) => { let last; for (let i = 0; i < size; i++) last = source.cloneNode(); return last.attributes.length; }));
  results.push(measure("deep_clone_attribute_heavy", count, () => parentWithChildren(count, true).parent, source => {
    const clone = source.cloneNode(true);
    return clone.childNodes.length;
  }));
  results.push(measure("cross_document_import_batch", count, () => {
    const sourceDoc = document();
    const targetDoc = document();
    const source = sourceDoc.createElement("source");
    source.append(...makeNodes(sourceDoc, count, true));
    return { targetDoc, source };
  }, ({ targetDoc, source }) => {
    const imported = targetDoc.importNode(source, true);
    return imported.childNodes.length;
  }));
  results.push(measure("cross_document_adopt_subtree", count, () => {
    const sourceDoc = document();
    const targetDoc = document();
    const source = sourceDoc.createElement("source");
    source.append(...makeNodes(sourceDoc, count, true));
    sourceDoc.appendChild(source);
    return { source, targetDoc };
  }, ({ source, targetDoc }) => {
    const adopted = targetDoc.adoptNode(source);
    return adopted.childNodes.length;
  }));
  results.push(measure("final_serialization_attribute_heavy", count, () => parentWithChildren(count, true).parent, parent => serializeHTML(parent)));
  results.push(measure("complete_programmatic_document_build", count, () => {
    const doc = document();
    const root = doc.createElement("main");
    doc.appendChild(root);
    const nodes = makeNodes(doc, count, true);
    return { doc, root, nodes };
  }, ({ root, nodes }) => { root.append(...nodes); return serializeHTML(root); }));
  results.push(measure("render_like_detached_create_serialize", count, () => document(), (doc, size) => {
    let bytes = 0;
    for (let index = 0; index < size; index++) {
      const element = doc.createElement("div");
      element.setAttribute("class", "result");
      element.textContent = `row ${index} & value`;
      bytes += serializeHTML(element).length;
    }
    return bytes;
  }));
}

const deepDepth = Number(process.env.BENCH_DEEP_DEPTH || 3000);
results.push(measure("deep_tree_clone_and_serialization", deepDepth, () => {
  const source = new HTMLScanner(`${"<n>".repeat(deepDepth)}deep${"</n>".repeat(deepDepth)}`).document.documentElement;
  return source;
}, source => serializeHTML(source.cloneNode(true))));

console.log(JSON.stringify({ node: process.version, trials, gc_available: Boolean(globalThis.gc), batches, results }, null, 2));
