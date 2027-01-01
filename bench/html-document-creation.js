import { performance } from "node:perf_hooks";
import { HTMLScanner } from "../src/server.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

const trials = Number(process.env.BENCH_TRIALS || 5);
const batches = [100, 1000, 10000];
const parseSource = `<main>${"<section data-value='one &amp; two'>text <b>bold</b></section>".repeat(100)}</main>`;
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";

function median(values) {
  values.sort((a, b) => a - b);
  return Number(values[Math.floor(values.length / 2)].toFixed(3));
}

function measure(name, count, operation, prepare = () => undefined) {
  const samples = [];
  let memory = null;
  let outputBytes = null;
  for (let trial = 0; trial < trials; trial++) {
    const context = prepare(count);
    globalThis.gc?.();
    const before = process.memoryUsage();
    const start = performance.now();
    const value = operation(context, count);
    samples.push(performance.now() - start);
    const after = process.memoryUsage();
    globalThis.gc?.();
    const reclaimed = process.memoryUsage();
    if (trial === trials - 1) memory = {
      heap_delta_bytes: after.heapUsed - before.heapUsed,
      rss_delta_bytes: after.rss - before.rss,
      post_gc_heap_delta_bytes: reclaimed.heapUsed - before.heapUsed,
      post_gc_rss_delta_bytes: reclaimed.rss - before.rss
    };
    if (typeof value === "string") outputBytes = Buffer.byteLength(value);
  }
  const medianMs = median(samples);
  return { name, count, median_ms: medianMs, us_per_node: Number((medianMs * 1000 / count).toFixed(3)), output_bytes: outputBytes, memory };
}

const results = [];
results.push(measure("eager_document_parse", 1, source => new HTMLScanner(source), () => parseSource));
for (const count of batches) {
  results.push(measure("createElement", count, (document, size) => Array.from({ length: size }, (_, i) => document.createElement(`x-node-${i}`)), () => new HTMLScanner("").document));
  results.push(measure("createTextNode", count, (document, size) => Array.from({ length: size }, (_, i) => document.createTextNode(`value ${i} &amp;`)), () => new HTMLScanner("").document));
  results.push(measure("createComment", count, (document, size) => Array.from({ length: size }, (_, i) => document.createComment(`note ${i}`)), () => new HTMLScanner("").document));
  results.push(measure("createAttribute", count, (document, size) => Array.from({ length: size }, (_, i) => document.createAttribute(`data-${i}`)), () => new HTMLScanner("").document));
  results.push(measure("createElementNS", count, (document, size) => Array.from({ length: size }, (_, i) => document.createElementNS(i % 2 ? SVG : MATHML, i % 2 ? "linearGradient" : "Mi")), () => new HTMLScanner("").document));
  results.push(measure("detached_subtree_build", count, (document, size) => {
    const roots = [];
    for (let i = 0; i < size; i++) {
      const root = document.createElement("article");
      root.setAttribute("data-index", i);
      root.innerHTML = "<h2>Title</h2><p>Text &amp; more</p>";
      roots.push(root);
    }
    return roots;
  }, () => new HTMLScanner("").document));
  results.push(measure("serialize_created_nodes", count, nodes => nodes.reduce((bytes, node) => bytes + serializeHTML(node).length, 0), () => {
    const document = new HTMLScanner("").document;
    const nodes = [];
    for (let i = 0; i < count; i++) {
      const element = document.createElement("p");
      element.textContent = `created ${i} & literal`;
      nodes.push(element);
    }
    return nodes;
  }));
  results.push(measure("render_like_creation_serialization", count, (document, size) => {
    let bytes = 0;
    for (let i = 0; i < size; i++) {
      const element = document.createElement("div");
      element.setAttribute("class", "result");
      element.textContent = `row ${i} & value`;
      bytes += serializeHTML(element).length;
    }
    return bytes;
  }, () => new HTMLScanner("").document));
}

console.log(JSON.stringify({ node: process.version, trials, gc_available: Boolean(globalThis.gc), batches, results }, null, 2));
