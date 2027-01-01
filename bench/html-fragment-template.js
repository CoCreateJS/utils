import { performance } from "node:perf_hooks";
import { parseHTML } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

const trials = Number(process.env.BENCH_TRIALS || 3);
const sizes = [100, 1000, 10000];

function document() { return parseHTML(""); }

function createNodes(ownerDocument, count, templateMode = false) {
  const nodes = [];
  for (let index = 0; index < count; index++) {
    const node = ownerDocument.createElement(templateMode ? "template" : "section");
    if (templateMode) node.innerHTML = `<b data-index="${index}">row &amp; ${index}</b>`;
    else node.textContent = `row ${index} & value`;
    nodes.push(node);
  }
  return nodes;
}

function median(values) {
  values.sort((a, b) => a - b);
  return Number(values[Math.floor(values.length / 2)].toFixed(3));
}

function measure(name, count, setup, operation) {
  const runCount = name === "node_create_only" && count >= 10000 ? 7 : count >= 10000 ? 1 : trials;
  const timings = [];
  let memory = null;
  let outputBytes = null;
  for (let trial = 0; trial < runCount; trial++) {
    let context = setup(count);
    globalThis.gc?.();
    const before = process.memoryUsage();
    const start = performance.now();
    let value = operation(context, count);
    timings.push(performance.now() - start);
    const after = process.memoryUsage();
    if (typeof value === "string") outputBytes = Buffer.byteLength(value);
    context = null;
    value = null;
    globalThis.gc?.();
    const reclaimed = process.memoryUsage();
    if (trial === runCount - 1) memory = {
      heap_delta_bytes: after.heapUsed - before.heapUsed,
      rss_delta_bytes: after.rss - before.rss,
      post_gc_heap_delta_bytes: reclaimed.heapUsed - before.heapUsed,
      post_gc_rss_delta_bytes: reclaimed.rss - before.rss
    };
  }
  const medianMs = median(timings);
  return { name, count, trials: runCount, median_ms: medianMs, samples_ms: timings, us_per_node: Number((medianMs * 1000 / count).toFixed(3)), output_bytes: outputBytes, memory };
}

const results = [];
const ordinary = (size, count) => `<main>${"<section data-x=\"1\">value &amp;</section>".repeat(count)}</main>`;
const templates = (size, count) => `<main>${"<template><b data-x=\"1\">value &amp;</b><textarea>&amp;</textarea></template>".repeat(count)}</main>`;

for (const count of sizes) {
  results.push(measure("ordinary_eager_parse", count, size => ordinary(size, size), html => parseHTML(html)));
  results.push(measure("template_heavy_eager_parse", count, size => templates(size, size), html => parseHTML(html)));
  results.push(measure("fragment_create", count, () => document(), (doc, size) => {
    let fragment;
    for (let index = 0; index < size; index++) fragment = doc.createDocumentFragment();
    return fragment.nodeType;
  }));
  results.push(measure("node_create_only", count, () => document(), (doc, size) => createNodes(doc, size).length));
  results.push(measure("fragment_population_batch", count, size => {
    const doc = document();
    return { fragment: doc.createDocumentFragment(), nodes: createNodes(doc, size) };
  }, ({ fragment, nodes }) => { fragment.append(...nodes); return fragment.childNodes.length; }));
  results.push(measure("individual_destination_insertion", count, size => {
    const doc = document();
    return { parent: doc.createElement("main"), nodes: createNodes(doc, size) };
  }, ({ parent, nodes }) => {
    for (const node of nodes) parent.appendChild(node);
    return parent.childNodes.length;
  }));
  results.push(measure("batched_destination_append", count, size => {
    const doc = document();
    return { parent: doc.createElement("main"), nodes: createNodes(doc, size) };
  }, ({ parent, nodes }) => {
    parent.append(...nodes);
    return parent.childNodes.length;
  }));
  results.push(measure("fragment_destination_insertion", count, size => {
    const doc = document();
    const parent = doc.createElement("main");
    const fragment = doc.createDocumentFragment();
    fragment.append(...createNodes(doc, size));
    return { parent, fragment };
  }, ({ parent, fragment }) => {
    const nodes = fragment.childNodes;
    parent.appendChild(fragment);
    return `${nodes.length}:${fragment.childNodes.length}:${parent.childNodes.length}`;
  }));
  results.push(measure("fragment_replacement", count, size => {
    const doc = document();
    const parent = doc.createElement("main");
    parent.append(doc.createElement("before"), doc.createElement("old"), doc.createElement("after"));
    const fragment = doc.createDocumentFragment();
    fragment.append(...createNodes(doc, size));
    return { parent, fragment, old: parent.children[1] };
  }, ({ parent, fragment, old }) => {
    parent.replaceChild(fragment, old);
    return parent.childNodes.length;
  }));
  results.push(measure("fragment_deep_clone", count, size => {
    const doc = document();
    const fragment = doc.createDocumentFragment();
    const wrapper = doc.createElement("main");
    wrapper.append(...createNodes(doc, size));
    fragment.append(wrapper);
    return fragment;
  }, fragment => fragment.cloneNode(true).childNodes.length));
  results.push(measure("template_deep_clone", count, size => {
    const doc = document();
    const template = doc.createElement("template");
    template.content.append(...createNodes(doc, size, true));
    return template;
  }, template => template.cloneNode(true).content.childNodes.length));
  results.push(measure("template_serialization", count, size => {
    const doc = document();
    const template = doc.createElement("template");
    template.content.append(...createNodes(doc, size, true));
    return template;
  }, template => serializeHTML(template)));
  results.push(measure("complete_document_serialization", count, size => {
    const doc = document();
    const root = doc.createElement("main");
    root.append(...createNodes(doc, size, true));
    doc.append(root);
    return doc;
  }, doc => serializeHTML(doc)));
  results.push(measure("repeated_independent_document_processing", count, size => ({ html: ordinary(size, 1) }), ({ html }, size) => {
    let bytes = 0;
    for (let index = 0; index < size; index++) bytes += serializeHTML(parseHTML(html)).length;
    return bytes;
  }));
}

console.log(JSON.stringify({ node: process.version, trials, gc_available: Boolean(globalThis.gc), sizes, results, notes: {
  ordinary_eager_parse: "parses one document with count element children",
  template_heavy_eager_parse: "parses one document with count template elements and eager template content",
  fragment_population_batch: "node creation occurs in setup; operation populates the fragment once",
  individual_destination_insertion: "nodes are created before timing and appended one at a time",
  fragment_destination_insertion: "fragment and children are created/populated before timing; operation inserts the fragment once",
  memory: "heap and RSS deltas are runtime snapshots, not retained-memory estimates"
} }, null, 2));
