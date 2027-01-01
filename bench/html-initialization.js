import os from "node:os";
import { createHash } from "node:crypto";
import { performance, PerformanceObserver } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { makeDocument } from "./html-scanner-fixtures.js";

const [dom01Root, dom22Root, dom23Root = process.cwd(), scannerRoot = "/tmp/cp02-worktrees/dev"] = process.argv.slice(2);
if (!dom01Root || !dom22Root) throw new Error("Usage: node --expose-gc bench/html-initialization.js <DOM01.1> <DOM02.2> [DOM02.3] [original-utils]");
const versions = [];
for (const [name, root] of [["DOM01_1", dom01Root], ["DOM02_2", dom22Root], ["DOM02_3", dom23Root]]) {
  const parser = await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`));
  let serializer = null;
  try { serializer = await import(pathToFileURL(`${root}/src/modules/html/html-serializer.js`)); } catch {}
  versions.push({ name, root, parser, serializer });
}
const scannerModule = await import(pathToFileURL(`${scannerRoot}/src/modules/html/html-scanner.js`));
const trials = Number(process.env.DOM23_TRIALS || 10);
const warmups = Number(process.env.DOM23_WARMUPS || 2);
const profiles = ["no-attributes", "realistic", "wide", "deep", "attribute-heavy", "text-raw", "template-heavy"];
const sizes = (process.env.DOM23_SIZES || "100,1000,10000,50000").split(",").map(Number);
const parseRecords = [];
const serializationRecords = [];
const scannerRecords = [];
const nodeCreationRecords = [];

function noAttributeDocument(count) {
  return `<main>${"<div><span>plain</span></div>".repeat(Math.max(1, count))}</main>`;
}
function templateDocument(count) {
  return `<main>${"<template data-kind='x'><section><b>template</b></section></template>".repeat(Math.max(1, count))}</main>`;
}
function sourceFor(profile, count) {
  if (profile === "no-attributes") return noAttributeDocument(count);
  if (profile === "template-heavy") return templateDocument(count);
  return makeDocument(profile, count);
}
function maxCount(profile) { return profile === "text-raw" || profile === "template-heavy" ? 10000 : 50000; }
function memory() { const { heapUsed, rss, external } = process.memoryUsage(); return { heap_used_bytes: heapUsed, rss_bytes: rss, external_bytes: external }; }
function summarize(samples) {
  const values = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return { median_ms: values.length % 2 ? values[(values.length - 1) / 2] : (values[values.length / 2 - 1] + values[values.length / 2]) / 2,
    min_ms: values[0], max_ms: values.at(-1), mean_ms: mean,
    stdev_ms: Math.sqrt(samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / samples.length), samples_ms: samples };
}
function attributesOf(version, node) {
  if (version.parser.getInternalAttributes) return version.parser.getInternalAttributes(node);
  return node.attributes;
}
function inspect(version, root, includeTemplateContent = true) {
  const stack = [root];
  let nodes = 0, elements = 0, textNodes = 0, comments = 0, attributes = 0, templates = 0;
  let checksum = 2166136261;
  while (stack.length) {
    const node = stack.pop();
    nodes++;
    checksum = Math.imul(checksum ^ (node.nodeType || 0), 16777619);
    if (node.nodeType === 1) {
      elements++;
      const attrs = attributesOf(version, node);
      const attrValues = attrs instanceof Map ? attrs : [...attrs].map(attr => [attr.name, attr.value]);
      attributes += attrValues.size ?? attrValues.length;
      for (const [name, value] of attrValues) {
        for (let i = 0; i < name.length; i++) checksum = Math.imul(checksum ^ name.charCodeAt(i), 16777619);
        for (let i = 0; i < String(value).length; i++) checksum = Math.imul(checksum ^ String(value).charCodeAt(i), 16777619);
      }
      if (node.localName?.toLowerCase() === "template") {
        templates++;
        const content = version.parser.getTemplateContent?.(node) ?? null;
        if (includeTemplateContent && content) stack.push(...content.childNodes);
      }
    } else if (node.nodeType === 3) textNodes++;
    else if (node.nodeType === 8) comments++;
    const children = node.childNodes ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return { nodes, elements, text_nodes: textNodes, comments, attributes, templates, checksum: checksum >>> 0 };
}

const gcObserver = new PerformanceObserver(() => {});
gcObserver.observe({ entryTypes: ["gc"] });
for (const profile of profiles) for (const count of sizes.filter(value => value <= maxCount(profile))) {
  const source = sourceFor(profile, count);
  const samples = Object.fromEntries(versions.map(version => [version.name, []]));
  const memorySamples = Object.fromEntries(versions.map(version => [version.name, []]));
  const shapeResults = {};
  const serializeSamples = Object.fromEntries(versions.filter(v => v.serializer).map(version => [version.name, []]));
  const serializedHashes = {};
  for (let warmup = 0; warmup < warmups; warmup++) for (const version of versions) {
    const document = version.parser.parseHTML(source);
    inspect(version, document);
    if (version.serializer) version.serializer.serializeHTML(document);
  }
  for (let trial = 0; trial < trials; trial++) for (const version of (trial % 2 ? [...versions].reverse() : versions)) {
    if (global.gc) global.gc();
    gcObserver.takeRecords();
    const before = memory();
    const start = performance.now();
    const document = version.parser.parseHTML(source);
    const parseMs = performance.now() - start;
    const transient = memory();
    const gcEntries = gcObserver.takeRecords();
    if (global.gc) global.gc();
    const postGcBeforeSerialize = memory();
    const shape = inspect(version, document);
    if (!shapeResults[version.name]) shapeResults[version.name] = shape;
    else if (JSON.stringify(shapeResults[version.name]) !== JSON.stringify(shape)) throw new Error(`${profile}/${count}: unstable shape for ${version.name}`);
    const sampleIndex = samples[version.name].length;
    samples[version.name].push(parseMs);
    memorySamples[version.name].push({
      transient_heap_growth_bytes: transient.heap_used_bytes - before.heap_used_bytes,
      post_gc_heap_delta_bytes: postGcBeforeSerialize.heap_used_bytes - before.heap_used_bytes,
      transient_rss_delta_bytes: transient.rss_bytes - before.rss_bytes,
      post_gc_rss_delta_bytes: postGcBeforeSerialize.rss_bytes - before.rss_bytes,
      gc_events_during_parse: gcEntries.length,
      gc_duration_during_parse_ms: gcEntries.reduce((sum, entry) => sum + entry.duration, 0)
    });
    if (version.serializer) {
      const startSerialize = performance.now();
      const output = version.serializer.serializeHTML(document);
      serializeSamples[version.name].push(performance.now() - startSerialize);
      serializedHashes[version.name] = `${output.length}:${createHash("sha256").update(output).digest("hex")}`;
    }
    if (sampleIndex < 0) throw new Error("unreachable");
  }
  const compared = ["DOM02_2", "DOM02_3"];
  if (shapeResults.DOM02_2 && shapeResults.DOM02_3 && JSON.stringify(shapeResults.DOM02_2) !== JSON.stringify(shapeResults.DOM02_3)) {
    throw new Error(`${profile}/${count}: DOM02.2 and DOM02.3 structure differs`);
  }
  if (serializedHashes.DOM02_2 && serializedHashes.DOM02_3 && serializedHashes.DOM02_2 !== serializedHashes.DOM02_3) {
    throw new Error(`${profile}/${count}: DOM02.2 and DOM02.3 serialized output differs`);
  }
  parseRecords.push({ profile, requested_elements: count, source_characters: source.length, source_bytes: Buffer.byteLength(source),
    trials, warmups, shape: shapeResults, parse_timings: Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, summarize(values)])),
    memory: memorySamples });
  serializationRecords.push({ profile, requested_elements: count, serialized_hashes: serializedHashes,
    timings: Object.fromEntries(Object.entries(serializeSamples).map(([name, values]) => [name, summarize(values)])) });
  console.error(`completed parser profile=${profile} elements=${count}`);
}

for (const count of [100, 1000]) {
  const source = makeDocument("realistic", count);
  const scannerTiming = { construct_only: [], first_full_query: [], unchanged_toString: [] };
  let countChecksum = 0;
  const scannerTrials = trials;
  for (let warmup = 0; warmup < 2; warmup++) {
    const scanner = new scannerModule.HTMLScanner(source);
    scanner.querySelectorAll({});
    scanner.toString();
  }
  for (let trial = 0; trial < scannerTrials; trial++) {
    global.gc?.();
    let start = performance.now();
    const scanner = new scannerModule.HTMLScanner(source);
    scannerTiming.construct_only.push(performance.now() - start);
    start = performance.now();
    const matched = scanner.querySelectorAll({});
    scannerTiming.first_full_query.push(performance.now() - start);
    countChecksum = matched.length;
    start = performance.now();
    const output = scanner.toString();
    scannerTiming.unchanged_toString.push(performance.now() - start);
    if (output !== source) throw new Error("Original HTMLScanner changed unchanged source");
  }
  scannerRecords.push({ requested_elements: count, output_handle_count: countChecksum, trials: scannerTrials, warmups: 2,
    timings: Object.fromEntries(Object.entries(scannerTiming).map(([name, values]) => [name, summarize(values)])) });
}

for (const count of [1000, 10000]) for (const kind of ["element_no_attributes", "element_three_attributes", "text", "comment", "template", "document_window"]) {
  const nodeSamples = { DOM02_2: [], DOM02_3: [] };
  const memoryResults = { DOM02_2: [], DOM02_3: [] };
  for (let trial = 0; trial < (count === 1000 ? 10 : 5); trial++) for (const version of [versions[1], versions[2]]) {
    global.gc?.();
    const before = memory();
    const doc = version.parser.createDocumentEnvironment().document;
    const start = performance.now();
    if (kind === "document_window") {
      for (let i = 0; i < count; i++) version.parser.createDocumentEnvironment();
    } else {
      const nodes = [];
      for (let i = 0; i < count; i++) {
        if (kind === "element_no_attributes") nodes.push(doc.createElement("div"));
        else if (kind === "element_three_attributes") {
          const element = doc.createElement("div");
          element.setAttribute("data-one", "1"); element.setAttribute("data-two", "2"); element.setAttribute("data-three", "3");
          nodes.push(element);
        } else if (kind === "text") nodes.push(doc.createTextNode("sample text & value"));
        else if (kind === "comment") nodes.push(doc.createComment("sample comment"));
        else if (kind === "template") nodes.push(doc.createElement("template"));
      }
      if (nodes.length !== count) throw new Error(`${kind}: node count mismatch`);
    }
    nodeSamples[version.name].push(performance.now() - start);
    const after = memory();
    memoryResults[version.name].push({ heap_delta_bytes: after.heap_used_bytes - before.heap_used_bytes,
      rss_delta_bytes: after.rss_bytes - before.rss_bytes });
  }
  nodeCreationRecords.push({ count, kind, trials: count === 1000 ? 10 : 5,
    timings: Object.fromEntries(Object.entries(nodeSamples).map(([name, values]) => [name, summarize(values)])), memory: memoryResults });
}

console.log(JSON.stringify({ schema: "dom02.3-initialization-v1", node: process.version, platform: process.platform,
  arch: process.arch, kernel: os.release(), cpu: os.cpus()[0]?.model, logical_cpus: os.cpus().length,
  gc_exposed: Boolean(global.gc), revisions: { DOM01_1: "c1f17b93f7f67a7d5bb586f2bff468ebeee18cc2",
    DOM02_2: "c4a41ef603559f53ce13354401840fd4f0570d25", DOM02_3: "working tree", original_scanner: "3a6d3f004ba3de627fb6091e035d8f6cc85070fb" },
  parse_records: parseRecords, serialization_records: serializationRecords, original_scanner_records: scannerRecords,
  node_creation_records: nodeCreationRecords }, null, 2));
