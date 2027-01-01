import os from "node:os";
import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { HTMLScanner } from "../src/server.js";
import { NODE_TYPES, parseHTML } from "../src/modules/html/html-parser.js";
import { serializeChildren, serializeHTML } from "../src/modules/html/html-serializer.js";
import { countDocument, makeDocument } from "./html-scanner-fixtures.js";

const trials = Number(process.env.SERIALIZER_TRIALS || 5);
const warmups = Number(process.env.SERIALIZER_WARMUPS || 1);
const maxSize = Number(process.env.SERIALIZER_MAX_SIZE || 50000);
const sizes = [100, 1000, 10000, 50000].filter(size => size <= maxSize);
const profiles = ["realistic", "wide", "deep", "attribute-heavy", "text-raw"];
const fixture = readFileSync(new URL("../test/fixtures/html-scanner-document.html", import.meta.url), "utf8");

function inspect(document) {
  const pending = [[document, 0]];
  let elements = 0, nodes = 0, attributes = 0, maxDepth = 0;
  while (pending.length) {
    const [node, depth] = pending.pop();
    nodes++;
    if (node.nodeType === NODE_TYPES.ELEMENT) {
      elements++;
      attributes += typeof node.attributes.length === "number" ? node.attributes.length : node.attributes.size;
      maxDepth = Math.max(maxDepth, depth);
    }
    for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push([node.childNodes[index], depth + 1]);
  }
  return { elements, nodes, attributes, maxDepth };
}

function stats(samples) {
  const ordered = [...samples].sort((a, b) => a - b);
  return {
    median_ms: +ordered[Math.floor(ordered.length / 2)].toFixed(3),
    min_ms: +ordered[0].toFixed(3),
    max_ms: +ordered.at(-1).toFixed(3),
    p95_ms: +ordered[Math.min(ordered.length - 1, Math.ceil(ordered.length * .95) - 1)].toFixed(3)
  };
}

function measure(operation, verify) {
  for (let index = 0; index < warmups; index++) {
    if (globalThis.gc) globalThis.gc();
    const output = operation();
    if (!verify(output)) throw new Error("Serializer benchmark warm-up verification failed");
  }
  const times = [];
  let firstMemoryDelta = null;
  for (let index = 0; index < trials; index++) {
    if (globalThis.gc) globalThis.gc();
    const before = process.memoryUsage();
    const start = performance.now();
    const result = operation();
    times.push(performance.now() - start);
    const after = process.memoryUsage();
    if (index === 0) firstMemoryDelta = { heap_bytes: after.heapUsed - before.heapUsed, rss_bytes: after.rss - before.rss };
    if (!verify(result)) throw new Error("Serializer benchmark output verification failed");
    if (globalThis.gc) globalThis.gc();
  }
  return { ...stats(times), first_measured_memory_delta: firstMemoryDelta };
}

const cases = profiles.flatMap(profile => sizes.map(requested => ({ profile, requested, source: makeDocument(profile, requested) })));
cases.push({ profile: "comprehensive-fixture", requested: null, source: fixture });
const results = [];

for (const { profile, requested, source } of cases) {
  const document = parseHTML(source);
  const shape = inspect(document);
  const element = document.documentElement;
  const completeOutput = serializeHTML(document);
  const elementOutput = element ? serializeHTML(element) : "";
  const childOutput = element ? serializeChildren(element) : "";
  const operations = [
    ["parse", () => parseHTML(source), value => value.consumedLength === source.length],
    ["document_serialization", () => serializeHTML(document), value => value === completeOutput],
    ["element_serialization", () => element ? serializeHTML(element) : "", value => value === elementOutput],
    ["child_only_serialization", () => element ? serializeChildren(element) : "", value => value === childOutput],
    ["repeated_document_serialization_3x", () => [serializeHTML(document), serializeHTML(document), serializeHTML(document)], value => value.length === 3 && value.every(serialized => serialized === completeOutput)],
    ["parse_and_serialize", () => serializeHTML(parseHTML(source)), value => value === completeOutput],
    ["scanner_unmodified_round_trip", () => new HTMLScanner(source).toString(), value => value === completeOutput]
  ];
  const timings = {};
  for (const [name, operation, verify] of operations) timings[name] = measure(operation, verify);
  results.push({
    profile,
    requested_elements: requested,
    shape: { ...shape, input_bytes: Buffer.byteLength(source), output_bytes: Buffer.byteLength(completeOutput), element_output_bytes: Buffer.byteLength(elementOutput), child_output_bytes: Buffer.byteLength(childOutput) },
    timings
  });
}

console.log(JSON.stringify({
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu_model: os.cpus()[0]?.model || "unknown",
    logical_cpus: os.cpus().length,
    warmups,
    trials,
    explicit_gc: typeof globalThis.gc === "function"
  },
  results
}, null, 2));
