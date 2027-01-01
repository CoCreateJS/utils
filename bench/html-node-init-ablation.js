import os from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { makeDocument } from "./html-scanner-fixtures.js";

const scriptPath = fileURLToPath(import.meta.url);
const workerArgs = process.argv.slice(2);
const profiles = (process.env.DOM24_PROFILES || "no-attributes,realistic,wide,deep,attribute-heavy,text-raw,template-heavy").split(",");
const sizes = (process.env.DOM24_SIZES || "1000,10000").split(",").map(Number);
const processRuns = Number(process.env.DOM24_PROCESS_RUNS || 4);
const trials = Number(process.env.DOM24_TRIALS || 10);
const warmups = Number(process.env.DOM24_WARMUPS || 6);
const seed = Number(process.env.DOM24_SEED || 2404) >>> 0;

function sourceFor(profile, count) {
  if (profile === "no-attributes") return `<main>${"<div><span>plain</span></div>".repeat(count)}</main>`;
  if (profile === "template-heavy") return `<main>${"<template data-kind='x'><section><b>template</b></section></template>".repeat(count)}</main>`;
  return makeDocument(profile, count);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
}

function summarize(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    median: median(values), min: Math.min(...values), max: Math.max(...values), mean,
    stdev: Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length),
    samples: values
  };
}

function shape(parser, document) {
  const pending = [document];
  let nodes = 0, elements = 0, text = 0, comments = 0, templates = 0;
  while (pending.length) {
    const node = pending.pop();
    nodes++;
    if (node.nodeType === 1) {
      elements++;
      if (node.localName.toLowerCase() === "template") {
        templates++;
        const content = parser.getTemplateContent(node);
        if (content) pending.push(...content.childNodes);
      }
    } else if (node.nodeType === 3) text++;
    else if (node.nodeType === 8) comments++;
    const children = node.childNodes;
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
  }
  return { nodes, elements, text, comments, templates };
}

function runWorker(name, root) {
  return spawnSync(process.execPath, ["--expose-gc", scriptPath, "--worker", name, root], {
    encoding: "utf8", env: { ...process.env, DOM24_SIZES: sizes.join(","), DOM24_TRIALS: String(trials), DOM24_WARMUPS: String(warmups) },
    maxBuffer: 32 * 1024 * 1024
  });
}

if (workerArgs[0] === "--worker") {
  const [name, root] = workerArgs.slice(1);
  const parser = await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`));
  const serializer = await import(pathToFileURL(`${root}/src/modules/html/html-serializer.js`));
  const parseRecords = [];
  for (const profile of profiles) for (const count of sizes) {
    const source = sourceFor(profile, count);
    const parseSamples = [], serializeSamples = [], transientHeap = [], postGcHeap = [], transientRss = [];
    let outputHash = null, outputBytes = 0, expectedShape = null;
    for (let i = 0; i < warmups; i++) {
      const document = parser.parseHTML(source);
      serializer.serializeHTML(document);
    }
    for (let i = 0; i < trials; i++) {
      global.gc();
      const before = process.memoryUsage();
      const started = performance.now();
      const document = parser.parseHTML(source);
      parseSamples.push(performance.now() - started);
      const during = process.memoryUsage();
      const shapeResult = shape(parser, document);
      if (expectedShape && JSON.stringify(expectedShape) !== JSON.stringify(shapeResult)) throw new Error(`${profile}/${count}: unstable shape`);
      expectedShape = shapeResult;
      global.gc();
      const afterGc = process.memoryUsage();
      const serialStarted = performance.now();
      const output = serializer.serializeHTML(document);
      serializeSamples.push(performance.now() - serialStarted);
      outputBytes = Buffer.byteLength(output);
      outputHash = createHash("sha256").update(output).digest("hex");
      transientHeap.push(during.heapUsed - before.heapUsed);
      postGcHeap.push(afterGc.heapUsed - before.heapUsed);
      transientRss.push(during.rss - before.rss);
    }
    parseRecords.push({ profile, requested_elements: count, source_bytes: Buffer.byteLength(source), shape: expectedShape,
      output_bytes: outputBytes, output_sha256: outputHash, parse: summarize(parseSamples), serialize: summarize(serializeSamples),
      transient_heap_bytes: summarize(transientHeap), post_gc_heap_bytes: summarize(postGcHeap), transient_rss_bytes: summarize(transientRss) });
  }

  const nodeRecords = [];
  const document = parser.createDocumentEnvironment().document;
  for (const count of sizes) for (const kind of ["element_no_attributes", "element_three_attributes"]) {
    const samples = [], heapDeltas = [], rssDeltas = [];
    for (let warmup = 0; warmup < Math.min(warmups, 4); warmup++) {
      for (let i = 0; i < count; i++) {
        const element = document.createElement("div");
        if (kind === "element_three_attributes") {
          element.setAttribute("data-a", "1"); element.setAttribute("data-b", "2"); element.setAttribute("data-c", "3");
        }
      }
    }
    for (let trial = 0; trial < Math.max(5, trials / 2); trial++) {
      global.gc();
      const before = process.memoryUsage();
      const started = performance.now();
      const nodes = [];
      for (let i = 0; i < count; i++) {
        const element = document.createElement("div");
        if (kind === "element_three_attributes") {
          element.setAttribute("data-a", "1"); element.setAttribute("data-b", "2"); element.setAttribute("data-c", "3");
        }
        nodes.push(element);
      }
      samples.push(performance.now() - started);
      const during = process.memoryUsage();
      if (nodes.length !== count) throw new Error(`${kind}/${count}: node count changed`);
      heapDeltas.push(during.heapUsed - before.heapUsed);
      rssDeltas.push(during.rss - before.rss);
    }
    nodeRecords.push({ kind, count, timings: summarize(samples), heap_delta_bytes: summarize(heapDeltas), rss_delta_bytes: summarize(rssDeltas) });
  }
  await new Promise(resolve => process.stdout.write(JSON.stringify({ name, root, parse_records: parseRecords, node_records: nodeRecords }), resolve));
  process.exit(0);
}

const [baselineRoot, candidateRoot] = workerArgs;
if (!baselineRoot || !candidateRoot) throw new Error("Usage: node bench/html-node-init-ablation.js <DOM02.3> <candidate>");
let randomState = seed || 1;
function random() {
  randomState ^= randomState << 13; randomState ^= randomState >>> 17; randomState ^= randomState << 5;
  return randomState >>> 0;
}
const runs = [];
for (let run = 0; run < processRuns; run++) {
  const variants = [{ name: "DOM02_3", root: baselineRoot }, { name: "candidate", root: candidateRoot }];
  if (random() & 1) variants.reverse();
  for (const variant of variants) {
    const result = runWorker(variant.name, variant.root);
    if (result.status !== 0) throw new Error(`${variant.name} worker failed (${result.status}): ${result.stderr}`);
    runs.push({ process_run: run, randomized_order: variants.map(item => item.name), ...JSON.parse(result.stdout) });
  }
  process.stderr.write(`completed independent process pair ${run + 1}/${processRuns}\n`);
}
const records = [];
for (const variant of ["DOM02_3", "candidate"]) for (const profile of profiles) for (const count of sizes) {
  const samples = runs.filter(run => run.name === variant).map(run => run.parse_records.find(record => record.profile === profile && record.requested_elements === count));
  const shapes = new Set(samples.map(record => JSON.stringify(record.shape)));
  const hashes = new Set(samples.map(record => record.output_sha256));
  if (shapes.size !== 1 || hashes.size !== 1) throw new Error(`${variant}/${profile}/${count}: shape or output differs across processes`);
  records.push({ name: variant, profile, requested_elements: count, process_runs: samples.length,
    parse_medians_ms: summarize(samples.map(record => record.parse.median)),
    serialize_medians_ms: summarize(samples.map(record => record.serialize.median)),
    transient_heap_medians_bytes: summarize(samples.map(record => record.transient_heap_bytes.median)),
    post_gc_heap_medians_bytes: summarize(samples.map(record => record.post_gc_heap_bytes.median)),
    shape: samples[0].shape, output_bytes: samples[0].output_bytes, output_sha256: samples[0].output_sha256 });
}
for (const profile of profiles) for (const count of sizes) {
  const baseline = records.find(record => record.name === "DOM02_3" && record.profile === profile && record.requested_elements === count);
  const candidate = records.find(record => record.name === "candidate" && record.profile === profile && record.requested_elements === count);
  if (baseline.output_sha256 !== candidate.output_sha256 || JSON.stringify(baseline.shape) !== JSON.stringify(candidate.shape)) {
    throw new Error(`${profile}/${count}: candidate output or structure differs from DOM02.3`);
  }
}
process.stdout.write(JSON.stringify({ schema: "dom02.4-node-init-independent-process-v1", node: process.version,
  platform: process.platform, arch: process.arch, kernel: os.release(), cpu: os.cpus()[0]?.model,
  logical_cpus: os.cpus().length, flags: ["--expose-gc"], seed, process_runs_per_variant: processRuns,
  trials_per_process: trials, warmups_per_process: warmups, sizes, profiles, runs,
  process_aggregates: records,
  node_creation: ["DOM02_3", "candidate"].flatMap(name => sizes.flatMap(count => ["element_no_attributes", "element_three_attributes"].map(kind => {
    const samples = runs.filter(run => run.name === name).map(run => run.node_records.find(record => record.kind === kind && record.count === count));
    return { name, kind, count, process_runs: samples.length,
      timing_medians_ms: summarize(samples.map(record => record.timings.median)),
      heap_median_bytes: summarize(samples.map(record => record.heap_delta_bytes.median)),
      rss_median_bytes: summarize(samples.map(record => record.rss_delta_bytes.median)) };
  }))) }, null, 2));
