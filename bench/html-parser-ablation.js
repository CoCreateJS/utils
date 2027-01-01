import os from "node:os";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { makeDocument } from "./html-scanner-fixtures.js";

const [baselineRoot, candidateRoot] = process.argv.slice(2);
if (!baselineRoot || !candidateRoot) throw new Error("Usage: node --expose-gc bench/html-parser-ablation.js <DOM02.2> <candidate>");
const versions = [];
for (const [name, root] of [["baseline", baselineRoot], ["candidate", candidateRoot]]) {
  const parser = await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`));
  const serializer = await import(pathToFileURL(`${root}/src/modules/html/html-serializer.js`));
  versions.push({ name, parser, serializer });
}
const profiles = (process.env.DOM23_ABLATION_PROFILES || "no-attributes,realistic,wide,deep,attribute-heavy,text-raw,template-heavy").split(",");
const sizes = (process.env.DOM23_ABLATION_SIZES || "100,1000,10000").split(",").map(Number);
const trials = Number(process.env.DOM23_ABLATION_TRIALS || 15);
const warmups = Number(process.env.DOM23_ABLATION_WARMUPS || 5);

function fixture(profile, count) {
  if (profile === "no-attributes") return `<main>${"<div><span>plain</span></div>".repeat(count)}</main>`;
  if (profile === "template-heavy") return `<main>${"<template data-kind='x'><section><b>template</b></section></template>".repeat(count)}</main>`;
  return makeDocument(profile, count);
}
function summary(samples) {
  const values = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return { median_ms: values.length % 2 ? values[(values.length - 1) / 2] : (values[values.length / 2 - 1] + values[values.length / 2]) / 2,
    min_ms: values[0], max_ms: values.at(-1), mean_ms: mean,
    stdev_ms: Math.sqrt(samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / samples.length), samples_ms: samples };
}
function stats() { const m = process.memoryUsage(); return { heap_used: m.heapUsed, rss: m.rss, external: m.external }; }
function shape(version, document) {
  const stack = [document]; let nodes = 0, elements = 0, attributes = 0, text = 0, comments = 0, templates = 0;
  while (stack.length) {
    const node = stack.pop(); nodes++;
    if (node.nodeType === 1) {
      elements++;
      const attrs = version.parser.getInternalAttributes(node);
      attributes += attrs.size;
      if (node.localName?.toLowerCase() === "template") {
        templates++;
        const content = version.parser.getTemplateContent(node);
        if (content) stack.push(...content.childNodes);
      }
    } else if (node.nodeType === 3) text++;
    else if (node.nodeType === 8) comments++;
    for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
  }
  return { nodes, elements, attributes, text, comments, templates };
}

const records = [];
for (const profile of profiles) for (const count of sizes) {
  const source = fixture(profile, count);
  const parse = { baseline: [], candidate: [] }, serialize = { baseline: [], candidate: [] }, memory = { baseline: [], candidate: [] };
  let outputs = {};
  const warmOrder = process.env.DOM23_ABLATION_REVERSE ? [...versions].reverse() : versions;
  for (let i = 0; i < warmups; i++) for (const version of warmOrder) {
    const doc = version.parser.parseHTML(source);
    version.serializer.serializeHTML(doc);
  }
  for (let i = 0; i < trials; i++) {
    const forward = i % 2 ? [...versions].reverse() : versions;
    for (const version of process.env.DOM23_ABLATION_REVERSE ? [...forward].reverse() : forward) {
    global.gc?.();
    const before = stats();
    const start = performance.now();
    const doc = version.parser.parseHTML(source);
    const parseMs = performance.now() - start;
    const afterParse = stats();
    global.gc?.();
    const postGC = stats();
    const startSerialize = performance.now();
    const output = version.serializer.serializeHTML(doc);
    const serializeMs = performance.now() - startSerialize;
    const expectedShape = shape(version, doc);
    parse[version.name].push(parseMs);
    serialize[version.name].push(serializeMs);
    memory[version.name].push({ transient_heap_bytes: afterParse.heap_used - before.heap_used,
      post_gc_heap_bytes: postGC.heap_used - before.heap_used,
      transient_rss_bytes: afterParse.rss - before.rss,
      post_gc_rss_bytes: postGC.rss - before.rss });
    outputs[version.name] = { hash: createHash("sha256").update(output).digest("hex"), shape: expectedShape, bytes: Buffer.byteLength(output) };
    }
  }
  if (JSON.stringify(outputs.baseline) !== JSON.stringify(outputs.candidate)) throw new Error(`${profile}/${count} output or shape differs`);
  records.push({ profile, count, source_bytes: Buffer.byteLength(source), trials, warmups, output_equal: true,
    output: outputs.baseline,
    timings: { parse: { baseline: summary(parse.baseline), candidate: summary(parse.candidate) },
      serialize: { baseline: summary(serialize.baseline), candidate: summary(serialize.candidate) } }, memory });
  console.error(`ablation profile=${profile} count=${count} complete`);
}
console.log(JSON.stringify({ schema: "dom02.3-parser-ablation-v1", node: process.version, platform: process.platform,
  arch: process.arch, kernel: os.release(), cpu: os.cpus()[0]?.model, logical_cpus: os.cpus().length,
  explicit_gc: Boolean(global.gc), revisions: { baseline: "c4a41ef603559f53ce13354401840fd4f0570d25", candidate: candidateRoot }, records }, null, 2));
