import os from "node:os";
import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { NODE_TYPES, parseHTML } from "../src/modules/html/html-parser.js";
import { countDocument, makeDocument } from "./html-scanner-fixtures.js";

const trials = Number(process.env.PARSER_TRIALS || 5);
const warmups = Number(process.env.PARSER_WARMUPS || 1);
const maxSize = Number(process.env.PARSER_MAX_SIZE || 50000);
const sizes = [100, 1000, 10000, 50000].filter(size => size <= maxSize);
const profiles = ["realistic", "wide", "deep", "attribute-heavy", "text-raw"];
const fixture = readFileSync(new URL("../test/fixtures/html-scanner-document.html", import.meta.url), "utf8");

function inspectTree(document) {
  const pending = [[document, 0]];
  let nodeCount = 0, elementCount = 0, attributeCount = 0, maxDepth = 0;
  while (pending.length) {
    const [node, depth] = pending.pop();
    nodeCount++;
    if (node.nodeType === NODE_TYPES.ELEMENT) {
      elementCount++;
      attributeCount += typeof node.attributes.length === "number" ? node.attributes.length : node.attributes.size;
      maxDepth = Math.max(maxDepth, depth);
    }
    for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push([node.childNodes[index], depth + 1]);
  }
  return { elementCount, nodeCount, attributeCount, maxDepth };
}

function traverse(document, collection = "childNodes", include = () => true) {
  const pending = [document];
  let count = 0;
  while (pending.length) {
    const node = pending.pop();
    if (include(node)) count++;
    const children = node[collection];
    for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
  }
  return count;
}

function summarize(samples) {
  const values = [...samples].sort((a, b) => a - b);
  return {
    median_ms: +values[Math.floor(values.length / 2)].toFixed(3),
    min_ms: +values[0].toFixed(3),
    max_ms: +values.at(-1).toFixed(3),
    p95_ms: +values[Math.min(values.length - 1, Math.ceil(values.length * 0.95) - 1)].toFixed(3)
  };
}

const results = [];
const cases = profiles.flatMap(profile => sizes.map(requestedElements => ({
  profile,
  requestedElements,
  source: makeDocument(profile, requestedElements)
})));
cases.push({ profile: "comprehensive-fixture", requestedElements: null, source: fixture });

for (const { profile, requestedElements, source } of cases) {
  const timingSamples = [];
  for (let index = 0; index < warmups + trials; index++) {
    if (globalThis.gc) globalThis.gc();
    const heapBefore = process.memoryUsage();
    const start = performance.now();
    const document = parseHTML(source);
    const elapsed = performance.now() - start;
    const memoryAfter = process.memoryUsage();
    if (document.consumedLength !== source.length || document.source !== source) throw new Error(`Parser did not consume ${profile} input`);
    const actualShape = inspectTree(document);
    if (index >= warmups) {
      timingSamples.push(elapsed);
      if (index === warmups) {
        results.push({
          profile,
          requested_elements: requestedElements,
          shape: {
            ...actualShape,
            bytes: Buffer.byteLength(source),
            source_characters: source.length,
            fixture_counter_elements: countDocument(source).elements
          },
          parser_time: null,
          first_measured_heap_delta_bytes: memoryAfter.heapUsed - heapBefore.heapUsed,
          first_measured_rss_delta_bytes: memoryAfter.rss - heapBefore.rss
        });
      }
    }
  }
  const result = results.at(-1);
  result.parser_time = summarize(timingSamples);
  result.parser_time.trials = trials;
  result.parser_time.warmups = warmups;

  const document = parseHTML(source);
  const allNodes = [];
  const pending = [document];
  while (pending.length) {
    const node = pending.pop();
    allNodes.push(node);
    for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]);
  }
  const elementCount = result.shape.elementCount;
  const textCount = allNodes.filter(node => node.nodeType === NODE_TYPES.TEXT).length;
  const traversalCases = {
    complete_document: () => traverse(document),
    element_only: () => traverse(document, "children", node => node.nodeType === NODE_TYPES.ELEMENT),
    parent_access: () => allNodes.reduce((count, node) => count + (node.parentNode ? 1 : 0), 0),
    sibling_access: () => allNodes.reduce((count, node) => count + Number(Boolean(node.previousSibling)) + Number(Boolean(node.nextSibling)), 0),
    repeated_document_traversal_3x: () => traverse(document) + traverse(document) + traverse(document),
    text_node_enumeration: () => traverse(document, "childNodes", node => node.nodeType === NODE_TYPES.TEXT)
  };
  for (const [name, operation] of Object.entries(traversalCases)) {
    const expected = name === "element_only" ? elementCount :
      name === "parent_access" ? allNodes.length - 1 :
      name === "sibling_access" ? allNodes.reduce((count, node) => count + Number(Boolean(node.previousSibling)) + Number(Boolean(node.nextSibling)), 0) :
      name === "repeated_document_traversal_3x" ? allNodes.length * 3 :
      name === "text_node_enumeration" ? textCount : allNodes.length;
    for (let index = 0; index < warmups + trials; index++) {
      const start = performance.now();
      const count = operation();
      const elapsed = performance.now() - start;
      if (count !== expected) throw new Error(`Traversal benchmark ${name} returned ${count}, expected ${expected}`);
      if (index >= warmups) (result.traversal ??= {})[name] ??= [];
      if (index >= warmups) result.traversal[name].push(elapsed);
    }
  }
  for (const [name, samples] of Object.entries(result.traversal)) result.traversal[name] = summarize(samples);
}

console.log(JSON.stringify({
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu_model: os.cpus()[0]?.model || "unknown",
    logical_cpus: os.cpus().length,
    explicit_gc: typeof globalThis.gc === "function"
  },
  results
}, null, 2));
